import type { ClubCoach } from "@kagz/shared";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CoachAttributes, coachAverage, coachSummary } from "@/features/coach/CoachAttributes";
import { CoachShortlist } from "@/features/coach/CoachShortlist";
import { Fact } from "@/features/squad/PlayerSheet";
import { useClubCoach, useClubs, useCoaches, useFireCoach, useMe } from "@/hooks/queries";
import { formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ErrorBox, LoadingList, PageTitle, NoClubPlaceholder } from "./common";

/**
 * Antrenör (GAME_DESIGN > Antrenör). Kendi hocan ve sözleşmen, kovma, haftalık aday listesi
 * (doğrudan anlaşma) ve lig genelinde kimin hangi hocayla çalıştığı.
 */
export function CoachPage() {
  const me = useMe();
  const clubId = me.data?.user?.clubId ?? undefined;
  const own = useClubCoach(clubId);

  return (
    <div className="flex flex-col gap-4">
      <PageTitle>Antrenör</PageTitle>
      {!clubId ? (
        <NoClubPlaceholder />
      ) : own.isLoading ? (
        <LoadingList rows={3} />
      ) : own.error || !own.data ? (
        <ErrorBox error={own.error} />
      ) : (
        <OwnCoach club={own.data} />
      )}
      {clubId && <CoachShortlist clubId={clubId} />}
      <LeagueCoaches ownClubId={clubId} />
    </div>
  );
}

function OwnCoach({ club }: { club: ClubCoach }) {
  const fire = useFireCoach();
  const [confirming, setConfirming] = useState(false);
  const { coach, contract } = club;

  if (!coach || !contract) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Hocan yok</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-2 text-sm text-muted">
          <p>
            Hocasız kulüpte oyuncuların gelişimi hocadan ne olumlu ne olumsuz etkilenir; potansiyel
            aralıkları en geniş haliyle görünür.
          </p>
          <p>Aşağıdaki bu haftanın adaylarından biriyle anlaşabilirsin.</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          {coach.firstName} {coach.lastName}
        </CardTitle>
        <p className="text-sm text-muted">
          {coach.age} yaş · {coachSummary(coach.attributes)}
        </p>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <dl className="grid grid-cols-3 gap-2 text-center">
          <Fact label="Maaş" value={`${formatMoney(contract.salary)}/sezon`} small />
          <Fact label="Sözleşme" value={`${contract.untilSeason}. sezona kadar`} small />
          <Fact label="Kovma tazminatı" value={formatMoney(contract.fireCost)} small />
        </dl>

        <CoachAttributes attributes={coach.attributes} />

        {!confirming ? (
          <Button variant="outline" className="h-11" onClick={() => setConfirming(true)}>
            Hocayı kov
          </Button>
        ) : (
          <div
            role="alertdialog"
            aria-label="Hocayı kovma onayı"
            className="flex flex-col gap-3 rounded-lg border border-danger/40 bg-danger/10 p-3 text-sm"
          >
            <p>
              Kalan {contract.seasonsLeft} sezonluk maaşın yarısı,{" "}
              <strong className="tabular-nums">{formatMoney(contract.fireCost)}</strong>, tazminat
              olarak bütçenden düşer. Bu geri alınamaz.
            </p>
            {fire.error && (
              <p role="alert" className="text-danger">
                {fire.error instanceof Error ? fire.error.message : "Kovulamadı"}
              </p>
            )}
            <div className="grid grid-cols-2 gap-2">
              <Button
                variant="outline"
                className="h-11"
                onClick={() => {
                  fire.reset();
                  setConfirming(false);
                }}
              >
                Vazgeç
              </Button>
              <Button
                className="h-11 bg-danger text-background hover:bg-danger/90"
                disabled={fire.isPending}
                onClick={() => fire.mutate(club.clubId, { onSuccess: () => setConfirming(false) })}
              >
                {fire.isPending ? "Kovuluyor…" : "Evet, kov"}
              </Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/** Lig genelinde kulüplerin hocaları (herkese açık; maaş ve sözleşme görünmez). */
function LeagueCoaches({ ownClubId }: { ownClubId: string | undefined }) {
  const coaches = useCoaches();
  const clubs = useClubs();
  const coachByClub = new Map((coaches.data ?? []).map((c) => [c.clubId, c]));

  return (
    <Card>
      <CardHeader>
        <CardTitle>Lig geneli</CardTitle>
      </CardHeader>
      <CardContent>
        {coaches.isLoading || clubs.isLoading ? (
          <LoadingList rows={3} />
        ) : coaches.error ? (
          <ErrorBox error={coaches.error} />
        ) : (
          <ul className="flex flex-col" aria-label="Kulüplerin hocaları">
            {(clubs.data ?? []).map((club) => {
              const c = coachByClub.get(club.id);
              return (
                <li
                  key={club.id}
                  className={cn(
                    "flex items-center gap-3 border-b border-border/50 px-2 py-2 text-sm last:border-0",
                    club.id === ownClubId && "rounded-md bg-surface-2",
                  )}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{club.name}</span>
                    <span className="block truncate text-xs text-muted">
                      {c
                        ? `${c.firstName} ${c.lastName} · ${coachSummary(c.attributes)}`
                        : "Hoca yok"}
                    </span>
                  </span>
                  {c && (
                    <span className="shrink-0 text-right">
                      <span className="block font-semibold tabular-nums">
                        {coachAverage(c.attributes)}
                      </span>
                      <span className="text-[11px] text-muted">Ort.</span>
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
