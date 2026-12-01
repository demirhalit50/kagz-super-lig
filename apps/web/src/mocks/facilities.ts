/**
 * Mock tesisler. Altyapı tablosu GAME_DESIGN'dan; stadyum kapasitesi, yükseltme bedeli ve bakım
 * SAHTE (gerçekte sunucu `settings`'i, TODO(design)). İnşaat 30 gün sürer, bitince seviye artar.
 */
import {
  FACILITY_MAX_LEVEL,
  type ClubFacilities,
  type Facility,
  type FacilityKind,
  type FacilityLevel,
} from "@kagz/shared";
import { financeOf } from "./auction";
import { clubs } from "./data";
import { addTransaction } from "./economy";

const CONSTRUCTION_DAYS = 30;
const DAY = 86_400_000;

const STADIUM_CAPACITY = [12_000, 18_000, 25_000, 32_000, 40_000];
const STADIUM_COST = [0, 2_500_000, 4_000_000, 6_000_000, 9_000_000];
const STADIUM_UPKEEP = [200_000, 350_000, 550_000, 800_000, 1_100_000];
const ACADEMY_COST = [0, 1_500_000, 2_500_000, 4_000_000, 6_000_000];
const ACADEMY_UPKEEP = [150_000, 250_000, 400_000, 600_000, 850_000];
/** GAME_DESIGN › PAF takım ve altyapı tablosu. */
const ACADEMY_YOUTH = [
  { perSeason: 3, averagePotential: 52, wonderkidPercent: 1 },
  { perSeason: 4, averagePotential: 56, wonderkidPercent: 2 },
  { perSeason: 4, averagePotential: 60, wonderkidPercent: 3 },
  { perSeason: 5, averagePotential: 63, wonderkidPercent: 4 },
  { perSeason: 6, averagePotential: 65, wonderkidPercent: 5 },
];

const levels = (kind: FacilityKind): FacilityLevel[] =>
  Array.from({ length: FACILITY_MAX_LEVEL }, (_, i) => ({
    level: i + 1,
    upgradeCost: (kind === "stadium" ? STADIUM_COST : ACADEMY_COST)[i]!,
    upkeepPerSeason: (kind === "stadium" ? STADIUM_UPKEEP : ACADEMY_UPKEEP)[i]!,
    capacity: kind === "stadium" ? STADIUM_CAPACITY[i]! : null,
    youth: kind === "academy" ? ACADEMY_YOUTH[i]! : null,
  }));

interface State {
  level: number;
  construction: { toLevel: number; startedAt: number; completesAt: number } | null;
}
const state = new Map<string, State>();
const key = (clubId: string, kind: FacilityKind) => `${clubId}:${kind}`;

export function resetFacilities() {
  state.clear();
  clubs.forEach((c, ci) => {
    state.set(key(c.id, "stadium"), { level: 1 + (ci % 3), construction: null });
    state.set(key(c.id, "academy"), { level: 1 + ((ci + 1) % 2), construction: null });
  });
}
resetFacilities();

function current(clubId: string, kind: FacilityKind, now: number): State {
  const s = state.get(key(clubId, kind)) ?? { level: 1, construction: null };
  if (s.construction && s.construction.completesAt <= now) {
    s.level = s.construction.toLevel;
    s.construction = null;
  }
  state.set(key(clubId, kind), s);
  return s;
}

function facility(clubId: string, kind: FacilityKind, now: number): Facility {
  const s = current(clubId, kind, now);
  return {
    kind,
    level: s.level,
    construction: s.construction && {
      toLevel: s.construction.toLevel,
      startedAt: new Date(s.construction.startedAt).toISOString(),
      completesAt: new Date(s.construction.completesAt).toISOString(),
    },
    levels: levels(kind),
  };
}

export function clubFacilities(clubId: string, isOwner: boolean, now = Date.now()): ClubFacilities {
  return {
    clubId,
    stadium: facility(clubId, "stadium", now),
    academy: facility(clubId, "academy", now),
    available: isOwner ? financeOf(clubId, now).available : null,
    constructionDays: CONSTRUCTION_DAYS,
  };
}

export type UpgradeOutcome =
  { ok: true; facilities: ClubFacilities } | { ok: false; code: string; message: string };

export function upgradeFacility(
  clubId: string,
  kind: FacilityKind,
  now = Date.now(),
): UpgradeOutcome {
  const s = current(clubId, kind, now);
  if (s.construction) {
    return { ok: false, code: "under_construction", message: "Bu tesiste inşaat sürüyor" };
  }
  if (s.level >= FACILITY_MAX_LEVEL) {
    return { ok: false, code: "max_level", message: "Tesis en üst seviyede" };
  }
  const to = s.level + 1;
  const cost = levels(kind)[to - 1]!.upgradeCost;
  if (financeOf(clubId, now).available < cost) {
    return { ok: false, code: "insufficient_funds", message: "Bütçe inşaata yetmiyor" };
  }
  addTransaction(clubId, {
    id: `${clubId}-${kind}-${to}`,
    at: new Date(now).toISOString(),
    kind: "investment",
    amount: -cost,
    description: `${kind === "stadium" ? "Stadyum" : "Altyapı tesisi"} ${to}. seviye inşaatı`,
  });
  s.construction = { toLevel: to, startedAt: now, completesAt: now + CONSTRUCTION_DAYS * DAY };
  return { ok: true, facilities: clubFacilities(clubId, true, now) };
}
