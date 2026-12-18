import { ACTIONS, type Action } from "./model";

/**
 * Olay seçici: topa sahip oyuncunun bir sonraki aksiyonu. Ağırlıklar bölge profilinden gelir;
 * oyuncu özellikleri, takım talimatları ve rol bunları çarpar (`modifiers.ts` › `actionWeights`).
 * `roll` 0–1 arası tek bir çekimdir (`rng`'den ya da ceza sahasında topun yerinden). Ağırlığı 0 olan
 * aksiyon (ör. kendi ceza sahasından şut) hiçbir zaman seçilmez; kayan nokta yuvarlaması bile son
 * pozitif ağırlıklı aksiyona düşer.
 *
 * Sıra pas, uzun top, çalım, orta, şuttur: küçük çekim pas, büyük çekim şut demektir. Ceza
 * sahasında çekim topun yeridir (`zones.ts` › `boxSpot`): kaleyi iyi gören yerdeki oyuncu vurur.
 */
export function pickAction(w: Record<Action, number>, roll: number): Action {
  let total = 0;
  for (const a of ACTIONS) total += w[a];
  let r = roll * total;
  let last: Action = "pass";
  for (const a of ACTIONS) {
    if (w[a] <= 0) continue;
    last = a;
    r -= w[a];
    if (r < 0) return a;
  }
  return last;
}

/**
 * Şut seçildiyse çekimin şut dilimindeki yeri (0–1; 1 dilimin sonu). Şut sıranın sonunda olduğu
 * için dilim çekimin en üst kısmıdır.
 */
export function shotRank(w: Record<Action, number>, roll: number): number {
  let total = 0;
  for (const a of ACTIONS) total += w[a];
  if (w.shot <= 0) return 0;
  const rank = (roll * total - (total - w.shot)) / w.shot;
  return rank < 0 ? 0 : rank > 1 ? 1 : rank;
}
