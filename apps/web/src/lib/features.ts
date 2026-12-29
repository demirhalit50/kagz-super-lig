import { ApiRequestError, type contract } from "@kagz/shared";
import { API_MODE, type ApiMode } from "./api-mode";

type EndpointName = keyof typeof contract;

interface Feature {
  label: string;
  /** Sunucu ucu hazır mı? Hazır olunca yalnızca bu satır `true` yapılır. */
  ready: boolean;
  /** Bu özelliğin uçları; hazır değilken gerçek modda hiç istenmez. */
  endpoints: readonly EndpointName[];
}

/**
 * Hangi özelliğin sunucuda hazır olduğunun TEK listesi (ROADMAP Faz 3 › gerçek sunucu denemesi).
 * Mock modunda her şey hazır sayılır; gerçek modda hazır olmayan özellik menüde ve sayfada
 * "Yakında" görünür, uçlarına istek gitmez. Burada olmayan her uç hazır sayılır.
 */
export const FEATURES = {
  /** Takas ve doğrudan satış (GAME_DESIGN › Takas ve doğrudan satış). */
  trades: {
    label: "Takas",
    ready: true,
    endpoints: [
      "listClubTrades",
      "getTradeBoard",
      "proposeTrade",
      "acceptTrade",
      "rejectTrade",
      "withdrawTrade",
    ],
  },
  /** Dostluk maçı (GAME_DESIGN › Lig ve sezon yapısı › Dostluk maçı). */
  friendlies: {
    label: "Dostluk maçı",
    ready: true,
    endpoints: [
      "listFriendlies",
      "listClubFriendlies",
      "proposeFriendly",
      "acceptFriendly",
      "rejectFriendly",
      "withdrawFriendly",
    ],
  },
  coach: {
    label: "Antrenör",
    ready: true,
    endpoints: ["listCoaches", "getClubCoach", "fireCoach"],
  },
  /** Admin transfer dönemini aç / kapat (GAME_DESIGN › Transfer › Admin aç/kapat). */
  transferWindowControls: {
    label: "Transfer dönemini aç / kapat",
    ready: true,
    endpoints: ["adminOpenTransferWindow", "adminCloseTransferWindow"],
  },
  coachShortlist: {
    label: "Antrenör adayları",
    ready: true,
    endpoints: ["getCoachShortlist", "signCoach"],
  },
  /** Gol ve asist krallığı (GAME_DESIGN › Gol ve asist krallığı). */
  leaders: {
    label: "Gol ve asist krallığı",
    ready: true,
    endpoints: ["getSeasonLeaders"],
  },
  /** Oyuncu ve kadro değerleri (GAME_DESIGN › Oyuncu ve kadro değerleri). */
  squadValues: {
    label: "Kadro değerleri",
    ready: true,
    endpoints: ["getSquadValues"],
  },
  /** Oyuncu değer sıralaması (GAME_DESIGN › Son transferler ve oyuncu değer sıralaması). */
  playerValues: {
    label: "Oyuncu değerleri",
    ready: true,
    endpoints: ["getPlayerValues"],
  },
  /** Son transferler (GAME_DESIGN › Son transferler ve oyuncu değer sıralaması). */
  recentTransfers: {
    label: "Son transferler",
    ready: true,
    endpoints: ["getTransfers"],
  },
  /** Analist (GAME_DESIGN › Analist). Karşı taktik etkisi (motor) ayrı iş. */
  analyst: {
    label: "Analist",
    ready: true,
    endpoints: [
      "listAnalysts",
      "getClubAnalyst",
      "fireAnalyst",
      "getAnalystShortlist",
      "signAnalyst",
      "getAnalystMatchReport",
      "getAnalystOpponentReport",
      "getPlanReview",
    ],
  },
  scoutNetwork: {
    label: "Scout ağı",
    ready: true,
    endpoints: ["upgradeScoutNetwork"],
  },
  scout: {
    label: "Yetenek avcısı",
    ready: true,
    endpoints: ["listScouts", "getClubScout", "fireScout", "getScoutShortlist", "signScout"],
  },
  youth: {
    label: "PAF takım",
    ready: true,
    endpoints: [
      "getYouthSquad",
      "getYouthTraining",
      "getYouthLeague",
      "saveYouthLineup",
      "getYouthProspects",
      "acceptYouthProspect",
      "saveYouthTraining",
      "saveAgeOutDecision",
      "moveSquadPlayer",
    ],
  },
  facilities: {
    label: "Tesisler",
    ready: true,
    endpoints: ["getClubFacilities", "upgradeFacility"],
  },
  cup: { label: "Kupa", ready: true, endpoints: ["getCup"] },
  press: {
    label: "Basın toplantısı",
    ready: true,
    endpoints: ["getPressConference", "answerPressQuestion"],
  },
  rivalries: { label: "Derbiler", ready: true, endpoints: ["listRivalries"] },
  divisions: {
    label: "Lig yapısı",
    ready: true,
    endpoints: ["getLeagueStructure", "adminGetSeasonPlan"],
  },
  commentary: {
    label: "Yapay zeka spiker",
    ready: true,
    endpoints: ["getMatchCommentary", "adminGetCommentator", "adminUpdateCommentator"],
  },
  goalOfWeek: {
    label: "Haftanın golü",
    ready: true,
    endpoints: ["getGoalOfWeek", "voteGoalOfWeek"],
  },
  leagueRecords: { label: "Lig rekorları", ready: true, endpoints: ["getLeagueRecords"] },
  seasonSummary: { label: "Sezon özeti kartı", ready: true, endpoints: ["getSeasonSummaries"] },
  teamOfWeek: {
    label: "Haftanın 11'i",
    ready: true,
    endpoints: ["getTeamOfWeek", "getPlayerTeamOfWeekCount"],
  },
  awards: { label: "Ödül töreni", ready: true, endpoints: ["getSeasonAwards", "voteAward"] },
  voice: {
    label: "Sesli odalar",
    ready: true,
    endpoints: ["listVoiceRooms", "joinVoiceRoom", "adminKickVoiceParticipant"],
  },
  museum: { label: "Kulüp müzesi", ready: true, endpoints: ["getClubMuseum"] },
  crest: {
    label: "Kulüp arması",
    ready: true,
    endpoints: ["getCrestStatus", "setClubCrest", "adminRemoveCrest"],
  },
  /** Kulüp marşı ve gol müziği (GAME_DESIGN › Ses ve müzik › Kulüp marşı ve gol müziği). */
  clubSongs: {
    label: "Marş ve gol müziği",
    ready: true,
    endpoints: ["getClubSongs", "setClubSong", "adminRemoveClubSong"],
  },
  /** Kulüp formaları (Halit kararı, 2026-12-04; GAME_DESIGN › Forma tasarımı). */
  kits: {
    label: "Forma",
    ready: true,
    endpoints: [
      "getKitStatus",
      "setClubKits",
      "setKitImage",
      "removeKitImage",
      "adminRemoveKitImage",
    ],
  },
  /** Kulüp maskotu ve sloganı (Halit kararı, 2026-12-04). */
  mascot: {
    label: "Kulüp maskotu ve sloganı",
    ready: true,
    endpoints: [
      "getMascotStatus",
      "setClubMascot",
      "setClubSlogan",
      "adminRemoveMascot",
      "adminRemoveSlogan",
    ],
  },
  passwordReset: {
    label: "Şifremi unuttum",
    ready: true,
    endpoints: ["requestPasswordReset", "getPasswordReset", "resetPassword"],
  },
  betting: {
    label: "İddia",
    ready: true,
    endpoints: ["getWallet", "getBettingBoard", "placeCoupon", "listCoupons"],
  },
  /** Canlı iddia (maç sırasında tekli bahis). */
  liveBetting: {
    label: "Canlı iddia",
    ready: true,
    endpoints: ["getLiveBoard", "listLiveBets", "placeLiveBet"],
  },
  /** Canlı taktik değişikliği (maç ekranında "Taktik" paneli). */
  liveTactics: {
    label: "Canlı taktik",
    ready: true,
    endpoints: ["getLiveTactic", "liveTactic"],
  },
  /** Maç içi danışman: kurallar ve analistin rakip hakkında gördükleri (GAME_DESIGN › Analist). */
  liveScout: {
    label: "Maç içi danışman",
    ready: true,
    endpoints: ["getLiveScout"],
  },
  /** Kara market sayfası ve kozmetik; trol ayrı özellik. */
  market: {
    label: "Kara market",
    ready: true,
    endpoints: ["getCosmeticShop", "buyCosmetic", "listClubLooks", "saveLook", "adminClearBanner"],
  },
  /** Stadyum süsleri (GAME_DESIGN › Kara market: stadyum süsleri). */
  stadiumDecor: {
    label: "Stadyum süsleri",
    ready: true,
    endpoints: [
      "getStadiumDecor",
      "saveStadiumDecor",
      "uploadDecorImage",
      "getMatchDecor",
      "adminClearDecor",
    ],
  },
  trolls: {
    label: "Trol",
    ready: true,
    endpoints: [
      "getTrollShop",
      "placeTroll",
      "buyDefense",
      "listActiveTrolls",
      "adminListTrolls",
      "adminRemoveTroll",
    ],
  },
  /**
   * Ek taktik seçenekleri, paket 2 (duran toplar, vurucular ve kaptan, yeni senaryolar, senaryoda
   * formasyon). Yeni uç yok; motor 0.15.0 (paket 2) ve 0.16.0 (paket 3) ile açıldı.
   */
  tacticsPack2: { label: "Taktik paket 2", ready: true, endpoints: [] },
  /** Ek taktik seçenekleri, paket 3 (oyun tarzı, oyuncu ve rakip talimatları). Yeni uç yok. */
  tacticsPack3: { label: "Taktik paket 3", ready: true, endpoints: [] },
  /** Grup davet bağlantısı (Halit kararı, 2026-12-03). */
  groupInvite: {
    label: "Grup davet bağlantısı",
    ready: true,
    endpoints: [
      "adminCreateGroupInvite",
      "adminListGroupInvites",
      "adminRevokeGroupInvite",
      "getGroupInvite",
      "joinGroupInvite",
    ],
  },
  /** Yönetici daveti: mevcut davet ucunda `role: "admin"`; sunucu hazır olana kadar seçenek gizli. */
  adminInvite: { label: "Yönetici daveti", ready: true, endpoints: [] },
  /** Bot takım silme ve çöp kutusu. */
  clubTrash: {
    label: "Takım silme",
    ready: true,
    endpoints: ["adminDeleteClub", "adminListTrashedClubs", "adminRestoreClub"],
  },
  /** Admin duyuruları. */
  announcements: { label: "Duyurular", ready: true, endpoints: ["adminCreateAnnouncement"] },
  /** Admin maç iptali: oynanmamış ya da hükmen (Halit kararı, 2026-12-03). */
  fixtureCancel: { label: "Maç iptali", ready: true, endpoints: ["adminCancelFixture"] },
  /** Ligi iptal et ve ligi yeniden başlat. */
  leagueReset: {
    label: "Ligi sıfırla",
    ready: true,
    endpoints: ["adminResetLeague"],
  },
  seasonControls: {
    label: "Lig iptali ve yeniden başlatma",
    ready: true,
    endpoints: ["adminCancelSeason", "adminRestartSeason"],
  },
  /** Adminin maç günü hızı: 1x–60x, maç sırasında da değişir (sunucu #177). */
  matchdaySpeed: {
    label: "Maç günü hızı",
    ready: true,
    endpoints: ["adminGetMatchdaySpeeds", "adminSetMatchdaySpeed", "adminSetTournamentSpeed"],
  },
  /** Sponsor teklifleri ve seçimi (Halit kararı, 2026-12-04); sunucu hazır. */
  sponsor: {
    label: "Sponsor",
    ready: true,
    endpoints: ["getClubSponsor", "chooseSponsor"],
  },
  /** Oyuncu satma (havuz ve lige direkt satış), sözleşme yenileme ve serbest bırakma. */
  contracts: {
    label: "Sözleşme ve satış",
    ready: true,
    endpoints: ["listPlayer", "unlistPlayer", "renewContract", "releasePlayer", "sellPlayer"],
  },
} as const satisfies Record<string, Feature>;

export type FeatureKey = keyof typeof FEATURES;

export function isFeatureReady(feature: FeatureKey, mode: ApiMode = API_MODE): boolean {
  return mode === "mock" || FEATURES[feature].ready;
}

const ENDPOINT_FEATURE = new Map<string, FeatureKey>(
  (Object.keys(FEATURES) as FeatureKey[]).flatMap((f) =>
    FEATURES[f].endpoints.map((e) => [e, f] as const),
  ),
);

/** Ucun ait olduğu özellik hazır değilse `true` (gerçek modda istek atılmaz). */
export function isEndpointPending(endpoint: string, mode: ApiMode = API_MODE): boolean {
  const feature = ENDPOINT_FEATURE.get(endpoint);
  return feature !== undefined && !isFeatureReady(feature, mode);
}

export const COMING_SOON_CODE = "coming_soon";

export function isComingSoonError(err: unknown): boolean {
  return err instanceof ApiRequestError && err.code === COMING_SOON_CODE;
}

/**
 * API istemcisini sarar: hazır olmayan özelliğin uçları sunucuya gitmeden "Yakında" hatasıyla
 * döner (404 `coming_soon`). Böylece sayfalar ve sayfa içi bölümler aynı yoldan "Yakında" gösterir.
 */
export function guardApiClient<T extends object>(client: T, mode: ApiMode = API_MODE): T {
  if (mode === "mock") return client;
  const guarded = { ...client } as Record<string, unknown>;
  for (const name of Object.keys(guarded)) {
    if (isEndpointPending(name, mode)) {
      guarded[name] = () =>
        Promise.reject(new ApiRequestError(404, COMING_SOON_CODE, "Bu özellik yakında geliyor."));
    }
  }
  return guarded as T;
}
