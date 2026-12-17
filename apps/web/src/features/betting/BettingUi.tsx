import {
  ADVANCED_MARKETS,
  couponPayout,
  couponProblem,
  MARKET_LABELS,
  pickLabel,
  STANDARD_MARKETS,
  type BettingRules,
  type Club,
  type Coupon,
  type FixtureOdds,
  type Market,
  type MarketOdds,
  type OddsOption,
  type Wallet,
  type WalletTx,
} from "@kagz/shared";
import { Check, CircleDashed, Coins, Store, Ticket, Trash2, X } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatKickoff } from "@/lib/format";
import { cn } from "@/lib/utils";

/** Kupondaki bir seçim (henüz oynanmamış). Aynı maçtan tek seçim olur. */
export interface SlipPick {
  fixtureId: string;
  market: Market;
  pick: string;
  label: string;
  odds: number;
  banko: boolean;
}

export const formatOdds = (n: number) => n.toFixed(2).replace(".", ",");
export const formatJeton = (n: number) => `${Math.round(n).toLocaleString("tr-TR")} jeton`;

/** Seçimin okunur adı: "Maç sonucu: 1" ya da "Golü kim atar: Ali Kaya". */
export const optionLabel = (market: Market, o: Pick<OddsOption, "pick" | "playerName">) =>
  o.playerName ?? pickLabel(market, o.pick);

/** Başlıktaki kupon düğmesi. */
export function BettingHeaderLink() {
  return (
    <Link
      to="/betting"
      aria-label="İddia"
      className="flex size-11 items-center justify-center rounded-md text-muted hover:bg-surface-2 hover:text-foreground"
    >
      <Ticket className="size-5" />
    </Link>
  );
}

const TX_LABELS: Record<WalletTx["kind"], string> = {
  start: "Başlangıç jetonu",
  matchWin: "Takımın kazandı",
  matchDraw: "Takımın berabere kaldı",
  matchLoss: "Takımın kaybetti",
  stake: "Kupon oynandı",
  payout: "Kupon kazandı",
  purchase: "Kara market",
  seasonGoal: "Sezon hedefi tuttu",
  tournament: "Salı Turnuvası ödülü",
  betCancel: "Şike: kuponlar iptal",
  friendlyWager: "Bahisli dostluk: jeton kondu",
  friendlyWagerRefund: "Bahisli dostluk: iade",
  friendlyWagerWin: "Bahisli dostluk kazandı",
  managerOfMonth: "Ayın menajeri ödülü",
};

export function WalletCard({ wallet }: { wallet: Wallet }) {
  return (
    <section aria-label="Jeton cüzdanı" className="rounded-lg border border-border bg-surface p-3">
      <div className="flex items-center gap-2">
        <Coins className="size-5 text-warning" aria-hidden />
        <span className="text-sm text-muted">Bakiye</span>
        <span className="ml-auto font-display text-xl font-bold tabular-nums">
          {formatJeton(wallet.balance)}
        </span>
      </div>
      <p className="mt-1 text-xs text-muted">
        Kişisel hesabın: kulüp kasasından ayrı, gerçek parayla alınmaz. Kulübün kazanınca ve
        berabere kalınca yatar.
      </p>
      <Link
        to="/market"
        className="mt-2 flex min-h-11 items-center justify-center gap-2 rounded-md border border-border text-sm font-medium hover:bg-surface-2"
      >
        <Store className="size-4" /> Kara market
      </Link>
      <details className="mt-2">
        <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium">
          Hesap hareketleri
        </summary>
        <ul className="flex flex-col divide-y divide-border text-sm">
          {wallet.transactions.map((t) => (
            <li key={t.id} className="flex items-center justify-between gap-2 py-2">
              <span>{TX_LABELS[t.kind]}</span>
              <span className={cn("tabular-nums", t.amount < 0 ? "text-danger" : "text-success")}>
                {t.amount > 0 ? "+" : ""}
                {t.amount.toLocaleString("tr-TR")}
              </span>
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}

const TAB = "min-h-11 flex-1 rounded-md px-3 text-sm font-medium";

/** Bültendeki bir maç: maç sonucu açık; öbür pazarlar (standart ve gelişmiş sekme) tek başlıkta. */
export function FixtureCard({
  fixture,
  clubs,
  selected,
  onPick,
}: {
  fixture: FixtureOdds;
  clubs: Map<string, Club>;
  selected: SlipPick | undefined;
  onPick: (p: Omit<SlipPick, "banko">) => void;
}) {
  const [tab, setTab] = useState<"standard" | "advanced">("standard");
  const home = clubs.get(fixture.homeClubId)?.name ?? "Ev sahibi";
  const away = clubs.get(fixture.awayClubId)?.name ?? "Deplasman";
  const list: readonly Market[] = tab === "standard" ? STANDARD_MARKETS : ADVANCED_MARKETS;
  const byMarket = new Map(fixture.markets.map((m) => [m.market, m]));
  const result = byMarket.get("result");
  const others = fixture.markets.filter((m) => m.market !== "result").length;
  const pickOf = (market: Market, o: OddsOption) =>
    onPick({
      fixtureId: fixture.fixtureId,
      market,
      pick: o.pick,
      odds: o.odds,
      label: `${home} – ${away} · ${MARKET_LABELS[market]}: ${optionLabel(market, o)}`,
    });
  return (
    <article
      aria-label={`${home} – ${away}`}
      className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-3"
    >
      <header className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <h3 className="font-display font-bold">
          {home} – {away}
        </h3>
        {fixture.ownMatch && <Badge variant="warning">Kendi maçın</Badge>}
        <span className="ml-auto text-xs text-muted">
          {formatKickoff(fixture.scheduledAt)} · kapanış {formatKickoff(fixture.closesAt)}
        </span>
      </header>
      {fixture.ownMatch && (
        <p className="text-xs text-muted">
          Kendi maçında yalnızca kendi takımının lehine oynarsın.
        </p>
      )}
      {result && (
        <MarketBlock
          market={result}
          open
          selected={selected?.market === "result" ? selected.pick : null}
          onPick={(o) => pickOf("result", o)}
        />
      )}
      {/* Öbür pazarlar tek başlık altında kapalı gelir: bülten kısa kalır (inceleme, madde 19). */}
      <details className="rounded-md border border-border">
        <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 px-3 text-sm font-medium">
          <span>Diğer pazarlar</span>
          <span className="text-xs font-normal text-muted">
            {selected && selected.market !== "result"
              ? `Seçimin: ${MARKET_LABELS[selected.market]}`
              : `${others} pazar`}
          </span>
        </summary>
        <div className="flex flex-col gap-2 p-2 pt-0">
          <div
            role="tablist"
            aria-label="Pazar türü"
            className="flex gap-1 rounded-lg bg-surface-2 p-1"
          >
            {(["standard", "advanced"] as const).map((t) => (
              <button
                key={t}
                role="tab"
                aria-selected={tab === t}
                className={cn(TAB, tab === t ? "bg-background shadow-sm" : "text-muted")}
                onClick={() => setTab(t)}
              >
                {t === "standard" ? "Standart" : "Gelişmiş"}
              </button>
            ))}
          </div>
          {list.map((market) => {
            const m = market === "result" ? undefined : byMarket.get(market);
            return m ? (
              <MarketBlock
                key={market}
                market={m}
                open={market === "anytimeScorer"}
                selected={selected?.market === market ? selected.pick : null}
                onPick={(o) => pickOf(market, o)}
              />
            ) : null;
          })}
        </div>
      </details>
    </article>
  );
}

function MarketBlock({
  market,
  open,
  selected,
  onPick,
}: {
  market: MarketOdds;
  open: boolean;
  selected: string | null;
  onPick: (o: OddsOption) => void;
}) {
  const players = market.options.some((o) => o.playerName);
  const many = market.options.length > 6;
  // Oyuncu pazarları: tek sütun, en düşük orandan (en olası) başlayarak.
  const options = players ? [...market.options].sort((a, b) => a.odds - b.odds) : market.options;
  return (
    <details open={open} className="rounded-md border border-border">
      <summary className="flex min-h-11 cursor-pointer items-center px-3 text-sm font-medium">
        {MARKET_LABELS[market.market]}
      </summary>
      <div
        className={cn(
          "grid gap-1 p-2 pt-0",
          players ? "grid-cols-1" : many ? "grid-cols-2" : "grid-cols-3",
        )}
      >
        {options.map((o) => {
          const on = selected === o.pick;
          return (
            <button
              key={o.pick}
              aria-pressed={on}
              disabled={o.restricted}
              title={o.restricted ? "Kendi takımının aleyhine oynanamaz" : undefined}
              onClick={() => onPick(o)}
              className={cn(
                "flex min-h-11 items-center justify-between gap-2 rounded-md border px-2 text-left text-sm disabled:opacity-40",
                on
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-background hover:bg-surface-2",
              )}
            >
              <span className="truncate">{optionLabel(market.market, o)}</span>
              <span className="font-semibold tabular-nums">{formatOdds(o.odds)}</span>
            </button>
          );
        })}
      </div>
    </details>
  );
}

/** Kupon fişi: banko işaretle, jeton yatır, garanti ve en yüksek kazancı gör. */
export function CouponSlip({
  picks,
  rules,
  balance,
  pending,
  error,
  onToggleBanko,
  onRemove,
  onClear,
  onPlace,
}: {
  picks: SlipPick[];
  rules: BettingRules;
  balance: number;
  pending: boolean;
  error: string | null;
  onToggleBanko: (fixtureId: string) => void;
  onRemove: (fixtureId: string) => void;
  onClear: () => void;
  onPlace: (stake: number) => void;
}) {
  const [stakeText, setStakeText] = useState("100");
  const stake = Number(stakeText) || 0;
  const body = {
    stake,
    picks: picks.map((p) => ({
      fixtureId: p.fixtureId,
      market: p.market,
      pick: p.pick,
      banko: p.banko,
    })),
  };
  const preview = couponPayout(
    stake,
    picks.map((p) => ({ banko: p.banko, odds: p.odds, status: "pending" as const })),
  );
  const problem =
    picks.length === 0
      ? "Kupona seçim ekle"
      : (couponProblem(body, rules) ?? (stake > balance ? "Jetonun yetmiyor" : null));

  return (
    <section
      id="coupon-slip"
      aria-labelledby="coupon-slip-title"
      className="flex flex-col gap-3 rounded-lg border border-primary/40 bg-surface p-3"
    >
      <div className="flex items-center justify-between">
        <h2 id="coupon-slip-title" className="font-display text-lg font-bold">
          Kuponum
        </h2>
        {picks.length > 0 && (
          <Button variant="ghost" size="sm" onClick={onClear}>
            <Trash2 /> Temizle
          </Button>
        )}
      </div>
      <p className="text-xs text-muted">
        {rules.minBankos}–{rules.maxBankos} banko ve yanında en çok {rules.maxExtras} seçim.
        Bankolar tutarsa ödeme garanti; tutan her ek seçim kazancı katlar, tutmayan kuponu yakmaz.
        Banko yatarsa kupon yanar.
      </p>
      {picks.length === 0 ? (
        <p className="text-sm text-muted">Oranlara dokunarak seçim ekle.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {picks.map((p) => (
            <li
              key={p.fixtureId}
              className="flex items-center gap-1 rounded-md bg-surface-2 p-1 pl-2"
            >
              <span className="min-w-0 flex-1 text-sm">
                {p.label} <span className="font-semibold tabular-nums">{formatOdds(p.odds)}</span>
              </span>
              <button
                aria-pressed={p.banko}
                onClick={() => onToggleBanko(p.fixtureId)}
                className={cn(
                  "min-h-11 min-w-11 rounded-md px-2 text-xs font-bold",
                  p.banko ? "bg-warning text-background" : "border border-border text-muted",
                )}
              >
                Banko
              </button>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Seçimi çıkar"
                onClick={() => onRemove(p.fixtureId)}
              >
                <X />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <label className="flex flex-col gap-1 text-sm">
        Yatırılan jeton ({rules.minStake}–{rules.maxStake})
        <Input
          type="number"
          inputMode="numeric"
          min={rules.minStake}
          max={rules.maxStake}
          value={stakeText}
          onChange={(e) => setStakeText(e.target.value)}
        />
      </label>
      <dl className="grid grid-cols-2 gap-2 text-sm">
        <div className="rounded-md bg-surface-2 p-2">
          <dt className="text-xs text-muted">Garanti (bankolar tutarsa)</dt>
          <dd className="font-semibold tabular-nums">{formatJeton(preview.guaranteed)}</dd>
        </div>
        <div className="rounded-md bg-surface-2 p-2">
          <dt className="text-xs text-muted">Hepsi tutarsa</dt>
          <dd className="font-semibold tabular-nums">{formatJeton(preview.max)}</dd>
        </div>
      </dl>
      {(error ?? (picks.length > 0 ? problem : null)) && (
        <p role="alert" className="text-sm text-danger">
          {error ?? problem}
        </p>
      )}
      <Button disabled={!!problem || pending} onClick={() => onPlace(stake)}>
        <Ticket /> Kuponu oyna
      </Button>
    </section>
  );
}

const COUPON_STATUS: Record<
  Coupon["status"],
  { label: string; variant: "default" | "success" | "warning" }
> = {
  open: { label: "Bekliyor", variant: "default" },
  won: { label: "Kazandı", variant: "success" },
  lost: { label: "Yandı", variant: "warning" },
};

const SEL_ICON = {
  pending: <CircleDashed className="size-4 text-muted" aria-label="Bekliyor" />,
  won: <Check className="size-4 text-success" aria-label="Tuttu" />,
  lost: <X className="size-4 text-danger" aria-label="Tutmadı" />,
  void: <CircleDashed className="size-4 text-muted" aria-label="Ertelendi (1,00)" />,
};

/** `fixtureNames`: maç kimliği → "Ev – Deplasman" (fikstür listesinden). */
export function CouponCard({
  coupon,
  fixtureNames,
}: {
  coupon: Coupon;
  fixtureNames: Map<string, string>;
}) {
  const s = COUPON_STATUS[coupon.status];
  return (
    <article className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-3">
      <header className="flex flex-wrap items-center gap-2">
        <Badge variant={s.variant}>{s.label}</Badge>
        <span className="text-xs text-muted">{formatKickoff(coupon.placedAt)}</span>
        <span className="ml-auto text-sm tabular-nums">{formatJeton(coupon.stake)}</span>
      </header>
      <ul className="flex flex-col gap-1 text-sm">
        {coupon.selections.map((sel) => (
          <li key={sel.fixtureId} className="flex items-start gap-2">
            <span className="mt-0.5">{SEL_ICON[sel.status]}</span>
            <span className="min-w-0 flex-1">
              {sel.banko && (
                <Badge variant="warning" className="mr-1">
                  B
                </Badge>
              )}
              {fixtureNames.get(sel.fixtureId) ?? "Maç"} · {MARKET_LABELS[sel.market]}:{" "}
              {sel.playerName ?? pickLabel(sel.market, sel.pick)}
            </span>
            <span className="tabular-nums">{formatOdds(sel.odds)}</span>
          </li>
        ))}
      </ul>
      <p className="text-sm">
        {coupon.status === "open"
          ? `Garanti ${formatJeton(coupon.guaranteedPayout)} · en çok ${formatJeton(coupon.maxPayout)}`
          : coupon.status === "won"
            ? `Kazanç: ${formatJeton(coupon.payout ?? 0)}`
            : "Banko yattı, kupon yandı."}
      </p>
    </article>
  );
}
