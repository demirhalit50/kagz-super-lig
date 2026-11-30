import {
  ATTRIBUTE_LABELS,
  type AttributeKey,
  type Attributes,
  type PlayerPublic,
  type Position,
} from "@kagz/shared";

/** Kart ve tabloda gösterilecek öne çıkan özellikler (mevkiye göre). */
const KEY_ATTRIBUTES: Record<"GK" | "DEF" | "MID" | "ATT", AttributeKey[]> = {
  GK: ["reflexes", "gkPositioning", "handling", "rushingOut"],
  DEF: ["tackling", "positioning", "heading", "pace"],
  MID: ["passing", "vision", "workRate", "dribbling"],
  ATT: ["shooting", "dribbling", "pace", "composure"],
};

export function positionGroup(p: Position): keyof typeof KEY_ATTRIBUTES {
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

export function keyAttributes(player: PlayerPublic) {
  return KEY_ATTRIBUTES[positionGroup(player.position)].map((key) => ({
    key,
    label: ATTRIBUTE_LABELS[key],
    value: readAttribute(player.attributes, key),
  }));
}

/** Özellik değeri rengi (1–20). */
export function attributeTone(v: number): string {
  if (v >= 16) return "text-success";
  if (v >= 12) return "text-foreground";
  if (v >= 8) return "text-muted";
  return "text-danger";
}

export const fullName = (p: Pick<PlayerPublic, "firstName" | "lastName">) =>
  `${p.firstName} ${p.lastName}`;
