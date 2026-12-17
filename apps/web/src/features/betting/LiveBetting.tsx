import {
  LIVE_MARKET_LABELS,
  livePickLabel,
  type Club,
  type LiveBet,
  type LiveBetRules,
  type LiveFixtureOdds,
  type LiveMarket,
} from "@kagz/shared";
import { Radio, Ticket, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SheetPill, useSheetDrag } from "@/components/ui/sheet";
import { Input } from "@/components/ui/input";
import { useClubs, useLiveBets, useLiveBoard, usePlaceLiveBet, useWallet } from "@/hooks/queries";
import { cn } from "@/lib/utils";
import { ErrorBox, LoadingList } from "@/pages/common";
import { stageButtonClass, type StageButtonLayout } from "@/features/match/stage-button";
import { formatJeton, formatOdds } from "./BettingUi";

/**
 * Canlı iddia (GAME_DESIGN › İddia ve kara market): tekli bahis, oranlar maç öncesinin ~%60'ı,
 * 80. dakikada kapanır. `fixtureId` verilirse yalnızca o maç (maç ekranındaki pencere).
 */
export function LiveBettingPanel({ fixtureId }: { fixtureId?: string }) {
  const board = useLiveBoard();
  const bets = useLiveBets();
  const wallet = useWallet();
  const clubs = useClubs();
  const byId = new Map((clubs.data ?? []).map((c) => [c.id, c]));
  if (board.isLoading) return <LoadingList rows={2} />;
  if (board.error || !board.data) return <ErrorBox error={board.error} />;
  const fixtures = board.data.fixtures.filter((f) => !fixtureId || f.fixtureId === fixtureId);
  const mine = (bets.data ?? []).filter((b) => !fixtureId || b.fixtureId === fixtureId);
  return (
    <div className="flex flex-col gap-3">
      <p className="text-xs text-muted">
        Tekli bahis; oranlar maç öncesinin yaklaşık %{Math.round(board.data.rules.oddsFactor * 100)}
        'ı ve dakikada bir değişir. {board.data.rules.closeMinute}. dakikada kapanır.
      </p>
      {fixtures.length === 0 && <p className="text-sm text-muted">Şu an canlı maç yok.</p>}
      {fixtures.map((f) => (
        <LiveFixtureCard
          key={f.fixtureId}
          fixture={f}
          rules={board.data.rules}
          balance={wallet.data?.balance ?? 0}
          clubs={byId}
        />
      ))}
      <section aria-label="Canlı bahislerim" className="flex flex-col gap-2">
        <h3 className="font-display font-bold">Canlı bahislerim</h3>
        {mine.length === 0 ? (
          <p className="text-sm text-muted">Henüz canlı bahis yok.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {mine.map((b) => (
              <LiveBetRow key={b.id} bet={b} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function LiveFixtureCard({
  fixture,
  rules,
  balance,
  clubs,
}: {
  fixture: LiveFixtureOdds;
  rules: LiveBetRules;
  balance: number;
  clubs: Map<string, Club>;
}) {
  const place = usePlaceLiveBet();
  const [sel, setSel] = useState<{ market: LiveMarket; pick: string; odds: number } | null>(null);
  const [stakeText, setStakeText] = useState("50");
  const [done, setDone] = useState(false);
  const stake = Number(stakeText) || 0;
  const home = clubs.get(fixture.homeClubId)?.name ?? "Ev sahibi";
  const away = clubs.get(fixture.awayClubId)?.name ?? "Deplasman";

  // Oran tazelenince seçili seçeneğin güncel oranı gösterilir; seçenek kalktıysa seçim düşer.
  const current = sel
    ? fixture.markets.find((m) => m.market === sel.market)?.options.find((o) => o.pick === sel.pick)
    : undefined;
  useEffect(() => {
    if (sel && !current) setSel(null);
  }, [sel, current]);
  const odds = current?.odds ?? sel?.odds ?? 0;

  const problem =
    stake < rules.minStake || stake > rules.maxStake
      ? `Yatırılan jeton ${rules.minStake}–${rules.maxStake}`
      : stake > balance
        ? "Jetonun yetmiyor"
        : null;

  return (
    <article
      aria-label={`Canlı: ${home} – ${away}`}
      className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-3"
    >
      <header className="flex items-center gap-2">
        <Badge variant="warning" className="gap-1">
          <Radio className="size-3" aria-hidden /> {fixture.minute}'
        </Badge>
        <h4 className="min-w-0 flex-1 truncate text-sm font-semibold">
          {home} – {away}
        </h4>
        <span className="font-display text-lg font-bold tabular-nums">
          {fixture.score.home} – {fixture.score.away}
        </span>
      </header>
      {fixture.ownMatch && (
        <p className="text-xs text-muted">
          Kendi maçında yalnızca kendi takımının lehine oynarsın.
        </p>
      )}
      {!fixture.open ? (
        <p className="text-sm text-muted">Canlı iddia bu maç için kapandı.</p>
      ) : (
        <>
          {fixture.markets.map((m) => (
            <div key={m.market} className="flex flex-col gap-1">
              <p className="text-xs font-medium text-muted">{LIVE_MARKET_LABELS[m.market]}</p>
              <div className="grid grid-cols-3 gap-1">
                {m.options.map((o) => {
                  const on = sel?.market === m.market && sel.pick === o.pick;
                  return (
                    <button
                      key={o.pick}
                      aria-pressed={on}
                      disabled={o.restricted}
                      onClick={() => {
                        place.reset();
                        setDone(false);
                        setSel(on ? null : { market: m.market, pick: o.pick, odds: o.odds });
                      }}
                      className={cn(
                        "flex min-h-11 items-center justify-between gap-1 rounded-md border px-2 text-sm disabled:opacity-40",
                        on
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-background hover:bg-surface-2",
                      )}
                    >
                      <span className="truncate">{livePickLabel(m.market, o.pick)}</span>
                      <span className="font-semibold tabular-nums">{formatOdds(o.odds)}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
          {sel && (
            <div className="flex flex-col gap-2 rounded-md bg-surface-2 p-2">
              <div className="flex items-end gap-2">
                <label className="flex flex-1 flex-col gap-1 text-xs">
                  Yatırılan jeton
                  <Input
                    type="number"
                    inputMode="numeric"
                    value={stakeText}
                    onChange={(e) => setStakeText(e.target.value)}
                  />
                </label>
                <Button
                  disabled={!!problem || place.isPending}
                  onClick={() =>
                    place.mutate(
                      {
                        fixtureId: fixture.fixtureId,
                        market: sel.market,
                        pick: sel.pick,
                        stake,
                        odds,
                      },
                      {
                        onSuccess: () => {
                          setSel(null);
                          setDone(true);
                        },
                      },
                    )
                  }
                >
                  Oyna · {formatOdds(odds)}
                </Button>
              </div>
              <p className="text-xs text-muted">Tutarsa: {formatJeton(stake * odds)}</p>
            </div>
          )}
        </>
      )}
      {(place.error?.message ?? (sel ? problem : null)) && (
        <p role="alert" className="text-sm text-danger">
          {place.error?.message ?? problem}
        </p>
      )}
      {done && (
        <p role="status" className="text-sm text-success">
          Canlı bahis alındı.
        </p>
      )}
    </article>
  );
}

const BET_STATUS = {
  open: { label: "Bekliyor", variant: "default" },
  won: { label: "Kazandı", variant: "success" },
  lost: { label: "Kaybetti", variant: "warning" },
  void: { label: "İade", variant: "outline" },
} as const;

function LiveBetRow({ bet }: { bet: LiveBet }) {
  const s = BET_STATUS[bet.status];
  return (
    <li className="flex flex-col gap-1 rounded-lg border border-border bg-surface p-2 text-sm">
      <div className="flex items-center gap-2">
        <Badge variant={s.variant}>{s.label}</Badge>
        <span className="min-w-0 flex-1 truncate">
          {LIVE_MARKET_LABELS[bet.market]}: {livePickLabel(bet.market, bet.pick)}
        </span>
        <span className="font-semibold tabular-nums">{formatOdds(bet.odds)}</span>
      </div>
      <p className="text-xs text-muted">
        {bet.minute}' · skor {bet.scoreAtBet.home}–{bet.scoreAtBet.away} · {formatJeton(bet.stake)}
        {bet.payout !== null && bet.status !== "lost" ? ` → ${formatJeton(bet.payout)}` : ""}
      </p>
    </li>
  );
}

/** Canlı maç ekranındaki düğme: alttan açılan canlı iddia penceresi. */
export function LiveBetButton({
  fixtureId,
  layout = "stage",
}: {
  fixtureId: string;
  layout?: StageButtonLayout;
}) {
  const [open, setOpen] = useState(false);
  const drag = useSheetDrag(() => setOpen(false));
  return (
    <>
      <button
        type="button"
        aria-label="Canlı iddia"
        onClick={() => setOpen(true)}
        className={stageButtonClass(layout)}
      >
        <Ticket className="size-4" aria-hidden />
        İddia
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center md:items-center md:p-6">
          <div
            className="sheet-backdrop absolute inset-0 bg-black/60"
            aria-hidden
            onClick={() => setOpen(false)}
          />
          <div
            ref={drag.panelRef}
            role="dialog"
            aria-modal="true"
            aria-label="Canlı iddia"
            className="sheet-panel relative flex max-h-[90%] w-full max-w-md flex-col gap-3 overflow-y-auto rounded-t-xl border border-border bg-background p-4 md:rounded-xl"
          >
            <SheetPill />
            <div {...drag.handleProps} className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold">Canlı iddia</h2>
              <Button variant="ghost" size="icon" aria-label="Kapat" onClick={() => setOpen(false)}>
                <X />
              </Button>
            </div>
            <LiveBettingPanel fixtureId={fixtureId} />
          </div>
        </div>
      )}
    </>
  );
}
