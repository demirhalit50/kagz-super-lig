import {
  ApiRequestError,
  SPONSOR_OFFER_KIND_LABELS,
  type ClubSponsorState,
  type SponsorOffer,
  type SponsorOfferKind,
} from "@kagz/shared";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useChooseSponsor, useClubSponsor } from "@/hooks/queries";
import { isFeatureReady } from "@/lib/features";
import { formatKickoff, formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";

const KIND_VARIANT: Record<SponsorOfferKind, "default" | "home" | "away"> = {
  fixed: "default",
  target: "home",
  mixed: "away",
};

const ERRORS: Record<string, string> = {
  sponsor_already_chosen: "Bu sezonun sponsoru zaten seçildi.",
  sponsor_closed: "Seçim süresi bitti; sabit teklif kendiliğinden verildi.",
};

function errorText(err: unknown): string {
  if (err instanceof ApiRequestError) return ERRORS[err.code] ?? "Seçilemedi. Tekrar dene.";
  return "Seçilemedi. Tekrar dene.";
}

/** "Hedef: ilk 8 · tutarsa +€1,4 mn" ya da sabitte "Hedef yok". */
export function targetText(o: Pick<SponsorOffer, "target" | "bonus">): string {
  if (!o.target) return "Hedef yok, risk yok";
  return `Hedef: ligde ilk ${o.target.topN} · tutarsa +${formatMoney(o.bonus)}`;
}

/**
 * Sponsor (GAME_DESIGN › Stadyum ve ekonomi › Sponsor): sezon başında 3 teklif, biri seçilir ve
 * sezon boyunca değişmez. Seçim geri alınamadığı için iki adımlı: önce teklif, sonra "Onayla".
 */
export function SponsorCard({ clubId }: { clubId: string }) {
  if (!isFeatureReady("sponsor")) return null;
  return <SponsorCardInner clubId={clubId} />;
}

/** Bayraktan bağımsız kart (testler bunu doğrudan çizer). */
export function SponsorCardInner({ clubId }: { clubId: string }) {
  const sponsor = useClubSponsor(clubId);
  if (!sponsor.data) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Sponsor</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        {sponsor.data.chosen ? (
          <ChosenSponsor state={sponsor.data} />
        ) : sponsor.data.offers.length ? (
          <SponsorOffers clubId={clubId} state={sponsor.data} />
        ) : (
          <p className="text-muted">Bu sezon sponsor teklifi yok.</p>
        )}
      </CardContent>
    </Card>
  );
}

function ChosenSponsor({ state }: { state: ClubSponsorState }) {
  const c = state.chosen!;
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between gap-2">
        <span className="truncate font-display text-lg font-bold">{c.brand}</span>
        <Badge variant={KIND_VARIANT[c.kind]}>{SPONSOR_OFFER_KIND_LABELS[c.kind]}</Badge>
      </div>
      <p className="text-muted">
        Peşin {formatMoney(c.upfront)} bütçene girdi. {targetText(c)}.
      </p>
      {c.auto && (
        <p className="text-xs text-muted">Süre dolduğu için sabit teklif kendiliğinden verildi.</p>
      )}
      {state.result && (
        <p className={cn("font-semibold", state.result.met ? "text-success" : "text-muted")}>
          {state.result.met
            ? `Hedef tuttu (${state.result.position}.): +${formatMoney(state.result.paid)}`
            : `Hedef tutmadı (${state.result.position}.), prim yok.`}
        </p>
      )}
    </div>
  );
}

function SponsorOffers({ clubId, state }: { clubId: string; state: ClubSponsorState }) {
  const choose = useChooseSponsor(clubId);
  const [picked, setPicked] = useState<SponsorOfferKind | null>(null);
  return (
    <>
      <p className="text-muted">
        Bir teklif seç; sezon boyunca değişmez.
        {state.deadline && ` Son: ${formatKickoff(state.deadline)} (sezonun ilk maçı).`} Seçmezsen
        sabit teklif kendiliğinden verilir.
        {state.strengthRank && ` İlk 11 gücünde ligde ${state.strengthRank}. sıradasın.`}
      </p>
      <ul className="flex flex-col gap-2">
        {state.offers.map((o) => {
          const active = picked === o.kind;
          return (
            <li key={o.kind}>
              <button
                type="button"
                aria-pressed={active}
                onClick={() => setPicked(active ? null : o.kind)}
                className={cn(
                  "flex min-h-11 w-full flex-col gap-1 rounded-lg border p-3 text-left transition-colors",
                  active ? "border-home bg-home/10" : "border-border hover:bg-surface-2",
                )}
              >
                <span className="flex w-full items-center justify-between gap-2">
                  <span className="truncate font-semibold">{o.brand}</span>
                  <Badge variant={KIND_VARIANT[o.kind]}>{SPONSOR_OFFER_KIND_LABELS[o.kind]}</Badge>
                </span>
                <span className="tabular-nums">Peşin {formatMoney(o.upfront)}</span>
                <span className="text-xs text-muted">{targetText(o)}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <Button
        disabled={!picked || choose.isPending}
        className="min-h-11"
        onClick={() => picked && choose.mutate(picked)}
      >
        {picked
          ? `${state.offers.find((o) => o.kind === picked)?.brand} ile anlaş`
          : "Önce bir teklif seç"}
      </Button>
      {choose.error && (
        <p role="alert" className="text-danger">
          {errorText(choose.error)}
        </p>
      )}
    </>
  );
}
