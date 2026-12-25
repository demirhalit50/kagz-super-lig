import type { Attributes, TeamInstructions } from "@kagz/shared";
import type { PersonalStyle } from "./play-style";
import { attackSpot, defendSpot, personalAt, pickSlot, type TeamState } from "./team";
import { zoneCenter, zoneKey, type Zone } from "./zones";
import type { Rng } from "./rng";
import { MODEL } from "./model";

const unit = (v: number) => Math.max(0, Math.min(1, v));
export const runSkill = (a: Attributes) =>
  unit(
    (2 * a.mental.positioning + a.mental.decisions + a.mental.workRate + a.physical.pace - 5) / 95,
  );
export const deliverySkill = (a: Attributes) =>
  unit((2 * a.mental.vision + a.mental.decisions + a.technical.passing - 4) / 76);

export function staysBack(
  ins: TeamInstructions,
  order: PersonalStyle | undefined,
  slot: { x: number; y: number },
) {
  return (
    order?.positioning === "holdPosition" ||
    (ins.fullBackRuns === "stay" && slot.x <= 0.32 && Math.abs(slot.y - 0.5) >= 0.3)
  );
}

/**
 * Pasın yeri tutuyor mu (0–1 çarpan, motor 0.61.0): kısa pas uzağa gitmez, önünde rakip duran
 * arkadaş daha az aranır. Ceza sahasına giren pasta uygulanmaz: orada şutu
 * çekecek adam savunmacıya göre seçilmez, yoksa vuran hep boşta kalıyordu. Yalnızca alıcının kim olacağını etkiler; pasın başarı oranı değişmez.
 */
function passSense(A: TeamState, D: TeamState, i: number, holder: number, x: number, y: number) {
  const P = MODEL.receiver;
  const [u, v] = attackSpot(A, i, x);
  // Topu taşıyanın yeri bölgenin merkeziyle kendi yuvasının arasındadır.
  const [hx, hy] = attackSpot(A, holder, x);
  const sx = x + (hx - x) * P.own;
  const sy = y + (hy - y) * P.own;
  const dx = (u - sx) * 105;
  const dy = (v - sy) * 68;
  const far = Math.sqrt(dx * dx + dy * dy);
  let sense = far > P.comfort ? Math.max(P.floor, 1 - (far - P.comfort) / P.fade) : 1;
  let clear = Infinity;
  for (let j = 1; j < 11; j++) {
    if (D.sentOffAt[j] !== Infinity) continue;
    const [a, b] = defendSpot(D, j, 1 - x, 1 - y);
    const ex = (1 - a - sx) * 105;
    const ey = (1 - b - sy) * 68;
    const t = (ex * dx + ey * dy) / Math.max(1, dx * dx + dy * dy);
    if (t > 0.15 && t < 0.85)
      clear = Math.min(clear, Math.sqrt((ex - dx * t) ** 2 + (ey - dy * t) ** 2));
  }
  if (clear < P.lane) sense *= P.blocked + ((1 - P.blocked) * clear) / P.lane;
  return sense;
}

// Hücum bölgesi ve başarı kararı değişmez. Sonraki alıcıyı seçerken
// geride bekleyeni ileri çağırma. Yeni kura yok, görsel akışa bağımlılık yok.
export function openPlayReceiver(
  A: TeamState,
  D: TeamState,
  from: Zone,
  to: Zone,
  holder: number,
  previous: number,
  transition: boolean,
  rng: Rng,
) {
  const ins = A.ins;
  const weights = A.attackWeights[zoneKey(to)]!;
  const short = unit((3 - ins.passingStyle) / 2);
  const forward = to.band > from.band;
  const release = transition && ins.transition === "direct";
  const keep = transition && ins.transition === "hold";
  const wall =
    previous > 0 &&
    previous !== holder &&
    to.band >= from.band &&
    Math.abs(from.lane - to.lane) <= 1 &&
    !keep &&
    !staysBack(ins, personalAt(A, previous), A.slots[previous]!) &&
    (short > 0 ||
      personalAt(A, holder)?.focus === "passMore" ||
      (ins.finalThird === "workIntoBox" && from.band >= 3));
  const split =
    forward && !keep && (release || (ins.finalThird === "throughBall" && from.band >= 2));
  const [x, y] = zoneCenter(from);
  const sensible = weights.slice();
  for (let i = 1; i < 11; i++)
    if (to.band < 4 && i !== holder && weights[i])
      sensible[i] = weights[i]! * passSense(A, D, i, holder, x, y);
  if (!A.strength || (!wall && !split)) return pickSlot(sensible, rng, holder);
  const passer = A.attrs[holder]!;
  const vision = deliverySkill(passer);
  const candidates = sensible.slice();
  for (let i = 1; i < 11; i++) {
    if (i === holder || !weights[i] || (i !== previous && !split)) continue;
    const order = personalAt(A, i);
    if (staysBack(ins, order, A.slots[i]!)) continue;
    const [u, v] = attackSpot(A, i, x);
    const distance = Math.sqrt(((x - u) * 105) ** 2 + ((y - v) * 68) ** 2);
    const runner = runSkill(A.attrs[i]!);
    let gain = 0;
    if (wall && i === previous && distance < 26) {
      const skill = 0.5 * runner + 0.25 * vision + (0.25 * (passer.technical.firstTouch - 1)) / 19;
      gain = (0.45 + short + 0.17 * (ins.tempo - 3)) * (0.35 + skill) * (1 - distance / 35);
    }
    if (split && u > x - 0.05 && distance < 39) {
      // Koridoru kesebilecek savunmacılar. Alanı oyuncunun bir adım
      // ilerisinde, hücum eden takımın bakışından ölç.
      const dx = (Math.min(0.98, u + 0.075) - x) * 105,
        dy = (v - y) * 68;
      let clear = 5;
      for (let j = 1; j < 11; j++) {
        if (D.sentOffAt[j] !== Infinity) continue;
        const [a, b] = defendSpot(D, j, 1 - x, 1 - y);
        const sx = (1 - a - x) * 105,
          sy = (1 - b - y) * 68;
        const t = unit((sx * dx + sy * dy) / Math.max(1, dx * dx + dy * dy));
        if (t > 0.08) clear = Math.min(clear, Math.sqrt((sx - dx * t) ** 2 + (sy - dy * t) ** 2));
      }
      gain +=
        vision * (runner + (order?.positioning === "getForward" ? 0.25 : 0)) * (clear * 0.4 - 0.65);
    }
    candidates[i] = sensible[i]! * Math.max(0.35, 1 + A.strength * gain);
  }
  return pickSlot(candidates, rng, holder);
}
