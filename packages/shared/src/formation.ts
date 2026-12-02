import type { Position } from "./player";
import { ROLES, type Formation, type Role, type UpcomingFormation } from "./tactic";

/**
 * Formasyon yuvaları: mevki, varsayılan rol ve sahadaki yer. Taktik ekranı bunu kullanır.
 * Koordinatlar takıma görelidir: x 0 = kendi kale çizgisi, 1 = rakip kale çizgisi;
 * y 0 = sol kanat, 1 = sağ kanat (hücum yönüne bakarken).
 *
 * DİKKAT: Motor `packages/engine/src/formations.ts` içinde aynı tablonun kendi kopyasını tutar
 * (motorun shared'a çalışma zamanı bağımlılığı yok). İki tablo `apps/web/src/mocks/formation-sync.test.ts`
 * ile karşılaştırılır; birini değiştiren diğerini de değiştirmeli.
 */
export interface FormationSlotLayout {
  position: Position;
  role: Role;
  x: number;
  y: number;
}

const GK: FormationSlotLayout = { position: "GK", role: "goalkeeper", x: 0.04, y: 0.5 };
const back4: FormationSlotLayout[] = [
  { position: "LB", role: "fullBack", x: 0.2, y: 0.12 },
  { position: "CB", role: "centralDefender", x: 0.17, y: 0.37 },
  { position: "CB", role: "centralDefender", x: 0.17, y: 0.63 },
  { position: "RB", role: "fullBack", x: 0.2, y: 0.88 },
];
const twoStrikers: FormationSlotLayout[] = [
  { position: "ST", role: "targetMan", x: 0.56, y: 0.4 },
  { position: "ST", role: "poacher", x: 0.56, y: 0.6 },
];

export const FORMATION_LAYOUTS: Record<Formation, FormationSlotLayout[]> = {
  "4-4-2": [
    GK,
    ...back4,
    { position: "LM", role: "classicWinger", x: 0.38, y: 0.12 },
    { position: "CM", role: "boxToBox", x: 0.36, y: 0.38 },
    { position: "CM", role: "playmaker", x: 0.36, y: 0.62 },
    { position: "RM", role: "classicWinger", x: 0.38, y: 0.88 },
    ...twoStrikers,
  ],
  "4-3-3": [
    GK,
    ...back4,
    { position: "DM", role: "anchor", x: 0.3, y: 0.5 },
    { position: "CM", role: "boxToBox", x: 0.38, y: 0.3 },
    { position: "CM", role: "playmaker", x: 0.38, y: 0.7 },
    { position: "LW", role: "invertedWinger", x: 0.55, y: 0.15 },
    { position: "ST", role: "poacher", x: 0.58, y: 0.5 },
    { position: "RW", role: "invertedWinger", x: 0.55, y: 0.85 },
  ],
  "4-2-3-1": [
    GK,
    ...back4,
    { position: "DM", role: "anchor", x: 0.31, y: 0.38 },
    { position: "DM", role: "deepPlaymaker", x: 0.31, y: 0.62 },
    { position: "LW", role: "classicWinger", x: 0.48, y: 0.15 },
    { position: "AM", role: "advancedPlaymaker", x: 0.47, y: 0.5 },
    { position: "RW", role: "classicWinger", x: 0.48, y: 0.85 },
    { position: "ST", role: "targetMan", x: 0.6, y: 0.5 },
  ],
  "3-5-2": [
    GK,
    { position: "CB", role: "centralDefender", x: 0.17, y: 0.25 },
    { position: "CB", role: "ballPlayingDefender", x: 0.15, y: 0.5 },
    { position: "CB", role: "centralDefender", x: 0.17, y: 0.75 },
    { position: "LM", role: "classicWinger", x: 0.36, y: 0.08 },
    { position: "CM", role: "boxToBox", x: 0.36, y: 0.33 },
    { position: "DM", role: "anchor", x: 0.3, y: 0.5 },
    { position: "CM", role: "playmaker", x: 0.36, y: 0.67 },
    { position: "RM", role: "classicWinger", x: 0.36, y: 0.92 },
    ...twoStrikers,
  ],
  "5-3-2": [
    GK,
    { position: "LB", role: "wingBack", x: 0.22, y: 0.08 },
    { position: "CB", role: "centralDefender", x: 0.16, y: 0.3 },
    { position: "CB", role: "ballPlayingDefender", x: 0.15, y: 0.5 },
    { position: "CB", role: "centralDefender", x: 0.16, y: 0.7 },
    { position: "RB", role: "wingBack", x: 0.22, y: 0.92 },
    { position: "CM", role: "boxToBox", x: 0.36, y: 0.3 },
    { position: "CM", role: "playmaker", x: 0.34, y: 0.5 },
    { position: "CM", role: "ballWinner", x: 0.36, y: 0.7 },
    ...twoStrikers,
  ],
};

/**
 * Paket 2'nin yeni formasyonları (GAME_DESIGN › Paket 2 ayrıntıları). Motor `formations.ts`
 * kopyasına eklenince `FORMATIONS`'a taşınır (ROADMAP Notlar, @B); o zamana kadar taktikte seçilemez.
 */
export const UPCOMING_FORMATION_LAYOUTS: Record<UpcomingFormation, FormationSlotLayout[]> = {
  "4-1-4-1": [
    GK,
    ...back4,
    { position: "DM", role: "anchor", x: 0.29, y: 0.5 },
    { position: "LM", role: "classicWinger", x: 0.42, y: 0.12 },
    { position: "CM", role: "boxToBox", x: 0.4, y: 0.37 },
    { position: "CM", role: "playmaker", x: 0.4, y: 0.63 },
    { position: "RM", role: "classicWinger", x: 0.42, y: 0.88 },
    { position: "ST", role: "targetMan", x: 0.6, y: 0.5 },
  ],
  "4-4-1-1": [
    GK,
    ...back4,
    { position: "LM", role: "classicWinger", x: 0.38, y: 0.12 },
    { position: "CM", role: "boxToBox", x: 0.36, y: 0.38 },
    { position: "CM", role: "playmaker", x: 0.36, y: 0.62 },
    { position: "RM", role: "classicWinger", x: 0.38, y: 0.88 },
    { position: "AM", role: "shadowStriker", x: 0.5, y: 0.5 },
    { position: "ST", role: "poacher", x: 0.6, y: 0.5 },
  ],
  "3-4-3": [
    GK,
    { position: "CB", role: "centralDefender", x: 0.17, y: 0.25 },
    { position: "CB", role: "ballPlayingDefender", x: 0.15, y: 0.5 },
    { position: "CB", role: "centralDefender", x: 0.17, y: 0.75 },
    { position: "LM", role: "classicWinger", x: 0.36, y: 0.1 },
    { position: "CM", role: "boxToBox", x: 0.35, y: 0.38 },
    { position: "CM", role: "playmaker", x: 0.35, y: 0.62 },
    { position: "RM", role: "classicWinger", x: 0.36, y: 0.9 },
    { position: "LW", role: "invertedWinger", x: 0.55, y: 0.18 },
    { position: "ST", role: "poacher", x: 0.6, y: 0.5 },
    { position: "RW", role: "invertedWinger", x: 0.55, y: 0.82 },
  ],
  "5-4-1": [
    GK,
    { position: "LB", role: "wingBack", x: 0.22, y: 0.08 },
    { position: "CB", role: "centralDefender", x: 0.16, y: 0.3 },
    { position: "CB", role: "ballPlayingDefender", x: 0.15, y: 0.5 },
    { position: "CB", role: "centralDefender", x: 0.16, y: 0.7 },
    { position: "RB", role: "wingBack", x: 0.22, y: 0.92 },
    { position: "LM", role: "classicWinger", x: 0.38, y: 0.15 },
    { position: "CM", role: "ballWinner", x: 0.35, y: 0.4 },
    { position: "CM", role: "playmaker", x: 0.35, y: 0.6 },
    { position: "RM", role: "classicWinger", x: 0.38, y: 0.85 },
    { position: "ST", role: "targetMan", x: 0.58, y: 0.5 },
  ],
  "4-3-1-2": [
    GK,
    ...back4,
    { position: "CM", role: "boxToBox", x: 0.36, y: 0.3 },
    { position: "DM", role: "anchor", x: 0.31, y: 0.5 },
    { position: "CM", role: "playmaker", x: 0.36, y: 0.7 },
    { position: "AM", role: "advancedPlaymaker", x: 0.47, y: 0.5 },
    ...twoStrikers,
  ],
  "4-2-2-2": [
    GK,
    ...back4,
    { position: "DM", role: "anchor", x: 0.31, y: 0.38 },
    { position: "DM", role: "deepPlaymaker", x: 0.31, y: 0.62 },
    { position: "AM", role: "shadowStriker", x: 0.46, y: 0.25 },
    { position: "AM", role: "advancedPlaymaker", x: 0.46, y: 0.75 },
    ...twoStrikers,
  ],
};

/**
 * Mevkiye göre seçilebilen roller (GAME_DESIGN: "her mevki için 2–3 rol").
 * Liste GAME_DESIGN'da ayrıntılı değil; Halit'in onayıyla motorun varsayılan rolleri esas alındı.
 */
export const POSITION_ROLES: Record<Position, readonly Role[]> = {
  GK: ["goalkeeper", "sweeperKeeper"],
  CB: ["centralDefender", "ballPlayingDefender"],
  LB: ["fullBack", "wingBack"],
  RB: ["fullBack", "wingBack"],
  DM: ["anchor", "deepPlaymaker", "ballWinner"],
  CM: ["boxToBox", "playmaker", "ballWinner"],
  AM: ["advancedPlaymaker", "shadowStriker"],
  LM: ["classicWinger", "invertedWinger"],
  RM: ["classicWinger", "invertedWinger"],
  LW: ["classicWinger", "invertedWinger"],
  RW: ["classicWinger", "invertedWinger"],
  ST: ["targetMan", "poacher", "falseNine"],
};

/** Her rol en az bir mevkide kullanılabilir mi (test için). */
export const rolesWithoutPosition = (): Role[] =>
  ROLES.filter((r) => !Object.values(POSITION_ROLES).some((list) => list.includes(r)));
