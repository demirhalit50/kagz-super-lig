import { loadKitCloth } from "./kit-cloth";
import { kitWithImage } from "./kit-image";
import type { Kit } from "./players";

/** Yavaş bağlantıda maç bekletilmez: süre dolarsa şablonla açılır, görsel gelince giyilir. */
const PATIENCE = 3000;

/**
 * Yüklenen formaların rengi ve kumaşı sahne kurulmadan hazır olur: ilk karede doğru forma görünür,
 * kaleci ve hakemin rengi de gerçek formaya göre seçilir.
 */
export async function prepareKits(kits: readonly Kit[], low: boolean): Promise<void> {
  const jobs = kits.flatMap((kit) => [kitWithImage(kit), loadKitCloth(kit, low)]);
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    Promise.allSettled(jobs),
    new Promise((done) => {
      timer = setTimeout(done, PATIENCE);
    }),
  ]);
  clearTimeout(timer);
}
