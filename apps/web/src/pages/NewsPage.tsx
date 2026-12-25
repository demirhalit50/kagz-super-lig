import { NEWS_KIND_LABELS, NEWS_KINDS, type NewsItem, type NewsKind } from "@kagz/shared";
import { Fragment, useMemo } from "react";
import { Link, useSearchParams } from "react-router";
import { Button } from "@/components/ui/button";
import { FeedTab } from "@/features/feed/FeedTab";
import { FeedHighlightCard } from "@/features/feed/FeedHighlightCard";
import { NewsStory, type StorySize } from "@/features/news/NewsStory";
import { useClubs, useMe, useNews } from "@/hooks/queries";
import { cn } from "@/lib/utils";
import { ErrorBox, LoadingList } from "./common";

const isKind = (v: string | null): v is NewsKind =>
  !!v && (NEWS_KINDS as readonly string[]).includes(v);

type Tab = "news" | "social";

/**
 * Haberler sayfası iki sekme: "Haberler" ve "Sosyal" (GAME_DESIGN › Sosyal akış). Sekme adreste
 * tutulur (`?sekme=sosyal`); sekme değişince tür süzgeci sıfırlanır.
 */
export function NewsPage() {
  const [params, setParams] = useSearchParams();
  const tab: Tab = params.get("sekme") === "sosyal" ? "social" : "news";
  const select = (next: Tab) => {
    const p = new URLSearchParams(params);
    p.delete("tur");
    p.delete("paylasim");
    if (next === "social") p.set("sekme", "sosyal");
    else p.delete("sekme");
    setParams(p, { replace: true });
  };

  return (
    <div className="newspaper -mx-4 -mt-4 flex min-h-dvh flex-col gap-4 px-4 pt-4 pb-6 md:mx-0 md:mt-0 md:min-h-0 md:rounded-lg md:px-8">
      <header className="flex flex-col items-center">
        <h1 className="font-display text-4xl font-bold tracking-tight">KAGZ SPOR</h1>
        <p className="mt-1 text-sm text-[var(--ink-soft)]">
          {new Date().toLocaleDateString("tr-TR", {
            weekday: "long",
            day: "numeric",
            month: "long",
          })}
        </p>
      </header>
      <div
        role="tablist"
        aria-label="Haberler"
        className="rule flex border-y-[3px] border-double text-center"
      >
        {(
          [
            ["news", "Haberler"],
            ["social", "Sosyal"],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            onClick={() => select(k)}
            className={cn(
              "min-h-11 flex-1 px-2 text-sm font-semibold",
              tab === k ? "bg-[var(--ink)] text-[var(--paper)]" : "text-[var(--ink-soft)]",
            )}
          >
            {label}
          </button>
        ))}
        <Link
          to="/goal-of-week"
          className="flex min-h-11 flex-1 items-center justify-center px-2 text-sm font-semibold text-[var(--ink-soft)]"
        >
          Haftanın golü
        </Link>
      </div>
      {tab === "social" ? (
        <div className="-mx-4 -mb-6 flex-1 bg-background px-4 pt-4 pb-6 text-foreground md:-mx-8 md:px-8">
          <FeedTab />
        </div>
      ) : (
        <NewsTab />
      )}
    </div>
  );
}

/**
 * Lig haber akışı: spikerin maç raporları, manşetler, dedikodular, röportajlar ve sistem
 * haberleri. Tür ve "Kulübüm" süzgeci adreste tutulur (`?tur=…&kulubum=1`).
 */
function NewsTab() {
  const [params, setParams] = useSearchParams();
  const me = useMe();
  const ownClubId = me.data?.user?.clubId ?? undefined;
  const kindParam = params.get("tur");
  const kind = isKind(kindParam) ? kindParam : undefined;
  const mine = params.get("kulubum") === "1" && !!ownClubId;
  const news = useNews({ kind, clubId: mine ? ownClubId : undefined });
  const clubs = useClubs();
  const byId = useMemo(() => new Map((clubs.data ?? []).map((c) => [c.id, c])), [clubs.data]);
  const items = news.data?.pages.flatMap((p) => p.items) ?? [];

  const set = (key: string, value: string | null) => {
    const next = new URLSearchParams(params);
    if (value === null) next.delete(key);
    else next.set(key, value);
    setParams(next, { replace: true });
  };

  return (
    <div className="flex flex-col gap-4">
      <div
        role="radiogroup"
        aria-label="Haber türü"
        className="-mx-4 flex gap-4 overflow-x-auto px-4 [scrollbar-width:none] md:mx-0 md:flex-wrap md:px-0"
      >
        {ownClubId && (
          <label className="flex min-h-11 shrink-0 items-center gap-2 text-sm font-semibold">
            <input
              type="checkbox"
              className="size-5 accent-[var(--ink)]"
              checked={mine}
              onChange={(e) => set("kulubum", e.target.checked ? "1" : null)}
            />
            Kulübüm
          </label>
        )}
        {[null, ...NEWS_KINDS].map((k) => (
          <button
            key={k ?? "all"}
            type="button"
            role="radio"
            aria-checked={(kind ?? null) === k}
            onClick={() => set("tur", k)}
            className={cn(
              "min-h-11 shrink-0 border-b-2 text-sm font-medium",
              (kind ?? null) === k
                ? "border-red-600 font-bold"
                : "border-transparent text-[var(--ink-soft)]",
            )}
          >
            {k ? NEWS_KIND_LABELS[k] : "Tümü"}
          </button>
        ))}
      </div>

      {news.isLoading ? (
        <LoadingList rows={4} />
      ) : news.error ? (
        <ErrorBox error={news.error} />
      ) : items.length === 0 ? (
        <p className="rule border border-dashed p-4 text-sm">Bu süzgeçle haber yok.</p>
      ) : (
        <ul aria-label="Haber akışı" className="grid grid-cols-2 gap-x-3 gap-y-4">
          {items.map((n, i) => (
            <Fragment key={n.id}>
              <NewsStory item={n} size={sizeOf(n, i)} clubs={byId} />
              {i === 2 && (
                <li className="col-span-2 empty:hidden">
                  <FeedHighlightCard
                    clubs={byId}
                    className="border-transparent bg-[var(--ink)] text-[var(--paper)] hover:bg-[var(--ink)]"
                  />
                </li>
              )}
            </Fragment>
          ))}
        </ul>
      )}

      {news.hasNextPage && (
        <Button
          variant="outline"
          className="rule h-11 bg-transparent text-[var(--ink)] hover:bg-black/5"
          disabled={news.isFetchingNextPage}
          onClick={() => void news.fetchNextPage()}
        >
          {news.isFetchingNextPage ? "Yükleniyor…" : "Daha eski haberler"}
        </Button>
      )}
      <p className="text-xs text-[var(--ink-soft)]">Spikerin yazıları yapay zekayla üretilir.</p>
    </div>
  );
}

/** İlk haber manşet, sonraki ikisi resimli, kalanı satır. Kulübü olmayan haberin resmi de yok. */
function sizeOf(item: NewsItem, index: number): StorySize {
  if (index === 0) return "lead";
  return index <= 2 && item.clubIds.length > 0 ? "photo" : "line";
}
