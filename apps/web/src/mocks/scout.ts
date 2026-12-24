/**
 * Mock genç yetenek avcıları: kulüplerin avcıları, sözleşmeleri ve haftalık aday listesi
 * (GAME_DESIGN › PAF takım ve altyapı; doğrudan anlaşma, kurallar antrenörünkiyle aynı). Maaş,
 * imza ücreti ve kalite sayıları sunucu varsayılanlarının kopyasıdır (`settings` › `scout.*`,
 * `youth.intakeQuality`); gerçek değerler sunucudan gelir.
 */
import { Rng, generateName, startingElevenStrength } from "@kagz/engine";
import type {
  ClubScout,
  ScoutCandidate,
  ScoutOutlook,
  ScoutPublic,
  ScoutShortlist,
} from "@kagz/shared";
import { shortlistRefreshesAt, weekOf, type ScoutNetworkEffect } from "./coach";
import { clubs, playersByClub } from "./data";
import { addTransaction, currentSeason, round } from "./economy";

/**
 * `youth.intakeQuality` varsayılanı: avcı yok ya da 1 → en zayıf, 20 → en iyi; arası doğrusal.
 * Ortalamalar 2026-12-05'te 10 yükseldi (önce 52–65).
 */
const QUALITY = {
  worst: { averagePotential: 62, wonderkidChance: 0.01 },
  best: { averagePotential: 75, wonderkidChance: 0.05 },
};

interface Contract {
  scout: ScoutPublic;
  salary: number;
  untilSeason: number;
}

const contracts = new Map<string, Contract>();

function generateScout(rng: Rng, id: string, clubId: string | null): ScoutPublic {
  // Çoğu ortada: iki zarın ortalaması.
  const ability = Math.round((rng.int(1, 20) + rng.int(1, 20)) / 2);
  return { id, clubId, ...generateName(rng), age: rng.int(30, 66), ability };
}

const scoutSalary = (s: ScoutPublic) => round(100_000 * 1.12 ** (s.ability - 10), 10_000);

export function resetScouts() {
  const rng = new Rng("kagz-mock-scouts-1");
  const season = currentSeason();
  contracts.clear();
  shortlists.clear();
  // Kullanıcı kulüplerinin üçte ikisinin avcısı var; biri avcısız (en zayıf seviyeyi göstermek için).
  clubs.forEach((club, i) => {
    if (i % 3 === 2) return;
    const scout = generateScout(rng, `scout-${i + 1}`, club.id);
    contracts.set(club.id, { scout, salary: scoutSalary(scout), untilSeason: season + (i % 3) });
  });
}

export const scoutsPublic = (): ScoutPublic[] => [...contracts.values()].map((c) => c.scout);

/** Kulübün avcısının yeteneği (avcısız kulüpte null). */
export const scoutAbilityOf = (clubId: string): number | null =>
  contracts.get(clubId)?.scout.ability ?? null;

/** `youth.weeklyCount` ve `youth.weeklyQuality` varsayılanları: haftalık öneriler. */
export const weeklyCountOf = (ability: number | null) =>
  ability === null ? 0 : ability >= 15 ? 4 : ability >= 8 ? 3 : 2;
const WEEKLY_POTENTIAL = { worst: 55, best: 68 };

/** `youth.fill` varsayılanı: dolgu gençlerin ortalama potansiyeli. */
const FILL_AVERAGE_POTENTIAL = 55;

/**
 * Sezon başında gelecek gençler: avcının getirdiği sayı (`count`, altyapı seviyesinden) ve kadroyu
 * tamamlayacak dolgu genç tahmini (`fill`; GAME_DESIGN › PAF takım ve altyapı › Dolgu genç).
 */
export interface MockIntake {
  count: number;
  fill: number;
}

export function scoutOutlook(ability: number | null, intake: MockIntake): ScoutOutlook {
  const t = ability === null ? 0 : (Math.min(20, Math.max(1, ability)) - 1) / 19;
  const lerp = (a: number, b: number) => a + (b - a) * t;
  return {
    averagePotential:
      Math.round(lerp(QUALITY.worst.averagePotential, QUALITY.best.averagePotential) * 10) / 10,
    wonderkidChance:
      Math.round(lerp(QUALITY.worst.wonderkidChance, QUALITY.best.wonderkidChance) * 1000) / 1000,
    intakeCount: intake.count,
    fillCount: intake.fill,
    fillAveragePotential: FILL_AVERAGE_POTENTIAL,
    weeklyCount: weeklyCountOf(ability),
    weeklyAveragePotential: lerp(WEEKLY_POTENTIAL.worst, WEEKLY_POTENTIAL.best),
  };
}

export function clubScout(clubId: string, intake: MockIntake): ClubScout {
  const c = contracts.get(clubId);
  if (!c) {
    return { clubId, scout: null, contract: null, outlook: scoutOutlook(null, intake) };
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
    outlook: scoutOutlook(c.scout.ability, intake),
  };
}

/** Yeni avcıyla anlaşılırsa mevcut avcının tazminatı. */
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

// --- Doğrudan anlaşma: haftalık aday listesi (antrenörle aynı takvim ve kurallar) ---

interface ShortlistState {
  candidates: Omit<ScoutCandidate, "outlook">[];
  signed: boolean;
}
const shortlists = new Map<string, ShortlistState>();

/**
 * Hedef yetenek: 10 + ilk 11 gücünün lig ortalamasından farkı (her 3 MY bir seviye, en fazla ±3) +
 * scout ağı kayması + ±3 şans payı. Mock formülü; gerçek değerler sunucuda (`scout.shortlist`,
 * `facility.scoutNetwork`).
 */
function shortlistState(clubId: string, net: ScoutNetworkEffect, now: number): ShortlistState {
  const week = weekOf(now);
  const k = `${clubId}:${week}`;
  let s = shortlists.get(k);
  if (!s) {
    const strength = startingElevenStrength(playersByClub.get(clubId) ?? []);
    const all = clubs.map((c) => startingElevenStrength(playersByClub.get(c.id) ?? []));
    const leagueAvg = all.reduce((x, y) => x + y, 0) / Math.max(1, all.length);
    const relative = Math.min(3, Math.max(-3, (strength - leagueAvg) / 3));
    const rng = new Rng(`kagz-mock-scout-shortlist-${clubId}-${week}`);
    // Ekranda adla aranır: aday adı kulüplerin avcılarıyla ve birbiriyle çakışmasın.
    const taken = new Set(scoutsPublic().map((x) => `${x.firstName} ${x.lastName}`));
    const uniqueName = () => {
      let name = generateName(rng);
      for (let tries = 0; tries < 20 && taken.has(`${name.firstName} ${name.lastName}`); tries++) {
        name = generateName(rng);
      }
      taken.add(`${name.firstName} ${name.lastName}`);
      return name;
    };
    const candidates = Array.from({ length: net.candidates }, (_, i) => {
      const luck = Math.round((rng.int(-3, 3) + rng.int(-3, 3)) / 2);
      const ability = Math.min(20, Math.max(1, Math.round(10 + relative + net.levelShift + luck)));
      const id = `scand-${clubId}-${week}-${i + 1}`;
      const scout: ScoutPublic = {
        id,
        clubId: null,
        ...uniqueName(),
        age: rng.int(30, 66),
        ability,
      };
      const salary = scoutSalary(scout);
      return { id, scout, salary, signingFee: round(salary * 2.5, 10_000) };
    });
    s = { candidates, signed: false };
    shortlists.set(k, s);
  }
  return s;
}

export function scoutShortlist(
  clubId: string,
  available: number,
  intake: MockIntake,
  net: ScoutNetworkEffect,
  now = Date.now(),
): ScoutShortlist {
  const s = shortlistState(clubId, net, now);
  return {
    clubId,
    candidates: s.candidates.map((c) => ({
      ...c,
      outlook: scoutOutlook(c.scout.ability, intake),
    })),
    refreshesAt: shortlistRefreshesAt(now),
    signedThisWeek: s.signed,
    replaceCost: scoutReplaceCost(clubId),
    available,
    serverTime: new Date(now).toISOString(),
  };
}

export type SignScoutOutcome =
  { ok: true; club: ClubScout } | { ok: false; status: 404 | 409; code: string; message: string };

/** İmza: imza ücreti ve (varsa) eski avcının tazminatı hemen düşer; haftada bir imza. */
export function signScout(
  clubId: string,
  candidateId: string,
  contractSeasons: number,
  available: number,
  intake: MockIntake,
  net: ScoutNetworkEffect,
  now = Date.now(),
): SignScoutOutcome {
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
      message: "Bu hafta zaten bir avcı imzaladın",
    };
  }
  const fire = scoutReplaceCost(clubId) ?? 0;
  if (cand.signingFee + fire > available) {
    return { ok: false, status: 409, code: "insufficient_funds", message: "Bütçe yetmiyor" };
  }
  const old = contracts.get(clubId);
  const at = new Date(now).toISOString();
  if (old && fire > 0) {
    addTransaction(clubId, {
      id: `${clubId}-fire-${old.scout.id}`,
      at,
      kind: "releaseCompensation",
      amount: -fire,
      description: `Avcı tazminatı: ${old.scout.firstName} ${old.scout.lastName}`,
    });
  }
  addTransaction(clubId, {
    id: `${clubId}-sign-${cand.id}`,
    at,
    kind: "transferPurchase",
    amount: -cand.signingFee,
    description: `Avcı imza ücreti: ${cand.scout.firstName} ${cand.scout.lastName}`,
  });
  contracts.set(clubId, {
    scout: { ...cand.scout, clubId },
    salary: cand.salary,
    untilSeason: currentSeason() + contractSeasons - 1,
  });
  s.candidates = s.candidates.filter((c) => c.id !== candidateId);
  s.signed = true;
  return { ok: true, club: clubScout(clubId, intake) };
}
