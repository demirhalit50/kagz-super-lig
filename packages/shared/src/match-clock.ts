import type { MatchEvent } from "./match";

/**
 * Maç saati ve uzatma dakikaları (GAME_DESIGN › Uzatma dakikaları).
 *
 * Olayların `t`'si **geçen süredir** (eklenen süre dahil): ilk yarı 45:00'te değil, eklenen süre
 * bitince (`halfTime` olayının `t`'si) biter ve ikinci yarı orada başlar. Ekrandaki saat ise devreye
 * göredir: ilk yarının eklenen süresinde "45+2", ikinci yarı 45:00'ten devam eder, sonunda "90+4".
 * Bu dosya geçen süreyi ekrandaki saate çevirir; sunucu, web ve mock aynı kuralı kullanır.
 */

/** Normal sürede bir devre (saniye). */
export const HALF_SECONDS = 45 * 60;

type ClockEvent = Pick<MatchEvent, "type" | "t" | "added">;

/**
 * Maçın devre sınırları (geçen süre, saniye). Canlı yayında olaylar açıldıkça dolar: henüz
 * bilinmeyen sınır `null`dır ve o devre sürüyor sayılır.
 */
export interface MatchPeriods {
  /** İlk yarının bittiği, ikinci yarının başladığı an. */
  firstHalfEnd: number | null;
  /** İkinci yarının bittiği an (kupada uzatma varsa onun başladığı an). */
  secondHalfEnd: number | null;
}

/**
 * Devre sınırlarını olaylardan çıkarır: eklenen süre duyurusu (`addedTime`, devrenin 45. / 90.
 * dakikasında açılır) ya da devre düdüğü (`halfTime`). Uzatma dakikası olmayan eski maçlarda
 * devreler 45:00 ve 90:00'da biter.
 */
export function matchPeriods(events: readonly ClockEvent[]): MatchPeriods {
  let half: number | null = null;
  const announced: number[] = [];
  for (const e of events) {
    if (e.type === "halfTime") half ??= e.t;
    else if (e.type === "addedTime" && announced.length < 2) announced.push(e.added ?? 0);
  }
  const firstHalfEnd = announced[0] !== undefined ? HALF_SECONDS + announced[0] * 60 : half;
  let secondHalfEnd: number | null = null;
  if (firstHalfEnd !== null) {
    if (announced[1] !== undefined) secondHalfEnd = firstHalfEnd + HALF_SECONDS + announced[1] * 60;
    // Eski maç (duyuru yok): ikinci yarı tam 45 dakika.
    else if (announced.length === 0) secondHalfEnd = firstHalfEnd + HALF_SECONDS;
  }
  return { firstHalfEnd, secondHalfEnd };
}

/** Ekrandaki maç saati. */
export interface MatchClock {
  /** Devrenin oynanan saati (saniye): ikinci yarı 2700'den, uzatma 5400'den başlar. */
  seconds: number;
  /** Görünen dakika (1'den başlar); eklenen sürede devrenin son dakikası (45 / 90). */
  minute: number;
  /** Eklenen sürenin kaçıncı dakikası ("45+2" → 2). Normal sürede yok. */
  added?: number;
}

/** Geçen süreyi (`t`, saniye) ekrandaki saate çevirir. */
export function matchClock(t: number, periods: MatchPeriods): MatchClock {
  const { firstHalfEnd, secondHalfEnd } = periods;
  if (firstHalfEnd === null || t <= firstHalfEnd) return periodClock(t, HALF_SECONDS);
  const second = HALF_SECONDS + (t - firstHalfEnd);
  if (secondHalfEnd === null || t <= secondHalfEnd) return periodClock(second, 2 * HALF_SECONDS);
  // Kupa uzatması: 90:00'dan devam eder, eklenen süresi yoktur.
  return periodClock(2 * HALF_SECONDS + (t - secondHalfEnd), Infinity);
}

function periodClock(seconds: number, regulationEnd: number): MatchClock {
  const over = seconds - regulationEnd;
  // Eklenen sürenin kaçıncı dakikası: dakika dolduğu anda (devre düdüğü) toplam süre görünür.
  if (over > 0) return { seconds, minute: regulationEnd / 60, added: Math.ceil(over / 60) };
  // N. dakika (N−1):00'dan N:00'a kadardır; devre düdüğünde 45 / 90 / 120 görünür.
  return { seconds, minute: Math.max(1, Math.ceil(seconds / 60)) };
}

/** Dakika yazımı: "37'", eklenen sürede "45+2'". Olaylar ve `matchClock` sonucu için. */
export function formatMatchMinute(at: { minute: number; added?: number | undefined }): string {
  return at.added ? `${at.minute}+${at.added}'` : `${at.minute}'`;
}

/**
 * Normal süre olayları: ikinci yarının sonundan (kupa uzatması) ve maç sonu düdüğünden sonrası
 * atılır. Bahis, rapor ve sayımlar "normal süre" derken bunu kullanır. Motor kupada uzatmaya giden
 * maçta tek `fullTime` yazar (uzatmanın sonunda); sınır ikinci yarının eklenen süresinden bulunur.
 */
export function regulationEvents<T extends ClockEvent>(events: readonly T[]): T[] {
  const { secondHalfEnd } = matchPeriods(events);
  const out: T[] = [];
  for (const e of events) {
    if (e.type === "fullTime") break;
    if (secondHalfEnd !== null && e.t > secondHalfEnd) break;
    out.push(e);
  }
  return out;
}

/** Ortalama eklenen süre (dakika; GAME_DESIGN › Uzatma dakikaları: ilk yarı +2, ikinci yarı +5). */
export const EXPECTED_ADDED_MINUTES = { first: 2, second: 5 } as const;

/**
 * Normal sürenin beklenen bitişi (geçen süre, saniye), yalnızca `at` anına kadar açılan olaylarla:
 * duyurulmuş eklenen süre bilinir, duyurulmamış olan ortalamayla tahmin edilir (gelecek sızmaz).
 * Canlı iddia kalan süreyi buna göre fiyatlar.
 */
export function expectedRegulationEnd(events: readonly ClockEvent[], at: number): number {
  const known = matchPeriods(events.filter((e) => e.t <= at));
  const first = known.firstHalfEnd ?? HALF_SECONDS + EXPECTED_ADDED_MINUTES.first * 60;
  return known.secondHalfEnd ?? first + HALF_SECONDS + EXPECTED_ADDED_MINUTES.second * 60;
}
