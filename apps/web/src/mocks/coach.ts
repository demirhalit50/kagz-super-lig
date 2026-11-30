/**
 * Mock teknik direktörler: kulüplerin hocaları, sözleşmeleri ve hoca havuzu. Teklif kuralları
 * oyuncu açık artırmasıyla aynıdır (bloke ve para kontrolü `auction.ts`'te). Maaş ve taban fiyat
 * formülleri yalnızca mock içindir; gerçek değerler sunucudaki `settings`'ten gelir.
 */
import { Rng, generateName } from "@kagz/engine";
import {
  COACH_ATTRIBUTES,
  minNextBid,
  type ClubCoach,
  type CoachAttributes,
  type CoachLot,
  type CoachPublic,
} from "@kagz/shared";
import { clubs } from "./data";
import { addTransaction, currentSeason, round } from "./economy";

const EXTENSION_MS = 10 * 60_000;

interface Contract {
  coach: CoachPublic;
  salary: number;
  untilSeason: number;
}
interface CoachLotState {
  base: Pick<CoachLot, "id" | "coach" | "salary" | "contractSeasons" | "basePrice">;
  highest: number | null;
  leaderClubId: string | null;
  bidCount: number;
  endsAt: number;
}

const contracts = new Map<string, Contract>();
let lots: CoachLotState[] = [];

/** 6 özellik, 2 güçlü ve 1 zayıf yön (GAME_DESIGN). */
function generateCoach(rng: Rng, id: string, clubId: string | null): CoachPublic {
  const keys = [...COACH_ATTRIBUTES];
  const pickKey = () => keys.splice(rng.int(0, keys.length - 1), 1)[0]!;
  const strong = [pickKey(), pickKey()];
  const weak = pickKey();
  const attributes = Object.fromEntries(
    COACH_ATTRIBUTES.map((k) => [
      k,
      strong.includes(k) ? rng.int(14, 19) : k === weak ? rng.int(2, 6) : rng.int(8, 13),
    ]),
  ) as CoachAttributes;
  return { id, clubId, ...generateName(rng), age: rng.int(35, 66), attributes };
}

const avg = (a: CoachAttributes) => COACH_ATTRIBUTES.reduce((s, k) => s + a[k], 0) / 6;
const coachSalary = (c: CoachPublic) => round(180_000 * 1.15 ** (avg(c.attributes) - 10), 10_000);

export function resetCoaches(auctionEndsAt: number) {
  const rng = new Rng("kagz-mock-coaches-1");
  const season = currentSeason();
  contracts.clear();
  clubs.forEach((club, i) => {
    const coach = generateCoach(rng, `coach-${i + 1}`, club.id);
    contracts.set(club.id, {
      coach,
      salary: coachSalary(coach),
      untilSeason: season + (i % 3),
    });
  });
  // Havuzda kulüp sayısından 4 fazla hoca (GAME_DESIGN).
  lots = Array.from({ length: clubs.length + 4 }, (_, i) => {
    const coach = generateCoach(rng, `pool-c${i + 1}`, null);
    const salary = coachSalary(coach);
    const rival = i % 3 === 1;
    const basePrice = round(salary * 2.5, 10_000);
    return {
      base: {
        id: `clot-${i + 1}`,
        coach,
        salary,
        contractSeasons: 1 + (i % 3),
        basePrice,
      },
      highest: rival ? round(basePrice * 1.15, 10_000) : null,
      leaderClubId: rival ? `club-${3 + (i % 4)}` : null,
      bidCount: rival ? 1 : 0,
      endsAt: auctionEndsAt,
    };
  });
}

export const coachesPublic = (): CoachPublic[] => [...contracts.values()].map((c) => c.coach);

export function clubCoach(clubId: string): ClubCoach {
  const c = contracts.get(clubId);
  if (!c) return { clubId, coach: null, contract: null };
  const seasonsLeft = Math.max(1, c.untilSeason - currentSeason() + 1);
  return {
    clubId,
    coach: c.coach,
    contract: {
      salary: c.salary,
      untilSeason: c.untilSeason,
      seasonsLeft,
      fireCost: Math.round((c.salary * seasonsLeft) / 2),
    },
  };
}

/** Bir hoca kazanılırsa mevcut hocanın tazminatı. */
export const replaceCost = (clubId: string) => clubCoach(clubId).contract?.fireCost ?? null;

export type FireOutcome =
  | { ok: true; club: ClubCoach }
  | { ok: false; code: "no_coach" | "insufficient_funds"; message: string };

export function fireCoach(clubId: string, available: number, now = Date.now()): FireOutcome {
  const cur = clubCoach(clubId);
  if (!cur.coach || !cur.contract) {
    return { ok: false, code: "no_coach", message: "Kulübünün hocası yok" };
  }
  if (cur.contract.fireCost > available) {
    return { ok: false, code: "insufficient_funds", message: "Bütçe tazminata yetmiyor" };
  }
  addTransaction(clubId, {
    id: `${clubId}-fire-${cur.coach.id}`,
    at: new Date(now).toISOString(),
    kind: "releaseCompensation",
    amount: -cur.contract.fireCost,
    description: `Hoca tazminatı: ${cur.coach.firstName} ${cur.coach.lastName}`,
  });
  contracts.delete(clubId);
  return { ok: true, club: clubCoach(clubId) };
}

const lotStatus = (l: CoachLotState, now: number): CoachLot["status"] =>
  now < l.endsAt ? "open" : l.leaderClubId ? "sold" : "unsold";

function viewLot(l: CoachLotState, clubId: string | null, now: number): CoachLot {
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

export const coachLots = (clubId: string | null, now = Date.now()) =>
  lots.map((l) => viewLot(l, clubId, now));

export const coachLotsEnd = () => Math.max(...lots.map((l) => l.endsAt));

/** Önde olunan hoca tekliflerinin toplamı (bütçeden bloke). */
export const coachBlocked = (clubId: string, now = Date.now()) =>
  lots
    .filter((l) => l.leaderClubId === clubId && lotStatus(l, now) === "open")
    .reduce((s, l) => s + l.highest!, 0);

export type CoachBidCheck =
  | { ok: true; apply: () => CoachLot }
  | { ok: false; status: 404 | 409; code: string; message: string; details?: unknown };

/** Teklif kurallarını denetler; para kontrolü çağıranda (`available`). */
export function checkCoachBid(
  clubId: string,
  lotId: string,
  amount: number,
  available: number,
  now = Date.now(),
): CoachBidCheck {
  const l = lots.find((x) => x.base.id === lotId);
  if (!l) return { ok: false, status: 404, code: "not_found", message: "Hoca havuzda yok" };
  const fail = (code: string, message: string, details?: unknown): CoachBidCheck => ({
    ok: false,
    status: 409,
    code,
    message,
    ...(details ? { details } : {}),
  });
  if (lotStatus(l, now) !== "open") return fail("auction_closed", "Bu hocanın süresi doldu");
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

/** Testler için: rakip kulüp teklifi geçer. */
export function rivalCoachBid(lotId: string) {
  const l = lots.find((x) => x.base.id === lotId);
  if (!l) return;
  const rival = clubs.find((c) => c.isBot && c.id !== l.leaderClubId)!;
  l.highest = minNextBid(l.base.basePrice, l.highest);
  l.leaderClubId = rival.id;
  l.bidCount += 1;
}
