import type { PressConference } from "@kagz/shared";
import {
  ArrowLeftRight,
  FileSignature,
  Goal,
  Mic,
  Target,
  Trophy,
  type LucideIcon,
} from "lucide-react";
import { Link } from "react-router";
import { awardsNotice } from "@/features/awards/AwardsPrompt";
import { expiringWages } from "@/features/finance/ContractPanel";
import { goalOfWeekNotice } from "@/features/goal-of-week/GoalOfWeekPrompt";
import { pressQuestionsLeft } from "@/features/press/PressConferenceCard";
import { seasonGoalPending } from "@/features/season-goal/SeasonGoal";
import {
  useClubFinance,
  useClubTrades,
  useGoalOfWeek,
  useSeasonAwards,
  useSeasonGoals,
} from "@/hooks/queries";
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
  /** Cevabını bekleyen gelen takas teklifi. */
  trades: number;
}

export function useHomePending(
  clubId: string | undefined,
  press: PressConference | null | undefined,
): HomePending {
  const finance = useClubFinance(clubId);
  const trades = useClubTrades(clubId);
  const goals = useSeasonGoals();
  const gow = goalOfWeekNotice(useGoalOfWeek().data?.current);
  const awards = awardsNotice(useSeasonAwards().data);
  return {
    pressLeft: clubId && press ? pressQuestionsLeft(press) : 0,
    expiring: clubId ? expiringWages(finance.data?.wages ?? []).length : 0,
    seasonGoal: seasonGoalPending(goals.data, clubId),
    goalOfWeek: gow?.pending ? gow.text : null,
    awards: awards?.pending ? awards.text : null,
    trades: (trades.data?.trades ?? []).filter(
      (t) => t.receiverClubId === clubId && t.status === "pending",
    ).length,
  };
}

export function pendingCount(p: HomePending): number {
  return (
    (p.pressLeft > 0 ? 1 : 0) +
    (p.expiring > 0 ? 1 : 0) +
    (p.seasonGoal ? 1 : 0) +
    (p.goalOfWeek ? 1 : 0) +
    (p.awards ? 1 : 0) +
    (p.trades > 0 ? 1 : 0)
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

const RING = {
  home: "border-home text-home",
  danger: "border-danger text-danger",
  warning: "border-warning text-warning",
  success: "border-success text-success",
} as const;

/** Yuvarlak simge, altında kısa adı; tam metin ekran okuyucuya söylenir. */
function TodoFace({
  icon: Icon,
  tone,
  count,
  label,
}: {
  icon: LucideIcon;
  tone: keyof typeof RING;
  count?: number;
  label: string;
}) {
  return (
    <>
      <span
        className={cn(
          "relative flex size-16 items-center justify-center rounded-full border-[3px] bg-surface",
          RING[tone],
        )}
      >
        <Icon className="size-6" aria-hidden />
        {!!count && (
          <span className="absolute -top-1 -right-1 flex size-6 items-center justify-center rounded-full bg-foreground text-xs font-bold text-background tabular-nums">
            {count}
          </span>
        )}
      </span>
      <span className="text-center text-xs leading-tight font-medium">{label}</span>
    </>
  );
}

const TODO_BOX = "flex w-20 shrink-0 flex-col items-center gap-1.5";

/**
 * Ana sayfa › Seni bekleyenler (Burak onayı, 2026-12-25): cevap, oy ya da karar bekleyen işler
 * yuvarlak simgeler hâlinde, en acili solda. Bekleyen iş yoksa bölüm görünmez.
 */
export function HomeTodos({
  pending,
  onOpenPress,
}: {
  pending: HomePending;
  onOpenPress: () => void;
}) {
  if (pendingCount(pending) === 0) return null;
  const links = [
    pending.expiring > 0 && {
      to: "/club",
      icon: FileSignature,
      tone: "danger" as const,
      count: pending.expiring,
      label: "Sözleşme",
      text: `${pending.expiring} oyuncunun sözleşmesi bitiyor`,
    },
    pending.trades > 0 && {
      to: "/trades",
      icon: ArrowLeftRight,
      tone: "success" as const,
      count: pending.trades,
      label: "Takas teklifi",
      text: `${pending.trades} takas teklifi cevabını bekliyor`,
    },
    pending.seasonGoal && {
      to: "/season-goal",
      icon: Target,
      tone: "home" as const,
      label: "Sezon hedefi",
      text: `Sezon hedefini seç: tutarsa ${pending.seasonGoal.reward.toLocaleString("tr-TR")} jeton ve rozet`,
    },
    pending.goalOfWeek && {
      to: "/goal-of-week",
      icon: Goal,
      tone: "home" as const,
      label: "Haftanın golü",
      text: pending.goalOfWeek,
    },
    pending.awards && {
      to: "/awards",
      icon: Trophy,
      tone: "warning" as const,
      label: "Ödül oyu",
      text: pending.awards,
    },
  ].filter((l) => !!l);
  return (
    <section aria-labelledby="home-todos-title">
      <h2 id="home-todos-title" className="mb-3 font-display text-base font-semibold">
        Seni bekleyenler
      </h2>
      <ul className="-mx-4 flex gap-2 overflow-x-auto px-4 pt-1 pb-1 [scrollbar-width:none] md:mx-0 md:flex-wrap md:px-0">
        {pending.pressLeft > 0 && (
          <li>
            <button
              type="button"
              onClick={onOpenPress}
              aria-haspopup="dialog"
              aria-label={`Basın toplantısı: ${pending.pressLeft} soru bekliyor`}
              className={TODO_BOX}
            >
              <TodoFace icon={Mic} tone="warning" count={pending.pressLeft} label="Basın" />
            </button>
          </li>
        )}
        {links.map(({ to, text, ...face }) => (
          <li key={to}>
            <Link to={to} aria-label={text} className={TODO_BOX}>
              <TodoFace {...face} />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
