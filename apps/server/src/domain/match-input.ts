import { createHash } from "node:crypto";
import { matchInputPreimage, type MatchInput } from "@kagz/shared";

/**
 * Girdi taahhüdü (GAME_DESIGN › Doğrulanabilir maçlar): kilit anında dondurulan girdinin özeti.
 * Gizli maç seed'iyle tuzlanır; böylece özet yayımlansa da girdi (rakibin taktiği) deneme
 * yanılmayla bulunamaz. Maçtan sonra seed ve girdi açıklanınca herkes aynı özeti hesaplar.
 */
export function hashMatchInput(seed: string, input: MatchInput): string {
  return createHash("sha256").update(matchInputPreimage(seed, input)).digest("hex");
}
