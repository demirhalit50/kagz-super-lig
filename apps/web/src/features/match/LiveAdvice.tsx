import {
  adviceReadMinute,
  ROLE_LABELS,
  type ConditionSample,
  type LiveTacticChange,
  type MatchEvent,
  type MatchLineups,
  type RevealedTactic,
  type Side,
  type TeamInstructions,
} from "@kagz/shared";
import { Lightbulb, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { INSTRUCTIONS } from "@/features/tactic/InstructionsEditor";
import {
  useClubAnalyst,
  useClubCoach,
  useLiveScout,
  useLiveTactic,
  useMe,
  useSendLiveTactic,
} from "@/hooks/queries";
import { isFeatureReady } from "@/lib/features";
import {
  applyDelta,
  halfTimeAdvice,
  playerAdvices,
  readOpponent,
  readingAdvice,
  revealedInstructions,
  type Advice,
  type Advisor,
} from "./live-advisor";
import { effectLabel } from "./LiveTactic";
import { computeLiveStats } from "./replay";

export type { Advisor } from "./live-advisor";

/**
 * Canlı öneri ve maç içi danışman (Halit kararı, 2026-12-06; kullanıcı kararı, 2026-12-08;
 * GAME_DESIGN › Analist › Canlı öneri ve Maç içi danışman). Antrenör ve analistten iyi olanı
 * menajere öneri yapar: skor değişince, rakibi okuyunca, devre arasında, oyuncu yorulunca ya da
 * sarı kartlıyken. Öneri yalnızca menajere görünür ve kendiliğinden uygulanmaz: "Uygula" normal
 * bir canlı taktik değişikliği gönderir (hak ve devreye girme kuralları aynı). Aynı anda bir kart
 * görünür; kapatılan öneri geri gelmez.
 */

/** Skor önerisinin eşikleri (danışman kuralları gelmeden önce de geçerli varsayılanlar). */
export const ADVICE_CONCRETE_FROM = 8;
export const ADVICE_BOLD_FROM = 15;

/** Devre arası kartı ikinci yarının ilk dakikalarında da durur. */
const HALF_TIME_CARD_SECONDS = 5 * 60;
/** Okuma kartı bu kadar dakika durur. */
const READING_CARD_MINUTES = 10;

/** Skor: o ana kadarki `goal` olayları (`side` = golü kazanan takım). */
export function scoreAt(events: readonly MatchEvent[], t: number): Record<Side, number> {
  const s = { home: 0, away: 0 };
  for (const e of events) if (e.type === "goal" && e.t <= t && e.side) s[e.side]++;
  return s;
}

/** Saf öneri hesabı: fark (+ önde, − geride), dakika, şimdiki talimatlar ve en iyi danışman. */
export function adviceFor(
  diff: number,
  minute: number,
  current: TeamInstructions,
  advisor: Advisor,
  rules: { concreteFrom: number; boldFrom: number } = {
    concreteFrom: ADVICE_CONCRETE_FROM,
    boldFrom: ADVICE_BOLD_FROM,
  },
): (Advice & { kind: "lead" | "trail" }) | null {
  if (diff === 0) return null;
  const lead = diff > 0;
  const concrete = advisor.rating >= rules.concreteFrom;
  const bold = advisor.rating >= rules.boldFrom;
  const late = minute >= (lead ? 70 : 60);
  const delta: Partial<Record<keyof TeamInstructions, number>> = lead
    ? late
      ? { mentality: -1, defensiveLine: -1, tempo: -1 }
      : { tempo: -1 }
    : late
      ? {
          mentality: 1,
          pressing: 1,
          tempo: 1,
          ...(bold && minute >= 75 ? { passingStyle: 1 } : {}),
        }
      : { mentality: 1 };
  const change = concrete ? applyDelta(current, delta) : {};
  const who = `${advisor.role} ${advisor.name}`;
  const title = lead ? "Öne geçtik" : "Geriye düştük";
  let text: string;
  if (!concrete) {
    text = lead
      ? `${who}: "Skoru koruyalım, gereksiz risk almayalım."`
      : `${who}: "Daha çok hücum etmeliyiz."`;
  } else if (lead) {
    text = late
      ? `${who}: "Maç bitiyor; daha temkinli oynayalım, hattı geri çekip tempoyu düşürelim."`
      : `${who}: "Acele etmeyelim; tempoyu biraz düşürüp topu elimizde tutalım."`;
  } else {
    text = late
      ? `${who}: "Zaman daralıyor; hücuma kalkalım, yüksek pres ve hızlı tempo.${
          "passingStyle" in change ? " Uzun toplarla kaleye yüklenelim." : ""
        }"`
      : `${who}: "Daha hücumcu oynayalım, vakit var."`;
  }
  return { key: "score", kind: lead ? "lead" : "trail", title, text, change };
}

/** Analistin rakipte gördükleri, kısa satır (talimatlar ve roller). */
export function revealedLine(r: RevealedTactic, playerName: (id: string) => string | null) {
  const parts: string[] = [];
  for (const [key, value] of Object.entries(r.instructions)) {
    const def = INSTRUCTIONS.find((i) => i.key === key);
    if (!def || typeof value !== "number") continue;
    parts.push(`${def.label} ${value} (${value <= 2 ? def.low : value >= 4 ? def.high : "orta"})`);
  }
  for (const x of r.roles) {
    const name = playerName(x.playerId);
    if (name) parts.push(`${name}: ${ROLE_LABELS[x.role]}`);
  }
  return parts.join(" · ");
}

/** Canlı maç ekranında menajerin takımı için öneri kartı. */
export function LiveAdvice({
  fixtureId,
  side,
  events,
  matchSeconds,
  lineups = null,
  condition = [],
}: {
  fixtureId: string;
  side: Side;
  events: readonly MatchEvent[];
  matchSeconds: number;
  lineups?: MatchLineups | null;
  condition?: readonly ConditionSample[];
}) {
  const clubId = useMe().data?.user?.clubId ?? undefined;
  const coach = useClubCoach(isFeatureReady("coach") ? clubId : undefined).data?.coach;
  const analyst = useClubAnalyst(clubId).data?.analyst;
  const live = useLiveTactic(fixtureId, isFeatureReady("liveTactics"));
  const scout = useLiveScout(fixtureId, true).data;
  const send = useSendLiveTactic(fixtureId);

  const advisor = useMemo<Advisor | null>(() => {
    const list: Advisor[] = [];
    if (coach) {
      list.push({
        role: "Antrenör",
        name: coach.lastName,
        rating: coach.attributes.tacticalKnowledge,
      });
    }
    if (analyst) {
      list.push({
        role: "Analist",
        name: analyst.lastName,
        rating: analyst.attributes.matchReading,
      });
    }
    return list.sort((a, b) => b.rating - a.rating)[0] ?? null;
  }, [coach, analyst]);

  const score = scoreAt(events, matchSeconds);
  const diff = side === "home" ? score.home - score.away : score.away - score.home;
  const state = diff > 0 ? "lead" : diff < 0 ? "trail" : "level";
  const scoreKey = `score:${score.home}-${score.away}`;

  // Durum (önde / geride) değişince yeni skor önerisi; aynı durumda skor değişse de gelmez.
  const lastState = useRef(state);
  const [scoreShown, setScoreShown] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(() => new Set());
  useEffect(() => {
    if (state !== lastState.current) {
      lastState.current = state;
      setScoreShown(state === "level" ? null : scoreKey);
    }
  }, [state, scoreKey]);

  const playerName = useMemo(() => {
    const names = new Map(
      [
        ...(lineups?.home ?? []),
        ...(lineups?.away ?? []),
        ...(lineups?.bench?.home ?? []),
        ...(lineups?.bench?.away ?? []),
      ].map((p) => [p.playerId, p.name]),
    );
    return (id: string) => names.get(id) ?? null;
  }, [lineups]);

  const current = live.data?.instructions;
  const rules = scout?.rules ?? null;
  const advice = useMemo<Advice | null>(() => {
    if (!advisor || !current) return null;
    const minute = Math.floor(matchSeconds / 60);
    const revealed = revealedInstructions(scout?.scout?.revealed);
    const candidates: (Advice | null)[] = [];
    // 1) Skor.
    if (scoreShown === scoreKey) {
      const a = adviceFor(diff, minute, current, advisor, rules ?? undefined);
      if (a) candidates.push({ ...a, key: scoreKey });
    }
    if (rules) {
      // 2) Yorgunluk ve kart (oyuncu başına bir kez).
      if (lineups && live.data) {
        const sample = condition.filter((c) => c.minute <= minute).at(-1) ?? null;
        candidates.push(
          ...playerAdvices({
            lineups,
            events,
            side,
            t: matchSeconds,
            sample,
            bench: live.data.bench,
            subsLeft: live.data.substitutions.max - live.data.substitutions.used,
            advisor,
            rules,
          }),
        );
      }
      // 3) Devre arası.
      const half = events.find((e) => e.type === "halfTime");
      if (half && matchSeconds >= half.t && matchSeconds < half.t + HALF_TIME_CARD_SECONDS) {
        const stats = computeLiveStats(events as MatchEvent[], half.t);
        const them = side === "home" ? "away" : "home";
        const halfDiff = stats.score[side] - stats.score[them];
        candidates.push(
          halfTimeAdvice({
            diff: halfDiff,
            shots: { us: stats.shots[side], them: stats.shots[them] },
            possession: stats.possession[side],
            read: readOpponent(events, side, half.t),
            minutes: Math.max(1, Math.floor(half.t / 60)),
            revealed,
            current,
            advisor,
            rules,
          }),
        );
      }
      // 4) Rakibi okuma (bir kez; okuma o dakikadaki olaylardan, sonra sabit).
      const readMinute = adviceReadMinute(advisor.rating, rules);
      if (minute >= readMinute && minute < readMinute + READING_CARD_MINUTES) {
        candidates.push(
          readingAdvice({
            read: readOpponent(events, side, readMinute * 60),
            minutes: readMinute,
            revealed,
            current,
            advisor,
            rules,
            playerName,
          }),
        );
      }
    }
    return candidates.find((c) => c && !dismissed.has(c.key)) ?? null;
  }, [
    advisor,
    current,
    matchSeconds,
    scout,
    scoreShown,
    scoreKey,
    diff,
    rules,
    lineups,
    live.data,
    condition,
    events,
    side,
    playerName,
    dismissed,
  ]);

  // Kart değişince önceki gönderimin sonucu silinir.
  const shownKey = advice?.key ?? null;
  const lastKey = useRef(shownKey);
  useEffect(() => {
    if (shownKey !== lastKey.current) {
      lastKey.current = shownKey;
      send.reset();
    }
  }, [shownKey, send]);

  if (!advice || !live.data) return null;
  const change: LiveTacticChange | null = advice.substitution
    ? { substitutions: [advice.substitution] }
    : Object.keys(advice.change).length > 0
      ? { instructions: { ...live.data.instructions, ...advice.change } }
      : null;
  const close = () => setDismissed((d) => new Set([...d, advice.key]));
  const seen =
    advice.key === "read" && scout?.scout ? revealedLine(scout.scout.revealed, playerName) : "";

  return (
    <div
      role="status"
      aria-label={`Öneri: ${advice.title}`}
      className="flex w-full flex-col gap-2 rounded-lg border border-home/40 bg-home/10 p-3 text-sm"
    >
      <div className="flex items-start gap-2">
        <Lightbulb className="mt-0.5 size-4 shrink-0 text-home" aria-hidden />
        <p className="min-w-0 flex-1">
          <strong>{advice.title}.</strong> {advice.text}
        </p>
        <Button
          variant="ghost"
          size="icon"
          className="-m-2 size-11 shrink-0"
          aria-label="Öneriyi kapat"
          onClick={close}
        >
          <X className="size-4" />
        </Button>
      </div>
      {seen && <p className="text-xs text-muted">Analistin gördüğü: {seen}</p>}
      {send.isSuccess ? (
        <p className="text-xs text-success">
          Gönderildi;{" "}
          {effectLabel(
            send.data.pending?.minute ?? live.data.nextMinute,
            live.data.secondHalfAdded,
          )}{" "}
          devreye girer.
        </p>
      ) : change && live.data.open ? (
        <Button className="h-11" disabled={send.isPending} onClick={() => send.mutate(change)}>
          {send.isPending ? "Gönderiliyor…" : "Uygula"}
        </Button>
      ) : change ? (
        <p className="text-xs text-muted">Şu an değişiklik gönderilemiyor.</p>
      ) : null}
      {send.error && (
        <p role="alert" className="text-xs text-danger">
          Gönderilemedi. Taktik penceresinden dene.
        </p>
      )}
    </div>
  );
}
