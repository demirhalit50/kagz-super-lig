/**
 * Mock tesisler. Kapasite, yükseltme bedeli, bakım ve scout ağı sunucu varsayılanlarının
 * kopyasıdır (`settings` › `facility.*`; GAME_DESIGN › Stadyum ve altyapı tabloları). İnşaat
 * sunucudaki gibi seviyeye göre 3, 5, 7, 10 gün sürer, bitince seviye artar. Altyapının getirdiği
 * gençlerin kalitesi sunucudaki gibi seviyeden değil, kulübün genç yetenek avcısından gelir.
 */
import {
  FACILITY_MAX_LEVEL,
  type ClubFacilities,
  type Facility,
  type FacilityAnyKind,
  type FacilityLevel,
} from "@kagz/shared";
import { financeOf } from "./auction";
import { clubs } from "./data";
import { addTransaction } from "./economy";
import { scoutOutlook, scoutAbilityOf } from "./scout";

/** 2., 3., 4. ve 5. seviyenin inşaat süresi (gün; sunucu varsayılanı). */
const CONSTRUCTION_DAYS = [3, 5, 7, 10];
const DAY = 86_400_000;

const STADIUM_CAPACITY = [12_000, 18_000, 25_000, 32_000, 40_000];
const STADIUM_COST = [0, 2_500_000, 4_000_000, 6_000_000, 9_000_000];
const STADIUM_UPKEEP = [200_000, 350_000, 550_000, 800_000, 1_100_000];
const ACADEMY_COST = [0, 1_500_000, 2_500_000, 4_000_000, 6_000_000];
const ACADEMY_UPKEEP = [150_000, 250_000, 400_000, 600_000, 850_000];
/** GAME_DESIGN › PAF takım ve altyapı tablosu: seviyeye göre gelen genç (`youth.intakeCount`). */
const ACADEMY_INTAKE = [3, 4, 4, 5, 6];

/** GAME_DESIGN › Scout ağı tablosu (Hamıbıra onayı, 2026-12-09). */
const SCOUT_COST = [0, 1_000_000, 1_750_000, 2_750_000, 4_000_000];
const SCOUT_UPKEEP = [100_000, 175_000, 275_000, 400_000, 575_000];
const SCOUT_SHORTLIST = [
  { candidates: 3, levelShift: 0 },
  { candidates: 3, levelShift: 0.5 },
  { candidates: 4, levelShift: 1 },
  { candidates: 4, levelShift: 1.5 },
  { candidates: 5, levelShift: 2 },
];
const COST = { stadium: STADIUM_COST, academy: ACADEMY_COST, scoutNetwork: SCOUT_COST };
const UPKEEP = { stadium: STADIUM_UPKEEP, academy: ACADEMY_UPKEEP, scoutNetwork: SCOUT_UPKEEP };
const NAMES = { stadium: "Stadyum", academy: "Altyapı tesisi", scoutNetwork: "Scout ağı" };

/** Altyapının getirdiği gençler: sayı seviyeden, kalite kulübün avcısından (sunucudaki gibi). */
function academyYouth(clubId: string, i: number) {
  const outlook = scoutOutlook(scoutAbilityOf(clubId), { count: 0, fill: 0 });
  return {
    perSeason: ACADEMY_INTAKE[i]!,
    averagePotential: Math.round(outlook.averagePotential),
    wonderkidPercent: Math.round(outlook.wonderkidChance * 1000) / 10,
  };
}

const levels = (kind: FacilityAnyKind, clubId: string): FacilityLevel[] =>
  Array.from({ length: FACILITY_MAX_LEVEL }, (_, i) => ({
    level: i + 1,
    upgradeCost: COST[kind][i]!,
    upkeepPerSeason: UPKEEP[kind][i]!,
    constructionDays: i === 0 ? 0 : CONSTRUCTION_DAYS[i - 1]!,
    capacity: kind === "stadium" ? STADIUM_CAPACITY[i]! : null,
    youth: kind === "academy" ? academyYouth(clubId, i) : null,
    shortlist: kind === "scoutNetwork" ? SCOUT_SHORTLIST[i]! : null,
  }));

interface State {
  level: number;
  construction: { toLevel: number; startedAt: number; completesAt: number } | null;
}
const state = new Map<string, State>();
const key = (clubId: string, kind: FacilityAnyKind) => `${clubId}:${kind}`;

export function resetFacilities() {
  state.clear();
  clubs.forEach((c, ci) => {
    state.set(key(c.id, "stadium"), { level: 1 + (ci % 3), construction: null });
    state.set(key(c.id, "academy"), { level: 1 + ((ci + 1) % 2), construction: null });
    state.set(key(c.id, "scoutNetwork"), { level: 1, construction: null });
  });
}
resetFacilities();

function current(clubId: string, kind: FacilityAnyKind, now: number): State {
  const s = state.get(key(clubId, kind)) ?? { level: 1, construction: null };
  if (s.construction && s.construction.completesAt <= now) {
    s.level = s.construction.toLevel;
    s.construction = null;
  }
  state.set(key(clubId, kind), s);
  return s;
}

function facility(clubId: string, kind: FacilityAnyKind, now: number): Facility {
  const s = current(clubId, kind, now);
  return {
    kind,
    level: s.level,
    construction: s.construction && {
      toLevel: s.construction.toLevel,
      startedAt: new Date(s.construction.startedAt).toISOString(),
      completesAt: new Date(s.construction.completesAt).toISOString(),
    },
    levels: levels(kind, clubId),
  };
}

export function clubFacilities(clubId: string, isOwner: boolean, now = Date.now()): ClubFacilities {
  return {
    clubId,
    stadium: facility(clubId, "stadium", now),
    academy: facility(clubId, "academy", now),
    scoutNetwork: facility(clubId, "scoutNetwork", now),
    available: isOwner ? financeOf(clubId, now).available : null,
  };
}

export type UpgradeOutcome =
  { ok: true; facilities: ClubFacilities } | { ok: false; code: string; message: string };

export function upgradeFacility(
  clubId: string,
  kind: FacilityAnyKind,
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
  const cost = levels(kind, clubId)[to - 1]!.upgradeCost;
  if (financeOf(clubId, now).available < cost) {
    return { ok: false, code: "insufficient_funds", message: "Bütçe inşaata yetmiyor" };
  }
  addTransaction(clubId, {
    id: `${clubId}-${kind}-${to}`,
    at: new Date(now).toISOString(),
    kind: "investment",
    amount: -cost,
    description: `${NAMES[kind]} ${to}. seviye inşaatı`,
  });
  const days = levels(kind, clubId)[to - 1]!.constructionDays;
  s.construction = { toLevel: to, startedAt: now, completesAt: now + days * DAY };
  return { ok: true, facilities: clubFacilities(clubId, true, now) };
}

/** Kulübün scout ağı seviyesi ve o seviyenin aday sayısı / kayması (antrenör aday listesi için). */
export function scoutNetworkOf(clubId: string, now = Date.now()) {
  const level = current(clubId, "scoutNetwork", now).level;
  return { level, ...SCOUT_SHORTLIST[level - 1]! };
}
