import type { AttributeKey, PlayerPublic } from "@kagz/shared";
import { readAttribute } from "@/features/squad/player-utils";

/**
 * Özellik altıgeninin ekseni: birkaç özelliğin ortalaması (1–20). Yalnızca görsel bir özet;
 * maç motoru bu grupları kullanmaz, ayrıntılı liste altta durur.
 */
export interface RadarAxis {
  key: string;
  label: string;
  keys: readonly AttributeKey[];
}

/** Saha oyuncusu: FIFA kartındaki gibi altı grup. 16 saha özelliğinin her biri bir grupta. */
export const OUTFIELD_AXES: readonly RadarAxis[] = [
  { key: "pace", label: "Hız", keys: ["pace", "agility"] },
  { key: "shooting", label: "Şut", keys: ["shooting", "composure"] },
  { key: "passing", label: "Pas", keys: ["passing", "vision", "crossing", "decisions"] },
  { key: "dribbling", label: "Dribling", keys: ["dribbling", "firstTouch"] },
  { key: "defending", label: "Savunma", keys: ["tackling", "positioning", "heading"] },
  { key: "physical", label: "Fizik", keys: ["strength", "stamina", "workRate"] },
];

/** Kaleci: dört kalecilik özelliği tek tek, yanında oyun kurma ve soğukkanlılık. */
export const GOALKEEPER_AXES: readonly RadarAxis[] = [
  { key: "reflexes", label: "Refleks", keys: ["reflexes"] },
  { key: "handling", label: "Elle kontrol", keys: ["handling"] },
  { key: "gkPositioning", label: "Yer tutma", keys: ["gkPositioning"] },
  { key: "rushingOut", label: "Çıkış", keys: ["rushingOut"] },
  { key: "distribution", label: "Pas", keys: ["passing", "vision"] },
  { key: "mind", label: "Zihin", keys: ["decisions", "composure"] },
];

export const radarAxes = (player: Pick<PlayerPublic, "position">) =>
  player.position === "GK" ? GOALKEEPER_AXES : OUTFIELD_AXES;

export interface RadarPoint {
  key: string;
  label: string;
  /** Grubun ortalaması (1–20): oyuncuda tam sayıya, takımda bir ondalığa yuvarlanmış. */
  value: number;
}

/** Oyuncunun eksen değerleri (`axes` verilmezse mevkisine göre). */
export function attributeProfile(
  player: Pick<PlayerPublic, "position" | "attributes">,
  axes: readonly RadarAxis[] = radarAxes(player),
): RadarPoint[] {
  return axes.map((axis) => {
    const sum = axis.keys.reduce((s, k) => s + readAttribute(player.attributes, k), 0);
    return { key: axis.key, label: axis.label, value: Math.round(sum / axis.keys.length) };
  });
}

/**
 * Takım altıgeni: saha oyuncularının eksen değerlerinin ortalaması, bir ondalığa yuvarlanmış.
 * Kaleciler sayılmaz (eksenleri farklı). Saha oyuncusu yoksa null.
 */
export function teamProfile(
  players: readonly Pick<PlayerPublic, "position" | "attributes">[],
): RadarPoint[] | null {
  const field = players.filter((p) => p.position !== "GK");
  if (field.length === 0) return null;
  return OUTFIELD_AXES.map((axis) => {
    const sum = field.reduce(
      (s, p) =>
        s + axis.keys.reduce((t, k) => t + readAttribute(p.attributes, k), 0) / axis.keys.length,
      0,
    );
    return { key: axis.key, label: axis.label, value: Math.round((sum / field.length) * 10) / 10 };
  });
}
