import { AUCTION_KIND_LABELS, POSITION_LABELS, type AuctionFinance, type Lot } from "@kagz/shared";
import { ChevronRight } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { BidBar } from "@/features/auction/BidBar";
import { LotCard } from "@/features/auction/LotCard";
import { WaveStrip } from "@/features/auction/WaveStrip";
import { useServerNow } from "@/features/auction/auction-utils";
import { AttributeGroups, Fact } from "@/features/squad/PlayerSheet";
import { positionGroup } from "@/features/squad/player-utils";
import { useAuction, useClubs } from "@/hooks/queries";
import { useFlip } from "@/hooks/useFlip";
import { celebrate, claimOnce } from "@/lib/celebrate";
import { isFeatureReady } from "@/lib/features";
import { formatKickoff, formatMoney, formatRemaining } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ErrorBox, LoadingList, PageTitle, Placeholder } from "./common";
import { abilityTone } from "@/lib/rating";
import { AnimatedNumber } from "@/components/ui/animated-number";

const FILTERS = [
  { key: "all", label: "Tümü" },
  { key: "GK", label: "Kaleci" },
  { key: "DEF", label: "Defans" },
  { key: "MID", label: "Orta saha" },
  { key: "ATT", label: "Forvet" },
  { key: "mine", label: "Teklif verdiklerim" },
] as const;
type Filter = (typeof FILTERS)[number]["key"];

/**
 * Kulübün teklif verdiği oyuncu: önde olduğu ya da teklifi geçildiği (sunucunun `myBid`'i; eski
 * sunucuda yalnızca bu oturumda verilen teklifler).
 */
export const hasBid = (lot: Lot, sessionBids: ReadonlySet<string>) =>
  lot.leading || (lot.myBid ?? null) !== null || sessionBids.has(lot.id);
/** Teklifi verilmiş ama geçilmiş oyuncu (yeniden teklif verilebilir). */
export const isOutbid = (lot: Lot, sessionBids: ReadonlySet<string>) =>
  !lot.leading && lot.status === "open" && hasBid(lot, sessionBids);

const matches = (lot: Lot, f: Filter, sessionBids: ReadonlySet<string>) =>
  f === "all"
    ? true
    : f === "mine"
      ? hasBid(lot, sessionBids)
      : positionGroup(lot.player.position) === f;

/**
 * Transfer açık artırması (GAME_DESIGN > Transfer). Havuz, en yüksek teklifler (kimin verdiği
 * gizli) ve kalan süre birkaç saniyede bir yenilenir; teklif ekranın altındaki sabit çubuktan verilir.
 */
export function AuctionPage() {
  const state = useAuction();
  const clubs = useClubs();
  const now = useServerNow(state.data?.serverTime, state.dataUpdatedAt);
  const [filter, setFilter] = useState<Filter>("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  /** Bu oturumda teklif verilen oyuncular ("Teklifin geçildi" için). */
  const [myBids, setMyBids] = useState<ReadonlySet<string>>(new Set());
  const clubById = useMemo(() => new Map((clubs.data ?? []).map((c) => [c.id, c])), [clubs.data]);
  useWinCelebration(state.data?.lots, state.data?.finance?.clubId);

  if (state.isLoading) {
    return (
      <>
        <PageTitle>Açık artırma</PageTitle>
        <LoadingList rows={4} kind="player" />
      </>
    );
  }
  if (state.error || !state.data) {
    return (
      <>
        <PageTitle>Açık artırma</PageTitle>
        <ErrorBox error={state.error} />
      </>
    );
  }

  const { auction, lots, finance } = state.data;
  if (!auction) {
    return (
      <>
        <PageTitle>Açık artırma</PageTitle>
        <Placeholder phase="Transfer dönemi değil">
          Şu an açık artırma yok. Yaz ve kış transfer dönemlerinde burada açılır.
        </Placeholder>
      </>
    );
  }

  const endsAt = Date.parse(auction.endsAt);
  const open = auction.status === "open";
  // Bitmiş dalgaların oyuncuları (satılan ya da satılmayan) listede kalmaz: yalnızca teklif
  // verilebilen oyuncular (ve kulübün sıradaki dalgaya koyduğu oyuncular) görünür.
  const live = lots.filter((l) => l.status === "open" && Date.parse(l.endsAt) > now);
  const visible = live.filter((l) => matches(l, filter, myBids));
  // Teklif verdiklerimde geçilenler üstte: gözden kaçmasın, hemen yeniden teklif verilsin.
  if (filter === "mine") {
    visible.sort((a, b) => Number(isOutbid(b, myBids)) - Number(isOutbid(a, myBids)));
  }
  const outbidCount = live.filter((l) => isOutbid(l, myBids)).length;
  const selected = live.find((l) => l.id === selectedId) ?? null;

  return (
    <div className="flex flex-col gap-4">
      <PageTitle>Açık artırma</PageTitle>
      <p className="-mt-2 text-sm text-muted">
        {AUCTION_KIND_LABELS[auction.kind]} dönemi · {auction.season}. sezon ·{" "}
        {auction.status === "scheduled" ? (
          <>{formatKickoff(auction.startsAt)}'te başlar</>
        ) : open && auction.untilSeasonStart ? (
          <span className="font-semibold text-foreground">1. sezon başlamadan kapanmaz</span>
        ) : open ? (
          <span className="font-semibold text-foreground tabular-nums">
            {formatRemaining(endsAt - now)} kaldı
          </span>
        ) : (
          "Bitti"
        )}
      </p>
      <WaveStrip auction={auction} now={now} />

      {finance && (
        <div className="flex flex-col gap-1">
          <FinanceStrip finance={finance} />
          <div className="flex flex-wrap justify-end gap-x-4">
            {isFeatureReady("trades") && (
              <Link to="/trades" className="flex min-h-11 items-center gap-1 text-sm text-home">
                Takas ve doğrudan satış
                <ChevronRight className="size-4" aria-hidden />
              </Link>
            )}
            {isFeatureReady("recentTransfers") && (
              <Link
                to="/fixtures?view=values&list=transfers"
                className="flex min-h-11 items-center gap-1 text-sm text-home"
              >
                Son transferler
                <ChevronRight className="size-4" aria-hidden />
              </Link>
            )}
            <Link to="/finance" className="flex min-h-11 items-center gap-1 text-sm text-home">
              Finans ayrıntısı
              <ChevronRight className="size-4" aria-hidden />
            </Link>
          </div>
        </div>
      )}

      <div
        role="group"
        aria-label="Mevkiye göre süz"
        className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1"
      >
        {FILTERS.map((f) => (
          <button
            key={f.key}
            type="button"
            aria-pressed={filter === f.key}
            onClick={() => setFilter(f.key)}
            className={cn(
              "min-h-11 shrink-0 rounded-full border px-4 text-sm",
              filter === f.key
                ? "border-home bg-home/15 text-foreground"
                : "border-border text-muted",
            )}
          >
            {f.label}
            {f.key === "mine" && outbidCount > 0 && (
              <span className="ml-1.5 inline-flex min-w-5 items-center justify-center rounded-full bg-danger px-1.5 text-xs font-semibold text-background tabular-nums">
                {outbidCount}
                <span className="sr-only"> oyuncuda teklifin geçildi</span>
              </span>
            )}
          </button>
        ))}
      </div>

      {visible.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted">
          {live.length === 0 ? "Şu an açık artırmada oyuncu yok." : "Bu süzgeçte oyuncu yok."}
        </p>
      ) : (
        <LotList ids={visible.map((l) => l.id)}>
          {visible.map((lot) => (
            <LotCard
              key={lot.id}
              lot={lot}
              name={`${lot.player.firstName} ${lot.player.lastName}`}
              subtitle={`${POSITION_LABELS[lot.player.position]} · ${lot.player.age} yaş · PO ${lot.player.potentialRange.min}–${lot.player.potentialRange.max}${lot.wave ? ` · Dalga ${lot.wave}` : ""}`}
              rating={{
                value: (
                  <span className={abilityTone(lot.player.currentAbility)}>
                    {lot.player.currentAbility}
                  </span>
                ),
                label: "MY",
              }}
              now={now}
              auctionEndsAt={endsAt}
              outbid={isOutbid(lot, myBids)}
              selected={lot.id === selectedId}
              winner={lot.winnerClubId ? clubById.get(lot.winnerClubId) : undefined}
              details={lot.id === selectedId ? <AttributeGroups player={lot.player} /> : null}
              onSelect={() => setSelectedId(lot.id === selectedId ? null : lot.id)}
            />
          ))}
        </LotList>
      )}

      {open && finance && (
        <>
          {/* Sabit teklif çubuğu listenin son kartını örtmesin. */}
          <div aria-hidden className="h-44" />
          <BidBar
            lot={
              selected && {
                ...selected,
                name: `${selected.player.firstName} ${selected.player.lastName}`,
              }
            }
            onBid={(id) => setMyBids((s) => new Set(s).add(id))}
          />
        </>
      )}
    </div>
  );
}

/** Havuz listesi: sırası değişen kart (ör. teklifi geçilen) yeni yerine kayarak gider. */
/**
 * Kazanılan oyuncu için kutlama: satılan oyuncunun kazananı bu kulüpse bir kez (cihaz başına)
 * imza animasyonlu "Transfer tamam!" kartı. Aynı anda biten birkaç oyuncu tek kartta toplanır.
 */
function useWinCelebration(lots: Lot[] | undefined, clubId: string | undefined) {
  useEffect(() => {
    if (!lots || !clubId) return;
    const won = lots.filter(
      (l) => l.status === "sold" && l.winnerClubId === clubId && claimOnce(`auction:${l.id}`),
    );
    if (won.length === 0) return;
    const names = won.map((l) => `${l.player.firstName} ${l.player.lastName}`).join(", ");
    celebrate({
      signing: true,
      title: won.length === 1 ? "Transfer tamam!" : `${won.length} transfer tamam!`,
      subtitle: `${names} artık kadronda.`,
    });
  }, [lots, clubId]);
}

function LotList({ ids, children }: { ids: string[]; children: ReactNode }) {
  const ref = useFlip<HTMLUListElement>(ids);
  return (
    <ul ref={ref} className="flex flex-col gap-2" aria-label="Havuz">
      {children}
    </ul>
  );
}

export function FinanceStrip({ finance: f }: { finance: AuctionFinance }) {
  return (
    <dl className="grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
      <Fact
        label="Kullanılabilir"
        value={<AnimatedNumber value={f.available} format={formatMoney} />}
        strong
      />
      <Fact label="Bloke" value={<AnimatedNumber value={f.blocked} format={formatMoney} />} />
      <Fact label="Kadro (+önde)" value={`${f.squadCount}+${f.leadingCount} / ${f.squadMax}`} />
      <Fact
        label="Maaş / tavan"
        value={`${formatMoney(f.wageTotal + f.leadingWages)} / ${formatMoney(f.wageCap)}`}
        small
      />
    </dl>
  );
}
