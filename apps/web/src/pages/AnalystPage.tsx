import type { ClubAnalyst } from "@kagz/shared";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  AnalystAttributes,
  analystAverage,
  analystSummary,
} from "@/features/analyst/AnalystAttributes";
import { AnalystShortlist } from "@/features/analyst/AnalystShortlist";
import { Fact } from "@/features/squad/PlayerSheet";
import { useAnalysts, useClubAnalyst, useClubs, useFireAnalyst, useMe } from "@/hooks/queries";
import { formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ErrorBox, LoadingList, NoClubPlaceholder, PageTitle } from "./common";

/**
 * Analist (GAME_DESIGN › Analist). Kendi analistin ve sözleşmen, kovma, haftalık aday listesi ve
 * lig genelinde kimin hangi analistle çalıştığı. Raporlar maç ve taktik sayfalarında görünür.
 */
export function AnalystPage() {
  const me = useMe();
  const clubId = me.data?.user?.clubId ?? undefined;
  const own = useClubAnalyst(clubId);

  return (
    <div className="flex flex-col gap-4">
      <PageTitle>Analist</PageTitle>
      {!clubId ? (
        <NoClubPlaceholder />
      ) : own.isLoading ? (
        <LoadingList rows={3} />
      ) : own.error || !own.data ? (
        <ErrorBox error={own.error} />
      ) : (
        <OwnAnalyst club={own.data} />
      )}
      {clubId && <AnalystShortlist clubId={clubId} />}
      <LeagueAnalysts ownClubId={clubId} />
    </div>
  );
}

function OwnAnalyst({ club }: { club: ClubAnalyst }) {
  const fire = useFireAnalyst();
  const [confirming, setConfirming] = useState(false);
  const { analyst, contract } = club;

  if (!analyst || !contract) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Analistin yok</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-2 text-sm text-muted">
          <p>
            Analist maçlarını inceler: maçtan sonra rapor yazar, sıradaki rakibi çözer, rakibin
            gizli talimatlarından bir kısmını gösterir ve doğru karşı taktiğin etkisini biraz
            artırır.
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
          {analyst.firstName} {analyst.lastName}
        </CardTitle>
        <p className="text-sm text-muted">
          {analyst.age} yaş · {analystSummary(analyst.attributes)}
        </p>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <dl className="grid grid-cols-3 gap-2 text-center">
          <Fact label="Maaş" value={`${formatMoney(contract.salary)}/sezon`} small />
          <Fact label="Sözleşme" value={`${contract.untilSeason}. sezona kadar`} small />
          <Fact label="Kovma tazminatı" value={formatMoney(contract.fireCost)} small />
        </dl>

        <AnalystAttributes attributes={analyst.attributes} />

        {!confirming ? (
          <Button variant="outline" className="h-11" onClick={() => setConfirming(true)}>
            Analisti kov
          </Button>
        ) : (
          <div
            role="alertdialog"
            aria-label="Analisti kovma onayı"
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

/** Lig genelinde kulüplerin analistleri (herkese açık). */
function LeagueAnalysts({ ownClubId }: { ownClubId: string | undefined }) {
  const analysts = useAnalysts();
  const clubs = useClubs();
  const byClub = new Map((analysts.data ?? []).map((a) => [a.clubId, a]));

  return (
    <Card>
      <CardHeader>
        <CardTitle>Lig geneli</CardTitle>
      </CardHeader>
      <CardContent>
        {analysts.isLoading || clubs.isLoading ? (
          <LoadingList rows={3} />
        ) : analysts.error ? (
          <ErrorBox error={analysts.error} />
        ) : (
          <ul className="flex flex-col" aria-label="Kulüplerin analistleri">
            {(clubs.data ?? []).map((club) => {
              const a = byClub.get(club.id);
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
                      {a
                        ? `${a.firstName} ${a.lastName} · ${analystSummary(a.attributes)}`
                        : "Analist yok"}
                    </span>
                  </span>
                  {a && (
                    <span className="shrink-0 text-right">
                      <span className="block font-semibold tabular-nums">
                        {analystAverage(a.attributes)}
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
