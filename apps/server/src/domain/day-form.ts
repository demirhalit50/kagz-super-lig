import { createHash } from "node:crypto";
import { dayFormFromDigest, dayFormPreimage, type DayForm } from "@kagz/shared";

/**
 * Oyuncunun bir maçtaki günün formu (−2…+2): maçın gizli seed'inden türetilir (shared
 * `condition.ts`). Aynı maç ve oyuncu için her zaman aynıdır; seed değişmeden kimse değiştiremez
 * ve seed'in özeti fikstür üretilirken yayımlanmıştır. Ayrı bir alan adıyla (`kagz-day-form:v1`)
 * özetlendiği için formlar motorun rastgele sayıları hakkında bilgi vermez.
 */
export function dayForm(seed: string, playerId: string): DayForm {
  return dayFormFromDigest(
    createHash("sha256").update(dayFormPreimage(seed, playerId), "utf8").digest("hex"),
  );
}
