import {
  DECOR_KIND_LABELS,
  DECOR_KINDS,
  RARITIES,
  RARITY_LABELS,
  STADIUM_DECOR,
  type DecorItem,
  type DecorKind,
  type Rarity,
  type StadiumDecorStatus,
} from "@kagz/shared";
import { Coins } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatJeton } from "@/features/betting/BettingUi";
import { useBuyDecor, useMe, useStadiumDecor } from "@/hooks/queries";
import { cn } from "@/lib/utils";
import { ErrorBox, LoadingList } from "@/pages/common";
import { DecorSwatch } from "./DecorSwatch";

const RARITY_VARIANT: Record<Rarity, "outline" | "home" | "default" | "warning" | "danger"> = {
  common: "outline",
  select: "home",
  rare: "default",
  legendary: "warning",
  epic: "danger",
};

const SAMPLE_TEXT: Record<DecorKind, string> = {
  banner: "ŞAMPİYON",
  board: "Bu akşam gol var",
  led: "Durmak yok, yola devam",
  show: "",
};

/** Kara market › Stadyum: pankart, pano, LED ve gösterişli süs görünümleri (haklar satılmaz). */
export function StadiumShop() {
  const me = useMe();
  const hasClub = !!me.data?.user?.clubId;
  const status = useStadiumDecor(hasClub);
  const [kind, setKind] = useState<DecorKind>("banner");
  if (!hasClub) {
    return (
      <p className="rounded-lg border border-border bg-surface p-4 text-sm text-muted">
        Stadyum süsü için kulübün olmalı. Misafirler jetonla iddia oynar ve kişisel eşya alır.
      </p>
    );
  }
  if (status.isLoading) return <LoadingList rows={4} />;
  if (status.error || !status.data) return <ErrorBox error={status.error} />;
  const items = STADIUM_DECOR.filter((d) => d.kind === kind && !d.free).sort(
    (a, b) => RARITIES.indexOf(a.rarity) - RARITIES.indexOf(b.rarity),
  );
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2 rounded-lg border border-border bg-surface p-3">
        <Coins className="size-5 text-warning" aria-hidden />
        <span className="text-sm text-muted">Bakiye</span>
        <span className="ml-auto font-display text-xl font-bold tabular-nums">
          {formatJeton(status.data.balance)}
        </span>
      </div>
      <p className="text-xs text-muted">
        Süsler 3D stadyumda görünür, kalıcıdır ve oyuna etkisi yoktur. Kaç süs asabileceğin stadyum
        seviyene bağlı (şu an {status.data.level}. seviye).{" "}
        <Link to="/facilities/decor" className="text-foreground underline">
          Stadyumunu süsle
        </Link>
      </p>
      <div
        role="tablist"
        aria-label="Süs türü"
        className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-wrap md:px-0"
      >
        {DECOR_KINDS.map((k) => (
          <button
            key={k}
            role="tab"
            aria-selected={kind === k}
            onClick={() => setKind(k)}
            className={cn(
              "min-h-11 shrink-0 rounded-full border px-4 text-sm font-medium",
              kind === k
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border text-muted",
            )}
          >
            {DECOR_KIND_LABELS[k]}
          </button>
        ))}
      </div>
      <ul aria-label={DECOR_KIND_LABELS[kind]} className="grid grid-cols-2 gap-2 md:grid-cols-3">
        {items.map((d) => (
          <DecorCard key={d.id} item={d} status={status.data} />
        ))}
      </ul>
    </div>
  );
}

function DecorCard({ item, status }: { item: DecorItem; status: StadiumDecorStatus }) {
  const buy = useBuyDecor();
  const owned = status.owned.includes(item.id);
  const price = status.rules.prices[item.rarity];
  return (
    <li className="flex flex-col items-center gap-2 rounded-lg border border-border bg-surface p-3 text-center">
      <DecorSwatch kind={item.kind} itemId={item.id} text={SAMPLE_TEXT[item.kind]} />
      <p className="text-sm font-medium">{item.name}</p>
      <Badge variant={RARITY_VARIANT[item.rarity]}>{RARITY_LABELS[item.rarity]}</Badge>
      {owned ? (
        <Link
          to="/facilities/decor"
          className="inline-flex h-11 w-full items-center justify-center rounded-md border border-border text-sm hover:bg-surface-2"
        >
          Sende · süsle
        </Link>
      ) : (
        <Button
          className="h-11 w-full"
          disabled={buy.isPending || status.balance < price}
          onClick={() => buy.mutate(item.id)}
        >
          {price.toLocaleString("tr-TR")} jeton
        </Button>
      )}
      {buy.error && (
        <p role="alert" className="text-xs text-danger">
          {buy.error.message}
        </p>
      )}
    </li>
  );
}
