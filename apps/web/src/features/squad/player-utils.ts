import {
  ATTRIBUTE_LABELS,
  keyAttributesFor,
  type AttributeKey,
  type Attributes,
  type PlayerPublic,
  type Position,
} from "@kagz/shared";
import { attributeBand, BAND_TEXT } from "@/lib/rating";

/** Açık artırma süzgecinin mevki grupları. */
export type PositionGroup = "GK" | "DEF" | "MID" | "ATT";

export function positionGroup(p: Position): PositionGroup {
  if (p === "GK") return "GK";
  if (p === "CB" || p === "LB" || p === "RB") return "DEF";
  if (p === "DM" || p === "CM" || p === "AM" || p === "LM" || p === "RM") return "MID";
  return "ATT";
}

export function readAttribute(a: Attributes, key: AttributeKey): number {
  for (const group of Object.values(a) as Record<string, number>[]) {
    if (key in group) return group[key]!;
  }
  return 0;
}

/** Kart ve tabloda öne çıkan 4 özellik: mevkinin MY'sinde en ağır olanlar. */
export function keyAttributes(player: PlayerPublic) {
  return keyAttributesFor(player.position).map((key) => ({
    key,
    label: ATTRIBUTE_LABELS[key],
    value: readAttribute(player.attributes, key),
  }));
}

/** Özellik değeri rengi (ham 1–20; beş bant, bkz. lib/rating.ts). */
export const attributeTone = (v: number): string => BAND_TEXT[attributeBand(v)];

export const fullName = (p: Pick<PlayerPublic, "firstName" | "lastName">) =>
  `${p.firstName} ${p.lastName}`;
