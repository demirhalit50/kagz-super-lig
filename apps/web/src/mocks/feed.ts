/**
 * Mock sosyal akış (GAME_DESIGN › Sosyal akış). Gerçekte paylaşımları ve ilk yorumları yapay zeka
 * kurgusal hesaplar adına yazar; burada oynanan maçlardan sabit kalıplarla SAHTE metinler üretilir.
 * Beğeni ve üye yorumları bellekte tutulur (`resetFeed`).
 */
import { Rng } from "@kagz/engine";
import {
  FEED_COMMENTS_MAX,
  FEED_PAGE_SIZE,
  FEED_PREVIEW_COMMENTS,
  type FeedAccountAuthor,
  type FeedComment,
  type FeedHighlight,
  type FeedPage,
  type FeedPost,
  type FeedPostKind,
  type FeedQuery,
  type User,
} from "@kagz/shared";
import { clubs, fixturesWithScores, mockUser } from "./data";

const HOUR = 3_600_000;

type Persona = Omit<FeedAccountAuthor, "type" | "clubId">;
const P = {
  abi: { key: "abi", name: "Tribün Abi", handle: "tribunabi", avatar: "🧔" },
  istifa: { key: "istifa", name: "Yönetim İstifa", handle: "yonetimistifa", avatar: "📢" },
  var: { key: "var", name: "VAR Odası", handle: "varodasi", avatar: "📺" },
  muhbir: { key: "muhbir", name: "Transfer Muhbiri", handle: "transfermuhbiri", avatar: "🚨" },
  xg: { key: "xg", name: "xG Kafası", handle: "xgkafasi", avatar: "📊" },
  necmi: { key: "necmi", name: "Eski Topçu Necmi", handle: "eskitopcunecmi", avatar: "👴" },
  caps: { key: "caps", name: "Futbol Caps", handle: "futbolcaps", avatar: "😂" },
} satisfies Record<string, Persona>;

const account = (p: Persona): FeedAccountAuthor => ({ type: "account", ...p, clubId: null });

function fan(clubId: string): FeedAccountAuthor {
  const club = clubs.find((c) => c.id === clubId);
  const slug = (club?.shortName ?? "kulup").toLocaleLowerCase("tr").replace(/[^a-z0-9]/g, "");
  return {
    type: "account",
    key: `fan:${clubId}`,
    name: `${club?.name ?? "Kulüp"} Taraftarı`,
    handle: `${slug || "kulup"}_tribun`,
    avatar: "📣",
    clubId,
  };
}

const clubName = (id: string) => clubs.find((c) => c.id === id)?.name ?? "?";
const fill = (t: string, v: Record<string, string>) =>
  t.replace(/\{(\w+)\}/g, (_, k: string) => v[k] ?? "");

const WIN = [
  "ULAN {w} NE OYNADI BE! {s}, tribün yıkıldı oğlum 🔥",
  "{w} {s} kazandı, {l} savunması yine pazar yeri gibi. Yuh!",
  "{l} yine aynı film. Önce umut, sonra hüsran, sonra {s}. Klasik.",
];
const DRAW = [
  "{h} – {a} {s}. Doksan dakika top sürdük, bir şey olmadı. Kimse kazanmak istemedi lan.",
  "{h} {s} {a}. Puanlar paylaşıldı, sinirler paylaşılmadı. Ne biçim iş bu?",
];

interface StoredPost extends Omit<
  FeedPost,
  "likeCount" | "likedByMe" | "commentCount" | "comments"
> {
  /** Başka üyelerin beğenisi (sabit). */
  baseLikes: number;
}
interface StoredComment extends Omit<FeedComment, "mine"> {
  userId: string | null;
}

let posts: StoredPost[] = [];
let comments: StoredComment[] = [];
const likes = new Map<string, Set<string>>();
const lastCommentAt = new Map<string, number>();
let nextId = 1;
/** `feed.commentCooldownSeconds` varsayılanı. */
const COOLDOWN_MS = 10_000;

function addPost(
  kind: FeedPostKind,
  author: FeedAccountAuthor,
  text: string,
  at: number,
  extra: { fixtureId?: string | null; clubIds?: string[]; likes?: number } = {},
  replies: [FeedAccountAuthor, string][] = [],
) {
  const id = `feed-${nextId++}`;
  posts.push({
    id,
    kind,
    author,
    text,
    createdAt: new Date(at).toISOString(),
    fixtureId: extra.fixtureId ?? null,
    clubIds: extra.clubIds ?? [],
    baseLikes: extra.likes ?? 0,
  });
  replies.forEach(([a, t], i) => {
    comments.push({
      id: `${id}-c${i + 1}`,
      postId: id,
      author: a,
      text: t,
      createdAt: new Date(at + (i + 1) * 60_000).toISOString(),
      userId: null,
    });
  });
  return id;
}

function build() {
  posts = [];
  comments = [];
  likes.clear();
  lastCommentAt.clear();
  nextId = 1;
  const played = fixturesWithScores().filter((f) => f.status === "played" && f.score);
  for (const f of played) {
    const rng = new Rng(`kagz-mock-feed-${f.id}`);
    const { home, away } = f.score!;
    const s = `${home}-${away}`;
    const h = clubName(f.homeClubId);
    const a = clubName(f.awayClubId);
    const draw = home === away;
    const winnerId = home > away ? f.homeClubId : f.awayClubId;
    const loserId = home > away ? f.awayClubId : f.homeClubId;
    const w = clubName(winnerId);
    const l = clubName(loserId);
    const v = { h, a, s, w, l };
    const at = Date.parse(f.scheduledAt) + 2 * HOUR;
    addPost(
      "match",
      account(rng.pick([P.abi, P.caps, P.istifa])),
      fill(rng.pick(draw ? DRAW : WIN), v),
      at,
      { fixtureId: f.id, clubIds: [f.homeClubId, f.awayClubId], likes: rng.int(0, 9) },
      draw
        ? [
            [
              account(P.var),
              "O pozisyon nasıl verilmez ya? Kapalı kapılar ardında neler dönüyor kardeşim",
            ],
            [
              fan(f.homeClubId),
              "Evde 1 puan mı? Ben bu takımı bırakıyorum... tamam, bir maç daha 😤",
            ],
            [
              account(P.necmi),
              "Bizim zamanımızda böyle maçı 3 gün konuşurduk. Savaşmak değil, top sürmek lazım.",
            ],
          ]
        : [
            [fan(winnerId), `${w} sezonun takımı, söyleyin herkese! 📣`],
            [
              fan(loserId),
              "Ben bu takımı bırakıyorum... (5 dakika sonra) Ulan bir maç daha izleyelim bari.",
            ],
            [account(P.istifa), "Bu oyunla olmaz. İSTİFA."],
            [account(P.xg), "Rakamlar yalan söylemez, savunma söyler 📊"],
          ],
    );
  }
  const rounds = [...new Set(played.map((f) => f.round))];
  for (const round of rounds) {
    const inRound = played.filter((f) => f.round === round);
    const at = Math.max(...inRound.map((f) => Date.parse(f.scheduledAt))) + 3 * HOUR;
    const leader = clubs[0]!;
    const last = clubs.at(-1)!;
    addPost(
      "table",
      account(P.caps),
      `${round}. hafta bitti, lakaplar dağıtıldı: ${leader.name} "Şampiyonluk filmini erken çeken", ${last.name} "Puan bağışı kampanyası" 😂`,
      at,
      { clubIds: [leader.id, last.id], likes: 7 },
      [
        [fan(last.id), "Daha sezon başı lan, sakin. Bu sene farklı."],
        [account(P.abi), `${last.name}'liler her sene "bu sene farklı" diyor, her sene aynı film.`],
        [
          account(P.xg),
          `${leader.name} averajda da önde. Film erken çekildi ama senaryo sağlam 📊`,
        ],
      ],
    );
  }
  const buyer = clubs[2];
  if (buyer) {
    addPost(
      "transfer",
      account(P.muhbir),
      `🚨 SICAK GELİŞME: ${buyer.name} açık artırmada masaya oturdu. Kaynaklarım "bomba geliyor" diyor. Bomba gelmez, hayal gelir ama takipteyiz.`,
      Date.now() - 5 * HOUR,
      { clubIds: [buyer.id], likes: 4 },
      [
        [fan(buyer.id), "Bu sefer gerçek, hissediyorum! 🔥"],
        [account(P.caps), "Geçen dönem de 'bomba' denmişti, kapıcı geldi 🤡"],
      ],
    );
  }
  const holder = clubs[0];
  if (holder) {
    addPost(
      "record",
      account(P.xg),
      `📊 LİG REKORU: ${holder.name} 6 farkla kazandı, ligin en farklı galibiyeti artık onların. Rakamlar yalan söylemez, rakip savunma söyler.`,
      Date.now() - 2 * HOUR,
      { clubIds: [holder.id], likes: 9 },
      [
        [fan(holder.id), "Tarih yazıyoruz kardeşim, alışın 🔥"],
        [account(P.necmi), "Bizim zamanımızda 6 farka ayıp derdik, top rakibe de verilirdi."],
      ],
    );
  }
  const missed = clubs[3];
  if (missed) {
    addPost(
      "seasonGoal",
      account(P.istifa),
      `Sezon başında "ilk dörtteyiz" diyen ${missed.name} menajeri, ligi 9. bitirdi. Hani ilk dörtteydik? Hedef tutmadı, İSTİFA.`,
      Date.now() - 1 * HOUR,
      { clubIds: [missed.id], likes: 11 },
      [
        [fan(missed.id), "Hedefi menajer koydu, biz koymadık. Bizi karıştırmayın."],
        [account(P.caps), "Hedef: ilk dört. Sonuç: ilk dörde dört maç uzak 🤡"],
      ],
    );
  }
  // Mock kullanıcının kendi yorumu (silme denensin diye).
  const first = posts[0];
  if (first) {
    comments.push({
      id: "feed-user-c1",
      postId: first.id,
      author: {
        type: "user",
        userId: mockUser.id,
        displayName: mockUser.displayName,
        clubId: mockUser.clubId,
        clubName: mockUser.clubId ? clubName(mockUser.clubId) : null,
      },
      text: "Hocam bu sene farklı, sözüm söz.",
      createdAt: new Date(Date.parse(first.createdAt) + 10 * 60_000).toISOString(),
      userId: mockUser.id,
    });
  }
  // Bir arkadaşın son yorumu: ana sayfadaki "Ligde konuşulan" kartında görünür.
  const talked = posts.filter((p) => p.kind === "record").at(-1) ?? posts.at(-1);
  const friendClub = clubs.find((c) => c.id !== mockUser.clubId);
  if (talked && friendClub) {
    comments.push({
      id: "feed-friend-c1",
      postId: talked.id,
      author: {
        type: "user",
        userId: "friend-1",
        displayName: "Halit",
        clubId: friendClub.id,
        clubName: friendClub.name,
      },
      text: "6 fark mı? O gün bizim kaleci düğündeydi, sayılmaz bu. Rövanşta görüşürüz.",
      createdAt: new Date(Date.now() - 12 * 60_000).toISOString(),
      userId: "friend-1",
    });
  }
}

export function resetFeed() {
  build();
}

const ordered = <T extends { createdAt: string; id: string }>(list: T[]) =>
  [...list].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));

function view(p: StoredPost, me: User, limit: number): FeedPost {
  const { baseLikes, ...rest } = p;
  const mine = likes.get(p.id);
  const list = ordered(comments.filter((c) => c.postId === p.id));
  return {
    ...rest,
    likeCount: baseLikes + (mine?.size ?? 0),
    likedByMe: mine?.has(me.id) ?? false,
    commentCount: list.length,
    comments: list.slice(0, limit).map(({ userId, ...c }) => ({ ...c, mine: userId === me.id })),
  };
}

export function listFeed(q: FeedQuery, me: User): FeedPage {
  const all = [...posts]
    .filter((p) => (q.kind ? p.kind === q.kind : true))
    .filter((p) => (q.clubId ? p.clubIds.includes(q.clubId) : true))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
  const start = q.cursor ? all.findIndex((p) => p.id === q.cursor) + 1 : 0;
  const page = q.cursor && start === 0 ? [] : all.slice(start, start + FEED_PAGE_SIZE);
  return {
    items: page.map((p) => view(p, me, FEED_PREVIEW_COMMENTS)),
    nextCursor: start + FEED_PAGE_SIZE < all.length ? (page.at(-1)?.id ?? null) : null,
  };
}

export const feedPost = (postId: string, me: User): FeedPost | null => {
  const p = posts.find((x) => x.id === postId);
  return p ? view(p, me, FEED_COMMENTS_MAX) : null;
};

/** Başka bir üyenin en son yorum yazdığı paylaşım; yoksa en son paylaşım. */
export function feedHighlight(me: User): FeedHighlight {
  const last = ordered(comments.filter((c) => c.userId !== null && c.userId !== me.id)).at(-1);
  const post = last ? posts.find((p) => p.id === last.postId) : ordered(posts).at(-1);
  if (!post) return { post: null, comment: null };
  if (!last) return { post: view(post, me, 0), comment: null };
  const { userId: _userId, ...rest } = last;
  return { post: view(post, me, 0), comment: { ...rest, mine: false } };
}

export function setFeedLike(postId: string, me: User, like: boolean) {
  const p = posts.find((x) => x.id === postId);
  if (!p) return null;
  const set = likes.get(postId) ?? new Set<string>();
  if (like) set.add(me.id);
  else set.delete(me.id);
  likes.set(postId, set);
  const v = view(p, me, 0);
  return { likeCount: v.likeCount, likedByMe: v.likedByMe };
}

export function addFeedComment(
  postId: string,
  me: User,
  text: string,
): FeedComment | "not_found" | "too_fast" {
  if (!posts.some((p) => p.id === postId)) return "not_found";
  const last = lastCommentAt.get(me.id);
  if (last !== undefined && Date.now() - last < COOLDOWN_MS) return "too_fast";
  lastCommentAt.set(me.id, Date.now());
  const c: StoredComment = {
    id: `feed-user-c${nextId++}`,
    postId,
    author: {
      type: "user",
      userId: me.id,
      displayName: me.displayName,
      clubId: me.clubId,
      clubName: me.clubId ? clubName(me.clubId) : null,
    },
    text,
    createdAt: new Date().toISOString(),
    userId: me.id,
  };
  comments.push(c);
  const { userId: _userId, ...rest } = c;
  return { ...rest, mine: true };
}

export const findFeedComment = (commentId: string) => comments.find((c) => c.id === commentId);

export function deleteFeedComment(commentId: string) {
  comments = comments.filter((c) => c.id !== commentId);
}

export function deleteFeedPost(postId: string): StoredPost | null {
  const p = posts.find((x) => x.id === postId);
  if (!p) return null;
  posts = posts.filter((x) => x.id !== postId);
  comments = comments.filter((c) => c.postId !== postId);
  likes.delete(postId);
  return p;
}

build();
