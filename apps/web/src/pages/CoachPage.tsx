import type { ClubCoach } from "@kagz/shared";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { BidBar } from "@/features/auction/BidBar";
import { LotCard } from "@/features/auction/LotCard";
import { useServerNow } from "@/features/auction/auction-utils";
import { CoachAttributes, coachAverage, coachSummary } from "@/features/coach/CoachAttributes";
import { CoachShortlist } from "@/features/coach/CoachShortlist";
import { Fact } from "@/features/squad/PlayerSheet";
import {
  useClubCoach,
  useClubs,
  useCoachAuction,
  useCoaches,
  useFireCoach,
  useMe,
} from "@/hooks/queries";
import { isFeatureReady } from "@/lib/features";
import { formatMoney, formatRemaining } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ErrorBox, LoadingList, PageTitle, Placeholder, NoClubPlaceholder } from "./common";

/**
 * Antrenör (GAME_DESIGN > Antrenör). Kendi hocan ve sözleşmen, kovma, haftalık aday listesi
 * (doğrudan anlaşma; sunucu hazır olana kadar gerçek modda eski hoca havuzu) ve lig genelinde
 * kimin hangi hocayla çalıştığı.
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
      {clubId &&
        (isFeatureReady("coachShortlist") ? <CoachShortlist clubId={clubId} /> : <CoachPool />)}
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
          <p>
            {isFeatureReady("coachShortlist")
              ? "Aşağıdaki bu haftanın adaylarından biriyle anlaşabilirsin."
              : "Aşağıdaki hoca havuzundan teklif vererek yeni bir hoca kiralayabilirsin."}
          </p>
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
                className="h-11 bg-danger text-white hover:bg-danger/90"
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

/** Hoca havuzu: oyuncu açık artırmasıyla aynı dönem, bloke ve teklif kuralları. */
function CoachPool() {
  const state = useCoachAuction();
  const clubs = useClubs();
  const now = useServerNow(state.data?.serverTime, state.dataUpdatedAt);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [myBids, setMyBids] = useState<ReadonlySet<string>>(new Set());
  const clubById = useMemo(() => new Map((clubs.data ?? []).map((c) => [c.id, c])), [clubs.data]);

  if (state.isLoading) return <LoadingList rows={3} />;
  if (state.error || !state.data) return <ErrorBox error={state.error} />;
  const { auction, lots, finance, replaceCost } = state.data;
  if (!auction) {
    return (
      <Placeholder phase="Hoca havuzu kapalı">
        Hocalar sezon öncesindeki açık artırmada havuza çıkar.
      </Placeholder>
    );
  }
  const open = auction.status === "open";
  const endsAt = Date.parse(auction.endsAt);
  const selected = lots.find((l) => l.id === selectedId) ?? null;

  return (
    <section className="flex flex-col gap-3" aria-labelledby="coach-pool-title">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="coach-pool-title" className="font-display text-lg font-semibold">
          Hoca havuzu
        </h2>
        <span className="text-sm text-muted tabular-nums">
          {open ? `${formatRemaining(endsAt - now)} kaldı` : "Bitti"}
        </span>
      </div>
      {finance && (
        <p className="-mt-2 text-sm text-muted">
          Kullanılabilir{" "}
          <span className="font-semibold text-foreground tabular-nums">
            {formatMoney(finance.available)}
          </span>{" "}
          · Bloke {formatMoney(finance.blocked)} ·{" "}
          <Link to="/finance" className="text-home underline">
            Finans
          </Link>
        </p>
      )}
      {replaceCost !== null && open && (
        <p className="rounded-lg border border-border bg-surface-2 p-3 text-sm">
          Bir hoca kazanırsan şimdiki hocan otomatik kovulur ve{" "}
          <strong className="tabular-nums">{formatMoney(replaceCost)}</strong> tazminat ödenir. Bu
          tutar teklif verirken kullanılabilir paradan ayrılmış sayılır.
        </p>
      )}
      <ul className="flex flex-col gap-2" aria-label="Hoca havuzu">
        {lots.map((lot) => (
          <LotCard
            key={lot.id}
            lot={lot}
            name={`${lot.coach.firstName} ${lot.coach.lastName}`}
            subtitle={`${lot.coach.age} yaş · ${coachSummary(lot.coach.attributes)}`}
            rating={{ value: coachAverage(lot.coach.attributes), label: "Ort." }}
            now={now}
            auctionEndsAt={endsAt}
            outbid={myBids.has(lot.id)}
            selected={lot.id === selectedId}
            winner={lot.winnerClubId ? clubById.get(lot.winnerClubId) : undefined}
            details={
              lot.id === selectedId ? <CoachAttributes attributes={lot.coach.attributes} /> : null
            }
            onSelect={() => setSelectedId(lot.id === selectedId ? null : lot.id)}
          />
        ))}
      </ul>
      {open && finance && (
        <>
          <div aria-hidden className="h-44" />
          <BidBar
            kind="coach"
            lot={
              selected && {
                ...selected,
                name: `${selected.coach.firstName} ${selected.coach.lastName}`,
              }
            }
            onBid={(id) => setMyBids((s) => new Set(s).add(id))}
          />
        </>
      )}
    </section>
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
