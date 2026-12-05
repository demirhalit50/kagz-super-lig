import { Ticket } from "lucide-react";
import { useState } from "react";
import {
  CouponCard,
  CouponSlip,
  FixtureCard,
  WalletCard,
  type SlipPick,
} from "@/features/betting/BettingUi";
import {
  useBettingBoard,
  useClubs,
  useCoupons,
  useFixtures,
  usePlaceCoupon,
  useWallet,
} from "@/hooks/queries";
import { LiveBettingPanel } from "@/features/betting/LiveBetting";
import { cn } from "@/lib/utils";
import { ErrorBox, LoadingList, PageTitle } from "./common";

/**
 * İddia (GAME_DESIGN › İddia ve kara market): jetonla maç kuponu, banko sistemi.
 * Jeton kişisel hesaptır; oyun ekonomisine etkisi yoktur.
 */
export function BettingPage() {
  const wallet = useWallet();
  const board = useBettingBoard();
  const coupons = useCoupons();
  const clubs = useClubs();
  const fixtures = useFixtures();
  const place = usePlaceCoupon();
  const [tab, setTab] = useState<"board" | "live" | "coupons">("board");
  const [picks, setPicks] = useState<SlipPick[]>([]);
  const [placed, setPlaced] = useState(false);

  const clubById = new Map((clubs.data ?? []).map((c) => [c.id, c]));
  const fixtureNames = new Map(
    (fixtures.data ?? []).map((f) => [
      f.id,
      `${clubById.get(f.homeClubId)?.name ?? "?"} – ${clubById.get(f.awayClubId)?.name ?? "?"}`,
    ]),
  );

  /** Aynı maçtan tek seçim: yeni seçim eskisinin yerine geçer, aynısına dokunmak çıkarır. */
  const pick = (p: Omit<SlipPick, "banko">) => {
    setPlaced(false);
    place.reset();
    setPicks((cur) => {
      const old = cur.find((x) => x.fixtureId === p.fixtureId);
      if (old && old.market === p.market && old.pick === p.pick) {
        return cur.filter((x) => x.fixtureId !== p.fixtureId);
      }
      // İlk seçim kendiliğinden banko olur (kuponda en az bir banko şart).
      const banko = old?.banko ?? !cur.some((x) => x.banko);
      return old
        ? cur.map((x) => (x.fixtureId === p.fixtureId ? { ...p, banko } : x))
        : [...cur, { ...p, banko }];
    });
  };

  const submit = (stake: number) =>
    place.mutate(
      {
        stake,
        picks: picks.map(({ fixtureId, market, pick: k, banko }) => ({
          fixtureId,
          market,
          pick: k,
          banko,
        })),
      },
      {
        onSuccess: () => {
          setPicks([]);
          setPlaced(true);
          setTab("coupons");
        },
      },
    );

  const err = wallet.error ?? board.error;

  return (
    <div className="flex flex-col gap-4">
      <PageTitle>İddia</PageTitle>
      {wallet.isLoading || board.isLoading ? (
        <LoadingList rows={4} />
      ) : err || !wallet.data || !board.data ? (
        <ErrorBox error={err} />
      ) : (
        <>
          <WalletCard wallet={wallet.data} />
          <div role="tablist" aria-label="İddia" className="flex gap-1 rounded-lg bg-surface-2 p-1">
            {(
              [
                ["board", "Maçlar"],
                ["live", "Canlı"],
                ["coupons", "Kuponlarım"],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                role="tab"
                aria-selected={tab === k}
                onClick={() => setTab(k)}
                className={cn(
                  "min-h-11 flex-1 rounded-md px-3 text-sm font-medium",
                  tab === k ? "bg-background shadow-sm" : "text-muted",
                )}
              >
                {label}
              </button>
            ))}
          </div>

          {tab === "live" ? (
            <LiveBettingPanel />
          ) : tab === "board" ? (
            <>
              {board.data.fixtures.length === 0 && (
                <p className="text-sm text-muted">Şu an kuponu açık maç yok.</p>
              )}
              {board.data.fixtures.map((f) => (
                <FixtureCard
                  key={f.fixtureId}
                  fixture={f}
                  clubs={clubById}
                  selected={picks.find((p) => p.fixtureId === f.fixtureId)}
                  onPick={pick}
                />
              ))}
              <CouponSlip
                picks={picks}
                rules={board.data.rules}
                balance={wallet.data.balance}
                pending={place.isPending}
                error={place.error ? place.error.message : null}
                onToggleBanko={(id) =>
                  setPicks((cur) =>
                    cur.map((x) => (x.fixtureId === id ? { ...x, banko: !x.banko } : x)),
                  )
                }
                onRemove={(id) => setPicks((cur) => cur.filter((x) => x.fixtureId !== id))}
                onClear={() => setPicks([])}
                onPlace={submit}
              />
              {picks.length > 0 && (
                <a
                  href="#coupon-slip"
                  className="vv-pin sticky bottom-[calc(6rem+var(--voice-bar,0px))] z-10 flex min-h-11 items-center justify-center gap-2 self-center rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground shadow-lg md:bottom-[calc(1.5rem+var(--voice-bar-md,0px))]"
                >
                  <Ticket className="size-4" /> Kupona git ({picks.length})
                </a>
              )}
            </>
          ) : (
            <section aria-label="Kuponlarım" className="flex flex-col gap-3">
              {placed && (
                <p role="status" className="text-sm text-success">
                  Kupon oynandı. İyi şanslar!
                </p>
              )}
              {coupons.isLoading ? (
                <LoadingList rows={3} />
              ) : coupons.error || !coupons.data ? (
                <ErrorBox error={coupons.error} />
              ) : coupons.data.length === 0 ? (
                <p className="text-sm text-muted">Henüz kupon oynamadın.</p>
              ) : (
                coupons.data.map((c) => (
                  <CouponCard key={c.id} coupon={c} fixtureNames={fixtureNames} />
                ))
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}
