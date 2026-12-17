import { AWARD_LABELS, AWARD_KINDS, BOOSTED_AWARDS, type SeasonAwards } from "@kagz/shared";
import {
  AwardCard,
  awardDescription,
  awardErrorMessage,
  AwardRulesNote,
  Ceremony,
} from "@/features/awards/Awards";
import { useClubs, useMe, useSeasonAwards, useVoteAward } from "@/hooks/queries";
import { useCelebrateOnce } from "@/lib/celebrate";
import { ErrorBox, LoadingList, PageTitle } from "./common";

/**
 * Tören açıklanınca kulübün kazandıkları: lig ve kupa şampiyonluğu, oyuncularının ödülleri
 * (Yılın Çöpü kutlanmaz). Kazanılan bir şey yoksa `null`.
 */
export function ownHonours(data: SeasonAwards | undefined, clubId: string | null) {
  if (!data || data.status !== "revealed" || !clubId) return null;
  const champion = data.championClubId === clubId;
  const cup = data.cupWinnerClubId === clubId;
  const lines = [
    ...(champion ? ["Lig şampiyonu"] : []),
    ...(cup ? ["Kupa şampiyonu"] : []),
    ...data.awards.flatMap((a) => {
      if (!BOOSTED_AWARDS.includes(a.kind)) return [];
      const w = a.candidates.find((c) => c.id === a.winnerId);
      return w && w.clubId === clubId ? [`${AWARD_LABELS[a.kind]}: ${w.playerName}`] : [];
    }),
  ];
  if (lines.length === 0) return null;
  return {
    title: champion ? "Şampiyonluk!" : cup ? "Kupa sizin!" : "Ödül sizin!",
    subtitle: `${data.season}. sezon · ${lines.join(" · ")}`,
  };
}

/** Sezon sonu ödülleri: oylama ve tören (GAME_DESIGN › Sezon sonu ödülleri). */
export function AwardsPage() {
  const awards = useSeasonAwards();
  const vote = useVoteAward();
  const clubs = useClubs();
  const me = useMe();
  const byId = new Map((clubs.data ?? []).map((c) => [c.id, c]));
  const data = awards.data;
  const honours = ownHonours(data, me.data?.user?.clubId ?? null);
  useCelebrateOnce(honours && data ? `awards:${data.season}` : null, honours);

  return (
    <div className="flex flex-col gap-4">
      <PageTitle>Sezon sonu ödülleri</PageTitle>
      {awards.isLoading ? (
        <LoadingList rows={4} />
      ) : awards.error || !data ? (
        <ErrorBox error={awards.error} />
      ) : (
        <>
          {data.status === "notStarted" ? (
            <>
              <p className="text-sm text-muted">
                {data.season}. sezon sürüyor. Son lig maçından sonra adaylar belli olur ve oylama
                açılır.
              </p>
              <ul className="flex flex-col gap-2">
                {AWARD_KINDS.map((k) => (
                  <li key={k} className="rounded-lg border border-border bg-surface p-3 text-sm">
                    <p className="font-semibold">{AWARD_LABELS[k]}</p>
                    <p className="text-xs text-muted">{awardDescription(k, data.rules)}</p>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <>
              {data.status === "revealed" && <Ceremony data={data} clubs={byId} />}
              {vote.error && (
                <p role="alert" className="text-sm text-danger">
                  {awardErrorMessage(vote.error)}
                </p>
              )}
              {data.awards.map((a) => (
                <AwardCard
                  key={a.kind}
                  award={a}
                  data={data}
                  clubs={byId}
                  ownClubId={me.data?.user?.clubId ?? null}
                  voting={vote.isPending}
                  onVote={(kind, candidateId) =>
                    vote.mutate({ season: data.season, kind, candidateId })
                  }
                />
              ))}
            </>
          )}
          <AwardRulesNote data={data} />
        </>
      )}
    </div>
  );
}
