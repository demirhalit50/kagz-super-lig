import { INBOX_TOPIC_LABELS } from "@kagz/shared";
import { useState } from "react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { ConfirmSheet } from "@/components/ui/sheet";
import { InboxItem } from "@/features/inbox/InboxUi";
import { useDeleteInbox, useInbox, useMarkInboxRead } from "@/hooks/queries";
import { ErrorBox, LoadingList, PageTitle } from "./common";

/**
 * Mesaj kutusu (GAME_DESIGN › Teknik notlar › Mesaj kutusu): kadro hareketleri, antrenman raporu,
 * takas ve dostluk teklifleri, transfer hatırlatmaları, maç raporları ve duyurular. Aynı mesajlar
 * e-postayla da gelir; hangilerinin e-postayla geleceği Hesabım'dan seçilir.
 */
export function InboxPage() {
  const inbox = useInbox();
  const markAll = useMarkInboxRead();
  const remove = useDeleteInbox();
  const [confirming, setConfirming] = useState(false);
  const [onlyUnread, setOnlyUnread] = useState(false);
  const [topic, setTopic] = useState("");
  const [search, setSearch] = useState("");
  const messages = inbox.data?.messages ?? [];
  const topics = [...new Set(messages.map((m) => m.topic))];
  const filtered = messages.filter(
    (m) =>
      (!onlyUnread || !m.read) &&
      (!topic || topic === m.topic) &&
      (m.title + " " + m.body)
        .toLocaleLowerCase("tr")
        .includes(search.trim().toLocaleLowerCase("tr")),
  );
  const unread = inbox.data?.unread ?? 0;
  const readCount = (inbox.data?.messages ?? []).filter((m) => m.read).length;

  return (
    <div className="manager-inbox flex flex-col gap-4">
      <PageTitle
        action={
          unread > 0 ? (
            <Button
              type="button"
              variant="outline"
              disabled={markAll.isPending}
              onClick={() => markAll.mutate(undefined)}
            >
              Hepsini okundu yap
            </Button>
          ) : undefined
        }
      >
        Mesajlar
      </PageTitle>
      <p className="-mt-2 text-sm text-muted">
        {unread > 0 ? `${unread} okunmamış mesaj. ` : ""}
        Mesajlar (troll botunkiler hariç) e-postayla da gelir;{" "}
        <Link to="/profile" className="text-home underline-offset-2 hover:underline">
          Hesabım
        </Link>{" "}
        sayfasından türüne göre kapatabilirsin. Eski mesajlar bir süre sonra kendiliğinden silinir.
      </p>
      {readCount > 0 && (
        <Button
          type="button"
          variant="outline"
          className="self-start"
          disabled={remove.isPending}
          onClick={() => setConfirming(true)}
        >
          Okunanları sil
        </Button>
      )}
      {confirming && (
        <ConfirmSheet
          title="Okunan mesajlar silinsin mi?"
          description={`Okunmuş ${readCount} mesaj silinir. Geri alınamaz.`}
          confirmLabel="Sil"
          danger
          onClose={() => setConfirming(false)}
          onConfirm={() => {
            setConfirming(false);
            remove.mutate({ read: true });
          }}
        />
      )}
      <div className="manager-filters">
        <input
          type="search"
          aria-label="Mesajlarda ara"
          placeholder="Mesajlarda ara"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select aria-label="Mesaj konusu" value={topic} onChange={(e) => setTopic(e.target.value)}>
          <option value="">Tüm konular</option>
          {topics.map((t) => (
            <option key={t} value={t}>
              {INBOX_TOPIC_LABELS[t]}
            </option>
          ))}
          {topic && !topics.some((t) => t === topic) && <option value={topic}>Konu boş</option>}
        </select>
        <button type="button" aria-pressed={onlyUnread} onClick={() => setOnlyUnread(!onlyUnread)}>
          Okunmamış ({unread})
        </button>
      </div>
      {inbox.isLoading ? (
        <LoadingList rows={4} />
      ) : inbox.error || !inbox.data ? (
        <ErrorBox error={inbox.error} />
      ) : inbox.data.messages.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted">Henüz mesajın yok.</p>
      ) : (
        <ul className="flex flex-col gap-2" aria-label="Mesajlar">
          {!filtered.length && <li role="status">Bu filtrelerle eşleşen mesaj yok.</li>}
          {filtered.map((m) => (
            <InboxItem key={m.id} message={m} />
          ))}
        </ul>
      )}
    </div>
  );
}
