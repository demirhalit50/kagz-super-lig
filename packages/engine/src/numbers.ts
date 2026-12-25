import type { Formation, TeamInstructions } from "@kagz/shared";
import { FORMATION_SLOTS } from "./formations";
import { MODEL, ROLE_BIAS } from "./model";
import { attackShape, defendShape } from "./shape";
import { BANDS, LANES, mirrorZone, zoneCenter, zoneKey, type Zone } from "./zones";

/**
 * Formasyonda sayı üstünlüğü (GAME_DESIGN › Formasyonda sayı üstünlüğü, motor 0.44.0; ağırlıklar
 * motor 0.54.0'da yarıya indi).
 *
 * Bölgenin savunma ve hücum gücü oradaki oyuncuların özellik ortalamasıdır (`team.ts`): kim
 * olduğu sayılır, kaç kişi olduğu sayılmaz. Bu modül son üçte birde sayıyı da katar:
 *
 * - **Hücumda** saldıranın bölgedeki adam yoğunluğu (oyuncuların bölge ortasına yakınlığı):
 *   4-3-3 ve 3-4-3 kanattan, 4-3-1-2 ortadan kalabalık gelir; 5-4-1 tek forvetle az adam taşır.
 * - **Savunmada** topun gerisinde (kendi kalesi tarafında), o şeride yakın kaç adam olduğu: 5'li
 *   savunma ceza sahasında ve önünde kalabalıktır, 3'lü savunmanın kanat arkası boştur.
 *
 * Saldıranın hedef bölgesi son üçte birdeyse (bant ≥ `numbers.fromBand`) pas, çalım, orta ve uzun
 * topun başarı oranı (hücum oranı)^`attack` / (savunma oranı)^`defence` ile çarpılır (ağırlıklar ×
 * taktik gücü). Oranlar referans formasyona (4-4-2) göredir: iki takım da 4-4-2 oynarsa çarpan 1.
 *
 * Yoğunluk yalnızca formasyondan gelir: yuvaların dengeli talimatlarla ve varsayılan rolleriyle
 * yerleşimi, top bölgenin ortasındayken. Talimatlar, roller ve oyuncular sayıyı değiştirmez (onların
 * etkisi başka yerdedir). Rastgele sayı tüketmez.
 */

const REFERENCE: Formation = "4-4-2";

const BALANCED: TeamInstructions = {
  mentality: 3,
  pressing: 3,
  defensiveLine: 3,
  tempo: 3,
  width: 3,
  passingStyle: 3,
};

interface Presence {
  /** Bölge başına (`zoneKey`, takımın kendi bakışından) hücumdaki adam yoğunluğu. */
  attack: number[];
  /** Bölge başına (`zoneKey`, takımın kendi bakışından) topun gerisindeki adam sayısı. */
  defend: number[];
}

/** Hücumcunun bölgeye yakınlığı: bölge ortasına uzaklığın Gauss çekirdeği (1 = tam ortada). */
function near(dx: number, dy: number, spread: number): number {
  return Math.exp(-(dx * dx + 0.5 * dy * dy) / (2 * spread * spread));
}

/**
 * Savunmacının topun gerisinde sayılma payı (0–1): topla kendi kalesi arasında olma (yumuşak
 * kenarlı) × şeride yakınlık (Gauss, `lateral` genişliğinde).
 */
function behindBall(ballX: number, x: number, dy: number): number {
  const N = MODEL.numbers;
  return Math.exp(-(dy * dy) / (2 * N.lateral * N.lateral)) / (1 + Math.exp((x - ballX) / N.edge));
}

function presenceOf(formation: Formation): Presence {
  const slots = FORMATION_SLOTS[formation];
  const attack: number[] = [];
  const defend: number[] = [];
  for (const band of BANDS) {
    for (const lane of LANES) {
      const zone: Zone = { band, lane };
      const [zx, zy] = zoneCenter(zone);
      let a = 0;
      let d = 0;
      // Kaleci sayılmaz.
      for (let i = 1; i < slots.length; i++) {
        const slot = slots[i]!;
        const [ax, ay] = attackShape(slot, ROLE_BIAS[slot.role], BALANCED, zx, 1);
        a += near(ax - zx, ay - zy, MODEL.numbers.spread);
        const [dx, dy] = defendShape(slot, BALANCED, zx, zy);
        d += behindBall(zx, dx, dy - zy);
      }
      attack[zoneKey(zone)] = a;
      defend[zoneKey(zone)] = d;
    }
  }
  return { attack, defend };
}

// Yoğunluk tablosu yalnızca formasyona ve `numbers`'ın şekil sayılarına bağlıdır; bir kez
// hesaplanır, sayılar değişince (ayar denemeleri) yenilenir.
let cachedKey = "";
const cache = new Map<Formation, Presence>();

function presence(formation: Formation): Presence {
  const N = MODEL.numbers;
  const key = `${N.spread}|${N.lateral}|${N.edge}`;
  if (key !== cachedKey) {
    cache.clear();
    cachedKey = key;
  }
  let p = cache.get(formation);
  if (!p) {
    p = presenceOf(formation);
    cache.set(formation, p);
  }
  return p;
}

/**
 * Saldıranın `zone`'daki (kendi bakışından) sayı oranları, referans eşleşmeye göre: `attack`
 * saldıranın oradaki yoğunluğu / 4-4-2'ninki, `defence` savunanın aynı yerde (kendi bakışından
 * aynalı bölge) topun gerisindeki adam sayısı / 4-4-2'ninki. 1'den büyükse referanstan kalabalık.
 */
export function numbersRatios(
  attack: Formation,
  defence: Formation,
  zone: Zone,
): { attack: number; defence: number } {
  const here = zoneKey(zone);
  const there = zoneKey(mirrorZone(zone));
  const ref = presence(REFERENCE);
  return {
    attack: presence(attack).attack[here]! / ref.attack[here]!,
    defence: presence(defence).defend[there]! / ref.defend[there]!,
  };
}

/** Saldıranın tek sayı oranı (hücum oranı / savunma oranı); 1'den büyükse saldıran üstün. */
export function numbersRatio(attack: Formation, defence: Formation, zone: Zone): number {
  const r = numbersRatios(attack, defence, zone);
  return r.attack / r.defence;
}

/**
 * Sayı üstünlüğünün başarı oranı çarpanı, yalnızca son üçte birde (hedef bant ≥ `fromBand`):
 * hücum oranı^(`attack` × güç) / savunma oranı^(`defence` × güç). İki takım da referans
 * formasyondaysa ya da güç 0 ise 1.
 */
export function numbersOdds(attack: Formation, defence: Formation, zone: Zone, s: number): number {
  const N = MODEL.numbers;
  if (zone.band < N.fromBand) return 1;
  const wa = N.attack * s;
  const wd = N.defence * s;
  if ((wa === 0 && wd === 0) || (attack === REFERENCE && defence === REFERENCE)) return 1;
  const r = numbersRatios(attack, defence, zone);
  return r.attack ** wa / r.defence ** wd;
}
