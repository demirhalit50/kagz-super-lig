import {
  ATTRIBUTE_LABELS,
  BOT_STRENGTH_LABELS,
  PERSONALITY_LABELS,
  POSITION_LABELS,
  type AuditEntry,
} from "@kagz/shared";

/** Bilinen işlemlerin Türkçe adı. Bilinmeyen işlem makine adıyla gösterilir. */
export const ACTION_LABELS: Record<string, string> = {
  seed: "Başlangıç verisi yüklendi",
  "season.start": "Sezon başlatıldı",
  "season.restart": "Lig yeniden başlatıldı",
  "league.reset": "Lig sıfırlandı",
  "season.cancel": "Lig iptal edildi",
  "auction.open": "Transfer dönemi açıldı",
  "auction.close": "Transfer dönemi kapandı",
  "auction.topUp": "Transfer havuzu mevki sayısına tamamlandı",
  "fixture.generate": "Fikstür üretildi",
  "fixture.postpone": "Maçın saati değişti",
  "fixture.cancel": "Maç iptal edildi",
  "match.replay": "Maç yeniden oynatıldı",
  "matchday.run": "Maç günü çalıştırıldı",
  "matchday.speed": "Maç günü hızı değişti",
  "tournament.speed": "Salı Turnuvası hızı değişti",
  "settings.update": "Ayar değiştirildi",
  "invite.create": "Davet bağlantısı üretildi",
  "club.assign": "Kulüp sahibine verildi",
  "secret.view": "Gizli değerler görüntülendi",
  "player.update": "Oyuncu verisi düzeltildi",
  "club.update": "Kulüp verisi düzeltildi",
  "club.release": "Kulüp bota devredildi",
  "club.delete": "Bot takım çöp kutusuna taşındı",
  "club.restore": "Takım çöp kutusundan geri alındı",
  "news.announce": "Duyuru yayımlandı",
  "bugReport.done": "Hata bildirimi güncellendi",
  "group_invite.create": "Grup davet bağlantısı oluşturuldu",
  "group_invite.revoke": "Grup davet bağlantısı iptal edildi",
  "group_invite.join": "Grup bağlantısıyla üye oldu",
  "user.role": "Kullanıcının rolü değişti",
  "club.create": "Bot takım oluşturuldu",
  "club.found": "Menajer kulübünü kurdu",
  "club.crest": "Kulüp armasını değiştirdi",
  "club.crest.remove": "Admin kulüp armasını kaldırdı",
  "club.song": "Kulüp marşını ya da gol müziğini değiştirdi",
  "club.song.remove": "Admin yüklenen marşı ya da gol müziğini kaldırdı",
  "club.kits": "Kulüp formalarını değiştirdi",
  "club.kit.image": "Forma görseli yükledi",
  "club.kit.image.remove": "Forma görseli kaldırıldı",
  "club.mascot": "Kulüp maskotunu değiştirdi",
  "club.mascot.remove": "Admin kulüp maskotunu kaldırdı",
  "club.identity": "Kulüp kimliği değişti",
  "club.slogan": "Kulüp sloganını değiştirdi",
  "club.slogan.remove": "Admin kulüp sloganını kaldırdı",
  "club.budget": "Kulüp bütçesi düzeltildi",
  "voice.kick": "Ses odasından çıkarıldı",
  "voice.stopShare": "Ekran paylaşımı durduruldu",
  "commentator.update": "Spiker ayarları değiştirildi",
};

/** İşlemin Türkçe adı; adminin erken kapattığı dönem (`after.early`) ayrıca belirtilir. */
export const actionLabel = (action: string, after?: unknown) =>
  action === "auction.close" && (after as { early?: unknown } | null)?.early === true
    ? "Transfer dönemi erken kapatıldı"
    : (ACTION_LABELS[action] ?? action);

/** Bilinen alan adlarının Türkçesi; bilinmeyen alan olduğu gibi gösterilir. */
const FIELD_LABELS: Record<string, string> = {
  fixtures: "Maç",
  rounds: "Hafta",
  season: "Sezon",
  clubs: "Kulüp",
  players: "Oyuncu",
  kind: "Tür",
  side: "Yüz",
  scheduledAt: "Saat",
  reason: "Gerekçe",
  score: "Skor",
  seedHash: "Seed hash",
  player: "Oyuncu",
  firstName: "Ad",
  lastName: "Soyad",
  age: "Yaş",
  position: "Mevki",
  shirtNumber: "Forma no",
  club: "Kulüp",
  name: "Ad",
  userId: "Kullanıcı",
  owner: "Sahibi",
  role: "Rol",
  minutes: "Süre (dk)",
  shortName: "Kısaltma",
  primaryColor: "Ana renk",
  secondaryColor: "İkinci renk",
  stadiumName: "Stadyum",
  personality: "Karakter",
  currentAbility: "MY",
  startingElevenAbility: "İlk 11 ort. MY",
  joinsSeason: "Katılacağı sezon",
  ...ATTRIBUTE_LABELS,
};
const VALUE_LABELS: Record<string, Record<string, string>> = {
  kind: {
    new: "yeni hesap",
    reset: "şifre yenileme",
    home: "iç saha forması",
    away: "deplasman forması",
  },
  side: { front: "ön yüz", back: "arka yüz" },
  role: { guest: "misafir", player: "menajer" },
  position: POSITION_LABELS,
  personality: PERSONALITY_LABELS,
  strength: BOT_STRENGTH_LABELS,
};

export interface AuditChange {
  /** Değişen alan; tek `value` alanlı kayıtlarda null. */
  field: string | null;
  before: string | null;
  after: string | null;
}

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
const dateTime = new Intl.DateTimeFormat("tr-TR", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Istanbul",
});

function show(v: unknown, field?: string): string | null {
  if (v === undefined || v === null) return null;
  if (typeof v === "string" && field && VALUE_LABELS[field]?.[v]) return VALUE_LABELS[field][v];
  if (typeof v === "string") return ISO.test(v) ? dateTime.format(new Date(v)) : v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  return JSON.stringify(v);
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);

/**
 * Önceki/sonraki değerleri satırlara çevirir. İkisi de nesneyse anahtar anahtar karşılaştırır
 * (yalnızca değişenler; yeni kayıtta hepsi). `{ value }` biçimi tek satır olur.
 */
export function auditChanges(entry: Pick<AuditEntry, "before" | "after">): AuditChange[] {
  const { before, after } = entry;
  if ((before === null || isRecord(before)) && (after === null || isRecord(after))) {
    const b = before ?? {};
    const a = after ?? {};
    const keys = [...new Set([...Object.keys(b), ...Object.keys(a)])];
    return keys
      .filter((k) => JSON.stringify(b[k]) !== JSON.stringify(a[k]))
      .map((k) => ({
        field: k === "value" && keys.length === 1 ? null : (FIELD_LABELS[k] ?? k),
        before: show(b[k], k),
        after: show(a[k], k),
      }));
  }
  return [{ field: null, before: show(before), after: show(after) }];
}

const dayFormat = new Intl.DateTimeFormat("tr-TR", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "Europe/Istanbul",
});
const timeFormat = new Intl.DateTimeFormat("tr-TR", {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Istanbul",
});

export const formatAuditDay = (iso: string) => dayFormat.format(new Date(iso));
export const formatAuditTime = (iso: string) => timeFormat.format(new Date(iso));

/** Kayıtları gün başlıklarına göre gruplar (sıra korunur). */
export function groupByDay(entries: AuditEntry[]): { day: string; entries: AuditEntry[] }[] {
  const out: { day: string; entries: AuditEntry[] }[] = [];
  for (const e of entries) {
    const day = formatAuditDay(e.createdAt);
    const last = out.at(-1);
    if (last?.day === day) last.entries.push(e);
    else out.push({ day, entries: [e] });
  }
  return out;
}
