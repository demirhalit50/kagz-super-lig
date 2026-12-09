import { createHash } from "node:crypto";
import { drawOrder } from "./fixture-draw";

/**
 * Sezon ortasında lige alınan kulübün fikstürü (GAME_DESIGN › Admin paneli › Bekleyen kulüpleri
 * lige al). Saf: veritabanına dokunmaz; aynı girdi her zaman aynı planı verir.
 *
 * Kural: oynanmış (ya da kilitlenmiş) maçlar kalır ve herkes yine herkesle iki kez (bir iç saha,
 * bir deplasman) oynar. Önümüzdeki normal maç günleri yerinde kalır:
 *
 * 1. **Normal maç günleri:** her maç gününde eksik maçı en çok olan kulüp (yeni kulüp) önce boşta
 *    olan bir rakiple, yoksa bir rakibin o günkü maçını **ek maç gününe kaydırarak** eşleşir. Yeni
 *    kulüp böylece her maç gününde oynar ve her gün en çok bir maç yer değiştirir (yeni kulüp
 *    başına).
 * 2. **Ek maç günleri:** kayan maçlar ve yeni kulübün kalan maçları en az sayıda ek güne dağıtılır
 *    (her gün bir eşleşme: bir kulüp günde bir maç). Ek günler sezon içindeki adaylardan eşit
 *    aralıklarla seçilir; yetmezse sezon, son maç gününden sonraki adaylarla uzar.
 */

export interface Leg {
  home: string;
  away: string;
  /** Var olan maçın kimliği; yeni maçta yok. */
  id?: string;
  /** Yerinden oynamaz (ör. iptal edilmiş maç): günündeki iki kulübü meşgul tutar, kaydırılmaz. */
  fixed?: boolean;
}

export interface UpcomingRound {
  at: Date;
  /** O gün oynanacak, bu ligin maçları. */
  legs: readonly Leg[];
}

export interface LateJoinInput {
  /** Ligin bütün kulüpleri (yeni gelenler dahil). */
  clubs: readonly string[];
  /** Bu ligin oynanmış ya da kilitlenmiş (yer değiştiremeyen) maçları. */
  played: readonly Leg[];
  /** Önümüzdeki normal maç günleri, tarih sırasıyla. */
  upcoming: readonly UpcomingRound[];
  /** Sezon içindeki ek maç günü adayları (son normal maç gününden önce), tarih sırasıyla. */
  catchUpDates: readonly Date[];
  /** Son normal maç gününden sonraki adaylar (sezon uzarsa), tarih sırasıyla. */
  extensionDates: readonly Date[];
  /** Doğrulanabilir tohum (eşitlikleri bozar). */
  seed: string;
}

export interface PlannedRound {
  at: Date;
  /** Ek maç günü mü (normal maç günü değil). */
  catchUp: boolean;
  legs: Leg[];
}

export interface LateJoinPlan {
  /** Önümüzdeki bütün maç günleri (normal + ek), tarih sırasıyla. */
  rounds: PlannedRound[];
  /** Kullanılan ek maç günü sayısı (uzatma dahil). */
  extraMatchdays: number;
  /** Uzatma için son normal maç gününden sonra kullanılan gün sayısı. */
  extendedMatchdays: number;
  /** Yeni eklenen maç sayısı. */
  added: number;
  /** Tarihi değişen var olan maç sayısı. */
  moved: number;
}

const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

function hash(...parts: (string | number)[]): string {
  return createHash("sha256").update(parts.join("|")).digest("hex");
}

/** Çift devre için eksik maçlar: her sıralı ikili bir kez, oynanmış ve planlanmış olanlar düşülür. */
export function missingLegs(
  clubs: readonly string[],
  existing: readonly Leg[],
): { home: string; away: string }[] {
  const member = new Set(clubs);
  const have = new Map<string, number>();
  for (const l of existing) {
    if (!member.has(l.home) || !member.has(l.away)) continue;
    const key = `${l.home}>${l.away}`;
    have.set(key, (have.get(key) ?? 0) + 1);
  }
  const out: { home: string; away: string }[] = [];
  for (const home of clubs) {
    for (const away of clubs) {
      if (home === away) continue;
      const key = `${home}>${away}`;
      const n = have.get(key) ?? 0;
      if (n > 0) have.set(key, n - 1);
      else out.push({ home, away });
    }
  }
  return out;
}

/**
 * Rakip seçiminin öncelik sıraları (yer değiştirme hep en sonda): önce tercihler (rakiple yakın
 * zamanda karşılaşmamak, iç saha sırası, önce ilk maçlar), sonra ek günlerdeki yükün dengesi; ya da
 * önce denge. En az ek günü veren sıra seçilir (eşitlikte ilk sıra).
 */
const VARIANTS: readonly (readonly ScoreKey[])[] = [
  ["recent", "venue", "first", "load"],
  ["recent", "load", "venue", "first"],
  ["load", "recent", "venue", "first"],
];
type ScoreKey = "recent" | "venue" | "first" | "load";

export function planLateJoin(input: LateJoinInput): LateJoinPlan {
  let best: LateJoinPlan | null = null;
  for (const variant of VARIANTS) {
    const plan = planWith(input, variant);
    if (!best || plan.extraMatchdays < best.extraMatchdays) best = plan;
  }
  return best!;
}

function planWith(input: LateJoinInput, variant: readonly ScoreKey[]): LateJoinPlan {
  const { clubs, seed } = input;
  const order = drawOrder(clubs, seed);
  const rank = new Map(order.map((id, i) => [id, i]));
  const r = (id: string) => rank.get(id) ?? 0;

  // Eksik maçlar ikili başına (aynı ikilinin iki maçı da eksik olabilir).
  const missing = new Map<string, { home: string; away: string }[]>();
  const missingCount = new Map<string, number>();
  for (const leg of missingLegs(clubs, [
    ...input.played,
    ...input.upcoming.flatMap((round) => round.legs),
  ])) {
    const key = pairKey(leg.home, leg.away);
    missing.set(key, [...(missing.get(key) ?? []), leg]);
    for (const c of [leg.home, leg.away]) missingCount.set(c, (missingCount.get(c) ?? 0) + 1);
  }
  const count = (c: string) => missingCount.get(c) ?? 0;

  const rounds: PlannedRound[] = input.upcoming.map((round) => ({
    at: round.at,
    catchUp: false,
    legs: [...round.legs],
  }));
  if (missing.size === 0) {
    return { rounds, extraMatchdays: 0, extendedMatchdays: 0, added: 0, moved: 0 };
  }

  // --- 1. Normal maç günleri ---
  const pool: { leg: Leg; origin: number }[] = [];
  const poolDegree = new Map<string, number>();
  const lastMet = new Map<string, number>();
  const lastVenue = new Map<string, "home" | "away">();
  const added: Leg[] = [];
  const addedSet = new Set<Leg>();

  const take = (x: string, y: string): Leg => {
    const key = pairKey(x, y);
    const legs = missing.get(key)!;
    // İki maç da eksikse iç saha sırası dengelenir: son maçı iç sahada olan deplasmana çıkar.
    let index = 0;
    if (legs.length > 1) {
      const xHome = legs.findIndex((l) => l.home === x);
      const wantHome = lastVenue.get(x) !== "home";
      index = wantHome ? xHome : 1 - xHome;
    }
    const leg = legs.splice(index, 1)[0]!;
    if (legs.length === 0) missing.delete(key);
    for (const c of [x, y]) missingCount.set(c, count(c) - 1);
    return { home: leg.home, away: leg.away };
  };

  for (const [s, round] of rounds.entries()) {
    for (const leg of round.legs) {
      lastVenue.set(leg.home, "home");
      lastVenue.set(leg.away, "away");
    }
    const busy = new Map<string, Leg>();
    for (const leg of round.legs) {
      busy.set(leg.home, leg);
      busy.set(leg.away, leg);
    }
    const slotsLeft = rounds.length - s;
    for (;;) {
      const free = clubs
        .filter((c) => !busy.has(c) && count(c) > 0)
        .sort((a, b) => count(b) - count(a) || r(a) - r(b));
      let placed = false;
      for (const x of free) {
        // Yer değiştirme yalnızca maçlarını normal günlere sığdıramayacak kulüp için (yeni kulüp).
        const mayDisplace = count(x) >= slotsLeft;
        let best: { y: string; score: number[]; displace: Leg | null } | null = null;
        for (const y of clubs) {
          if (y === x || !missing.get(pairKey(x, y))?.length) continue;
          const holder = busy.get(y);
          if (holder && (!mayDisplace || addedSet.has(holder) || holder.fixed)) continue;
          const met = lastMet.get(pairKey(x, y));
          const recent = met !== undefined && s - met < 3 ? 1 : 0;
          const partner = holder ? (holder.home === y ? holder.away : holder.home) : null;
          const load = holder ? (poolDegree.get(y) ?? 0) + (poolDegree.get(partner!) ?? 0) : 0;
          // İç saha sırası: son maçı iç sahada olan deplasmana çıkmak ister (tersi de).
          const wantHome = lastVenue.get(x) !== "home";
          const venueOk = missing.get(pairKey(x, y))!.some((l) => (l.home === x) === wantHome);
          const parts: Record<ScoreKey, number> = {
            recent,
            venue: venueOk ? 0 : 1,
            first: -missing.get(pairKey(x, y))!.length,
            load,
          };
          const score = [
            holder ? 1 : 0,
            ...variant.map((k) => parts[k]),
            (r(y) - s + clubs.length * 4) % clubs.length,
          ];
          if (!best || lexLess(score, best.score)) best = { y, score, displace: holder ?? null };
        }
        if (!best) continue;
        if (best.displace) {
          const moved = best.displace;
          round.legs.splice(round.legs.indexOf(moved), 1);
          busy.delete(moved.home);
          busy.delete(moved.away);
          pool.push({ leg: moved, origin: s });
          for (const c of [moved.home, moved.away]) poolDegree.set(c, (poolDegree.get(c) ?? 0) + 1);
        }
        const leg = take(x, best.y);
        round.legs.push(leg);
        added.push(leg);
        addedSet.add(leg);
        busy.set(leg.home, leg);
        busy.set(leg.away, leg);
        lastMet.set(pairKey(x, best.y), s);
        lastVenue.set(leg.home, "home");
        lastVenue.set(leg.away, "away");
        placed = true;
        break;
      }
      if (!placed) break;
    }
  }

  // --- 2. Ek maç günleri ---
  for (const legs of missing.values()) {
    for (const leg of legs) {
      const fresh = { home: leg.home, away: leg.away };
      added.push(fresh);
      pool.push({ leg: fresh, origin: Number.POSITIVE_INFINITY });
    }
  }
  const packed = pool.length === 0 ? [] : packRounds(clubs, pool, seed);
  const dates = pickDates(packed.length, input.catchUpDates, input.extensionDates);
  // Kayan maçlar asıl günlerine yakın kalsın: en erken kayan maçı olan grup en erken güne.
  const sorted = [...packed].sort(
    (a, b) =>
      Math.min(...a.map((p) => p.origin)) - Math.min(...b.map((p) => p.origin)) ||
      hash(seed, "order", ...a.map((p) => `${p.leg.home}>${p.leg.away}`)).localeCompare(
        hash(seed, "order", ...b.map((p) => `${p.leg.home}>${p.leg.away}`)),
      ),
  );
  const extra = sorted.map((group, i) => ({
    at: dates[i]!,
    catchUp: true,
    legs: group.map((p) => p.leg),
  }));
  const lastRegular = input.upcoming.at(-1)?.at.getTime() ?? Number.NEGATIVE_INFINITY;
  return {
    rounds: [...rounds, ...extra].sort((a, b) => a.at.getTime() - b.at.getTime()),
    extraMatchdays: extra.length,
    extendedMatchdays: extra.filter((round) => round.at.getTime() > lastRegular).length,
    added: added.length,
    moved: pool.filter((p) => p.leg.id !== undefined).length,
  };
}

function lexLess(a: readonly number[], b: readonly number[]): boolean {
  for (let i = 0; i < a.length; i++) {
    if (a[i]! !== b[i]!) return a[i]! < b[i]!;
  }
  return false;
}

type PoolLeg = { leg: Leg; origin: number };

/**
 * Maçları en az sayıda güne böler (her gün bir eşleşme). Alt sınırdan (en çok maçı olan kulübün maç
 * sayısı ya da toplam maç / günlük en çok maç) başlanır; açgözlü yerleştirme tohumdan türeyen
 * farklı sıralarla denenir, olmazsa bir gün eklenir. Gün sayısı maç sayısına eşitken her zaman olur.
 */
export function packRounds(
  clubs: readonly string[],
  pool: readonly PoolLeg[],
  seed: string,
): PoolLeg[][] {
  const degree = (legs: readonly PoolLeg[]) => {
    const d = new Map<string, number>();
    for (const { leg } of legs) {
      d.set(leg.home, (d.get(leg.home) ?? 0) + 1);
      d.set(leg.away, (d.get(leg.away) ?? 0) + 1);
    }
    return d;
  };
  const perDay = Math.max(1, Math.floor(clubs.length / 2));
  const lower = Math.max(...degree(pool).values(), Math.ceil(pool.length / perDay));
  const ATTEMPTS = 40;
  for (let days = lower; days <= pool.length; days++) {
    for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
      const out = tryPack(pool, days, (leg) => hash(seed, days, attempt, leg.home, leg.away));
      if (out) return out;
    }
  }
  return pool.map((p) => [p]);

  function tryPack(
    legs: readonly PoolLeg[],
    days: number,
    tie: (leg: Leg) => string,
  ): PoolLeg[][] | null {
    let left = [...legs];
    const out: PoolLeg[][] = [];
    for (let day = 0; day < days; day++) {
      const remainingDays = days - day;
      const d = degree(left);
      const must = (c: string) => (d.get(c) ?? 0) >= remainingDays;
      const ranked = left
        .map((p) => ({
          p,
          must: (must(p.leg.home) ? 1 : 0) + (must(p.leg.away) ? 1 : 0),
          load: (d.get(p.leg.home) ?? 0) + (d.get(p.leg.away) ?? 0),
          tie: tie(p.leg),
        }))
        .sort((a, b) => b.must - a.must || b.load - a.load || a.tie.localeCompare(b.tie));
      const used = new Set<string>();
      const chosen: PoolLeg[] = [];
      for (const { p } of ranked) {
        if (used.has(p.leg.home) || used.has(p.leg.away)) continue;
        used.add(p.leg.home);
        used.add(p.leg.away);
        chosen.push(p);
      }
      for (const [c, n] of d) if (n >= remainingDays && !used.has(c)) return null;
      left = left.filter((p) => !chosen.includes(p));
      out.push(chosen);
      if (left.length === 0) return out;
    }
    return left.length === 0 ? out : null;
  }
}

/**
 * Ek günler: sezon içindeki adaylardan eşit aralıklarla; yetmezse hepsi ve sonra uzatma adayları
 * sırayla.
 */
export function pickDates(
  needed: number,
  inSeason: readonly Date[],
  extension: readonly Date[],
): Date[] {
  if (needed <= 0) return [];
  if (needed <= inSeason.length) {
    const out: Date[] = [];
    for (let i = 0; i < needed; i++) {
      out.push(inSeason[Math.floor(((i + 0.5) * inSeason.length) / needed)]!);
    }
    return out;
  }
  const rest = needed - inSeason.length;
  if (rest > extension.length) {
    throw new Error(`Ek maç günü adayı yetmiyor: ${needed} gün gerek`);
  }
  return [...inSeason, ...extension.slice(0, rest)];
}
