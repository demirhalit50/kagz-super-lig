import { INBOX_TOPIC_LABELS, TROLL_REPLY_MAX, type InboxMessage } from "@kagz/shared";
import { ChevronRight, Mail, Reply, Trash2 } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { useDeleteInbox, useInboxUnread, useMarkInboxRead, useReplyInbox } from "@/hooks/queries";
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
          className="absolute top-1.5 right-1 min-w-4 rounded-full bg-home px-1 text-center text-[10px] leading-4 font-semibold text-background tabular-nums"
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
  const remove = useDeleteInbox();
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
      <div className="flex items-stretch gap-1">
        <div className="min-w-0 flex-1">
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
        </div>
        <button
          type="button"
          aria-label={`Sil: ${message.title}`}
          title="Sil"
          disabled={remove.isPending}
          onClick={() => remove.mutate({ ids: [message.id] })}
          className="flex w-11 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-surface-2 hover:text-danger"
        >
          <Trash2 className="size-4" aria-hidden />
        </button>
      </div>
      {message.topic === "troll" && <TrollReply message={message} />}
    </li>
  );
}

/**
 * Troll botun mesajına cevap (GAME_DESIGN › Yapay zeka spiker › Troll bot): bir kez yazılır; bot
 * cevabı bazen haber akışında "Troll köşesi"nde alıntılar.
 */
function TrollReply({ message }: { message: InboxMessage }) {
  const reply = useReplyInbox();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  if (message.reply) {
    return (
      <p className="mt-1 ml-4 rounded-lg border-l-2 border-home bg-surface-2 p-2 text-sm">
        <span className="text-xs text-muted">Cevabın: </span>
        {message.reply}
      </p>
    );
  }
  if (!message.replyable) return null;
  if (!open) {
    return (
      <Button type="button" variant="outline" className="mt-1 ml-4" onClick={() => setOpen(true)}>
        <Reply /> Cevap yaz
      </Button>
    );
  }
  const trimmed = text.trim();
  return (
    <form
      className="mt-1 ml-4 flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (trimmed) reply.mutate({ id: message.id, text: trimmed });
      }}
    >
      <label className="flex flex-col gap-1 text-sm">
        Cevabın
        <textarea
          className="flex min-h-24 w-full rounded-md border border-border bg-background px-3 py-2 text-base text-foreground"
          value={text}
          maxLength={TROLL_REPLY_MAX}
          onChange={(e) => setText(e.target.value)}
          placeholder="Ağzının payını ver…"
        />
      </label>
      <p className="text-xs text-muted">
        Bir kez cevap yazabilirsin. Cevabın haber akışında alıntılanıp trollenebilir.
      </p>
      {reply.error && (
        <p role="alert" className="text-sm text-danger">
          {reply.error.message}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" disabled={!trimmed || reply.isPending}>
          {reply.isPending ? "Gönderiliyor…" : "Gönder"}
        </Button>
        <Button type="button" variant="outline" onClick={() => setOpen(false)}>
          Vazgeç
        </Button>
      </div>
    </form>
  );
}
