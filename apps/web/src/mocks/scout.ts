/**
 * Mock genç yetenek avcıları: kulüplerin avcıları, sözleşmeleri ve avcı havuzu (GAME_DESIGN ›
 * PAF takım ve altyapı). Teklif kuralları hoca havuzuyla aynıdır; bloke ve para kontrolü
 * `auction.ts`'te. Maaş, taban fiyat ve kalite sayıları sunucu varsayılanlarının kopyasıdır
 * (`settings` › `scout.*`, `youth.intakeQuality`); gerçek değerler sunucudan gelir.
 */
import { Rng, generateName } from "@kagz/engine";
import {
  minNextBid,
  type ClubScout,
  type ScoutLot,
  type ScoutOutlook,
  type ScoutPublic,
} from "@kagz/shared";
import { clubs } from "./data";
import { addTransaction, currentSeason, round } from "./economy";

const EXTENSION_MS = 10 * 60_000;
/** `youth.intakeQuality` varsayılanı: avcı yok ya da 1 → en zayıf, 20 → en iyi; arası doğrusal. */
const QUALITY = {
  worst: { averagePotential: 52, wonderkidChance: 0.01 },
  best: { averagePotential: 65, wonderkidChance: 0.05 },
};

interface Contract {
  scout: ScoutPublic;
  salary: number;
  untilSeason: number;
}
interface ScoutLotState {
  base: Pick<ScoutLot, "id" | "scout" | "salary" | "contractSeasons" | "basePrice">;
  highest: number | null;
  leaderClubId: string | null;
  bidCount: number;
  endsAt: number;
}

const contracts = new Map<string, Contract>();
let lots: ScoutLotState[] = [];

function generateScout(rng: Rng, id: string, clubId: string | null): ScoutPublic {
  // Çoğu ortada: iki zarın ortalaması.
  const ability = Math.round((rng.int(1, 20) + rng.int(1, 20)) / 2);
  return { id, clubId, ...generateName(rng), age: rng.int(30, 66), ability };
}

const scoutSalary = (s: ScoutPublic) => round(100_000 * 1.12 ** (s.ability - 10), 10_000);

export function resetScouts(auctionEndsAt: number) {
  const rng = new Rng("kagz-mock-scouts-1");
  const season = currentSeason();
  contracts.clear();
  // Kullanıcı kulüplerinin üçte ikisinin avcısı var; biri avcısız (en zayıf seviyeyi göstermek için).
  clubs.forEach((club, i) => {
    if (i % 3 === 2) return;
    const scout = generateScout(rng, `scout-${i + 1}`, club.id);
    contracts.set(club.id, { scout, salary: scoutSalary(scout), untilSeason: season + (i % 3) });
  });
  lots = Array.from({ length: 6 }, (_, i) => {
    const scout = generateScout(rng, `pool-s${i + 1}`, null);
    const salary = scoutSalary(scout);
    const rival = i % 3 === 1;
    const basePrice = round(salary * 2.5, 10_000);
    return {
      base: { id: `slot-${i + 1}`, scout, salary, contractSeasons: 1 + (i % 3), basePrice },
      highest: rival ? round(basePrice * 1.15, 10_000) : null,
      leaderClubId: rival ? `club-${3 + (i % 4)}` : null,
      bidCount: rival ? 1 : 0,
      endsAt: auctionEndsAt,
    };
  });
}

export const scoutsPublic = (): ScoutPublic[] => [...contracts.values()].map((c) => c.scout);

export function scoutOutlook(ability: number | null, intakeCount: number): ScoutOutlook {
  const t = ability === null ? 0 : (Math.min(20, Math.max(1, ability)) - 1) / 19;
  const lerp = (a: number, b: number) => a + (b - a) * t;
  return {
    averagePotential:
      Math.round(lerp(QUALITY.worst.averagePotential, QUALITY.best.averagePotential) * 10) / 10,
    wonderkidChance:
      Math.round(lerp(QUALITY.worst.wonderkidChance, QUALITY.best.wonderkidChance) * 1000) / 1000,
    intakeCount,
  };
}

export function clubScout(clubId: string, intakeCount: number): ClubScout {
  const c = contracts.get(clubId);
  if (!c) {
    return { clubId, scout: null, contract: null, outlook: scoutOutlook(null, intakeCount) };
  }
  const seasonsLeft = Math.max(1, c.untilSeason - currentSeason() + 1);
  return {
    clubId,
    scout: c.scout,
    contract: {
      salary: c.salary,
      untilSeason: c.untilSeason,
      seasonsLeft,
      fireCost: Math.round((c.salary * seasonsLeft) / 2),
    },
    outlook: scoutOutlook(c.scout.ability, intakeCount),
  };
}

/** Bir avcı kazanılırsa mevcut avcının tazminatı. */
export function scoutReplaceCost(clubId: string): number | null {
  const c = contracts.get(clubId);
  if (!c) return null;
  const seasonsLeft = Math.max(1, c.untilSeason - currentSeason() + 1);
  return Math.round((c.salary * seasonsLeft) / 2);
}

export type FireScoutOutcome =
  { ok: true } | { ok: false; code: "no_scout" | "insufficient_funds"; message: string };

export function fireScout(clubId: string, available: number, now = Date.now()): FireScoutOutcome {
  const c = contracts.get(clubId);
  const cost = scoutReplaceCost(clubId);
  if (!c || cost === null) return { ok: false, code: "no_scout", message: "Kulübünün avcısı yok" };
  if (cost > available) {
    return { ok: false, code: "insufficient_funds", message: "Bütçe tazminata yetmiyor" };
  }
  addTransaction(clubId, {
    id: `${clubId}-fire-${c.scout.id}`,
    at: new Date(now).toISOString(),
    kind: "releaseCompensation",
    amount: -cost,
    description: `Avcı tazminatı: ${c.scout.firstName} ${c.scout.lastName}`,
  });
  contracts.delete(clubId);
  return { ok: true };
}

const lotStatus = (l: ScoutLotState, now: number): ScoutLot["status"] =>
  now < l.endsAt ? "open" : l.leaderClubId ? "sold" : "unsold";

function viewLot(l: ScoutLotState, clubId: string | null, now: number): ScoutLot {
  const status = lotStatus(l, now);
  return {
    ...l.base,
    highestBid: l.highest,
    bidCount: l.bidCount,
    minNextBid: minNextBid(l.base.basePrice, l.highest),
    endsAt: new Date(l.endsAt).toISOString(),
    status,
    leading: !!clubId && l.leaderClubId === clubId,
    winnerClubId: status === "sold" ? l.leaderClubId : null,
  };
}

export const scoutLots = (clubId: string | null, now = Date.now()) =>
  lots.map((l) => viewLot(l, clubId, now));

export const scoutLotsEnd = () => Math.max(...lots.map((l) => l.endsAt));

/** Önde olunan avcı tekliflerinin toplamı (bütçeden bloke). */
export const scoutBlocked = (clubId: string, now = Date.now()) =>
  lots
    .filter((l) => l.leaderClubId === clubId && lotStatus(l, now) === "open")
    .reduce((s, l) => s + l.highest!, 0);

export type ScoutBidCheck =
  | { ok: true; apply: () => ScoutLot }
  | { ok: false; status: 404 | 409; code: string; message: string; details?: unknown };

/** Teklif kurallarını denetler; para kontrolü çağıranda (`available`). */
export function checkScoutBid(
  clubId: string,
  lotId: string,
  amount: number,
  available: number,
  now = Date.now(),
): ScoutBidCheck {
  const l = lots.find((x) => x.base.id === lotId);
  if (!l) return { ok: false, status: 404, code: "not_found", message: "Avcı havuzda yok" };
  const fail = (code: string, message: string, details?: unknown): ScoutBidCheck => ({
    ok: false,
    status: 409,
    code,
    message,
    ...(details ? { details } : {}),
  });
  if (lotStatus(l, now) !== "open") return fail("auction_closed", "Bu avcının süresi doldu");
  if (l.leaderClubId === clubId) return fail("already_leading", "En yüksek teklif zaten senin");
  const min = minNextBid(l.base.basePrice, l.highest);
  if (amount < min) return fail("bid_too_low", "Teklif çok düşük", { minNextBid: min });
  if (amount > available) return fail("insufficient_funds", "Kullanılabilir bütçe yetmiyor");
  return {
    ok: true,
    apply: () => {
      l.highest = amount;
      l.leaderClubId = clubId;
      l.bidCount += 1;
      if (l.endsAt - now < EXTENSION_MS) l.endsAt = now + EXTENSION_MS;
      return viewLot(l, clubId, now);
    },
  };
}
