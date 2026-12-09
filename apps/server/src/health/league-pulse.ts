import { type Position } from "@kagz/shared";
import { desc, eq, lt } from "drizzle-orm";
import { activeClub } from "../db/active-clubs";
import type { Db } from "../db/client";
import { clubs, inboxMessages, leaguePulse, players, users } from "../db/schema";
import { basePrice } from "../domain/pricing";
import { pricingRules } from "../league/auction";
import { getSetting } from "../settings/service";

/**
 * Ligin nabzı: otomatik denetim (kullanıcı isteği, 2026-12-09). Maç günü işi en çok
 * `audit.pulse.minutes`'ta bir ligin özetini kaydeder (mevkiye göre ortalama MY, fiyat endeksi,
 * maaş ve bütçe toplamı, oyuncu başına MY) ve bir öncekiyle karşılaştırır. Bir güncellemeyle ya da
 * hatayla beklenmedik büyük bir sıçrama olursa (ör. bütün MY'lerin yeniden hesaplanması) adminlerin
 * mesaj kutusuna "Denetim" mesajı düşer. Yalnızca adminlere; oyuna etkisi yoktur.
 */

export interface PulseData {
  /** Mevkiye göre A takım oyuncularının ortalama MY'si. */
  positionMy: Partial<Record<Position, number>>;
  /** Oyuncuların ortalama taban fiyatı (€). */
  priceIndex: number;
  wages: number;
  budgets: number;
  /** Oyuncu kimliği → MY (bireysel sıçramalar için). */
  my: Record<string, number>;
}

const KEEP_DAYS = 7;

export async function pulseSnapshot(db: Db): Promise<PulseData> {
  const rows = await db
    .select({
      id: players.id,
      position: players.position,
      my: players.currentAbility,
      age: players.age,
      salary: players.salary,
      squad: players.squad,
    })
    .from(players)
    .innerJoin(clubs, eq(clubs.id, players.clubId))
    .where(activeClub());
  const rules = await pricingRules(db);
  const sums = new Map<Position, { total: number; n: number }>();
  let price = 0;
  let wages = 0;
  const my: Record<string, number> = {};
  for (const p of rows) {
    my[p.id] = p.my;
    wages += p.salary;
    price += basePrice(p.my, p.age, rules);
    if (p.squad !== "first") continue;
    const s = sums.get(p.position) ?? { total: 0, n: 0 };
    s.total += p.my;
    s.n += 1;
    sums.set(p.position, s);
  }
  const positionMy: PulseData["positionMy"] = {};
  for (const [pos, s] of sums) positionMy[pos] = Math.round((s.total / s.n) * 10) / 10;
  const budgetRows = await db.select({ budget: clubs.budget }).from(clubs).where(activeClub());
  return {
    positionMy,
    priceIndex: rows.length ? Math.round(price / rows.length) : 0,
    wages,
    budgets: budgetRows.reduce((a, c) => a + c.budget, 0),
    my,
  };
}

export interface PulseRules {
  minutes: number;
  positionMy: number;
  priceIndexPct: number;
  playerMy: number;
}

const num = (n: number) =>
  n.toLocaleString("tr-TR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

const fmt = (n: number, digits = 1) =>
  n.toLocaleString("tr-TR", { maximumFractionDigits: digits, signDisplay: "always" });

/** İki özet arasındaki dikkat çekici farklar (saf). Boşsa uyarı yok. */
export function pulseFindings(before: PulseData, after: PulseData, rules: PulseRules): string[] {
  const out: string[] = [];
  for (const [pos, now] of Object.entries(after.positionMy) as [Position, number][]) {
    const was = before.positionMy[pos];
    if (was === undefined) continue;
    if (Math.abs(now - was) >= rules.positionMy) {
      out.push(`${pos} ortalama MY ${num(was)} → ${num(now)} (${fmt(now - was)})`);
    }
  }
  if (before.priceIndex > 0) {
    const pct = ((after.priceIndex - before.priceIndex) / before.priceIndex) * 100;
    if (Math.abs(pct) >= rules.priceIndexPct) {
      out.push(
        `Oyuncu fiyat endeksi %${fmt(pct, 0)} (bütçeler toplamı ` +
          `${before.budgets === 0 ? "aynı" : `%${fmt(((after.budgets - before.budgets) / Math.max(1, before.budgets)) * 100, 0)}`})`,
      );
    }
  }
  const jumps = Object.entries(after.my).filter(([id, v]) => {
    const was = before.my[id];
    return was !== undefined && Math.abs(v - was) >= rules.playerMy;
  });
  if (jumps.length > 0) {
    out.push(`${jumps.length} oyuncunun MY'si ${rules.playerMy} ya da daha çok değişti`);
  }
  return out;
}

/**
 * Maç günü işi her çalışmada çağırır; süresi gelmediyse bir şey yapmaz.
 *
 * @returns Uyarı yazıldıysa bulgular, yoksa boş liste.
 */
export async function runDuePulse(db: Db, now: Date): Promise<string[]> {
  const rules = await getSetting(db, "audit.pulse");
  const [last] = await db.select().from(leaguePulse).orderBy(desc(leaguePulse.at)).limit(1);
  if (last && now.getTime() - last.at.getTime() < rules.minutes * 60_000) return [];
  const data = await pulseSnapshot(db);
  const [row] = await db.insert(leaguePulse).values({ at: now, data }).returning();
  await db
    .delete(leaguePulse)
    .where(lt(leaguePulse.at, new Date(now.getTime() - KEEP_DAYS * 86_400_000)));
  if (!last) return [];
  const findings = pulseFindings(last.data, data, rules);
  if (findings.length === 0) return [];
  const admins = await db.select({ id: users.id }).from(users).where(eq(users.role, "admin"));
  if (admins.length > 0) {
    await db
      .insert(inboxMessages)
      .values(
        admins.map((a) => ({
          userId: a.id,
          topic: "announcement" as const,
          key: `pulse:${row!.id}`,
          title: "Denetim: ligde beklenmedik değişiklik",
          body:
            `Son kontrolden bu yana (${last.at.toISOString().slice(0, 16).replace("T", " ")} UTC):\n` +
            findings.map((f) => `• ${f}`).join("\n") +
            "\nBir güncelleme ya da hata olabilir; maaş, fiyat ve bütçe dengesine bak.",
          path: "/admin",
          createdAt: now,
        })),
      )
      .onConflictDoNothing({ target: [inboxMessages.userId, inboxMessages.key] });
  }
  return findings;
}
