import { PITCH_LENGTH, type MatchEvent, type MatchLineups, type Side } from "@kagz/shared";
import { lineupsAt } from "@/features/match/replay";
import {
  ACTION_LEAD,
  clipActions,
  KNOCKDOWN_SECONDS,
  PUNCH_HIT_SECONDS,
  type ClipAction,
  type GoalClip,
} from "./clip";

/**
 * 3D kavga tekrarı (GAME_DESIGN › Derbiler › Kavga): faulden 3 sn önce başlar, kartlardan 2 sn sonra
 * biter; ağır çekim yok. Oyuncuların olay yerine koşması ve itişmesi motorun konum verisinden gelir;
 * kollarla itme ve yere düşme burada olaylardan çıkarılır (rastgelelik yok).
 */
export const BRAWL_BEFORE_SECONDS = 3;
export const BRAWL_AFTER_SECONDS = 2;
/** İtme hareketinin ilk başladığı an (kavga olayından sonra, sn): önce koşup gelirler. */
const SHOVE_FROM = 1.5;
/** İki itme arası (sn): oyuncuya göre biraz değişir, hep birlikte itmesinler. */
const SHOVE_EVERY = 1.4;
/** Kartlardan bu kadar önce itişme biter (hakem ayırır). */
const SHOVE_UNTIL = 1.2;

/** 3D kavga tekrarının bağlantısı (maç raporu): `Goal3DPage` `kind=brawl` ile açar. */
export const brawl3dLink = (fixtureId: string, t: number) =>
  `/matches/${fixtureId}/3d?t=${t}&kind=brawl`;

export interface BrawlClip extends GoalClip {
  /** Kavga olayı (`goal` alanı da bu olaydır: tekrarın odağı). */
  brawl: MatchEvent;
  /** Kıvılcım olan faulün anı. */
  foulT: number;
  /** Kavganın kartları (kavgadan sonra aynı anda gelen sarı ve kırmızılar). */
  cards: MatchEvent[];
  /** Kartların anı (kavganın bittiği an). */
  cardsT: number;
}

const isCard = (e: MatchEvent) => e.type === "yellowCard" || e.type === "redCard";

/** `t` anındaki (ya da ona en yakın) kavgadan tekrar aralığını çıkarır; kavga yoksa null. */
export function brawlClip(events: MatchEvent[], t: number): BrawlClip | null {
  let index = -1;
  events.forEach((e, k) => {
    if (e.type !== "brawl" || !e.side) return;
    if (index < 0 || Math.abs(e.t - t) < Math.abs(events[index]!.t - t)) index = k;
  });
  const brawl = events[index];
  if (!brawl?.side) return null;
  let foulT = brawl.t;
  for (let k = index - 1; k >= 0; k--) {
    if (events[k]!.type === "foul") {
      foulT = events[k]!.t;
      break;
    }
  }
  const first = events.slice(index + 1).find(isCard);
  const cardsT = first?.t ?? brawl.t;
  const cards = first ? events.slice(index + 1).filter((e) => isCard(e) && e.t === cardsT) : [];
  // Tekrar, kavgadan önceki son başlama vuruşundan önceye gitmez.
  let floor = 0;
  for (let k = 0; k < index; k++) if (events[k]!.type === "kickoff") floor = events[k]!.t;
  const end = cardsT + BRAWL_AFTER_SECONDS;
  return {
    brawl,
    goal: brawl,
    foulT,
    cards,
    cardsT,
    start: Math.max(floor, foulT - BRAWL_BEFORE_SECONDS),
    end,
    slowFrom: end,
    side: brawl.side,
    goalX: brawl.side === "home" ? PITCH_LENGTH : 0,
  };
}

/**
 * Başlatan doğrudan kırmızı mı gördü (ikinci sarı değil): kavganın kartlarında kırmızısı var,
 * sarısı yok (motor ikinci sarıda önce sarıyı, sonra kırmızıyı yazar).
 */
export function starterSentOffDirectly(clip: BrawlClip): boolean {
  const id = clip.brawl.playerId;
  if (!id) return false;
  const mine = clip.cards.filter((c) => c.playerId === id);
  return mine.some((c) => c.type === "redCard") && !mine.some((c) => c.type === "yellowCard");
}

/**
 * Tekrardaki hareketler: faulde kayma ve düşme (gol tekrarıyla aynı), sonra kavgaya karışanlar
 * aralıklarla iter; karşısındaki kavganın ortasında, kalabalıksa bir kişi daha sonra yere düşer.
 * Başlatan doğrudan kırmızı gördüyse (Halit kararı, 2026-12-04) kavganın ortasında karşısındakine
 * tek yumruk atar; yumruğu yiyen savrulup yere yığılır, bir süre yatar ve kalkar.
 */
export function brawlActions(
  events: MatchEvent[],
  lineups: MatchLineups | null,
  clip: BrawlClip,
): ClipAction[] {
  // Kavgayı başlatan faulde düşen yatıp kalkmaz (hemen kavgaya girer): çelme yerine kısa düşme.
  const base = clipActions(events, lineups, clip)
    .filter((a) => a.kind !== "celebrate")
    .map((a): ClipAction =>
      a.kind === "trip"
        ? { t: a.t + ACTION_LEAD.trip - ACTION_LEAD.fall, side: a.side, slot: a.slot, kind: "fall" }
        : a,
    );
  const index = events.findIndex((e) => e.seq === clip.brawl.seq);
  const now = lineupsAt(lineups, events, index < 0 ? events.length : index);
  const slotOf = (id: string | null): { side: Side; slot: number } | null => {
    if (!id || !now) return null;
    for (const side of ["home", "away"] as const) {
      const p = now[side].find((x) => x.playerId === id);
      if (p) return { side, slot: p.slot };
    }
    return null;
  };
  const ids = [
    clip.brawl.playerId,
    clip.brawl.targetPlayerId,
    ...clip.cards.map((c) => c.playerId),
  ].filter((id, i, all): id is string => !!id && all.indexOf(id) === i);
  const people = ids.map(slotOf).filter((p): p is { side: Side; slot: number } => p !== null);

  const from = clip.brawl.t + SHOVE_FROM;
  const until = clip.cardsT - SHOVE_UNTIL;
  const span = clip.cardsT - clip.brawl.t;
  // Düşenler: karşısındaki ortada, üçüncü kişi (varsa) sonlara doğru.
  const falls = new Map<number, number>();
  if (people[1]) falls.set(1, clip.brawl.t + span * 0.45);
  if (people[2]) falls.set(2, clip.brawl.t + span * 0.7);

  // Yumruk: başlatan (0) karşısındakine (1); yumruğu yiyen düşmek yerine yere yığılır.
  const punch =
    people[1] && starterSentOffDirectly(clip) ? falls.get(1)! - PUNCH_HIT_SECONDS : null;
  /** Kişinin itmediği aralık (düşme, yumruk, yerde yatma). */
  const busy = new Map<number, [number, number]>();
  for (const [i, t] of falls) busy.set(i, [t - 0.8, t + 1.5]);
  if (punch !== null) {
    busy.set(0, [punch - 0.8, punch + 1.2]);
    const hit = punch + PUNCH_HIT_SECONDS;
    busy.set(1, [hit - 0.8, hit + KNOCKDOWN_SECONDS + 0.3]);
  }

  const out: ClipAction[] = [...base];
  people.forEach((p, i) => {
    const fall = falls.get(i);
    if (punch !== null && i === 0)
      out.push({ t: punch, side: p.side, slot: p.slot, kind: "punch" });
    else if (punch !== null && i === 1 && fall !== undefined)
      out.push({ t: fall, side: p.side, slot: p.slot, kind: "knockdown" });
    else if (fall !== undefined) out.push({ t: fall, side: p.side, slot: p.slot, kind: "fall" });
    const quiet = busy.get(i);
    const every = SHOVE_EVERY + (i % 3) * 0.35;
    for (let t = from + i * 0.45; t < until; t += every) {
      // Düşerken, yumruk atarken ve yerde yatarken itmez.
      if (quiet && t > quiet[0] && t < quiet[1]) continue;
      out.push({ t, side: p.side, slot: p.slot, kind: "shove" });
    }
  });
  return out.sort((a, b) => a.t - b.t);
}

export interface ReplayCaption {
  /** Göründüğü maç saati (sn); tekrarın sonuna kadar kalır. */
  t: number;
  text: string;
  tone: "brawl" | "yellow" | "red";
}

/** Ekranda beliren yazılar: kavganın başı ve kartlar (kim, hangi kart). */
export function brawlCaptions(
  clip: BrawlClip,
  name: (playerId: string | null) => string,
): ReplayCaption[] {
  return [
    {
      t: clip.brawl.t,
      text: `Kavga! ${name(clip.brawl.playerId)} – ${name(clip.brawl.targetPlayerId)}`,
      tone: "brawl",
    },
    ...clip.cards.map((c) => ({
      t: c.t,
      text: name(c.playerId),
      tone: c.type === "redCard" ? ("red" as const) : ("yellow" as const),
    })),
  ];
}
