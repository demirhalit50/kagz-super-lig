import type { KitDesign } from "@kagz/shared";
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
  };
}
