import type { PressConference } from "@kagz/shared";
import { ChevronRight, FileSignature, Goal, Target, Trophy, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { awardsNotice } from "@/features/awards/AwardsPrompt";
import { expiringWages } from "@/features/finance/ContractPanel";
import { goalOfWeekNotice } from "@/features/goal-of-week/GoalOfWeekPrompt";
import { PressConferenceRow, pressQuestionsLeft } from "@/features/press/PressConferenceCard";
import { seasonGoalPending } from "@/features/season-goal/SeasonGoal";
import { useClubFinance, useGoalOfWeek, useSeasonAwards, useSeasonGoals } from "@/hooks/queries";
import { cn } from "@/lib/utils";

/** Menajerden bir şey bekleyen işler (ana sayfa › Yapılacaklar ve kısayollardaki noktalar). */
export interface HomePending {
  /** Cevap bekleyen basın toplantısı sorusu. */
  pressLeft: number;
  /** Sözleşmesi bu sezon biten oyuncu. */
  expiring: number;
  /** Sezon hedefi seçilmediyse ödül. */
  seasonGoal: { reward: number } | null;
  /** Haftanın golü oylaması oy bekliyorsa satır metni. */
  goalOfWeek: string | null;
  /** Sezon sonu ödüllerinde eksik oy varsa satır metni. */
  awards: string | null;
}

export function useHomePending(
  clubId: string | undefined,
  press: PressConference | null | undefined,
): HomePending {
  const finance = useClubFinance(clubId);
  const goals = useSeasonGoals();
  const gow = goalOfWeekNotice(useGoalOfWeek().data?.current);
  const awards = awardsNotice(useSeasonAwards().data);
  return {
    pressLeft: clubId && press ? pressQuestionsLeft(press) : 0,
    expiring: clubId ? expiringWages(finance.data?.wages ?? []).length : 0,
    seasonGoal: seasonGoalPending(goals.data, clubId),
    goalOfWeek: gow?.pending ? gow.text : null,
    awards: awards?.pending ? awards.text : null,
  };
}

export function pendingCount(p: HomePending): number {
  return (
    (p.pressLeft > 0 ? 1 : 0) +
    (p.expiring > 0 ? 1 : 0) +
    (p.seasonGoal ? 1 : 0) +
    (p.goalOfWeek ? 1 : 0) +
    (p.awards ? 1 : 0)
  );
}

/** Bekleyen işi olan sayfalar: kısayol kutusunda nokta gösterilir. */
export function pendingRoutes(p: HomePending): ReadonlySet<string> {
  const out = new Set<string>();
  if (p.seasonGoal) out.add("/season-goal");
  if (p.goalOfWeek) out.add("/goal-of-week");
  if (p.awards) out.add("/awards");
  return out;
}

function TodoLink({
  to,
  icon: Icon,
  tone = "home",
  children,
}: {
  to: string;
  icon: LucideIcon;
  tone?: "home" | "danger" | "warning";
  children: ReactNode;
}) {
  return (
    <Link
      to={to}
      className={cn(
        "flex min-h-14 items-center gap-3 rounded-lg border bg-surface p-3 text-sm hover:bg-surface-2",
        tone === "danger"
          ? "border-danger/50"
          : tone === "warning"
            ? "border-warning/50"
            : "border-home/50",
      )}
    >
      <Icon
        className={cn(
          "size-5 shrink-0",
          tone === "danger" ? "text-danger" : tone === "warning" ? "text-warning" : "text-home",
        )}
        aria-hidden
      />
      <span className="min-w-0 flex-1">{children}</span>
      <ChevronRight className="size-4 shrink-0 text-muted" aria-hidden />
    </Link>
  );
}

/**
 * Ana sayfa › Yapılacaklar: menajerden cevap, oy ya da karar bekleyen işler tek yerde, en acili
 * üstte. Bekleyen iş yoksa bölüm görünmez. Taktik durumu "Sıradaki maç" kartındadır.
 */
export function HomeTodos({
  pending,
  press,
  onOpenPress,
  stacked = false,
}: {
  pending: HomePending;
  press: PressConference | null | undefined;
  onOpenPress: () => void;
  /** Dar yan sütunda: geniş ekranda da tek sütun. */
  stacked?: boolean;
}) {
  const count = pendingCount(pending);
  if (count === 0) return null;
  return (
    <section aria-labelledby="home-todos-title">
      <h2
        id="home-todos-title"
        className="mb-2 flex items-center gap-2 font-display text-base font-semibold"
      >
        Yapılacaklar
        <span
          aria-label={`${count} iş bekliyor`}
          className="flex h-5 min-w-5 items-center justify-center rounded-full bg-home px-1.5 text-xs font-bold text-background tabular-nums"
        >
          {count}
        </span>
      </h2>
      <ul className={cn("flex flex-col gap-2", !stacked && "lg:grid lg:grid-cols-2")}>
        {pending.pressLeft > 0 && press && (
          <li>
            <PressConferenceRow pc={press} onOpen={onOpenPress} />
          </li>
        )}
        {pending.expiring > 0 && (
          <li>
            <TodoLink to="/club" icon={FileSignature} tone="danger">
              <span className="block font-semibold">
                {pending.expiring} oyuncunun sözleşmesi bitiyor
              </span>
              <span className="block text-xs text-muted">
                Yenilemezsen sezon sonunda serbest kalırlar.
              </span>
            </TodoLink>
          </li>
        )}
        {pending.seasonGoal && (
          <li>
            <TodoLink to="/season-goal" icon={Target}>
              Sezon hedefini seç: tutarsa {pending.seasonGoal.reward.toLocaleString("tr-TR")} jeton
              ve rozet.
            </TodoLink>
          </li>
        )}
        {pending.goalOfWeek && (
          <li>
            <TodoLink to="/goal-of-week" icon={Goal}>
              {pending.goalOfWeek}
            </TodoLink>
          </li>
        )}
        {pending.awards && (
          <li>
            <TodoLink to="/awards" icon={Trophy} tone="warning">
              {pending.awards}
            </TodoLink>
          </li>
        )}
      </ul>
    </section>
  );
}
