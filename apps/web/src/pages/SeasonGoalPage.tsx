import type { Club, SeasonGoal, SeasonGoalProgress, SeasonGoals } from "@kagz/shared";
import { Check } from "lucide-react";
import { Link } from "react-router-dom";
import { ClubBadge } from "@/components/ClubBadge";
import { Button } from "@/components/ui/button";
import {
  GoalBar,
  GoalStatus,
  goalDescription,
  kindLabel,
  progressText,
  seasonGoalErrorMessage,
} from "@/features/season-goal/SeasonGoal";
import { useClubs, useMe, useSeasonGoals, useSetSeasonGoal } from "@/hooks/queries";
import { formatKickoff } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ErrorBox, LoadingList, PageTitle } from "./common";

const card = "rounded-lg border border-border bg-surface p-3";

/** Sezon hedefi (GAME_DESIGN › Sezon hedefi): seçim, ilerleme ve bütün menajerlerin hedefleri. */
export function SeasonGoalPage() {
  const goals = useSeasonGoals();
  const clubId = useMe().data?.user?.clubId ?? undefined;
  const clubs = useClubs();
  const byId = new Map((clubs.data ?? []).map((c) => [c.id, c]));

  return (
    <div className="flex flex-col gap-4">
      <PageTitle>Sezon hedefi</PageTitle>
      {goals.isLoading ? (
        <LoadingList rows={4} />
      ) : goals.error || !goals.data ? (
        <ErrorBox error={goals.error} />
      ) : (
        <>
          <p className="text-sm text-muted">
            {goals.data.season}. sezon. Tutan hedefe {goals.data.reward.toLocaleString("tr-TR")}{" "}
            jeton ve menajer sayfasında kalıcı rozet. Hedefler ve ilerleme herkese açık.
          </p>
          {clubId && <MyGoal data={goals.data} clubId={clubId} />}
          <AllGoals goals={goals.data.goals} clubs={byId} ownClubId={clubId} />
        </>
      )}
    </div>
  );
}

function MyGoal({ data, clubId }: { data: SeasonGoals; clubId: string }) {
  const mine = data.goals.find((g) => g.clubId === clubId);
  const set = useSetSeasonGoal(clubId);
  const error = seasonGoalErrorMessage(set.error);

  if (data.selectionOpen && data.options) {
    return (
      <section aria-label="Hedefini seç" className="flex flex-col gap-2">
        <h2 className="font-display text-base font-semibold">Hedefini seç</h2>
        <p className="text-xs text-muted">
          {data.selectionClosesAt
            ? `Seçim sezonun ilk lig maçında kapanır (${formatKickoff(data.selectionClosesAt)}); o ana kadar değiştirebilirsin.`
            : "Seçim sezonun ilk lig maçında kapanır; o ana kadar değiştirebilirsin."}
        </p>
        <ul className="flex flex-col gap-2">
          {data.options.map((o) => (
            <Option
              key={o.kind}
              option={o}
              selected={mine?.kind === o.kind}
              pending={set.isPending}
              onPick={() => set.mutate(o.kind)}
            />
          ))}
        </ul>
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
      </section>
    );
  }

  return (
    <section aria-label="Hedefin" className={cn(card, "flex flex-col gap-2")}>
      <h2 className="font-display text-base font-semibold">Hedefin</h2>
      {mine ? (
        <>
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium">{kindLabel(mine.kind)}</span>
            <GoalStatus goal={mine} />
          </div>
          <p className="text-sm text-muted">{goalDescription(mine.progress)}</p>
          <GoalBar progress={mine.progress} />
          <p className="text-sm tabular-nums">{progressText(mine.progress)}</p>
          {mine.reward !== null && (
            <p className="text-sm text-success">
              {mine.reward.toLocaleString("tr-TR")} jeton hesabına yattı.
            </p>
          )}
        </>
      ) : (
        <p className="text-sm text-muted">
          Bu sezon hedef seçmedin. Seçim sezonun ilk lig maçı başlayınca kapandı.
        </p>
      )}
    </section>
  );
}

function Option({
  option,
  selected,
  pending,
  onPick,
}: {
  option: SeasonGoalProgress;
  selected: boolean;
  pending: boolean;
  onPick: () => void;
}) {
  return (
    <li className={cn(card, "flex flex-col gap-2", selected && "border-home")}>
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium">{kindLabel(option.kind)}</span>
        {selected && (
          <span className="flex items-center gap-1 text-xs font-semibold text-home">
            <Check className="size-4" aria-hidden /> Seçtiğin hedef
          </span>
        )}
      </div>
      <p className="text-sm">{goalDescription(option)}</p>
      <p className="text-xs text-muted tabular-nums">Şu an: {progressText(option)}</p>
      {!selected && (
        <Button className="min-h-11" variant="outline" disabled={pending} onClick={onPick}>
          Bu hedefi seç
        </Button>
      )}
    </li>
  );
}

function AllGoals({
  goals,
  clubs,
  ownClubId,
}: {
  goals: SeasonGoal[];
  clubs: Map<string, Club>;
  ownClubId: string | undefined;
}) {
  const sorted = [...goals].sort((a, b) =>
    (clubs.get(a.clubId)?.name ?? "").localeCompare(clubs.get(b.clubId)?.name ?? "", "tr"),
  );
  return (
    <section aria-label="Ligin hedefleri" className="flex flex-col gap-2">
      <h2 className="font-display text-base font-semibold">Ligin hedefleri</h2>
      {sorted.length === 0 ? (
        <p className="text-sm text-muted">Bu sezon henüz kimse hedef seçmedi.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {sorted.map((g) => {
            const club = clubs.get(g.clubId);
            return (
              <li
                key={g.id}
                className={cn(
                  card,
                  "flex flex-col gap-1.5",
                  g.clubId === ownClubId && "border-home",
                )}
              >
                <div className="flex items-center gap-2">
                  {club && <ClubBadge club={club} size="sm" />}
                  <Link
                    to={`/managers/${g.manager.userId}`}
                    className="flex min-h-11 min-w-0 flex-1 flex-col justify-center"
                  >
                    <span className="truncate text-sm font-medium">{g.manager.name}</span>
                    <span className="truncate text-xs text-muted">{club?.shortName ?? "?"}</span>
                  </Link>
                  <span className="text-sm font-semibold">{kindLabel(g.kind)}</span>
                  <GoalStatus goal={g} />
                </div>
                <GoalBar progress={g.progress} />
                <p className="text-xs text-muted tabular-nums">{progressText(g.progress)}</p>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
