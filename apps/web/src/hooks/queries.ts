import { announceTrade } from "@/features/trade/signing";
import { useMemo } from "react";
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
} from "@tanstack/react-query";
import {
  LEAGUE_RESET_CONFIRM,
  SCOUT_NETWORK,
  type AdminClearDecorBody,
  type StadiumDecor,
  type UploadDecorImageBody,
} from "@kagz/shared";
import { api } from "@/lib/api";
import { isFeatureReady } from "@/lib/features";
import type {
  ClubSongKind,
  SetClubSongBody,
  ClearMatchFixingBody,
  MatchFixingPenaltyBody,
  DecideMatchFixingClaimBody,
  DeleteInboxBody,
  AttributeKey,
  AdminClubChanges,
  AdminCreateBotClubBody,
  AwardKind,
  KitImageSide,
  KitKind,
  CancelFixtureBody,
  Competition,
  Fixture,
  RestartSeasonBody,
  AdmitJoiningBody,
  SeasonRescheduleBody,
  StartSeasonBody,
  GoalOfWeekOverview,
  SeasonGoalKind,
  AdminPlayerChanges,
  CommentatorSettings,
  FacilityAnyKind,
  FeedPage,
  FeedPost,
  FeedPostKind,
  NewsKind,
  PressTone,
  TrainingFocus,
  Division,
  LiveSpeed,
  SponsorOfferKind,
  TakeLoanBody,
  UpdateEmailPreferencesBody,
  UpdatePushPreferencesBody,
  PushDeviceBody,
  ProposeFriendlyBody,
  ProposeTradeBody,
  Position,
} from "@kagz/shared";

export type TradeAction = "accept" | "reject" | "withdraw";

/** Tüm sunucu verisi bu kancalardan gelir (TanStack Query + @kagz/shared istemcisi). */

export const useMe = () => useQuery({ queryKey: ["me"], queryFn: () => api.me() });

/** Misafirin favori takımı: "me" önbelleği güncellenir, cüzdan yeniden okunur. */
export function useSetFavoriteClub() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (clubId: string) => api.setFavoriteClub({ body: { clubId } }),
    onSuccess: ({ user }) => {
      qc.setQueryData(["me"], { user });
      void qc.invalidateQueries({ queryKey: ["wallet"] });
    },
  });
}

/** Menajer kendi kulübünü kurar: kullanıcı ve kulüp listesi yeniden okunur. */
export function useCreateClub() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: Parameters<typeof api.createClub>[0]["body"]) => api.createClub({ body }),
    onSuccess: () => {
      for (const queryKey of [["me"], ["clubs"]]) void qc.invalidateQueries({ queryKey });
    },
  });
}

type LoginBody = Parameters<typeof api.login>[0]["body"];

/** Giriş: başarılıysa "me" önbelleğini yeni kullanıcıyla doldurur. */
export function useLogin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: LoginBody) => api.login({ body }),
    onSuccess: ({ user }) => qc.setQueryData(["me"], { user }),
  });
}

/** Çıkış: tüm önbelleği temizler (başka kullanıcının verisi kalmasın). */
export function useLogout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.logout(),
    onSettled: () => {
      qc.clear();
      qc.setQueryData(["me"], { user: null });
    },
  });
}

export const useClubs = () =>
  useQuery({ queryKey: ["clubs"], queryFn: () => api.listClubs(), staleTime: 5 * 60_000 });

export const useClub = (clubId: string | undefined) =>
  useQuery({
    queryKey: ["club", clubId],
    queryFn: () => api.getClub({ params: { clubId: clubId! } }),
    enabled: !!clubId,
  });

export const useTactic = (clubId: string | undefined) =>
  useQuery({
    queryKey: ["tactic", clubId],
    queryFn: () => api.getTactic({ params: { clubId: clubId! } }),
    enabled: !!clubId,
  });

type SaveTacticBody = Parameters<typeof api.saveTactic>[0]["body"];
type TacticResponse = Awaited<ReturnType<typeof api.getTactic>>;

/** Taktiği kaydeder ve önbelleği hemen günceller (kadro ekranı yeni dizilimi bekletmeden görür). */
export function useSaveTactic(clubId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (tactic: SaveTacticBody) =>
      api.saveTactic({ params: { clubId: clubId! }, body: tactic }),
    onSuccess: (saved) => {
      // Yanıtın diğer alanları (maçta oynayacak taktik, benimseme oranı) korunur, sonra tazelenir.
      qc.setQueryData<TacticResponse>(["tactic", clubId], (old) =>
        old ? { ...old, tactic: saved } : old,
      );
      void qc.invalidateQueries({ queryKey: ["tactic", clubId] });
    },
  });
}

// Maç gününde açık bırakılan kartı başlama saatinde yenile. Maç öncesi
// beklerken sürekli yoklama yapma, arka planda React Query zaten durur.
export function kickoffDelay(fixtures: readonly Fixture[], now = Date.now()) {
  let delay = Infinity;
  for (const f of fixtures) {
    if (f.status === "live") delay = Math.min(delay, 30_000);
    else if (f.status === "locked" || f.status === "scheduled") {
      const ms = Date.parse(f.scheduledAt) - now;
      if (ms >= -30 * 60_000) delay = Math.min(delay, ms > 0 ? ms + 1000 : 15_000);
    }
  }
  return delay <= 2_147_483_647 ? delay : false;
}

export const useFixtures = (
  filter: { round?: number; clubId?: string; competition?: Competition } = {},
  watchKickoff = false,
) =>
  useQuery({
    queryKey: ["fixtures", filter],
    queryFn: () => api.listFixtures({ query: filter }),
    refetchInterval: watchKickoff ? (q) => kickoffDelay(q.state.data ?? []) : false,
    refetchOnWindowFocus: watchKickoff,
  });

export const useStandings = (division?: Division) =>
  useQuery({
    queryKey: ["standings", division ?? null],
    queryFn: () => api.getStandings({ query: division ? { division } : {} }),
  });

/** Gol ve asist krallığı (güncel sezon; iki lig varken seçili lig). */
export const useSeasonLeaders = (division?: Division) =>
  useQuery({
    queryKey: ["leaders", division ?? null],
    queryFn: () => api.getSeasonLeaders({ query: division ? { division } : {} }),
    enabled: isFeatureReady("leaders"),
  });

/** Oyuncu ve kadro değerleri: ligdeki bütün kulüpler, kadro değerine göre sıralı. */
export const useSquadValues = () =>
  useQuery({
    queryKey: ["squad-values"],
    queryFn: () => api.getSquadValues(),
    enabled: isFeatureReady("squadValues"),
  });

/**
 * Oyuncu değer sıralaması: ligdeki bütün oyuncular değere göre, "Daha fazla" ile sayfa sayfa.
 * Mevki ve kulüp süzgeci sırayı (`rank`) değiştirmez.
 */
export const usePlayerValues = (filter: { position?: Position; clubId?: string } = {}) =>
  useInfiniteQuery({
    queryKey: ["player-values", filter.position ?? null, filter.clubId ?? null],
    queryFn: ({ pageParam }) =>
      api.getPlayerValues({
        query: {
          ...(filter.position ? { position: filter.position } : {}),
          ...(filter.clubId ? { clubId: filter.clubId } : {}),
          ...(pageParam > 0 ? { offset: pageParam } : {}),
        },
      }),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((n, p) => n + p.players.length, 0);
      return last.players.length > 0 && loaded < last.total ? loaded : undefined;
    },
    enabled: isFeatureReady("playerValues"),
  });

/** Son transferler, en yeniden eskiye; "Daha fazla" ile sayfa sayfa. */
export const useTransfers = (filter: { clubId?: string } = {}) =>
  useInfiniteQuery({
    queryKey: ["transfers", filter.clubId ?? null],
    queryFn: ({ pageParam }) =>
      api.getTransfers({
        query: {
          ...(filter.clubId ? { clubId: filter.clubId } : {}),
          ...(pageParam > 0 ? { offset: pageParam } : {}),
        },
      }),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((n, p) => n + p.transfers.length, 0);
      return last.transfers.length > 0 && loaded < last.total ? loaded : undefined;
    },
    enabled: isFeatureReady("recentTransfers"),
  });

/** Sezonun lig yapısı (tek lig / iki lig). */
export const useLeagueStructure = () =>
  useQuery({
    queryKey: ["league-structure"],
    queryFn: () => api.getLeagueStructure({ query: {} }),
  });

/** Lig ara dönemde mi (ligi iptal ya da sıfırladıktan sonra, yeni sezona kadar). */
export const useInterim = () => useLeagueStructure().data?.paused === true;

/** Kendi kulübünün kimliği ve şu an değiştirilip değiştirilemeyeceği. */
export const useClubIdentity = (enabled: boolean) =>
  useQuery({ queryKey: ["club-identity"], queryFn: () => api.getClubIdentity(), enabled });

/** Ara dönemde kulüp adı, kısaltma, stadyum, renkler ve forma tipini değiştirir. */
export function useUpdateClubIdentity() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: Parameters<typeof api.updateClubIdentity>[0]["body"]) =>
      api.updateClubIdentity({ body }),
    onSuccess: () => {
      for (const queryKey of [["club-identity"], ["clubs"], ["club"], ["me"], ["crest"]]) {
        void qc.invalidateQueries({ queryKey });
      }
    },
  });
}

/** Admin yeni sezon formu: lig dağılımı önerisi. */
/** Admin: sırada bekleyen kulüpler ve sezon başladı mı (Bekleyen kulüpleri lige al). */
export const useJoiningClubs = (enabled: boolean) =>
  useQuery({ queryKey: ["joining-clubs"], queryFn: () => api.adminJoiningClubs(), enabled });

/** Admin: kalan lig maçlarını bugünkü takvime taşıma önizlemesi (409: taşınacak maç yok). */
export const useSeasonReschedulePreview = (enabled: boolean) =>
  useQuery({
    queryKey: ["season-reschedule"],
    queryFn: () => api.adminSeasonReschedulePreview(),
    enabled,
    retry: false,
  });

/** Admin: şüpheli maçlar (GAME_DESIGN › Şike tespiti). */
export const useMatchFixingCases = () =>
  useQuery({ queryKey: ["admin", "match-fixing"], queryFn: () => api.adminListMatchFixing() });

/** Admin: şüpheli maçın detaylı taraması (dizilimler, iddialar, takaslar, cezalar). */
export const useMatchFixingDetail = (fixtureId: string | undefined) =>
  useQuery({
    queryKey: ["admin", "match-fixing", fixtureId],
    queryFn: () => api.adminGetMatchFixing({ params: { fixtureId: fixtureId! } }),
    enabled: !!fixtureId,
    // Karşı-olgu simülasyonu sıradayken sonuç gelene kadar yoklanır.
    refetchInterval: (q) => (q.state.data?.simulation.status === "pending" ? 15_000 : false),
  });

/** Admin: şike cezası ya da temize çıkarma; liste, tarama, haberler ve tablo yenilenir. */
export function useMatchFixingDecision(fixtureId: string) {
  const qc = useQueryClient();
  const refresh = () => {
    for (const queryKey of [["admin", "match-fixing"], ["news"], ["standings"], ["audit-log"]]) {
      void qc.invalidateQueries({ queryKey });
    }
  };
  return {
    penalize: useMutation({
      mutationFn: (body: MatchFixingPenaltyBody) =>
        api.adminPenalizeMatchFixing({ params: { fixtureId }, body }),
      onSuccess: refresh,
    }),
    clear: useMutation({
      mutationFn: (body: ClearMatchFixingBody) =>
        api.adminClearMatchFixing({ params: { fixtureId }, body }),
      onSuccess: refresh,
    }),
    decideClaim: useMutation({
      mutationFn: ({ claimId, body }: { claimId: string; body: DecideMatchFixingClaimBody }) =>
        api.adminDecideMatchFixingClaim({ params: { claimId }, body }),
      onSuccess: refresh,
    }),
    simulate: useMutation({
      mutationFn: () => api.adminSimulateMatchFixing({ params: { fixtureId } }),
      onSuccess: refresh,
    }),
  };
}

/** Menajerin bu sezonki şike iddiaları ve kalan hakkı. */
export const useMyMatchFixingClaims = (enabled: boolean) =>
  useQuery({
    queryKey: ["match-fixing-claims"],
    queryFn: () => api.getMyMatchFixingClaims(),
    enabled,
  });

/** Oynanmış lig maçı için şike iddiası. */
export function useCreateMatchFixingClaim(fixtureId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (reason: string) =>
      api.createMatchFixingClaim({ params: { fixtureId }, body: { reason } }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["match-fixing-claims"] }),
  });
}

export const useSeasonPlan = (enabled: boolean) =>
  useQuery({ queryKey: ["season-plan"], queryFn: () => api.adminGetSeasonPlan(), enabled });

export const useMatch = (fixtureId: string | undefined, watchKickoff = false) =>
  useQuery({
    queryKey: ["match", fixtureId],
    queryFn: () => api.getMatch({ params: { fixtureId: fixtureId! } }),
    // Maç önü açık bırakılırsa başlama anında canlı izleyiciye geç.
    refetchInterval: watchKickoff
      ? (q) => {
          const f = q.state.data?.fixture;
          return f && (f.status === "scheduled" || f.status === "locked")
            ? kickoffDelay([f])
            : false;
        }
      : false,
    enabled: !!fixtureId,
  });

/** Maç önü: iki takımın muhtemel 11'i (yalnızca başlamamış maçta istenir). */
export const useMatchPreview = (fixtureId: string | undefined, enabled: boolean) =>
  useQuery({
    queryKey: ["match-preview", fixtureId],
    queryFn: () => api.getMatchPreview({ params: { fixtureId: fixtureId! } }),
    enabled: !!fixtureId && enabled,
  });

/** Maçın iki menajerinin ikili geçmişi (taraflardan biri bot ya da sahipsizse null). */
export const useMatchHeadToHead = (fixtureId: string | undefined, enabled = true) =>
  useQuery({
    queryKey: ["match-head-to-head", fixtureId],
    queryFn: () => api.getMatchHeadToHead({ params: { fixtureId: fixtureId! } }),
    enabled: !!fixtureId && enabled,
    staleTime: 5 * 60_000,
  });

/** Menajerler listesi (GAME_DESIGN › Menajer sayfası ve ikili geçmiş). */
export const useManagers = () =>
  useQuery({ queryKey: ["managers"], queryFn: () => api.listManagers(), staleTime: 5 * 60_000 });

/** Menajer sayfası. */
export const useManager = (userId: string | undefined) =>
  useQuery({
    queryKey: ["manager", userId],
    queryFn: () => api.getManager({ params: { userId: userId! } }),
    enabled: !!userId,
  });

/** Menajerin sezon özeti kartları (yeniden eskiye). */
export const useSeasonSummaries = (userId: string | undefined, enabled = true) =>
  useQuery({
    queryKey: ["manager", userId, "season-summaries"],
    queryFn: () => api.getSeasonSummaries({ params: { userId: userId! } }),
    enabled: !!userId && enabled,
  });

/** İki menajerin ikili geçmişi; sayılar `userId` açısından. */
export const useHeadToHead = (userId: string | undefined, opponentUserId: string | undefined) =>
  useQuery({
    queryKey: ["head-to-head", userId, opponentUserId],
    queryFn: () =>
      api.getHeadToHead({ params: { userId: userId!, opponentUserId: opponentUserId! } }),
    enabled: !!userId && !!opponentUserId && userId !== opponentUserId,
    staleTime: 5 * 60_000,
  });

/** Sezon hedefleri (GAME_DESIGN › Sezon hedefi): bütün hedefler, seçim durumu, seçeneklerim. */
export const useSeasonGoals = () =>
  useQuery({ queryKey: ["season-goals"], queryFn: () => api.getSeasonGoals({ query: {} }) });

/** Sezon hedefini seç (ilk lig maçı başlayana kadar değiştirilebilir). */
export function useSetSeasonGoal(clubId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    meta: { success: "Sezon hedefi seçildi" },
    mutationFn: (kind: SeasonGoalKind) =>
      api.setSeasonGoal({ params: { clubId: clubId! }, body: { kind } }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["season-goals"] });
    },
  });
}

/** Salı Turnuvası: kaydı açık ya da oynanan turnuva, son biten, kurallar. */
export const useTournament = () =>
  useQuery({ queryKey: ["tournament"], queryFn: () => api.getTournament() });

/** Oynanmış Salı Turnuvaları, yeniden eskiye. */
export const useTournaments = () =>
  useQuery({ queryKey: ["tournaments"], queryFn: () => api.listTournaments() });

/** Tek bir turnuva (geçmiş ya da süren). */
export const useTournamentById = (tournamentId: string | undefined) =>
  useQuery({
    queryKey: ["tournament", tournamentId],
    queryFn: () => api.getTournamentById({ params: { tournamentId: tournamentId! } }),
    enabled: !!tournamentId,
  });

/** Turnuvaya katıl ya da vazgeç (kayıt kapanana kadar). */
export function useTournamentEntry(clubId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    meta: {
      success: (_d: unknown, join: unknown) =>
        join ? "Turnuvaya katıldın" : "Turnuva kaydın silindi",
    },
    mutationFn: (join: boolean) =>
      join
        ? api.joinTournament({ params: { clubId: clubId! } })
        : api.leaveTournament({ params: { clubId: clubId! } }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["tournament"] });
    },
  });
}

export const useMatchReplay = (fixtureId: string | undefined, enabled: boolean) =>
  useQuery({
    queryKey: ["replay", fixtureId],
    queryFn: () => api.getMatchReplay({ params: { fixtureId: fixtureId! } }),
    enabled: !!fixtureId && enabled,
    staleTime: Infinity,
  });

/** Yapay zeka spiker anlatımı (yalnızca oynanmış maçta istenir). */
export const useMatchCommentary = (fixtureId: string | undefined, enabled: boolean) =>
  useQuery({
    queryKey: ["commentary", fixtureId],
    queryFn: () => api.getMatchCommentary({ params: { fixtureId: fixtureId! } }),
    enabled: !!fixtureId && enabled,
    staleTime: Infinity,
  });

/** Davet bağlantısı bilgisi. 404/410 hataları sayfada gösterilir, tekrar denenmez. */
export const useInvite = (token: string | undefined) =>
  useQuery({
    queryKey: ["invite", token],
    queryFn: () => api.getInvite({ params: { token: token! } }),
    enabled: !!token,
    retry: false,
    staleTime: Infinity,
  });

/** Şifreyi belirler; sunucu oturum açtığı için "me" önbelleği yeni kullanıcıyla dolar. */
export function useAcceptInvite(token: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (password: string) => api.acceptInvite({ params: { token }, body: { password } }),
    onSuccess: ({ user }) => {
      qc.clear();
      qc.setQueryData(["me"], { user });
    },
  });
}

/** "Şifremi unuttum": e-postaya bağlantı istenir (kayıtsız e-postada da aynı yanıt). */
export const useRequestPasswordReset = () =>
  useMutation({ mutationFn: (email: string) => api.requestPasswordReset({ body: { email } }) });

export const usePasswordReset = (token: string | undefined) =>
  useQuery({
    queryKey: ["password-reset", token],
    queryFn: () => api.getPasswordReset({ params: { token: token! } }),
    enabled: !!token,
    retry: false,
    staleTime: Infinity,
  });

/** Yeni şifreyi kaydeder; sunucu oturum açtığı için "me" önbelleği yeni kullanıcıyla dolar. */
export function useResetPassword(token: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (password: string) => api.resetPassword({ params: { token }, body: { password } }),
    onSuccess: ({ user }) => {
      qc.clear();
      qc.setQueryData(["me"], { user });
    },
  });
}

type CreateInviteBody = Parameters<typeof api.adminCreateInvite>[0]["body"];

export function useCreateInvite() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateInviteBody) => api.adminCreateInvite({ body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: AUDIT_LOG_KEY }),
  });
}

/** Kullanıcının e-posta ayarları ve tercihleri (Hesabım). */
export const useEmailSettings = () =>
  useQuery({ queryKey: ["email-settings"], queryFn: () => api.getEmailSettings() });

/** E-posta tercihini değiştirir; yanıt önbelleğe yazılır. */
export function useUpdateEmailPreferences() {
  const qc = useQueryClient();
  return useMutation({
    meta: { success: "Tercih kaydedildi" },
    mutationFn: (body: UpdateEmailPreferencesBody) => api.updateEmailPreferences({ body }),
    onSuccess: (settings) => qc.setQueryData(["email-settings"], settings),
  });
}

/** Telefon bildirimi ayarları (shared `push.ts`). */
export const PUSH_SETTINGS_KEY = ["push-settings"] as const;
export const usePushSettings = () =>
  useQuery({ queryKey: PUSH_SETTINGS_KEY, queryFn: () => api.getPushSettings() });

/** Bildirim türü tercihini değiştirir; yanıt önbelleğe yazılır. */
export function useUpdatePushPreferences() {
  const qc = useQueryClient();
  return useMutation({
    meta: { success: "Tercih kaydedildi" },
    mutationFn: (body: UpdatePushPreferencesBody) => api.updatePushPreferences({ body }),
    onSuccess: (settings) => qc.setQueryData(PUSH_SETTINGS_KEY, settings),
  });
}

/** Bu cihazı kaydet ya da kaydını sil; yanıt önbelleğe yazılır. */
export function usePushDevice() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (change: { add: PushDeviceBody } | { remove: string }) =>
      "add" in change
        ? api.addPushDevice({ body: change.add })
        : api.removePushDevice({ body: { endpoint: change.remove } }),
    onSuccess: (settings) => qc.setQueryData(PUSH_SETTINGS_KEY, settings),
  });
}

/** Mesaj kutusu (shared `inbox.ts`). */
export const INBOX_KEY = ["inbox"] as const;
export const INBOX_UNREAD_KEY = ["inbox", "unread"] as const;
export const useInbox = (enabled = true) =>
  useQuery({ queryKey: INBOX_KEY, queryFn: () => api.getInbox(), enabled });
/** Üst menüdeki zarf: okunmamış sayısı dakikada bir yenilenir. */
export const useInboxUnread = (enabled = true) =>
  useQuery({
    queryKey: INBOX_UNREAD_KEY,
    queryFn: () => api.getInboxUnread(),
    enabled,
    refetchInterval: 60_000,
  });

/** Okundu işaretle (`ids` yoksa hepsi); kutu ve sayaç güncellenir. */
export function useMarkInboxRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (ids?: string[]) => api.markInboxRead({ body: ids ? { ids } : {} }),
    onSuccess: (inbox) => {
      qc.setQueryData(INBOX_KEY, inbox);
      qc.setQueryData(INBOX_UNREAD_KEY, { unread: inbox.unread });
    },
  });
}

/** Mesaj sil: seçilenler (`ids`) ya da okunmuşların hepsi (`read: true`). */
export function useDeleteInbox() {
  const qc = useQueryClient();
  return useMutation({
    meta: { success: "Mesajlar silindi" },
    mutationFn: (body: DeleteInboxBody) => api.deleteInbox({ body }),
    onSuccess: (inbox) => {
      qc.setQueryData(INBOX_KEY, inbox);
      qc.setQueryData(INBOX_UNREAD_KEY, { unread: inbox.unread });
    },
  });
}

/** Troll botun mesajına bir kez cevap (shared `inbox.ts` › InboxReplyBody). */
export function useReplyInbox() {
  const qc = useQueryClient();
  return useMutation({
    meta: { success: "Cevabın gönderildi" },
    mutationFn: ({ id, text }: { id: string; text: string }) =>
      api.replyInbox({ params: { id }, body: { text } }),
    onSuccess: (inbox) => {
      qc.setQueryData(INBOX_KEY, inbox);
      qc.setQueryData(INBOX_UNREAD_KEY, { unread: inbox.unread });
    },
  });
}

/** Herkese açık işlem kaydı, sayfa sayfa (en yeniden eskiye). */
export const AUDIT_LOG_KEY = ["audit-log"] as const;
export const useAuditLog = () =>
  useInfiniteQuery({
    queryKey: AUDIT_LOG_KEY,
    queryFn: ({ pageParam }) =>
      api.getAuditLog({ query: pageParam === null ? {} : { cursor: pageParam } }),
    initialPageParam: null as number | null,
    getNextPageParam: (last) => last.nextCursor,
  });

/** Haber akışı: "Daha fazla" ile eski sayfalar eklenir. */
export const useNews = (filter: { clubId?: string; kind?: NewsKind } = {}) =>
  useInfiniteQuery({
    queryKey: ["news", filter.clubId ?? null, filter.kind ?? null],
    queryFn: ({ pageParam }) =>
      api.listNews({
        query: {
          ...(filter.clubId ? { clubId: filter.clubId } : {}),
          ...(filter.kind ? { kind: filter.kind } : {}),
          ...(pageParam ? { cursor: pageParam } : {}),
        },
      }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });

/**
 * Maç sayfası: spikerin bu maç için yazdığı maç raporu (GAME_DESIGN › Maç sonu raporu, maçın
 * hikâyesi). Spiker kapalıysa ya da henüz yazmadıysa null.
 */
export const useMatchStory = (fixtureId: string | undefined, enabled: boolean) =>
  useQuery({
    queryKey: ["news", "match", fixtureId],
    queryFn: () => api.listNews({ query: { fixtureId: fixtureId!, kind: "matchReport" } }),
    select: (page) => page.items[0] ?? null,
    enabled: !!fixtureId && enabled,
  });

// --- Sosyal akış (Haberler › Sosyal; GAME_DESIGN › Sosyal akış) ---

const FEED_KEY = ["feed"] as const;

export const useFeed = (filter: { clubId?: string; kind?: FeedPostKind } = {}) =>
  useInfiniteQuery({
    queryKey: [...FEED_KEY, "list", filter.clubId ?? null, filter.kind ?? null],
    queryFn: ({ pageParam }) =>
      api.listFeed({
        query: {
          ...(filter.clubId ? { clubId: filter.clubId } : {}),
          ...(filter.kind ? { kind: filter.kind } : {}),
          ...(pageParam ? { cursor: pageParam } : {}),
        },
      }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });

/** Ana sayfa "Ligde konuşulan": son konuşulan paylaşım ve son arkadaş yorumu. */
export const useFeedHighlight = (enabled: boolean) =>
  useQuery({
    queryKey: [...FEED_KEY, "highlight"],
    queryFn: () => api.getFeedHighlight(),
    enabled,
  });

/** Paylaşım ve bütün yorumları (yorumlar açılınca). */
export const useFeedPost = (postId: string, enabled: boolean) =>
  useQuery({
    queryKey: [...FEED_KEY, "post", postId],
    queryFn: () => api.getFeedPost({ params: { postId } }),
    enabled,
  });

/** Akıştaki ve ayrıntıdaki paylaşımı yerinde günceller (beğeni). */
function patchFeedPost(qc: QueryClient, postId: string, patch: Partial<FeedPost>) {
  qc.setQueriesData<InfiniteData<FeedPage>>({ queryKey: [...FEED_KEY, "list"] }, (data) =>
    data
      ? {
          ...data,
          pages: data.pages.map((page) => ({
            ...page,
            items: page.items.map((p) => (p.id === postId ? { ...p, ...patch } : p)),
          })),
        }
      : data,
  );
  qc.setQueryData<FeedPost>([...FEED_KEY, "post", postId], (p) => (p ? { ...p, ...patch } : p));
}

export function useFeedLike() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ postId, like }: { postId: string; like: boolean }) =>
      like ? api.likeFeedPost({ params: { postId } }) : api.unlikeFeedPost({ params: { postId } }),
    onSuccess: (state, { postId }) => patchFeedPost(qc, postId, state),
  });
}

/** Yorum yazma, kendi yorumunu silme, admin kaldırması: akış yeniden okunur. */
export function useFeedComment() {
  const qc = useQueryClient();
  const refresh = () => void qc.invalidateQueries({ queryKey: FEED_KEY });
  return {
    create: useMutation({
      mutationFn: ({ postId, text }: { postId: string; text: string }) =>
        api.createFeedComment({ params: { postId }, body: { text } }),
      onSuccess: refresh,
    }),
    remove: useMutation({
      mutationFn: (commentId: string) => api.deleteFeedComment({ params: { commentId } }),
      onSuccess: refresh,
    }),
  };
}

export function useFeedModeration() {
  return {
    comment: useAdminMutation(
      ({ commentId, reason }: { commentId: string; reason: string }) =>
        api.removeFeedComment({ params: { commentId }, body: { reason } }),
      [FEED_KEY],
    ),
    post: useAdminMutation(
      ({ postId, reason }: { postId: string; reason: string }) =>
        api.removeFeedPost({ params: { postId }, body: { reason } }),
      [FEED_KEY],
    ),
  };
}

export const useAdminSettings = (enabled: boolean) =>
  useQuery({ queryKey: ["admin", "settings"], queryFn: () => api.adminListSettings(), enabled });

// --- Admin işlemleri: her biri işlem kaydına düşer; ilgili listeler yenilenir. ---

export function useAdminMutation<V, R>(
  fn: (v: V) => Promise<R>,
  keys: readonly (readonly string[])[],
) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      for (const queryKey of [...keys, AUDIT_LOG_KEY]) void qc.invalidateQueries({ queryKey });
    },
  });
}

export const useUpdateSetting = () =>
  useAdminMutation(
    (v: { key: string; value: unknown }) =>
      api.adminUpdateSetting({ params: { key: v.key }, body: { value: v.value } }),
    [["admin", "settings"]],
  );

export const useCommentator = (enabled: boolean) =>
  useQuery({
    queryKey: ["admin", "commentator"],
    queryFn: () => api.adminGetCommentator(),
    enabled,
  });

export const useUpdateCommentator = () =>
  useAdminMutation(
    (v: { settings: CommentatorSettings; reason: string }) =>
      api.adminUpdateCommentator({ body: v }),
    [["admin", "commentator"]],
  );

const LEAGUE_KEYS = [
  ["fixtures"],
  ["match"],
  ["standings"],
  ["league-structure"],
  ["season-plan"],
  ["joining-clubs"],
  ["clubs"],
  ["rivalries"],
  ["cup"],
  ["goal-of-week"],
  ["awards"],
] as const;

export const useRunMatchday = () => useAdminMutation(() => api.adminRunMatchday(), LEAGUE_KEYS);

export const useStartSeason = () =>
  useAdminMutation((body: StartSeasonBody) => api.adminStartSeason({ body }), LEAGUE_KEYS);

export const usePostponeFixture = () =>
  useAdminMutation(
    (v: { fixtureId: string; scheduledAt: string; reason?: string }) =>
      api.adminPostponeFixture({
        params: { fixtureId: v.fixtureId },
        body: { scheduledAt: v.scheduledAt, ...(v.reason ? { reason: v.reason } : {}) },
      }),
    LEAGUE_KEYS,
  );

export const useReplayFixture = () =>
  useAdminMutation(
    (v: { fixtureId: string; scheduledAt: string; reason: string }) =>
      api.adminReplayFixture({
        params: { fixtureId: v.fixtureId },
        body: { scheduledAt: v.scheduledAt, reason: v.reason },
      }),
    LEAGUE_KEYS,
  );

/** Maç iptali (oynanmamış ya da hükmen). */
export const useCancelFixture = () =>
  useAdminMutation(
    ({ fixtureId, ...body }: { fixtureId: string } & CancelFixtureBody) =>
      api.adminCancelFixture({ params: { fixtureId }, body }),
    LEAGUE_KEYS,
  );

/** Adminin maç günü hızları (bitmemiş maçı olan günler) ve seçilebilecek hızlar. */
export const useMatchdaySpeeds = () =>
  useQuery({ queryKey: ["matchday-speeds"], queryFn: () => api.adminGetMatchdaySpeeds() });

export const useSetMatchdaySpeed = () =>
  useAdminMutation(
    (v: { day: string; speed: LiveSpeed }) =>
      api.adminSetMatchdaySpeed({ params: { day: v.day }, body: { speed: v.speed } }),
    [["matchday-speeds"], ["live"]],
  );

/** Admin: Salı Turnuvası'nın yayın hızı (yayındaki maçlar hemen geçer). */
export const useSetTournamentSpeed = () =>
  useAdminMutation(
    (v: { id: string; speed: LiveSpeed }) =>
      api.adminSetTournamentSpeed({ params: { tournamentId: v.id }, body: { speed: v.speed } }),
    [["matchday-speeds"], ["live"], ["tournament"]],
  );

export const useCancelSeason = () =>
  useAdminMutation(
    (body: { season: number; reason: string }) => api.adminCancelSeason({ body }),
    LEAGUE_KEYS,
  );

/** Ligi sıfırla: hemen her veri değişir, bütün önbellek yenilenir. */
export function useResetLeague() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (reason: string) =>
      api.adminResetLeague({ body: { confirm: LEAGUE_RESET_CONFIRM, reason } }),
    onSuccess: () => void qc.invalidateQueries(),
  });
}

/** Admin: transfer dönemini hemen aç / erken kapat (gerekçeyle; işlem kaydına düşer). */
export const useOpenTransferWindow = () =>
  useAdminMutation(
    (reason: string) => api.adminOpenTransferWindow({ body: { reason } }),
    [["auction"]],
  );
export const useCloseTransferWindow = () =>
  useAdminMutation(
    (reason: string) => api.adminCloseTransferWindow({ body: { reason } }),
    [["auction"]],
  );

export const useRestartSeason = () =>
  useAdminMutation((body: RestartSeasonBody) => api.adminRestartSeason({ body }), LEAGUE_KEYS);

export const useSeasonReschedule = () =>
  useAdminMutation(
    (body: SeasonRescheduleBody) => api.adminSeasonReschedule({ body }),
    [...LEAGUE_KEYS, ["season-reschedule"]],
  );
export const useAdmitJoiningClubs = () =>
  useAdminMutation((body: AdmitJoiningBody) => api.adminAdmitJoiningClubs({ body }), LEAGUE_KEYS);

/** Süper admin: oyuncunun açık verisini düzelt. Kulüp kadroları ve maç verisi yenilenir. */
export const useUpdatePlayer = () =>
  useAdminMutation(
    (v: { playerId: string; changes: AdminPlayerChanges; reason: string }) =>
      api.adminUpdatePlayer({
        params: { playerId: v.playerId },
        body: { changes: v.changes, reason: v.reason },
      }),
    [["club"], ["clubs"], ["match"], ["player"]],
  );

/** Süper admin: kulübün görünen verisini düzelt. */
export const useUpdateClub = () =>
  useAdminMutation(
    (v: { clubId: string; changes: AdminClubChanges; reason: string }) =>
      api.adminUpdateClub({
        params: { clubId: v.clubId },
        body: { changes: v.changes, reason: v.reason },
      }),
    [["club"], ["clubs"]],
  );

/** Admin: kulübün bütçesine gerekçeyle para ekle (artı) ya da düş (eksi). */
export const useAdjustClubBudget = () =>
  useAdminMutation(
    (v: { clubId: string; amount: number; reason: string }) =>
      api.adminAdjustClubBudget({
        params: { clubId: v.clubId },
        body: { amount: v.amount, reason: v.reason },
      }),
    [["finance"], ["finances"]],
  );

/**
 * Süper admin: kulübü bota devret (GAME_DESIGN › Ayrılan menajer). Menajer kulüpten çıkar; kulüp
 * listesi, kulüp sayfaları ve oturum (kendi kulübünü devreden admin için) yenilenir.
 */
export const useReleaseClub = () =>
  useAdminMutation(
    (v: { clubId: string; reason: string }) =>
      api.adminReleaseClub({ params: { clubId: v.clubId }, body: { reason: v.reason } }),
    [["club"], ["clubs"], ["me"]],
  );

/** Bot takım oluştur: kulüp listesi (ve kulüp sayfaları) yenilenir. */
export const useCreateBotClub = () =>
  useAdminMutation(
    (body: AdminCreateBotClubBody) => api.adminCreateBotClub({ body }),
    [["clubs"], ["club"]],
  );

/** Çöp kutusundaki takımlar (yalnızca admin). */
export const useTrashedClubs = (enabled = true) =>
  useQuery({
    queryKey: ["clubs", "trash"],
    queryFn: () => api.adminListTrashedClubs(),
    enabled,
  });

/** Bot takımı çöp kutusuna taşı; kulüp listesi ve çöp kutusu yenilenir. */
export const useDeleteClub = () =>
  useAdminMutation(
    (v: { clubId: string; reason: string }) =>
      api.adminDeleteClub({ params: { clubId: v.clubId }, body: { reason: v.reason } }),
    [["clubs"], ["club"], ["fixtures"]],
  );

/** Çöp kutusundaki takımı geri al. */
export const useRestoreClub = () =>
  useAdminMutation(
    (v: { clubId: string; reason: string }) =>
      api.adminRestoreClub({ params: { clubId: v.clubId }, body: { reason: v.reason } }),
    [["clubs"], ["club"], ["fixtures"]],
  );

/** Maç ekranından hata bildir. */
export const useReportBug = () =>
  useMutation({
    mutationFn: (body: Parameters<typeof api.createBugReport>[0]["body"]) =>
      api.createBugReport({ body }),
  });

/** Hata bildirimleri (admin). */
export const useBugReports = () =>
  useQuery({ queryKey: ["bug-reports"], queryFn: () => api.adminListBugReports() });

export const useSetBugReportDone = () =>
  useAdminMutation(
    (v: { reportId: string; done: boolean }) =>
      api.adminSetBugReportDone({ params: { reportId: v.reportId }, body: { done: v.done } }),
    [["bug-reports"]],
  );

/** Herkese duyuru yaz: haber akışı yenilenir. */
export const useCreateAnnouncement = () =>
  useAdminMutation(
    (body: { title: string; body: string }) => api.adminCreateAnnouncement({ body }),
    [["news"]],
  );

/** Süresi dolmamış grup davet bağlantıları. */
export const useGroupInvites = () =>
  useQuery({ queryKey: ["group-invites"], queryFn: () => api.adminListGroupInvites() });

export const useCreateGroupInvite = () =>
  useAdminMutation(
    (role: "player" | "guest") => api.adminCreateGroupInvite({ body: { role } }),
    [["group-invites"]],
  );

export const useRevokeGroupInvite = () =>
  useAdminMutation(
    (inviteId: string) => api.adminRevokeGroupInvite({ params: { inviteId } }),
    [["group-invites"]],
  );

/** Grup bağlantısı bilgisi. 404/410 sayfada gösterilir, tekrar denenmez. */
export const useGroupInvite = (token: string | undefined) =>
  useQuery({
    queryKey: ["group-invite", token],
    queryFn: () => api.getGroupInvite({ params: { token: token! } }),
    enabled: !!token,
    retry: false,
    staleTime: Infinity,
  });

/** Gruba katıl; sunucu oturum açtığı için "me" önbelleği yeni kullanıcıyla dolar. */
export function useJoinGroupInvite(token: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { email: string; displayName: string; password: string }) =>
      api.joinGroupInvite({ params: { token }, body }),
    onSuccess: ({ user }) => {
      qc.clear();
      qc.setQueryData(["me"], { user });
    },
  });
}

/** A takım ya da PAF antrenmanı. */
export type TrainingSquad = "first" | "youth";

export const useTraining = (clubId: string | undefined, squad: TrainingSquad = "first") =>
  useQuery({
    queryKey: ["training", clubId, squad],
    queryFn: () =>
      squad === "youth"
        ? api.getYouthTraining({ params: { clubId: clubId! } })
        : api.getTraining({ params: { clubId: clubId! } }),
    enabled: !!clubId,
  });

/** Günlük antrenman raporu (yalnızca kulübün sahibine; her sabah değişir). */
export const useTrainingReport = (clubId: string | undefined) =>
  useQuery({
    queryKey: ["training-report", clubId],
    queryFn: () => api.getTrainingReport({ params: { clubId: clubId! } }),
    enabled: !!clubId,
    staleTime: 5 * 60_000,
  });

/** Özellik antrenmanı (yalnızca kulübün sahibine). */
export const useAttributeTraining = (clubId: string | undefined) =>
  useQuery({
    queryKey: ["attribute-training", clubId],
    queryFn: () => api.getAttributeTraining({ params: { clubId: clubId! } }),
    enabled: !!clubId,
  });

/** Özellik antrenmanını başlatır ya da puanını / özelliğini değiştirir. */
export function useSaveAttributeTraining(clubId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    meta: { success: "Özellik antrenmanı başladı" },
    mutationFn: (v: { playerId: string; attribute: AttributeKey; points: number }) =>
      api.saveAttributeTraining({
        params: { clubId: clubId!, playerId: v.playerId },
        body: { attribute: v.attribute, points: v.points },
      }),
    onSuccess: (state) => qc.setQueryData(["attribute-training", clubId], state),
  });
}

/** Özellik antrenmanını bitirir (puanlar geri gelir). */
export function useCancelAttributeTraining(clubId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    meta: { success: "Özellik antrenmanı iptal edildi" },
    mutationFn: (playerId: string) =>
      api.cancelAttributeTraining({ params: { clubId: clubId!, playerId } }),
    onSuccess: (state) => qc.setQueryData(["attribute-training", clubId], state),
  });
}

/** Antrenman odağını kaydeder ve önbelleği hemen günceller. */
export function useSaveTraining(clubId: string | undefined, squad: TrainingSquad = "first") {
  const qc = useQueryClient();
  return useMutation({
    meta: { success: "Antrenman odağı kaydedildi" },
    mutationFn: (focus: TrainingFocus) =>
      squad === "youth"
        ? api.saveYouthTraining({ params: { clubId: clubId! }, body: { focus } })
        : api.saveTraining({ params: { clubId: clubId! }, body: { focus } }),
    onSuccess: (saved) => qc.setQueryData(["training", clubId, squad], saved),
  });
}

export const useClubFacilities = (clubId: string | undefined) =>
  useQuery({
    queryKey: ["facilities", clubId],
    queryFn: () => api.getClubFacilities({ params: { clubId: clubId! } }),
    enabled: !!clubId,
  });

/** İnşaat başlatır: yanıt güncel tesislerdir; bedel bütçeden düştüğü için finans da yenilenir. */
export function useUpgradeFacility(clubId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    meta: { success: "İnşaat başladı" },
    mutationFn: (kind: FacilityAnyKind) =>
      kind === SCOUT_NETWORK
        ? api.upgradeScoutNetwork({ params: { clubId: clubId! } })
        : api.upgradeFacility({ params: { clubId: clubId!, kind } }),
    onSuccess: (data) => {
      qc.setQueryData(["facilities", clubId], data);
      void qc.invalidateQueries({ queryKey: ["finance"] });
      void qc.invalidateQueries({ queryKey: AUCTION_KEY });
    },
  });
}

/** Lig kupası (turlar, eşleşmeler, kural sayıları). */
export const useCup = (enabled = true) =>
  useQuery({ queryKey: ["cup"], queryFn: () => api.getCup({ query: {} }), enabled });

/** Kulüpler arası gerginlik ve derbiler (lig geneli). */
export const useRivalries = () =>
  useQuery({ queryKey: ["rivalries"], queryFn: () => api.listRivalries(), staleTime: 60_000 });

/** Sıradaki maçın basın toplantısı (yalnızca kendi kulübü). */
export const usePressConference = (clubId: string | undefined) =>
  useQuery({
    queryKey: ["press", clubId],
    queryFn: () => api.getPressConference({ params: { clubId: clubId! } }),
    enabled: !!clubId,
  });

/** Sezon sonu ödülleri (içinde bulunulan sezon). */
export const useSeasonAwards = () =>
  useQuery({ queryKey: ["awards"], queryFn: () => api.getSeasonAwards({ query: {} }) });

/** Ödül oyu (kapanana kadar değiştirilebilir). */
export function useVoteAward() {
  const qc = useQueryClient();
  return useMutation({
    meta: { success: "Oyun kaydedildi" },
    mutationFn: (body: { season: number; kind: AwardKind; candidateId: string }) =>
      api.voteAward({ body }),
    onSuccess: (data) => qc.setQueryData(["awards"], data),
  });
}

/** Haftanın golü: son haftanın adayları ve sezonun kazananları. */
/** Lig rekorları. */
export const useLeagueRecords = () =>
  useQuery({ queryKey: ["league-records"], queryFn: () => api.getLeagueRecords() });

/** Haftanın 11'i: bu sezonun haftaları, yeniden eskiye. */
export const useTeamOfWeek = () =>
  useQuery({ queryKey: ["team-of-week"], queryFn: () => api.getTeamOfWeek() });

/** Oyuncunun haftanın 11'ine seçilme sayısı (profil sayacı). */
export const usePlayerTeamOfWeekCount = (playerId: string | undefined) =>
  useQuery({
    queryKey: ["team-of-week", "player", playerId],
    queryFn: () => api.getPlayerTeamOfWeekCount({ params: { playerId: playerId! } }),
    enabled: !!playerId && isFeatureReady("teamOfWeek"),
  });

export const useGoalOfWeek = () =>
  useQuery({ queryKey: ["goal-of-week"], queryFn: () => api.getGoalOfWeek() });

/** Haftanın golüne oy (kapanana kadar değiştirilebilir). */
export function useVoteGoalOfWeek() {
  const qc = useQueryClient();
  return useMutation({
    meta: { success: "Oyun kaydedildi" },
    mutationFn: (body: { season: number; week: number; candidateId: string }) =>
      api.voteGoalOfWeek({ body }),
    onSuccess: (week) => {
      qc.setQueryData(["goal-of-week"], (old: GoalOfWeekOverview | undefined) =>
        old ? { ...old, current: week } : old,
      );
      void qc.invalidateQueries({ queryKey: ["goal-of-week"] });
    },
  });
}

/** Basın toplantısında bir soruya cevap (değiştirilemez); spiker haberi akışa düşer. */
export function useAnswerPress(clubId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { fixtureId: string; questionId: string; tone: PressTone }) =>
      api.answerPressQuestion({ params: { clubId: clubId! }, body: v }),
    onSuccess: (data) => {
      qc.setQueryData(["press", clubId], data);
      void qc.invalidateQueries({ queryKey: ["news"] });
      void qc.invalidateQueries({ queryKey: ["rivalries"] });
    },
  });
}

/** Günün formu ve maça giriş kondisyonu (yalnızca kendi kulübü). */
export const useSquadCondition = (clubId: string | undefined) =>
  useQuery({
    queryKey: ["condition", clubId],
    queryFn: () => api.getSquadCondition({ params: { clubId: clubId! } }),
    enabled: !!clubId,
  });

/** Sıradaki maç ve rakibin dizilimi (yalnızca kendi kulübü). */
export const useNextOpponent = (clubId: string | undefined) =>
  useQuery({
    queryKey: ["next-opponent", clubId],
    queryFn: () => api.getNextOpponent({ params: { clubId: clubId! } }),
    enabled: !!clubId,
  });

/** Rakip analizi: sıradaki rakibin son 3 maçı (yalnızca kendi kulübü). */
export const useOpponentAnalysis = (clubId: string | undefined) =>
  useQuery({
    queryKey: ["opponent-analysis", clubId],
    queryFn: () => api.getOpponentAnalysis({ params: { clubId: clubId! } }),
    enabled: !!clubId,
  });

export const usePlayer = (playerId: string | undefined) =>
  useQuery({
    queryKey: ["player", playerId],
    queryFn: () => api.getPlayer({ params: { playerId: playerId! } }),
    enabled: !!playerId,
  });

export const AUCTION_KEY = ["auction"] as const;

/** Açık artırma durumu; en yüksek teklifler ve süreler birkaç saniyede bir yenilenir. */
export const useAuction = () =>
  useQuery({
    queryKey: AUCTION_KEY,
    queryFn: () => api.getAuction(),
    refetchInterval: (q) => (q.state.data?.auction?.status === "open" ? 5_000 : false),
  });

/** Teklif ver; başarılıysa oyuncu ve para durumu önbellekte hemen güncellenir. */
export function usePlaceBid() {
  const qc = useQueryClient();
  return useMutation({
    meta: { success: "Teklifin verildi" },
    mutationFn: (v: { lotId: string; amount: number }) =>
      api.placeBid({ params: { lotId: v.lotId }, body: { amount: v.amount } }),
    onSuccess: ({ lot, finance }) => {
      qc.setQueryData(AUCTION_KEY, (old: Awaited<ReturnType<typeof api.getAuction>> | undefined) =>
        old ? { ...old, finance, lots: old.lots.map((l) => (l.id === lot.id ? lot : l)) } : old,
      );
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: ["finance"] }),
    onError: () => void qc.invalidateQueries({ queryKey: AUCTION_KEY }),
  });
}

/** Tüm kulüplerin herkese açık finans özeti. */
export const useFinances = () =>
  useQuery({ queryKey: ["finances"], queryFn: () => api.listFinances() });

/** Kendi kulübünün finans ayrıntısı. */
export const useClubFinance = (clubId: string | undefined) =>
  useQuery({
    queryKey: ["finance", clubId],
    queryFn: () => api.getClubFinance({ params: { clubId: clubId! } }),
    enabled: !!clubId,
  });

/** Kulübün kredisi ve koşulları (yalnızca sahibi; GAME_DESIGN › Kredi). */
export const useClubLoan = (clubId: string | undefined) =>
  useQuery({
    queryKey: ["loan", clubId],
    queryFn: () => api.getClubLoan({ params: { clubId: clubId! } }),
    enabled: !!clubId,
  });

/** Kredi çek ve erken öde: bütçe değiştiği için finans, açık artırma ve kulüp yenilenir. */
export function useLoanActions(clubId: string) {
  const qc = useQueryClient();
  const onSuccess = (state: Awaited<ReturnType<typeof api.getClubLoan>>) => {
    qc.setQueryData(["loan", clubId], state);
    for (const queryKey of [["finance"], ["finances"], AUCTION_KEY, ["club", clubId]]) {
      void qc.invalidateQueries({ queryKey });
    }
  };
  return {
    take: useMutation({
      meta: { success: "Kredi alındı" },
      mutationFn: (body: TakeLoanBody) => api.takeLoan({ params: { clubId }, body }),
      onSuccess,
    }),
    repay: useMutation({
      meta: { success: "Kredi ödemesi yapıldı" },
      mutationFn: (amount: number) => api.repayLoan({ params: { clubId }, body: { amount } }),
      onSuccess,
    }),
  };
}

/** Bu sezonun sponsorları, kulübe göre (herkese açık; sunucu hazır değilse boş). */
export function useSponsors() {
  const q = useQuery({
    queryKey: ["sponsors"],
    queryFn: () => api.listSponsors(),
    enabled: isFeatureReady("sponsor"),
    staleTime: 5 * 60_000,
  });
  return useMemo(() => new Map((q.data ?? []).map((s) => [s.clubId, s])), [q.data]);
}

/** Kulübün bu sezonki sponsor teklifleri ve seçimi (yalnızca sahibi). */
export const useClubSponsor = (clubId: string | undefined) =>
  useQuery({
    queryKey: ["sponsor", clubId],
    queryFn: () => api.getClubSponsor({ params: { clubId: clubId! } }),
    enabled: !!clubId,
  });

/** Sponsor seç: peşin tutar bütçeye girer; finans, kulüp ve kulüp listesi yenilenir. */
export function useChooseSponsor(clubId: string) {
  const qc = useQueryClient();
  return useMutation({
    meta: { success: "Sponsor seçildi" },
    mutationFn: (kind: SponsorOfferKind) =>
      api.chooseSponsor({ params: { clubId }, body: { kind } }),
    onSuccess: (state) => {
      qc.setQueryData(["sponsor", clubId], state);
      for (const queryKey of [["finance"], ["finances"], ["sponsors"]]) {
        void qc.invalidateQueries({ queryKey });
      }
    },
  });
}

/** Oyuncu sözleşme işlemleri: yenile, havuza koy / geri al, lige sat, serbest bırak (yalnızca sahibi). */
export function usePlayerContract(clubId: string, playerId: string) {
  const qc = useQueryClient();
  const params = { clubId, playerId };
  const refresh = () => {
    for (const queryKey of [["finance"], ["finances"], AUCTION_KEY, ["club", clubId], ["player"]]) {
      void qc.invalidateQueries({ queryKey });
    }
  };
  return {
    renew: useMutation({ mutationFn: () => api.renewContract({ params }), onSuccess: refresh }),
    list: useMutation({ mutationFn: () => api.listPlayer({ params }), onSuccess: refresh }),
    unlist: useMutation({ mutationFn: () => api.unlistPlayer({ params }), onSuccess: refresh }),
    release: useMutation({ mutationFn: () => api.releasePlayer({ params }), onSuccess: refresh }),
    sell: useMutation({
      mutationFn: () => api.sellPlayer({ params }),
      onSuccess: () => {
        refresh();
        for (const queryKey of [["trades"], ["trade-board"], ["tactic"]]) {
          void qc.invalidateQueries({ queryKey });
        }
      },
    }),
  };
}

const TRADES_KEY = ["trades"] as const;
const TRADE_BOARD_KEY = ["trade-board"] as const;

/** Kulübün takas teklifleri (gelen ve giden), pencere ve kural sayıları (yalnızca sahibi). */
export const useClubTrades = (clubId: string | undefined) =>
  useQuery({
    queryKey: [...TRADES_KEY, clubId],
    queryFn: () => api.listClubTrades({ params: { clubId: clubId! } }),
    enabled: !!clubId && isFeatureReady("trades"),
  });

/** Teklif hazırlama: iki A takımı, taban fiyatlar, kendi bütçe / kadro / maaş durumun. */
export const useTradeBoard = (clubId: string | undefined, partnerClubId: string | undefined) =>
  useQuery({
    queryKey: [...TRADE_BOARD_KEY, clubId, partnerClubId],
    queryFn: () =>
      api.getTradeBoard({ params: { clubId: clubId!, partnerClubId: partnerClubId! } }),
    enabled: !!clubId && !!partnerClubId && isFeatureReady("trades"),
  });

/** Teklife verilen cevabın bildirim şeridindeki karşılığı (`meta.success`). */
const actionMessage =
  (texts: Record<string, string>) =>
  (_data: unknown, variables: unknown): string | null =>
    texts[(variables as { action?: string } | undefined)?.action ?? ""] ?? null;
const TRADE_DONE = {
  reject: "Teklif reddedildi",
  withdraw: "Teklif geri çekildi",
};
const FRIENDLY_DONE = {
  accept: "Dostluk maçı takvime girdi",
  reject: "Teklif reddedildi",
  withdraw: "Teklif geri çekildi",
};

/** Teklif gönder; teklif listesi ve tahta (açık teklif sayısı) yenilenir. */
export function useProposeTrade(clubId: string) {
  const qc = useQueryClient();
  return useMutation({
    meta: { success: "Teklif gönderildi" },
    mutationFn: (body: ProposeTradeBody) => api.proposeTrade({ params: { clubId }, body }),
    onSuccess: () => {
      for (const queryKey of [TRADES_KEY, TRADE_BOARD_KEY]) void qc.invalidateQueries({ queryKey });
    },
  });
}

/**
 * Teklife cevap: kabul et, reddet ya da geri çek. Kabulde oyuncular ve para el değiştirir; kadro,
 * finans, açık artırma (kadro sayısı), oyuncu ve haber önbellekleri de yenilenir.
 */
export function useTradeAction(clubId: string) {
  const qc = useQueryClient();
  return useMutation({
    meta: { success: actionMessage(TRADE_DONE) },
    mutationFn: ({ tradeId, action }: { tradeId: string; action: TradeAction }) => {
      const args = { params: { clubId, tradeId } };
      if (action === "accept") return api.acceptTrade(args);
      if (action === "reject") return api.rejectTrade(args);
      return api.withdrawTrade(args);
    },
    onSuccess: (trade) => {
      if (trade.status === "accepted") announceTrade(trade, clubId);
    },
    onSettled: (_trade, _err, { action }) => {
      const keys: (readonly unknown[])[] = [TRADES_KEY, TRADE_BOARD_KEY];
      if (action === "accept") {
        keys.push(
          ["finance"],
          ["finances"],
          AUCTION_KEY,
          ["club"],
          ["player"],
          ["news"],
          ["transfers"],
        );
      }
      for (const queryKey of keys) void qc.invalidateQueries({ queryKey });
    },
  });
}

// --- Dostluk maçı (GAME_DESIGN › Lig ve sezon yapısı › Dostluk maçı) ---

const FRIENDLIES_KEY = ["friendlies"] as const;
export type FriendlyAction = "accept" | "reject" | "withdraw";

/** Herkese açık: yaklaşan, canlı ve son oynanan dostluk maçları. */
export const useFriendlies = () =>
  useQuery({
    queryKey: [...FRIENDLIES_KEY, "public"],
    queryFn: () => api.listFriendlies(),
    enabled: isFeatureReady("friendlies"),
    refetchInterval: 60_000,
  });

/** Kulübün gelen ve giden teklifleri ile maçları (yalnızca sahibi). */
export const useClubFriendlies = (clubId: string | undefined) =>
  useQuery({
    queryKey: [...FRIENDLIES_KEY, "club", clubId],
    queryFn: () => api.listClubFriendlies({ params: { clubId: clubId! } }),
    enabled: !!clubId && isFeatureReady("friendlies"),
  });

/** Teklif gönder. */
export function useProposeFriendly(clubId: string) {
  const qc = useQueryClient();
  return useMutation({
    meta: { success: "Dostluk maçı teklifi gönderildi" },
    mutationFn: (body: ProposeFriendlyBody) => api.proposeFriendly({ params: { clubId }, body }),
    onSuccess: () => {
      // Bahisli teklifte jeton cüzdandan düşer.
      for (const queryKey of [FRIENDLIES_KEY, ["wallet"]]) void qc.invalidateQueries({ queryKey });
    },
  });
}

/** Teklife cevap: kabul (maç takvime girer), ret ya da geri çekme. */
export function useFriendlyAction(clubId: string) {
  const qc = useQueryClient();
  return useMutation({
    meta: { success: actionMessage(FRIENDLY_DONE) },
    mutationFn: ({ friendlyId, action }: { friendlyId: string; action: FriendlyAction }) => {
      const args = { params: { clubId, friendlyId } };
      if (action === "accept") return api.acceptFriendly(args);
      if (action === "reject") return api.rejectFriendly(args);
      return api.withdrawFriendly(args);
    },
    onSettled: () => {
      for (const queryKey of [FRIENDLIES_KEY, ["fixtures"], ["wallet"]]) {
        void qc.invalidateQueries({ queryKey });
      }
    },
  });
}

// --- Analist (GAME_DESIGN › Analist) ---

/** Tüm kulüplerin analistleri (herkese açık bilgi). */
export const useAnalysts = () =>
  useQuery({
    queryKey: ["analysts"],
    queryFn: () => api.listAnalysts(),
    enabled: isFeatureReady("analyst"),
  });

/** Kendi kulübünün analisti ve sözleşmesi. */
export const useClubAnalyst = (clubId: string | undefined) =>
  useQuery({
    queryKey: ["analyst", clubId],
    queryFn: () => api.getClubAnalyst({ params: { clubId: clubId! } }),
    enabled: !!clubId && isFeatureReady("analyst"),
  });

const ANALYST_SHORTLIST_KEY = ["analyst-shortlist"] as const;

/** Kulübün haftalık analist aday listesi (yalnızca sahibine). */
export const useAnalystShortlist = (clubId: string | undefined) =>
  useQuery({
    queryKey: [...ANALYST_SHORTLIST_KEY, clubId],
    queryFn: () => api.getAnalystShortlist({ params: { clubId: clubId! } }),
    enabled: !!clubId && isFeatureReady("analyst"),
  });

const invalidateAnalyst = (qc: ReturnType<typeof useQueryClient>) => {
  for (const key of [
    ANALYST_SHORTLIST_KEY,
    ["analysts"],
    ["finance"],
    ["finances"],
    ["analyst-report"],
  ]) {
    void qc.invalidateQueries({ queryKey: key });
  }
};

/** Listeden bir analistle anlaş: imza ücreti ve eski analistin tazminatı bütçeden düşer. */
export function useSignAnalyst(clubId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    meta: { success: "Analist imzalandı" },
    mutationFn: ({
      candidateId,
      contractSeasons,
    }: {
      candidateId: string;
      contractSeasons: number;
    }) => api.signAnalyst({ params: { clubId: clubId!, candidateId }, body: { contractSeasons } }),
    onSuccess: (club) => qc.setQueryData(["analyst", club.clubId], club),
    onSettled: () => invalidateAnalyst(qc),
  });
}

/** Analisti kov; tazminat bütçeden düşer. */
export function useFireAnalyst() {
  const qc = useQueryClient();
  return useMutation({
    meta: { success: "Analistle yollar ayrıldı" },
    mutationFn: (clubId: string) => api.fireAnalyst({ params: { clubId } }),
    onSuccess: (club) => qc.setQueryData(["analyst", club.clubId], club),
    onSettled: () => invalidateAnalyst(qc),
  });
}

/** Maç sonu analist raporu (yalnızca kendi kulübünün maçı). */
export const useAnalystMatchReport = (clubId: string | undefined, fixtureId: string | undefined) =>
  useQuery({
    queryKey: ["analyst-report", "match", clubId, fixtureId],
    queryFn: () =>
      api.getAnalystMatchReport({ params: { clubId: clubId!, fixtureId: fixtureId! } }),
    enabled: !!clubId && !!fixtureId && isFeatureReady("analyst"),
  });

/** "Planın tuttu mu?" kartı (yalnızca kendi kulübünün bitmiş maçı; analistsiz de kısa hâli). */
export const usePlanReview = (clubId: string | undefined, fixtureId: string | undefined) =>
  useQuery({
    queryKey: ["analyst-report", "plan", clubId, fixtureId],
    queryFn: () => api.getPlanReview({ params: { clubId: clubId!, fixtureId: fixtureId! } }),
    enabled: !!clubId && !!fixtureId && isFeatureReady("analyst"),
  });

/** Sıradaki rakip için analist raporu. */
export const useAnalystOpponentReport = (clubId: string | undefined) =>
  useQuery({
    queryKey: ["analyst-report", "opponent", clubId],
    queryFn: () => api.getAnalystOpponentReport({ params: { clubId: clubId! } }),
    enabled: !!clubId && isFeatureReady("analyst"),
  });

/** Tüm kulüplerin hocaları (herkese açık bilgi). */
export const useCoaches = () =>
  useQuery({ queryKey: ["coaches"], queryFn: () => api.listCoaches() });

/** Kendi kulübünün hocası ve sözleşmesi. */
export const useClubCoach = (clubId: string | undefined) =>
  useQuery({
    queryKey: ["coach", clubId],
    queryFn: () => api.getClubCoach({ params: { clubId: clubId! } }),
    enabled: !!clubId,
  });

const COACH_SHORTLIST_KEY = ["coach-shortlist"] as const;

/** Kulübün haftalık antrenör aday listesi (yalnızca sahibine). */
export const useCoachShortlist = (clubId: string | undefined) =>
  useQuery({
    queryKey: [...COACH_SHORTLIST_KEY, clubId],
    queryFn: () => api.getCoachShortlist({ params: { clubId: clubId! } }),
    enabled: !!clubId,
  });

/** Listeden bir adayla anlaş: imza ücreti ve eski antrenörün tazminatı bütçeden düşer. */
export function useSignCoach(clubId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    meta: { success: "Antrenör imzalandı" },
    mutationFn: ({
      candidateId,
      contractSeasons,
    }: {
      candidateId: string;
      contractSeasons: number;
    }) => api.signCoach({ params: { clubId: clubId!, candidateId }, body: { contractSeasons } }),
    onSuccess: (club) => qc.setQueryData(["coach", club.clubId], club),
    onSettled: () => {
      for (const key of [
        COACH_SHORTLIST_KEY,
        ["coaches"],
        ["finance"],
        ["finances"],
        AUCTION_KEY,
      ]) {
        void qc.invalidateQueries({ queryKey: key });
      }
    },
  });
}

/** Hocayı kov; tazminat bütçeden düşer. */
export function useFireCoach() {
  const qc = useQueryClient();
  return useMutation({
    meta: { success: "Antrenörle yollar ayrıldı" },
    mutationFn: (clubId: string) => api.fireCoach({ params: { clubId } }),
    onSuccess: (club) => qc.setQueryData(["coach", club.clubId], club),
    onSettled: () => {
      for (const key of [
        ["coaches"],
        ["finance"],
        ["finances"],
        COACH_SHORTLIST_KEY,
        AUCTION_KEY,
      ]) {
        void qc.invalidateQueries({ queryKey: key });
      }
    },
  });
}

/** Tüm kulüplerin genç yetenek avcıları (herkese açık bilgi). */
export const useScouts = () => useQuery({ queryKey: ["scouts"], queryFn: () => api.listScouts() });

/** Kendi kulübünün avcısı, sözleşmesi ve gelecek gençlerin beklenen kalitesi. */
export const useClubScout = (clubId: string | undefined) =>
  useQuery({
    queryKey: ["scout", clubId],
    queryFn: () => api.getClubScout({ params: { clubId: clubId! } }),
    enabled: !!clubId,
  });

const SCOUT_SHORTLIST_KEY = ["scout-shortlist"] as const;

/** Avcıyı gönder; tazminat bütçeden düşer. */
export function useFireScout() {
  const qc = useQueryClient();
  return useMutation({
    meta: { success: "Yetenek avcısıyla yollar ayrıldı" },
    mutationFn: (clubId: string) => api.fireScout({ params: { clubId } }),
    onSuccess: (club) => qc.setQueryData(["scout", club.clubId], club),
    onSettled: () => {
      for (const key of [["scouts"], ["finance"], ["finances"], SCOUT_SHORTLIST_KEY, AUCTION_KEY]) {
        void qc.invalidateQueries({ queryKey: key });
      }
    },
  });
}

/** Kulübün haftalık avcı aday listesi (yalnızca sahibine). */
export const useScoutShortlist = (clubId: string | undefined) =>
  useQuery({
    queryKey: [...SCOUT_SHORTLIST_KEY, clubId],
    queryFn: () => api.getScoutShortlist({ params: { clubId: clubId! } }),
    enabled: !!clubId,
  });

/** Listeden bir avcıyla anlaş: imza ücreti ve eski avcının tazminatı bütçeden düşer. */
export function useSignScout(clubId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    meta: { success: "Yetenek avcısı imzalandı" },
    mutationFn: ({
      candidateId,
      contractSeasons,
    }: {
      candidateId: string;
      contractSeasons: number;
    }) => api.signScout({ params: { clubId: clubId!, candidateId }, body: { contractSeasons } }),
    onSuccess: (club) => qc.setQueryData(["scout", club.clubId], club),
    onSettled: () => {
      for (const key of [SCOUT_SHORTLIST_KEY, ["scouts"], ["finance"], ["finances"], AUCTION_KEY]) {
        void qc.invalidateQueries({ queryKey: key });
      }
    },
  });
}

/** PAF kadrosu (maç kadrosu ve kararlar yalnızca kendi kulübünde dolu gelir). */
export const useYouthSquad = (clubId: string | undefined) =>
  useQuery({
    queryKey: ["youth", clubId],
    queryFn: () => api.getYouthSquad({ params: { clubId: clubId! } }),
    enabled: !!clubId,
  });

/** Avcının haftalık genç önerileri (yalnızca kendi kulübünde). */
export const useYouthProspects = (clubId: string) =>
  useQuery({
    queryKey: ["youth-prospects", clubId],
    queryFn: () => api.getYouthProspects({ params: { clubId } }),
  });

/** Öneriyi PAF'a al; kadro doluysa seçilen oyuncu bırakılır. */
export function useAcceptYouthProspect() {
  const qc = useQueryClient();
  return useMutation({
    meta: { success: "Genç PAF kadrona katıldı" },
    mutationFn: (v: { clubId: string; prospectId: string; releasePlayerId: string | null }) =>
      api.acceptYouthProspect({
        params: { clubId: v.clubId, prospectId: v.prospectId },
        body: { releasePlayerId: v.releasePlayerId },
      }),
    onSuccess: (squad) => qc.setQueryData(["youth", squad.clubId], squad),
    // Hata da listeyi yeniler: öneri bu arada düşmüş ya da kadro dolmuş olabilir.
    onSettled: (_r, _e, v) => {
      const keys = [
        ["youth-prospects", v.clubId],
        ["youth", v.clubId],
        ["scout", v.clubId],
        ["finance"],
        ["finances"],
      ];
      for (const queryKey of keys) void qc.invalidateQueries({ queryKey });
    },
  });
}

export const useYouthLeague = () =>
  useQuery({ queryKey: ["youth-league"], queryFn: () => api.getYouthLeague() });

type YouthSquadData = Awaited<ReturnType<typeof api.getYouthSquad>>;

/** PAF yazma işlemleri: yanıt güncel PAF kadrosudur, önbelleğe hemen yazılır. */
function useYouthWrite<V>(fn: (v: V) => Promise<YouthSquadData>, alsoClub = false) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (squad) => {
      qc.setQueryData(["youth", squad.clubId], squad);
      if (alsoClub) {
        void qc.invalidateQueries({ queryKey: ["club", squad.clubId] });
        void qc.invalidateQueries({ queryKey: ["condition", squad.clubId] });
        void qc.invalidateQueries({ queryKey: ["finance"] });
      }
    },
  });
}

export const useSaveYouthLineup = () =>
  useYouthWrite(
    (v: { clubId: string; lineup: Parameters<typeof api.saveYouthLineup>[0]["body"]["lineup"] }) =>
      api.saveYouthLineup({ params: { clubId: v.clubId }, body: { lineup: v.lineup } }),
  );

/** A takıma al / PAF'a gönder; A takım kadrosu da yenilenir. */
export const useMoveSquadPlayer = () =>
  useYouthWrite(
    (v: { clubId: string; playerId: string; to: "first" | "youth" }) =>
      api.moveSquadPlayer({
        params: { clubId: v.clubId, playerId: v.playerId },
        body: { to: v.to },
      }),
    true,
  );

/**
 * PAF oyuncusunu serbest bırak (GAME_DESIGN › PAF takım ve altyapı › Serbest bırakma). Uç A takım
 * oyuncusununkiyle aynıdır; PAF kadrosu, finans ve havuz yenilenir.
 */
export function useReleaseYouthPlayer() {
  const qc = useQueryClient();
  return useMutation({
    meta: { success: "Oyuncu serbest bırakıldı" },
    mutationFn: (v: { clubId: string; playerId: string }) => api.releasePlayer({ params: v }),
    onSuccess: (_r, v) => {
      // Avcı kartı kaç dolgu genç geleceğini PAF'ın bugünkü sayısına göre yazar.
      const keys = [
        ["youth", v.clubId],
        ["scout", v.clubId],
        ["finance"],
        ["finances"],
        ["player"],
      ];
      for (const queryKey of keys) {
        void qc.invalidateQueries({ queryKey });
      }
    },
  });
}

export const useSaveAgeOutDecision = () =>
  useYouthWrite(
    (v: {
      clubId: string;
      playerId: string;
      decision: Parameters<typeof api.saveAgeOutDecision>[0]["body"]["decision"];
    }) =>
      api.saveAgeOutDecision({
        params: { clubId: v.clubId, playerId: v.playerId },
        body: { decision: v.decision },
      }),
  );

export const useManagerActivity = (enabled: boolean) =>
  useQuery({
    queryKey: ["voice-managers"],
    queryFn: () => api.listManagerActivity(),
    refetchInterval: 60_000,
    enabled,
    retry: false,
  });

/** Kendi son görülmesini gizler ya da gösterir. */
export function useSetLastSeenHidden() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (hidden: boolean) => api.setLastSeenHidden({ body: { hidden } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["voice-managers"] }),
  });
}

/** Sesli odalar: lig odası ve maç odaları (açılış saatleri değiştiği için 30 sn'de bir). */
export const useVoiceRooms = (enabled = true) =>
  useQuery({
    queryKey: ["voice-rooms"],
    queryFn: () => api.listVoiceRooms(),
    refetchInterval: 30_000,
    enabled,
  });

/** Admin: kişiyi ses odasından çıkarır (işlem kaydına düşer). */
export const useKickVoiceParticipant = () =>
  useAdminMutation(
    (v: { roomId: string; userId: string; reason: string }) =>
      api.adminKickVoiceParticipant({
        params: { roomId: v.roomId },
        body: { userId: v.userId, reason: v.reason },
      }),
    [["voice-rooms"]],
  );

/** Admin: ses odasında birinin ekran paylaşımını durdurur (gerekçe zorunlu). */
export const useStopVoiceShare = () =>
  useAdminMutation(
    (v: { roomId: string; userId: string; reason: string }) =>
      api.adminStopVoiceShare({
        params: { roomId: v.roomId },
        body: { userId: v.userId, reason: v.reason },
      }),
    [],
  );

/** Kulüp müzesi: kupa dolabı, efsaneler, rekorlar (herkese açık). */
export const useClubMuseum = (clubId: string | undefined) =>
  useQuery({
    queryKey: ["museum", clubId],
    queryFn: () => api.getClubMuseum({ params: { clubId: clubId! } }),
    enabled: !!clubId,
  });

/** Jeton cüzdanı (kişisel hesap). */
export const useWallet = () => useQuery({ queryKey: ["wallet"], queryFn: () => api.getWallet() });

/** İddia bülteni: kuponu kapanmamış maçlar ve oranlar (kapanışlar için dakikada bir). */
export const useBettingBoard = () =>
  useQuery({
    queryKey: ["betting-board"],
    queryFn: () => api.getBettingBoard(),
    refetchInterval: 60_000,
  });

/** Kuponlarım (yeniden eskiye). */
export const useCoupons = () =>
  useQuery({ queryKey: ["coupons"], queryFn: () => api.listCoupons() });

/** Kupon oyna: cüzdan ve kuponlar yenilenir. */
export function usePlaceCoupon() {
  const qc = useQueryClient();
  return useMutation({
    meta: { success: "Kupon yatırıldı" },
    mutationFn: (body: Parameters<typeof api.placeCoupon>[0]["body"]) => api.placeCoupon({ body }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["wallet"] });
      void qc.invalidateQueries({ queryKey: ["coupons"] });
    },
  });
}

/** Kara market kozmetik vitrini. */
export const useCosmeticShop = () =>
  useQuery({ queryKey: ["cosmetic-shop"], queryFn: () => api.getCosmeticShop() });

/** Menajeri olan kulüplerin görünümü (amblem süsü her rozette okunur; tek sorgu). */
export const useClubLooks = () =>
  useQuery({ queryKey: ["club-looks"], queryFn: () => api.listClubLooks(), staleTime: 60_000 });

function useShopMutation<V, R>(fn: (v: V) => Promise<R>, success?: string) {
  const qc = useQueryClient();
  return useMutation({
    meta: { success },
    mutationFn: fn,
    // Hata da olsa yenile: bakiye ya da sahiplik başka yerde değişmiş olabilir.
    onSettled: () => {
      for (const queryKey of [["cosmetic-shop"], ["club-looks"], ["wallet"]]) {
        void qc.invalidateQueries({ queryKey });
      }
    },
  });
}

/** Kozmetik satın al (jeton düşer). */
export const useBuyCosmetic = () =>
  useShopMutation((itemId: string) => api.buyCosmetic({ params: { itemId } }), "Satın alındı");

/** Kozmetik tak/çıkar, pankart yazısı. */
export const useSaveLook = () =>
  useShopMutation((body: Parameters<typeof api.saveLook>[0]["body"]) => api.saveLook({ body }));

/** Admin: pankart yazısını sil. */
export const useAdminClearBanner = () =>
  useAdminMutation(
    (v: { userId: string; reason: string }) =>
      api.adminClearBanner({ params: { userId: v.userId }, body: { reason: v.reason } }),
    [["club-looks"]],
  );

/** Stadyum süsleri: kendi kulübünün süsleme ekranı (kulübü yoksa istenmez). */
export const useStadiumDecor = (enabled = true) =>
  useQuery({
    queryKey: ["stadium-decor"],
    queryFn: () => api.getStadiumDecor(),
    enabled: enabled && isFeatureReady("stadiumDecor"),
  });

function useDecorMutation<V, R>(fn: (v: V) => Promise<R>, success?: string) {
  const qc = useQueryClient();
  return useMutation({
    meta: { success },
    mutationFn: fn,
    onSettled: () => {
      for (const queryKey of [["stadium-decor"], ["cosmetic-shop"], ["wallet"]]) {
        void qc.invalidateQueries({ queryKey });
      }
    },
  });
}

/** Süsleri kaydet (seçim tümüyle değişir). */
export const useSaveStadiumDecor = () =>
  useDecorMutation(
    (decor: StadiumDecor) => api.saveStadiumDecor({ body: { decor } }),
    "Süsler kaydedildi",
  );

/** Özel pankart görselini yükle. */
export const useUploadDecorImage = () =>
  useDecorMutation(
    (body: UploadDecorImageBody) => api.uploadDecorImage({ body }),
    "Pankart görseli yüklendi",
  );

/** Stadyum süsü satın al (kozmetik ucu; jeton düşer). */
export const useBuyDecor = () =>
  useDecorMutation((itemId: string) => api.buyCosmetic({ params: { itemId } }), "Satın alındı");

/** Maçın donmuş süsleri (canlı 3D ve tekrarlar). Hiç değişmez. */
export const useMatchDecor = (fixtureId: string | undefined, enabled = true) =>
  useQuery({
    queryKey: ["match-decor", fixtureId],
    queryFn: () => api.getMatchDecor({ params: { fixtureId: fixtureId! } }),
    enabled: !!fixtureId && enabled && isFeatureReady("stadiumDecor"),
    staleTime: 60_000,
    // Süs yüklenemezse maç ekranı bozulmaz: 3D varsayılan panoları çizer.
    throwOnError: false,
  });

/** Admin: stadyum süsünün yazısını ya da özel pankart görselini sil. */
export const useAdminClearDecor = () =>
  useAdminMutation(
    (v: { clubId: string } & AdminClearDecorBody) =>
      api.adminClearDecor({
        params: { clubId: v.clubId },
        body: { target: v.target, reason: v.reason },
      }),
    [["stadium-decor"], ["match-decor"]],
  );

/** Kara market trol vitrini. */
export const useTrollShop = () =>
  useQuery({ queryKey: ["troll-shop"], queryFn: () => api.getTrollShop() });

/** Görünüşe uygulanan etkin troller (her rozet ve isim okur; tek sorgu). */
export const useActiveTrolls = () =>
  useQuery({
    queryKey: ["trolls-active"],
    queryFn: () => api.listActiveTrolls(),
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
  });

function useTrollMutation<V, R>(fn: (v: V) => Promise<R>, success?: string) {
  const qc = useQueryClient();
  return useMutation({
    meta: { success },
    mutationFn: fn,
    // Hata da olsa yenile: ayna ya da bakiye başka yerde değişmiş olabilir.
    onSettled: () => {
      for (const queryKey of [["troll-shop"], ["trolls-active"], ["wallet"], ["news"]]) {
        void qc.invalidateQueries({ queryKey });
      }
    },
  });
}

/** Trol yap (jeton düşer; ayna varsa sana döner). */
export const usePlaceTroll = () =>
  useTrollMutation(
    (body: Parameters<typeof api.placeTroll>[0]["body"]) => api.placeTroll({ body }),
    "Trol gönderildi",
  );

/** Ayna al. */
export const useBuyDefense = () =>
  useTrollMutation((kind: "mirror") => api.buyDefense({ params: { kind } }), "Ayna alındı");

/** Admin: etkin troller, yazarıyla. */
export const useAdminTrolls = () =>
  useQuery({ queryKey: ["admin-trolls"], queryFn: () => api.adminListTrolls() });

/** Admin: trolü kaldır. */
export const useAdminRemoveTroll = () =>
  useAdminMutation(
    (v: { trollId: string; reason: string }) =>
      api.adminRemoveTroll({ params: { trollId: v.trollId }, body: { reason: v.reason } }),
    [["admin-trolls"], ["trolls-active"], ["troll-shop"], ["news"]],
  );

/** Canlı iddia bülteni (oranlar dakikada bir değişir; 5 sn'de bir tazelenir). */
export const useLiveBoard = () =>
  useQuery({
    queryKey: ["live-board"],
    queryFn: () => api.getLiveBoard(),
    refetchInterval: 5_000,
  });

/** Canlı bahislerim. */
export const useLiveBets = () =>
  useQuery({ queryKey: ["live-bets"], queryFn: () => api.listLiveBets(), refetchInterval: 10_000 });

/** Canlı bahis oyna (hata da olsa bülten tazelenir: oran değişmiş olabilir). */
export function usePlaceLiveBet() {
  const qc = useQueryClient();
  return useMutation({
    meta: { success: "Bahis alındı" },
    mutationFn: (body: Parameters<typeof api.placeLiveBet>[0]["body"]) =>
      api.placeLiveBet({ body }),
    onSettled: () => {
      for (const queryKey of [["live-board"], ["live-bets"], ["wallet"]]) {
        void qc.invalidateQueries({ queryKey });
      }
    },
  });
}

// --- Kulüp arması (GAME_DESIGN › Kulüp arması) ---

export const useCrestStatus = (enabled: boolean) =>
  useQuery({ queryKey: ["crest"], queryFn: () => api.getCrestStatus(), enabled });

function invalidateCrest(qc: ReturnType<typeof useQueryClient>) {
  for (const queryKey of [["crest"], ["clubs"], ["club"]]) void qc.invalidateQueries({ queryKey });
}

export function useSetCrest() {
  const qc = useQueryClient();
  return useMutation({
    meta: { success: "Arma kaydedildi" },
    mutationFn: (body: Parameters<typeof api.setClubCrest>[0]["body"]) =>
      api.setClubCrest({ body }),
    onSuccess: () => invalidateCrest(qc),
  });
}

export function useAdminRemoveCrest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ clubId, reason }: { clubId: string; reason: string }) =>
      api.adminRemoveCrest({ params: { clubId }, body: { reason } }),
    onSuccess: () => invalidateCrest(qc),
  });
}

// --- Kulüp marşı ve gol müziği (GAME_DESIGN › Ses ve müzik › Kulüp marşı ve gol müziği) ---

export const useClubSongs = (clubId: string | undefined, enabled = true) =>
  useQuery({
    queryKey: ["club-songs", clubId],
    queryFn: () => api.getClubSongs({ params: { clubId: clubId! } }),
    enabled: !!clubId && enabled && isFeatureReady("clubSongs"),
  });

export function useSetClubSong() {
  const qc = useQueryClient();
  return useMutation({
    meta: { success: "Müzik kaydedildi" },
    mutationFn: ({ kind, body }: { kind: ClubSongKind; body: SetClubSongBody }) =>
      api.setClubSong({ params: { kind }, body }),
    onSuccess: (songs) => qc.setQueryData(["club-songs", songs.clubId], songs),
  });
}

export function useAdminRemoveClubSong() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      clubId,
      kind,
      reason,
    }: {
      clubId: string;
      kind: ClubSongKind;
      reason: string;
    }) => api.adminRemoveClubSong({ params: { clubId, kind }, body: { reason } }),
    onSuccess: (_ok, { clubId }) => void qc.invalidateQueries({ queryKey: ["club-songs", clubId] }),
  });
}

// --- Kulüp formaları (GAME_DESIGN › Forma tasarımı) ---

export const useKitStatus = (enabled: boolean) =>
  useQuery({ queryKey: ["kits"], queryFn: () => api.getKitStatus(), enabled });

function invalidateKits(qc: ReturnType<typeof useQueryClient>) {
  for (const queryKey of [["kits"], ["clubs"], ["club"]]) void qc.invalidateQueries({ queryKey });
}

export function useSetKits() {
  const qc = useQueryClient();
  return useMutation({
    meta: { success: "Formalar kaydedildi" },
    mutationFn: (body: Parameters<typeof api.setClubKits>[0]["body"]) => api.setClubKits({ body }),
    onSuccess: () => invalidateKits(qc),
  });
}

export function useSetKitImage() {
  const qc = useQueryClient();
  return useMutation({
    meta: { success: "Forma görseli kaydedildi" },
    mutationFn: ({
      kind,
      side,
      pngBase64,
    }: {
      kind: KitKind;
      /** Formanın yüzü; verilmezse ön yüz. */
      side?: KitImageSide;
      pngBase64: string;
    }) => api.setKitImage({ params: { kind }, body: { pngBase64, ...(side ? { side } : {}) } }),
    onSuccess: () => invalidateKits(qc),
  });
}

export function useRemoveKitImage() {
  const qc = useQueryClient();
  return useMutation({
    meta: { success: "Forma görseli kaldırıldı" },
    mutationFn: ({ kind, side }: { kind: KitKind; side?: KitImageSide }) =>
      api.removeKitImage({ params: { kind }, query: side ? { side } : {} }),
    onSuccess: () => invalidateKits(qc),
  });
}

export function useAdminRemoveKitImage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      clubId,
      kind,
      side,
      reason,
    }: {
      clubId: string;
      kind: KitKind;
      side?: KitImageSide;
      reason: string;
    }) =>
      api.adminRemoveKitImage({
        params: { clubId, kind },
        body: { reason, ...(side ? { side } : {}) },
      }),
    onSuccess: () => invalidateKits(qc),
  });
}

// --- Kulüp maskotu ve sloganı (GAME_DESIGN › Kulüp maskotu ve sloganı) ---

export const useMascotStatus = (enabled: boolean) =>
  useQuery({ queryKey: ["mascot"], queryFn: () => api.getMascotStatus(), enabled });

function invalidateIdentity(qc: ReturnType<typeof useQueryClient>) {
  for (const queryKey of [["mascot"], ["clubs"], ["club"]]) void qc.invalidateQueries({ queryKey });
}

export function useSetMascot() {
  const qc = useQueryClient();
  return useMutation({
    meta: { success: "Maskot kaydedildi" },
    mutationFn: (body: Parameters<typeof api.setClubMascot>[0]["body"]) =>
      api.setClubMascot({ body }),
    onSuccess: () => invalidateIdentity(qc),
  });
}

export function useSetSlogan() {
  const qc = useQueryClient();
  return useMutation({
    meta: { success: "Slogan kaydedildi" },
    mutationFn: (slogan: string) => api.setClubSlogan({ body: { slogan } }),
    onSuccess: () => invalidateIdentity(qc),
  });
}

export function useAdminRemoveMascot() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ clubId, reason }: { clubId: string; reason: string }) =>
      api.adminRemoveMascot({ params: { clubId }, body: { reason } }),
    onSuccess: () => invalidateIdentity(qc),
  });
}

export function useAdminRemoveSlogan() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ clubId, reason }: { clubId: string; reason: string }) =>
      api.adminRemoveSlogan({ params: { clubId }, body: { reason } }),
    onSuccess: () => invalidateIdentity(qc),
  });
}

// --- Canlı taktik değişikliği (GAME_DESIGN › Canlı taktik değişikliği) ---

/** Menajerin canlı taktik durumu; devreye girme ve haklar saatle değiştiği için sık yenilenir. */
export const useLiveTactic = (fixtureId: string, enabled: boolean) =>
  useQuery({
    queryKey: ["live-tactic", fixtureId],
    queryFn: () => api.getLiveTactic({ params: { fixtureId } }),
    enabled,
    refetchInterval: 5_000,
  });

/**
 * Canlı maç ekranında diğer maçlar ve canlı puan durumu (GAME_DESIGN › Maç izleme kuralları ›
 * Diğer maçlar ve canlı puan durumu). Skorlar her maçın saatiyle ilerlediği için sık yenilenir.
 */
export const useLiveRound = (fixtureId: string, enabled: boolean) =>
  useQuery({
    queryKey: ["live-round", fixtureId],
    queryFn: () => api.getLiveRound({ params: { fixtureId } }),
    enabled,
    refetchInterval: 5_000,
  });

/**
 * Maç içi danışman (GAME_DESIGN › Analist › Maç içi danışman): kurallar ve analistin rakibin o an
 * geçerli taktiğinden gördükleri. Rakip maç içinde değişebildiği için arada yenilenir.
 */
export const useLiveScout = (fixtureId: string, enabled: boolean) =>
  useQuery({
    queryKey: ["live-scout", fixtureId],
    queryFn: () => api.getLiveScout({ params: { fixtureId } }),
    enabled: enabled && isFeatureReady("liveScout"),
    refetchInterval: 30_000,
  });

export function useSendLiveTactic(fixtureId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: Parameters<typeof api.liveTactic>[0]["body"]) =>
      api.liveTactic({ params: { fixtureId }, body }),
    onSuccess: (status) => qc.setQueryData(["live-tactic", fixtureId], status),
  });
}
