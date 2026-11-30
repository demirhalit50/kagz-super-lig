/**
 * Geliştirme verisi:
 *   pnpm seed               → 12 kulüp × 20 oyuncu, çift devreli fikstür, bir admin
 *   pnpm seed --reset       → önce mevcut oyun verisini siler (audit_log hariç)
 *   pnpm seed --play 2      → ayrıca ilk 2 haftayı hemen oynatır (maç ekranı için)
 */
import { parseArgs } from "node:util";
import { Rng, generateBalancedSquads } from "@kagz/engine";
import { generateDoubleRoundRobin } from "@kagz/shared";
import { sql } from "drizzle-orm";
import { writeAudit } from "./audit/audit";
import { hashPassword } from "./auth/password";
import { loadConfig } from "./config";
import { createDb } from "./db/client";
import { clubs, facilities, fixtures, players, users } from "./db/schema";
import { generateMatchSeed, hashSeed } from "./domain/commit-reveal";
import { runMatchday } from "./jobs/matchday";
import { getSetting } from "./settings/service";

const { values } = parseArgs({
  options: {
    reset: { type: "boolean", default: false },
    play: { type: "string" },
    seed: { type: "string", default: "kagz-seed-v1" },
  },
});

const CLUBS = [
  { name: "Boğaziçi Martıları", short: "BOM", primary: "#4C9AFF", secondary: "#FFFFFF" },
  { name: "Ege Rüzgarı SK", short: "EGE", primary: "#00B8D9", secondary: "#0E141B" },
  { name: "Kapadokya Atlıları", short: "KAP", primary: "#C77D3A", secondary: "#FFF4E0" },
  { name: "Toros Kaplanları", short: "TOR", primary: "#FF9F43", secondary: "#1B1B1B" },
  { name: "Karadeniz Fırtınası", short: "KDF", primary: "#2E7D32", secondary: "#E8F5E9" },
  { name: "Mezopotamya Yıldızları", short: "MEZ", primary: "#8E44AD", secondary: "#F5E6FF" },
  { name: "Trakya Şahinleri", short: "TRK", primary: "#C0392B", secondary: "#FFFFFF" },
  { name: "Akdeniz Yunusları", short: "AKD", primary: "#1ABC9C", secondary: "#0B3D35" },
  { name: "Erciyes Kurtları", short: "ERC", primary: "#7F8C8D", secondary: "#F1C40F" },
  { name: "Fırat Kartalları", short: "FIR", primary: "#F1C40F", secondary: "#1F2D3D" },
  { name: "Uludağ Ayıları", short: "ULU", primary: "#6D4C41", secondary: "#EFEBE9" },
  { name: "Van Gölü Kedileri", short: "VAN", primary: "#ECF0F1", secondary: "#2C3E50" },
];

/** Bir sonraki Salı 21:00 (İstanbul, UTC+3) → 18:00 UTC. */
function firstMatchday(from = new Date()): Date {
  const d = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate(), 18));
  const daysUntilTuesday = (2 - d.getUTCDay() + 7) % 7 || 7;
  d.setUTCDate(d.getUTCDate() + daysUntilTuesday);
  return d;
}

/** Hafta r: tek haftalar Salı, çift haftalar Cuma. TODO(design): haftada 2 mi 3 mü? */
function roundDate(start: Date, round: number): Date {
  const week = Math.floor((round - 1) / 2);
  const d = new Date(start);
  d.setUTCDate(d.getUTCDate() + week * 7 + (round % 2 === 0 ? 3 : 0));
  return d;
}

const config = loadConfig();
const { db, close } = createDb(config.DATABASE_URL);

try {
  const [{ count }] = (await db.execute<{ count: number }>(
    sql`select count(*)::int as count from clubs`,
  )) as unknown as [{ count: number }];

  if (count > 0 && !values.reset) {
    console.log(`Veritabanında zaten ${count} kulüp var. Sıfırlamak için: pnpm seed --reset`);
  } else {
    if (values.reset) {
      // audit_log append-only olduğu için silinmez.
      await db.execute(sql`truncate table match_events, matches, fixtures, tactics, bids, auctions,
        budget_transactions, facilities, news, player_history, players, coaches, clubs, sessions,
        settings, users restart identity cascade`);
      console.log("Mevcut oyun verisi silindi.");
    }

    const [admin] = await db
      .insert(users)
      .values({
        email: config.SEED_ADMIN_EMAIL.toLowerCase(),
        passwordHash: await hashPassword(config.SEED_ADMIN_PASSWORD),
        displayName: "Lig Yöneticisi",
        role: "admin",
      })
      .returning();

    const clubRows = await db
      .insert(clubs)
      .values(
        CLUBS.map((c, i) => ({
          name: c.name,
          shortName: c.short,
          primaryColor: c.primary,
          secondaryColor: c.secondary,
          stadiumName: `${c.name.split(" ")[0]} Arena`,
          ownerUserId: i === 0 ? admin!.id : null,
          isBot: i !== 0,
        })),
      )
      .returning({ id: clubs.id });

    const generatorConfig = {
      potentialMean: await getSetting(db, "generator.potentialMean"),
      potentialSd: await getSetting(db, "generator.potentialSd"),
    };
    const squads = generateBalancedSquads(new Rng(values.seed!), clubRows.length, generatorConfig);
    await db.insert(players).values(
      squads.flatMap((squad, ci) =>
        squad.map((p, i) => ({
          clubId: clubRows[ci]!.id,
          firstName: p.firstName,
          lastName: p.lastName,
          age: p.age,
          position: p.position,
          shirtNumber: i + 1,
          attributes: p.attributes,
          currentAbility: p.currentAbility,
          personality: p.personality,
          potential: p.potential,
          growthRate: p.growthRate,
          agingProfile: p.agingProfile,
        })),
      ),
    );

    await db.insert(facilities).values(
      clubRows.flatMap((c) => [
        { clubId: c.id, type: "stadium" as const, level: 1 },
        { clubId: c.id, type: "academy" as const, level: 1 },
      ]),
    );

    const start = firstMatchday();
    const pairings = generateDoubleRoundRobin(clubRows.map((c) => c.id));
    await db.insert(fixtures).values(
      pairings.map((p) => {
        const seed = generateMatchSeed();
        return {
          season: 1,
          round: p.round,
          homeClubId: p.home,
          awayClubId: p.away,
          scheduledAt: roundDate(start, p.round),
          seed,
          seedHash: hashSeed(seed),
        };
      }),
    );

    await writeAudit(db, {
      actor: null,
      action: "seed",
      after: { clubs: clubRows.length, players: squads.flat().length, fixtures: pairings.length },
    });

    console.log(
      `Seed tamam: ${clubRows.length} kulüp, ${squads.flat().length} oyuncu, ${pairings.length} maç.`,
    );
    console.log(`Admin: ${config.SEED_ADMIN_EMAIL} (şifre .env içindeki SEED_ADMIN_PASSWORD)`);
  }

  if (values.play) {
    const upToRound = Number(values.play);
    const t0 = Date.now();
    const summary = await runMatchday(db, { upToRound });
    console.log(
      `${upToRound}. haftaya kadar ${summary.played.length} maç oynatıldı (${((Date.now() - t0) / 1000).toFixed(1)} sn):`,
      summary.played.map((p) => p.score).join(", "),
    );
  }
} finally {
  await close();
}
