import { AWARD_LABELS, AWARD_KINDS } from "@kagz/shared";
import {
  AwardCard,
  awardDescription,
  awardErrorMessage,
  AwardRulesNote,
  Ceremony,
} from "@/features/awards/Awards";
import { useClubs, useMe, useSeasonAwards, useVoteAward } from "@/hooks/queries";
import { ErrorBox, LoadingList, PageTitle } from "./common";

/** Sezon sonu ödülleri: oylama ve tören (GAME_DESIGN › Sezon sonu ödülleri). */
export function AwardsPage() {
  const awards = useSeasonAwards();
  const vote = useVoteAward();
  const clubs = useClubs();
  const me = useMe();
  const byId = new Map((clubs.data ?? []).map((c) => [c.id, c]));
  const data = awards.data;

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
