import { NEWS_KIND_LABELS, NEWS_KINDS, type NewsKind } from "@kagz/shared";
import { Link, useSearchParams } from "react-router";
import { Goal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FeedTab } from "@/features/feed/FeedTab";
import { NewsCard } from "@/features/news/NewsCard";
import { useMe, useNews } from "@/hooks/queries";
import { cn } from "@/lib/utils";
import { ErrorBox, LoadingList, PageTitle } from "./common";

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
    <div className="flex flex-col gap-4">
      <PageTitle
        action={
          <Link
            to="/goal-of-week"
            className="inline-flex min-h-11 items-center gap-1 rounded-md border border-border px-3 text-sm hover:bg-surface-2"
          >
            <Goal className="size-4" aria-hidden /> Haftanın golü
          </Link>
        }
      >
        Haberler
      </PageTitle>
      <div role="tablist" aria-label="Haberler" className="flex gap-1 rounded-lg bg-surface-2 p-1">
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
              "min-h-11 flex-1 rounded-md px-3 text-sm font-medium",
              tab === k ? "bg-background shadow-sm" : "text-muted",
            )}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === "social" ? <FeedTab /> : <NewsTab />}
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
  const items = news.data?.pages.flatMap((p) => p.items) ?? [];

  const set = (key: string, value: string | null) => {
    const next = new URLSearchParams(params);
    if (value === null) next.delete(key);
    else next.set(key, value);
    setParams(next, { replace: true });
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <div
          role="radiogroup"
          aria-label="Haber türü"
          className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 [scrollbar-width:none] md:mx-0 md:flex-wrap md:px-0"
        >
          {[null, ...NEWS_KINDS].map((k) => (
            <button
              key={k ?? "all"}
              type="button"
              role="radio"
              aria-checked={(kind ?? null) === k}
              onClick={() => set("tur", k)}
              className={cn(
                "min-h-11 shrink-0 rounded-full border px-3 text-sm",
                (kind ?? null) === k
                  ? "border-home bg-home/15 text-home"
                  : "border-border hover:bg-surface-2",
              )}
            >
              {k ? NEWS_KIND_LABELS[k] : "Tümü"}
            </button>
          ))}
        </div>
        {ownClubId && (
          <label className="flex min-h-11 items-center gap-2 self-start text-sm">
            <input
              type="checkbox"
              className="size-5 accent-[var(--color-home)]"
              checked={mine}
              onChange={(e) => set("kulubum", e.target.checked ? "1" : null)}
            />
            Yalnızca kulübümle ilgili
          </label>
        )}
      </div>

      {news.isLoading ? (
        <LoadingList rows={4} />
      ) : news.error ? (
        <ErrorBox error={news.error} />
      ) : items.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border p-4 text-sm text-muted">
          Bu süzgeçle haber yok.
        </p>
      ) : (
        <ul aria-label="Haber akışı" className="flex flex-col gap-2">
          {items.map((n) => (
            <li key={n.id}>
              <NewsCard item={n} />
            </li>
          ))}
        </ul>
      )}

      {news.hasNextPage && (
        <Button
          variant="outline"
          className="h-11"
          disabled={news.isFetchingNextPage}
          onClick={() => void news.fetchNextPage()}
        >
          {news.isFetchingNextPage ? "Yükleniyor…" : "Daha eski haberler"}
        </Button>
      )}
      <p className="text-xs text-muted">
        Spikerin yazıları yapay zekayla üretilir; maç günü sonunda toplu yayımlanır.
      </p>
    </div>
  );
}
