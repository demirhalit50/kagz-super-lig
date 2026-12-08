import { INBOX_LIMIT, type Inbox, type InboxMessage } from "@kagz/shared";

/**
 * Mock mesaj kutusu (gerçekte sunucu; GAME_DESIGN › Teknik notlar › Mesaj kutusu). Kulübü olan
 * kullanıcıya birkaç örnek mesaj konur; biri troll botun cevap yazılabilen mesajıdır.
 */
const boxes = new Map<string, InboxMessage[]>();
let nextId = 1;

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

function seed(): InboxMessage[] {
  const make = (m: Omit<InboxMessage, "id">): InboxMessage => ({ ...m, id: String(nextId++) });
  return [
    make({
      topic: "troll",
      title: "Yine mi yenildin be koçum?",
      body: "Üç maçtır gol atamıyorsun, forvetin sahada mı tribünde mi belli değil. Taktiği kim kurdu, kahveci mi?",
      path: null,
      createdAt: ago(10),
      read: false,
      replyable: true,
      reply: null,
    }),
    make({
      topic: "training",
      title: "Antrenman raporu: 3 oyuncu gelişti",
      body: "Emre Kaya (MY +1), Can Demir (2 özellik), Ali Yılmaz (1 özellik).",
      path: "/training",
      createdAt: ago(30),
      read: false,
    }),
    make({
      topic: "friendly",
      title: "Boğaz FK dostluk maçı teklif etti",
      body: "Maç saati: cumartesi 20:00. Teklif cuma 20:00'ye kadar geçerli.",
      path: "/friendlies",
      createdAt: ago(120),
      read: false,
    }),
    make({
      topic: "squad",
      title: "Mert Aydın takımına katıldı",
      body: "Açık artırmayı 1.250.000 € teklifle kazandın. Sözleşmesi 2 sezon.",
      path: "/club",
      createdAt: ago(60 * 26),
      read: true,
    }),
  ];
}

function boxOf(userId: string): InboxMessage[] {
  let box = boxes.get(userId);
  if (!box) {
    box = seed();
    boxes.set(userId, box);
  }
  return box;
}

export function mockInbox(userId: string): Inbox {
  const box = boxOf(userId);
  return {
    messages: [...box].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, INBOX_LIMIT),
    unread: box.filter((m) => !m.read).length,
  };
}

export function markMockInboxRead(userId: string, ids?: readonly string[]): Inbox {
  for (const m of boxOf(userId)) if (!ids || ids.includes(m.id)) m.read = true;
  return mockInbox(userId);
}

/** Mesaj sil: seçilenler ya da okunmuşların hepsi. */
export function deleteMockInbox(userId: string, ids: readonly string[] | undefined): Inbox {
  const box = boxOf(userId);
  boxes.set(
    userId,
    box.filter((m) => (ids ? !ids.includes(m.id) : !m.read)),
  );
  return mockInbox(userId);
}

/** Troll mesajına bir kez cevap; mesaj yoksa ya da cevaplanamıyorsa hata türü. */
export function replyMockInbox(
  userId: string,
  id: string,
  text: string,
): Inbox | "not_found" | "closed" {
  const message = boxOf(userId).find((m) => m.id === id && m.topic === "troll");
  if (!message) return "not_found";
  if (!message.replyable) return "closed";
  message.reply = text;
  message.replyable = false;
  message.read = true;
  return mockInbox(userId);
}

/** Testler için: kutuya mesaj ekler. */
export function addMockInboxMessage(userId: string, m: Omit<InboxMessage, "id">): InboxMessage {
  const message = { ...m, id: String(nextId++) };
  boxOf(userId).push(message);
  return message;
}

export function resetInbox() {
  boxes.clear();
}
