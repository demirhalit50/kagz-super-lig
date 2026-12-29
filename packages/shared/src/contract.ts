import { z } from "zod";
import {
  PostponeFixtureBodySchema,
  ReplayFixtureBodySchema,
  CancelFixtureBodySchema,
  CancelSeasonBodySchema,
  CancelSeasonResponseSchema,
  RestartSeasonBodySchema,
  JoiningClubsSchema,
  AdmitJoiningBodySchema,
  AdmitJoiningResponseSchema,
  SeasonRescheduleBodySchema,
  SeasonRescheduleSchema,
  ResetLeagueBodySchema,
  TransferWindowBodySchema,
  ResetLeagueResponseSchema,
  AdminUpdatePlayerBodySchema,
  AdminUpdateClubBodySchema,
  AdminAdjustBudgetBodySchema,
  AdminReleaseClubBodySchema,
  AdminDeleteClubBodySchema,
  AdminRestoreClubBodySchema,
  AdminCreateAnnouncementBodySchema,
  TrashedClubSchema,
  AdminRemoveCrestBodySchema,
  AdminRemoveKitImageBodySchema,
  AdminCreateBotClubBodySchema,
  CreatedBotClubSchema,
  StartSeasonBodySchema,
  StartSeasonResponseSchema,
  DateOnlySchema,
  MatchdaySpeedSchema,
  MatchdaySpeedsSchema,
  SetMatchdaySpeedBodySchema,
  TournamentSpeedSchema,
} from "./admin";
import {
  AuctionSchema,
  AuctionStateSchema,
  ListPlayerResponseSchema,
  PlaceBidBodySchema,
  PlaceBidResponseSchema,
} from "./auction";
import { AuditLogPageSchema, AuditLogQuerySchema } from "./audit";
import { CrestStatusSchema, SetClubCrestBodySchema } from "./crest";
import {
  AdminClearDecorBodySchema,
  MatchDecorSchema,
  SaveStadiumDecorBodySchema,
  StadiumDecorStatusSchema,
  UploadDecorImageBodySchema,
} from "./stadium-decor";
import { ClubSongKindSchema, ClubSongsSchema, SetClubSongBodySchema } from "./club-songs";
import {
  KitKindSchema,
  KitStatusSchema,
  RemoveKitImageQuerySchema,
  SetClubKitsBodySchema,
  SetKitImageBodySchema,
} from "./kit";
import {
  ClubSloganSchema,
  MascotStatusSchema,
  SetClubMascotBodySchema,
  SetClubSloganBodySchema,
} from "./mascot";
import { MatchCommentarySchema } from "./ai-commentary";
import {
  ClubDetailSchema,
  ClubIdentityStatusSchema,
  ClubSchema,
  CreateClubBodySchema,
  CreatedClubSchema,
  UpdateClubIdentityBodySchema,
} from "./club";
import { CommentatorStateSchema, UpdateCommentatorBodySchema } from "./commentator";
import { NextOpponentSchema, SquadConditionSchema } from "./condition";
import {
  ClubCoachSchema,
  CoachShortlistSchema,
  SignCoachBodySchema,
  CoachPublicSchema,
} from "./coach";
import {
  AnalystMatchReportSchema,
  AnalystOpponentReportSchema,
  AnalystPublicSchema,
  AnalystShortlistSchema,
  ClubAnalystSchema,
  SignAnalystBodySchema,
} from "./analyst";
import { PlanReviewSchema } from "./plan-review";
import { SeasonLeadersSchema } from "./leaders";
import { PlayerValuesPageSchema, PlayerValuesQuerySchema, SquadValuesSchema } from "./squad-values";
import {
  ClubScoutSchema,
  ScoutPublicSchema,
  ScoutShortlistSchema,
  SignScoutBodySchema,
} from "./scout";
import { BugReportSchema, CreateBugReportBodySchema } from "./bug-report";
import { IdSchema, OkSchema, UserSchema } from "./common";
import { ClubFacilitiesSchema, FacilityKindSchema } from "./facility";
import {
  ClubFinanceDetailSchema,
  ClubFinanceSummarySchema,
  ReleasePlayerResponseSchema,
  SellPlayerResponseSchema,
  RenewContractResponseSchema,
} from "./finance";
import { LoanStateSchema, RepayLoanBodySchema, TakeLoanBodySchema } from "./loan";
import { ChooseSponsorBodySchema, ClubSponsorsSchema, ClubSponsorStateSchema } from "./sponsor";
import { ClubTradesSchema, ProposeTradeBodySchema, TradeBoardSchema, TradeSchema } from "./trade";
import { TransfersPageSchema, TransfersQuerySchema } from "./transfers";
import {
  ClubFriendliesSchema,
  FriendlySchema,
  ProposeFriendlyBodySchema,
  PublicFriendliesSchema,
} from "./friendly";
import {
  AcceptInviteBodySchema,
  AcceptInviteResponseSchema,
  CreatedGroupInviteSchema,
  CreatedInviteSchema,
  CreateGroupInviteBodySchema,
  CreateInviteBodySchema,
  GroupInviteInfoSchema,
  GroupInviteSchema,
  InviteInfoSchema,
  InviteTokenSchema,
  JoinGroupInviteBodySchema,
  SetFavoriteClubBodySchema,
} from "./invite";
import {
  PasswordResetInfoSchema,
  PasswordResetTokenSchema,
  RequestPasswordResetBodySchema,
  ResetPasswordBodySchema,
} from "./password-reset";
import { EmailSettingsSchema, UpdateEmailPreferencesBodySchema } from "./email";
import {
  PushDeviceBodySchema,
  PushSettingsSchema,
  RemovePushDeviceBodySchema,
  UpdatePushPreferencesBodySchema,
} from "./push";
import { DailySealDetailSchema, DailySealSchema, SealDaySchema } from "./seal";
import {
  InboxMessageParamsSchema,
  DeleteInboxBodySchema,
  InboxReplyBodySchema,
  InboxSchema,
  InboxUnreadSchema,
  MarkInboxReadBodySchema,
} from "./inbox";
import { LiveSpeedBodySchema, LiveStateSchema } from "./live";
import { LiveTacticChangeSchema, LiveTacticStatusSchema } from "./live-tactic";
import { LiveScoutSchema } from "./live-scout";
import { LiveRoundSchema } from "./live-round";
import { CompetitionSchema, FixtureSchema, MatchDetailSchema, MatchReplaySchema } from "./match";
import { NewsItemSchema, NewsPageSchema, NewsQuerySchema } from "./news";
import {
  AdminRemoveFeedBodySchema,
  CreateFeedCommentBodySchema,
  FeedCommentSchema,
  FeedHighlightSchema,
  FeedLikeSchema,
  FeedPageSchema,
  FeedPostSchema,
  FeedQuerySchema,
} from "./feed";
import { RivalriesSchema } from "./derby";
import { CupQuerySchema, CupSchema } from "./cup";
import { TournamentHistorySchema, TournamentOverviewSchema, TournamentSchema } from "./tournament";
import {
  ClearMatchFixingBodySchema,
  DecideMatchFixingClaimBodySchema,
  MatchFixingCasesSchema,
  MatchFixingClaimBodySchema,
  MatchFixingClaimSchema,
  MatchFixingDetailSchema,
  MatchFixingPenaltyBodySchema,
  MatchFixingPenaltyResultSchema,
  MatchFixingSimulationSchema,
  MyMatchFixingClaimsSchema,
} from "./match-fixing";
import { ClubMuseumSchema } from "./museum";
import {
  BettingBoardSchema,
  CouponSchema,
  CouponsSchema,
  PlaceCouponBodySchema,
  WalletSchema,
} from "./betting";
import {
  AdminClearBannerBodySchema,
  ClubLooksSchema,
  CosmeticShopSchema,
  ManagerLookSchema,
  SaveLookBodySchema,
} from "./cosmetics";
import {
  AdminRemoveTrollBodySchema,
  AdminTrollsSchema,
  DefenseKindSchema,
  PlaceTrollBodySchema,
  PlaceTrollResultSchema,
  TrollEffectsSchema,
  TrollShopSchema,
} from "./trolls";
import {
  LiveBetSchema,
  LiveBetsSchema,
  LiveBoardSchema,
  PlaceLiveBetBodySchema,
} from "./live-betting";
import {
  AdminVoiceKickBodySchema,
  AdminVoiceStopShareBodySchema,
  ManagerActivitySchema,
  SetLastSeenHiddenBodySchema,
  VoiceRoomsSchema,
  VoiceTokenSchema,
} from "./voice";
import { SeasonAwardsQuerySchema, SeasonAwardsSchema, VoteAwardBodySchema } from "./awards";
import { AnswerPressBodySchema, PressConferenceSchema } from "./press";
import {
  GoalOfWeekOverviewSchema,
  GoalOfWeekSchema,
  VoteGoalOfWeekBodySchema,
} from "./goal-of-week";
import { PlayerTeamOfWeekCountSchema, TeamOfWeekOverviewSchema } from "./team-of-week";
import { LeagueRecordsSchema } from "./league-records";
import { SeasonSummariesSchema } from "./season-summary";
import { HeadToHeadSchema, ManagerProfileSchema, ManagerSummarySchema } from "./manager";
import { MatchPreviewSchema } from "./match-preview";
import { PlayerProfileSchema, PlayerPublicSchema } from "./player";
import {
  SeasonGoalSchema,
  SeasonGoalsQuerySchema,
  SeasonGoalsSchema,
  SetSeasonGoalBodySchema,
} from "./season-goal";
import { StandingsSchema } from "./standings";
import { DivisionSchema, LeagueStructureSchema, SeasonPlanSchema } from "./divisions";
import {
  MatchTacticSchema,
  OpponentAnalysisSchema,
  SavedTacticSchema,
  TacticFamiliaritySchema,
  TacticSchema,
} from "./tactic";
import { ClubTrainingSchema, SaveTrainingBodySchema, TrainingReportSchema } from "./training";
import { AttributeTrainingSchema, SaveAttributeTrainingBodySchema } from "./attribute-training";
import { TotpCodeBodySchema, TotpSetupSchema, TotpUserResponseSchema } from "./totp";
import { MatchVerificationSchema } from "./verification";
import {
  MoveSquadBodySchema,
  SaveAgeOutDecisionBodySchema,
  AcceptYouthProspectBodySchema,
  SaveYouthLineupBodySchema,
  YouthLeagueSchema,
  YouthProspectsSchema,
  YouthSquadSchema,
} from "./youth";

/**
 * API sözleşmesi. Sunucu rotaları, istemci ve MSW mock'ları bu tek tanımdan beslenir.
 * Yeni uç eklerken: buraya ekle → sunucuda `registerRoute` → web'de mock handler.
 * Yollar `/api` önekine göredir.
 */

export type HttpMethod = "GET" | "POST" | "PUT" | "DELETE";

export interface Endpoint<
  P extends z.ZodTypeAny = z.ZodTypeAny,
  Q extends z.ZodTypeAny = z.ZodTypeAny,
  B extends z.ZodTypeAny = z.ZodTypeAny,
  R extends z.ZodTypeAny = z.ZodTypeAny,
> {
  method: HttpMethod;
  path: string;
  params: P;
  query: Q;
  body: B;
  response: R;
  /** Erişim: herkese açık, giriş yapmış kullanıcı, admin. */
  access: "public" | "user" | "admin";
}

const Empty = z.object({}).strict();
type EmptySchema = typeof Empty;

function endpoint<
  P extends z.ZodTypeAny = EmptySchema,
  Q extends z.ZodTypeAny = EmptySchema,
  B extends z.ZodTypeAny = EmptySchema,
  R extends z.ZodTypeAny = z.ZodTypeAny,
>(def: {
  method: HttpMethod;
  path: string;
  params?: P;
  query?: Q;
  body?: B;
  response: R;
  access: Endpoint["access"];
}): Endpoint<P, Q, B, R> {
  return {
    method: def.method,
    path: def.path,
    params: (def.params ?? Empty) as P,
    query: (def.query ?? Empty) as Q,
    body: (def.body ?? Empty) as B,
    response: def.response,
    access: def.access,
  };
}

export const LoginBodySchema = z
  .object({ email: z.string().email(), password: z.string().min(8).max(200) })
  .strict();

export const HealthSchema = z
  .object({ status: z.literal("ok"), db: z.enum(["ok", "down"]), time: z.string() })
  .strict();

export const SettingSchema = z
  .object({
    key: z.string(),
    value: z.unknown(),
    isDefault: z.boolean(),
    /** Koddaki varsayılan değer ("Varsayılana al" bunu kaydeder). İsteğe bağlı. */
    defaultValue: z.unknown().optional(),
    /** Türkçe açıklama (sunucudaki varsayılan tanımından). İsteğe bağlı. */
    description: z.string().optional(),
  })
  .strict();
export type Setting = z.infer<typeof SettingSchema>;

export const contractPart1 = {
  health: endpoint({ method: "GET", path: "/health", response: HealthSchema, access: "public" }),

  // --- Kimlik doğrulama ---
  login: endpoint({
    method: "POST",
    path: "/auth/login",
    body: LoginBodySchema,
    response: z.object({ user: UserSchema }).strict(),
    access: "public",
  }),
  logout: endpoint({ method: "POST", path: "/auth/logout", response: OkSchema, access: "user" }),
  me: endpoint({
    method: "GET",
    path: "/auth/me",
    response: z.object({ user: UserSchema.nullable() }).strict(),
    access: "public",
  }),
  /** Misafirin favori takımı. 403 `guest_only`, 404 `not_found` (bkz. invite.ts). */
  setFavoriteClub: endpoint({
    method: "PUT",
    path: "/auth/me/favorite-club",
    body: SetFavoriteClubBodySchema,
    response: z.object({ user: UserSchema }).strict(),
    access: "user",
  }),
  /** Davet bağlantısını açar. 404: geçersiz ya da kullanılmış, 410: süresi dolmuş. */
  getInvite: endpoint({
    method: "GET",
    path: "/auth/invites/:token",
    params: z.object({ token: InviteTokenSchema }).strict(),
    response: InviteInfoSchema,
    access: "public",
  }),
  /** Grup bağlantısı bilgisi. 404 `invite_not_found` (geçersiz/iptal), 410 `invite_expired`. */
  getGroupInvite: endpoint({
    method: "GET",
    path: "/auth/group-invites/:token",
    params: z.object({ token: InviteTokenSchema }).strict(),
    response: GroupInviteInfoSchema,
    access: "public",
  }),
  /** Grup bağlantısıyla üye ol ve oturum aç. 409 `email_taken`; diğer hatalar getGroupInvite gibi. */
  joinGroupInvite: endpoint({
    method: "POST",
    path: "/auth/group-invites/:token/join",
    params: z.object({ token: InviteTokenSchema }).strict(),
    body: JoinGroupInviteBodySchema,
    response: AcceptInviteResponseSchema,
    access: "public",
  }),
  /** Şifreyi belirler, bağlantıyı kullanılmış sayar ve oturum açar. Hatalar getInvite ile aynı. */
  acceptInvite: endpoint({
    method: "POST",
    path: "/auth/invites/:token/accept",
    params: z.object({ token: InviteTokenSchema }).strict(),
    body: AcceptInviteBodySchema,
    response: AcceptInviteResponseSchema,
    access: "public",
  }),

  /**
   * "Şifremi unuttum": kayıtlıysa e-postaya tek kullanımlık bağlantı gider; kayıtsızda da aynı
   * yanıt. 503 `email_disabled`, 429 `too_many_attempts` (bkz. password-reset.ts).
   */
  requestPasswordReset: endpoint({
    method: "POST",
    path: "/auth/password-resets",
    body: RequestPasswordResetBodySchema,
    response: OkSchema,
    access: "public",
  }),
  /** Sıfırlama bağlantısını açar. 404 `reset_not_found`, 410 `reset_expired`. */
  getPasswordReset: endpoint({
    method: "GET",
    path: "/auth/password-resets/:token",
    params: z.object({ token: PasswordResetTokenSchema }).strict(),
    response: PasswordResetInfoSchema,
    access: "public",
  }),
  /** Yeni şifreyi kaydeder, bağlantıyı harcar, diğer oturumları kapatır ve oturum açar. */
  resetPassword: endpoint({
    method: "POST",
    path: "/auth/password-resets/:token",
    params: z.object({ token: PasswordResetTokenSchema }).strict(),
    body: ResetPasswordBodySchema,
    response: AcceptInviteResponseSchema,
    access: "public",
  }),

  // --- E-posta tercihleri (bkz. email.ts) ---
  /** Kişinin e-posta ayarları: sunucuda e-posta açık mı, adresi, türlere göre tercihleri. */
  getEmailSettings: endpoint({
    method: "GET",
    path: "/me/email",
    response: EmailSettingsSchema,
    access: "user",
  }),
  /** Türlere göre aç / kapat (yalnızca gönderilen türler değişir). */
  updateEmailPreferences: endpoint({
    method: "PUT",
    path: "/me/email",
    body: UpdateEmailPreferencesBodySchema,
    response: EmailSettingsSchema,
    access: "user",
  }),

  // --- Telefon bildirimi (bkz. push.ts) ---
  /** Kişinin bildirim ayarları: sunucuda açık mı, genel anahtar, cihaz sayısı, tür tercihleri. */
  getPushSettings: endpoint({
    method: "GET",
    path: "/me/push",
    response: PushSettingsSchema,
    access: "user",
  }),
  /** Türlere göre aç / kapat (yalnızca gönderilen türler değişir). */
  updatePushPreferences: endpoint({
    method: "PUT",
    path: "/me/push",
    body: UpdatePushPreferencesBodySchema,
    response: PushSettingsSchema,
    access: "user",
  }),
  /** Bu cihazı kaydet (aynı cihaz yeniden kaydedilirse güncellenir). 503 `push_disabled`. */
  addPushDevice: endpoint({
    method: "POST",
    path: "/me/push/devices",
    body: PushDeviceBodySchema,
    response: PushSettingsSchema,
    access: "user",
  }),
  /** Bu cihazın kaydını sil (yoksa bir şey olmaz). */
  removePushDevice: endpoint({
    method: "POST",
    path: "/me/push/devices/remove",
    body: RemovePushDeviceBodySchema,
    response: PushSettingsSchema,
    access: "user",
  }),

  // --- Mesaj kutusu (bkz. inbox.ts) ---
  /** Kişinin son mesajları (yeniden eskiye) ve okunmamış sayısı. */
  getInbox: endpoint({ method: "GET", path: "/me/inbox", response: InboxSchema, access: "user" }),
  /** Yalnızca okunmamış sayısı (üst menüdeki zarf). */
  getInboxUnread: endpoint({
    method: "GET",
    path: "/me/inbox/unread",
    response: InboxUnreadSchema,
    access: "user",
  }),
  /** Okundu işaretle (`ids` yoksa hepsi); güncel kutuyu döner. */
  markInboxRead: endpoint({
    method: "POST",
    path: "/me/inbox/read",
    body: MarkInboxReadBodySchema,
    response: InboxSchema,
    access: "user",
  }),
  /** Mesaj sil: seçilenler (`ids`) ya da okunmuşların hepsi (`read: true`); güncel kutuyu döner. */
  deleteInbox: endpoint({
    method: "POST",
    path: "/me/inbox/delete",
    body: DeleteInboxBodySchema,
    response: InboxSchema,
    access: "user",
  }),
  /** Troll botun mesajına bir kez cevap yazar (bkz. inbox.ts › InboxReplyBody); güncel kutuyu döner. */
  replyInbox: endpoint({
    method: "POST",
    path: "/me/inbox/:id/reply",
    params: InboxMessageParamsSchema,
    body: InboxReplyBodySchema,
    response: InboxSchema,
    access: "user",
  }),

  // --- Kulüpler ---
  /** Menajer kendi kulübünü kurar; kişi o kulübün sahibi olur (bkz. club.ts › CreateClubBody). */
  createClub: endpoint({
    method: "POST",
    path: "/clubs",
    body: CreateClubBodySchema,
    response: CreatedClubSchema,
    access: "user",
  }),
  /** Kendi kulübünün arma durumu (GAME_DESIGN › Kulüp arması). Kulübü yoksa 409 `no_club`. */
  getCrestStatus: endpoint({
    method: "GET",
    path: "/clubs/mine/crest",
    response: CrestStatusSchema,
    access: "user",
  }),
  /**
   * Armayı şablondan seç ya da PNG yükle. Kulübü yoksa 409 `no_club`; bu sezon zaten değiştirdiyse
   * 409 `crest_change_limit` (ara dönemde sınır yok ve değişiklik hakkı harcamaz); PNG değil,
   * 512×512 değil ya da 300 KB üstüyse 400 `bad_crest_image`. İşlem kaydı `club.crest` (`after`: `kind`, şablonda `shape` / `symbol`).
   */
  setClubCrest: endpoint({
    method: "PUT",
    path: "/clubs/mine/crest",
    body: SetClubCrestBodySchema,
    response: CrestStatusSchema,
    access: "user",
  }),
  /** Kendi kulübünün forma durumu (GAME_DESIGN › Forma tasarımı). Kulübü yoksa 409 `no_club`. */
  getKitStatus: endpoint({
    method: "GET",
    path: "/clubs/mine/kits",
    response: KitStatusSchema,
    access: "user",
  }),
  /**
   * İki formanın şablonunu birlikte kaydeder (görseller korunur). Kulübü yoksa 409 `no_club`; bu
   * sezon zaten değiştirdiyse 409 `kit_change_limit` (ilk tasarım, admin görseli kaldırdıktan
   * sonraki değişiklik ve ara dönem hak harcamaz); deplasman zemini iç saha zeminine çok yakınsa
   * (`kit.clashThreshold`) 400 `kit_too_close`. İşlem kaydı `club.kits` (`before` / `after`:
   * iki şablon).
   */
  setClubKits: endpoint({
    method: "PUT",
    path: "/clubs/mine/kits",
    body: SetClubKitsBodySchema,
    response: KitStatusSchema,
    access: "user",
  }),
  /**
   * Formanın görselini yükler ya da değiştirir (hak harcamaz). Ön yüz ve arka yüz ayrı yüklenir
   * (`body.side`; verilmezse ön yüz). Kulübü yoksa 409 `no_club`; PNG değil, 512×512 değil ya da
   * 300 KB üstüyse 400 `bad_kit_image`. İşlem kaydı `club.kit.image` (`after`: `kind`, `side`).
   */
  setKitImage: endpoint({
    method: "PUT",
    path: "/clubs/mine/kits/:kind/image",
    params: z.object({ kind: KitKindSchema }).strict(),
    body: SetKitImageBodySchema,
    response: KitStatusSchema,
    access: "user",
  }),
  /**
   * Menajer kendi forma görselini kaldırır (hak harcamaz; vitrinde şablon görünür). Hangi yüz
   * `?side=` ile seçilir (verilmezse ön yüz). Görsel yoksa 404 `not_found`. İşlem kaydı
   * `club.kit.image.remove` (`after`: `kind`, `side`).
   */
  removeKitImage: endpoint({
    method: "DELETE",
    path: "/clubs/mine/kits/:kind/image",
    params: z.object({ kind: KitKindSchema }).strict(),
    query: RemoveKitImageQuerySchema,
    response: KitStatusSchema,
    access: "user",
  }),
  /** Kendi kulübünün maskot durumu (GAME_DESIGN › Kulüp maskotu ve sloganı). Kulübü yoksa 409 `no_club`. */
  getMascotStatus: endpoint({
    method: "GET",
    path: "/clubs/mine/mascot",
    response: MascotStatusSchema,
    access: "user",
  }),
  /**
   * Maskotu şablondan seç ya da PNG yükle (adıyla). Kulübü yoksa 409 `no_club`; bu sezon zaten
   * değiştirdiyse 409 `mascot_change_limit` (ara dönemde sınır yok ve hak harcamaz); PNG değil,
   * 512×512 değil ya da 300 KB üstüyse 400 `bad_mascot_image`. İşlem kaydı `club.mascot` (`after`: `kind`, şablonda `animal`, `name`).
   */
  setClubMascot: endpoint({
    method: "PUT",
    path: "/clubs/mine/mascot",
    body: SetClubMascotBodySchema,
    response: MascotStatusSchema,
    access: "user",
  }),
  /**
   * Kulübün marşı ve gol müziği (GAME_DESIGN › Ses ve müzik › Kulüp marşı ve gol müziği). Giriş
   * yapan herkes görür (maç ekranı iki kulübünkini çalar). Kulüp yoksa 404 `not_found`.
   */
  getClubSongs: endpoint({
    method: "GET",
    path: "/clubs/:clubId/songs",
    params: z.object({ clubId: IdSchema }).strict(),
    response: ClubSongsSchema,
    access: "user",
  }),
  /**
   * Kendi kulübünün marşını (`anthem`) ya da gol müziğini (`goal`) hazır listeden seç, MP3 yükle ya
   * da kaldır; sınır yok, istenildiği zaman değişir. Kulübü yoksa 409 `no_club`; hazır parça bu
   * türden değilse, dosya MP3 değilse, çok uzunsa (marş 30, gol müziği 15 sn) ya da çok büyükse
   * (600 / 300 KB) 400 `bad_club_song`. İşlem kaydı `club.song` (`after`: `kind`, `source`,
   * hazırda `presetId`).
   */
  setClubSong: endpoint({
    method: "PUT",
    path: "/clubs/mine/songs/:kind",
    params: z.object({ kind: ClubSongKindSchema }).strict(),
    body: SetClubSongBodySchema,
    response: ClubSongsSchema,
    access: "user",
  }),
  /**
   * Kendi kulübünün kimliği (ad, kısaltma, stadyum, renkler, forma) ve değiştirilebilir mi:
   * yalnızca ara dönemde (GAME_DESIGN › Ligi iptal et). Kulübü yoksa 409 `no_club`.
   */
  getClubIdentity: endpoint({
    method: "GET",
    path: "/clubs/mine/identity",
    response: ClubIdentityStatusSchema,
    access: "user",
  }),
  /**
   * Kulüp kimliğini değiştirir; yalnızca ara dönemde, sınırsız. Kulübü yoksa 409 `no_club`; ara
   * dönem değilse 409 `identity_locked`; hiçbir alan değişmiyorsa 400 `no_changes`; iki renk
   * aynıysa 400 `bad_request`; ad ya da kısaltma başka kulüpte (büyük/küçük harf duyarsız) 409
   * `club_name_taken`. Kısaltma büyük harfe çevrilir. İşlem kaydı `club.identity`
   * (`before` / `after`: yalnızca değişen alanlar).
   */
  updateClubIdentity: endpoint({
    method: "PUT",
    path: "/clubs/mine/identity",
    body: UpdateClubIdentityBodySchema,
    response: ClubIdentityStatusSchema,
    access: "user",
  }),
  /**
   * Kulübün sloganını yazar; boş metin sloganı kaldırır. Sınır yok, istendiği an değişir. Kulübü
   * yoksa 409 `no_club`. İşlem kaydı `club.slogan` (`before` / `after`: slogan).
   */
  setClubSlogan: endpoint({
    method: "PUT",
    path: "/clubs/mine/slogan",
    body: SetClubSloganBodySchema,
    response: ClubSloganSchema,
    access: "user",
  }),
  listClubs: endpoint({
    method: "GET",
    path: "/clubs",
    response: z.array(ClubSchema),
    access: "public",
  }),
  getClub: endpoint({
    method: "GET",
    path: "/clubs/:clubId",
    params: z.object({ clubId: IdSchema }).strict(),
    response: ClubDetailSchema,
    access: "public",
  }),
  /** Oyuncu profili (lig üyelerine açık), son haftaların özellik değişimiyle. 404 `not_found`. */
  getPlayer: endpoint({
    method: "GET",
    path: "/players/:playerId",
    params: z.object({ playerId: IdSchema }).strict(),
    response: PlayerProfileSchema,
    access: "user",
  }),
  getTactic: endpoint({
    method: "GET",
    path: "/clubs/:clubId/tactic",
    params: z.object({ clubId: IdSchema }).strict(),
    // `tactic`: kayıtlı taktik (yoksa null). `matchTactic`: sıradaki maçta oynayacak taktik ve
    // kaynağı; kadro ekranı ilk 11'i ve yedekleri bundan gösterir (11 oyuncu çıkmıyorsa null).
    // `familiarity`: takımın her formasyonu benimseme oranı (taktik uyumu).
    response: z
      .object({
        tactic: SavedTacticSchema.nullable(),
        matchTactic: MatchTacticSchema.nullable(),
        familiarity: TacticFamiliaritySchema,
      })
      .strict(),
    access: "user",
  }),
  saveTactic: endpoint({
    method: "PUT",
    path: "/clubs/:clubId/tactic",
    params: z.object({ clubId: IdSchema }).strict(),
    body: TacticSchema,
    response: SavedTacticSchema,
    access: "user",
  }),
  /** Antrenman odağı. Taktik gibi yalnızca kulübün sahibi görür ve değiştirir; aksi 403. */
  getTraining: endpoint({
    method: "GET",
    path: "/clubs/:clubId/training",
    params: z.object({ clubId: IdSchema }).strict(),
    response: ClubTrainingSchema,
    access: "user",
  }),
  saveTraining: endpoint({
    method: "PUT",
    path: "/clubs/:clubId/training",
    params: z.object({ clubId: IdSchema }).strict(),
    body: SaveTrainingBodySchema,
    response: ClubTrainingSchema,
    access: "user",
  }),
  /** Günlük antrenman raporu (son günlük gelişim). Yalnızca kulübün sahibi; aksi 403. */
  getTrainingReport: endpoint({
    method: "GET",
    path: "/clubs/:clubId/training/report",
    params: z.object({ clubId: IdSchema }).strict(),
    response: TrainingReportSchema,
    access: "user",
  }),
  /**
   * Özellik antrenmanı (GAME_DESIGN › Özellik antrenmanı): kulübün puanları, sürmekte olan
   * antrenmanlar ve son bitenler. Yalnızca kulübün sahibi; aksi 403.
   */
  getAttributeTraining: endpoint({
    method: "GET",
    path: "/clubs/:clubId/attribute-training",
    params: z.object({ clubId: IdSchema }).strict(),
    response: AttributeTrainingSchema,
    access: "user",
  }),
  /**
   * Oyuncunun özellik antrenmanını başlat ya da değiştir (aynı özellikte puan değişirse ilerleme
   * korunur). 403 sahibi değil; 404 oyuncu kulüpte değil; 409 `ATTRIBUTE_TRAINING_ERROR_CODES`.
   */
  saveAttributeTraining: endpoint({
    method: "PUT",
    path: "/clubs/:clubId/attribute-training/:playerId",
    params: z.object({ clubId: IdSchema, playerId: IdSchema }).strict(),
    body: SaveAttributeTrainingBodySchema,
    response: AttributeTrainingSchema,
    access: "user",
  }),
  /** Özellik antrenmanını bitir: puanlar geri gelir, ilerleme silinir. 403; yoksa 404. */
  cancelAttributeTraining: endpoint({
    method: "DELETE",
    path: "/clubs/:clubId/attribute-training/:playerId",
    params: z.object({ clubId: IdSchema, playerId: IdSchema }).strict(),
    response: AttributeTrainingSchema,
    access: "user",
  }),
  /** Günün formu ve maça giriş kondisyonu (A takım). Yalnızca kulübün sahibi; aksi 403. */
  getSquadCondition: endpoint({
    method: "GET",
    path: "/clubs/:clubId/condition",
    params: z.object({ clubId: IdSchema }).strict(),
    response: SquadConditionSchema,
    access: "user",
  }),
  /**
   * Sıradaki maç ve rakibin dizilimi (formasyon + ilk 11; roller ve talimatlar gizli). Yalnızca
   * kulübün sahibi; aksi 403. Sezonda maç kalmadıysa `null`.
   */
  getNextOpponent: endpoint({
    method: "GET",
    path: "/clubs/:clubId/next-opponent",
    params: z.object({ clubId: IdSchema }).strict(),
    response: NextOpponentSchema.nullable(),
    access: "user",
  }),
  /**
   * Rakip analizi: sıradaki rakibin son 3 oynanmış maçında formasyon, skor ve talimatlar
   * (açıklanmış maç girdisinden). Yalnızca kulübün sahibi; aksi 403. Sıradaki maç yoksa `null`.
   */
  getOpponentAnalysis: endpoint({
    method: "GET",
    path: "/clubs/:clubId/opponent-analysis",
    params: z.object({ clubId: IdSchema }).strict(),
    response: OpponentAnalysisSchema.nullable(),
    access: "user",
  }),

  /**
   * Sıradaki maçın basın toplantısı (3 soru, verilen cevaplar, moral). Yalnızca kulübün sahibi;
   * aksi 403. Sezonda maç kalmadıysa `null`.
   */
  getPressConference: endpoint({
    method: "GET",
    path: "/clubs/:clubId/press-conference",
    params: z.object({ clubId: IdSchema }).strict(),
    response: PressConferenceSchema.nullable(),
    access: "user",
  }),
  /**
   * Bir soruya cevap verir (değiştirilemez). Yalnızca sahibi (aksi 403). 409:
   * `already_answered`, `press_closed`, `stale_fixture`; 404 `not_found`.
   */
  /** Haftanın golü: son haftanın adayları (oylar kapanana kadar gizli) ve sezonun kazananları. */
  getGoalOfWeek: endpoint({
    method: "GET",
    path: "/goal-of-week",
    response: GoalOfWeekOverviewSchema,
    access: "user",
  }),
  /**
   * Haftanın golüne oy (haftada 1, kapanana kadar değiştirilebilir). 409 `voting_closed`,
   * 409 `own_club_goal`, 404 `not_candidate`.
   */
  voteGoalOfWeek: endpoint({
    method: "POST",
    path: "/goal-of-week/votes",
    body: VoteGoalOfWeekBodySchema,
    response: GoalOfWeekSchema,
    access: "user",
  }),
  answerPressQuestion: endpoint({
    method: "POST",
    path: "/clubs/:clubId/press-conference/answers",
    params: z.object({ clubId: IdSchema }).strict(),
    body: AnswerPressBodySchema,
    response: PressConferenceSchema,
    access: "user",
  }),

  // --- Tesisler ---
  /** Stadyum ve altyapı seviyeleri (herkese açık; `available` yalnızca sahibine). */
  /** Kulüp müzesi: kupa dolabı, efsaneler, rekorlar (bütün lig üyelerine açık). 404 `not_found`. */
  getClubMuseum: endpoint({
    method: "GET",
    path: "/clubs/:clubId/museum",
    params: z.object({ clubId: IdSchema }).strict(),
    response: ClubMuseumSchema,
    access: "user",
  }),
  getClubFacilities: endpoint({
    method: "GET",
    path: "/clubs/:clubId/facilities",
    params: z.object({ clubId: IdSchema }).strict(),
    response: ClubFacilitiesSchema,
    access: "user",
  }),
  /**
   * Bir seviye yükseltme başlatır; bedel peşin düşer. Yalnızca sahibi (aksi 403). 409:
   * `max_level`, `under_construction`, `insufficient_funds`.
   */
  upgradeFacility: endpoint({
    method: "POST",
    path: "/clubs/:clubId/facilities/:kind/upgrade",
    params: z.object({ clubId: IdSchema, kind: FacilityKindSchema }).strict(),
    response: ClubFacilitiesSchema,
    access: "user",
  }),
  /** Scout ağını bir seviye yükselt (stadyum ve altyapıyla aynı kurallar ve hatalar). */
  upgradeScoutNetwork: endpoint({
    method: "POST",
    path: "/clubs/:clubId/facilities/scout-network/upgrade",
    params: z.object({ clubId: IdSchema }).strict(),
    response: ClubFacilitiesSchema,
    access: "user",
  }),

  // --- Finans ---
  /** Tüm kulüplerin herkese açık finans özeti (bütçe, maaş / tavan). */
  listFinances: endpoint({
    method: "GET",
    path: "/finances",
    response: z.array(ClubFinanceSummarySchema),
    access: "user",
  }),
  /** Kulübün finans ayrıntısı; yalnızca kulübün sahibi, aksi 403. */
  getClubFinance: endpoint({
    method: "GET",
    path: "/clubs/:clubId/finance",
    params: z.object({ clubId: IdSchema }).strict(),
    response: ClubFinanceDetailSchema,
    access: "user",
  }),

  // --- Kredi (bkz. loan.ts) ---
  /** Kulübün kredisi ve kredi koşulları. Yalnızca kulübün sahibi (403). */
  getClubLoan: endpoint({
    method: "GET",
    path: "/clubs/:clubId/loan",
    params: z.object({ clubId: IdSchema }).strict(),
    response: LoanStateSchema,
    access: "user",
  }),
  /** Kredi çek: para hemen bütçeye girer. Yalnızca kulübün sahibi (403); 409 `LOAN_ERROR_CODES`. */
  takeLoan: endpoint({
    method: "POST",
    path: "/clubs/:clubId/loan",
    params: z.object({ clubId: IdSchema }).strict(),
    body: TakeLoanBodySchema,
    response: LoanStateSchema,
    access: "user",
  }),
  /**
   * Erken ödeme (bir kısmı ya da tamamı; taksitli planda önce gecikmiş taksit). Yalnızca kulübün
   * sahibi (403); 409 `LOAN_ERROR_CODES`.
   */
  repayLoan: endpoint({
    method: "POST",
    path: "/clubs/:clubId/loan/repayment",
    params: z.object({ clubId: IdSchema }).strict(),
    body: RepayLoanBodySchema,
    response: LoanStateSchema,
    access: "user",
  }),

  // --- Sponsor ---
  /** Bu sezon sponsoru olan kulüplerin sponsor adı (herkese açık). */
  listSponsors: endpoint({
    method: "GET",
    path: "/sponsors",
    response: ClubSponsorsSchema,
    access: "user",
  }),
  /** Kulübün bu sezonki sponsor teklifleri ve seçimi; yalnızca kulübün sahibi, aksi 403. */
  getClubSponsor: endpoint({
    method: "GET",
    path: "/clubs/:clubId/sponsor",
    params: z.object({ clubId: IdSchema }).strict(),
    response: ClubSponsorStateSchema,
    access: "user",
  }),
  /**
   * Teklif seç (yalnızca kulübün sahibi, 403). Peşin tutar hemen bütçeye girer. 409
   * `SPONSOR_ERROR_CODES` (bkz. sponsor.ts).
   */
  chooseSponsor: endpoint({
    method: "POST",
    path: "/clubs/:clubId/sponsor",
    params: z.object({ clubId: IdSchema }).strict(),
    body: ChooseSponsorBodySchema,
    response: ClubSponsorStateSchema,
    access: "user",
  }),

  // --- Transfer açık artırması ---
  /** Açık (yoksa planlanmış ya da son biten) açık artırma, havuz ve kulübün para durumu. */
  getAuction: endpoint({
    method: "GET",
    path: "/auction",
    response: AuctionStateSchema,
    access: "user",
  }),
  /** Teklif ver. 409: `BID_ERROR_CODES`; 404 `not_found`. */
  placeBid: endpoint({
    method: "POST",
    path: "/auction/lots/:lotId/bids",
    params: z.object({ lotId: IdSchema }).strict(),
    body: PlaceBidBodySchema,
    response: PlaceBidResponseSchema,
    access: "user",
  }),
  /**
   * Kendi oyuncunu sıradaki / açık transfer dönemine koy. Yalnızca kulübün sahibi (403); hatalar
   * 409 `LISTING_ERROR_CODES` (bkz. auction.ts).
   */
  listPlayer: endpoint({
    method: "POST",
    path: "/clubs/:clubId/players/:playerId/listing",
    params: z.object({ clubId: IdSchema, playerId: IdSchema }).strict(),
    response: ListPlayerResponseSchema,
    access: "user",
  }),
  /** Havuza koyduğun oyuncuyu geri al (yalnızca dönem açılmadan önce; 409 `listing_started`). */
  unlistPlayer: endpoint({
    method: "DELETE",
    path: "/clubs/:clubId/players/:playerId/listing",
    params: z.object({ clubId: IdSchema, playerId: IdSchema }).strict(),
    response: OkSchema,
    access: "user",
  }),
  /**
   * Sözleşmesinin son sezonundaki oyuncunun sözleşmesini yenile. Yalnızca kulübün sahibi (403);
   * hatalar 409 `SQUAD_CONTRACT_ERROR_CODES` (bkz. finance.ts).
   */
  renewContract: endpoint({
    method: "POST",
    path: "/clubs/:clubId/players/:playerId/renewal",
    params: z.object({ clubId: IdSchema, playerId: IdSchema }).strict(),
    response: RenewContractResponseSchema,
    access: "user",
  }),
  /** Oyuncuyu serbest bırak (tazminat: kalan sözleşmenin yarısı). Yalnızca kulübün sahibi (403). */
  releasePlayer: endpoint({
    method: "POST",
    path: "/clubs/:clubId/players/:playerId/release",
    params: z.object({ clubId: IdSchema, playerId: IdSchema }).strict(),
    response: ReleasePlayerResponseSchema,
    access: "user",
  }),
  /**
   * Oyuncuyu lige direkt sat: taban fiyatın %75'i hemen bütçeye girer, oyuncu sıradaki transfer
   * döneminin havuzuna düşer. Yalnızca kulübün sahibi (403); hatalar 409
   * `SQUAD_CONTRACT_ERROR_CODES` (bkz. finance.ts).
   */
  sellPlayer: endpoint({
    method: "POST",
    path: "/clubs/:clubId/players/:playerId/sale",
    params: z.object({ clubId: IdSchema, playerId: IdSchema }).strict(),
    response: SellPlayerResponseSchema,
    access: "user",
  }),

  // --- Takas ve doğrudan satış (bkz. trade.ts) ---
  /** Kulübün gelen ve giden teklifleri (yeniden eskiye). Yalnızca kulübün sahibi (403). */
  listClubTrades: endpoint({
    method: "GET",
    path: "/clubs/:clubId/trades",
    params: z.object({ clubId: IdSchema }).strict(),
    response: ClubTradesSchema,
    access: "user",
  }),
  /**
   * Teklif hazırlama: iki kulübün A takımları, taban fiyatlar, kural sayıları. Yalnızca kulübün
   * sahibi (403); karşı kulüp bot ya da menajersizse 409 `invalid_partner`.
   */
  getTradeBoard: endpoint({
    method: "GET",
    path: "/clubs/:clubId/trades/board/:partnerClubId",
    params: z.object({ clubId: IdSchema, partnerClubId: IdSchema }).strict(),
    response: TradeBoardSchema,
    access: "user",
  }),
  /** Teklif gönder. Yalnızca kulübün sahibi (403); hatalar 409 `TRADE_ERROR_CODES`. */
  proposeTrade: endpoint({
    method: "POST",
    path: "/clubs/:clubId/trades",
    params: z.object({ clubId: IdSchema }).strict(),
    body: ProposeTradeBodySchema,
    response: TradeSchema,
    access: "user",
  }),
  /** Gelen teklifi kabul et: takas hemen gerçekleşir. Yalnızca karşı taraf; 409 `TRADE_ERROR_CODES`. */
  acceptTrade: endpoint({
    method: "POST",
    path: "/clubs/:clubId/trades/:tradeId/accept",
    params: z.object({ clubId: IdSchema, tradeId: IdSchema }).strict(),
    response: TradeSchema,
    access: "user",
  }),
  /** Gelen teklifi reddet. Yalnızca karşı taraf; 409 `not_pending`. */
  rejectTrade: endpoint({
    method: "POST",
    path: "/clubs/:clubId/trades/:tradeId/reject",
    params: z.object({ clubId: IdSchema, tradeId: IdSchema }).strict(),
    response: TradeSchema,
    access: "user",
  }),
  /** Gönderdiğin teklifi geri çek (kabul edilene kadar). Yalnızca gönderen; 409 `not_pending`. */
  withdrawTrade: endpoint({
    method: "POST",
    path: "/clubs/:clubId/trades/:tradeId/withdraw",
    params: z.object({ clubId: IdSchema, tradeId: IdSchema }).strict(),
    response: TradeSchema,
    access: "user",
  }),

  // --- Dostluk maçı (bkz. friendly.ts) ---
  /** Herkese açık: kabul edilmiş yaklaşan, canlı ve son 7 günde oynanan dostluk maçları. */
  listFriendlies: endpoint({
    method: "GET",
    path: "/friendlies",
    response: PublicFriendliesSchema,
    access: "user",
  }),
  /** Kulübün gelen ve giden teklifleri ile maçları ve kurallar. Yalnızca kulübün sahibi (403). */
  listClubFriendlies: endpoint({
    method: "GET",
    path: "/clubs/:clubId/friendlies",
    params: z.object({ clubId: IdSchema }).strict(),
    response: ClubFriendliesSchema,
    access: "user",
  }),
  /** Dostluk maçı teklif et. Yalnızca kulübün sahibi (403); hatalar 409 `FRIENDLY_ERROR_CODES`. */
  proposeFriendly: endpoint({
    method: "POST",
    path: "/clubs/:clubId/friendlies",
    params: z.object({ clubId: IdSchema }).strict(),
    body: ProposeFriendlyBodySchema,
    response: FriendlySchema,
    access: "user",
  }),
  /** Gelen teklifi kabul et: maç takvime girer. Yalnızca karşı taraf; 409 `FRIENDLY_ERROR_CODES`. */
  acceptFriendly: endpoint({
    method: "POST",
    path: "/clubs/:clubId/friendlies/:friendlyId/accept",
    params: z.object({ clubId: IdSchema, friendlyId: IdSchema }).strict(),
    response: FriendlySchema,
    access: "user",
  }),
  /** Gelen teklifi reddet. Yalnızca karşı taraf; 409 `not_pending`. */
  rejectFriendly: endpoint({
    method: "POST",
    path: "/clubs/:clubId/friendlies/:friendlyId/reject",
    params: z.object({ clubId: IdSchema, friendlyId: IdSchema }).strict(),
    response: FriendlySchema,
    access: "user",
  }),
  /** Gönderdiğin teklifi geri çek (kabul edilene kadar). Yalnızca gönderen; 409 `not_pending`. */
  withdrawFriendly: endpoint({
    method: "POST",
    path: "/clubs/:clubId/friendlies/:friendlyId/withdraw",
    params: z.object({ clubId: IdSchema, friendlyId: IdSchema }).strict(),
    response: FriendlySchema,
    access: "user",
  }),

  // --- Analist (GAME_DESIGN › Analist; analyst.ts) ---
  /** Tüm kulüplerin analistleri (herkese açık bilgi). */
  listAnalysts: endpoint({
    method: "GET",
    path: "/analysts",
    response: z.array(AnalystPublicSchema),
    access: "user",
  }),
  /** Kulübün analisti ve sözleşmesi; yalnızca sahibi, aksi 403. */
  getClubAnalyst: endpoint({
    method: "GET",
    path: "/clubs/:clubId/analyst",
    params: z.object({ clubId: IdSchema }).strict(),
    response: ClubAnalystSchema,
    access: "user",
  }),
  /** Analisti kov (kalan maaşın yarısı). 403 sahibi değil; 409 `FIRE_ANALYST_ERROR_CODES`. */
  fireAnalyst: endpoint({
    method: "DELETE",
    path: "/clubs/:clubId/analyst",
    params: z.object({ clubId: IdSchema }).strict(),
    response: ClubAnalystSchema,
    access: "user",
  }),
  /** Haftalık analist aday listesi; yalnızca sahibi, aksi 403. */
  getAnalystShortlist: endpoint({
    method: "GET",
    path: "/clubs/:clubId/analyst/shortlist",
    params: z.object({ clubId: IdSchema }).strict(),
    response: AnalystShortlistSchema,
    access: "user",
  }),
  /** Listeden analistle anlaş. 403; 404 `candidate_not_found`; 409 `SIGN_ANALYST_ERROR_CODES`. */
  signAnalyst: endpoint({
    method: "POST",
    path: "/clubs/:clubId/analyst/shortlist/:candidateId",
    params: z.object({ clubId: IdSchema, candidateId: IdSchema }).strict(),
    body: SignAnalystBodySchema,
    response: ClubAnalystSchema,
    access: "user",
  }),
  /**
   * Bir maçın analist raporu (kulübün oynadığı, kesinleşmiş maç). Yalnızca sahibi, aksi 403;
   * maç bulunamaz ya da kulübün değilse 404. Maç sırasında analist yoksa ya da maç bitmediyse null.
   */
  getAnalystMatchReport: endpoint({
    method: "GET",
    path: "/clubs/:clubId/analyst/reports/:fixtureId",
    params: z.object({ clubId: IdSchema, fixtureId: IdSchema }).strict(),
    response: AnalystMatchReportSchema.nullable(),
    access: "user",
  }),
  /**
   * "Planın tuttu mu?" kartı (bitmiş maç; `plan-review.ts`). Yalnızca sahibi, aksi 403. Analisti
   * olmayan kulübe kısa hâli; maç kulübün değilse, bitmediyse ya da eski kayıtta veri yoksa null.
   */
  getPlanReview: endpoint({
    method: "GET",
    path: "/clubs/:clubId/plan-review/:fixtureId",
    params: z.object({ clubId: IdSchema, fixtureId: IdSchema }).strict(),
    response: PlanReviewSchema.nullable(),
    access: "user",
  }),
  /** Sıradaki rakip için analist raporu; yalnızca sahibi. Analist ya da sıradaki maç yoksa null. */
  getAnalystOpponentReport: endpoint({
    method: "GET",
    path: "/clubs/:clubId/analyst/opponent",
    params: z.object({ clubId: IdSchema }).strict(),
    response: AnalystOpponentReportSchema.nullable(),
    access: "user",
  }),

  // --- Antrenör ---
  /** Tüm kulüplerin hocaları (herkese açık bilgi; maaş ve sözleşme yok). */
  listCoaches: endpoint({
    method: "GET",
    path: "/coaches",
    response: z.array(CoachPublicSchema),
    access: "user",
  }),
  /** Kulübün hocası ve sözleşmesi; yalnızca kulübün sahibi, aksi 403. */
  getClubCoach: endpoint({
    method: "GET",
    path: "/clubs/:clubId/coach",
    params: z.object({ clubId: IdSchema }).strict(),
    response: ClubCoachSchema,
    access: "user",
  }),
  /** Hocayı kov (tazminat: kalan maaşın yarısı). 403 sahibi değil; 409 `FIRE_COACH_ERROR_CODES`. */
  fireCoach: endpoint({
    method: "DELETE",
    path: "/clubs/:clubId/coach",
    params: z.object({ clubId: IdSchema }).strict(),
    response: ClubCoachSchema,
    access: "user",
  }),
  /**
   * Kulübün haftalık antrenör aday listesi (doğrudan anlaşma; coach.ts › `CoachShortlistSchema`).
   * Yalnızca sahibine; 403 başkası.
   */
  getCoachShortlist: endpoint({
    method: "GET",
    path: "/clubs/:clubId/coach/shortlist",
    params: z.object({ clubId: IdSchema }).strict(),
    response: CoachShortlistSchema,
    access: "user",
  }),
  /**
   * Listeden bir adayla anlaş. 403 sahibi değil; 404 `candidate_not_found`; 409
   * `SIGN_COACH_ERROR_CODES`. Yanıt kulübün yeni antrenörü.
   */
  signCoach: endpoint({
    method: "POST",
    path: "/clubs/:clubId/coach/shortlist/:candidateId",
    params: z.object({ clubId: IdSchema, candidateId: IdSchema }).strict(),
    body: SignCoachBodySchema,
    response: ClubCoachSchema,
    access: "user",
  }),

  // --- Genç yetenek avcısı (antrenörle aynı kurallar; bkz. scout.ts) ---
  /** Tüm kulüplerin avcıları (herkese açık bilgi; maaş ve sözleşme yok). */
  listScouts: endpoint({
    method: "GET",
    path: "/scouts",
    response: z.array(ScoutPublicSchema),
    access: "user",
  }),
  /** Kulübün avcısı, sözleşmesi ve gelecek gençlerin beklenen kalitesi; yalnızca sahibi, aksi 403. */
  getClubScout: endpoint({
    method: "GET",
    path: "/clubs/:clubId/scout",
    params: z.object({ clubId: IdSchema }).strict(),
    response: ClubScoutSchema,
    access: "user",
  }),
  /** Avcıyı gönder (tazminat: kalan maaşın yarısı). 403 sahibi değil; 409 `FIRE_SCOUT_ERROR_CODES`. */
  fireScout: endpoint({
    method: "DELETE",
    path: "/clubs/:clubId/scout",
    params: z.object({ clubId: IdSchema }).strict(),
    response: ClubScoutSchema,
    access: "user",
  }),
  /**
   * Kulübün haftalık avcı aday listesi (doğrudan anlaşma; scout.ts › `ScoutShortlistSchema`).
   * Yalnızca sahibi (403).
   */
  getScoutShortlist: endpoint({
    method: "GET",
    path: "/clubs/:clubId/scout/shortlist",
    params: z.object({ clubId: IdSchema }).strict(),
    response: ScoutShortlistSchema,
    access: "user",
  }),
  /** Listeden bir avcıyla anlaş. 403; 404 `candidate_not_found`; 409 `SIGN_SCOUT_ERROR_CODES`. */
  signScout: endpoint({
    method: "POST",
    path: "/clubs/:clubId/scout/shortlist/:candidateId",
    params: z.object({ clubId: IdSchema, candidateId: IdSchema }).strict(),
    body: SignScoutBodySchema,
    response: ClubScoutSchema,
    access: "user",
  }),

  // --- PAF takım ---
  /** PAF'ın ayrı antrenman odağı (Halit kararı); A takımla aynı seçenekler ve çarpanlar. Yalnızca sahibi. */
  getYouthTraining: endpoint({
    method: "GET",
    path: "/clubs/:clubId/youth/training",
    params: z.object({ clubId: IdSchema }).strict(),
    response: ClubTrainingSchema,
    access: "user",
  }),
  saveYouthTraining: endpoint({
    method: "PUT",
    path: "/clubs/:clubId/youth/training",
    params: z.object({ clubId: IdSchema }).strict(),
    body: SaveTrainingBodySchema,
    response: ClubTrainingSchema,
    access: "user",
  }),
  /** PAF kadrosu (herkese açık); maç kadrosu ve kararlar yalnızca sahibine, başkasına null. */
  getYouthSquad: endpoint({
    method: "GET",
    path: "/clubs/:clubId/youth",
    params: z.object({ clubId: IdSchema }).strict(),
    response: YouthSquadSchema,
    access: "user",
  }),
  /** PAF maç kadrosu (11 + en fazla 7 yedek; null = otomatik). 403; 400 `invalid_lineup`. */
  saveYouthLineup: endpoint({
    method: "PUT",
    path: "/clubs/:clubId/youth/lineup",
    params: z.object({ clubId: IdSchema }).strict(),
    body: SaveYouthLineupBodySchema,
    response: YouthSquadSchema,
    access: "user",
  }),
  /** Oyuncuyu A takıma al ya da PAF'a gönder. 403; 404; 409 `MOVE_SQUAD_ERROR_CODES`. */
  moveSquadPlayer: endpoint({
    method: "POST",
    path: "/clubs/:clubId/players/:playerId/move",
    params: z.object({ clubId: IdSchema, playerId: IdSchema }).strict(),
    body: MoveSquadBodySchema,
    response: YouthSquadSchema,
    access: "user",
  }),
  /** 21'i geçecek genç için sezon sonu kararı. 403; 404; 409 `not_aging_out`. */
  saveAgeOutDecision: endpoint({
    method: "PUT",
    path: "/clubs/:clubId/youth/decisions/:playerId",
    params: z.object({ clubId: IdSchema, playerId: IdSchema }).strict(),
    body: SaveAgeOutDecisionBodySchema,
    response: YouthSquadSchema,
    access: "user",
  }),
  /** Avcının genç önerileri (youth.ts › `YouthProspectsSchema`). Yalnızca sahibi (403). */
  getYouthProspects: endpoint({
    method: "GET",
    path: "/clubs/:clubId/youth/prospects",
    params: z.object({ clubId: IdSchema }).strict(),
    response: YouthProspectsSchema,
    access: "user",
  }),
  /** Öneriyi PAF'a al. 403; 404 `prospect_not_found`; 409 `ACCEPT_PROSPECT_ERROR_CODES`. */
  acceptYouthProspect: endpoint({
    method: "POST",
    path: "/clubs/:clubId/youth/prospects/:prospectId",
    params: z.object({ clubId: IdSchema, prospectId: IdSchema }).strict(),
    body: AcceptYouthProspectBodySchema,
    response: YouthSquadSchema,
    access: "user",
  }),
  /** PAF ligi puan tablosu ve son haftanın sonuçları (herkese açık). */
  getYouthLeague: endpoint({
    method: "GET",
    path: "/youth-league",
    response: YouthLeagueSchema,
    access: "user",
  }),
} as const;

/** Sözleşmenin ikinci yarısı (bkz. `contract`). */
export const contractPart2 = {
  // --- Fikstür ve maçlar ---
  listFixtures: endpoint({
    method: "GET",
    path: "/fixtures",
    query: z
      .object({
        /** Sezon; verilmezse içinde bulunulan sezon. */
        season: z.coerce.number().int().min(1).optional(),
        round: z.coerce.number().int().min(1).optional(),
        clubId: IdSchema.optional(),
        /** İki lig varken yalnızca o ligin maçları. */
        division: DivisionSchema.optional(),
        /**
         * Hangi yarışmanın maçları; verilmezse yalnızca lig. Kupada `round` kupa turunun sırasıdır
         * (admin maç yönetimi kupa ve play-off maçlarını bununla listeler).
         */
        competition: CompetitionSchema.optional(),
      })
      .strict(),
    response: z.array(FixtureSchema),
    access: "public",
  }),
  /**
   * Herkese açık işlem kaydı (lig üyeleri görür; Halit kararı). En yeniden eskiye, sayfalı.
   * Sunucu e-posta, davet kodu ve gizli oyuncu değerlerini döndürmez (şema da reddeder).
   */
  /**
   * Lig kupası: turlar, eşleşmeler, sonuçlar ve kural sayıları. `season` verilmezse güncel sezon.
   * Kupa maçları `listFixtures` yanıtında varsayılan olarak yoktur (`competition: "cup"` ile gelir);
   * maç ekranı `getMatch` ile açılır.
   */
  getCup: endpoint({
    method: "GET",
    path: "/cup",
    query: CupQuerySchema,
    response: CupSchema,
    access: "user",
  }),
  // --- Salı Turnuvası (bkz. tournament.ts) ---
  /**
   * Turnuva sayfası (bütün lig üyelerine açık): kaydı açık ya da oynanan turnuva (katılanlar,
   * eşleşmeler), son biten turnuva ve kurallar. Turnuva maçları `listFixtures` yanıtında
   * varsayılan olarak yoktur (`competition: "tournament"` ile gelir); maç ekranı `getMatch` ile açılır.
   */
  getTournament: endpoint({
    method: "GET",
    path: "/tournament",
    response: TournamentOverviewSchema,
    access: "user",
  }),
  /** Oynanmış turnuvalar, yeniden eskiye (en çok `TOURNAMENT_HISTORY_LIMIT`). */
  listTournaments: endpoint({
    method: "GET",
    path: "/tournaments",
    response: TournamentHistorySchema,
    access: "user",
  }),
  /** Bir turnuvanın ayrıntısı (geçmiş turnuvanın eşleşmeleri). 404 `not_found`. */
  getTournamentById: endpoint({
    method: "GET",
    path: "/tournaments/:tournamentId",
    params: z.object({ tournamentId: IdSchema }).strict(),
    response: TournamentSchema,
    access: "user",
  }),
  /**
   * Kaydı açık turnuvaya katıl. Yalnızca kulübün sahibi (403); 409 `tournament_closed`,
   * `not_eligible` (`TOURNAMENT_ERROR_CODES`). Zaten katıldıysa bir şey değişmez.
   */
  joinTournament: endpoint({
    method: "POST",
    path: "/clubs/:clubId/tournament/join",
    params: z.object({ clubId: IdSchema }).strict(),
    response: TournamentSchema,
    access: "user",
  }),
  /** Katılmaktan vazgeç (kayıt kapanana kadar). Yalnızca kulübün sahibi (403); 409 `tournament_closed`. */
  leaveTournament: endpoint({
    method: "POST",
    path: "/clubs/:clubId/tournament/leave",
    params: z.object({ clubId: IdSchema }).strict(),
    response: TournamentSchema,
    access: "user",
  }),
  /** Menajerin jeton cüzdanı (kişisel hesap; kulüp kasasından ayrı). */
  getWallet: endpoint({ method: "GET", path: "/wallet", response: WalletSchema, access: "user" }),
  /** İddia bülteni: kuponu henüz kapanmamış maçlar ve oranlar. */
  getBettingBoard: endpoint({
    method: "GET",
    path: "/betting/board",
    response: BettingBoardSchema,
    access: "user",
  }),
  /** Menajerin kuponları (yeniden eskiye; sonuçlanmışlar dahil). */
  listCoupons: endpoint({
    method: "GET",
    path: "/betting/coupons",
    response: CouponsSchema,
    access: "user",
  }),
  /**
   * Kupon oyna: jeton düşer, oranlar sabitlenir. 409 `betting_closed`, `insufficient_balance`,
   * `own_match_restricted`; 400 `invalid_coupon` (banko sayısı, aynı maç, yatırılan sınırı,
   * bilinmeyen seçim).
   */
  placeCoupon: endpoint({
    method: "POST",
    path: "/betting/coupons",
    body: PlaceCouponBodySchema,
    response: CouponSchema,
    access: "user",
  }),
  /** Canlı iddia bülteni: canlı maçlar, anlık oranlar (birkaç saniyede bir değişir). */
  getLiveBoard: endpoint({
    method: "GET",
    path: "/betting/live",
    response: LiveBoardSchema,
    access: "user",
  }),
  /** Canlı bahislerim (yeniden eskiye). */
  listLiveBets: endpoint({
    method: "GET",
    path: "/betting/live/bets",
    response: LiveBetsSchema,
    access: "user",
  }),
  /**
   * Canlı bahis (tekli): jeton düşer, oran sabitlenir. 409 `betting_closed`, `odds_changed`,
   * `insufficient_balance`, `own_match_restricted`; 400 `invalid_bet`.
   */
  placeLiveBet: endpoint({
    method: "POST",
    path: "/betting/live/bets",
    body: PlaceLiveBetBodySchema,
    response: LiveBetSchema,
    access: "user",
  }),
  /** Kara market kozmetik vitrini (katalog shared `COSMETICS`, fiyatlar kurallarda). */
  getCosmeticShop: endpoint({
    method: "GET",
    path: "/market/cosmetics",
    response: CosmeticShopSchema,
    access: "user",
  }),
  /** Kozmetik satın al: jeton düşer, eşya kalıcı olarak senin. 404 `not_found`; 409 `already_owned`, `insufficient_balance`. */
  buyCosmetic: endpoint({
    method: "POST",
    path: "/market/cosmetics/:itemId/buy",
    params: z.object({ itemId: IdSchema }).strict(),
    response: CosmeticShopSchema,
    access: "user",
  }),
  /** Kozmetik tak/çıkar ve pankart yazısı. 409 `not_owned`; 400 `wrong_slot`, `banner_text_rejected`. */
  saveLook: endpoint({
    method: "PUT",
    path: "/me/look",
    body: SaveLookBodySchema,
    response: ManagerLookSchema,
    access: "user",
  }),
  /**
   * Stadyum süsleri (GAME_DESIGN › Kara market: stadyum süsleri): kendi kulübünün süsleme ekranı.
   * Süs eşyaları kozmetik gibi `buyCosmetic` ile alınır (katalog shared `STADIUM_DECOR`, fiyat
   * `rules.prices`). Kulübü yoksa (misafir) 409 `no_club`.
   */
  getStadiumDecor: endpoint({
    method: "GET",
    path: "/clubs/mine/stadium-decor",
    response: StadiumDecorStatusSchema,
    access: "user",
  }),
  /**
   * Süsleri kaydet (seçim tümüyle değişir). 409 `no_club`, `not_owned`, `place_locked`; 400
   * `wrong_kind`, `text_too_long`, `item_required` (bkz. `decorProblem`). Küfür filtresi yok.
   */
  saveStadiumDecor: endpoint({
    method: "PUT",
    path: "/clubs/mine/stadium-decor",
    body: SaveStadiumDecorBodySchema,
    response: StadiumDecorStatusSchema,
    access: "user",
  }),
  /**
   * Özel pankart görselini yükle (1024×256, PNG ya da JPEG, 300 KB; onaysız hemen görünür).
   * Görsel `GET /clubs/:clubId/stadium-banner` adresinden sunulur. 409 `no_club`, `not_owned`
   * (özel pankart alınmamış); 400 `bad_decor_image`.
   */
  uploadDecorImage: endpoint({
    method: "PUT",
    path: "/clubs/mine/stadium-decor/image",
    body: UploadDecorImageBodySchema,
    response: StadiumDecorStatusSchema,
    access: "user",
  }),
  /**
   * Maçın donmuş süsleri (ev sahibi + deplasman); canlı 3D, tam tekrar ve gol tekrarı bununla
   * çizilir. Girdi henüz donmadıysa iki taraf da null. 404 `not_found`.
   */
  getMatchDecor: endpoint({
    method: "GET",
    path: "/matches/:fixtureId/decor",
    params: z.object({ fixtureId: IdSchema }).strict(),
    response: MatchDecorSchema,
    access: "user",
  }),
  /** Menajeri olan kulüplerin görünümü (amblem süsü, profil kartı). Herkese açık. */
  listClubLooks: endpoint({
    method: "GET",
    path: "/looks",
    response: ClubLooksSchema,
    access: "user",
  }),
  /** Kara market trol vitrini: kurallar, bakiye, savunmalar, yaptıkların ve sana yapılanlar. */
  getTrollShop: endpoint({
    method: "GET",
    path: "/market/trolls",
    response: TrollShopSchema,
    access: "user",
  }),
  /**
   * Trol yap: jeton düşer. Hedefin aynası varsa trol sana döner (`reflected`), adın açıklanır.
   * 400 `invalid_troll`, `own_club`; 404 `not_found`; 409 `no_manager`, `troll_active`,
   * `insufficient_balance`.
   */
  placeTroll: endpoint({
    method: "POST",
    path: "/market/trolls",
    body: PlaceTrollBodySchema,
    response: PlaceTrollResultSchema,
    access: "user",
  }),
  /** Ayna al. 409 `defense_active`, `insufficient_balance`. */
  buyDefense: endpoint({
    method: "POST",
    path: "/market/defenses/:kind",
    params: z.object({ kind: DefenseKindSchema }).strict(),
    response: TrollShopSchema,
    access: "user",
  }),
  /** Görünüşe uygulanan etkin troller (yalan haber hariç). Herkese açık, yazar yok. */
  listActiveTrolls: endpoint({
    method: "GET",
    path: "/trolls/active",
    response: TrollEffectsSchema,
    access: "user",
  }),
  /** Admin: etkin troller, yazarıyla. */
  adminListTrolls: endpoint({
    method: "GET",
    path: "/admin/trolls",
    response: AdminTrollsSchema,
    access: "admin",
  }),
  /** Admin: trolü kaldırır (yalan haberse haber de silinir; işlem kaydına düşer). */
  /**
   * Admin: yüklenen armayı kaldırır (kulüp kısaltmalı rozete döner, menajer o sezon yeniden seçebilir).
   * Yüklenmiş arma yoksa 404 `not_found`. İşlem kaydı `club.crest.remove` (`after.reason`).
   */
  adminRemoveCrest: endpoint({
    method: "POST",
    path: "/admin/clubs/:clubId/crest/remove",
    params: z.object({ clubId: IdSchema }).strict(),
    body: AdminRemoveCrestBodySchema,
    response: OkSchema,
    access: "admin",
  }),
  /**
   * Admin: formanın yüklenen görselini kaldırır (vitrinde şablon görünür; menajerin bir sonraki
   * şablon değişikliği hak harcamaz). Hangi yüz `body.side` ile seçilir (verilmezse ön yüz).
   * Görsel yoksa 404 `not_found`. İşlem kaydı `club.kit.image.remove` (`after`: `kind`, `side`,
   * `reason`).
   */
  adminRemoveKitImage: endpoint({
    method: "POST",
    path: "/admin/clubs/:clubId/kits/:kind/image/remove",
    params: z.object({ clubId: IdSchema, kind: KitKindSchema }).strict(),
    body: AdminRemoveKitImageBodySchema,
    response: OkSchema,
    access: "admin",
  }),
  /**
   * Admin: yüklenen maskot görselini kaldırır (kulübün maskotu kalmaz, menajer o sezon yeniden
   * seçebilir). Yüklenmiş görsel yoksa 404 `not_found`. İşlem kaydı `club.mascot.remove`.
   */
  adminRemoveMascot: endpoint({
    method: "POST",
    path: "/admin/clubs/:clubId/mascot/remove",
    params: z.object({ clubId: IdSchema }).strict(),
    body: AdminRemoveCrestBodySchema,
    response: OkSchema,
    access: "admin",
  }),
  /**
   * Admin: yüklenen marşı ya da gol müziğini kaldırır (kulübün o parçası kalmaz, menajer yeniden
   * seçebilir). Yüklenmiş dosya yoksa 404 `not_found`. İşlem kaydı `club.song.remove`
   * (`after`: `kind`, `reason`).
   */
  adminRemoveClubSong: endpoint({
    method: "POST",
    path: "/admin/clubs/:clubId/songs/:kind/remove",
    params: z.object({ clubId: IdSchema, kind: ClubSongKindSchema }).strict(),
    body: AdminRemoveCrestBodySchema,
    response: OkSchema,
    access: "admin",
  }),
  /**
   * Admin: kulübün sloganını kaldırır. Slogan yoksa 404 `not_found`. İşlem kaydı
   * `club.slogan.remove` (`before.slogan`, `after.reason`).
   */
  adminRemoveSlogan: endpoint({
    method: "POST",
    path: "/admin/clubs/:clubId/slogan/remove",
    params: z.object({ clubId: IdSchema }).strict(),
    body: AdminRemoveCrestBodySchema,
    response: OkSchema,
    access: "admin",
  }),
  adminRemoveTroll: endpoint({
    method: "POST",
    path: "/admin/trolls/:trollId/remove",
    params: z.object({ trollId: IdSchema }).strict(),
    body: AdminRemoveTrollBodySchema,
    response: OkSchema,
    access: "admin",
  }),
  /**
   * Admin: stadyum süsünün yazısını (`target` bir yer) ya da özel pankart görselini (`image`)
   * gerekçeyle siler; oynanmış maçların donmuş kopyalarından da kalkar. Yazı ya da görsel yoksa
   * 404 `not_found`. İşlem kaydı `club.decor.clear` (`before`, `after`: `target`, `reason`).
   */
  adminClearDecor: endpoint({
    method: "POST",
    path: "/admin/clubs/:clubId/stadium-decor/clear",
    params: z.object({ clubId: IdSchema }).strict(),
    body: AdminClearDecorBodySchema,
    response: OkSchema,
    access: "admin",
  }),
  /** Admin: uygunsuz pankart yazısını siler (işlem kaydına düşer). */
  adminClearBanner: endpoint({
    method: "POST",
    path: "/admin/looks/:userId/clear-banner",
    params: z.object({ userId: IdSchema }).strict(),
    body: AdminClearBannerBodySchema,
    response: OkSchema,
    access: "admin",
  }),
  listManagerActivity: endpoint({
    method: "GET",
    path: "/voice/managers",
    response: ManagerActivitySchema,
    access: "user",
  }),
  /** Menajerin kendi son görülmesini gizlemesi (herkese açık tercih). 403: misafir. */
  setLastSeenHidden: endpoint({
    method: "PUT",
    path: "/me/last-seen",
    body: SetLastSeenHiddenBodySchema,
    response: SetLastSeenHiddenBodySchema,
    access: "user",
  }),
  /** Sesli odalar: lig odası ve maç odaları (açık ya da 24 saat içinde açılacak). */
  listVoiceRooms: endpoint({
    method: "GET",
    path: "/voice/rooms",
    response: VoiceRoomsSchema,
    access: "user",
  }),
  /**
   * Odaya katılmak için kısa ömürlü LiveKit token'ı. Lig ve maç odasında herkes konuşur
   * (`canSpeak: true`; Halit kararı 2026-12-03). 409 `room_closed`, 403 `voice_kicked`, 404 `not_found`.
   */
  joinVoiceRoom: endpoint({
    method: "POST",
    path: "/voice/rooms/:roomId/token",
    params: z.object({ roomId: IdSchema }).strict(),
    response: VoiceTokenSchema,
    access: "user",
  }),
  /** Sezon sonu ödülleri: adaylar, oylama ve tören (oylar kapanana kadar gizli). */
  getSeasonAwards: endpoint({
    method: "GET",
    path: "/awards",
    query: SeasonAwardsQuerySchema,
    response: SeasonAwardsSchema,
    access: "user",
  }),
  /**
   * Ödül oyu (her ödülde 1, kapanana kadar değiştirilebilir). 409 `voting_closed`,
   * 409 `own_club_player`, 404 `not_candidate`.
   */
  voteAward: endpoint({
    method: "POST",
    path: "/awards/votes",
    body: VoteAwardBodySchema,
    response: SeasonAwardsSchema,
    access: "user",
  }),
  /** Kulüpler arası gerginlik ve derbiler (herkese açık lig bilgisi). */
  listRivalries: endpoint({
    method: "GET",
    path: "/rivalries",
    response: RivalriesSchema,
    access: "user",
  }),
  /**
   * Menajerler (GAME_DESIGN › Menajer sayfası ve ikili geçmiş; bütün lig üyelerine açık): şu an
   * kulübü olan ya da en az bir maç yönetmiş herkes; galibiyete, sonra maça, sonra ada göre.
   */
  listManagers: endpoint({
    method: "GET",
    path: "/managers",
    response: z.array(ManagerSummarySchema),
    access: "user",
  }),
  /** Menajer sayfası. 404 `not_found` (kullanıcı yok ya da hiç menajerlik yapmadı). */
  getManager: endpoint({
    method: "GET",
    path: "/managers/:userId",
    params: z.object({ userId: IdSchema }).strict(),
    response: ManagerProfileSchema,
    access: "user",
  }),
  /**
   * İki menajerin ikili geçmişi; sayılar `userId` açısından. 404 `not_found` (ikisinden biri
   * menajer değil); 400 `bad_request` (ikisi aynı kişi).
   */
  getHeadToHead: endpoint({
    method: "GET",
    path: "/managers/:userId/head-to-head/:opponentUserId",
    params: z.object({ userId: IdSchema, opponentUserId: IdSchema }).strict(),
    response: HeadToHeadSchema,
    access: "user",
  }),
  /**
   * Bir maçın iki menajerinin ikili geçmişi (sıradaki maç kartı ve maç ekranı için); `manager` ev
   * sahibinin menajeridir. Menajerler, maç başladıysa o maçı yönetenler, başlamadıysa kulüplerin
   * şu anki sahipleridir. Taraflardan biri bot ya da sahipsizse `null`. 404 `not_found`.
   */
  getMatchHeadToHead: endpoint({
    method: "GET",
    path: "/matches/:fixtureId/head-to-head",
    params: z.object({ fixtureId: IdSchema }).strict(),
    response: HeadToHeadSchema.nullable(),
    access: "user",
  }),
  /**
   * Sezon hedefleri (GAME_DESIGN › Sezon hedefi; bütün lig üyelerine açık): sezonda seçilen
   * hedefler ve ilerlemeleri, seçimin açık olup olmadığı, soran menajerin seçenekleri. `season`
   * verilmezse içinde bulunulan sezon. Sezon hiç başlamadıysa boş liste döner (404 değil).
   */
  getSeasonGoals: endpoint({
    method: "GET",
    path: "/season-goals",
    query: SeasonGoalsQuerySchema,
    response: SeasonGoalsSchema,
    access: "user",
  }),
  /**
   * Sezon hedefini seç (sezonun ilk lig maçı başlayana kadar; o ana kadar değiştirilebilir).
   * Yalnızca kulübün sahibi (403). 409 `SEASON_GOAL_ERROR_CODES`.
   */
  setSeasonGoal: endpoint({
    method: "PUT",
    path: "/clubs/:clubId/season-goal",
    params: z.object({ clubId: IdSchema }).strict(),
    body: SetSeasonGoalBodySchema,
    response: SeasonGoalSchema,
    access: "user",
  }),
  /**
   * Maç önü: yaklaşan maçın iki takımının muhtemel dizilimi (formasyon + ilk 11, kayıtlı ya da
   * otomatik). Bütün lig üyelerine açık. Maç başladıysa, oynandıysa ya da ertelendiyse `null`.
   * 404 `not_found`.
   */
  getMatchPreview: endpoint({
    method: "GET",
    path: "/matches/:fixtureId/preview",
    params: z.object({ fixtureId: IdSchema }).strict(),
    response: MatchPreviewSchema.nullable(),
    access: "user",
  }),
  /** Lig haber akışı (en yeniden eskiye). `clubId` ve `kind` ile süzülebilir. */
  listNews: endpoint({
    method: "GET",
    path: "/news",
    query: NewsQuerySchema,
    response: NewsPageSchema,
    access: "user",
  }),

  // --- Zincirleme kayıt (bkz. seal.ts) ---
  /** Son günlerin mühürleri (yeniden eskiye, en çok `SEAL_LIST_LIMIT`). */
  listSeals: endpoint({
    method: "GET",
    path: "/seals",
    response: z.array(DailySealSchema),
    access: "user",
  }),
  /** Bir günün mührü ve kayıt özetleri (yeniden hesaplamak için); yoksa 404. */
  getSeal: endpoint({
    method: "GET",
    path: "/seals/:day",
    params: z.object({ day: SealDaySchema }).strict(),
    response: DailySealDetailSchema,
    access: "user",
  }),
  /** Sosyal akış (Haberler › Sosyal; feed.ts): en yeniden eskiye, imleçli. */
  listFeed: endpoint({
    method: "GET",
    path: "/feed",
    query: FeedQuerySchema,
    response: FeedPageSchema,
    access: "user",
  }),
  /** Ana sayfa "Ligde konuşulan": son konuşulan paylaşım ve son arkadaş yorumu. */
  getFeedHighlight: endpoint({
    method: "GET",
    path: "/feed/highlight",
    response: FeedHighlightSchema,
    access: "user",
  }),
  /** Tek paylaşım ve bütün yorumları (en çok `FEED_COMMENTS_MAX`). Yoksa 404. */
  getFeedPost: endpoint({
    method: "GET",
    path: "/feed/:postId",
    params: z.object({ postId: IdSchema }).strict(),
    response: FeedPostSchema,
    access: "user",
  }),
  /** Paylaşıma yorum yaz. 404 paylaşım yok; 429 `comment_too_fast`. */
  createFeedComment: endpoint({
    method: "POST",
    path: "/feed/:postId/comments",
    params: z.object({ postId: IdSchema }).strict(),
    body: CreateFeedCommentBodySchema,
    response: FeedCommentSchema,
    access: "user",
  }),
  /** Kendi yorumunu sil. 403 başkasının yorumu (admin `removeFeedComment` kullanır); yoksa 404. */
  deleteFeedComment: endpoint({
    method: "DELETE",
    path: "/feed/comments/:commentId",
    params: z.object({ commentId: IdSchema }).strict(),
    response: OkSchema,
    access: "user",
  }),
  /** Paylaşımı beğen (zaten beğendiysen değişmez). Yoksa 404. */
  likeFeedPost: endpoint({
    method: "PUT",
    path: "/feed/:postId/like",
    params: z.object({ postId: IdSchema }).strict(),
    response: FeedLikeSchema,
    access: "user",
  }),
  /** Beğeniyi geri al. Yoksa 404. */
  unlikeFeedPost: endpoint({
    method: "DELETE",
    path: "/feed/:postId/like",
    params: z.object({ postId: IdSchema }).strict(),
    response: FeedLikeSchema,
    access: "user",
  }),
  /** Admin: bir yorumu gerekçeyle kaldır (işlem kaydı `feed.comment.remove`). Yoksa 404. */
  removeFeedComment: endpoint({
    method: "POST",
    path: "/admin/feed/comments/:commentId/remove",
    params: z.object({ commentId: IdSchema }).strict(),
    body: AdminRemoveFeedBodySchema,
    response: OkSchema,
    access: "admin",
  }),
  /**
   * Admin: bir paylaşımı yorumlarıyla birlikte gerekçeyle kaldır (işlem kaydı `feed.post.remove`);
   * yeniden yazılmaz. Yoksa 404.
   */
  removeFeedPost: endpoint({
    method: "POST",
    path: "/admin/feed/posts/:postId/remove",
    params: z.object({ postId: IdSchema }).strict(),
    body: AdminRemoveFeedBodySchema,
    response: OkSchema,
    access: "admin",
  }),
  getAuditLog: endpoint({
    method: "GET",
    path: "/audit-log",
    query: AuditLogQuerySchema,
    response: AuditLogPageSchema,
    access: "user",
  }),
  /** Puan tablosu (sunucu `computeStandings` ile hesaplar). `season` verilmezse güncel sezon. */
  getStandings: endpoint({
    method: "GET",
    path: "/standings",
    query: z
      .object({
        /** Haftalık değişim için bu hafta dahil lig tablosu. */
        throughRound: z.coerce.number().int().min(1).max(9999).optional(),
        season: z.coerce.number().int().min(1).optional(),
        /** İki lig varken o ligin tablosu; verilmezse Süper Lig (tek ligde tek tablo). */
        division: DivisionSchema.optional(),
      })
      .strict(),
    response: StandingsSchema,
    access: "public",
  }),
  /**
   * Gol ve asist krallığı (leaders.ts): yalnızca lig maçları, en fazla `LEADERS_LIMIT`. `season`
   * verilmezse güncel sezon; iki lig varken `division` (verilmezse Süper Lig).
   */
  getSeasonLeaders: endpoint({
    method: "GET",
    path: "/leaders",
    query: z
      .object({
        season: z.coerce.number().int().min(1).optional(),
        division: DivisionSchema.optional(),
      })
      .strict(),
    response: SeasonLeadersSchema,
    access: "public",
  }),
  /**
   * Oyuncu ve kadro değerleri (squad-values.ts; GAME_DESIGN › Oyuncu ve kadro değerleri): ligdeki
   * bütün kulüplerin kadro değeri, ilk 11 MY'si, A takım yaş ortalaması ve en değerli oyuncusu,
   * kadro değerine göre sıralı. Herkese açık.
   */
  getSquadValues: endpoint({
    method: "GET",
    path: "/league/squad-values",
    response: SquadValuesSchema,
    access: "public",
  }),
  /**
   * Oyuncu değer sıralaması (squad-values.ts; GAME_DESIGN › Son transferler ve oyuncu değer
   * sıralaması): ligdeki kulüplerin bütün oyuncuları değere göre sıralı; sayfalı (`limit`,
   * `offset`), mevkiye ve kulübe göre süzülür. `rank` süzgeçten bağımsız genel sıradır. Herkese
   * açık.
   */
  getPlayerValues: endpoint({
    method: "GET",
    path: "/league/player-values",
    query: PlayerValuesQuerySchema,
    response: PlayerValuesPageSchema,
    access: "public",
  }),
  /**
   * Son transferler (transfers.ts; GAME_DESIGN › Son transferler ve oyuncu değer sıralaması):
   * açık artırmada alınan oyuncular, takaslar, doğrudan satışlar ve kiralamalar, en yeniden
   * eskiye; sayfalı (`limit`, `offset`), kulübe göre süzülür. Herkese açık.
   */
  getTransfers: endpoint({
    method: "GET",
    path: "/league/transfers",
    query: TransfersQuerySchema,
    response: TransfersPageSchema,
    access: "public",
  }),
  /** Sezonun lig yapısı: tek lig ya da iki lig, düşme kuralları, play-off. */
  getLeagueStructure: endpoint({
    method: "GET",
    path: "/league/structure",
    query: z.object({ season: z.coerce.number().int().min(1).optional() }).strict(),
    response: LeagueStructureSchema,
    access: "public",
  }),
  getMatch: endpoint({
    method: "GET",
    path: "/matches/:fixtureId",
    params: z.object({ fixtureId: IdSchema }).strict(),
    response: MatchDetailSchema,
    access: "public",
  }),
  /**
   * Maçın yapay zeka spiker anlatımı. Canlı ya da oynanmamış maçta `status: "pending"` ve satır
   * yok. 404 `not_found`.
   */
  getMatchCommentary: endpoint({
    method: "GET",
    path: "/matches/:fixtureId/commentary",
    params: z.object({ fixtureId: IdSchema }).strict(),
    response: MatchCommentarySchema,
    access: "public",
  }),
  /**
   * Doğrulama paketi (commit-reveal): seed, dondurulan girdi ve sonuç. Yalnızca oynanmış maçta;
   * aksi 409 `match_not_played`. `pnpm --filter @kagz/engine verify` ile yeniden oynatılır.
   */
  getMatchVerification: endpoint({
    method: "GET",
    path: "/matches/:fixtureId/verification",
    params: z.object({ fixtureId: IdSchema }).strict(),
    response: MatchVerificationSchema,
    access: "public",
  }),
  getMatchReplay: endpoint({
    method: "GET",
    path: "/matches/:fixtureId/replay",
    params: z.object({ fixtureId: IdSchema }).strict(),
    response: MatchReplaySchema,
    access: "public",
  }),
  /**
   * Canlı maçta hız işlemi (2x iste / kabul / ret / 1x'e dön). Yalnızca maçın iki menajeri;
   * seyirciye 403. Kural ihlalinde 409 `speed_conflict`, maç canlı değilse 409 `match_not_live`.
   * Yanıt odanın yeni durumu (aynısı SSE ile herkese de gider). Akış: `liveStreamPath`.
   */
  liveSpeed: endpoint({
    method: "POST",
    path: "/matches/:fixtureId/live/speed",
    params: z.object({ fixtureId: IdSchema }).strict(),
    body: LiveSpeedBodySchema,
    response: LiveStateSchema,
    access: "user",
  }),
  /**
   * Canlı taktik durumu (GAME_DESIGN › Canlı taktik değişikliği; bkz. `live-tactic.ts`). Yalnızca
   * maçın iki menajeri: seyirciye 403 `not_match_manager`; canlı olmayan maçta 409 `match_not_live`.
   */
  getLiveTactic: endpoint({
    method: "GET",
    path: "/matches/:fixtureId/live/tactic",
    params: z.object({ fixtureId: IdSchema }).strict(),
    response: LiveTacticStatusSchema,
    access: "user",
  }),
  /**
   * Maç içi danışman (GAME_DESIGN › Analist › Maç içi danışman; bkz. `live-scout.ts`): kurallar ve
   * kulübün analisti varsa rakibin o an geçerli gizli bilgilerinden Gözlem'inin açtıkları (yayınlanmış
   * saniyeye kadar). Yalnızca maçın iki menajeri: seyirciye 403 `not_match_manager`; canlı olmayan
   * maçta 409 `match_not_live`.
   */
  getLiveScout: endpoint({
    method: "GET",
    path: "/matches/:fixtureId/live/scout",
    params: z.object({ fixtureId: IdSchema }).strict(),
    response: LiveScoutSchema,
    access: "user",
  }),
  /**
   * Canlı maç ekranında diğer maçlar ve canlı puan durumu (GAME_DESIGN › Maç izleme kuralları ›
   * Diğer maçlar ve canlı puan durumu; bkz. `live-round.ts`). Lig üyelerine açık (seyirci dahil).
   * Her maçın skoru kendi ortak saatiyle açılmış gollerdir. Maç yoksa 404, canlı değilse 409
   * `match_not_live`.
   */
  getLiveRound: endpoint({
    method: "GET",
    path: "/matches/:fixtureId/live/round",
    params: z.object({ fixtureId: IdSchema }).strict(),
    response: LiveRoundSchema,
    access: "user",
  }),
  /**
   * Canlı taktik değişikliği gönderir; yanıt yeni durum. Kapalıysa 409 `live_tactic_closed`
   * (nedeni durumdaki `closedReason`); sahada olmayan oyuncu, kullanılmış yedek, eksik ya da
   * bozuk diziliş, hak aşımı 400 `invalid_live_tactic`. Rakibe bildirim gitmez.
   */
  liveTactic: endpoint({
    method: "POST",
    path: "/matches/:fixtureId/live/tactic",
    params: z.object({ fixtureId: IdSchema }).strict(),
    body: LiveTacticChangeSchema,
    response: LiveTacticStatusSchema,
    access: "user",
  }),

  // --- Admin iki faktörlü doğrulama (bkz. totp.ts; erişim "user": rol sunucuda denetlenir) ---
  /** Kurulumu başlatır: gizli anahtar ve QR adresi. 409 `totp_already_enabled`. */
  adminTotpSetup: endpoint({
    method: "POST",
    path: "/auth/totp/setup",
    response: TotpSetupSchema,
    access: "user",
  }),
  /** Kurulumu ilk kodla tamamlar ve oturumu doğrular. 409 `totp_setup_missing`. */
  adminTotpEnable: endpoint({
    method: "POST",
    path: "/auth/totp/enable",
    body: TotpCodeBodySchema,
    response: TotpUserResponseSchema,
    access: "user",
  }),
  /** Admin paneline giriş: kodla oturumu doğrular. 400 `invalid_totp`, 409 `totp_not_enabled`. */
  adminTotpVerify: endpoint({
    method: "POST",
    path: "/auth/totp/verify",
    body: TotpCodeBodySchema,
    response: TotpUserResponseSchema,
    access: "user",
  }),

  // --- Admin (her işlem audit_log'a yazılır) ---
  adminListSettings: endpoint({
    method: "GET",
    path: "/admin/settings",
    response: z.array(SettingSchema),
    access: "admin",
  }),
  adminUpdateSetting: endpoint({
    method: "PUT",
    path: "/admin/settings/:key",
    params: z.object({ key: z.string().min(1).max(100) }).strict(),
    body: z.object({ value: z.unknown() }).strict(),
    response: SettingSchema,
    access: "admin",
  }),
  /** Spiker ayarları ve bu ayın kullanımı (anahtarlar asla; yalnızca tanımlı mı). */
  adminGetCommentator: endpoint({
    method: "GET",
    path: "/admin/commentator",
    response: CommentatorStateSchema,
    access: "admin",
  }),
  /** Spiker ayarlarını değiştirir; gerekçeyle işlem kaydına. 409 `provider_key_missing`, 400 `no_changes`. */
  adminUpdateCommentator: endpoint({
    method: "PUT",
    path: "/admin/commentator",
    body: UpdateCommentatorBodySchema,
    response: CommentatorStateSchema,
    access: "admin",
  }),
  /** Tek kullanımlık davet / şifre belirleme bağlantısı üretir. 400: yeni hesapta ad eksik. */
  adminCreateInvite: endpoint({
    method: "POST",
    path: "/admin/invites",
    body: CreateInviteBodySchema,
    response: CreatedInviteSchema,
    access: "admin",
  }),
  adminRunMatchday: endpoint({
    method: "POST",
    path: "/admin/matchday/run",
    response: z.object({ jobId: z.string() }).strict(),
    access: "admin",
  }),
  /** Yeni sezon formu için lig dağılımı önerisi (bkz. `SeasonPlanSchema`). */
  adminGetSeasonPlan: endpoint({
    method: "GET",
    path: "/admin/season-plan",
    response: SeasonPlanSchema,
    access: "admin",
  }),
  /** Yeni sezon ve fikstürü. 409 `season_in_progress`, 400 `invalid_divisions`. */
  adminStartSeason: endpoint({
    method: "POST",
    path: "/admin/seasons",
    body: StartSeasonBodySchema,
    response: StartSeasonResponseSchema,
    access: "admin",
  }),
  /** Bitmemiş maç günleri ve hızları (bkz. `MatchdaySpeedSchema`). */
  adminGetMatchdaySpeeds: endpoint({
    method: "GET",
    path: "/admin/matchday-speeds",
    response: MatchdaySpeedsSchema,
    access: "admin",
  }),
  /**
   * Maç gününün hızını seç; yayındaki maçlar hemen geçer. 400 `invalid_speed`, 404 `not_found`,
   * 409 `matchday_finished` (bkz. `SetMatchdaySpeedBodySchema`).
   */
  adminSetMatchdaySpeed: endpoint({
    method: "PUT",
    path: "/admin/matchday-speeds/:day",
    params: z.object({ day: DateOnlySchema }).strict(),
    body: SetMatchdaySpeedBodySchema,
    response: MatchdaySpeedSchema,
    access: "admin",
  }),
  /**
   * Bitmemiş Salı Turnuvası'nın hızını seç; yayındaki maçlar hemen geçer. 400 `invalid_speed`, 404
   * `not_found`, 409 `tournament_closed` (bitti ya da iptal). İşlem kaydı: `tournament.speed`.
   */
  adminSetTournamentSpeed: endpoint({
    method: "PUT",
    path: "/admin/tournaments/:tournamentId/speed",
    params: z.object({ tournamentId: IdSchema }).strict(),
    body: SetMatchdaySpeedBodySchema,
    response: TournamentSpeedSchema,
    access: "admin",
  }),
  /** Maçı ertele. 409 `fixture_not_postponable` (oynanmış/canlı maç). */
  adminPostponeFixture: endpoint({
    method: "POST",
    path: "/admin/fixtures/:fixtureId/postpone",
    params: z.object({ fixtureId: IdSchema }).strict(),
    body: PostponeFixtureBodySchema,
    response: FixtureSchema,
    access: "admin",
  }),
  /** Oynanmış maçı yeni seed'le yeniden oynat (gerekçe zorunlu). 409 `fixture_not_played`. */
  adminReplayFixture: endpoint({
    method: "POST",
    path: "/admin/fixtures/:fixtureId/replay",
    params: z.object({ fixtureId: IdSchema }).strict(),
    body: ReplayFixtureBodySchema,
    response: FixtureSchema,
    access: "admin",
  }),
  /**
   * Oynanmamış maçı iptal et: `void` (oynanmamış) ya da `forfeit` (hükmen 3-0). Açık iddialar
   * iade edilir. 409 `fixture_not_cancellable`.
   */
  adminCancelFixture: endpoint({
    method: "POST",
    path: "/admin/fixtures/:fixtureId/cancel",
    params: z.object({ fixtureId: IdSchema }).strict(),
    body: CancelFixtureBodySchema,
    response: FixtureSchema,
    access: "admin",
  }),
  /**
   * Ligi iptal et: kalan maçlar iptal, sezon şampiyonsuz kapanır, açılmamış transfer dönemleri
   * silinir; yeni sezon başlayana kadar ara dönem. 409 `season_mismatch`, `match_live`.
   */
  adminCancelSeason: endpoint({
    method: "POST",
    path: "/admin/seasons/current/cancel",
    body: CancelSeasonBodySchema,
    response: CancelSeasonResponseSchema,
    access: "admin",
  }),
  /**
   * Ligi yeniden başlat: sonuçlar silinir, aynı sezon yeni fikstürle baştan. 409 `season_mismatch`,
   * `match_live`; 400 `invalid_divisions`.
   */
  adminRestartSeason: endpoint({
    method: "POST",
    path: "/admin/seasons/current/restart",
    body: RestartSeasonBodySchema,
    response: StartSeasonResponseSchema,
    access: "admin",
  }),
  /** Sırada bekleyen kulüpler ve sezonun başlayıp başlamadığı (bkz. `JoiningClubsSchema`). */
  adminJoiningClubs: endpoint({
    method: "GET",
    path: "/admin/seasons/current/joining",
    response: JoiningClubsSchema,
    access: "admin",
  }),
  /**
   * Bekleyen kulüpleri lige al: hiç maç kilitlenmemişken fikstür bekleyenlerle yeniden çekilir;
   * sezon başladıysa oynanmış maçlar kalır, eksik maçlar ek maç günlerine konur (bkz.
   * `JoiningClubsSchema`). 409 `season_mismatch`, `match_live`, `season_started` (ligin kalan maçı
   * yok), `no_joining_clubs`.
   */
  adminAdmitJoiningClubs: endpoint({
    method: "POST",
    path: "/admin/seasons/current/admit-joining",
    body: AdmitJoiningBodySchema,
    response: AdmitJoiningResponseSchema,
    access: "admin",
  }),
  /**
   * Kalan lig maçlarını bugünkü takvime taşıma önizlemesi (bkz. `SeasonRescheduleSchema`). 409
   * `nothing_to_move`.
   */
  adminSeasonReschedulePreview: endpoint({
    method: "GET",
    path: "/admin/seasons/current/reschedule",
    response: SeasonRescheduleSchema,
    access: "admin",
  }),
  /** Kalan lig maçlarını bugünkü takvime taşı. 409 `season_mismatch`, `match_live`, `nothing_to_move`. */
  adminSeasonReschedule: endpoint({
    method: "POST",
    path: "/admin/seasons/current/reschedule",
    body: SeasonRescheduleBodySchema,
    response: SeasonRescheduleSchema,
    access: "admin",
  }),
  /** Transfer dönemini hemen aç (bkz. `TransferWindowBodySchema`). 409 `auction_open`. */
  adminOpenTransferWindow: endpoint({
    method: "POST",
    path: "/admin/auction/open",
    body: TransferWindowBodySchema,
    response: AuctionSchema,
    access: "admin",
  }),
  /** Açık transfer dönemini erken kapat. 409 `no_open_auction`. */
  adminCloseTransferWindow: endpoint({
    method: "POST",
    path: "/admin/auction/close",
    body: TransferWindowBodySchema,
    response: AuctionSchema,
    access: "admin",
  }),
  /** Ligi sıfırla (bkz. `ResetLeagueBodySchema`). 409 `match_live`. */
  adminResetLeague: endpoint({
    method: "POST",
    path: "/admin/league/reset",
    body: ResetLeagueBodySchema,
    response: ResetLeagueResponseSchema,
    access: "admin",
  }),
  /**
   * Süper admin: oyuncunun açık verisini düzelt (gerekçe zorunlu). Gizli değerler değişmez.
   * 404 `not_found`, 400 `no_changes`, 409 `shirt_number_taken`.
   */
  adminUpdatePlayer: endpoint({
    method: "PUT",
    path: "/admin/players/:playerId",
    params: z.object({ playerId: IdSchema }).strict(),
    body: AdminUpdatePlayerBodySchema,
    response: PlayerPublicSchema,
    access: "admin",
  }),
  /**
   * Admin: kişiyi sesli odadan çıkarır (gerekçe zorunlu, işlem kaydına `voice.kick`). Kişi
   * `voice.kickMinutes` dk o odaya giremez. 404 `not_found` (oda ya da kişi odada yok).
   */
  adminKickVoiceParticipant: endpoint({
    method: "POST",
    path: "/admin/voice/rooms/:roomId/kick",
    params: z.object({ roomId: IdSchema }).strict(),
    body: AdminVoiceKickBodySchema,
    response: OkSchema,
    access: "admin",
  }),
  /**
   * Admin: kişinin ekran paylaşımını durdurur (gerekçe zorunlu, işlem kaydına `voice.stopShare`).
   * Kişi odada kalır, konuşmaya devam eder; o bağlantıda yeniden paylaşamaz. 404 `not_found`
   * (oda ya da kişi yok).
   */
  adminStopVoiceShare: endpoint({
    method: "POST",
    path: "/admin/voice/rooms/:roomId/stop-share",
    params: z.object({ roomId: IdSchema }).strict(),
    body: AdminVoiceStopShareBodySchema,
    response: OkSchema,
    access: "admin",
  }),
  /**
   * Süper admin: kulübün görünen verisini düzelt (gerekçe zorunlu).
   * 404 `not_found`, 400 `no_changes`, 409 `club_name_taken`.
   */
  adminUpdateClub: endpoint({
    method: "PUT",
    path: "/admin/clubs/:clubId",
    params: z.object({ clubId: IdSchema }).strict(),
    body: AdminUpdateClubBodySchema,
    response: ClubSchema,
    access: "admin",
  }),
  /**
   * Admin: kulübün bütçesine gerekçeyle para ekler ya da düşer (bütçe hareketi `adminAdjustment`,
   * işlem kaydı `club.budget`; önceki ve sonraki bütçe yazılır). Yanıt kulübün güncel özeti.
   * 404 `not_found` (kulüp yok ya da çöp kutusunda).
   */
  adminAdjustClubBudget: endpoint({
    method: "POST",
    path: "/admin/clubs/:clubId/budget",
    params: z.object({ clubId: IdSchema }).strict(),
    body: AdminAdjustBudgetBodySchema,
    response: ClubFinanceSummarySchema,
    access: "admin",
  }),
  /**
   * Süper admin: kulübü bota devret (GAME_DESIGN › Ayrılan menajer; gerekçe zorunlu). Menajer kulüpten
   * çıkar (hesabı kalır), kulüp bot olur: kayıtlı taktik ve PAF kadrosu silinir, sunucu seçer;
   * planlanmış transfer dönemine koyduğu oyuncular geri çekilir. Kulüp sonra davetle verilebilir.
   * 404 `not_found`, 409 `club_not_managed` (kulübün menajeri yok), 409 `transfer_window_open`
   * (açık bir transfer dönemi varsa; dönem kapanınca yapılır). İşlem kaydı `club.release`
   * (`before.owner`, `after.reason`).
   */
  adminReleaseClub: endpoint({
    method: "POST",
    path: "/admin/clubs/:clubId/release",
    params: z.object({ clubId: IdSchema }).strict(),
    body: AdminReleaseClubBodySchema,
    response: ClubSchema,
    access: "admin",
  }),
  /**
   * Bot takım oluştur (seçilen güce göre kadroyla). Sezon sürüyorsa bot sonraki sezon katılır.
   * 409 `club_name_taken`, 409 `league_full`.
   */
  adminCreateBotClub: endpoint({
    method: "POST",
    path: "/admin/clubs",
    body: AdminCreateBotClubBodySchema,
    response: CreatedBotClubSchema,
    access: "admin",
  }),
  /** Bot takımı çöp kutusuna taşı (bkz. admin.ts › AdminDeleteClubBodySchema). */
  adminDeleteClub: endpoint({
    method: "POST",
    path: "/admin/clubs/:clubId/delete",
    params: z.object({ clubId: IdSchema }).strict(),
    body: AdminDeleteClubBodySchema,
    response: TrashedClubSchema,
    access: "admin",
  }),
  /** Çöp kutusundaki takımlar, en yeni silinen önce. */
  adminListTrashedClubs: endpoint({
    method: "GET",
    path: "/admin/clubs/trash",
    response: z.array(TrashedClubSchema),
    access: "admin",
  }),
  /** Çöp kutusundaki takımı lige geri al. */
  adminRestoreClub: endpoint({
    method: "POST",
    path: "/admin/clubs/:clubId/restore",
    params: z.object({ clubId: IdSchema }).strict(),
    body: AdminRestoreClubBodySchema,
    response: ClubSchema,
    access: "admin",
  }),
  /** Maç ekranından hata bildir. 429 `too_many_reports`: günlük sınır doldu. */
  createBugReport: endpoint({
    method: "POST",
    path: "/bug-reports",
    body: CreateBugReportBodySchema,
    response: OkSchema,
    access: "user",
  }),
  /** Hata bildirimleri: açık olanlar önce, sonra en yeni. */
  adminListBugReports: endpoint({
    method: "GET",
    path: "/admin/bug-reports",
    response: z.array(BugReportSchema),
    access: "admin",
  }),
  /** Bildirimi kapat ya da yeniden aç. */
  adminSetBugReportDone: endpoint({
    method: "POST",
    path: "/admin/bug-reports/:reportId/done",
    params: z.object({ reportId: IdSchema }).strict(),
    body: z.object({ done: z.boolean() }).strict(),
    response: OkSchema,
    access: "admin",
  }),
  /** Herkese duyuru yaz (haber akışında "Duyuru"). */
  adminCreateAnnouncement: endpoint({
    method: "POST",
    path: "/admin/announcements",
    body: AdminCreateAnnouncementBodySchema,
    response: NewsItemSchema,
    access: "admin",
  }),
  /** Grup davet bağlantısı üret (bkz. invite.ts › Grup davet bağlantısı). */
  adminCreateGroupInvite: endpoint({
    method: "POST",
    path: "/admin/group-invites",
    body: CreateGroupInviteBodySchema,
    response: CreatedGroupInviteSchema,
    access: "admin",
  }),
  /** Süresi dolmamış ve iptal edilmemiş grup bağlantıları, en yeni önce. */
  adminListGroupInvites: endpoint({
    method: "GET",
    path: "/admin/group-invites",
    response: z.array(GroupInviteSchema),
    access: "admin",
  }),
  /** Grup bağlantısını iptal et: bundan sonra açan 404 alır. */
  adminRevokeGroupInvite: endpoint({
    method: "POST",
    path: "/admin/group-invites/:inviteId/revoke",
    params: z.object({ inviteId: IdSchema }).strict(),
    response: GroupInviteSchema,
    access: "admin",
  }),
} as const;

/** Şike tespiti ve cezaları (bkz. match-fixing.ts; GAME_DESIGN › Şike tespiti). */
export const contractPart3 = {
  /** Menajerin bu sezonki şike iddiaları ve kalan hakkı. Kulübü olmayana boş liste. */
  getMyMatchFixingClaims: endpoint({
    method: "GET",
    path: "/me/match-fixing-claims",
    response: MyMatchFixingClaimsSchema,
    access: "user",
  }),
  /**
   * Oynanmış bir lig maçı için şike iddiası (yalnızca kulübü olan menajer). 403 `no_club`; 404;
   * 409 `fixture_not_played` (oynanmamış ya da lig maçı değil), `claim_limit` (sezon hakkı bitti),
   * `already_claimed` (bu maç için zaten iddia var).
   */
  createMatchFixingClaim: endpoint({
    method: "POST",
    path: "/fixtures/:fixtureId/match-fixing-claim",
    params: z.object({ fixtureId: IdSchema }).strict(),
    body: MatchFixingClaimBodySchema,
    response: MatchFixingClaimSchema,
    access: "user",
  }),
  /** Şüpheli maçlar: puanı izleme eşiğini geçen ya da iddia edilen maçlar, en yenisi üstte. */
  adminListMatchFixing: endpoint({
    method: "GET",
    path: "/admin/match-fixing",
    response: MatchFixingCasesSchema,
    access: "admin",
  }),
  /** Detaylı tarama. 404: maçın puanı ve iddiası yok. */
  adminGetMatchFixing: endpoint({
    method: "GET",
    path: "/admin/match-fixing/:fixtureId",
    params: z.object({ fixtureId: IdSchema }).strict(),
    response: MatchFixingDetailSchema,
    access: "admin",
  }),
  /** Karşı-olgu simülasyonunu sıraya al (zaten sıradaysa ya da bittiyse olduğu gibi döner). */
  adminSimulateMatchFixing: endpoint({
    method: "POST",
    path: "/admin/match-fixing/:fixtureId/simulate",
    params: z.object({ fixtureId: IdSchema }).strict(),
    response: MatchFixingSimulationSchema,
    access: "admin",
  }),
  /** Şike cezası (bkz. `MatchFixingPenaltyBodySchema`). 403 `own_club_match`. */
  adminPenalizeMatchFixing: endpoint({
    method: "POST",
    path: "/admin/match-fixing/:fixtureId/penalty",
    params: z.object({ fixtureId: IdSchema }).strict(),
    body: MatchFixingPenaltyBodySchema,
    response: MatchFixingPenaltyResultSchema,
    access: "admin",
  }),
  /** Kulüp için vakayı temiz say. 403 `own_club_match`. */
  adminClearMatchFixing: endpoint({
    method: "POST",
    path: "/admin/match-fixing/:fixtureId/clear",
    params: z.object({ fixtureId: IdSchema }).strict(),
    body: ClearMatchFixingBodySchema,
    response: MatchFixingDetailSchema,
    access: "admin",
  }),
  /** Şike iddiasını karara bağla. 403 `own_club_match`; 409 `claim_decided`. */
  adminDecideMatchFixingClaim: endpoint({
    method: "POST",
    path: "/admin/match-fixing/claims/:claimId/decide",
    params: z.object({ claimId: IdSchema }).strict(),
    body: DecideMatchFixingClaimBodySchema,
    response: MatchFixingClaimSchema,
    access: "admin",
  }),
  /** Haftanın 11'i: bu sezonun haftaları, yeniden eskiye (GAME_DESIGN › Haftanın 11'i). */
  getTeamOfWeek: endpoint({
    method: "GET",
    path: "/team-of-week",
    response: TeamOfWeekOverviewSchema,
    access: "user",
  }),
  /** Oyuncunun haftanın 11'ine kaç kez seçildiği (bütün sezonlar; profil sayacı). */
  getPlayerTeamOfWeekCount: endpoint({
    method: "GET",
    path: "/players/:playerId/team-of-week",
    params: z.object({ playerId: IdSchema }).strict(),
    response: PlayerTeamOfWeekCountSchema,
    access: "user",
  }),
  /** Lig rekorları (GAME_DESIGN › Lig rekorları; herkese açık tek sayfa). */
  getLeagueRecords: endpoint({
    method: "GET",
    path: "/league/records",
    response: LeagueRecordsSchema,
    access: "user",
  }),
  /**
   * Menajerin sezon özeti kartları (GAME_DESIGN › Sezon özeti kartı), yeniden eskiye: ödül töreni
   * açıklanmış, iptal edilmemiş sezonlar. 404 `not_found` (kullanıcı yok ya da hiç menajerlik yapmadı).
   */
  getSeasonSummaries: endpoint({
    method: "GET",
    path: "/managers/:userId/season-summaries",
    params: z.object({ userId: IdSchema }).strict(),
    response: SeasonSummariesSchema,
    access: "user",
  }),
} as const;

/**
 * Bütün uçlar. İki parça halinde tanımlanır: tek nesnenin çıkarılan tipi derleyicinin yazabileceği
 * sınırı aşıyor (TS7056). Yeni uç uygun bölümüne eklenir; parça yine sınıra yaklaşırsa üçe bölünür.
 */
export const contract: typeof contractPart1 & typeof contractPart2 & typeof contractPart3 = {
  ...contractPart1,
  ...contractPart2,
  ...contractPart3,
};
export type Contract = typeof contract;
export type EndpointName = keyof Contract;
