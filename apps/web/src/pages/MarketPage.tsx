import {
  CLUB_COSMETIC_SLOTS,
  bannerTextProblem,
  COSMETIC_SLOT_LABELS,
  COSMETIC_SLOTS,
  COSMETICS,
  RARITY_LABELS,
  type CosmeticItem,
  type CosmeticShop,
  type CosmeticSlot,
} from "@kagz/shared";
import { Coins, Ticket } from "lucide-react";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { TrollTab } from "@/features/trolls/TrollTab";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatJeton } from "@/features/betting/BettingUi";
import { ManagerCard, paint } from "@/features/cosmetics/Look";
import { StadiumShop } from "@/features/stadium-decor/StadiumShop";
import { useBuyCosmetic, useCosmeticShop, useMe, useSaveLook } from "@/hooks/queries";
import { isFeatureReady } from "@/lib/features";
import { cn } from "@/lib/utils";
import { ComingSoon, ErrorBox, LoadingList, PageTitle } from "./common";

/**
 * Kara market (GAME_DESIGN › İddia ve kara market): iddiadan kazanılan jetonla kozmetik.
 * Kalıcıdır, her türden bir tane takılır, oyuna etkisi yoktur.
 */
export function MarketPage() {
  const [params, setParams] = useSearchParams();
  const raw = params.get("tab");
  const tab = raw === "troll" || raw === "stadium" ? raw : "cosmetics";
  const guest = useMe().data?.user?.role === "guest";
  return (
    <div className="flex flex-col gap-4">
      <PageTitle>Kara market</PageTitle>
      <div
        role="tablist"
        aria-label="Kara market"
        className="flex gap-1 rounded-lg bg-surface-2 p-1"
      >
        {(
          [
            ["cosmetics", "Kozmetik"],
            ["stadium", "Stadyum"],
            ["troll", "Trol"],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            role="tab"
            aria-selected={tab === k}
            onClick={() => setParams(k === "cosmetics" ? {} : { tab: k }, { replace: true })}
            className={cn(
              "min-h-11 flex-1 rounded-md px-3 text-sm font-medium",
              tab === k ? "bg-background shadow-sm" : "text-muted",
            )}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === "troll" ? (
        guest ? (
          <p className="rounded-lg border border-border bg-surface p-4 text-sm text-muted">
            Trol için kulübün olmalı. Misafirler jetonla iddia oynar ve kişisel eşya alır.
          </p>
        ) : isFeatureReady("trolls") ? (
          <TrollTab />
        ) : (
          <ComingSoon feature="trolls" />
        )
      ) : tab === "stadium" ? (
        isFeatureReady("stadiumDecor") ? (
          <StadiumShop />
        ) : (
          <ComingSoon feature="stadiumDecor" />
        )
      ) : (
        <CosmeticsTab />
      )}
    </div>
  );
}

function CosmeticsTab() {
  const me = useMe();
  const shop = useCosmeticShop();
  const [slot, setSlot] = useState<CosmeticSlot>("avatar");
  const user = me.data?.user;

  return (
    <div className="flex flex-col gap-4">
      {shop.isLoading ? (
        <LoadingList rows={4} />
      ) : shop.error || !shop.data ? (
        <ErrorBox error={shop.error} />
      ) : (
        <>
          <div className="flex items-center gap-2 rounded-lg border border-border bg-surface p-3">
            <Coins className="size-5 text-warning" aria-hidden />
            <span className="text-sm text-muted">Bakiye</span>
            <span className="ml-auto font-display text-xl font-bold tabular-nums">
              {formatJeton(shop.data.balance)}
            </span>
            <Link
              to="/betting"
              aria-label="İddia"
              className="flex size-11 items-center justify-center rounded-md hover:bg-surface-2"
            >
              <Ticket className="size-5" />
            </Link>
          </div>
          {user?.clubId && (
            <ManagerCard
              clubLook={{
                clubId: user.clubId,
                userId: user.id,
                displayName: user.displayName,
                look: shop.data.look,
              }}
            />
          )}
          <p className="text-xs text-muted">
            Kozmetikler kalıcıdır; her türden aynı anda bir tane takılır. Oyuna hiçbir etkisi
            yoktur.
          </p>
          <div
            role="tablist"
            aria-label="Kozmetik türü"
            className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-wrap md:px-0"
          >
            {COSMETIC_SLOTS.filter((s) => user?.clubId || !CLUB_COSMETIC_SLOTS.includes(s)).map(
              (s) => (
                <button
                  key={s}
                  role="tab"
                  aria-selected={slot === s}
                  onClick={() => setSlot(s)}
                  className={cn(
                    "min-h-11 shrink-0 rounded-full border px-4 text-sm font-medium",
                    slot === s
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border text-muted",
                  )}
                >
                  {COSMETIC_SLOT_LABELS[s]}
                </button>
              ),
            )}
          </div>
          {slot === "banner" && <BannerTextEditor shop={shop.data} />}
          <ul
            aria-label={COSMETIC_SLOT_LABELS[slot]}
            className="grid grid-cols-2 gap-2 md:grid-cols-3"
          >
            {COSMETICS.filter((c) => c.slot === slot).map((c) => (
              <ItemCard key={c.id} item={c} shop={shop.data} />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

const RARITY_VARIANT = { common: "outline", rare: "default", legendary: "warning" } as const;

function ItemPreview({ item }: { item: CosmeticItem }) {
  const bg = paint(item.colors);
  switch (item.slot) {
    case "avatar":
      return (
        <span
          className="flex size-14 items-center justify-center rounded-full text-3xl"
          style={{ background: bg }}
        >
          {item.emoji}
        </span>
      );
    case "frame":
      return (
        <span className="size-14 rounded-full p-1" style={{ background: bg }}>
          <span className="block size-full rounded-full bg-surface-2" />
        </span>
      );
    case "nameColor":
      return (
        <span
          className="font-display text-xl font-bold"
          style={
            item.colors.length > 1
              ? {
                  backgroundImage: bg,
                  WebkitBackgroundClip: "text",
                  backgroundClip: "text",
                  color: "transparent",
                }
              : { color: item.colors[0] }
          }
        >
          Menajer
        </span>
      );
    case "emblemDecor":
      return <span className="text-4xl">{item.emoji}</span>;
    default:
      return <span className="h-10 w-full rounded-md" style={{ background: bg }} />;
  }
}

function ItemCard({ item, shop }: { item: CosmeticItem; shop: CosmeticShop }) {
  const buy = useBuyCosmetic();
  const save = useSaveLook();
  const owned = shop.owned.includes(item.id);
  const equipped = shop.look[item.slot] === item.id;
  const price = shop.rules.prices[item.rarity];
  const error = buy.error?.message ?? save.error?.message;
  return (
    <li className="flex flex-col items-center gap-2 rounded-lg border border-border bg-surface p-3 text-center">
      <div className="flex h-16 w-full items-center justify-center">
        <ItemPreview item={item} />
      </div>
      <p className="text-sm font-medium">{item.name}</p>
      <Badge variant={RARITY_VARIANT[item.rarity]}>{RARITY_LABELS[item.rarity]}</Badge>
      {!owned ? (
        <Button
          size="sm"
          className="w-full"
          disabled={buy.isPending || shop.balance < price}
          onClick={() => buy.mutate(item.id)}
        >
          {price.toLocaleString("tr-TR")} jeton
        </Button>
      ) : (
        <Button
          size="sm"
          variant={equipped ? "secondary" : "outline"}
          className="w-full"
          aria-pressed={equipped}
          disabled={save.isPending}
          onClick={() => save.mutate({ [item.slot]: equipped ? null : item.id })}
        >
          {equipped ? "Çıkar" : "Tak"}
        </Button>
      )}
      {error && (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      )}
    </li>
  );
}

function BannerTextEditor({ shop }: { shop: CosmeticShop }) {
  const save = useSaveLook();
  const [text, setText] = useState(shop.look.bannerText ?? "");
  const max = shop.rules.bannerMaxLength;
  const problem = text.trim() ? bannerTextProblem(text, max) : null;
  return (
    <form
      className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-3"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate({ bannerText: text.trim() ? text.trim() : null });
      }}
    >
      <label className="flex flex-col gap-1 text-sm">
        Pankart yazın (en çok {max} karakter)
        <Input
          value={text}
          maxLength={max}
          placeholder="Şampiyon geri döndü!"
          aria-invalid={!!problem}
          onChange={(e) => {
            save.reset();
            setText(e.target.value);
          }}
        />
      </label>
      <p className="text-xs text-muted">
        Uygunsuz yazılar kabul edilmez; admin pankart yazısını silebilir (işlem kaydına düşer).
      </p>
      {(problem ?? save.error?.message) && (
        <p role="alert" className="text-sm text-danger">
          {problem ?? save.error?.message}
        </p>
      )}
      {save.isSuccess && (
        <p role="status" className="text-sm text-success">
          Pankart yazısı kaydedildi.
        </p>
      )}
      <Button type="submit" disabled={!!problem || save.isPending}>
        Yazıyı kaydet
      </Button>
    </form>
  );
}
