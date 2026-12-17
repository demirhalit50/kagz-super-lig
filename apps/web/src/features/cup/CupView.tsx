import { CUP_ROUND_LABELS, type Club, type Cup, type CupRound, type CupTie } from "@kagz/shared";
import { Flame, Trophy } from "lucide-react";
import { Link } from "react-router";
import { ClubBadge } from "@/components/ClubBadge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useClubs, useCup, useMe } from "@/hooks/queries";
import { formatKickoff, formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ErrorBox, LoadingList } from "@/pages/common";

/** Eşleşmenin nasıl bittiği: "uzatmada", "penaltılarla 4–3". */
export function decidedText(t: CupTie): string | null {
  if (t.decidedBy === "extraTime") return "uzatmada";
  if (t.decidedBy === "penalties" && t.penalties) {
    return `penaltılarla ${t.penalties.home}–${t.penalties.away}`;
  }
  return null;
}

function Side({ club, won, lost }: { club: Club | undefined; won: boolean; lost: boolean }) {
  return (
    <span className={cn("flex min-w-0 items-center gap-2", lost && "text-muted")}>
      {club && <ClubBadge club={club} size="sm" />}
      <span className={cn("truncate", won && "font-semibold")}>{club?.name ?? "?"}</span>
    </span>
  );
}

/**
 * Kupa ateşi etiketi. Kilitlenmemiş maçta alacak takım o anki lig sırasına göredir ve sıra
 * değiştikçe değişebilir; kesinleşmesi maç kilitlenince olur (GAME_DESIGN › Lig kupası).
 */
export function underdogText(tie: Pick<CupTie, "status">, name: string): string {
  return tie.status === "scheduled"
    ? `Kupa ateşi: ${name} (şu anki sıraya göre)`
    : `Kupa ateşi: ${name}`;
}

export function TieCard({
  tie,
  clubs,
  mine,
}: {
  tie: CupTie;
  clubs: Map<string, Club>;
  mine?: boolean;
}) {
  const home = clubs.get(tie.homeClubId);
  const away = clubs.get(tie.awayClubId);
  const extra = decidedText(tie);
  const underdog = tie.underdogClubId ? clubs.get(tie.underdogClubId) : undefined;
  const played = tie.status === "played" && tie.score;
  return (
    <Link
      to={`/matches/${tie.fixtureId}`}
      className={cn(
        "flex flex-col gap-1.5 rounded-lg border bg-surface p-3 text-sm hover:bg-surface-2",
        mine ? "border-home" : "border-border",
      )}
    >
      <div className="flex items-center gap-2">
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <Side
            club={home}
            won={tie.winnerClubId === tie.homeClubId}
            lost={!!tie.winnerClubId && tie.winnerClubId !== tie.homeClubId}
          />
          <Side
            club={away}
            won={tie.winnerClubId === tie.awayClubId}
            lost={!!tie.winnerClubId && tie.winnerClubId !== tie.awayClubId}
          />
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1.5 font-display font-bold tabular-nums">
          {played ? (
            <>
              <span>{tie.score!.home}</span>
              <span>{tie.score!.away}</span>
            </>
          ) : tie.status === "live" ? (
            <span className="rounded bg-danger px-1.5 py-0.5 text-[10px] font-bold text-background">
              CANLI
            </span>
          ) : (
            <span className="text-xs font-normal text-muted">
              {formatKickoff(tie.scheduledAt).split(" ").slice(-1)}
            </span>
          )}
        </div>
      </div>
      {(extra || underdog || tie.neutral) && (
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted">
          {extra && <span>{extra}</span>}
          {tie.neutral && <span>tarafsız saha</span>}
          {underdog && (
            <span className="inline-flex items-center gap-1 text-warning">
              <Flame className="size-3" aria-hidden /> {underdogText(tie, underdog.name)}
            </span>
          )}
        </div>
      )}
    </Link>
  );
}

function RoundSection({
  round,
  clubs,
  myClubId,
}: {
  round: CupRound;
  clubs: Map<string, Club>;
  myClubId: string | undefined;
}) {
  return (
    <section aria-label={CUP_ROUND_LABELS[round.round]} className="flex flex-col gap-2">
      <h3 className="flex items-baseline justify-between gap-2">
        <span className="font-display text-lg font-bold">{CUP_ROUND_LABELS[round.round]}</span>
        <span className="text-xs text-muted">{formatKickoff(round.scheduledAt)}</span>
      </h3>
      {!round.drawn ? (
        <p className="rounded-md border border-dashed border-border px-3 py-2 text-sm text-muted">
          Kura önceki tur bitince çekilir.
        </p>
      ) : (
        <div className="grid gap-2 sm:grid-cols-2">
          {round.ties.map((t) => (
            <TieCard
              key={t.id}
              tie={t}
              clubs={clubs}
              mine={!!myClubId && (t.homeClubId === myClubId || t.awayClubId === myClubId)}
            />
          ))}
        </div>
      )}
      {round.luckyLoserClubIds.length > 0 && (
        <p className="text-xs text-muted">
          Şanslı kaybeden:{" "}
          {round.luckyLoserClubIds.map((id) => clubs.get(id)?.name ?? "?").join(", ")}
        </p>
      )}
      {round.byeClubIds.length > 0 && (
        <p className="text-xs text-muted">
          Bay geçen: {round.byeClubIds.map((id) => clubs.get(id)?.name ?? "?").join(", ")}
        </p>
      )}
    </section>
  );
}

function Rules({ cup }: { cup: Cup }) {
  const r = cup.rules;
  return (
    <details className="rounded-lg border border-border bg-surface text-sm">
      <summary className="flex min-h-11 cursor-pointer items-center px-3 font-medium">
        Kupa kuralları
      </summary>
      <ul className="flex list-disc flex-col gap-1 px-7 pb-3 text-muted">
        <li>
          Tek maç eleme. Tüm takımlar 1. turda oynar (tek sayıdaysa ligde en altta olan bay geçer).
          Bir sonraki tur 4, 8 ya da 16 takıma en iyi kaybedenlerle tamamlanır.
        </li>
        <li>
          Ligde daha altta olan iç sahada oynar. Final tarafsız sahada. Ligde en az {r.underdogGap}{" "}
          sıra aşağıdaki takım kupa ateşiyle o maçta +{r.underdogBonus.toLocaleString("tr-TR")}{" "}
          alır.
        </li>
        <li>Beraberlikte {r.extraTimeMinutes} dakika uzatma, yine eşitse penaltılar.</li>
        <li>
          Ödül: tur geçene {formatMoney(r.prizes.roundWin)}, finalde kaybedene{" "}
          {formatMoney(r.prizes.runnerUp)}, şampiyona {formatMoney(r.prizes.winner)}.
        </li>
      </ul>
    </details>
  );
}

/** Lig kupası: şampiyon, turlar alt alta (telefonda), kurallar. */
export function CupView() {
  const cup = useCup();
  const clubs = useClubs();
  const me = useMe();
  if (cup.isLoading || clubs.isLoading) return <LoadingList rows={4} />;
  if (cup.error) return <ErrorBox error={cup.error} />;
  if (!cup.data) return null;
  const byId = new Map((clubs.data ?? []).map((c) => [c.id, c]));
  const champion = cup.data.championClubId ? byId.get(cup.data.championClubId) : undefined;
  return (
    <div className="flex flex-col gap-5">
      {champion && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Trophy className="size-5 text-warning" aria-hidden /> Kupa şampiyonu
            </CardTitle>
          </CardHeader>
          <CardContent className="flex items-center gap-3">
            <ClubBadge club={champion} size="lg" />
            <span className="font-display text-lg font-bold">{champion.name}</span>
          </CardContent>
        </Card>
      )}
      {cup.data.rounds.map((r) => (
        <RoundSection
          key={r.round}
          round={r}
          clubs={byId}
          myClubId={me.data?.user?.clubId ?? undefined}
        />
      ))}
      <Rules cup={cup.data} />
    </div>
  );
}
