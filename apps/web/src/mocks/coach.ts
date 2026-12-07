/**
 * Mock teknik direktörler: kulüplerin hocaları, sözleşmeleri ve haftalık aday listesi (doğrudan
 * anlaşma). Maaş ve imza ücreti formülleri yalnızca mock içindir; gerçek değerler sunucudaki
 * `settings`'ten gelir.
 */
import { Rng, generateName, startingElevenStrength } from "@kagz/engine";
import {
  COACH_ATTRIBUTES,
  type ClubCoach,
  type CoachAttributes,
  type CoachCandidate,
  type CoachPublic,
  type CoachShortlist,
} from "@kagz/shared";
import { clubs, playersByClub } from "./data";
import { addTransaction, currentSeason, round } from "./economy";

interface Contract {
  coach: CoachPublic;
  salary: number;
  untilSeason: number;
}

const contracts = new Map<string, Contract>();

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

export function resetCoaches() {
  const rng = new Rng("kagz-mock-coaches-1");
  const season = currentSeason();
  contracts.clear();
  shortlists.clear();
  clubs.forEach((club, i) => {
    const coach = generateCoach(rng, `coach-${i + 1}`, club.id);
    contracts.set(club.id, {
      coach,
      salary: coachSalary(coach),
      untilSeason: season + (i % 3),
    });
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

/** Yeni bir hocayla anlaşılırsa mevcut hocanın tazminatı. */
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

// --- Doğrudan anlaşma: haftalık aday listesi (GAME_DESIGN › Antrenör › Doğrudan anlaşma) ---

const WEEK = 7 * 86_400_000;
/** Mock haftası Cuma 23:00'te (İstanbul, UTC 20:00) biter: haftanın son maç günü işinden sonra. */
const WEEK_OFFSET = Date.UTC(1970, 0, 2, 20); // 2 Ocak 1970 Cuma
interface ShortlistState {
  candidates: CoachCandidate[];
  signed: boolean;
}
const shortlists = new Map<string, ShortlistState>();
/** Aday listesi haftası (antrenör ve avcı listeleri aynı takvimle yenilenir). */
export const weekOf = (now: number) => Math.floor((now - WEEK_OFFSET) / WEEK);
/** Bu haftanın listesinin yenileneceği an. */
export const shortlistRefreshesAt = (now: number) =>
  new Date(WEEK_OFFSET + (weekOf(now) + 1) * WEEK).toISOString();
/** Scout ağının o seviyedeki etkisi (facilities.ts › `scoutNetworkOf`; döngüsel içe aktarma olmasın diye çağıran verir). */
export interface ScoutNetworkEffect {
  candidates: number;
  levelShift: number;
}

/**
 * Hedef ortalama çevresinde 2 güçlü, 1 zayıf yönlü aday. Mock formülü: ilk 11 gücü lig
 * ortalamasındaysa ortalama 11, her 3 MY fark bir seviye; scout ağı kayması üstüne eklenir. Gerçek değerler sunucuda
 * (`coach.shortlist`, `facility.scoutNetwork`).
 */
function candidateCoach(rng: Rng, id: string, center: number): CoachPublic {
  const keys = [...COACH_ATTRIBUTES];
  const pickKey = () => keys.splice(rng.int(0, keys.length - 1), 1)[0]!;
  const strong = [pickKey(), pickKey()];
  const weak = pickKey();
  const clamp = (n: number) => Math.min(20, Math.max(1, Math.round(n)));
  const attributes = Object.fromEntries(
    COACH_ATTRIBUTES.map((k) => [
      k,
      clamp(
        center +
          (strong.includes(k) ? rng.int(4, 6) : k === weak ? -rng.int(4, 6) : rng.int(-2, 1)),
      ),
    ]),
  ) as CoachAttributes;
  return { id, clubId: null, ...generateName(rng), age: rng.int(35, 66), attributes };
}

function shortlistState(clubId: string, net: ScoutNetworkEffect, now: number): ShortlistState {
  const week = weekOf(now);
  const k = `${clubId}:${week}`;
  let s = shortlists.get(k);
  if (!s) {
    const strength = startingElevenStrength(playersByClub.get(clubId) ?? []);
    const all = clubs.map((c) => startingElevenStrength(playersByClub.get(c.id) ?? []));
    const leagueAvg = all.reduce((x, y) => x + y, 0) / Math.max(1, all.length);
    const center = 11 + (strength - leagueAvg) / 3 + net.levelShift;
    const rng = new Rng(`kagz-mock-shortlist-${clubId}-${week}`);
    const candidates = Array.from({ length: net.candidates }, (_, i) => {
      const coach = candidateCoach(rng, `cand-${clubId}-${week}-${i + 1}`, center);
      const salary = coachSalary(coach);
      return { id: coach.id, coach, salary, signingFee: round(salary * 2.5, 10_000) };
    });
    s = { candidates, signed: false };
    shortlists.set(k, s);
  }
  return s;
}

export function coachShortlist(
  clubId: string,
  available: number,
  net: ScoutNetworkEffect,
  now = Date.now(),
): CoachShortlist {
  const s = shortlistState(clubId, net, now);
  return {
    clubId,
    candidates: s.candidates,
    refreshesAt: shortlistRefreshesAt(now),
    signedThisWeek: s.signed,
    replaceCost: replaceCost(clubId),
    available,
    serverTime: new Date(now).toISOString(),
  };
}

export type SignOutcome =
  { ok: true; club: ClubCoach } | { ok: false; status: 404 | 409; code: string; message: string };

/** İmza: imza ücreti ve (varsa) eski antrenörün tazminatı hemen düşer; haftada bir imza. */
export function signCoach(
  clubId: string,
  candidateId: string,
  contractSeasons: number,
  available: number,
  net: ScoutNetworkEffect,
  now = Date.now(),
): SignOutcome {
  const s = shortlistState(clubId, net, now);
  const cand = s.candidates.find((c) => c.id === candidateId);
  if (!cand) {
    return { ok: false, status: 404, code: "candidate_not_found", message: "Aday listede yok" };
  }
  if (s.signed) {
    return {
      ok: false,
      status: 409,
      code: "already_signed_this_week",
      message: "Bu hafta zaten bir antrenör imzaladın",
    };
  }
  const fire = replaceCost(clubId) ?? 0;
  if (cand.signingFee + fire > available) {
    return { ok: false, status: 409, code: "insufficient_funds", message: "Bütçe yetmiyor" };
  }
  const old = contracts.get(clubId);
  if (old && fire > 0) {
    addTransaction(clubId, {
      id: `${clubId}-fire-${old.coach.id}`,
      at: new Date(now).toISOString(),
      kind: "releaseCompensation",
      amount: -fire,
      description: `Hoca tazminatı: ${old.coach.firstName} ${old.coach.lastName}`,
    });
  }
  addTransaction(clubId, {
    id: `${clubId}-sign-${cand.id}`,
    at: new Date(now).toISOString(),
    kind: "transferPurchase",
    amount: -cand.signingFee,
    description: `Antrenör imza ücreti: ${cand.coach.firstName} ${cand.coach.lastName}`,
  });
  contracts.set(clubId, {
    coach: { ...cand.coach, clubId },
    salary: cand.salary,
    untilSeason: currentSeason() + contractSeasons - 1,
  });
  s.candidates = s.candidates.filter((c) => c.id !== candidateId);
  s.signed = true;
  return { ok: true, club: clubCoach(clubId) };
}
