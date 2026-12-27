import {
  ApiRequestError,
  FEED_POST_KIND_LABELS,
  FEED_POST_KINDS,
  type Club,
  type FeedPostKind,
} from "@kagz/shared";
import { ArrowLeft } from "lucide-react";
import { useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { Button } from "@/components/ui/button";
import { useClubs, useFeed, useFeedPost, useGoalOfWeek, useMe } from "@/hooks/queries";
import { HardestShotCard } from "@/features/goal-of-week/HardestShotCard";
import { cn } from "@/lib/utils";
import { ErrorBox, LoadingList } from "@/pages/common";
import { FeedPostCard } from "./FeedPostCard";

const isKind = (v: string | null): v is FeedPostKind =>
  !!v && (FEED_POST_KINDS as readonly string[]).includes(v);

/**
 * Bağlantıyla açılan tek paylaşım (bildirim, mesaj ya da ana sayfa kartı; `?paylasim=<kimlik>`):
 * yorumları açık gelir. Paylaşım kaldırıldıysa kısa bir not.
 */
function FocusedPost({
  postId,
  clubs,
  isAdmin,
  onClose,
}: {
  postId: string;
  clubs: Map<string, Club>;
  isAdmin: boolean;
  onClose: () => void;
}) {
  const post = useFeedPost(postId, true);
  const gone =
    post.error instanceof ApiRequestError &&
    (post.error.status === 404 || post.error.status === 400);
  return (
    <div className="flex flex-col gap-3">
      <Button variant="ghost" className="h-11 self-start px-2 text-home" onClick={onClose}>
        <ArrowLeft className="size-4" aria-hidden /> Tüm paylaşımlar
      </Button>
      {post.isLoading ? (
        <LoadingList rows={2} />
      ) : gone ? (
        <p className="rounded-lg border border-dashed border-border p-4 text-sm text-muted">
          Bu paylaşım kaldırılmış.
        </p>
      ) : post.data ? (
        <FeedPostCard post={post.data} clubs={clubs} isAdmin={isAdmin} defaultOpen />
      ) : (
        <ErrorBox error={post.error} />
      )}
    </div>
  );
}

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
  const gotw = useGoalOfWeek();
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

  const [query, setQuery] = useState("");
  const [popular, setPopular] = useState(false);
  const term = query.trim().toLocaleLowerCase("tr-TR");
  const shown = items.filter((p) =>
    [p.text, p.author.name].some((value) => value.toLocaleLowerCase("tr-TR").includes(term)),
  );
  if (popular) shown.sort((a, b) => b.commentCount - a.commentCount || b.likeCount - a.likeCount);
  const focused = params.get("paylasim");
  if (focused) {
    return (
      <FocusedPost
        key={focused}
        postId={focused}
        clubs={clubs}
        isAdmin={user?.role === "admin"}
        onClose={() => set("paylasim", null)}
      />
    );
  }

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

      {!kind && !mine && <HardestShotCard shot={gotw.data?.hardestShot} clubs={clubs} />}

      {items.length > 0 && (
        <div className="rounded-xl border border-border bg-gradient-to-br from-home/10 to-surface p-3">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-1">
            <strong>Lig gündemi</strong>
            <span className="text-xs text-muted" aria-live="polite">
              Yüklenen {items.length} gönderiden {shown.length} sonuç
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            <input
              type="search"
              aria-label="Gönderi veya hesap ara"
              placeholder="Gönderi veya hesap ara"
              className="min-h-11 min-w-0 flex-1 rounded-lg border border-border bg-surface px-3 text-sm"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <button
              type="button"
              className="min-h-11 rounded-lg border border-border px-3 text-sm aria-pressed:bg-home/20"
              aria-pressed={popular}
              onClick={() => setPopular(!popular)}
            >
              En çok konuşulan
            </button>
          </div>
          {!shown.length && (
            <button className="mt-2 text-sm text-home" onClick={() => setQuery("")}>
              Eşleşme yok · Aramayı temizle
            </button>
          )}
        </div>
      )}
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
          {shown.map((p) => (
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
