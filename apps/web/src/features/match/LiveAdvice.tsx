import type { MatchEvent, Side, TeamInstructions } from "@kagz/shared";
import { Lightbulb, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  useClubAnalyst,
  useClubCoach,
  useLiveTactic,
  useMe,
  useSendLiveTactic,
} from "@/hooks/queries";
import { isFeatureReady } from "@/lib/features";
import { effectLabel } from "./LiveTactic";

/**
 * Canlı öneri (Halit kararı, 2026-12-06; GAME_DESIGN › Analist › Canlı öneri): menajerin takımı
 * öne geçince ya da geriye düşünce antrenör ve analistten iyi olanı bir öneri yapar. Öneri yalnızca
 * menajere görünür ve kendiliğinden uygulanmaz: "Uygula" normal bir canlı taktik değişikliği
 * gönderir (hak ve devreye girme kuralları aynı). Öneriyi kim yaparsa onun özelliği (antrenörde
 * Taktik bilgisi, analistte Maç okuma) belirler: 8 altı yalnızca genel bir söz, 8+ somut talimat,
 * 15+ son dakikalarda daha cesur öneri. TODO(design): eşikler öneridir.
 */

export interface Advisor {
  role: "Antrenör" | "Analist";
  name: string;
  /** 1–20. */
  rating: number;
}

export interface Advice {
  kind: "lead" | "trail";
  title: string;
  text: string;
  /** Uygulanırsa değişecek talimatlar; boşsa yalnızca söz. */
  change: Partial<TeamInstructions>;
}

export const ADVICE_CONCRETE_FROM = 8;
export const ADVICE_BOLD_FROM = 15;

/** Skor: o ana kadarki `goal` olayları (`side` = golü kazanan takım). */
export function scoreAt(events: readonly MatchEvent[], t: number): Record<Side, number> {
  const s = { home: 0, away: 0 };
  for (const e of events) if (e.type === "goal" && e.t <= t && e.side) s[e.side]++;
  return s;
}

const clamp = (v: number) => Math.min(5, Math.max(1, v));

/** Saf öneri hesabı: fark (+ önde, − geride), dakika, şimdiki talimatlar ve en iyi danışman. */
export function adviceFor(
  diff: number,
  minute: number,
  current: TeamInstructions,
  advisor: Advisor,
): Advice | null {
  if (diff === 0) return null;
  const lead = diff > 0;
  const concrete = advisor.rating >= ADVICE_CONCRETE_FROM;
  const bold = advisor.rating >= ADVICE_BOLD_FROM;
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
  const change: Partial<TeamInstructions> = {};
  if (concrete) {
    for (const [k, d] of Object.entries(delta) as [keyof TeamInstructions, number][]) {
      const before = current[k];
      if (typeof before !== "number") continue;
      const next = clamp(before + d);
      if (next !== before) (change as Record<string, number>)[k] = next;
    }
  }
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
  return { kind: lead ? "lead" : "trail", title, text, change };
}

/** Canlı maç ekranında menajerin takımı için öneri kartı. */
export function LiveAdvice({
  fixtureId,
  side,
  events,
  matchSeconds,
}: {
  fixtureId: string;
  side: Side;
  events: readonly MatchEvent[];
  matchSeconds: number;
}) {
  const clubId = useMe().data?.user?.clubId ?? undefined;
  const coach = useClubCoach(isFeatureReady("coach") ? clubId : undefined).data?.coach;
  const analyst = useClubAnalyst(clubId).data?.analyst;
  const live = useLiveTactic(fixtureId, isFeatureReady("liveTactics"));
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
  const key = `${score.home}-${score.away}`;

  // Durum (önde / geride) değişince yeni öneri; aynı skorda kapatılan öneri geri gelmez.
  const lastState = useRef(state);
  const [shownFor, setShownFor] = useState<string | null>(null);
  useEffect(() => {
    if (state !== lastState.current) {
      lastState.current = state;
      setShownFor(state === "level" ? null : key);
      send.reset();
    }
  }, [state, key, send]);

  if (!advisor || !live.data || shownFor !== key) return null;
  const advice = adviceFor(diff, Math.floor(matchSeconds / 60), live.data.instructions, advisor);
  if (!advice) return null;
  const canApply = Object.keys(advice.change).length > 0 && live.data.open;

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
          onClick={() => setShownFor(null)}
        >
          <X className="size-4" />
        </Button>
      </div>
      {send.isSuccess ? (
        <p className="text-xs text-success">
          Gönderildi; {effectLabel(send.data.pending?.minute ?? live.data.nextMinute)} devreye
          girer.
        </p>
      ) : canApply ? (
        <Button
          className="h-11"
          disabled={send.isPending}
          onClick={() =>
            send.mutate({ instructions: { ...live.data!.instructions, ...advice.change } })
          }
        >
          {send.isPending ? "Gönderiliyor…" : "Uygula"}
        </Button>
      ) : Object.keys(advice.change).length > 0 ? (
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
