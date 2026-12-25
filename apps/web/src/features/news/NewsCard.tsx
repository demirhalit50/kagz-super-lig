import { NEWS_KIND_LABELS, type NewsItem, type NewsKind } from "@kagz/shared";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

const KIND_TONE: Record<NewsKind, string> = {
  matchReport: "border-home/50 text-home",
  headline: "border-away/50 text-away",
  transferRumor: "border-warning/50 text-warning",
  interview: "border-border text-foreground",
  milestone: "border-success/50 text-success",
  announcement: "border-border text-muted",
  trollReply: "border-danger/50 text-danger",
  seal: "border-border text-muted",
  matchFixing: "border-danger bg-danger/10 text-danger",
};

/** "3 sa önce", "dün", yoksa tarih. */
export function relativeTime(iso: string, now = Date.now()): string {
  const diff = now - Date.parse(iso);
  const min = Math.round(diff / 60_000);
  if (diff < 0) return new Date(iso).toLocaleDateString("tr-TR", { day: "numeric", month: "long" });
  if (min < 1) return "az önce";
  if (min < 60) return `${min} dk önce`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} sa önce`;
  if (h < 48) return "dün";
  return new Date(iso).toLocaleDateString("tr-TR", { day: "numeric", month: "long" });
}

/** Ana sayfadaki haber satırı: tür, zaman ve başlık. Gazetedeki haber `NewsStory`'dir. */
export function NewsCard({ item }: { item: NewsItem }) {
  return (
    <article
      aria-label={item.title}
      className="flex flex-col gap-1.5 rounded-lg border border-border bg-surface p-3"
    >
      <div className="flex items-center gap-2 text-xs text-muted">
        <Badge variant="outline" className={KIND_TONE[item.kind]}>
          {NEWS_KIND_LABELS[item.kind]}
        </Badge>
        <time dateTime={item.publishedAt}>{relativeTime(item.publishedAt)}</time>
      </div>
      {item.fake && (
        <p
          role="note"
          className="-rotate-1 self-start rounded border-2 border-danger px-2 py-0.5 font-display text-sm font-bold tracking-wide text-danger uppercase"
        >
          Yalan haber{item.fake.authorName ? `, ${item.fake.authorName} yaptırdı` : " (anonim)"}
        </p>
      )}
      <h3
        className={cn("text-sm leading-snug font-semibold", item.fake && "line-through opacity-70")}
      >
        {item.title}
      </h3>
    </article>
  );
}
