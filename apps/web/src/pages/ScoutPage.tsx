import type { ClubScout } from "@kagz/shared";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { BidBar } from "@/features/auction/BidBar";
import { LotCard } from "@/features/auction/LotCard";
import { useServerNow } from "@/features/auction/auction-utils";
import { ScoutOutlookFacts } from "@/features/scout/ScoutOutlook";
import { Fact } from "@/features/squad/PlayerSheet";
import {
  useClubs,
  useClubScout,
  useFireScout,
  useMe,
  useScoutAuction,
  useScouts,
} from "@/hooks/queries";
import { formatMoney, formatRemaining } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ErrorBox, LoadingList, NoClubPlaceholder, PageTitle, Placeholder } from "./common";
import { displayAttribute } from "@/lib/attribute-scale";

/**
 * Genç yetenek avcısı (GAME_DESIGN › PAF takım ve altyapı). Kendi avcın ve sözleşmen, gelecek
 * gençlerin beklenen kalitesi, gönderme, avcı havuzu (hoca havuzuyla aynı kurallar) ve lig geneli.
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
        potansiyelini ve wonderkid ihtimalini belirler. Genç sayısını altyapı tesisi belirler.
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
      {clubId && <ScoutPool />}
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
          <p>Aşağıdaki avcı havuzundan teklif vererek bir avcı tutabilirsin.</p>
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
                className="h-11 bg-danger text-white hover:bg-danger/90"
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

/** Avcı havuzu: oyuncu açık artırmasıyla aynı dönem, bloke ve teklif kuralları. */
function ScoutPool() {
  const state = useScoutAuction();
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
      <Placeholder phase="Avcı havuzu kapalı">
        Avcılar yaz transfer döneminde havuza çıkar.
      </Placeholder>
    );
  }
  const open = auction.status === "open";
  const endsAt = Date.parse(auction.endsAt);
  const selected = lots.find((l) => l.id === selectedId) ?? null;
  const name = (l: (typeof lots)[number]) => `${l.scout.firstName} ${l.scout.lastName}`;

  return (
    <section className="flex flex-col gap-3" aria-labelledby="scout-pool-title">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="scout-pool-title" className="font-display text-lg font-semibold">
          Avcı havuzu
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
          Bir avcı kazanırsan şimdiki avcın otomatik gönderilir ve{" "}
          <strong className="tabular-nums">{formatMoney(replaceCost)}</strong> tazminat ödenir. Bu
          tutar teklif verirken kullanılabilir paradan ayrılmış sayılır.
        </p>
      )}
      <ul className="flex flex-col gap-2" aria-label="Avcı havuzu">
        {lots.map((lot) => (
          <LotCard
            key={lot.id}
            lot={lot}
            name={name(lot)}
            subtitle={`${lot.scout.age} yaş · ${formatMoney(lot.salary)}/sezon · ${lot.contractSeasons} sezon`}
            rating={{ value: displayAttribute(lot.scout.ability), label: "Yetenek" }}
            now={now}
            auctionEndsAt={endsAt}
            outbid={myBids.has(lot.id)}
            selected={lot.id === selectedId}
            winner={lot.winnerClubId ? clubById.get(lot.winnerClubId) : undefined}
            onSelect={() => setSelectedId(lot.id === selectedId ? null : lot.id)}
          />
        ))}
      </ul>
      {open && finance && (
        <>
          <div aria-hidden className="h-44" />
          <BidBar
            kind="scout"
            lot={selected && { ...selected, name: name(selected) }}
            onBid={(id) => setMyBids((s) => new Set(s).add(id))}
          />
        </>
      )}
    </section>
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
