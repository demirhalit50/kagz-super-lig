import type { GoalOfWeekOverview } from "@kagz/shared";
import { ChevronRight, Goal } from "lucide-react";
import { Link } from "react-router";
import { useGoalOfWeek } from "@/hooks/queries";

/**
 * Ana sayfa için haftanın golü satırı: metin ve menajerden bir şey bekleyip beklemediği
 * (oylama açık ve oy verilmemiş). Gösterilecek bir şey yoksa null.
 */
export function goalOfWeekNotice(
  current: GoalOfWeekOverview["current"] | undefined,
): { text: string; pending: boolean } | null {
  if (!current || current.candidates.length === 0) return null;
  const winner = current.candidates.find((c) => c.id === current.winnerId);
  if (current.status === "open") {
    return current.myVoteId
      ? { text: `${current.week}. haftanın golü: oyunu verdin, istersen değiştir.`, pending: false }
      : {
          text: `${current.week}. haftanın golü oylaması açık: ${current.candidates.length} aday seni bekliyor.`,
          pending: true,
        };
  }
  return {
    text: winner
      ? `${current.week}. haftanın golü: ${winner.playerName} (${winner.votes ?? 0} oy).`
      : `${current.week}. haftanın golü oylaması kapandı.`,
    pending: false,
  };
}

/**
 * Ana sayfa: haftanın golü oylaması açıksa davet; kapandıysa kazanan. `infoOnly` ile yalnızca
 * bilgi satırı çıkar: oy bekleyen oylama "Yapılacaklar"da gösterilir.
 */
export function GoalOfWeekPrompt({ infoOnly = false }: { infoOnly?: boolean }) {
  const notice = goalOfWeekNotice(useGoalOfWeek().data?.current);
  if (!notice || (infoOnly && notice.pending)) return null;
  return (
    <Link
      to="/goal-of-week"
      className="flex min-h-11 items-center gap-3 rounded-lg border border-border bg-surface p-3 text-sm hover:bg-surface-2"
    >
      <Goal className="size-5 shrink-0 text-home" aria-hidden />
      <span className="min-w-0 flex-1">{notice.text}</span>
      <ChevronRight className="size-4 shrink-0 text-muted" aria-hidden />
    </Link>
  );
}
