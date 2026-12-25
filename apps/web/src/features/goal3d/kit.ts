import type { Crest, KitDesign } from "@kagz/shared";
import { collarColorOf } from "@/components/Kit";
import type { Kit } from "./players";

/** Giyilen forma (GAME_DESIGN › Forma tasarımı): desen, kol, yaka ve sırt numarası da görünür. */
export function fromDesign(k: KitDesign): Kit {
  return {
    primary: k.base,
    secondary: k.patternColor,
    pattern: k.pattern,
    sleeve: k.sleeveColor,
    collar: k.collar,
    collarColor: collarColorOf(k),
    numberColor: k.numberColor,
    ...(k.imageUrl ? { imageUrl: k.imageUrl } : {}),
    ...(k.backImageUrl ? { backImageUrl: k.backImageUrl } : {}),
  };
}

/**
 * Formanın göğsündeki arma (kullanıcı isteği, 2026-12-19): kulübün arması; özel arması yoksa maç
 * kartlarındaki gibi kulüp renklerinde kısa adlı kalkan (`crest-texture.tsx` dokuya çizer).
 */
export interface KitCrest {
  crest?: Crest;
  shortName: string;
  primaryColor: string;
  secondaryColor: string;
}

export function kitCrestOf(club: KitCrest | undefined): KitCrest | undefined {
  if (!club) return undefined;
  return {
    ...(club.crest ? { crest: club.crest } : {}),
    shortName: club.shortName,
    primaryColor: club.primaryColor,
    secondaryColor: club.secondaryColor,
  };
}
