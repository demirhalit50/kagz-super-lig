import type { ClubScout } from "@kagz/shared";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ScoutFillNote, ScoutOutlookFacts, ScoutWeeklyNote } from "@/features/scout/ScoutOutlook";
import { ScoutShortlist } from "@/features/scout/ScoutShortlist";
import { Fact } from "@/features/squad/PlayerSheet";
import { useClubs, useClubScout, useFireScout, useMe, useScouts } from "@/hooks/queries";
import { displayAttribute } from "@/lib/attribute-scale";
import { formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ErrorBox, LoadingList, NoClubPlaceholder, PageTitle } from "./common";

/**
 * Genç yetenek avcısı (GAME_DESIGN › PAF takım ve altyapı). Kendi avcın ve sözleşmen, gelecek
 * gençlerin beklenen kalitesi, gönderme, haftalık avcı adayları (doğrudan anlaşma, antrenörle aynı
 * kurallar) ve lig geneli.
 */
export function ScoutPage() {
  const me = useMe();
  const clubId = me.data?.user?.clubId ?? undefined;
  const own = useClubScout(clubId);

  return (
    <div className="flex flex-col gap-4">
      <PageTitle>Yetenek avcısı</PageTitle>
      <p className="-mt-2 text-sm text-muted">
        Avcının yeteneği (100 üzerinden), her sezon başında PAF'a gelen gençlerin ortalama
        potansiyelini ve wonderkid ihtimalini belirler; o gençlerin sayısını altyapı tesisi
        belirler. Avcı ayrıca her hafta PAF'a yeni gençler önerir.
      </p>
      {!clubId ? (
        <NoClubPlaceholder />
      ) : own.isLoading ? (
        <LoadingList rows={3} />
      ) : own.error || !own.data ? (
        <ErrorBox error={own.error} />
      ) : (
        <OwnScout club={own.data} />
      )}
      {clubId && <ScoutShortlist clubId={clubId} />}
      <LeagueScouts ownClubId={clubId} />
    </div>
  );
}

function OwnScout({ club }: { club: ClubScout }) {
  const fire = useFireScout();
  const [confirming, setConfirming] = useState(false);
  const { scout, contract, outlook } = club;

  if (!scout || !contract) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Avcın yok</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm text-muted">
          <p>Avcısı olmayan kulübe gençler yine gelir ama en zayıf seviyede.</p>
          <ScoutOutlookFacts outlook={outlook} />
          <ScoutFillNote outlook={outlook} />
          <ScoutWeeklyNote outlook={outlook} />
          <p>Aşağıdaki bu haftanın adaylarından biriyle anlaşarak avcı tutabilirsin.</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          {scout.firstName} {scout.lastName}
        </CardTitle>
        <p className="text-sm text-muted">
          {scout.age} yaş · yetenek {displayAttribute(scout.ability)}/100
        </p>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <dl className="grid grid-cols-3 gap-2 text-center">
          <Fact label="Maaş" value={`${formatMoney(contract.salary)}/sezon`} small />
          <Fact label="Sözleşme" value={`${contract.untilSeason}. sezona kadar`} small />
          <Fact label="Gönderme tazminatı" value={formatMoney(contract.fireCost)} small />
        </dl>

        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">Gelecek sezonun gençleri</h3>
          <ScoutOutlookFacts outlook={outlook} />
          <ScoutFillNote outlook={outlook} />
          <ScoutWeeklyNote outlook={outlook} />
        </div>

        {!confirming ? (
          <Button variant="outline" className="h-11" onClick={() => setConfirming(true)}>
            Avcıyı gönder
          </Button>
        ) : (
          <div
            role="alertdialog"
            aria-label="Avcıyı gönderme onayı"
            className="flex flex-col gap-3 rounded-lg border border-danger/40 bg-danger/10 p-3 text-sm"
          >
            <p>
              Kalan {contract.seasonsLeft} sezonluk maaşın yarısı,{" "}
              <strong className="tabular-nums">{formatMoney(contract.fireCost)}</strong>, tazminat
              olarak bütçenden düşer. Bu geri alınamaz.
            </p>
            {fire.error && (
              <p role="alert" className="text-danger">
                {fire.error instanceof Error ? fire.error.message : "Gönderilemedi"}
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
                {fire.isPending ? "Gönderiliyor…" : "Evet, gönder"}
              </Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/** Lig genelinde kulüplerin avcıları (herkese açık; maaş ve sözleşme görünmez). */
function LeagueScouts({ ownClubId }: { ownClubId: string | undefined }) {
  const scouts = useScouts();
  const clubs = useClubs();
  const scoutByClub = new Map((scouts.data ?? []).map((s) => [s.clubId, s]));

  return (
    <Card>
      <CardHeader>
        <CardTitle>Lig geneli</CardTitle>
      </CardHeader>
      <CardContent>
        {scouts.isLoading || clubs.isLoading ? (
          <LoadingList rows={3} />
        ) : scouts.error ? (
          <ErrorBox error={scouts.error} />
        ) : (
          <ul className="flex flex-col" aria-label="Kulüplerin avcıları">
            {(clubs.data ?? []).map((club) => {
              const s = scoutByClub.get(club.id);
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
                      {s ? `${s.firstName} ${s.lastName} · ${s.age} yaş` : "Avcı yok"}
                    </span>
                  </span>
                  {s && (
                    <span className="shrink-0 text-right">
                      <span className="block font-semibold tabular-nums">
                        {displayAttribute(s.ability)}
                      </span>
                      <span className="text-[11px] text-muted">Yetenek</span>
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
