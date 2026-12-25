import { z } from "zod";
import { ADMIN_REASON_MAX, ADMIN_REASON_MIN } from "./admin";
import { IdSchema, IsoDateTimeSchema } from "./common";

/**
 * Sosyal akış (GAME_DESIGN › Sosyal akış; kullanıcı isteği, 2026-12-05): Haberler sayfasının
 * "Sosyal" sekmesi. Kurgusal futbol hesapları (yapay zeka) maç sonucu, derbi, kavga, transfer,
 * basın toplantısı, puan tablosu ve kırılan lig rekorları üzerine kısa paylaşımlar ve ilk yorumları yazar; lig üyeleri
 * beğenir ve yorum yazar. Admin her yorumu ve paylaşımı gerekçeyle kaldırabilir (işlem kaydı).
 *
 * - Metinler sitede zaten görünen bilgiden yazılır; gizli oyuncu değerleri dil modeline gitmez.
 * - Hesaplar kurgusaldır; gerçek kişi ya da kulüp taklidi yoktur.
 */

/** Paylaşım ve yorum metninin sınırı (karakter). */
export const FEED_TEXT_MAX = 280;
export const FEED_PAGE_SIZE = 20;
/** Akışta her paylaşımın altında gösterilen ilk yorum sayısı. */
export const FEED_PREVIEW_COMMENTS = 2;
/** Paylaşım ayrıntısında dönen en çok yorum (en eskiden). */
export const FEED_COMMENTS_MAX = 300;

export const FEED_POST_KINDS = [
  "match",
  "derby",
  "brawl",
  "transfer",
  "press",
  "table",
  "record",
  "seasonGoal",
] as const;
export const FeedPostKindSchema = z.enum(FEED_POST_KINDS);
export type FeedPostKind = z.infer<typeof FeedPostKindSchema>;

export const FEED_POST_KIND_LABELS: Record<FeedPostKind, string> = {
  match: "Maç",
  derby: "Derbi",
  brawl: "Kavga",
  transfer: "Transfer",
  press: "Basın",
  table: "Puan tablosu",
  record: "Rekor",
  seasonGoal: "Sezon hedefi",
};

/** Kurgusal hesap (yapay zeka). Kulüp taraftar hesabında `clubId` dolu. */
export const FeedAccountAuthorSchema = z
  .object({
    type: z.literal("account"),
    /** Hesabın sabit anahtarı (ör. `abi`, `fan:<kulüp>`). */
    key: z.string().min(1).max(60),
    name: z.string().min(1).max(60),
    /** "@" olmadan kullanıcı adı. */
    handle: z.string().regex(/^[a-z0-9_]{1,30}$/),
    /** Avatar olarak gösterilen emoji. */
    avatar: z.string().min(1).max(16),
    clubId: IdSchema.nullable(),
  })
  .strict();
export type FeedAccountAuthor = z.infer<typeof FeedAccountAuthorSchema>;

/** Lig üyesi (menajer, admin ya da misafir). */
export const FeedUserAuthorSchema = z
  .object({
    type: z.literal("user"),
    userId: IdSchema,
    displayName: z.string().min(1),
    clubId: IdSchema.nullable(),
    clubName: z.string().nullable(),
  })
  .strict();
export type FeedUserAuthor = z.infer<typeof FeedUserAuthorSchema>;

export const FeedAuthorSchema = z.discriminatedUnion("type", [
  FeedAccountAuthorSchema,
  FeedUserAuthorSchema,
]);
export type FeedAuthor = z.infer<typeof FeedAuthorSchema>;

export const FeedCommentSchema = z
  .object({
    id: IdSchema,
    postId: IdSchema,
    author: FeedAuthorSchema,
    text: z.string().min(1).max(FEED_TEXT_MAX),
    createdAt: IsoDateTimeSchema,
    /** İsteği yapanın kendi yorumu (silebilir). */
    mine: z.boolean(),
  })
  .strict();
export type FeedComment = z.infer<typeof FeedCommentSchema>;

export const FeedPostSchema = z
  .object({
    id: IdSchema,
    kind: FeedPostKindSchema,
    author: FeedAccountAuthorSchema,
    text: z.string().min(1).max(FEED_TEXT_MAX),
    createdAt: IsoDateTimeSchema,
    fixtureId: IdSchema.nullable(),
    /** Paylaşımın ilgili olduğu kulüpler ("Kulübüm" süzgeci). */
    clubIds: z.array(IdSchema),
    likeCount: z.number().int().min(0),
    likedByMe: z.boolean(),
    commentCount: z.number().int().min(0),
    /**
     * Yorumlar, en eskiden: akışta ilk `FEED_PREVIEW_COMMENTS` tanesi, ayrıntıda en çok
     * `FEED_COMMENTS_MAX` tanesi.
     */
    comments: z.array(FeedCommentSchema),
  })
  .strict();
export type FeedPost = z.infer<typeof FeedPostSchema>;

export const FeedQuerySchema = z
  .object({
    /** Önceki sayfanın `nextCursor`'ı (bu paylaşımdan eskiler). */
    cursor: IdSchema.optional(),
    clubId: IdSchema.optional(),
    kind: FeedPostKindSchema.optional(),
  })
  .strict();
export type FeedQuery = z.infer<typeof FeedQuerySchema>;

export const FeedPageSchema = z
  .object({
    items: z.array(FeedPostSchema),
    nextCursor: IdSchema.nullable(),
  })
  .strict();
export type FeedPage = z.infer<typeof FeedPageSchema>;

/**
 * Ana sayfadaki "Ligde konuşulan" kartı (Burak isteği, 2026-12-24): başka bir üyenin en son yorum
 * yazdığı paylaşım ve o yorum. Son `feed.highlightDays` günde üye yorumu yoksa en son paylaşım
 * (`comment` null); paylaşım da yoksa `post` null ve kart gizlenir. `post.comments` boştur.
 */
export const FeedHighlightSchema = z
  .object({ post: FeedPostSchema.nullable(), comment: FeedCommentSchema.nullable() })
  .strict();
export type FeedHighlight = z.infer<typeof FeedHighlightSchema>;

/** Paylaşımın sitedeki adresi (bildirim, mesaj ve ana sayfa kartı buraya gider). */
export const feedPostPath = (postId: string) =>
  `/news?sekme=sosyal&paylasim=${encodeURIComponent(postId)}`;

export const CreateFeedCommentBodySchema = z
  .object({ text: z.string().trim().min(1).max(FEED_TEXT_MAX) })
  .strict();
export type CreateFeedCommentBody = z.infer<typeof CreateFeedCommentBodySchema>;

/** Yorum hataları: 429 `comment_too_fast` (art arda çok hızlı; `feed.commentCooldownSeconds`). */
export const CREATE_FEED_COMMENT_ERROR_CODES = ["comment_too_fast"] as const;

export const FeedLikeSchema = z
  .object({ likeCount: z.number().int().min(0), likedByMe: z.boolean() })
  .strict();
export type FeedLike = z.infer<typeof FeedLikeSchema>;

/** Admin bir yorumu ya da paylaşımı kaldırırken (işlem kaydına gerekçeyle yazılır). */
export const AdminRemoveFeedBodySchema = z
  .object({ reason: z.string().trim().min(ADMIN_REASON_MIN).max(ADMIN_REASON_MAX) })
  .strict();
export type AdminRemoveFeedBody = z.infer<typeof AdminRemoveFeedBodySchema>;
