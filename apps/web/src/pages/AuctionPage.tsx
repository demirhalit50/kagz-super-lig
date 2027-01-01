import { RosterPhoto } from "@/features/squad/RosterPhoto";
import { AUCTION_KIND_LABELS, POSITION_LABELS, type AuctionFinance, type Lot } from "@kagz/shared";
import { ChevronRight, X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { BidBar } from "@/features/auction/BidBar";
import { MarketCard } from "@/features/auction/MarketCard";
import { WaveStrip } from "@/features/auction/WaveStrip";
import { useServerNow } from "@/features/auction/auction-utils";
import { AttributeGroups, Fact } from "@/features/squad/PlayerSheet";
import { positionGroup } from "@/features/squad/player-utils";
import { useAuction } from "@/hooks/queries";
import { useFlip } from "@/hooks/useFlip";
import { celebrate, claimOnce } from "@/lib/celebrate";
import { isFeatureReady } from "@/lib/features";
import { formatKickoff, formatMoney, formatRemaining } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ErrorBox, LoadingList, PageTitle, Placeholder } from "./common";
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
  const now = useServerNow(state.data?.serverTime, state.dataUpdatedAt);
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [order, setOrder] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  /** Bu oturumda teklif verilen oyuncular ("Teklifin geçildi" için). */
  const [myBids, setMyBids] = useState<ReadonlySet<string>>(new Set());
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
  const term = search.trim().toLocaleLowerCase("tr");
  const visible = live.filter(
    (l) =>
      matches(l, filter, myBids) &&
      (l.player.firstName + " " + l.player.lastName).toLocaleLowerCase("tr").includes(term),
  );
  if (order === "ability")
    visible.sort((a, b) => b.player.currentAbility - a.player.currentAbility);
  if (order === "price")
    visible.sort((a, b) => (a.highestBid ?? a.basePrice) - (b.highestBid ?? b.basePrice));
  if (order === "age") visible.sort((a, b) => a.player.age - b.player.age);
  if (order === "time") visible.sort((a, b) => Date.parse(a.endsAt) - Date.parse(b.endsAt));
  // Teklif verdiklerimde geçilenler üstte: gözden kaçmasın, hemen yeniden teklif verilsin.
  if (filter === "mine") {
    visible.sort((a, b) => Number(isOutbid(b, myBids)) - Number(isOutbid(a, myBids)));
  }
  const outbidCount = live.filter((l) => isOutbid(l, myBids)).length;
  const selected = visible.find((l) => l.id === selectedId) ?? null;

  return (
    <div className="manager-market flex flex-col gap-4">
      <div className="manager-head">
        <div>
          <small>TRANSFER MERKEZİ</small>
          <PageTitle>Açık artırma</PageTitle>
        </div>
        <span>
          <b>{live.length}</b> oyuncu
        </span>
        {outbidCount > 0 && (
          <button
            type="button"
            onClick={() => {
              setFilter("mine");
              setSearch("");
              setSelectedId(null);
            }}
          >
            {outbidCount} teklif geçildi
          </button>
        )}
      </div>
      {/* Dönem bilgisi */}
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
            onClick={() => {
              setFilter(f.key);
              setSelectedId(null);
            }}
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

      <div className="manager-filters">
        <input
          type="search"
          value={search}
          placeholder="Futbolcu ara"
          aria-label="Futbolcu ara"
          onChange={(e) => {
            setSearch(e.target.value);
            setSelectedId(null);
          }}
        />
        <select
          aria-label="Oyuncuları sırala"
          value={order}
          onChange={(e) => setOrder(e.target.value)}
        >
          <option value="">Varsayılan sıra</option>
          <option value="ability">En yüksek MY</option>
          <option value="age">En genç</option>
          <option value="price">En düşük fiyat</option>
          <option value="time">Yakında bitecek</option>
        </select>
        <span aria-live="polite">{visible.length} sonuç</span>
      </div>
      {visible.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted">
          {live.length === 0 ? "Şu an açık artırmada oyuncu yok." : "Bu süzgeçte oyuncu yok."}
        </p>
      ) : (
        <LotList ids={visible.map((l) => l.id)}>
          {visible.flatMap((lot) => {
            const card = (
              <MarketCard
                key={lot.id}
                lot={lot}
                now={now}
                auctionEndsAt={endsAt}
                outbid={isOutbid(lot, myBids)}
                selected={lot.id === selectedId}
                onSelect={() => setSelectedId(lot.id === selectedId ? null : lot.id)}
              />
            );
            // Seçilen oyuncunun ayrıntısı kartın hemen altında, tüm satırı kaplar.
            return lot.id === selectedId
              ? [
                  card,
                  <LotDetail
                    key={`${lot.id}-detail`}
                    lot={lot}
                    outbid={isOutbid(lot, myBids)}
                    onClose={() => setSelectedId(null)}
                  />,
                ]
              : [card];
          })}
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
    <ul
      ref={ref}
      className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5"
      aria-label="Havuz"
    >
      {children}
    </ul>
  );
}

/** Seçilen oyuncunun ayrıntısı: sözleşme, durumun ve özellikleri (teklif alttaki çubukta). */
function LotDetail({ lot, outbid, onClose }: { lot: Lot; outbid: boolean; onClose: () => void }) {
  const p = lot.player;
  return (
    <li className="col-span-full rounded-xl border border-home/50 bg-surface p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-display text-lg font-bold">
            <span className="mr-2 inline-block size-12 overflow-hidden rounded-full align-middle">
              <RosterPhoto id={p.id} slot={p.portraitSlot} fallback={p.lastName.slice(0, 1)} />
            </span>
            {p.firstName} {p.lastName}
          </p>
          <p className="text-xs text-muted tabular-nums">
            {POSITION_LABELS[p.position]} · {p.age} yaş · MY {p.currentAbility} · PO{" "}
            {p.potentialRange.min}–{p.potentialRange.max}
            {lot.wave ? ` · Dalga ${lot.wave}` : ""}
          </p>
          <p className="mt-1 text-xs text-muted tabular-nums">
            Maaş {formatMoney(lot.salary)}/sezon · {lot.contractSeasons} sezon sözleşme
          </p>
          {lot.leading ? (
            <p className="mt-1 text-sm font-semibold text-success">Öndesin</p>
          ) : outbid ? (
            <p className="mt-1 text-sm font-semibold text-danger">Teklifin geçildi</p>
          ) : null}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Ayrıntıyı kapat"
          className="grid size-11 shrink-0 place-items-center rounded-md text-muted hover:text-foreground"
        >
          <X className="size-5" />
        </button>
      </div>
      <div className="mt-2">
        <AttributeGroups player={p} />
      </div>
    </li>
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
