import { breakAdvantage } from "./pass-context";
import type { Attributes, TeamInstructions } from "@kagz/shared";
import type { PersonalStyle } from "./play-style";
import { attackSpot, defendSpot, personalAt, pickSlot, type TeamState } from "./team";
import { zoneCenter, zoneKey, zoneNearest, type Zone } from "./zones";
import type { Rng } from "./rng";
import { BALL_SPEED } from "./positions";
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
function passSense(
  A: TeamState,
  D: TeamState,
  i: number,
  holder: number,
  x: number,
  y: number,
  to: Zone,
  seconds: number | undefined,
  transition: boolean,
  repeated: boolean,
  advantage: boolean,
) {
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
  // Oyun bölgesi zaten seçildi. Arkadaşın şimdi durduğu yerle pası
  // alabileceği ilk noktayı ayır. Görsel koordinatlara veya ek kuraya
  // başvurma. Top kazanıldığında koşu savunma şeklinden başlar.
  const [tx, ty] = zoneNearest(to, u, v);
  const [rx, ry] = transition ? defendSpot(A, i, x, y) : [u, v];
  const run = Math.sqrt(((tx - rx) * 105) ** 2 + ((ty - ry) * 68) ** 2);
  const vx = (tx - sx) * 105,
    vy = (ty - sy) * 68;
  const route = vx * vx + vy * vy;
  const length = Math.sqrt(route);
  const speed = MODEL.duration.run.speed * (0.8 + 0.4 * runSkill(A.attrs[i]!));
  const wait = Math.max(run / speed, length / BALL_SPEED.pass) + 0.35 - (seconds ?? Infinity);
  // Geciken koşuların payını azalt ama tek çıkış yolunu kapatma.
  const delay = Math.max(0, wait);
  const reach = 0.06 + 0.94 / (1 + delay * delay * 3);
  // Kısa oyun tercihinde iki hat ötedeki oyuncuyu değil yakındaki desteği
  // ara. Direkt çıkışı ve uzun oynama talimatını kısıtlama.
  const direct = transition && A.ins.transition === "direct";
  const stretch = unit((Math.max(length, far) - 18) / 16);
  const support = direct ? 1 : 1 - 0.8 * stretch * unit((5 - A.ins.passingStyle) / 3);
  let room = Infinity,
    pressure = Infinity,
    lane = Infinity;
  let clear = Infinity;
  for (let j = 1; j < 11; j++) {
    if (D.sentOffAt[j] !== Infinity) continue;
    const [a, b] = defendSpot(D, j, 1 - x, 1 - y);
    const ex = (1 - a - sx) * 105;
    const ey = (1 - b - sy) * 68;
    pressure = Math.min(pressure, ex * ex + ey * ey);
    room = Math.min(room, (ex - vx) ** 2 + (ey - vy) ** 2);
    // Alıcının şu anki yerine giden hat açıkken koşu yolu kapalı olabilir.
    const along = (ex * vx + ey * vy) / Math.max(1, route);
    if (along > 0.1 && along < 0.93)
      lane = Math.min(lane, (ex - along * vx) ** 2 + (ey - along * vy) ** 2);
    const t = (ex * dx + ey * dy) / Math.max(1, dx * dx + dy * dy);
    if (t > 0.15 && t < 0.85)
      clear = Math.min(clear, Math.sqrt((ex - dx * t) ** 2 + (ey - dy * t) ** 2));
  }
  if (clear < P.lane) sense *= P.blocked + ((1 - P.blocked) * clear) / P.lane;
  // Duran toplarda eski sıralamayı koru.
  if (seconds === undefined) return sense;
  sense *= reach * support;
  // Aynı engeli iki kez sayma. Baskıda güvenli geriye çıkış serbest.
  if (lane < 9 && clear >= P.lane) sense *= 0.22 + (0.78 * lane) / 9;
  if (room < 16) sense *= 0.28 + (0.72 * room) / 16;
  if (pressure > 25 && to.band >= 1 && vx < -8 && !(transition && A.ins.transition === "hold"))
    sense *= 1 - 0.55 * unit((-vx - 8) / 14);
  // Baskı altında duvar pası çıkış olabilir. Boşta ise üçüncü oyuncuyu ara.
  if (repeated && pressure > 16) sense *= 0.08;
  if (pressure < 16 && lane > 6.25 && room > 12 && length < 17 && run < 8) sense *= 1.55;
  // Sayısal üstünlükte açık, yetişilebilir çapraz destek. Kapalı
  // hatta ya da geride kal talimatında ileri pası zorlama.
  if (
    advantage &&
    vx > 3 &&
    Math.abs(vy) > 4 &&
    Math.abs(vy) < 18 &&
    room > 9 &&
    lane > 4 &&
    wait < 0.3 &&
    !staysBack(A.ins, personalAt(A, i), A.slots[i]!)
  )
    sense *= 1.85;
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
  seconds?: number,
  repeated = false,
  counter = false,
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
  const advantage =
    counter && to.band < 4 && !keep && to.band >= from.band && breakAdvantage(A, D, x, y, holder);
  const sensible = weights.slice();
  for (let i = 1; i < 11; i++)
    if (to.band < 4 && i !== holder && weights[i])
      sensible[i] =
        weights[i]! *
        passSense(
          A,
          D,
          i,
          holder,
          x,
          y,
          to,
          seconds,
          transition,
          repeated && i === previous,
          advantage,
        );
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
