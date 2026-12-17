import { AWARD_LABELS, type SeasonAwards } from "@kagz/shared";
import { ChevronRight, Trophy } from "lucide-react";
import { Link } from "react-router";
import { useSeasonAwards } from "@/hooks/queries";

/**
 * Ana sayfa için sezon sonu ödülleri satırı: metin ve menajerden oy bekleyip beklemediği.
 * Oylama başlamadıysa null.
 */
export function awardsNotice(
  data: SeasonAwards | undefined,
): { text: string; pending: boolean } | null {
  if (!data || data.status === "notStarted") return null;
  if (data.status === "voting") {
    const left = data.awards.filter((a) => !a.myVoteId && a.candidates.length > 0).length;
    return left > 0
      ? { text: `Sezon sonu ödül oylaması açık: ${left} ödülde oyun eksik.`, pending: true }
      : {
          text: "Sezon sonu ödülleri: bütün oylarını verdin, istersen değiştir.",
          pending: false,
        };
  }
  const k = data.awards.find((a) => a.kind === "kurdondor");
  const winner = k?.candidates.find((c) => c.id === k.winnerId);
  return {
    text: winner
      ? `${data.season}. sezon töreni: ${AWARD_LABELS.kurdondor} ${winner.playerName}.`
      : `${data.season}. sezon töreni açıklandı.`,
    pending: false,
  };
}

/**
 * Ana sayfa: ödül oylaması açıksa davet, tören açıklandıysa Kürdon'dor sahibi. `infoOnly` ile
 * yalnızca bilgi satırı çıkar: oy bekleyen oylama "Yapılacaklar"da gösterilir.
 */
export function AwardsPrompt({ infoOnly = false }: { infoOnly?: boolean }) {
  const notice = awardsNotice(useSeasonAwards().data);
  if (!notice || (infoOnly && notice.pending)) return null;
  return (
    <Link
      to="/awards"
      className="flex min-h-11 items-center gap-3 rounded-lg border border-warning/40 bg-surface p-3 text-sm hover:bg-surface-2"
    >
      <Trophy className="size-5 shrink-0 text-warning" aria-hidden />
      <span className="min-w-0 flex-1">{notice.text}</span>
      <ChevronRight className="size-4 shrink-0 text-muted" aria-hidden />
    </Link>
  );
}
