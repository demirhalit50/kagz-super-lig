import { INBOX_TOPIC_LABELS, type InboxMessage } from "@kagz/shared";
import { ChevronRight, Mail } from "lucide-react";
import { Link } from "react-router-dom";
import { useInboxUnread, useMarkInboxRead } from "@/hooks/queries";
import { formatKickoff } from "@/lib/format";
import { cn } from "@/lib/utils";

/** Üst menüdeki zarf: okunmamış mesaj sayısıyla (GAME_DESIGN › Teknik notlar › Mesaj kutusu). */
export function InboxHeaderLink() {
  const unread = useInboxUnread().data?.unread ?? 0;
  const label = unread > 0 ? `Mesajlar (${unread} okunmamış)` : "Mesajlar";
  return (
    <Link
      to="/inbox"
      aria-label={label}
      title={label}
      className="relative flex size-11 items-center justify-center rounded-md text-muted hover:bg-surface-2 hover:text-foreground"
    >
      <Mail className="size-5" />
      {unread > 0 && (
        <span
          aria-hidden
          className="absolute top-1.5 right-1 min-w-4 rounded-full bg-home px-1 text-center text-[10px] leading-4 font-semibold text-white tabular-nums"
        >
          {unread > 99 ? "99+" : unread}
        </span>
      )}
    </Link>
  );
}

/** Tek mesaj: dokununca okundu olur; ilgili sayfa varsa oraya gider. */
export function InboxItem({ message }: { message: InboxMessage }) {
  const mark = useMarkInboxRead();
  const onOpen = () => {
    if (!message.read) mark.mutate([message.id]);
  };
  const content = (
    <>
      <span className="flex items-center gap-2 text-xs text-muted">
        {!message.read && (
          <span aria-label="Okunmadı" className="size-2 shrink-0 rounded-full bg-home" />
        )}
        <span className="font-semibold">{INBOX_TOPIC_LABELS[message.topic]}</span>
        <span>·</span>
        <time dateTime={message.createdAt}>{formatKickoff(message.createdAt)}</time>
      </span>
      <span className={cn("text-sm", !message.read && "font-semibold")}>{message.title}</span>
      <span className="text-sm text-muted">{message.body}</span>
    </>
  );
  const box = cn(
    "flex min-h-11 w-full flex-col gap-1 rounded-lg border border-border p-3 text-left",
    message.read ? "bg-background" : "bg-surface",
  );
  return (
    <li>
      {message.path ? (
        <Link to={message.path} onClick={onOpen} className={cn(box, "relative pr-9")}>
          {content}
          <ChevronRight
            aria-hidden
            className="absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted"
          />
        </Link>
      ) : (
        <button type="button" onClick={onOpen} className={box}>
          {content}
        </button>
      )}
    </li>
  );
}
