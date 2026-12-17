import {
  ApiRequestError,
  CUP_ROUND_LABELS,
  DIVISION_LABELS,
  SEASON_GOAL_ERROR_MESSAGES,
  SEASON_GOAL_LABELS,
  type SeasonGoal,
  type SeasonGoalKind,
  type SeasonGoalProgress,
  type SeasonGoals,
} from "@kagz/shared";
import { ChevronRight, Target } from "lucide-react";
import { Link } from "react-router";
import { Badge } from "@/components/ui/badge";
import { useMe, useSeasonGoals } from "@/hooks/queries";
import { cn } from "@/lib/utils";

/** Hedefin ne istediği (seçim kartında). */
export function goalDescription(p: SeasonGoalProgress): string {
  switch (p.kind) {
    case "topThird":
      return `Ligi ilk ${p.target} içinde bitir (${p.clubs} kulüp${p.division ? `, ${DIVISION_LABELS[p.division]}` : ""}).`;
    case "cup":
      return `Lig kupasında ${CUP_ROUND_LABELS[p.target]} turuna çık.`;
    case "youth":
      return `${p.maxAge} yaş ve altı oyuncuların lig maçlarında toplam ${p.target.toLocaleString("tr-TR")} dakika oynasın.`;
  }
}

/** O anki durum, kısa. */
export function progressText(p: SeasonGoalProgress): string {
  switch (p.kind) {
    case "topThird":
      return `Şu an ${p.position}. (hedef ilk ${p.target})`;
    case "cup":
      if (p.eliminated) return "Kupadan elendi";
      return p.round ? `En ileri tur: ${CUP_ROUND_LABELS[p.round]}` : "Kupa kurası çekilmedi";
    case "youth":
      return `${p.minutes.toLocaleString("tr-TR")} / ${p.target.toLocaleString("tr-TR")} dakika`;
  }
}

/** 0–1 arası ilerleme (çubuk için). */
export function progressRatio(p: SeasonGoalProgress): number {
  switch (p.kind) {
    case "topThird":
      return p.position <= p.target ? 1 : Math.max(0, 1 - (p.position - p.target) / p.clubs);
    case "cup":
      return 0;
    case "youth":
      return Math.min(1, p.minutes / p.target);
  }
}

export function seasonGoalErrorMessage(err: unknown): string | null {
  if (!err) return null;
  if (err instanceof ApiRequestError) {
    const m = (SEASON_GOAL_ERROR_MESSAGES as Record<string, string>)[err.code];
    if (m) return m;
  }
  return "Hedef kaydedilemedi. Tekrar dene.";
}

/** Hedefin durum rozeti. */
export function GoalStatus({ goal }: { goal: SeasonGoal }) {
  const [text, tone] =
    goal.status === "achieved"
      ? ["Tuttu", "bg-success/15 text-success"]
      : goal.status === "failed"
        ? ["Tutmadı", "bg-danger/15 text-danger"]
        : goal.status === "void"
          ? ["Düştü", "text-muted"]
          : goal.met
            ? ["Gidişat iyi", "bg-success/15 text-success"]
            : ["Henüz değil", "text-muted"];
  return (
    <Badge variant="outline" className={cn("shrink-0", tone)}>
      {text}
    </Badge>
  );
}

/** İlerleme çubuğu (kupa hedefinde çubuk yok). */
export function GoalBar({ progress }: { progress: SeasonGoalProgress }) {
  if (progress.kind === "cup") return null;
  const r = progressRatio(progress);
  return (
    <div
      className="h-1.5 overflow-hidden rounded-full bg-surface-2"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(r * 100)}
    >
      <div
        className={cn("h-full rounded-full", r >= 1 ? "bg-success" : "bg-home")}
        style={{ width: `${Math.round(r * 100)}%` }}
      />
    </div>
  );
}

export const kindLabel = (k: SeasonGoalKind) => SEASON_GOAL_LABELS[k];

/** Seçim açık ve menajerin hedefi yoksa ödül (jeton); değilse null. Ana sayfadaki davet için. */
export function seasonGoalPending(
  data: SeasonGoals | undefined,
  clubId: string | null | undefined,
): { reward: number } | null {
  if (!data || !clubId || !data.selectionOpen || !data.options) return null;
  if (data.goals.some((g) => g.clubId === clubId)) return null;
  return { reward: data.reward };
}

/** Ana sayfa: seçim açıksa ve menajerin hedefi yoksa davet. */
export function SeasonGoalPrompt() {
  const goals = useSeasonGoals();
  const clubId = useMe().data?.user?.clubId;
  const pending = seasonGoalPending(goals.data, clubId);
  if (!pending) return null;
  return (
    <Link
      to="/season-goal"
      className="flex min-h-11 items-center gap-3 rounded-lg border border-border bg-surface p-3 text-sm hover:bg-surface-2"
    >
      <Target className="size-5 shrink-0 text-home" aria-hidden />
      <span className="min-w-0 flex-1">
        Sezon hedefini seç: tutarsa {pending.reward.toLocaleString("tr-TR")} jeton ve rozet.
      </span>
      <ChevronRight className="size-4 shrink-0 text-muted" aria-hidden />
    </Link>
  );
}
