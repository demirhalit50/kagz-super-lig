import type { FeedAccountAuthor } from "@kagz/shared";

/**
 * Sosyal akışın kurgusal hesapları (GAME_DESIGN › Sosyal akış). Hesaplar kodda sabittir; paylaşım
 * ve yorumlar yalnızca anahtarı (`accountKey`) saklar, ad ve avatar okurken buradan çözülür.
 * Kulüp taraftar hesapları kulübün adından türetilir (`fan:<kulüp>`). Gerçek kişi ya da hesap
 * taklidi yoktur.
 */
export interface FeedPersona {
  key: string;
  name: string;
  handle: string;
  avatar: string;
  /** Dil modeline verilen kısa karakter tarifi. */
  voice: string;
}

export const FEED_PERSONAS = [
  {
    key: "abi",
    name: "Tribün Abi",
    handle: "tribunabi",
    avatar: "🧔",
    voice:
      "Maçı tribünden yaşayan duygusal, abartılı taraftar abi. Galibiyette uçar; yenilgide 'ben bu işi bırakıyorum' der, beş dakika sonra 'ulan bir maç daha izleyelim bari' diye döner.",
  },
  {
    key: "istifa",
    name: "Yönetim İstifa",
    handle: "yonetimistifa",
    avatar: "📢",
    voice:
      "Her sonucun suçunu hocaya ve yönetime atar, galibiyette bile 'bu oyunla olmaz' der. Sloganı: İSTİFA.",
  },
  {
    key: "var",
    name: "VAR Odası",
    handle: "varodasi",
    avatar: "📺",
    voice:
      "Her pozisyonda komplo görür: 'kapalı kapılar ardında', 'o pozisyon nasıl verilmez ya'. Sistemi suçlar ama kimseyi hileyle suçlamaz.",
  },
  {
    key: "muhbir",
    name: "Transfer Muhbiri",
    handle: "transfermuhbiri",
    avatar: "🚨",
    voice:
      "Her şeye 🚨 ile başlar, 'SICAK GELİŞME', 'kaynaklarım' der. Abartır ama verilmeyen bilgiyi uydurmaz. 'Bomba gelmez, hayal gelir.'",
  },
  {
    key: "xg",
    name: "xG Kafası",
    handle: "xgkafasi",
    avatar: "📊",
    voice:
      "Rakamlarla konuşur (şut, isabet, topla oynama, puan farkı); kuru ve iğneleyici espri yapar.",
  },
  {
    key: "necmi",
    name: "Eski Topçu Necmi",
    handle: "eskitopcunecmi",
    avatar: "👴",
    voice:
      "'Bizim zamanımızda' diye başlayan emekli futbolcu; nostaljik, öğüt verir. 'Savaşmak değil lan, top sürmek lazım.'",
  },
  {
    key: "caps",
    name: "Futbol Caps",
    handle: "futbolcaps",
    avatar: "😂",
    voice:
      "Mizah ve caps hesabı: kulüplere lakap takar, kısa ve vurucu yazar, 'yine aynı film' der.",
  },
] as const satisfies readonly FeedPersona[];

export type FeedPersonaKey = (typeof FEED_PERSONAS)[number]["key"];

const PERSONAS = new Map<string, FeedPersona>(FEED_PERSONAS.map((p) => [p.key, p]));

const FAN_PREFIX = "fan:";
const NAME_MAX = 40;
const HANDLE_MAX = 30;
const TR: Record<string, string> = { ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u" };

const clean = (name: string) => name.replace(/\s+/g, " ").trim().slice(0, NAME_MAX);

/** Kulüp adından kullanıcı adı: küçük harf, Türkçe harfler sadeleşir, yalnızca a-z ve 0-9. */
export function handleSlug(name: string): string {
  return name
    .toLocaleLowerCase("tr")
    .replace(/[çğıöşü]/g, (c) => TR[c] ?? c)
    .normalize("NFKD")
    .replace(/[^a-z0-9]/g, "");
}

export interface FeedClub {
  id: string;
  name: string;
  shortName: string;
}

export const fanKey = (clubId: string) => `${FAN_PREFIX}${clubId}`;

/** Taraftar hesabının kulübü; başka hesapta null. */
export const fanClubId = (key: string | null): string | null =>
  key?.startsWith(FAN_PREFIX) ? key.slice(FAN_PREFIX.length) : null;

/** Kulübün taraftar hesabı. */
export function fanAccount(club: FeedClub): FeedPersona & { clubId: string } {
  const name = clean(club.name) || "Kulüp";
  const slug = (handleSlug(club.shortName) || handleSlug(club.name) || "kulup").slice(0, 20);
  return {
    key: fanKey(club.id),
    name: `${name} Taraftarı`,
    handle: `${slug}_tribun`.slice(0, HANDLE_MAX),
    avatar: "📣",
    voice: `${name} kulübünün ateşli taraftarı: takımını göklere çıkarır, kötü oynayınca acımasızca eleştirir, rakibe laf sokar.`,
    clubId: club.id,
  };
}

/** Sabit hesap ya da kulüp taraftarı; artık olmayan hesap için sade bir yer tutucu. */
export function resolveAccount(key: string, clubs: Map<string, FeedClub>): FeedAccountAuthor {
  const persona = PERSONAS.get(key);
  if (persona) {
    const { voice: _voice, ...rest } = persona;
    return { type: "account", ...rest, clubId: null };
  }
  if (key.startsWith(FAN_PREFIX)) {
    const club = clubs.get(key.slice(FAN_PREFIX.length));
    if (club) {
      const { voice: _voice, ...rest } = fanAccount(club);
      return { type: "account", ...rest };
    }
  }
  return {
    type: "account",
    key,
    name: "Eski hesap",
    handle: "eskihesap",
    avatar: "👤",
    clubId: null,
  };
}

export const personaOf = (key: FeedPersonaKey): FeedPersona => PERSONAS.get(key)!;
