import { ACTIONS, type Action } from "./model";
import { actionWeights, type ActionInput } from "./modifiers";
import { noteChoice } from "./decision-log";
import type { Rng } from "./rng";

/**
 * Olay seçici: topa sahip oyuncunun bir sonraki aksiyonu. Ağırlıklar bölge profilinden gelir;
 * oyuncu özellikleri, takım talimatları ve rol bunları çarpar (`modifiers.ts` › `actionWeights`).
 * Tek bir `rng` çekimi tüketir. Ağırlığı 0 olan aksiyon (ör. kendi ceza sahasından şut) hiçbir
 * zaman seçilmez; kayan nokta yuvarlaması bile son pozitif ağırlıklı aksiyona düşer.
 */
export function chooseAction(input: ActionInput, rng: Rng): Action {
  const w = actionWeights(input);
  const action = pick(w, rng);
  // Ölçüm (`cli/audit.ts`): kayıt kapalıyken hiçbir şey yapmaz, rastgele sayı tüketmez.
  noteChoice(w, action);
  return action;
}

function pick(w: Record<Action, number>, rng: Rng): Action {
  let total = 0;
  for (const a of ACTIONS) total += w[a];
  let r = rng.next() * total;
  let last: Action = "pass";
  for (const a of ACTIONS) {
    if (w[a] <= 0) continue;
    last = a;
    r -= w[a];
    if (r < 0) return a;
  }
  return last;
}
