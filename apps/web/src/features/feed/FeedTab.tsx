import { FEED_POST_KIND_LABELS, FEED_POST_KINDS, type FeedPostKind } from "@kagz/shared";
import { useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { useClubs, useFeed, useMe } from "@/hooks/queries";
import { cn } from "@/lib/utils";
import { ErrorBox, LoadingList } from "@/pages/common";
import { FeedPostCard } from "./FeedPostCard";

const isKind = (v: string | null): v is FeedPostKind =>
  !!v && (FEED_POST_KINDS as readonly string[]).includes(v);

/**
 * Haberler › Sosyal (GAME_DESIGN › Sosyal akış): kurgusal hesapların paylaşımları, beğeni ve
 * yorumlar. Tür ve "Kulübüm" süzgeci adreste tutulur (`?sekme=sosyal&tur=…&kulubum=1`).
 */
export function FeedTab() {
  const [params, setParams] = useSearchParams();
  const me = useMe();
  const user = me.data?.user;
  const ownClubId = user?.clubId ?? undefined;
  const kindParam = params.get("tur");
  const kind = isKind(kindParam) ? kindParam : undefined;
  const mine = params.get("kulubum") === "1" && !!ownClubId;
  const feed = useFeed({ kind, clubId: mine ? ownClubId : undefined });
  const clubsQuery = useClubs();
  const clubs = useMemo(
    () => new Map((clubsQuery.data ?? []).map((c) => [c.id, c])),
    [clubsQuery.data],
  );
  const items = feed.data?.pages.flatMap((p) => p.items) ?? [];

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
          aria-label="Paylaşım türü"
          className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 [scrollbar-width:none] md:mx-0 md:flex-wrap md:px-0"
        >
          {[null, ...FEED_POST_KINDS].map((k) => (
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
              {k ? FEED_POST_KIND_LABELS[k] : "Tümü"}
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

      {feed.isLoading ? (
        <LoadingList rows={4} />
      ) : feed.error ? (
        <ErrorBox error={feed.error} />
      ) : items.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border p-4 text-sm text-muted">
          Henüz paylaşım yok. Maçlar oynandıkça hesaplar yazmaya başlar.
        </p>
      ) : (
        <ul aria-label="Sosyal akış" className="flex flex-col gap-2">
          {items.map((p) => (
            <li key={p.id}>
              <FeedPostCard post={p} clubs={clubs} isAdmin={user?.role === "admin"} />
            </li>
          ))}
        </ul>
      )}

      {feed.hasNextPage && (
        <Button
          variant="outline"
          className="h-11"
          disabled={feed.isFetchingNextPage}
          onClick={() => void feed.fetchNextPage()}
        >
          {feed.isFetchingNextPage ? "Yükleniyor…" : "Daha eski paylaşımlar"}
        </Button>
      )}
      <p className="text-xs text-muted">
        Hesaplar kurgusaldır; paylaşımlarını ve ilk yorumlarını yapay zeka yazar. Yorumlar herkese
        açıktır, kurala aykırı olanı admin kaldırır.
      </p>
    </div>
  );
}
