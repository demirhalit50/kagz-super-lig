import { AWARD_LABELS } from "@kagz/shared";
import { ChevronRight, Trophy } from "lucide-react";
import { Link } from "react-router-dom";
import { useSeasonAwards } from "@/hooks/queries";

/** Ana sayfa: ödül oylaması açıksa davet, tören açıklandıysa Kürdon'dor sahibi. */
export function AwardsPrompt() {
  const data = useSeasonAwards().data;
  if (!data || data.status === "notStarted") return null;
  const k = data.awards.find((a) => a.kind === "kurdondor");
  const winner = k?.candidates.find((c) => c.id === k.winnerId);
  const left = data.awards.filter((a) => !a.myVoteId && a.candidates.length > 0).length;
  const text =
    data.status === "voting"
      ? left > 0
        ? `Sezon sonu ödül oylaması açık: ${left} ödülde oyun eksik.`
        : "Sezon sonu ödülleri: bütün oylarını verdin, istersen değiştir."
      : winner
        ? `${data.season}. sezon töreni: ${AWARD_LABELS.kurdondor} ${winner.playerName}.`
        : `${data.season}. sezon töreni açıklandı.`;
  return (
    <Link
      to="/awards"
      className="flex min-h-11 items-center gap-3 rounded-lg border border-warning/40 bg-surface p-3 text-sm hover:bg-surface-2"
    >
      <Trophy className="size-5 shrink-0 text-warning" aria-hidden />
      <span className="min-w-0 flex-1">{text}</span>
      <ChevronRight className="size-4 shrink-0 text-muted" aria-hidden />
    </Link>
  );
}
