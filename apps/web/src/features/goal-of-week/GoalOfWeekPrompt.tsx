import { ChevronRight, Goal } from "lucide-react";
import { Link } from "react-router-dom";
import { useGoalOfWeek } from "@/hooks/queries";

/** Ana sayfa: haftanın golü oylaması açıksa davet; kapandıysa kazanan. */
export function GoalOfWeekPrompt() {
  const current = useGoalOfWeek().data?.current;
  if (!current || current.candidates.length === 0) return null;
  const winner = current.candidates.find((c) => c.id === current.winnerId);
  const text =
    current.status === "open"
      ? current.myVoteId
        ? `${current.week}. haftanın golü: oyunu verdin, istersen değiştir.`
        : `${current.week}. haftanın golü oylaması açık: ${current.candidates.length} aday seni bekliyor.`
      : winner
        ? `${current.week}. haftanın golü: ${winner.playerName} (${winner.votes ?? 0} oy).`
        : `${current.week}. haftanın golü oylaması kapandı.`;
  return (
    <Link
      to="/goal-of-week"
      className="flex min-h-11 items-center gap-3 rounded-lg border border-border bg-surface p-3 text-sm hover:bg-surface-2"
    >
      <Goal className="size-5 shrink-0 text-home" aria-hidden />
      <span className="min-w-0 flex-1">{text}</span>
      <ChevronRight className="size-4 shrink-0 text-muted" aria-hidden />
    </Link>
  );
}
