import type { MatchEvent } from "@kagz/shared";

/**
 * Sakatlık ve kart cezaları (GAME_DESIGN › Sakatlık ve kart cezaları). Maçtan çıkan olaylardan
 * oyuncuların sonraki maçlardaki durumunu hesaplar. Saf fonksiyonlar; veritabanına
 * `jobs/matchday.ts` yazar.
 */

export interface DisciplineRules {
  /** Direkt kırmızı kartın cezası (maç). */
  directRedBan: number;
  /** İkinci sarıdan kırmızı kartın cezası (maç). */
  secondYellowBan: number;
  /** Kaç sarı kartta ceza gelir (sezon içinde biriken). */
  yellowLimit: number;
  /** Sarı kart sınırına ulaşmanın cezası (maç). */
  yellowBan: number;
}

export interface MatchAftermath {
  /** Oyuncu → bu maçtaki kırmızı karttan gelen ceza (maç). */
  bans: Map<string, number>;
  /** Birikime sayılan sarı kartı olan oyuncular (maç başına en fazla bir kart sayılır). */
  countedYellows: string[];
  /** Oyuncu → sakatlık süresi (maç). */
  injuries: Map<string, number>;
}

type CardEvent = Pick<MatchEvent, "type" | "playerId">;

/**
 * Maçın kart ve sakatlık sonuçları:
 * - İkinci sarıdan atılan oyuncu (maçta iki sarı + kırmızı): `secondYellowBan`; o maçtaki sarıları
 *   birikime sayılmaz (cezası zaten verildi).
 * - Direkt kırmızı: `directRedBan`; aynı maçta daha önce gördüğü tek sarı birikime sayılır.
 * - Tek sarı: birikime sayılır.
 */
export function matchAftermath(
  events: readonly CardEvent[],
  injuries: readonly { playerId: string; matches: number }[],
  rules: Pick<DisciplineRules, "directRedBan" | "secondYellowBan">,
): MatchAftermath {
  const yellows = new Map<string, number>();
  const reds = new Set<string>();
  for (const e of events) {
    if (!e.playerId) continue;
    if (e.type === "yellowCard") yellows.set(e.playerId, (yellows.get(e.playerId) ?? 0) + 1);
    else if (e.type === "redCard") reds.add(e.playerId);
  }
  const bans = new Map<string, number>();
  const countedYellows: string[] = [];
  for (const playerId of reds) {
    const secondYellow = (yellows.get(playerId) ?? 0) >= 2;
    bans.set(playerId, secondYellow ? rules.secondYellowBan : rules.directRedBan);
    if (secondYellow) yellows.delete(playerId);
  }
  for (const [playerId, count] of yellows) if (count >= 1) countedYellows.push(playerId);

  const out = new Map<string, number>();
  for (const i of injuries) out.set(i.playerId, Math.max(out.get(i.playerId) ?? 0, i.matches));
  return { bans, countedYellows, injuries: out };
}

/**
 * Sarı kart birikimi: bir kart daha görünce yeni sayaç ve gelen ceza. Sınıra ulaşınca ceza yazılır
 * ve sayaç sıfırlanır.
 */
export function addYellow(
  current: number,
  rules: Pick<DisciplineRules, "yellowLimit" | "yellowBan">,
): { yellowCards: number; ban: number } {
  const next = current + 1;
  return next >= rules.yellowLimit
    ? { yellowCards: 0, ban: rules.yellowBan }
    : { yellowCards: next, ban: 0 };
}

export interface SquadCandidate {
  id: string;
  squad: "first" | "paf";
  currentAbility: number;
  injuredMatches: number;
  suspendedMatches: number;
  /** Sakatlık bitişi (zamanla); null ya da maç saatinden önceyse sakat değil. */
  injuredUntil?: Date | null;
  /** Kiralık oyuncunun sahibi olan kulüp (GAME_DESIGN › Kiralık oyuncu); kiralık değilse null. */
  loanFromClubId?: string | null;
}

/** Maç saatinde sakat mı: bitiş maçın başlama anından sonraysa ya da eski sayaç sürüyorsa. */
export const injuredAt = (p: Pick<SquadCandidate, "injuredMatches" | "injuredUntil">, at: Date) =>
  p.injuredMatches > 0 || (p.injuredUntil != null && p.injuredUntil.getTime() > at.getTime());

/**
 * Maç kadrosu: A takımın sakat ve cezalı olmayan oyuncuları. 11 kişi çıkmıyorsa eksik sayıda PAF
 * oyuncusu eklenir (en yüksek MY); o da yetmezse son çare olarak kadro dışı A takım oyuncuları
 * (önce sakatlar, en erken iyileşecek olan önde; sonra cezalılar). Dönen sıra girişteki sırayı
 * korur (A takım, sonra eklenenler). Sakatlık maçın başlama anına (`kickoff`) göre.
 *
 * `opponentClubId`: resmi maçtaki (lig, kupa, play-off) rakip. Ondan kiralanan oyuncu kendi
 * kulübüne karşı oynayamaz (GAME_DESIGN › Kiralık oyuncu): kadro dışıdır, son çarede en sona kalır.
 * Dostluk maçında verilmez (null): kısıt yok.
 */
export function matchSquad<T extends SquadCandidate>(
  players: readonly T[],
  kickoff: Date = new Date(0),
  opponentClubId: string | null = null,
): T[] {
  const barred = (p: T) => opponentClubId !== null && p.loanFromClubId === opponentClubId;
  const available = (p: T) => !injuredAt(p, kickoff) && p.suspendedMatches === 0 && !barred(p);
  const healsAt = (p: T) => p.injuredUntil?.getTime() ?? 0;
  const first = players.filter((p) => p.squad === "first");
  const pool = first.filter(available);
  const need = () => Math.max(0, 11 - pool.length);
  const byAbility = (a: T, b: T) =>
    b.currentAbility - a.currentAbility || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  if (need() > 0) {
    const paf = players.filter((p) => p.squad === "paf" && available(p)).sort(byAbility);
    pool.push(...paf.slice(0, need()));
  }
  if (need() > 0) {
    const out = first
      .filter((p) => !available(p))
      .sort(
        (a, b) =>
          Number(barred(a)) - Number(barred(b)) ||
          Number(a.suspendedMatches > 0) - Number(b.suspendedMatches > 0) ||
          a.injuredMatches - b.injuredMatches ||
          healsAt(a) - healsAt(b) ||
          byAbility(a, b),
      );
    pool.push(...out.slice(0, need()));
  }
  return pool;
}

export interface AvailabilityState {
  id: string;
  injuredMatches: number;
  suspendedMatches: number;
  yellowCards: number;
  injuredUntil: Date | null;
}

/** Oyuncu şu an sakat mı (sakatlık bitişi henüz gelmedi). */
export const isInjured = (injuredUntil: Date | null, now: Date) =>
  injuredUntil !== null && injuredUntil.getTime() > now.getTime();

/**
 * Motorun verdiği sakatlık ağırlığının (1–6 "maç") gün karşılığı: `injury.days` tablosunda
 * `matches − 1` sırasındaki değer (tablo kısaysa son değer).
 */
export function injuryDays(matches: number, days: readonly number[]): number {
  const i = Math.min(Math.max(matches, 1), days.length) - 1;
  return days[i] ?? 0;
}

/** Sakatlık bitişi: maç saati + süre (gün, `injuryDays`); daha uzun bir sakatlık varsa o kalır. */
export function injuryUntil(
  current: Date | null,
  matchAt: Date,
  matches: number,
  days: readonly number[],
): Date {
  const until = new Date(matchAt.getTime() + injuryDays(matches, days) * 86_400_000);
  return current && current.getTime() > until.getTime() ? current : until;
}

/**
 * Bir maçın oyunculara etkisi, `jobs/matchday.ts` › `recordAvailability` ile aynı sırada (saf):
 * 1. Maçta kadro dışı kalan (girdide olmayan) sakat ve cezalılar bir maçını tamamlar.
 * 2. Maçtaki sakatlıklar (bitiş zamanı, `injuryUntil`), kırmızı kart cezaları ve sarı kart birikimi
 *    eklenir.
 *
 * Yayındaki (henüz kesinleşmemiş) maçın sonucu, aynı kulübün sonraki maçının kadrosu kurulurken
 * bununla hesaba katılır: yayın sürerken sakatlanan ya da kart gören oyuncu sonraki maçta oynamaz.
 */
export function applyAftermath<T extends AvailabilityState>(
  rows: readonly T[],
  played: ReadonlySet<string>,
  aftermath: MatchAftermath,
  rules: Pick<DisciplineRules, "yellowLimit" | "yellowBan">,
  injury: { matchAt: Date; days: readonly number[] },
): T[] {
  const yellows = new Set(aftermath.countedYellows);
  return rows.map((row) => {
    let { injuredMatches, suspendedMatches, yellowCards, injuredUntil } = row;
    if (!played.has(row.id)) {
      injuredMatches = Math.max(injuredMatches - 1, 0);
      suspendedMatches = Math.max(suspendedMatches - 1, 0);
    }
    const matches = aftermath.injuries.get(row.id);
    if (matches !== undefined) {
      injuredUntil = injuryUntil(injuredUntil, injury.matchAt, matches, injury.days);
    }
    suspendedMatches += aftermath.bans.get(row.id) ?? 0;
    if (yellows.has(row.id)) {
      const next = addYellow(yellowCards, rules);
      yellowCards = next.yellowCards;
      suspendedMatches += next.ban;
    }
    return { ...row, injuredMatches, suspendedMatches, yellowCards, injuredUntil };
  });
}
