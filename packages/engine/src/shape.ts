import type { TeamInstructions } from "@kagz/shared";
import type { FormationSlot } from "./formations";
import { commitment } from "./identity";
import type { RoleBias } from "./model";

/**
 * Takım şekli: bir dizilim yuvasının, top belli bir yerdeyken sahada durduğu nokta.
 *
 * TEK KAYNAK: hem motorun mantığı (`team.ts`: topu kim alır, kim müdahale eder) hem görsel hareket
 * (`movement.ts`: oyuncuların koştuğu hedefler) bu formülleri kullanır; ekranda görülen yerleşim
 * motorun hesapladığı yerleşimdir. Tek fark: ekranda taktik seçilsin diye savunma hattı ve anlayışın
 * kaydırması aynı yönde büyütülür, kontra koşusu ve adam adama markaj çizilir (`movement.ts` ›
 * `lookX`, `assignMarks`; yalnızca görsel).
 *
 * Koordinatlar takıma görelidir: x 0 = kendi kale çizgisi, 1 = rakip kale çizgisi; y 0 = sol, 1 = sağ.
 * Yalnızca dört işlem kullanılır (sonucu etkileyen hesaplar her platformda birebir aynı olmalı).
 */

/** Takımın topla birlikte ileri-geri kayma oranı. */
export const BALL_PULL = 0.42;

/**
 * Hücumdaki x: takım topla birlikte ileri kayar; rol ileri / geri çıkarır, oyun anlayışı hücuma kaç
 * kişinin katılacağını belirler (`identity.ts` › `commitment`; `s` taktik gücü).
 */
export const attackX = (
  slot: FormationSlot,
  role: RoleBias,
  ins: TeamInstructions,
  ballX: number,
  s: number,
): number =>
  slot.x + BALL_PULL * (ballX - 0.5) + 0.1 + role.advance + commitment(slot, role, ins, ballX, s);

/**
 * Hücumdaki y: genişlik talimatı kanatları açar; "içe kat eden" roller hücumun son bölümünde
 * merkeze yaklaşır.
 */
export function attackY(
  slot: FormationSlot,
  role: RoleBias,
  ins: TeamInstructions,
  ballX: number,
): number {
  const y = 0.5 + (slot.y - 0.5) * (1 + 0.07 * (ins.width - 3));
  if (role.inside > 0 && ballX > 0.6) {
    return y < 0.5 ? Math.min(0.5, y + role.inside) : Math.max(0.5, y - role.inside);
  }
  return y;
}

/** Savunmadaki x: blok topa doğru kayar; savunma hattı talimatı ileri-geri taşır. */
export const defendX = (slot: FormationSlot, ins: TeamInstructions, ballX: number): number =>
  slot.x + BALL_PULL * (ballX - 0.5) + 0.02 * (ins.defensiveLine - 3);

/** Savunmadaki y: takım daralır ve topun tarafına kayar. */
export const defendY = (slot: FormationSlot, ballY: number): number =>
  0.5 + (slot.y - 0.5) * 0.82 + (ballY - 0.5) * 0.22;

/** Hücumdaki yer (x, y); bkz. `attackX`, `attackY`. */
export function attackShape(
  slot: FormationSlot,
  role: RoleBias,
  ins: TeamInstructions,
  ballX: number,
  s: number,
): [number, number] {
  return [attackX(slot, role, ins, ballX, s), attackY(slot, role, ins, ballX)];
}

/** Savunmadaki yer (x, y), top kendi bakışından (`ballX`, `ballY`); bkz. `defendX`, `defendY`. */
export function defendShape(
  slot: FormationSlot,
  ins: TeamInstructions,
  ballX: number,
  ballY: number,
): [number, number] {
  return [defendX(slot, ins, ballX), defendY(slot, ballY)];
}
