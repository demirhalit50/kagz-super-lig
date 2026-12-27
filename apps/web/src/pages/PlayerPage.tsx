import type { CSSProperties } from "react";
import { ProfilePortrait } from "@/features/player/ProfilePortrait";
import { RecentRatings } from "@/features/player/RecentRatings";
import { AvailabilityTags } from "@/features/squad/Availability";
import { PlayingTimeTag } from "@/features/squad/PlayingTime";
import { LoanTag } from "@/features/squad/LoanTag";
import { NickTag } from "@/features/trolls/effects";
import { PERSONALITY_DESCRIPTIONS, PERSONALITY_LABELS, POSITION_LABELS } from "@kagz/shared";
import { ArrowLeftRight, Star } from "lucide-react";
import { Link, useParams } from "react-router";
import { ClubBadge } from "@/components/ClubBadge";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { AbilityChart } from "@/features/player/AbilityChart";
import { AttributeRadar } from "@/features/player/AttributeRadar";
import { ShareCardButton } from "@/features/player/PlayerShareCard";
import { AttributeGroups, Fact } from "@/features/squad/PlayerSheet";
import { fullName } from "@/features/squad/player-utils";
import { PlayerAwards } from "@/features/awards/Awards";
import { PlayerGoalOfWeekAwards } from "@/features/goal-of-week/GoalOfWeek";
import { ContractPanel, ContractSummary } from "@/features/finance/ContractPanel";
import { SeasonRatingLine } from "@/features/match/RatingBadge";
import { MarketValueLine } from "@/features/player/MarketValue";
import { isFeatureReady } from "@/lib/features";
import {
  useClubs,
  useGoalOfWeek,
  useMe,
  usePlayer,
  usePlayerTeamOfWeekCount,
  useSeasonAwards,
} from "@/hooks/queries";
import { ErrorBox, LoadingList, PageTitle } from "./common";
import { abilityTone } from "@/lib/rating";

/**
 * Oyuncu profili (GAME_DESIGN > Görünürlük): açık veriler, potansiyel aralığı, kişilik ve gelişim
 * katsayısının yerine sezon sezon MY grafiği. Gizli değerler yoktur.
 */
export function PlayerPage() {
  const { playerId } = useParams();
  const profile = usePlayer(playerId);
  const teamOfWeek = usePlayerTeamOfWeekCount(playerId);
  const clubs = useClubs();
  const awards = (useGoalOfWeek().data?.winners ?? []).filter(
    (w) => w.candidate.playerId === playerId,
  );

  const seasonAwards = useSeasonAwards();
  const myClubId = useMe().data?.user?.clubId ?? null;

  if (profile.isLoading) {
    return (
      <>
        <PageTitle>Oyuncu</PageTitle>
        <LoadingList rows={3} kind="profile" />
      </>
    );
  }
  if (profile.error || !profile.data) {
    return (
      <>
        <PageTitle>Oyuncu</PageTitle>
        <ErrorBox error={profile.error} />
      </>
    );
  }

  const { player, history, attributeChanges: changes } = profile.data;
  const club = clubs.data?.find((c) => c.id === player.clubId);
  const first = history[0];
  const change = first && history.length > 1 ? player.currentAbility - first.currentAbility : null;

  return (
    <div className="flex flex-col gap-4">
      <div
        className="profile-banner flex min-h-48 items-center gap-3 border border-border p-4 sm:min-h-56 sm:p-6"
        style={{ "--profile-color": club?.primaryColor ?? "var(--color-home)" } as CSSProperties}
      >
        <ProfilePortrait player={player} club={club} />
        <div className="w-[62%] min-w-0">
          <div className="mb-1 flex flex-wrap items-center gap-2">
            {player.shirtNumber != null && (
              <span className="font-display text-base font-semibold text-slate-300">
                #{player.shirtNumber}
              </span>
            )}
            <Badge variant="outline">{POSITION_LABELS[player.position]}</Badge>
          </div>
          <h1 className="font-display text-2xl font-bold leading-tight break-words sm:text-4xl">
            {fullName(player)}
            <NickTag playerId={player.id} />
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted">
            <AvailabilityTags player={player} />
            <PlayingTimeTag player={player} />
            <LoanTag player={player} withOwner />
            {club ? (
              <Link
                to={`/clubs/${club.id}`}
                className="flex min-h-11 min-w-0 items-center gap-2 break-words text-foreground underline-offset-2 hover:underline"
              >
                <ClubBadge club={club} size="sm" />
                <span className="min-w-0 break-words">{club.name}</span>
              </Link>
            ) : (
              !player.clubId && <span>Serbest oyuncu</span>
            )}
          </div>
          <div className="mt-2">
            <div className="manager-skill">
              <b>{player.currentAbility} MY</b>
              <span>
                Potansiyel {player.potentialRange.min}–{player.potentialRange.max}
              </span>
            </div>
            <ShareCardButton player={player} club={club ?? null} />
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 empty:hidden">
        <PlayerAwards data={seasonAwards.data} playerId={player.id} />
        <PlayerGoalOfWeekAwards winners={awards} />
        {(teamOfWeek.data?.count ?? 0) > 0 && (
          <Link
            to="/team-of-week"
            className="flex min-h-11 items-center gap-2 rounded-lg border border-warning/25 bg-warning/5 px-3 text-sm"
          >
            <Star className="size-4 text-warning" aria-hidden />
            Haftanın 11'ine {teamOfWeek.data!.count} kez seçildi
          </Link>
        )}
      </div>

      <dl className="grid grid-cols-4 gap-2 text-center">
        <Fact
          label="MY"
          value={
            <span className={abilityTone(player.currentAbility)}>{player.currentAbility}</span>
          }
          strong
        />
        <Fact
          label="Potansiyel"
          value={`${player.potentialRange.min}–${player.potentialRange.max}`}
        />
        <Fact label="Yaş" value={player.age} />
        <Fact label="Kişilik" value={PERSONALITY_LABELS[player.personality]} small />
      </dl>
      <p className="-mt-2 text-xs text-muted">
        Potansiyel kesin değil, tahmini bir aralık. Antrenörün oyuncu tanıması arttıkça daralır.
      </p>
      <p className="-mt-2 text-xs text-muted">
        {PERSONALITY_LABELS[player.personality]}: {PERSONALITY_DESCRIPTIONS[player.personality]}
      </p>
      <SeasonRatingLine rating={player.seasonRating} />
      {player.clubId && (
        <RecentRatings clubId={player.clubId} playerId={player.id} clubs={clubs.data ?? []} />
      )}
      <MarketValueLine value={player.marketValue} />

      {myClubId && player.clubId === myClubId && (
        <ContractSummary clubId={myClubId} playerId={player.id} />
      )}

      <Card>
        <CardHeader>
          <CardTitle>Özellikler</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)] lg:items-start lg:gap-6">
          <AttributeRadar key={player.position} player={player} positional />
          <div className="flex min-w-0 flex-col gap-4">
            {changes && (
              <p className="-mb-2 text-xs text-muted">
                {Object.keys(changes.changes).length > 0
                  ? `Oklar: son ${changes.weeks} haftadaki değişim.`
                  : `Son ${changes.weeks} haftada özellikleri değişmedi.`}
              </p>
            )}
            <AttributeGroups player={player} changes={changes} />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Sezon sezon MY</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          <AbilityChart history={history} />
          {change !== null && first && (
            <p className="text-sm text-muted">
              {first.season}. sezondan bu yana{" "}
              <span className="font-semibold text-foreground tabular-nums">
                {change > 0 ? `+${change}` : change}
              </span>{" "}
              MY.
            </p>
          )}
        </CardContent>
      </Card>

      {myClubId && player.clubId === myClubId && (
        <ContractPanel clubId={myClubId} playerId={player.id} />
      )}
      {myClubId &&
        club &&
        club.id !== myClubId &&
        !club.isBot &&
        club.ownerName &&
        isFeatureReady("trades") && (
          <Link
            to={`/trades?club=${club.id}&player=${player.id}`}
            className="flex min-h-11 items-center justify-center gap-2 rounded-md border border-border text-sm font-medium hover:bg-surface-2"
          >
            <ArrowLeftRight className="size-4" aria-hidden />
            Takas teklif et
          </Link>
        )}
    </div>
  );
}
