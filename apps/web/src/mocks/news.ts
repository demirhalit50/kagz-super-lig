/**
 * Mock haber akışı. Gerçekte metinleri yapay zeka spiker maç günü sonunda toplu yazar; burada
 * oynanan maçlardan sabit kalıplarla SAHTE metinler üretilir. Gizli değer (PO, GK) kullanılmaz.
 */
import { Rng } from "@kagz/engine";
import { NEWS_PAGE_SIZE, type NewsItem, type NewsPage, type NewsQuery } from "@kagz/shared";
import { clubs, fixtures, fixturesWithScores, playersByClub } from "./data";
import { pressNews } from "./press";
import { fakeNewsItems } from "./trolls";

const SPIKER = "Spiker Rıza";
const HOUR = 3_600_000;

const clubName = (id: string) => clubs.find((c) => c.id === id)?.name ?? "?";

const REPORT_WIN = [
  "{w}, {l} karşısında {s} kazandı. {l} savunması bu akşam izindeydi sanki.",
  "{w} sahadan {s} galip ayrıldı. {l} taraftarı maçın ortasında eve dönmeyi düşündü.",
  "{s}! {w} bildiğini okudu, {l} ise okumayı yeni öğreniyor.",
];
const REPORT_DRAW = [
  "{h} ile {a} {s} berabere kaldı. Doksan dakika, iki takım, sıfır cesaret.",
  "{h} – {a}: {s}. Kimse kazanmak istemedi, kimse de kaybetmedi; tam bir dostluk maçı.",
];
const RUMORS = [
  "Kulis bilgisi: {c} yönetimi açık artırmada sürpriz bir isme göz koymuş. Bütçe yeter mi, o ayrı konu.",
  "Duyduk ki {c} soyunma odasında {p} için yeni bir sözleşme konuşuluyor. Menajer şimdilik susuyor.",
  "{c} kulübünde {p} ayrılık sinyali veriyor iddiası. Spiker Rıza'ya göre bu dedikodu yarına kadar yaşar.",
];
const INTERVIEWS = [
  '{p} ({c}): "Hocamızın taktiğini tam anlamadık ama sahada elimizden geleni yaptık."',
  '{p} ({c}): "Formumuz yerinde, gelecek hafta herkes görecek."',
];

function fill(t: string, v: Record<string, string>) {
  return t.replace(/\{(\w)\}/g, (_, k: string) => v[k] ?? "");
}

function build(): NewsItem[] {
  const items: NewsItem[] = [];
  const played = fixturesWithScores().filter((f) => f.status === "played" && f.score);
  const first = fixtures[0];
  if (first) {
    items.push({
      id: "news-announcement-1",
      kind: "announcement",
      title: "Yeni sezon başladı",
      body: "Fikstür yayımlandı. Maç günleri salı ve cuma 21:00. Taktiklerinizi maç başlayana kadar kaydedin.",
      publishedAt: new Date(Date.parse(first.scheduledAt) - 3 * 24 * HOUR).toISOString(),
      author: "Lig yönetimi",
      source: "system",
      fixtureId: null,
      clubIds: [],
      playerIds: [],
    });
  }
  for (const f of played) {
    const rng = new Rng(`kagz-mock-news-${f.id}`);
    const { home, away } = f.score!;
    const s = `${home}-${away}`;
    const h = clubName(f.homeClubId);
    const a = clubName(f.awayClubId);
    const at = Date.parse(f.scheduledAt) + 2 * HOUR;
    const draw = home === away;
    const w = home > away ? h : a;
    const l = home > away ? a : h;
    items.push({
      id: `news-report-${f.id}`,
      kind: "matchReport",
      title: draw ? `${h} ${s} ${a}: puanlar paylaşıldı` : `${w}, ${l} karşısında güldü`,
      body: fill(rng.pick(draw ? REPORT_DRAW : REPORT_WIN), { h, a, w, l, s }),
      publishedAt: new Date(at).toISOString(),
      author: SPIKER,
      source: "ai",
      fixtureId: f.id,
      clubIds: [f.homeClubId, f.awayClubId],
      playerIds: [],
    });
  }
  // Her oynanan hafta için bir manşet, bir dedikodu ve bir röportaj.
  const rounds = [...new Set(played.map((f) => f.round))];
  for (const round of rounds) {
    const rng = new Rng(`kagz-mock-news-round-${round}`);
    const inRound = played.filter((f) => f.round === round);
    const at = Math.max(...inRound.map((f) => Date.parse(f.scheduledAt))) + 3 * HOUR;
    const big = inRound.reduce((b, f) =>
      Math.abs(f.score!.home - f.score!.away) > Math.abs(b.score!.home - b.score!.away) ? f : b,
    );
    const winner = big.score!.home >= big.score!.away ? big.homeClubId : big.awayClubId;
    items.push({
      id: `news-headline-${round}`,
      kind: "headline",
      title: `${round}. haftanın manşeti: ${clubName(winner)} fırtınası`,
      body: `Haftanın en farklı skoru ${clubName(big.homeClubId)} ${big.score!.home}-${big.score!.away} ${clubName(big.awayClubId)}. Spiker Rıza'nın yorumu: "Bu skor tabelaya değil, kriminal dosyasına yazılmalı."`,
      publishedAt: new Date(at).toISOString(),
      author: SPIKER,
      source: "ai",
      fixtureId: big.id,
      clubIds: [big.homeClubId, big.awayClubId],
      playerIds: [],
    });
    for (const [kind, templates, offset] of [
      ["transferRumor", RUMORS, 4],
      ["interview", INTERVIEWS, 5],
    ] as const) {
      const club = rng.pick(clubs);
      const squad = playersByClub.get(club.id) ?? [];
      if (squad.length === 0) continue;
      const player = rng.pick(squad);
      const p = `${player.firstName} ${player.lastName}`;
      items.push({
        id: `news-${kind}-${round}`,
        kind,
        title:
          kind === "interview"
            ? `${p}: "Gelecek hafta herkes görecek"`
            : `${club.name} kulislerinde hareketli saatler`,
        body: fill(rng.pick(templates), { c: club.name, p }),
        publishedAt: new Date(at + offset * HOUR).toISOString(),
        author: SPIKER,
        source: "ai",
        fixtureId: null,
        clubIds: [club.id],
        playerIds: [player.id],
      });
    }
  }
  // Bir büyük an: artış miktarı yazılmaz (GAME_DESIGN).
  const lastRound = rounds.at(-1);
  const moment = lastRound ? played.find((f) => f.round === lastRound) : undefined;
  const star = moment && (playersByClub.get(moment.homeClubId) ?? [])[9];
  if (moment && star) {
    items.push({
      id: `news-milestone-${star.id}`,
      kind: "milestone",
      title: `${star.firstName} ${star.lastName}: kariyerinde dönüm noktası`,
      body: `${clubName(moment.homeClubId)} formasıyla oynadığı maçtaki performansı ${star.firstName} ${star.lastName} için bir kırılma anı oldu. Bu andan sonra oyununda bir şeyler değişti.`,
      publishedAt: new Date(Date.parse(moment.scheduledAt) + 2.5 * HOUR).toISOString(),
      author: "Lig yönetimi",
      source: "system",
      fixtureId: moment.id,
      clubIds: [moment.homeClubId],
      playerIds: [star.id],
    });
  }
  items.push(...pressNews(), ...fakeNewsItems(), ...announcements);
  return items.sort((x, y) => y.publishedAt.localeCompare(x.publishedAt) || (x.id < y.id ? 1 : -1));
}

/** Admin duyuruları (GAME_DESIGN › Duyurular). */
const announcements: NewsItem[] = [];

export function addAnnouncement(title: string, body: string, at = new Date()): NewsItem {
  const item: NewsItem = {
    id: `announcement-${announcements.length + 1}`,
    kind: "announcement",
    title,
    body,
    publishedAt: at.toISOString(),
    author: "Lig yönetimi",
    source: "system",
    fixtureId: null,
    clubIds: [],
    playerIds: [],
  };
  announcements.push(item);
  return item;
}

/** Sistem manşeti (ör. gerçekleşen takas); duyurularla aynı listede tutulur. */
export function addHeadline(
  item: Pick<NewsItem, "title" | "body" | "clubIds" | "playerIds">,
  at = new Date(),
): NewsItem {
  const news: NewsItem = {
    id: `headline-${announcements.length + 1}`,
    kind: "headline",
    publishedAt: at.toISOString(),
    author: "Lig yönetimi",
    source: "system",
    fixtureId: null,
    ...item,
  };
  announcements.push(news);
  return news;
}

export function resetAnnouncements() {
  announcements.length = 0;
}

export function listNews(q: NewsQuery): NewsPage {
  const all = build().filter(
    (n) =>
      (!q.clubId || n.clubIds.includes(q.clubId)) &&
      (!q.kind || n.kind === q.kind) &&
      (!q.fixtureId || n.fixtureId === q.fixtureId),
  );
  const start = q.cursor ? all.findIndex((n) => n.id === q.cursor) + 1 : 0;
  const items = all.slice(start, start + NEWS_PAGE_SIZE);
  const more = start + NEWS_PAGE_SIZE < all.length;
  return { items, nextCursor: more ? items.at(-1)!.id : null };
}
