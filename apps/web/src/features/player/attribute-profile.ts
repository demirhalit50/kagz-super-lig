import { ATTRIBUTE_LABELS, type AttributeKey, type PlayerPublic } from "@kagz/shared";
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

/**
 * Saha oyuncusu: FIFA kartındaki gibi altı grup. 16 saha özelliğinin her biri bir grupta.
 * Hız köşesi yalnızca hız özelliğidir (Hamıbıra isteği, 2026-12-09): çeviklikle ortalaması alınınca
 * hızı 90 olan oyuncuda köşe 80 yazıyor, aynı adlı özellikle çelişiyordu. Çeviklik Dribling'de.
 */
export const OUTFIELD_AXES: readonly RadarAxis[] = [
  { key: "pace", label: "Hız", keys: ["pace"] },
  { key: "shooting", label: "Şut", keys: ["shooting", "composure"] },
  { key: "passing", label: "Pas", keys: ["passing", "vision", "crossing", "decisions"] },
  { key: "dribbling", label: "Dribling", keys: ["dribbling", "firstTouch", "agility"] },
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

/**
 * Birden çok özelliğin ortalaması olan köşeler ve içerikleri ("Şut": "Şut + Soğukkanlılık").
 * Köşenin adı içindeki özelliklerden biriyle aynı olabildiği için grafiğin altında açıklanır.
 */
export const groupedAxes = (axes: readonly RadarAxis[]) =>
  axes
    .filter((a) => a.keys.length > 1)
    .map((a) => ({
      key: a.key,
      label: a.label,
      parts: a.keys.map((k) => ATTRIBUTE_LABELS[k]).join(" + "),
    }));

export interface RadarPoint {
  key: string;
  label: string;
  /** Grubun ortalaması, ham ölçekte (1–20, yuvarlanmamış); ekranda ×5 ve tam sayı. */
  value: number;
}

/** Oyuncunun eksen değerleri (`axes` verilmezse mevkisine göre). */
export function attributeProfile(
  player: Pick<PlayerPublic, "position" | "attributes">,
  axes: readonly RadarAxis[] = radarAxes(player),
): RadarPoint[] {
  return axes.map((axis) => {
    const sum = axis.keys.reduce((s, k) => s + readAttribute(player.attributes, k), 0);
    return { key: axis.key, label: axis.label, value: sum / axis.keys.length };
  });
}

/**
 * Takım altıgeni: saha oyuncularının eksen değerlerinin ortalaması (ham ölçekte, yuvarlanmamış).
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
    return { key: axis.key, label: axis.label, value: sum / field.length };
  });
}
