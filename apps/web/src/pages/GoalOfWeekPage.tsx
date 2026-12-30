import { WeeklyFilm } from "@/features/goal3d/WeeklyFilm";
import { SeasonReel } from "@/features/goal3d/SeasonReel";
import {
  GoalOfWeekCard,
  GoalOfWeekWinners,
  voteErrorMessage,
} from "@/features/goal-of-week/GoalOfWeek";
import { HardestShotCard } from "@/features/goal-of-week/HardestShotCard";
import { useClubs, useGoalOfWeek, useMe, useVoteGoalOfWeek } from "@/hooks/queries";
import { ErrorBox, LoadingList, PageTitle } from "./common";

/** Haftanın golü: adaylar, oylama ve sezonun kazananları (GAME_DESIGN › Haftanın golü). */
export function GoalOfWeekPage() {
  const gotw = useGoalOfWeek();
  const vote = useVoteGoalOfWeek();
  const clubs = useClubs();
  const me = useMe();
  const byId = new Map((clubs.data ?? []).map((c) => [c.id, c]));
  const current = gotw.data?.current ?? null;

  return (
    <div className="flex flex-col gap-4">
      <PageTitle>Haftanın golü</PageTitle>
      {gotw.isLoading ? (
        <LoadingList rows={5} />
      ) : gotw.error ? (
        <ErrorBox error={gotw.error} />
      ) : (
        <>
          {current ? (
            <GoalOfWeekCard
              week={current}
              clubs={byId}
              ownClubId={me.data?.user?.clubId ?? null}
              voting={vote.isPending}
              error={voteErrorMessage(vote.error)}
              onVote={(candidateId) =>
                vote.mutate({ season: current.season, week: current.week, candidateId })
              }
            />
          ) : (
            <p className="text-sm text-muted">
              Bu sezon henüz maçları biten bir hafta yok. İlk hafta bitince adaylar burada.
            </p>
          )}
          <HardestShotCard shot={gotw.data?.hardestShot} clubs={byId} />
          <WeeklyFilm clubs={byId} />
          <SeasonReel winners={gotw.data?.winners ?? []} clubs={byId} />
          <GoalOfWeekWinners winners={gotw.data?.winners ?? []} clubs={byId} />
        </>
      )}
    </div>
  );
}
