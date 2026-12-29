import {
  AUDIT_PAGE_SIZE,
  SEASON_GOAL_ERROR_MESSAGES,
  YOUTH_MAX_AGE,
  YOUTH_SQUAD_MAX,
  botStrengthSettingKey,
  type AuditEntry,
  type LateJoinPreview,
  type Club,
  type ClubIdentity,
  type ClubTraining,
  contract,
  type Endpoint,
  type GroupInvite,
  type InviteClub,
  type InviteInfo,
  type SavedTactic,
  type Setting,
  type User,
  type BettingRules,
  type CosmeticRules,
  type TrollRules,
  type LiveBetRules,
  divisionMapProblem,
  type DivisionRules,
} from "@kagz/shared";
import { DEFAULT_ENGINE_CONFIG } from "@kagz/engine";
import { http, HttpResponse, type HttpResponseResolver, type JsonBodyType } from "msw";
import type { z } from "zod";
import {
  clubs,
  fixtures,
  fixturesWithScores,
  leagueClubIds,
  matchDetail,
  matchVerification,
  matchReplay,
  MOCK_PASSWORD,
  mockGuest,
  mockUser,
  playerHistory,
  mockAttributeChanges,
  playersByClub,
  replayFixture,
  resetPlayers,
  cancelFixture,
  restartSeason,
} from "./data";
import {
  findPlayer,
  releaseClub,
  resetReleasedClubs,
  updateClub,
  updatePlayer,
} from "./admin-corrections";
import { createBotClub, createOwnClub } from "./bots";
import { mockLeagueRecords } from "./league-records";
import { mockSeasonSummaries } from "./season-summary";
import {
  mockClubTeamOfWeekPicks,
  mockPlayerTeamOfWeekCount,
  mockTeamOfWeek,
  resetTeamOfWeek,
} from "./team-of-week";
import {
  mockClear,
  mockMatchFixingCases,
  mockMatchFixingDetail,
  mockCreateClaim,
  mockDecideClaim,
  mockMyClaims,
  mockSimulate,
  mockPenalize,
  resetMatchFixing,
} from "./match-fixing";
import { clubSongsOf, removeClubSong, resetClubSongs, setClubSong } from "./club-songs";
import { crestStatus, removeCrest, resetCrests, setCrest } from "./crest";
import {
  asKitKind,
  kitStatus,
  removeKitImage,
  resetKits,
  setKitImage,
  setKits,
  wornKits,
} from "./kits";
import { mascotStatus, removeMascot, resetMascots, setMascot } from "./mascot";
import { chooseSponsor, listSponsors, resetSponsors, sponsorState } from "./sponsor";
import { loanState, mockTransferBanned, repayLoan, resetLoans, takeLoan } from "./loans";
import {
  acceptTrade,
  closeTrade,
  clubTrades,
  proposeTrade,
  resetTrades,
  tradeBoard,
} from "./trades";
import {
  acceptFriendly,
  closeFriendly,
  clubFriendlies,
  proposeFriendly,
  publicFriendlies,
  resetFriendlies,
} from "./friendlies";
import { emailPreferencesOf, resetEmailPreferences, setEmailPreferences } from "./email";
import {
  addMockPushDevice,
  mockPushSettings,
  removeMockPushDevice,
  resetMockPush,
  setMockPushPreferences,
} from "./push";
import { deleteMockInbox, markMockInboxRead, mockInbox, replyMockInbox, resetInbox } from "./inbox";
import {
  auctionState,
  financeOf,
  listPlayer,
  placeBid,
  unlistPlayer,
  resetAuction,
  adminCloseWindow,
  adminOpenWindow,
  scheduleRival,
} from "./auction";
import { clubCoach, coachShortlist, coachesPublic, fireCoach, signCoach } from "./coach";
import { seasonLeaders } from "./leaders";
import { squadValues, withMockValue } from "./squad-values";
import { playerValues, recentTransfers, resetTransfers } from "./transfers";
import {
  analystMatchReport,
  analystOpponentReport,
  analystShortlist,
  analystsPublic,
  clubAnalyst,
  clubPlanReview,
  fireAnalyst,
  signAnalyst,
} from "./analyst";
import {
  clubScout,
  fireScout,
  scoutShortlist,
  scoutsPublic,
  signScout,
  type MockIntake,
} from "./scout";
import { opponentAnalysis } from "./opponent-analysis";
import { matchTactic, nextOpponent, squadCondition } from "./condition";
import { matchPreview } from "./match-preview";
import { headToHead, listManagers, managerProfile, matchHeadToHead } from "./managers";
import { resetSeasonGoals, seasonGoals, setSeasonGoal } from "./season-goals";
import {
  resetTournaments,
  setTournamentEntry,
  tournamentById,
  tournamentHistory,
  tournamentOverview,
  tournamentTitlesOf,
  setTournamentSpeed,
  tournamentSpeed,
} from "./tournament";
import { addBugReport, listBugReports, resetBugReports, setBugReportDone } from "./bug-reports";
import { addAnnouncement, listNews, resetAnnouncements } from "./news";
import {
  addFeedComment,
  deleteFeedComment,
  deleteFeedPost,
  feedHighlight,
  feedPost,
  findFeedComment,
  listFeed,
  resetFeed,
  setFeedLike,
} from "./feed";
import { deleteClub, listTrashedClubs, resetClubTrash, restoreClub } from "./club-trash";
import { answerPress, pressConference, resetPress } from "./press";
import { rivalries } from "./derby";
import { cup, cupFixtureList, cupFixtures, overrideCupFixture, resetCup } from "./cup";
import { goalOfWeek, resetGoalOfWeek, voteGoalOfWeek } from "./goal-of-week";
import { mockPurchases, resetAwards, seasonAwards, voteAward, type AwardsInput } from "./awards";
import { clubMuseum } from "./museum";
import {
  bettingBoard,
  listCoupons,
  placeCoupon,
  resetBetting,
  setFavorite,
  wallet,
} from "./betting";
import {
  buyCosmetic,
  clearBanner,
  clubLooks,
  cosmeticShop,
  resetCosmetics,
  saveLook,
  ownedBy,
} from "./cosmetics";
import {
  clearDecor,
  decorRulesFrom,
  decorStatus,
  matchDecor,
  resetStadiumDecor,
  saveDecor,
  uploadImage,
} from "./stadium-decor";
import {
  activeEffects,
  adminTrolls,
  buyDefense,
  placeTroll,
  removeTroll,
  resetTrolls,
  trollShop,
} from "./trolls";
import {
  divisionStandings,
  leagueStructure,
  markSeasonCancelled,
  nextSeasonClubIds,
  reusableSeason,
  resetDivisions,
  endInterim,
  isInterim,
  setMockResetInterim,
  seasonPlan,
  setMockDivisions,
  tagFixture,
  withDivision,
} from "./divisions";
import { listLiveBets, liveBoard, placeLiveBet, resetLiveBetting } from "./live-betting";
import {
  joinVoice,
  kickFromVoice,
  resetVoice,
  stopVoiceShare,
  voiceRooms,
  type VoiceRules,
} from "./voice";
import { matchCommentary } from "./ai-commentary";
import { commentatorState, resetCommentator, updateCommentator } from "./commentator";
import { clubFacilities, resetFacilities, scoutNetworkOf, upgradeFacility } from "./facilities";
import {
  cancelMockAttributeTraining,
  mockAttributeTraining,
  resetAttributeTraining,
  saveMockAttributeTraining,
} from "./attribute-training";
import { mockTacticFamiliarity } from "./tactic-familiarity";
import { mockTrainingReport } from "./training-report";
import {
  movePlayer,
  acceptProspect,
  releaseYouth,
  resetYouth,
  saveDecision,
  saveLineup,
  youthLeague,
  youthProspects,
  youthSquad,
} from "./youth";
import {
  adjustBudget,
  financeDetail,
  financeSummary,
  releasePlayer,
  sellPlayer,
  renewPlayer,
  resetContracts,
  resetExtraTransactions,
  wageOf,
} from "./economy";
import { listMatchdaySpeeds, liveHandlers, resetLiveRooms, setMatchdaySpeed } from "./live";

/**
 * MSW mock API. Yollar ve şemalar @kagz/shared sözleşmesinden gelir.
 * Her yanıt, gerçek sunucu gibi, yanıt şemasıyla parse edilir; böylece mock'lar sözleşmeden sapamaz.
 * Backend'de henüz olmayan bir uç için: önce shared'a ekle, sonra buraya handler yaz.
 */

const API = "/api";
const tactics = new Map<string, SavedTactic>();
/** Antrenman odağının çarpanları (sunucudaki `training.*` varsayılanları). */
const TRAINING_RATES = { focus: 1.2, other: 0.93 };
const trainings = new Map<string, ClubTraining>();
const youthTrainings = new Map<string, ClubTraining>();
/** Sunucudaki `settings/defaults.ts`ten bir seçki (açıklamalar oradan). */
function defaultSettings(): Setting[] {
  const d = (key: string, value: unknown, description: string): Setting => ({
    key,
    value,
    isDefault: true,
    defaultValue: structuredClone(value),
    description,
  });
  return [
    // Motor ayarlarının varsayılanı motordan okunur (sunucu da öyle yapıyor).
    d(
      "engine.homeAdvantage",
      DEFAULT_ENGINE_CONFIG.homeAdvantage,
      "Ev sahibi avantajı: ev sahibinin başarı oranlarına çarpan olarak eklenen pay",
    ),
    d(
      "engine.xgMultiplier",
      DEFAULT_ENGINE_CONFIG.xgMultiplier,
      "Genel xG çarpanı (maç başı gol dengesi, 1 = etkisiz)",
    ),
    d(
      "engine.tacticStrength",
      DEFAULT_ENGINE_CONFIG.tacticStrength,
      "Taktiklerin birbirini kesme gücü: 1 = orta (doğru karşı taktik ~5–10 kazanma puanı), 0 = kapalı",
    ),
    d("league.matchdayCron", "0 22 * * 1,3,5", "Maç günü zamanlaması (cron)"),
    d("league.tacticLockMinutes", 0, "Taktik maçtan kaç dakika önce kilitlenir"),
    d("press.harshSuccessChance", 0.7, "Basın toplantısında sert cevabın +1 getirme olasılığı"),
    d("press.trollSuccessChance", 0.5, "Basın toplantısında trol cevabın +1 getirme olasılığı"),
    d("press.moraleThreshold", 2, "Moralin değişmesi için gereken toplam puan (±)"),
    d("press.moraleEffect", 0.25, "Moral yüksek/düşükken o maçta tüm özelliklere etkisi"),
    d("derby.threshold", 10, "Eşleşmenin derbi olması için gereken gerginlik puanı"),
    d("derby.points.redCard", 3, "Gerginlik: kırmızı kart başına"),
    d("derby.points.yellowCard", 0, "Gerginlik: sarı kart başına (0: sayılmaz)"),
    d("derby.points.closeResult", 1, "Gerginlik: bir farklı ya da berabere maç"),
    d("derby.points.lateGoal", 1, "Gerginlik: son 10 dakikada gol başına"),
    d("derby.points.thrashing", 3, "Gerginlik: 4 ve üstü farklı maç"),
    d("derby.points.pressRemark", 1, "Gerginlik: basında rakibe sert ya da trol cevap başına"),
    d("derby.seasonCarryOver", 0.5, "Yeni sezona devreden gerginlik payı"),
    d("derby.attendanceBonus", 0.15, "Derbide stadyum doluluğuna eklenen pay"),
    d("derby.cardMultiplier", 1.25, "Derbide kart olasılığı çarpanı"),
    d("derby.points.brawl", 5, "Gerginlik: maçta çıkan kavga (kartları ayrıca sayılır)"),
    d("brawl.minTension", 5, "Kavga: gerginlik bunun altındaysa maçta kavga çıkmaz"),
    d("brawl.chancePerTension", 0.005, "Kavga: gerginlik puanı başına maç başına olasılık"),
    d("brawl.maxChance", 0.15, "Kavga: maç başına en yüksek olasılık"),
    d("brawl.redChance", 0.4, "Kavga: başlatanın doğrudan kırmızı görme olasılığı"),
    d("brawl.minCards", 2, "Kavga: kart gören en az oyuncu (başlatan dahil)"),
    d("brawl.maxCards", 4, "Kavga: kart gören en çok oyuncu (başlatan dahil)"),
    d("cup.underdogGap", 4, "Kupa ateşi: ligde en az kaç sıra aşağıdaki takım"),
    d("cup.underdogBonus", 0.5, "Kupa ateşi: o maçta tüm özelliklere eklenen değer"),
    d("cup.extraTimeMinutes", 30, "Beraberlikte uzatma süresi (dakika)"),
    d("cup.prize.roundWin", 500_000, "Kupada tur geçen kulübe ödül (€)"),
    d("cup.prize.runnerUp", 1_000_000, "Kupa finalinde kaybedene ödül (€)"),
    d("cup.prize.winner", 2_000_000, "Kupa şampiyonuna ödül (€)"),
    d("league.squadMin", 18, "A takım en az oyuncu"),
    d("league.squadMax", 25, "A takım en fazla oyuncu"),
    d("league.maxClubs", 25, "Ligde en fazla kulüp (bot dahil)"),
    d("league.relegationSpots", 2, "İki lig varken doğrudan düşen / çıkan takım sayısı"),
    d("league.playoff", true, "İki lig varken Süper Lig – 1. Lig play-off maçı oynanır mı"),
    d(
      "league.firstDivisionIncomeFactor",
      0.6,
      "1. Lig'de maç, yayın ve sıralama gelirinin Süper Lig'e oranı",
    ),
    d("goalOfWeek.candidates", 5, "Haftanın golü aday sayısı (zorluk puanı en yüksek goller)"),
    d(
      "feed.commentCooldownSeconds",
      10,
      "Sosyal akış: bir üyenin art arda iki yorumu arasındaki en kısa süre (saniye)",
    ),
    d(
      "feed.commentNotifyMinutes",
      30,
      "Sosyal akış: aynı paylaşıma bu kadar dakika içinde gelen yorumlar tek bildirimde toplanır",
    ),
    d("awards.votingDays", 3, "Sezon sonu ödül oylaması kaç gün açık (son lig maçından sonra)"),
    d("awards.candidates", 5, "Sezon sonu ödüllerinde aday sayısı (Puskás hariç)"),
    d(
      "awards.minMatchShare",
      0.5,
      "Ödül adayı olmak için kulübün lig maçlarının en az bu oranında oynamak",
    ),
    d("awards.youngMaxAge", 21, "Yılın genç oyuncusu için en büyük yaş"),
    d("awards.potentialChance", 0.25, "Ödül kazananın (Çöp hariç) PO artışı olasılığı"),
    d("awards.potentialBoost", 3, "Ödül kazananın PO artışı"),
    d("awards.growthChance", 0.25, "Ödül kazananın (Çöp hariç) GK artışı olasılığı"),
    d("awards.growthBoost", 0.1, "Ödül kazananın GK artışı"),
    // Sunucu varsayılanı (2026-12-05'te 10 MY yükseldi; önce 45 / 52 / 58 / 64 / 70).
    d("bot.strength.veryWeak", 55, "Bot gücü 'Çok zayıf': ilk 11 ortalama MY"),
    d("bot.strength.weak", 62, "Bot gücü 'Zayıf': ilk 11 ortalama MY"),
    d("bot.strength.average", 68, "Bot gücü 'Orta': ilk 11 ortalama MY"),
    d("bot.strength.strong", 74, "Bot gücü 'Güçlü': ilk 11 ortalama MY"),
    d("bot.strength.veryStrong", 80, "Bot gücü 'Çok güçlü': ilk 11 ortalama MY"),
    d("betting.winReward", 1500, "İddia: kulüp maç kazanınca menajerin hesabına yatan jeton"),
    d("betting.drawReward", 1000, "İddia: kulüp berabere kalınca yatan jeton"),
    d("betting.lossReward", 600, "İddia: kulüp kaybedince yatan jeton"),
    d("betting.startBalance", 1000, "İddia: başlangıç jetonu"),
    d("betting.minStake", 10, "İddia: kupona en az yatırılan jeton"),
    d("betting.maxStake", 500, "İddia: kupona en çok yatırılan jeton"),
    d("betting.minBankos", 1, "İddia: kuponda en az banko"),
    d("betting.maxBankos", 3, "İddia: kuponda en çok banko"),
    d("betting.maxExtras", 8, "İddia: bankoların yanına en çok ek seçim"),
    d("betting.closeMinutes", 1, "İddia: kupon maçtan kaç dakika önce kapanır"),
    d("market.priceCommon", 500, "Kara market: sıradan kozmetik fiyatı (jeton)"),
    d("market.priceRare", 2000, "Kara market: nadir kozmetik fiyatı (jeton)"),
    d("market.priceLegendary", 6000, "Kara market: efsane kozmetik fiyatı (jeton)"),
    d("market.priceSelect", 1000, "Kara market: seçkin eşya fiyatı (jeton)"),
    d("market.priceEpic", 15000, "Kara market: destansı eşya fiyatı (jeton)"),
    d("decor.boardMaxLength", 36, "Stadyum süsleri: pano ve LED yazısı en çok kaç karakter"),
    d(
      "troll.price.managerNickname",
      300,
      "Trol: menajere lakap, 24 saatlik fiyat (48 sa ×1,5, 72 sa ×2)",
    ),
    d("troll.price.playerNickname", 300, "Trol: oyuncuya lakap, 24 saatlik fiyat"),
    d("troll.price.emblemScribble", 500, "Trol: amblem karalama, 24 saatlik fiyat"),
    d("troll.price.stadiumName", 500, "Trol: stadyum adı, 24 saatlik fiyat"),
    d("troll.price.pinkKit", 700, "Trol: pembe forma, 24 saatlik fiyat"),
    d("troll.price.fakeNews", 800, "Trol: yalan haber fiyatı (hep 24 saat)"),
    d("troll.anonMultiplier", 2, "Trol: anonim kalmanın fiyat çarpanı"),
    d("troll.mirrorPrice", 1200, "Trol: ayna fiyatı"),
    d("troll.mirrorHours", 72, "Trol: ayna süresi (saat; ilk trolde tükenir)"),
    d("troll.fakeNewsRevealHours", 24, "Trol: yalan haber kaç saat sonra açıklanır"),
    d("troll.nicknameMaxLength", 24, "Trol: lakabın en çok karakteri"),
    d("troll.stadiumNameMaxLength", 40, "Trol: sahte stadyum adının en çok karakteri"),
    d("troll.extraMaxLength", 120, "Trol: yalan haber ek cümlesinin en çok karakteri"),
    d("market.bannerMaxLength", 40, "Kara market: pankart yazısının en çok karakteri"),
    d("betting.liveOddsFactor", 0.6, "Canlı iddia: oran, maç öncesi oranın kaç katı (0,6 = %60)"),
    d("betting.liveCloseMinute", 80, "Canlı iddia: bu dakikadan sonra kapanır"),
    d("betting.oddsBoost", 0.1, "İddia: oranlar adil orandan ne kadar cömert (0,1 = %10)"),
    // Efsane listesinin boyu (Hamıbıra onayı, 2026-12-09).
    d(
      "museum.legendCount",
      5,
      "Kulüp müzesi: en çok maç ve en çok gol listelerinden kaç oyuncu efsane",
    ),
    d("voice.matchRoomOpenMinutes", 15, "Maç ses odası maçtan kaç dakika önce açılır"),
    d("voice.matchRoomCloseMinutes", 15, "Maç ses odası maç bittikten kaç dakika sonra kapanır"),
    // Çıkarılan kişinin odaya giriş yasağı (Hamıbıra onayı, 2026-12-09).
    d("voice.kickMinutes", 60, "Admin ses odasından çıkardığı kişi kaç dakika giremez"),
  ];
}
const settings: Setting[] = defaultSettings();
const numSetting = (key: string) => Number(settings.find((s) => s.key === key)?.value);
const lockMinutes = () => numSetting("league.tacticLockMinutes");
const divisionRules = (): DivisionRules => ({
  directSpots: numSetting("league.relegationSpots"),
  playoff: settings.find((x) => x.key === "league.playoff")?.value === true,
  firstIncomeFactor: numSetting("league.firstDivisionIncomeFactor"),
});
const bettingRules = (): BettingRules => ({
  winReward: numSetting("betting.winReward"),
  drawReward: numSetting("betting.drawReward"),
  lossReward: numSetting("betting.lossReward"),
  startBalance: numSetting("betting.startBalance"),
  minStake: numSetting("betting.minStake"),
  maxStake: numSetting("betting.maxStake"),
  minBankos: numSetting("betting.minBankos"),
  maxBankos: numSetting("betting.maxBankos"),
  maxExtras: numSetting("betting.maxExtras"),
  closeMinutes: numSetting("betting.closeMinutes"),
  oddsBoost: numSetting("betting.oddsBoost"),
});
const cosmeticRules = (): CosmeticRules => ({
  prices: {
    common: numSetting("market.priceCommon"),
    rare: numSetting("market.priceRare"),
    legendary: numSetting("market.priceLegendary"),
  },
  bannerMaxLength: numSetting("market.bannerMaxLength"),
});
const decorRules = () => decorRulesFrom(numSetting);
const stadiumLevelOf = (clubId: string) => clubFacilities(clubId, false).stadium.level;
const myDecor = (user: User) =>
  decorStatus(
    user.clubId!,
    stadiumLevelOf(user.clubId!),
    ownedBy(user.id),
    decorRules(),
    wallet(seasonFixtures(), user, bettingRules()).balance,
  );
const trollRules = (): TrollRules => ({
  prices: {
    managerNickname: numSetting("troll.price.managerNickname"),
    playerNickname: numSetting("troll.price.playerNickname"),
    emblemScribble: numSetting("troll.price.emblemScribble"),
    stadiumName: numSetting("troll.price.stadiumName"),
    pinkKit: numSetting("troll.price.pinkKit"),
    fakeNews: numSetting("troll.price.fakeNews"),
  },
  anonMultiplier: numSetting("troll.anonMultiplier"),
  mirrorPrice: numSetting("troll.mirrorPrice"),
  mirrorHours: numSetting("troll.mirrorHours"),
  fakeNewsRevealHours: numSetting("troll.fakeNewsRevealHours"),
  nicknameMaxLength: numSetting("troll.nicknameMaxLength"),
  stadiumNameMaxLength: numSetting("troll.stadiumNameMaxLength"),
  extraMaxLength: numSetting("troll.extraMaxLength"),
});
const liveBetRules = (): LiveBetRules => ({
  oddsFactor: numSetting("betting.liveOddsFactor"),
  closeMinute: numSetting("betting.liveCloseMinute"),
  minStake: numSetting("betting.minStake"),
  maxStake: numSetting("betting.maxStake"),
});
const voiceRules = (): VoiceRules => ({
  openMinutes: numSetting("voice.matchRoomOpenMinutes"),
  closeMinutes: numSetting("voice.matchRoomCloseMinutes"),
  kickMinutes: numSetting("voice.kickMinutes"),
});
/** Sezonun bütün maçları: lig ve kupa. */
const seasonFixtures = () => [...fixtures, ...cupFixtures(cupRules())];

/** Sezon sonu ödülleri için girdi: lig maçları, haftanın golü kazananları, şampiyonlar, kurallar. */
function awardsInput(): AwardsInput {
  const c = cup(cupRules());
  return {
    league: fixtures,
    goalWinners: goalOfWeek(seasonFixtures(), null, numSetting("goalOfWeek.candidates")).winners,
    // Şampiyon puan tablosunun birincisidir: kredi puan cezası ve lig ayrımı dahil (Süper Lig).
    championClubId: divisionStandings().rows[0]?.clubId ?? null,
    cupWinnerClubId: c.rounds.at(-1)?.ties[0]?.winnerClubId ?? null,
    rules: {
      votingDays: numSetting("awards.votingDays"),
      candidates: numSetting("awards.candidates"),
      minMatchShare: numSetting("awards.minMatchShare"),
      youngMaxAge: numSetting("awards.youngMaxAge"),
      potentialChance: numSetting("awards.potentialChance"),
      potentialBoost: numSetting("awards.potentialBoost"),
      growthChance: numSetting("awards.growthChance"),
      growthBoost: numSetting("awards.growthBoost"),
    },
  };
}

const cupRules = () => ({
  underdogGap: numSetting("cup.underdogGap"),
  underdogBonus: numSetting("cup.underdogBonus"),
  extraTimeMinutes: numSetting("cup.extraTimeMinutes"),
  prizes: {
    roundWin: numSetting("cup.prize.roundWin"),
    runnerUp: numSetting("cup.prize.runnerUp"),
    winner: numSetting("cup.prize.winner"),
  },
});
/** Lig ve kupa maçları arasında id ile arar (maç ekranı). */
const cupFixture = (id: string | undefined) => cupFixtures(cupRules()).find((x) => x.id === id);
const anyFixture = (id: string | undefined) => fixtures.find((x) => x.id === id) ?? cupFixture(id);
const derbyRules = () => ({
  threshold: numSetting("derby.threshold"),
  attendanceBonus: numSetting("derby.attendanceBonus"),
  cardMultiplier: numSetting("derby.cardMultiplier"),
});
const tensionPoints = () => ({
  redCard: numSetting("derby.points.redCard"),
  yellowCard: numSetting("derby.points.yellowCard"),
  closeResult: numSetting("derby.points.closeResult"),
  lateGoal: numSetting("derby.points.lateGoal"),
  thrashing: numSetting("derby.points.thrashing"),
  pressRemark: numSetting("derby.points.pressRemark"),
  brawl: numSetting("derby.points.brawl"),
});
const pressRules = () => ({
  harshSuccessChance: numSetting("press.harshSuccessChance"),
  trollSuccessChance: numSetting("press.trollSuccessChance"),
  threshold: numSetting("press.moraleThreshold"),
  effect: numSetting("press.moraleEffect"),
});

/** Mock hesaplar (e-posta → kullanıcı + şifre). Davetle açılan hesaplar buraya eklenir. */
const accounts = new Map<string, { user: User; password: string }>();

/**
 * Mock oturum: giriş yapan kullanıcının id'si. Gerçek sunucudaki çerezli oturumun yerine geçer.
 * Bellekte tutulur; tarayıcıda sayfa yenilenince korunsun diye ayrıca localStorage'a yazılır.
 */
const SESSION_KEY = "kagz-mock-session";
function readStored(): string | null {
  try {
    return globalThis.localStorage?.getItem(SESSION_KEY) ?? null;
  } catch {
    return null;
  }
}
let sessionUserId: string | null = null;
const session = {
  user(): User | null {
    if (!sessionUserId) return null;
    for (const a of accounts.values()) if (a.user.id === sessionUserId) return a.user;
    return null;
  },
  set(userId: string | null) {
    sessionUserId = userId;
    try {
      if (userId) globalThis.localStorage?.setItem(SESSION_KEY, userId);
      else globalThis.localStorage?.removeItem(SESSION_KEY);
    } catch {
      // depolama yoksa oturum yalnızca bu sayfa yüklemesinde yaşar
    }
  },
};

/**
 * Mock admin iki faktörlü doğrulama (gerçeği sunucuda, `packages/shared/src/totp.ts`).
 * Mock'ta `000000` dışındaki her 6 haneli kod geçer; üst üste 5 yanlış koddan sonra 429.
 * Doğrulama oturuma bağlıdır: giriş ve çıkışta düşer.
 */
export const MOCK_TOTP_CODE = "123456";
const MOCK_TOTP_SECRET = "JBSWY3DPEHPK3PXPKAGZMOCK";
interface TotpState {
  enabled: boolean;
  verified: boolean;
  pending: boolean;
  fails: number;
}
const totpStates = new Map<string, TotpState>();
function totpOf(user: User): TotpState {
  let t = totpStates.get(user.id);
  if (!t) {
    t = { enabled: false, verified: false, pending: false, fails: 0 };
    totpStates.set(user.id, t);
  }
  return t;
}
/** Testler için: sunucudaki `totp:reset` gibi kurulumu siler. */
export function mockTotpReset(userId: string) {
  totpStates.set(userId, { enabled: false, verified: false, pending: false, fails: 0 });
}
/** Adminlere iki faktör durumu eklenir (`User.totp`). */
function withTotp(user: User | null): User | null {
  if (!user || user.role !== "admin") return user;
  const t = totpOf(user);
  return { ...user, totp: { enabled: t.enabled, verified: t.verified } };
}
function checkTotpCode(t: TotpState, code: string): Response | null {
  if (t.fails >= 5) return error(429, "too_many_attempts", "Çok fazla deneme");
  if (code === "000000") {
    t.fails += 1;
    return error(400, "invalid_totp", "Kod geçersiz");
  }
  t.fails = 0;
  return null;
}

/** Mock davetler. Süre gerçek sunucuda `settings` > `auth.inviteTtlHours` (varsayılan 24). */
const INVITE_TTL_MS = 24 * 60 * 60 * 1000;
type MockInvite = InviteInfo & { used: boolean };
const invites = new Map<string, MockInvite>();

/** Mock grup bağlantıları. Süre gerçek sunucuda `auth.groupInviteTtlHours` (varsayılan 12). */
export const GROUP_INVITE_TTL_MS = 12 * 60 * 60 * 1000;
const groupInvites = new Map<string, GroupInvite>();
const activeGroupInvite = (g: GroupInvite) => !g.revoked && Date.parse(g.expiresAt) > Date.now();

/**
 * Mock "şifremi unuttum" bağlantıları (gerçekte e-postayla gider). Mock'ta e-posta yok: üretilen
 * bağlantı konsola yazılır, testler `lastMockPasswordResetToken` ile alır. Süre 1 saat.
 */
const PASSWORD_RESET_TTL_MS = 60 * 60 * 1000;
const passwordResets = new Map<string, { email: string; expiresAt: string; used: boolean }>();
let lastPasswordResetToken: string | null = null;
export const lastMockPasswordResetToken = () => lastPasswordResetToken;

function findPasswordReset(token: string | undefined) {
  const r = token ? passwordResets.get(token) : undefined;
  if (!r || r.used) return error(404, "reset_not_found", "Bağlantı geçersiz ya da kullanılmış");
  if (Date.parse(r.expiresAt) <= Date.now()) {
    return error(410, "reset_expired", "Bağlantının süresi dolmuş");
  }
  return r;
}

/** Mock modda elle denemek için sabit bağlantılar: /invite/<kod> */
export const DEMO_INVITE_TOKEN = "demo-davet-baglantisi-0001";
export const DEMO_EXPIRED_TOKEN = "demo-suresi-dolmus-00001";

/**
 * Mock işlem kaydı (gerçekte append-only `audit_log`). En yeni sonda tutulur.
 * Sayfalamayı denemek için başlangıçta bir sayfadan fazla örnek kayıt üretilir.
 */
const audit: AuditEntry[] = [];
/**
 * Bekleyen kulüpleri lige al (mock): sırada bekleyenler `joinsSeason`ı dolu kulüpler; sezon,
 * resmi (lig ya da kupa) bir maç oynanmamış, kilitlenmemiş ya da iptal edilmemişse başlamamıştır.
 */
function mockJoiningClubs() {
  const season = fixtures[0]?.season ?? null;
  const started = fixtures.some(
    (f) =>
      (!f.competition || f.competition === "league" || f.competition === "cup") &&
      f.status !== "scheduled" &&
      f.status !== "postponed",
  );
  const waiting = clubs.filter((c) => c.joinsSeason).map((c) => ({ id: c.id, name: c.name }));
  return {
    season,
    started,
    clubs: waiting,
    midSeason: started && waiting.length > 0 ? mockLateJoin(waiting.length) : null,
  };
}

/**
 * Sezon ortasında lige almanın kaba önizlemesi (mock'ta fikstür değişmez; gerçek plan sunucuda,
 * `domain/late-join.ts`). Yeni kulüp her normal maç gününde oynar; sığmayan maçları ve yer açtığı
 * maçlar ek günlere. Ligin kalan maçı yoksa null.
 */
function mockLateJoin(joining: number): LateJoinPreview | null {
  const league = fixtures.filter((f) => !f.competition || f.competition === "league");
  const upcoming = league.filter((f) => f.status === "scheduled");
  if (upcoming.length === 0) return null;
  const playedRounds = Math.max(
    0,
    ...league.filter((f) => f.status !== "scheduled").map((f) => f.round),
  );
  const remaining = new Set(upcoming.map((f) => f.round)).size;
  const members = new Set(league.flatMap((f) => [f.homeClubId, f.awayClubId])).size;
  const added = joining * 2 * members + joining * (joining - 1);
  const perClub = 2 * (members + joining - 1);
  const extraMatchdays = Math.max(perClub - remaining, 1);
  const free = Math.max(remaining - 1, 0);
  const extendedMatchdays = Math.max(extraMatchdays - free, 0);
  const last = Math.max(...league.map((f) => Date.parse(f.scheduledAt)));
  const cupStarted = fixtures.some((f) => f.competition === "cup" && f.status !== "scheduled");
  const hasCup = fixtures.some((f) => f.competition === "cup");
  return {
    playedRounds,
    extraMatchdays,
    extendedMatchdays,
    added,
    moved: remaining * joining,
    previousEndsAt: new Date(last).toISOString(),
    endsAt: new Date(last + extendedMatchdays * 3.5 * 86_400_000).toISOString(),
    cup: !hasCup ? "none" : cupStarted ? "excluded" : "redraw",
  };
}

function writeAudit(
  actor: User | null,
  action: string,
  target: string | null,
  before: unknown = null,
  after: unknown = null,
  at = new Date(),
) {
  audit.push({
    id: audit.length + 1,
    createdAt: at.toISOString(),
    actor: actor && { userId: actor.id, displayName: actor.displayName },
    action,
    target,
    before: before as AuditEntry["before"],
    after: after as AuditEntry["after"],
  });
}

/** Örnek geçmiş: seed, sezon, ayar değişiklikleri, maç günleri, bir erteleme. */
function seedAudit() {
  audit.length = 0;
  const DAY = 24 * 60 * 60 * 1000;
  const start = Date.now() - 40 * DAY;
  const at = (d: number, h = 21) => new Date(start + d * DAY + h * 60 * 60 * 1000);
  writeAudit(null, "seed", null, null, { clubs: 12, players: 240 }, at(0, 10));
  writeAudit(mockUser, "season.start", "1", null, { season: 1, clubs: 12 }, at(0, 11));
  writeAudit(mockUser, "fixture.generate", "1", null, { rounds: 22 }, at(0, 11));
  writeAudit(
    mockUser,
    "settings.update",
    "engine.homeAdvantage",
    { value: 0.02 },
    { value: 0.015 },
    at(1, 18),
  );
  for (let d = 2; d < 38; d++) {
    writeAudit(null, "matchday.run", `hafta-${d - 1}`, null, { fixtures: 6 }, at(d));
    if (d % 6 === 0) {
      writeAudit(mockUser, "invite.create", "Yeni Üye", null, { kind: "new" }, at(d, 15));
    }
    if (d % 5 === 0) {
      const v = 60 + (d % 3) * 15;
      writeAudit(
        mockUser,
        "settings.update",
        "league.tacticLockMinutes",
        { value: 60 },
        { value: v },
        at(d, 16),
      );
    }
    if (d === 20) {
      writeAudit(
        mockUser,
        "fixture.postpone",
        "fx-61",
        { scheduledAt: at(20).toISOString() },
        { scheduledAt: at(23).toISOString() },
        at(d, 19),
      );
    }
  }
}

/** Testler için (ve modül yüklenince): hesapları, davetleri, taktikleri ve oturumu başa döndürür. */
/** Kalan maçları yeni takvime taşıma (mock): bir kez taşınınca önizleme 0 gösterir. */
let mockRescheduled = false;
export function resetMockSession() {
  resetTournaments();
  mockRescheduled = false;
  resetMatchFixing();
  resetTeamOfWeek();
  resetSeasonGoals();
  accounts.clear();
  accounts.set(mockUser.email, { user: mockUser, password: MOCK_PASSWORD });
  accounts.set(mockGuest.email, { user: mockGuest, password: MOCK_PASSWORD });
  invites.clear();
  passwordResets.clear();
  lastPasswordResetToken = null;
  groupInvites.clear();
  resetClubTrash();
  resetAnnouncements();
  resetBugReports();
  resetFeed();
  totpStates.clear();
  // Mock admin kurulumu yapmış başlar; panele girerken kod sorulur.
  totpStates.set(mockUser.id, { enabled: true, verified: false, pending: false, fails: 0 });
  tactics.clear();
  trainings.clear();
  youthTrainings.clear();
  resetAttributeTraining();
  settings.splice(0, settings.length, ...defaultSettings());
  seedAudit();
  resetPlayers();
  resetTransfers();
  resetExtraTransactions();
  resetContracts();
  resetYouth();
  resetAuction();
  resetFacilities();
  resetCommentator();
  resetPress();
  resetCup();
  resetGoalOfWeek();
  resetAwards();
  resetVoice();
  resetBetting();
  resetCosmetics();
  resetStadiumDecor();
  resetTrolls();
  resetDivisions();
  resetLiveBetting();
  resetLiveRooms();
  resetCrests();
  resetClubSongs();
  resetKits();
  resetMascots();
  resetSponsors();
  resetLoans();
  resetEmailPreferences();
  resetMockPush();
  resetInbox();
  resetReleasedClubs();
  resetTrades();
  resetFriendlies();
  const future = new Date(Date.now() + INVITE_TTL_MS).toISOString();
  invites.set(DEMO_INVITE_TOKEN, {
    kind: "new",
    email: "yeni.uye@kagz.local",
    displayName: "Yeni Üye",
    expiresAt: future,
    used: false,
  });
  invites.set(DEMO_EXPIRED_TOKEN, {
    kind: "reset",
    email: mockUser.email,
    displayName: mockUser.displayName,
    expiresAt: new Date(Date.now() - 60_000).toISOString(),
    used: false,
  });
  session.set(null);
}
{
  // Yenilemeden önceki oturumu koru (reset depoyu da temizler).
  const stored = readStored();
  resetMockSession();
  session.set(stored);
}

/** Geçerli grup bağlantısını döner ya da 404/410 yanıtı. */
function findGroupInvite(token: string | undefined): GroupInvite | Response {
  const g = token ? groupInvites.get(token) : undefined;
  if (!g || g.revoked)
    return error(404, "invite_not_found", "Bağlantı geçersiz ya da iptal edilmiş");
  if (Date.parse(g.expiresAt) <= Date.now()) {
    return error(410, "invite_expired", "Bağlantının süresi dolmuş");
  }
  return g;
}

/** Geçerli daveti döner ya da 404/410 yanıtı. */
function findInvite(token: string | undefined): MockInvite | Response {
  const inv = token ? invites.get(token) : undefined;
  if (!inv || inv.used)
    return error(404, "invite_not_found", "Bağlantı geçersiz ya da kullanılmış");
  if (Date.parse(inv.expiresAt) <= Date.now()) {
    return error(410, "invite_expired", "Bağlantının süresi dolmuş");
  }
  return inv;
}

const error = (status: number, code: string, message: string, details?: unknown) =>
  HttpResponse.json({ error: { code, message, ...(details ? { details } : {}) } }, { status });

function handle<E extends Endpoint>(
  ep: E,
  resolver: (args: {
    params: Record<string, string>;
    url: URL;
    body: unknown;
  }) => z.input<E["response"]> | Response | Promise<z.input<E["response"]> | Response>,
) {
  const method = ep.method.toLowerCase() as "get" | "post" | "put" | "delete";
  const handler: HttpResponseResolver = async ({ request, params }) => {
    const body = ep.method === "GET" ? undefined : await request.json().catch(() => undefined);
    const result = await resolver({
      params: params as Record<string, string>,
      url: new URL(request.url),
      body,
    });
    if (result instanceof Response) return result;
    return HttpResponse.json(ep.response.parse(result) as JsonBodyType);
  };
  return http[method](API + ep.path, handler);
}

/** Altyapı seviyesine göre sezon başında gelecek genç sayısı (avcı ekranındaki beklenti). */
function intakeCountOf(clubId: string): number {
  const academy = clubFacilities(clubId, false).academy;
  return academy.levels[academy.level - 1]?.youth?.perSeason ?? 0;
}

/**
 * Avcı ekranındaki beklenti: avcının getireceği genç sayısı ve kadroyu `YOUTH_SQUAD_MAX`'e
 * tamamlayacak dolgu genç tahmini (sezon sonunda 21'i geçecekler düşülür).
 */
function intakeOf(clubId: string): MockIntake {
  const staying = youthSquad(clubId, false).players.filter(
    (y) => y.player.age < YOUTH_MAX_AGE,
  ).length;
  const count = intakeCountOf(clubId);
  return { count, fill: Math.max(0, YOUTH_SQUAD_MAX - staying - count) };
}

/** Kulübün kimlik alanları (eski kulüplerde forma tipi yoksa düz). */
const identityOf = (c: Club): ClubIdentity => ({
  name: c.name,
  shortName: c.shortName,
  stadiumName: c.stadiumName,
  primaryColor: c.primaryColor,
  secondaryColor: c.secondaryColor,
  kitPattern: c.kitPattern ?? "plain",
});

function mockReschedulePreview() {
  const league = fixtures.filter((f) => !f.competition || f.competition === "league");
  const ahead = league.filter((f) => f.status === "scheduled");
  if (ahead.length === 0) return null;
  const days = (list: typeof league) => new Set(list.map((f) => f.scheduledAt)).size;
  const last = league.reduce((m, f) => (f.scheduledAt > m ? f.scheduledAt : m), "");
  return {
    season: league[0]!.season,
    keptMatchdays: days(league) - days(ahead),
    movedMatchdays: mockRescheduled ? 0 : days(ahead),
    moved: mockRescheduled ? 0 : ahead.length,
    previousEndsAt: last,
    // Haftada üç maç günüyle kalan süre üçte bire iner (yaklaşık).
    endsAt: mockRescheduled
      ? last
      : new Date(Date.now() + (Date.parse(last) - Date.now()) / 3).toISOString(),
    cupRoundsMoved: 0,
    friendlyClashes: 0,
  };
}

/** Oturumdaki menajer son görülmesini gizledi mi (sayfa yenilenince sıfırlanır). */
let lastSeenHidden = false;

export const handlers = [
  handle(contract.health, () => ({
    status: "ok" as const,
    db: "ok" as const,
    time: new Date().toISOString(),
  })),

  handle(contract.me, () => ({ user: withTotp(session.user()) })),
  handle(contract.login, ({ body }) => {
    const b = body as { email?: string; password?: string } | undefined;
    const account = accounts.get(b?.email?.toLowerCase() ?? "");
    if (!account || account.password !== b?.password) {
      return error(401, "invalid_credentials", "E-posta ya da şifre hatalı");
    }
    session.set(account.user.id);
    if (account.user.role === "admin") totpOf(account.user).verified = false;
    return { user: withTotp(account.user)! };
  }),
  handle(contract.logout, () => {
    const out = session.user();
    if (out) totpOf(out).verified = false;
    session.set(null);
    return { ok: true };
  }),
  handle(contract.adminTotpSetup, () => {
    const user = session.user();
    if (!user) return error(401, "unauthorized", "Giriş yapmalısın");
    if (user.role !== "admin") return error(403, "forbidden", "Yetkin yok");
    const t = totpOf(user);
    if (t.enabled) return error(409, "totp_already_enabled", "Zaten kurulu");
    t.pending = true;
    const label = encodeURIComponent(`KAGZ Süper Lig:${user.email}`);
    return {
      secret: MOCK_TOTP_SECRET,
      otpauthUrl: `otpauth://totp/${label}?secret=${MOCK_TOTP_SECRET}&issuer=KAGZ%20S%C3%BCper%20Lig`,
    };
  }),
  handle(contract.adminTotpEnable, ({ body }) => {
    const user = session.user();
    if (!user) return error(401, "unauthorized", "Giriş yapmalısın");
    if (user.role !== "admin") return error(403, "forbidden", "Yetkin yok");
    const parsed = contract.adminTotpEnable.body.safeParse(body);
    if (!parsed.success) return error(400, "invalid_totp", "6 haneli kod gir");
    const t = totpOf(user);
    if (t.enabled) return error(409, "totp_already_enabled", "Zaten kurulu");
    if (!t.pending) return error(409, "totp_setup_missing", "Önce kurulumu başlat");
    const bad = checkTotpCode(t, parsed.data.code);
    if (bad) return bad;
    Object.assign(t, { enabled: true, verified: true, pending: false });
    writeAudit(user, "totp.enable", user.id, null, null);
    return { user: withTotp(user)! };
  }),
  handle(contract.adminTotpVerify, ({ body }) => {
    const user = session.user();
    if (!user) return error(401, "unauthorized", "Giriş yapmalısın");
    if (user.role !== "admin") return error(403, "forbidden", "Yetkin yok");
    const parsed = contract.adminTotpVerify.body.safeParse(body);
    if (!parsed.success) return error(400, "invalid_totp", "6 haneli kod gir");
    const t = totpOf(user);
    if (!t.enabled) return error(409, "totp_not_enabled", "Kurulum yok");
    const bad = checkTotpCode(t, parsed.data.code);
    if (bad) return bad;
    t.verified = true;
    return { user: withTotp(user)! };
  }),
  handle(contract.setFavoriteClub, ({ body }) => {
    const user = session.user();
    if (!user) return error(401, "unauthorized", "Giriş yapmalısın");
    if (user.role !== "guest") return error(403, "guest_only", "Favori takım yalnızca misafirde");
    const parsed = contract.setFavoriteClub.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Kulüp seç");
    if (!clubs.some((c) => c.id === parsed.data.clubId)) {
      return error(404, "not_found", "Kulüp bulunamadı");
    }
    const next: User = { ...user, favoriteClubId: parsed.data.clubId };
    accounts.set(user.email, { ...accounts.get(user.email)!, user: next });
    setFavorite(user.id, parsed.data.clubId);
    return { user: next };
  }),
  handle(contract.getInvite, ({ params }) => {
    const inv = findInvite(params.token);
    if (inv instanceof Response) return inv;
    const { used: _used, ...info } = inv;
    return info;
  }),
  handle(contract.acceptInvite, ({ params, body }) => {
    const inv = findInvite(params.token);
    if (inv instanceof Response) return inv;
    const parsed = contract.acceptInvite.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Şifre en az 8 karakter olmalı");
    const existing = accounts.get(inv.email);
    let user: User = existing?.user ?? {
      id: `user-${accounts.size + 1}`,
      email: inv.email,
      displayName: inv.displayName,
      role: "player",
      clubId: null,
    };
    if (inv.role === "guest") {
      if (user.clubId) return error(409, "user_has_club", "Zaten bir kulübün var");
      if (user.role !== "admin") user = { ...user, role: "guest", favoriteClubId: null };
    }
    if (inv.role === "admin" && user.role !== "admin") {
      // Yönetici daveti: rol yöneticiye çıkar (misafirin favorisi silinir).
      const { favoriteClubId: _fav, ...rest } = user;
      writeAudit(null, "user.role", user.displayName, { role: user.role }, { role: "admin" });
      user = { ...rest, role: "admin" };
    }
    if (inv.club) {
      // Arada durum değiştiyse bağlantı harcanmaz (sunucuyla aynı).
      const club = clubs.find((c) => c.id === inv.club!.id);
      if (!club || club.ownerName) {
        return error(409, "club_not_available", "Bu kulübün artık bir sahibi var");
      }
      if (user.clubId) return error(409, "user_has_club", "Zaten bir kulübün var");
      Object.assign(club, { ownerName: user.displayName, isBot: false });
      // Misafir menajer olur: favorisi silinir, jetonu kalır.
      const { favoriteClubId: _fav, ...rest } = user;
      user = { ...rest, role: user.role === "guest" ? "player" : user.role, clubId: club.id };
      writeAudit(user, "club.assign", club.id, null, {
        club: club.name,
        owner: user.displayName,
      });
    }
    accounts.set(inv.email, { user, password: parsed.data.password });
    inv.used = true;
    session.set(user.id);
    return { user };
  }),

  handle(contract.requestPasswordReset, ({ body }) => {
    const parsed = contract.requestPasswordReset.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Geçerli bir e-posta yaz");
    // Kayıtlı olmayan e-postada da aynı yanıt (kimin üye olduğu anlaşılmasın).
    if (accounts.has(parsed.data.email)) {
      const token = crypto.randomUUID().replaceAll("-", "");
      passwordResets.set(token, {
        email: parsed.data.email,
        expiresAt: new Date(Date.now() + PASSWORD_RESET_TTL_MS).toISOString(),
        used: false,
      });
      lastPasswordResetToken = token;
      console.info(`[mock e-posta] Şifre yenileme bağlantısı: /reset-password/${token}`);
    }
    return { ok: true as const };
  }),
  handle(contract.getPasswordReset, ({ params }) => {
    const r = findPasswordReset(params.token);
    if (r instanceof Response) return r;
    return { email: r.email, expiresAt: r.expiresAt };
  }),
  handle(contract.resetPassword, ({ params, body }) => {
    const r = findPasswordReset(params.token);
    if (r instanceof Response) return r;
    const parsed = contract.resetPassword.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Şifre en az 8 karakter olmalı");
    const account = accounts.get(r.email);
    if (!account) return error(404, "reset_not_found", "Bağlantı geçersiz ya da kullanılmış");
    account.password = parsed.data.password;
    r.used = true;
    session.set(account.user.id);
    if (account.user.role === "admin") totpOf(account.user).verified = false;
    return { user: withTotp(account.user)! };
  }),

  handle(contract.getGroupInvite, ({ params }) => {
    const g = findGroupInvite(params.token);
    if (g instanceof Response) return g;
    return { role: g.role, expiresAt: g.expiresAt };
  }),
  handle(contract.joinGroupInvite, ({ params, body }) => {
    const g = findGroupInvite(params.token);
    if (g instanceof Response) return g;
    const parsed = contract.joinGroupInvite.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "E-posta, ad ya da şifre geçersiz");
    const { email, displayName, password } = parsed.data;
    if (accounts.has(email)) return error(409, "email_taken", "Bu e-posta zaten kayıtlı");
    const user: User = {
      id: `user-${accounts.size + 1}`,
      email,
      displayName,
      clubId: null,
      ...(g.role === "guest"
        ? { role: "guest" as const, favoriteClubId: null }
        : { role: "player" as const }),
    };
    accounts.set(email, { user, password });
    g.joinedCount += 1;
    // E-posta kayda yazılmaz.
    writeAudit(user, "group_invite.join", displayName, null, { role: g.role, inviteId: g.id });
    session.set(user.id);
    return { user };
  }),
  handle(contract.createClub, ({ body }) => {
    const user = session.user();
    if (!user) return error(401, "unauthorized", "Giriş yapmalısın");
    if (user.role === "guest")
      return error(403, "guest_cannot_own_club", "Misafirler kulüp kuramaz");
    if (user.clubId) return error(409, "user_has_club", "Zaten bir kulübün var");
    const parsed = contract.createClub.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Kulüp bilgileri geçersiz");
    const r = createOwnClub(parsed.data, user, numSetting("league.maxClubs"));
    if (!r.ok) return error(r.status, r.code, r.message);
    const { club, startingElevenAbility } = r.created;
    accounts.set(user.email, { ...accounts.get(user.email)!, user: { ...user, clubId: club.id } });
    writeAudit(user, "club.found", club.id, null, {
      name: club.name,
      shortName: club.shortName,
      owner: user.displayName,
      startingElevenAbility,
      ...(club.joinsSeason ? { joinsSeason: club.joinsSeason } : {}),
    });
    return r.created;
  }),
  handle(contract.getCrestStatus, () => {
    const user = session.user();
    if (!user) return error(401, "unauthorized", "Giriş yapmalısın");
    const club = clubs.find((c) => c.id === user.clubId);
    if (!club) return error(409, "no_club", "Kulübün yok");
    return crestStatus(club);
  }),
  handle(contract.setClubCrest, ({ body }) => {
    const user = session.user();
    if (!user) return error(401, "unauthorized", "Giriş yapmalısın");
    const club = clubs.find((c) => c.id === user.clubId);
    if (!club) return error(409, "no_club", "Kulübün yok");
    const parsed = contract.setClubCrest.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_crest_image", "Arma bilgisi geçersiz");
    const r = setCrest(club, parsed.data);
    if (!r.ok) return error(r.status, r.code, r.message);
    writeAudit(
      user,
      "club.crest",
      club.id,
      null,
      parsed.data.kind === "template"
        ? { kind: "template", shape: parsed.data.shape, symbol: parsed.data.symbol }
        : { kind: "image" },
    );
    return r.status;
  }),
  handle(contract.adminRemoveCrest, ({ params, body }) => {
    const admin = session.user();
    if (admin?.role !== "admin") return error(403, "forbidden", "Yetkin yok");
    const parsed = contract.adminRemoveCrest.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Gerekçe 5–200 karakter olmalı");
    const club = clubs.find((c) => c.id === params.clubId);
    if (!club || !removeCrest(club)) return error(404, "not_found", "Yüklenmiş arma yok");
    writeAudit(
      admin,
      "club.crest.remove",
      club.id,
      { kind: "image" },
      { removed: true, reason: parsed.data.reason },
    );
    return { ok: true as const };
  }),
  handle(contract.getClubSongs, ({ params }) => {
    if (!session.user()) return error(401, "unauthorized", "Giriş yapmalısın");
    const club = clubs.find((c) => c.id === params.clubId);
    if (!club) return error(404, "not_found", "Kulüp yok");
    return clubSongsOf(club.id);
  }),
  handle(contract.setClubSong, ({ params, body }) => {
    const user = session.user();
    if (!user) return error(401, "unauthorized", "Giriş yapmalısın");
    const club = clubs.find((c) => c.id === user.clubId);
    if (!club) return error(409, "no_club", "Kulübün yok");
    const kind = contract.setClubSong.params.shape.kind.safeParse(params.kind);
    const parsed = contract.setClubSong.body.safeParse(body);
    if (!kind.success || !parsed.success) {
      return error(400, "bad_club_song", "Dosya bilgisi geçersiz");
    }
    const r = setClubSong(club.id, kind.data, parsed.data);
    if (!r.ok) return error(400, "bad_club_song", r.message);
    writeAudit(user, "club.song", club.id, null, {
      kind: kind.data,
      source: parsed.data.source,
      ...(parsed.data.source === "preset" ? { presetId: parsed.data.presetId } : {}),
    });
    return r.songs;
  }),
  handle(contract.adminRemoveClubSong, ({ params, body }) => {
    const admin = session.user();
    if (admin?.role !== "admin") return error(403, "forbidden", "Yetkin yok");
    const kind = contract.adminRemoveClubSong.params.shape.kind.safeParse(params.kind);
    const parsed = contract.adminRemoveClubSong.body.safeParse(body);
    if (!kind.success || !parsed.success) {
      return error(400, "bad_request", "Gerekçe 5–200 karakter olmalı");
    }
    const club = clubs.find((c) => c.id === params.clubId);
    if (!club || !removeClubSong(club.id, kind.data)) {
      return error(404, "not_found", "Yüklenmiş dosya yok");
    }
    writeAudit(
      admin,
      "club.song.remove",
      club.id,
      { kind: kind.data, source: "upload" },
      { kind: kind.data, removed: true, reason: parsed.data.reason },
    );
    return { ok: true as const };
  }),
  handle(contract.getKitStatus, () => {
    const user = session.user();
    if (!user) return error(401, "unauthorized", "Giriş yapmalısın");
    const club = clubs.find((c) => c.id === user.clubId);
    if (!club) return error(409, "no_club", "Kulübün yok");
    return kitStatus(club);
  }),
  handle(contract.setClubKits, ({ body }) => {
    const user = session.user();
    if (!user) return error(401, "unauthorized", "Giriş yapmalısın");
    const club = clubs.find((c) => c.id === user.clubId);
    if (!club) return error(409, "no_club", "Kulübün yok");
    const parsed = contract.setClubKits.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Forma bilgisi geçersiz");
    const before = club.kits ?? null;
    const r = setKits(club, parsed.data);
    if (!r.ok) return error(r.status, r.code, r.message);
    writeAudit(user, "club.kits", club.id, before, parsed.data);
    return r.status;
  }),
  handle(contract.setKitImage, ({ params, body }) => {
    const user = session.user();
    if (!user) return error(401, "unauthorized", "Giriş yapmalısın");
    const club = clubs.find((c) => c.id === user.clubId);
    if (!club) return error(409, "no_club", "Kulübün yok");
    const parsed = contract.setKitImage.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_kit_image", "Forma görseli geçersiz");
    const kind = asKitKind(params.kind);
    if (!kind) return error(404, "not_found", "Forma bulunamadı");
    const side = parsed.data.side ?? "front";
    const r = setKitImage(club, kind, parsed.data.pngBase64, side);
    if (!r.ok) return error(r.status, r.code, r.message);
    writeAudit(user, "club.kit.image", club.id, null, { kind, side });
    return r.status;
  }),
  handle(contract.removeKitImage, ({ params, url }) => {
    const user = session.user();
    if (!user) return error(401, "unauthorized", "Giriş yapmalısın");
    const club = clubs.find((c) => c.id === user.clubId);
    if (!club) return error(409, "no_club", "Kulübün yok");
    const kind = asKitKind(params.kind);
    if (!kind) return error(404, "not_found", "Forma bulunamadı");
    const q = contract.removeKitImage.query.safeParse(Object.fromEntries(url.searchParams));
    if (!q.success) return error(400, "bad_request", "Geçersiz forma yüzü");
    const side = q.data.side ?? "front";
    const r = removeKitImage(club, kind, false, side);
    if (!r.ok) return error(r.status, r.code, r.message);
    writeAudit(user, "club.kit.image.remove", club.id, null, { kind, side });
    return r.status;
  }),
  handle(contract.adminRemoveKitImage, ({ params, body }) => {
    const admin = session.user();
    if (admin?.role !== "admin") return error(403, "forbidden", "Yetkin yok");
    const parsed = contract.adminRemoveKitImage.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Gerekçe 5–200 karakter olmalı");
    const club = clubs.find((c) => c.id === params.clubId);
    const kind = asKitKind(params.kind);
    if (!club || !kind) return error(404, "not_found", "Kulüp bulunamadı");
    const side = parsed.data.side ?? "front";
    const r = removeKitImage(club, kind, true, side);
    if (!r.ok) return error(r.status, r.code, r.message);
    writeAudit(
      admin,
      "club.kit.image.remove",
      club.id,
      { kind, side },
      { kind, side, reason: parsed.data.reason },
    );
    return { ok: true as const };
  }),
  handle(contract.getMascotStatus, () => {
    const user = session.user();
    if (!user) return error(401, "unauthorized", "Giriş yapmalısın");
    const club = clubs.find((c) => c.id === user.clubId);
    if (!club) return error(409, "no_club", "Kulübün yok");
    return mascotStatus(club);
  }),
  handle(contract.setClubMascot, ({ body }) => {
    const user = session.user();
    if (!user) return error(401, "unauthorized", "Giriş yapmalısın");
    const club = clubs.find((c) => c.id === user.clubId);
    if (!club) return error(409, "no_club", "Kulübün yok");
    const parsed = contract.setClubMascot.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_mascot_image", "Maskot bilgisi geçersiz");
    const before = club.mascot ?? null;
    const r = setMascot(club, parsed.data);
    if (!r.ok) return error(r.status, r.code, r.message);
    const summary = (m: typeof before) =>
      m && {
        kind: m.kind,
        ...(m.kind === "template" ? { animal: m.animal } : {}),
        name: m.name ?? null,
      };
    writeAudit(user, "club.mascot", club.id, summary(before), summary(club.mascot ?? null));
    return r.status;
  }),
  // Ara dönemde kulüp kimliği (GAME_DESIGN › Ligi iptal et › Ara dönem).
  handle(contract.getClubIdentity, () => {
    const user = session.user();
    if (!user) return error(401, "unauthorized", "Giriş yapmalısın");
    const club = clubs.find((c) => c.id === user.clubId);
    if (!club) return error(409, "no_club", "Kulübün yok");
    return { identity: identityOf(club), canChange: isInterim() };
  }),
  handle(contract.updateClubIdentity, ({ body }) => {
    const user = session.user();
    if (!user) return error(401, "unauthorized", "Giriş yapmalısın");
    const club = clubs.find((c) => c.id === user.clubId);
    if (!club) return error(409, "no_club", "Kulübün yok");
    if (!isInterim()) {
      return error(409, "identity_locked", "Kulüp kimliği yalnızca ara dönemde değişir");
    }
    const parsed = contract.updateClubIdentity.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Bilgileri kontrol et");
    const before = identityOf(club);
    const next = { ...before, ...parsed.data };
    if (next.shortName) next.shortName = next.shortName.toLocaleUpperCase("tr");
    if (next.primaryColor.toUpperCase() === next.secondaryColor.toUpperCase()) {
      return error(400, "bad_request", "İki renk farklı olmalı");
    }
    const changed = (Object.keys(next) as (keyof typeof next)[]).filter(
      (k) => next[k] !== before[k],
    );
    if (changed.length === 0) return error(400, "no_changes", "Hiçbir alan değişmedi");
    const taken = clubs.some(
      (c) =>
        c.id !== club.id &&
        (c.name.toLocaleLowerCase("tr") === next.name.toLocaleLowerCase("tr") ||
          c.shortName === next.shortName),
    );
    if (taken) return error(409, "club_name_taken", "Bu ad ya da kısaltma başka kulüpte");
    Object.assign(club, next);
    const pick = (o: typeof next) => Object.fromEntries(changed.map((k) => [k, o[k]]));
    writeAudit(user, "club.identity", club.id, pick(before), pick(next));
    return { identity: identityOf(club), canChange: true };
  }),
  handle(contract.setClubSlogan, ({ body }) => {
    const user = session.user();
    if (!user) return error(401, "unauthorized", "Giriş yapmalısın");
    const club = clubs.find((c) => c.id === user.clubId);
    if (!club) return error(409, "no_club", "Kulübün yok");
    const parsed = contract.setClubSlogan.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Slogan en fazla 60 karakter olabilir");
    const before = club.slogan ?? null;
    const slogan = parsed.data.slogan || null;
    if (slogan) club.slogan = slogan;
    else delete club.slogan;
    if (before !== slogan) writeAudit(user, "club.slogan", club.id, { slogan: before }, { slogan });
    return { slogan };
  }),
  handle(contract.adminRemoveMascot, ({ params, body }) => {
    const admin = session.user();
    if (admin?.role !== "admin") return error(403, "forbidden", "Yetkin yok");
    const parsed = contract.adminRemoveMascot.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Gerekçe 5–200 karakter olmalı");
    const club = clubs.find((c) => c.id === params.clubId);
    if (!club || !removeMascot(club)) return error(404, "not_found", "Yüklenmiş maskot yok");
    writeAudit(
      admin,
      "club.mascot.remove",
      club.id,
      { kind: "image" },
      { removed: true, reason: parsed.data.reason },
    );
    return { ok: true as const };
  }),
  handle(contract.adminRemoveSlogan, ({ params, body }) => {
    const admin = session.user();
    if (admin?.role !== "admin") return error(403, "forbidden", "Yetkin yok");
    const parsed = contract.adminRemoveSlogan.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Gerekçe 5–200 karakter olmalı");
    const club = clubs.find((c) => c.id === params.clubId);
    if (!club?.slogan) return error(404, "not_found", "Slogan yok");
    const before = club.slogan;
    delete club.slogan;
    writeAudit(
      admin,
      "club.slogan.remove",
      club.id,
      { slogan: before },
      { removed: true, reason: parsed.data.reason },
    );
    return { ok: true as const };
  }),
  handle(contract.listClubs, () => clubs.map(withDivision)),
  handle(contract.getClub, ({ params }) => {
    const found = clubs.find((c) => c.id === params.clubId);
    if (!found) return error(404, "not_found", "Kulüp bulunamadı");
    const club = withDivision(found);
    return { club, players: (playersByClub.get(club.id) ?? []).map(withMockValue) };
  }),
  handle(contract.getPlayer, ({ params }) => {
    const player = findPlayer(params.playerId!);
    if (!player) return error(404, "not_found", "Oyuncu bulunamadı");
    return {
      player: withMockValue(player),
      history: playerHistory(player),
      attributeChanges: mockAttributeChanges(player),
    };
  }),
  handle(contract.listFinances, () => leagueClubIds().map((id) => financeSummary(id))),
  handle(contract.getClubFinance, ({ params }) => {
    if (session.user()?.clubId !== params.clubId) {
      return error(403, "forbidden", "Finans ayrıntısını yalnızca kulübün sahibi görür");
    }
    return financeDetail(params.clubId!, financeOf(params.clubId!).blocked);
  }),
  handle(contract.getClubLoan, ({ params }) => {
    if (session.user()?.clubId !== params.clubId) {
      return error(403, "forbidden", "Krediyi yalnızca kulübün sahibi görür ve yönetir");
    }
    return loanState(params.clubId!);
  }),
  handle(contract.takeLoan, ({ params, body }) => {
    if (session.user()?.clubId !== params.clubId) {
      return error(403, "forbidden", "Krediyi yalnızca kulübün sahibi görür ve yönetir");
    }
    const parsed = contract.takeLoan.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Geçersiz kredi");
    const r = takeLoan(params.clubId!, parsed.data);
    return r.ok ? r.state : error(409, r.code, r.message);
  }),
  handle(contract.repayLoan, ({ params, body }) => {
    if (session.user()?.clubId !== params.clubId) {
      return error(403, "forbidden", "Krediyi yalnızca kulübün sahibi görür ve yönetir");
    }
    const parsed = contract.repayLoan.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Geçersiz tutar");
    const r = repayLoan(params.clubId!, parsed.data);
    return r.ok ? r.state : error(409, r.code, r.message);
  }),
  handle(contract.getEmailSettings, () => {
    const user = session.user();
    if (!user) return error(401, "unauthorized", "Giriş yapmalısın");
    return { enabled: true, email: user.email, preferences: emailPreferencesOf(user.id) };
  }),
  handle(contract.updateEmailPreferences, ({ body }) => {
    const user = session.user();
    if (!user) return error(401, "unauthorized", "Giriş yapmalısın");
    const parsed = contract.updateEmailPreferences.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Geçersiz tercih");
    return {
      enabled: true,
      email: user.email,
      preferences: setEmailPreferences(user.id, parsed.data),
    };
  }),
  handle(contract.getPushSettings, () => {
    const user = session.user();
    if (!user) return error(401, "unauthorized", "Giriş yapmalısın");
    return mockPushSettings(user.id);
  }),
  handle(contract.updatePushPreferences, ({ body }) => {
    const user = session.user();
    if (!user) return error(401, "unauthorized", "Giriş yapmalısın");
    const parsed = contract.updatePushPreferences.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Geçersiz tercih");
    return setMockPushPreferences(user.id, parsed.data);
  }),
  handle(contract.addPushDevice, ({ body }) => {
    const user = session.user();
    if (!user) return error(401, "unauthorized", "Giriş yapmalısın");
    const parsed = contract.addPushDevice.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Geçersiz cihaz");
    return addMockPushDevice(user.id, parsed.data.endpoint);
  }),
  handle(contract.removePushDevice, ({ body }) => {
    const user = session.user();
    if (!user) return error(401, "unauthorized", "Giriş yapmalısın");
    const parsed = contract.removePushDevice.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Geçersiz cihaz");
    return removeMockPushDevice(user.id, parsed.data.endpoint);
  }),
  handle(contract.getInbox, () => {
    const user = session.user();
    if (!user) return error(401, "unauthorized", "Giriş yapmalısın");
    return mockInbox(user.id);
  }),
  handle(contract.getInboxUnread, () => {
    const user = session.user();
    if (!user) return error(401, "unauthorized", "Giriş yapmalısın");
    return { unread: mockInbox(user.id).unread };
  }),
  handle(contract.markInboxRead, ({ body }) => {
    const user = session.user();
    if (!user) return error(401, "unauthorized", "Giriş yapmalısın");
    const parsed = contract.markInboxRead.body.safeParse(body ?? {});
    if (!parsed.success) return error(400, "bad_request", "Geçersiz istek");
    return markMockInboxRead(user.id, parsed.data.ids);
  }),
  handle(contract.deleteInbox, ({ body }) => {
    const user = session.user();
    if (!user) return error(401, "unauthorized", "Giriş yapmalısın");
    const parsed = contract.deleteInbox.body.safeParse(body ?? {});
    if (!parsed.success) return error(400, "bad_request", "Geçersiz istek");
    return deleteMockInbox(user.id, parsed.data.ids);
  }),
  handle(contract.replyInbox, ({ params, body }) => {
    const user = session.user();
    if (!user) return error(401, "unauthorized", "Giriş yapmalısın");
    const parsed = contract.replyInbox.body.safeParse(body ?? {});
    if (!parsed.success) return error(400, "bad_request", "Geçersiz istek");
    const result = replyMockInbox(user.id, params.id ?? "", parsed.data.text);
    if (result === "not_found") return error(404, "not_found", "Mesaj bulunamadı");
    if (result === "closed") return error(400, "bad_request", "Bu mesaja zaten cevap yazdın");
    return result;
  }),
  handle(contract.listSponsors, () => listSponsors()),
  handle(contract.getClubSponsor, ({ params }) => {
    if (session.user()?.clubId !== params.clubId) {
      return error(403, "forbidden", "Sponsor tekliflerini yalnızca kulübün sahibi görür");
    }
    return sponsorState(params.clubId!);
  }),
  handle(contract.chooseSponsor, ({ params, body }) => {
    if (session.user()?.clubId !== params.clubId) {
      return error(403, "forbidden", "Sponsoru yalnızca kulübün sahibi seçer");
    }
    const parsed = contract.chooseSponsor.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Geçersiz teklif");
    const r = chooseSponsor(params.clubId!, parsed.data.kind);
    if (!r.ok) return error(409, r.code, r.message);
    return r.state;
  }),
  handle(contract.listClubTrades, ({ params }) => {
    if (session.user()?.clubId !== params.clubId) {
      return error(403, "forbidden", "Takas tekliflerini yalnızca kulübün sahibi görür");
    }
    return clubTrades(params.clubId!);
  }),
  handle(contract.getTradeBoard, ({ params }) => {
    if (session.user()?.clubId !== params.clubId) {
      return error(403, "forbidden", "Takas tahtasını yalnızca kulübün sahibi görür");
    }
    const r = tradeBoard(params.clubId!, params.partnerClubId!);
    return r.ok ? r.board : error(409, r.code, r.message);
  }),
  handle(contract.proposeTrade, ({ params, body }) => {
    if (session.user()?.clubId !== params.clubId) {
      return error(403, "forbidden", "Teklifi yalnızca kulübün sahibi gönderir");
    }
    const parsed = contract.proposeTrade.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Geçersiz teklif");
    for (const id of [params.clubId!, parsed.data.receiverClubId]) {
      if (mockTransferBanned(id)) {
        return error(409, "transfer_ban", "Kulüp kredi borcu yüzünden transfer yasaklı", {
          clubId: id,
        });
      }
    }
    const r = proposeTrade(params.clubId!, parsed.data);
    return r.ok ? r.trade : error(r.status, r.code, r.message, r.details);
  }),
  handle(contract.acceptTrade, ({ params }) => {
    if (session.user()?.clubId !== params.clubId) {
      return error(403, "forbidden", "Teklifi yalnızca kulübün sahibi kabul eder");
    }
    if (mockTransferBanned(params.clubId!)) {
      return error(409, "transfer_ban", "Kulüp kredi borcu yüzünden transfer yasaklı", {
        clubId: params.clubId,
      });
    }
    const r = acceptTrade(params.clubId!, params.tradeId!);
    return r.ok ? r.trade : error(r.status, r.code, r.message, r.details);
  }),
  ...(["reject", "withdraw"] as const).map((action) =>
    handle(action === "reject" ? contract.rejectTrade : contract.withdrawTrade, ({ params }) => {
      if (session.user()?.clubId !== params.clubId) {
        return error(403, "forbidden", "Bu işlemi yalnızca kulübün sahibi yapar");
      }
      const r = closeTrade(params.clubId!, params.tradeId!, action);
      return r.ok ? r.trade : error(r.status, r.code, r.message, r.details);
    }),
  ),
  // --- Dostluk maçı (shared `friendly.ts`) ---
  handle(contract.listFriendlies, () => publicFriendlies()),
  handle(contract.listClubFriendlies, ({ params }) => {
    if (session.user()?.clubId !== params.clubId) {
      return error(403, "forbidden", "Dostluk maçı tekliflerini yalnızca kulübün sahibi yönetir");
    }
    return clubFriendlies(params.clubId!);
  }),
  handle(contract.proposeFriendly, ({ params, body }) => {
    if (session.user()?.clubId !== params.clubId) {
      return error(403, "forbidden", "Dostluk maçı tekliflerini yalnızca kulübün sahibi yönetir");
    }
    const parsed = contract.proposeFriendly.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Geçersiz teklif");
    const r = proposeFriendly(params.clubId!, parsed.data);
    return r.ok ? r.friendly : error(r.status, r.code, r.message);
  }),
  handle(contract.acceptFriendly, ({ params }) => {
    if (session.user()?.clubId !== params.clubId) {
      return error(403, "forbidden", "Dostluk maçı tekliflerini yalnızca kulübün sahibi yönetir");
    }
    const r = acceptFriendly(params.clubId!, params.friendlyId!);
    return r.ok ? r.friendly : error(r.status, r.code, r.message);
  }),
  ...(["reject", "withdraw"] as const).map((action) =>
    handle(
      action === "reject" ? contract.rejectFriendly : contract.withdrawFriendly,
      ({ params }) => {
        if (session.user()?.clubId !== params.clubId) {
          return error(
            403,
            "forbidden",
            "Dostluk maçı tekliflerini yalnızca kulübün sahibi yönetir",
          );
        }
        const r = closeFriendly(params.clubId!, params.friendlyId!, action);
        return r.ok ? r.friendly : error(r.status, r.code, r.message);
      },
    ),
  ),
  handle(contract.getAuction, () => {
    const user = session.user();
    if (!user) return error(401, "unauthorized", "Giriş yapmalısın");
    return auctionState(user.clubId);
  }),
  handle(contract.placeBid, ({ params, body }) => {
    const clubId = session.user()?.clubId;
    if (!clubId) return error(403, "forbidden", "Teklif vermek için kulübün olmalı");
    const parsed = contract.placeBid.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Geçersiz tutar");
    if (mockTransferBanned(clubId)) {
      return error(409, "transfer_ban", "Kredi borcu yüzünden transfer yasağı var");
    }
    const r = placeBid(clubId, params.lotId!, parsed.data.amount);
    if (!r.ok) return error(r.status, r.code, r.message, r.details);
    scheduleRival(r.lot.id);
    return { lot: r.lot, finance: r.finance };
  }),
  // Oyuncu satma, sözleşme yenileme ve serbest bırakma: yalnızca kulübün sahibi.
  handle(contract.listPlayer, ({ params }) => {
    if (session.user()?.clubId !== params.clubId) {
      return error(403, "forbidden", "Yalnızca kendi oyuncunu havuza koyabilirsin");
    }
    const r = listPlayer(params.clubId!, params.playerId!);
    return r.ok ? { lot: r.lot } : error(r.status, r.code, r.message);
  }),
  handle(contract.unlistPlayer, ({ params }) => {
    if (session.user()?.clubId !== params.clubId) {
      return error(403, "forbidden", "Yalnızca kendi oyuncunu geri alabilirsin");
    }
    const r = unlistPlayer(params.clubId!, params.playerId!);
    return r.ok ? { ok: true as const } : error(r.status, r.code, r.message);
  }),
  handle(contract.renewContract, ({ params }) => {
    if (session.user()?.clubId !== params.clubId) {
      return error(403, "forbidden", "Yalnızca kendi oyuncunun sözleşmesini yenileyebilirsin");
    }
    const p = playersByClub.get(params.clubId!)?.find((x) => x.id === params.playerId);
    if (!p) return error(404, "not_found", "Oyuncu kulübünde değil");
    const code = renewPlayer(params.clubId!, p);
    if (code === "not_renewable") {
      return error(409, code, "Yalnızca sözleşmesinin son sezonundaki oyuncu yenilenir");
    }
    if (code) return error(409, code, "Maaş tavanı aşılıyor");
    return { wage: wageOf(p), summary: financeSummary(params.clubId!) };
  }),
  handle(contract.releasePlayer, ({ params }) => {
    if (session.user()?.clubId !== params.clubId) {
      return error(403, "forbidden", "Yalnızca kendi oyuncunu serbest bırakabilirsin");
    }
    const p = playersByClub.get(params.clubId!)?.find((x) => x.id === params.playerId);
    if (!p) {
      // PAF oyuncusu: sözleşmesi yok, tazminat yok.
      if (releaseYouth(params.clubId!, params.playerId!)) {
        return { compensation: 0, summary: financeSummary(params.clubId!) };
      }
      return error(404, "not_found", "Oyuncu kulübünde değil");
    }
    const r = releasePlayer(params.clubId!, p, financeOf(params.clubId!).available);
    if (r.error) {
      const message = {
        player_listed: "Havuza konmuş oyuncu bırakılamaz",
        squad_too_small: "A takımda en az 18 oyuncu kalmalı",
        insufficient_funds: "Tazminata bütçe yetmiyor",
      }[r.error];
      return error(409, r.error, message);
    }
    return { compensation: r.cost!, summary: financeSummary(params.clubId!) };
  }),
  handle(contract.sellPlayer, ({ params }) => {
    if (session.user()?.clubId !== params.clubId) {
      return error(403, "forbidden", "Yalnızca kendi oyuncunu satabilirsin");
    }
    const p = playersByClub.get(params.clubId!)?.find((x) => x.id === params.playerId);
    if (!p) return error(404, "not_found", "Oyuncu kulübünde değil");
    const r = sellPlayer(params.clubId!, p);
    if (r.error) {
      const message = {
        youth_filler: "Dolgu genç 21 yaşını geçmeden lige satılamaz",
        youth_weekly: "Haftalık öneriden gelen genç 21 yaşını geçmeden lige satılamaz",
        player_listed: "Havuza konmuş oyuncu satılamaz",
        squad_too_small: "A takımda en az 18 oyuncu kalmalı",
      }[r.error];
      return error(409, r.error, message);
    }
    return { price: r.price!, summary: financeSummary(params.clubId!) };
  }),
  // PAF: kadro ve lig herkese açık; maç kadrosu, taşıma ve kararlar yalnızca sahibine.
  handle(contract.getYouthSquad, ({ params }) => {
    if (!clubs.some((c) => c.id === params.clubId)) {
      return error(404, "not_found", "Kulüp bulunamadı");
    }
    return youthSquad(params.clubId!, session.user()?.clubId === params.clubId);
  }),
  handle(contract.saveYouthLineup, ({ params, body }) => {
    if (session.user()?.clubId !== params.clubId) {
      return error(403, "forbidden", "Yalnızca kendi PAF kadronu seçebilirsin");
    }
    const parsed = contract.saveYouthLineup.body.safeParse(body);
    if (!parsed.success) return error(400, "invalid_lineup", "11 oyuncu ve en fazla 7 yedek seç");
    const r = saveLineup(params.clubId!, parsed.data.lineup);
    return r.ok ? r.squad : error(r.status, r.code, r.message);
  }),
  handle(contract.moveSquadPlayer, ({ params, body }) => {
    if (session.user()?.clubId !== params.clubId) {
      return error(403, "forbidden", "Yalnızca kendi oyuncunu taşıyabilirsin");
    }
    const parsed = contract.moveSquadPlayer.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Geçersiz hedef");
    const r = movePlayer(params.clubId!, params.playerId!, parsed.data.to);
    return r.ok ? r.squad : error(r.status, r.code, r.message);
  }),
  handle(contract.saveAgeOutDecision, ({ params, body }) => {
    if (session.user()?.clubId !== params.clubId) {
      return error(403, "forbidden", "Yalnızca kendi oyuncun için karar verebilirsin");
    }
    const parsed = contract.saveAgeOutDecision.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Geçersiz karar");
    const r = saveDecision(params.clubId!, params.playerId!, parsed.data.decision);
    return r.ok ? r.squad : error(r.status, r.code, r.message);
  }),
  handle(contract.getYouthProspects, ({ params }) => {
    if (session.user()?.clubId !== params.clubId) {
      return error(403, "forbidden", "Önerileri yalnızca kulübün sahibi görür");
    }
    return youthProspects(params.clubId!);
  }),
  handle(contract.acceptYouthProspect, ({ params, body }) => {
    if (session.user()?.clubId !== params.clubId) {
      return error(403, "forbidden", "Yalnızca kendi PAF'ına genç alabilirsin");
    }
    const parsed = contract.acceptYouthProspect.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Geçersiz istek");
    const r = acceptProspect(params.clubId!, params.prospectId!, parsed.data.releasePlayerId);
    return r.ok ? r.squad : error(r.status, r.code, r.message);
  }),
  handle(contract.getYouthLeague, () => youthLeague()),
  // Teknik direktör: hocalar herkese açık; maaş, sözleşme ve kovma yalnızca sahibine.
  handle(contract.listCoaches, () => coachesPublic()),
  handle(contract.getClubCoach, ({ params }) => {
    if (session.user()?.clubId !== params.clubId) {
      return error(403, "forbidden", "Sözleşmeyi yalnızca kulübün sahibi görür");
    }
    return clubCoach(params.clubId!);
  }),
  handle(contract.fireCoach, ({ params }) => {
    if (session.user()?.clubId !== params.clubId) {
      return error(403, "forbidden", "Yalnızca kendi hocanı kovabilirsin");
    }
    const r = fireCoach(params.clubId!, financeOf(params.clubId!).available);
    return r.ok ? r.club : error(409, r.code, r.message);
  }),
  handle(contract.getCoachShortlist, ({ params }) => {
    if (session.user()?.clubId !== params.clubId) {
      return error(403, "forbidden", "Aday listesini yalnızca kulübün sahibi görür");
    }
    const clubId = params.clubId!;
    return coachShortlist(clubId, financeOf(clubId).available, scoutNetworkOf(clubId));
  }),
  handle(contract.signCoach, ({ params, body }) => {
    if (session.user()?.clubId !== params.clubId) {
      return error(403, "forbidden", "Yalnızca kendi kulübün için imza atabilirsin");
    }
    const parsed = contract.signCoach.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Sözleşme süresi 1–3 sezon olmalı");
    const clubId = params.clubId!;
    const r = signCoach(
      clubId,
      params.candidateId!,
      parsed.data.contractSeasons,
      financeOf(clubId).available,
      scoutNetworkOf(clubId),
    );
    return r.ok ? r.club : error(r.status, r.code, r.message);
  }),
  // Analist: herkese açık liste; sözleşme, aday listesi ve raporlar yalnızca sahibine.
  handle(contract.listAnalysts, () => analystsPublic()),
  handle(contract.getClubAnalyst, ({ params }) => {
    if (session.user()?.clubId !== params.clubId) {
      return error(403, "forbidden", "Sözleşmeyi yalnızca kulübün sahibi görür");
    }
    return clubAnalyst(params.clubId!);
  }),
  handle(contract.fireAnalyst, ({ params }) => {
    if (session.user()?.clubId !== params.clubId) {
      return error(403, "forbidden", "Yalnızca kendi analistini kovabilirsin");
    }
    const r = fireAnalyst(params.clubId!, financeOf(params.clubId!).available);
    return r.ok ? r.club : error(409, r.code, r.message);
  }),
  handle(contract.getAnalystShortlist, ({ params }) => {
    if (session.user()?.clubId !== params.clubId) {
      return error(403, "forbidden", "Aday listesini yalnızca kulübün sahibi görür");
    }
    const clubId = params.clubId!;
    return analystShortlist(clubId, financeOf(clubId).available, scoutNetworkOf(clubId));
  }),
  handle(contract.signAnalyst, ({ params, body }) => {
    if (session.user()?.clubId !== params.clubId) {
      return error(403, "forbidden", "Yalnızca kendi kulübün için imza atabilirsin");
    }
    const parsed = contract.signAnalyst.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Sözleşme süresi 1–3 sezon olmalı");
    const clubId = params.clubId!;
    const r = signAnalyst(
      clubId,
      params.candidateId!,
      parsed.data.contractSeasons,
      financeOf(clubId).available,
      scoutNetworkOf(clubId),
    );
    return r.ok ? r.club : error(r.status, r.code, r.message);
  }),
  handle(contract.getAnalystMatchReport, ({ params }) => {
    if (session.user()?.clubId !== params.clubId) {
      return error(403, "forbidden", "Raporu yalnızca kulübün sahibi görür");
    }
    const f = fixturesWithScores().find((x) => x.id === params.fixtureId);
    if (!f || (f.homeClubId !== params.clubId && f.awayClubId !== params.clubId)) {
      return error(404, "not_found", "Maç bulunamadı");
    }
    return analystMatchReport(params.clubId!, f);
  }),
  handle(contract.getPlanReview, ({ params }) => {
    if (session.user()?.clubId !== params.clubId) {
      return error(403, "forbidden", "Raporu yalnızca kulübün sahibi görür");
    }
    const f = fixturesWithScores().find((x) => x.id === params.fixtureId);
    return f ? clubPlanReview(params.clubId!, f) : null;
  }),
  handle(contract.getAnalystOpponentReport, ({ params }) => {
    if (session.user()?.clubId !== params.clubId) {
      return error(403, "forbidden", "Raporu yalnızca kulübün sahibi görür");
    }
    return analystOpponentReport(params.clubId!, (id) => tactics.get(id));
  }),
  // Genç yetenek avcısı: hoca gibi; avcılar herkese açık, sözleşme ve gönderme yalnızca sahibine.
  handle(contract.listScouts, () => scoutsPublic()),
  handle(contract.getClubScout, ({ params }) => {
    if (session.user()?.clubId !== params.clubId) {
      return error(403, "forbidden", "Sözleşmeyi yalnızca kulübün sahibi görür");
    }
    return clubScout(params.clubId!, intakeOf(params.clubId!));
  }),
  handle(contract.fireScout, ({ params }) => {
    if (session.user()?.clubId !== params.clubId) {
      return error(403, "forbidden", "Yalnızca kendi avcını gönderebilirsin");
    }
    const r = fireScout(params.clubId!, financeOf(params.clubId!).available);
    return r.ok
      ? clubScout(params.clubId!, intakeOf(params.clubId!))
      : error(409, r.code, r.message);
  }),
  handle(contract.getScoutShortlist, ({ params }) => {
    if (session.user()?.clubId !== params.clubId) {
      return error(403, "forbidden", "Aday listesini yalnızca kulübün sahibi görür");
    }
    const clubId = params.clubId!;
    return scoutShortlist(
      clubId,
      financeOf(clubId).available,
      intakeOf(clubId),
      scoutNetworkOf(clubId),
    );
  }),
  handle(contract.signScout, ({ params, body }) => {
    if (session.user()?.clubId !== params.clubId) {
      return error(403, "forbidden", "Yalnızca kendi kulübün için imza atabilirsin");
    }
    const parsed = contract.signScout.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Sözleşme süresi 1–3 sezon olmalı");
    const clubId = params.clubId!;
    const r = signScout(
      clubId,
      params.candidateId!,
      parsed.data.contractSeasons,
      financeOf(clubId).available,
      intakeOf(clubId),
      scoutNetworkOf(clubId),
    );
    return r.ok ? r.club : error(r.status, r.code, r.message);
  }),
  // Antrenman odağı: taktik gibi yalnızca kulübün sahibine açık.
  handle(contract.getTraining, ({ params }) => {
    if (session.user()?.clubId !== params.clubId) {
      return error(403, "forbidden", "Yalnızca kendi kulübünün antrenmanını görebilirsin");
    }
    return (
      trainings.get(params.clubId!) ?? {
        clubId: params.clubId!,
        focus: "balanced" as const,
        updatedAt: null,
        rates: TRAINING_RATES,
      }
    );
  }),
  handle(contract.saveTraining, ({ params, body }) => {
    if (session.user()?.clubId !== params.clubId) {
      return error(403, "forbidden", "Yalnızca kendi kulübünün antrenmanını değiştirebilirsin");
    }
    const parsed = contract.saveTraining.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Geçersiz antrenman odağı");
    const saved: ClubTraining = {
      clubId: params.clubId!,
      focus: parsed.data.focus,
      updatedAt: new Date().toISOString(),
      rates: TRAINING_RATES,
    };
    trainings.set(saved.clubId, saved);
    return saved;
  }),
  // Özellik antrenmanı: yalnızca kulübün sahibine.
  handle(contract.getAttributeTraining, ({ params }) => {
    if (session.user()?.clubId !== params.clubId) {
      return error(403, "forbidden", "Yalnızca kendi kulübünün özellik antrenmanını görebilirsin");
    }
    return mockAttributeTraining(params.clubId!);
  }),
  handle(contract.saveAttributeTraining, ({ params, body }) => {
    if (session.user()?.clubId !== params.clubId) {
      return error(
        403,
        "forbidden",
        "Yalnızca kendi kulübünün özellik antrenmanını değiştirebilirsin",
      );
    }
    const parsed = contract.saveAttributeTraining.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Geçersiz özellik antrenmanı");
    const r = saveMockAttributeTraining(params.clubId!, params.playerId!, parsed.data);
    return r.ok ? r.state : error(r.status, r.code, r.message);
  }),
  handle(contract.cancelAttributeTraining, ({ params }) => {
    if (session.user()?.clubId !== params.clubId) {
      return error(
        403,
        "forbidden",
        "Yalnızca kendi kulübünün özellik antrenmanını değiştirebilirsin",
      );
    }
    const r = cancelMockAttributeTraining(params.clubId!, params.playerId!);
    return r.ok ? r.state : error(r.status, r.code, r.message);
  }),
  // Günlük antrenman raporu: yalnızca kulübün sahibine.
  handle(contract.getTrainingReport, ({ params }) => {
    if (session.user()?.clubId !== params.clubId) {
      return error(403, "forbidden", "Yalnızca kendi kulübünün antrenman raporunu görebilirsin");
    }
    return mockTrainingReport(params.clubId!);
  }),
  // PAF antrenmanı: A takımınkiyle aynı kurallar, ayrı odak.
  handle(contract.getYouthTraining, ({ params }) => {
    if (session.user()?.clubId !== params.clubId) {
      return error(403, "forbidden", "Yalnızca kendi kulübünün PAF antrenmanını görebilirsin");
    }
    return (
      youthTrainings.get(params.clubId!) ?? {
        clubId: params.clubId!,
        focus: "balanced" as const,
        updatedAt: null,
        rates: TRAINING_RATES,
      }
    );
  }),
  handle(contract.saveYouthTraining, ({ params, body }) => {
    if (session.user()?.clubId !== params.clubId) {
      return error(403, "forbidden", "Yalnızca kendi kulübünün PAF antrenmanını değiştirebilirsin");
    }
    const parsed = contract.saveYouthTraining.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Geçersiz antrenman odağı");
    const saved: ClubTraining = {
      clubId: params.clubId!,
      focus: parsed.data.focus,
      updatedAt: new Date().toISOString(),
      rates: TRAINING_RATES,
    };
    youthTrainings.set(saved.clubId, saved);
    return saved;
  }),
  handle(contract.getClubMuseum, ({ params }) => {
    if (!session.user()) return error(401, "unauthorized", "Giriş yapmalısın");
    if (!clubs.some((c) => c.id === params.clubId)) {
      return error(404, "not_found", "Kulüp bulunamadı");
    }
    const input = awardsInput();
    const awards = seasonAwards(input, null);
    const museum = clubMuseum(params.clubId!, {
      fixtures: seasonFixtures(),
      goalWinners: input.goalWinners,
      awards,
      championClubId: awards.championClubId,
      cupWinnerClubId: input.cupWinnerClubId,
      purchases: mockPurchases(awards.season).map((x) => ({
        playerId: x.player.id,
        clubId: x.player.clubId ?? "",
        season: awards.season,
        fee: x.fee,
      })),
      legendCount: numSetting("museum.legendCount"),
    });
    return {
      ...museum,
      tournamentTitles: tournamentTitlesOf(params.clubId!).length,
      teamOfWeekPicks: mockClubTeamOfWeekPicks(params.clubId!),
    };
  }),
  handle(contract.getClubFacilities, ({ params }) => {
    if (!clubs.some((c) => c.id === params.clubId)) {
      return error(404, "not_found", "Kulüp bulunamadı");
    }
    return clubFacilities(params.clubId!, session.user()?.clubId === params.clubId);
  }),
  // Sabit yol, `:kind`'lı yoldan önce eşleşsin.
  handle(contract.upgradeScoutNetwork, ({ params }) => {
    if (session.user()?.clubId !== params.clubId) {
      return error(403, "forbidden", "Yalnızca kendi tesislerini büyütebilirsin");
    }
    const r = upgradeFacility(params.clubId!, "scoutNetwork");
    return r.ok ? r.facilities : error(409, r.code, r.message);
  }),
  handle(contract.upgradeFacility, ({ params }) => {
    if (session.user()?.clubId !== params.clubId) {
      return error(403, "forbidden", "Yalnızca kendi tesislerini büyütebilirsin");
    }
    const kind = contract.upgradeFacility.params.safeParse(params);
    if (!kind.success) return error(400, "bad_request", "Geçersiz tesis");
    const r = upgradeFacility(kind.data.clubId, kind.data.kind);
    return r.ok ? r.facilities : error(409, r.code, r.message);
  }),
  handle(contract.getSquadCondition, ({ params }) => {
    if (session.user()?.clubId !== params.clubId) {
      return error(403, "forbidden", "Form ve kondisyonu yalnızca kulübün sahibi görür");
    }
    return squadCondition(params.clubId!);
  }),
  handle(contract.getNextOpponent, ({ params }) => {
    if (session.user()?.clubId !== params.clubId) {
      return error(403, "forbidden", "Yalnızca kendi maçının rakibini görebilirsin");
    }
    return nextOpponent(params.clubId!, (id) => tactics.get(id));
  }),
  handle(contract.getOpponentAnalysis, ({ params }) => {
    if (session.user()?.clubId !== params.clubId) {
      return error(403, "forbidden", "Yalnızca kendi rakibinin analizini görebilirsin");
    }
    const next = nextOpponent(params.clubId!, (id) => tactics.get(id));
    return next ? opponentAnalysis(next.opponentClubId) : null;
  }),
  handle(contract.getSeasonAwards, () => {
    const user = session.user();
    if (!user) return error(401, "unauthorized", "Giriş yapmalısın");
    return seasonAwards(awardsInput(), user);
  }),
  handle(contract.voteAward, ({ body }) => {
    const user = session.user();
    if (!user) return error(401, "unauthorized", "Giriş yapmalısın");
    const parsed = contract.voteAward.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Geçersiz oy");
    const r = voteAward(awardsInput(), user, parsed.data);
    if (!r.ok) return error(r.status, r.code, r.message);
    return r.awards;
  }),
  handle(contract.getWallet, () => {
    const user = session.user();
    if (!user) return error(401, "unauthorized", "Giriş yapmalısın");
    return wallet(seasonFixtures(), user, bettingRules());
  }),
  handle(contract.getBettingBoard, () => {
    const user = session.user();
    if (!user) return error(401, "unauthorized", "Giriş yapmalısın");
    return bettingBoard(seasonFixtures(), user, bettingRules());
  }),
  handle(contract.listCoupons, () => {
    const user = session.user();
    if (!user) return error(401, "unauthorized", "Giriş yapmalısın");
    return listCoupons(seasonFixtures(), user);
  }),
  handle(contract.placeCoupon, ({ body }) => {
    const user = session.user();
    if (!user) return error(401, "unauthorized", "Giriş yapmalısın");
    const parsed = contract.placeCoupon.body.safeParse(body);
    if (!parsed.success) return error(400, "invalid_coupon", "Kupon geçersiz");
    const r = placeCoupon(seasonFixtures(), user, parsed.data, bettingRules());
    if (!r.ok) return error(r.status, r.code, r.message);
    return r.coupon;
  }),
  handle(contract.getCosmeticShop, () => {
    const user = session.user();
    if (!user) return error(401, "unauthorized", "Giriş yapmalısın");
    return cosmeticShop(seasonFixtures(), user, cosmeticRules(), bettingRules());
  }),
  handle(contract.buyCosmetic, ({ params }) => {
    const user = session.user();
    if (!user) return error(401, "unauthorized", "Giriş yapmalısın");
    const r = buyCosmetic(
      seasonFixtures(),
      user,
      params.itemId!,
      cosmeticRules(),
      bettingRules(),
      Date.now(),
      decorRules().prices,
    );
    if (!r.ok) return error(r.status, r.code, r.message);
    return r.shop;
  }),
  handle(contract.saveLook, ({ body }) => {
    const user = session.user();
    if (!user) return error(401, "unauthorized", "Giriş yapmalısın");
    const parsed = contract.saveLook.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Geçersiz istek");
    const r = saveLook(user, parsed.data, cosmeticRules());
    if (!r.ok) return error(r.status, r.code, r.message);
    return r.look;
  }),
  handle(contract.getStadiumDecor, () => {
    const user = session.user();
    if (!user) return error(401, "unauthorized", "Giriş yapmalısın");
    if (!user.clubId) return error(409, "no_club", "Stadyum süsü için kulübün olmalı");
    return myDecor(user);
  }),
  handle(contract.saveStadiumDecor, ({ body }) => {
    const user = session.user();
    if (!user) return error(401, "unauthorized", "Giriş yapmalısın");
    if (!user.clubId) return error(409, "no_club", "Stadyum süsü için kulübün olmalı");
    const parsed = contract.saveStadiumDecor.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Geçersiz istek");
    const r = saveDecor(
      user.clubId,
      stadiumLevelOf(user.clubId),
      ownedBy(user.id),
      decorRules(),
      parsed.data.decor,
    );
    if (!r.ok) return error(r.status, r.code, r.message);
    return myDecor(user);
  }),
  handle(contract.uploadDecorImage, ({ body }) => {
    const user = session.user();
    if (!user) return error(401, "unauthorized", "Giriş yapmalısın");
    if (!user.clubId) return error(409, "no_club", "Stadyum süsü için kulübün olmalı");
    const parsed = contract.uploadDecorImage.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_decor_image", "Görsel bilgisi geçersiz");
    const r = uploadImage(user.clubId, ownedBy(user.id), parsed.data.mime, parsed.data.base64);
    if (!r.ok) return error(r.status, r.code, r.message);
    return myDecor(user);
  }),
  handle(contract.getMatchDecor, ({ params }) => {
    const f = anyFixture(params.fixtureId);
    if (!f) return error(404, "not_found", "Maç bulunamadı");
    return matchDecor(f.homeClubId, f.awayClubId);
  }),
  handle(contract.adminClearDecor, ({ params, body }) => {
    const admin = session.user();
    if (admin?.role !== "admin") return error(403, "forbidden", "Yetkin yok");
    const parsed = contract.adminClearDecor.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Gerekçe 5–200 karakter olmalı");
    const before = clearDecor(params.clubId!, parsed.data.target);
    if (before === null) return error(404, "not_found", "Silinecek yazı ya da görsel yok");
    writeAudit(admin, "club.decor.clear", params.clubId!, before, {
      target: parsed.data.target,
      reason: parsed.data.reason,
    });
    return { ok: true as const };
  }),
  handle(contract.listClubLooks, () => {
    if (!session.user()) return error(401, "unauthorized", "Giriş yapmalısın");
    return clubLooks([mockUser]);
  }),
  handle(contract.adminClearBanner, ({ params, body }) => {
    const admin = session.user();
    if (admin?.role !== "admin") return error(403, "forbidden", "Yetkin yok");
    const parsed = contract.adminClearBanner.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Gerekçe 5–200 karakter olmalı");
    if (params.userId !== mockUser.id) return error(404, "not_found", "Menajer bulunamadı");
    const before = clearBanner(params.userId);
    writeAudit(
      admin,
      "look.clearBanner",
      params.userId,
      { bannerText: before },
      {
        bannerText: null,
        reason: parsed.data.reason,
      },
    );
    return { ok: true as const };
  }),
  handle(contract.getTrollShop, () => {
    const user = session.user();
    if (!user) return error(401, "unauthorized", "Giriş yapmalısın");
    return trollShop(seasonFixtures(), user, trollRules(), bettingRules());
  }),
  handle(contract.placeTroll, ({ body }) => {
    const user = session.user();
    if (!user) return error(401, "unauthorized", "Giriş yapmalısın");
    if (!user.clubId) return error(403, "club_required", "Trol için kulübün olmalı");
    const parsed = contract.placeTroll.body.safeParse(body);
    if (!parsed.success) return error(400, "invalid_troll", "Geçersiz trol");
    const r = placeTroll(seasonFixtures(), user, parsed.data, trollRules(), bettingRules(), [
      mockUser,
    ]);
    if (!r.ok) return error(r.status, r.code, r.message);
    return { troll: r.troll, reflected: r.reflected };
  }),
  handle(contract.buyDefense, ({ params }) => {
    const user = session.user();
    if (!user) return error(401, "unauthorized", "Giriş yapmalısın");
    if (!user.clubId) return error(403, "club_required", "Savunma için kulübün olmalı");
    if (params.kind !== "mirror") return error(400, "bad_request", "Geçersiz savunma");
    const r = buyDefense(seasonFixtures(), user, params.kind, trollRules(), bettingRules());
    if (!r.ok) return error(r.status, r.code, r.message);
    return r.shop;
  }),
  handle(contract.listActiveTrolls, () => {
    if (!session.user()) return error(401, "unauthorized", "Giriş yapmalısın");
    return activeEffects();
  }),
  handle(contract.adminListTrolls, () => {
    const admin = session.user();
    if (admin?.role !== "admin") return error(403, "forbidden", "Yetkin yok");
    return adminTrolls(admin);
  }),
  handle(contract.adminRemoveTroll, ({ params, body }) => {
    const admin = session.user();
    if (admin?.role !== "admin") return error(403, "forbidden", "Yetkin yok");
    const parsed = contract.adminRemoveTroll.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Gerekçe 5–200 karakter olmalı");
    const t = removeTroll(params.trollId!);
    if (!t) return error(404, "not_found", "Trol bulunamadı");
    writeAudit(
      admin,
      "troll.remove",
      t.id,
      { kind: t.kind, targetClubId: t.targetClubId, text: t.text, authorId: t.authorId },
      { removed: true, reason: parsed.data.reason },
    );
    return { ok: true as const };
  }),
  handle(contract.getLiveBoard, () => {
    const user = session.user();
    if (!user) return error(401, "unauthorized", "Giriş yapmalısın");
    return liveBoard(seasonFixtures(), user, liveBetRules(), numSetting("betting.oddsBoost"));
  }),
  handle(contract.listLiveBets, () => {
    const user = session.user();
    if (!user) return error(401, "unauthorized", "Giriş yapmalısın");
    return listLiveBets(seasonFixtures(), user);
  }),
  handle(contract.placeLiveBet, ({ body }) => {
    const user = session.user();
    if (!user) return error(401, "unauthorized", "Giriş yapmalısın");
    const parsed = contract.placeLiveBet.body.safeParse(body);
    if (!parsed.success) return error(400, "invalid_bet", "Geçersiz bahis");
    const r = placeLiveBet(seasonFixtures(), user, parsed.data, liveBetRules(), bettingRules());
    if (!r.ok) return error(r.status, r.code, r.message);
    return r.bet;
  }),
  handle(contract.listManagerActivity, () => {
    const user = session.user();
    if (!user) return error(401, "unauthorized", "Giriş yapmalısın");
    if (user.role === "guest") return error(403, "forbidden", "Bu işlem için yetkin yok");
    return clubs
      .filter((c) => c.ownerName && !c.isBot)
      .map((c) => {
        const mine = c.id === user.clubId;
        const hidden = mine && lastSeenHidden;
        return { clubId: c.id, minutesAgo: hidden ? null : mine ? 0 : 132, hidden };
      });
  }),
  handle(contract.setLastSeenHidden, ({ body }) => {
    const user = session.user();
    if (!user) return error(401, "unauthorized", "Giriş yapmalısın");
    if (user.role === "guest") return error(403, "forbidden", "Bu işlem için yetkin yok");
    const parsed = contract.setLastSeenHidden.body.safeParse(body);
    if (!parsed.success) return error(400, "invalid_body", "Geçersiz istek");
    lastSeenHidden = parsed.data.hidden;
    return parsed.data;
  }),
  handle(contract.listVoiceRooms, () => {
    const user = session.user();
    if (!user) return error(401, "unauthorized", "Giriş yapmalısın");
    return voiceRooms(seasonFixtures(), user, voiceRules());
  }),
  handle(contract.joinVoiceRoom, ({ params }) => {
    const user = session.user();
    if (!user) return error(401, "unauthorized", "Giriş yapmalısın");
    const r = joinVoice(seasonFixtures(), user, params.roomId!, voiceRules());
    if (!r.ok) return error(r.status, r.code, r.message);
    return r.token;
  }),
  handle(contract.getTeamOfWeek, () => mockTeamOfWeek()),
  handle(contract.getLeagueRecords, () => mockLeagueRecords()),
  handle(contract.getPlayerTeamOfWeekCount, ({ params }) => ({
    playerId: params.playerId!,
    count: mockPlayerTeamOfWeekCount(params.playerId!),
  })),
  handle(contract.getGoalOfWeek, () => {
    const user = session.user();
    if (!user) return error(401, "unauthorized", "Giriş yapmalısın");
    return goalOfWeek(seasonFixtures(), user, numSetting("goalOfWeek.candidates"));
  }),
  handle(contract.voteGoalOfWeek, ({ body }) => {
    const user = session.user();
    if (!user) return error(401, "unauthorized", "Giriş yapmalısın");
    const parsed = contract.voteGoalOfWeek.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Geçersiz oy");
    const r = voteGoalOfWeek(
      seasonFixtures(),
      user,
      parsed.data,
      numSetting("goalOfWeek.candidates"),
    );
    if (!r.ok) return error(r.status, r.code, r.message);
    return r.week;
  }),
  handle(contract.getPressConference, ({ params }) => {
    if (session.user()?.clubId !== params.clubId) {
      return error(403, "forbidden", "Basın toplantısını yalnızca kulübün sahibi görür");
    }
    return pressConference(params.clubId!, pressRules(), lockMinutes());
  }),
  handle(contract.answerPressQuestion, ({ params, body }) => {
    if (session.user()?.clubId !== params.clubId) {
      return error(403, "forbidden", "Yalnızca kendi kulübün adına konuşabilirsin");
    }
    const parsed = contract.answerPressQuestion.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Geçersiz cevap");
    const r = answerPress(params.clubId!, parsed.data, pressRules(), lockMinutes());
    if (!r.ok) return error(r.status, r.code, r.message);
    return pressConference(params.clubId!, pressRules(), lockMinutes())!;
  }),
  handle(contract.getTactic, ({ params }) => {
    // Sunucudaki gibi: taktik yalnızca kulübün sahibine görünür (rakibin ilk 11'i gizli).
    if (session.user()?.clubId !== params.clubId) {
      return error(403, "forbidden", "Yalnızca kendi kulübünün taktiğini görebilirsin");
    }
    const saved = tactics.get(params.clubId!);
    return {
      tactic: saved ?? null,
      matchTactic: matchTactic(params.clubId!, saved),
      familiarity: mockTacticFamiliarity(),
    };
  }),
  handle(contract.saveTactic, ({ params, body }) => {
    const parsed = contract.saveTactic.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Geçersiz taktik");
    const saved = {
      clubId: params.clubId!,
      tactic: parsed.data,
      updatedAt: new Date().toISOString(),
    };
    tactics.set(saved.clubId, saved);
    return saved;
  }),

  handle(contract.listFixtures, ({ url }) => {
    const round = url.searchParams.get("round");
    const clubId = url.searchParams.get("clubId");
    const division = url.searchParams.get("division");
    const competition = url.searchParams.get("competition");
    // Kupa ve play-off yalnızca istenince (admin maç yönetimi); mock'ta play-off maçı yok.
    if (competition === "playoff") return [];
    const list =
      competition === "cup" ? cupFixtureList(cupRules()) : fixturesWithScores().map(tagFixture);
    return list.filter(
      (f) =>
        (!division || f.division === division) &&
        (!round || f.round === Number(round)) &&
        (!clubId || f.homeClubId === clubId || f.awayClubId === clubId),
    );
  }),
  handle(contract.getStandings, ({ url }) => {
    const d = url.searchParams.get("division");
    return divisionStandings(
      d === "super" || d === "first" ? d : undefined,
      Number(url.searchParams.get("throughRound")) || undefined,
    );
  }),
  handle(contract.getSeasonLeaders, ({ url }) => {
    const d = url.searchParams.get("division");
    return seasonLeaders(d === "super" || d === "first" ? d : undefined);
  }),
  handle(contract.getSquadValues, () => squadValues()),
  handle(contract.getPlayerValues, ({ url }) => {
    const q = contract.getPlayerValues.query.safeParse(Object.fromEntries(url.searchParams));
    return q.success ? playerValues(q.data) : error(400, "bad_request", "Geçersiz sorgu");
  }),
  handle(contract.getTransfers, ({ url }) => {
    const q = contract.getTransfers.query.safeParse(Object.fromEntries(url.searchParams));
    return q.success ? recentTransfers(q.data) : error(400, "bad_request", "Geçersiz sorgu");
  }),
  handle(contract.getLeagueStructure, () => leagueStructure(divisionRules())),
  handle(contract.adminGetSeasonPlan, () =>
    session.user()?.role === "admin"
      ? seasonPlan(divisionRules(), numSetting("league.maxClubs"))
      : error(403, "forbidden", "Yetkin yok"),
  ),
  handle(contract.getCup, () => {
    if (!session.user()) return error(401, "unauthorized", "Giriş yapmalısın");
    return cup(cupRules());
  }),
  handle(contract.getMatch, ({ params }) => {
    const f = anyFixture(params.fixtureId);
    if (!f) return error(404, "not_found", "Maç bulunamadı");
    const kits = wornKits(f);
    return { ...matchDetail(f), ...(kits ? { kits } : {}) };
  }),
  handle(contract.getMatchPreview, ({ params }) => {
    if (!session.user()) return error(401, "unauthorized", "Giriş yapmalısın");
    const f = anyFixture(params.fixtureId);
    if (!f) return error(404, "not_found", "Maç bulunamadı");
    return matchPreview(f, (id) => tactics.get(id));
  }),
  handle(contract.getMatchHeadToHead, ({ params }) => {
    if (!session.user()) return error(401, "unauthorized", "Giriş yapmalısın");
    const f = anyFixture(params.fixtureId);
    if (!f) return error(404, "not_found", "Maç bulunamadı");
    return matchHeadToHead(f);
  }),
  handle(contract.listManagers, () => {
    if (!session.user()) return error(401, "unauthorized", "Giriş yapmalısın");
    return listManagers();
  }),
  handle(contract.getManager, ({ params }) => {
    if (!session.user()) return error(401, "unauthorized", "Giriş yapmalısın");
    return managerProfile(params.userId ?? "") ?? error(404, "not_found", "Menajer bulunamadı");
  }),
  handle(contract.getSeasonSummaries, ({ params }) => {
    if (!session.user()) return error(401, "unauthorized", "Giriş yapmalısın");
    return (
      mockSeasonSummaries(params.userId ?? "") ?? error(404, "not_found", "Menajer bulunamadı")
    );
  }),
  handle(contract.getHeadToHead, ({ params }) => {
    if (!session.user()) return error(401, "unauthorized", "Giriş yapmalısın");
    const h2h = headToHead(params.userId ?? "", params.opponentUserId ?? "");
    if (h2h === "not_found") return error(404, "not_found", "Menajer bulunamadı");
    if (h2h === "bad_request") return error(400, "bad_request", "İki menajer aynı kişi");
    return h2h;
  }),
  handle(contract.getSeasonGoals, () => {
    const user = session.user();
    if (!user) return error(401, "unauthorized", "Giriş yapmalısın");
    return seasonGoals(user);
  }),
  handle(contract.setSeasonGoal, ({ params, body }) => {
    const user = session.user();
    if (!user) return error(401, "unauthorized", "Giriş yapmalısın");
    if (!params.clubId || user.clubId !== params.clubId) {
      return error(403, "forbidden", "Yalnızca kulübün sahibi seçer");
    }
    const parsed = contract.setSeasonGoal.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Hedef geçersiz");
    const r = setSeasonGoal(params.clubId, parsed.data.kind);
    if (r === "selection_closed") {
      return error(409, r, SEASON_GOAL_ERROR_MESSAGES.selection_closed);
    }
    return r;
  }),
  handle(contract.getTournament, () => {
    if (!session.user()) return error(401, "unauthorized", "Giriş yapmalısın");
    return tournamentOverview();
  }),
  handle(contract.listTournaments, () => {
    if (!session.user()) return error(401, "unauthorized", "Giriş yapmalısın");
    return tournamentHistory();
  }),
  handle(contract.getTournamentById, ({ params }) => {
    if (!session.user()) return error(401, "unauthorized", "Giriş yapmalısın");
    return tournamentById(params.tournamentId ?? "") ?? error(404, "not_found", "Turnuva yok");
  }),
  handle(contract.joinTournament, ({ params }) => {
    const user = session.user();
    if (!user) return error(401, "unauthorized", "Giriş yapmalısın");
    const r = setTournamentEntry(user.clubId, params.clubId ?? "", true);
    return r.ok ? r.tournament : error(r.status, r.code, r.message);
  }),
  handle(contract.leaveTournament, ({ params }) => {
    const user = session.user();
    if (!user) return error(401, "unauthorized", "Giriş yapmalısın");
    const r = setTournamentEntry(user.clubId, params.clubId ?? "", false);
    return r.ok ? r.tournament : error(r.status, r.code, r.message);
  }),
  handle(contract.getMatchCommentary, ({ params }) => {
    const c = matchCommentary(anyFixture(params.fixtureId));
    return c ?? error(404, "not_found", "Maç bulunamadı");
  }),
  handle(contract.getMatchVerification, ({ params }) => {
    const f = anyFixture(params.fixtureId);
    if (!f) return error(404, "not_found", "Maç bulunamadı");
    if (f.status !== "played") return error(409, "match_not_played", "Maç henüz oynanmadı");
    return matchVerification(f);
  }),
  handle(contract.getMatchReplay, ({ params }) => {
    const f = anyFixture(params.fixtureId);
    if (f?.status === "live")
      return error(409, "match_live", "Maç canlı yayında; tekrar bitince açılır");
    if (!f || f.status !== "played") return error(404, "not_found", "Maç tekrarı yok");
    return matchReplay(f);
  }),

  handle(contract.listRivalries, () => {
    if (!session.user()) return error(401, "unauthorized", "Giriş yapmalısın");
    return rivalries(derbyRules(), tensionPoints());
  }),
  handle(contract.listNews, ({ url }) => {
    if (!session.user()) return error(401, "unauthorized", "Giriş yapmalısın");
    const q = contract.listNews.query.safeParse(Object.fromEntries(url.searchParams));
    if (!q.success) return error(400, "bad_request", "Geçersiz süzgeç");
    return listNews(q.data);
  }),
  handle(contract.listFeed, ({ url }) => {
    const me = session.user();
    if (!me) return error(401, "unauthorized", "Giriş yapmalısın");
    const q = contract.listFeed.query.safeParse(Object.fromEntries(url.searchParams));
    if (!q.success) return error(400, "bad_request", "Geçersiz süzgeç");
    return listFeed(q.data, me);
  }),
  handle(contract.getFeedHighlight, () => {
    const me = session.user();
    if (!me) return error(401, "unauthorized", "Giriş yapmalısın");
    return feedHighlight(me);
  }),
  handle(contract.getFeedPost, ({ params }) => {
    const me = session.user();
    if (!me) return error(401, "unauthorized", "Giriş yapmalısın");
    return feedPost(params.postId ?? "", me) ?? error(404, "not_found", "Paylaşım bulunamadı");
  }),
  handle(contract.createFeedComment, ({ params, body }) => {
    const me = session.user();
    if (!me) return error(401, "unauthorized", "Giriş yapmalısın");
    const parsed = contract.createFeedComment.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Yorum 1–280 karakter olmalı");
    const out = addFeedComment(params.postId ?? "", me, parsed.data.text);
    if (out === "not_found") return error(404, "not_found", "Paylaşım bulunamadı");
    if (out === "too_fast") {
      return error(
        429,
        "comment_too_fast",
        "Biraz yavaş kanka: art arda yorum için birkaç saniye bekle",
      );
    }
    return out;
  }),
  handle(contract.deleteFeedComment, ({ params }) => {
    const me = session.user();
    if (!me) return error(401, "unauthorized", "Giriş yapmalısın");
    const c = findFeedComment(params.commentId ?? "");
    if (!c) return error(404, "not_found", "Yorum bulunamadı");
    if (c.userId !== me.id) return error(403, "forbidden", "Yalnızca kendi yorumunu silebilirsin");
    deleteFeedComment(c.id);
    return { ok: true as const };
  }),
  ...([true, false] as const).map((like) =>
    handle(like ? contract.likeFeedPost : contract.unlikeFeedPost, ({ params }) => {
      const me = session.user();
      if (!me) return error(401, "unauthorized", "Giriş yapmalısın");
      return (
        setFeedLike(params.postId ?? "", me, like) ?? error(404, "not_found", "Paylaşım bulunamadı")
      );
    }),
  ),
  handle(contract.removeFeedComment, ({ params, body }) => {
    const admin = session.user();
    if (admin?.role !== "admin") return error(403, "forbidden", "Yetkin yok");
    const parsed = contract.removeFeedComment.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Gerekçe 5–200 karakter olmalı");
    const c = findFeedComment(params.commentId ?? "");
    if (!c) return error(404, "not_found", "Yorum bulunamadı");
    deleteFeedComment(c.id);
    writeAudit(
      admin,
      "feed.comment.remove",
      c.id,
      {
        postId: c.postId,
        author: c.userId ?? (c.author.type === "account" ? c.author.key : null),
        text: c.text,
      },
      { removed: true, reason: parsed.data.reason },
    );
    return { ok: true as const };
  }),
  handle(contract.removeFeedPost, ({ params, body }) => {
    const admin = session.user();
    if (admin?.role !== "admin") return error(403, "forbidden", "Yetkin yok");
    const parsed = contract.removeFeedPost.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Gerekçe 5–200 karakter olmalı");
    const p = deleteFeedPost(params.postId ?? "");
    if (!p) return error(404, "not_found", "Paylaşım bulunamadı");
    writeAudit(
      admin,
      "feed.post.remove",
      p.id,
      { kind: p.kind, author: p.author.key, text: p.text },
      { removed: true, reason: parsed.data.reason },
    );
    return { ok: true as const };
  }),
  handle(contract.getAuditLog, ({ url }) => {
    if (!session.user()) return error(401, "unauthorized", "Giriş yapmalısın");
    const q = contract.getAuditLog.query.parse(Object.fromEntries(url.searchParams));
    const limit = q.limit ?? AUDIT_PAGE_SIZE;
    const older = [...audit].reverse().filter((e) => q.cursor === undefined || e.id < q.cursor);
    const entries = older.slice(0, limit);
    const last = entries.at(-1);
    return { entries, nextCursor: older.length > limit && last ? last.id : null };
  }),

  handle(contract.adminListSettings, () =>
    session.user()?.role === "admin" ? settings : error(403, "forbidden", "Yetkin yok"),
  ),
  handle(contract.adminUpdateSetting, ({ params, body }) => {
    if (session.user()?.role !== "admin") return error(403, "forbidden", "Yetkin yok");
    const s = settings.find((x) => x.key === params.key);
    if (!s) return error(404, "not_found", "Ayar bulunamadı");
    // Sunucu her ayarı kendi Zod şemasıyla doğrular; mock yalnızca türü korur.
    const next = (body as { value: unknown } | undefined)?.value;
    if (typeof next !== typeof s.value) {
      return error(400, "invalid_value", "Değer bu ayar için geçersiz");
    }
    const before = { value: s.value };
    s.value = (body as { value: unknown }).value;
    s.isDefault = false;
    writeAudit(session.user(), "settings.update", s.key, before, { value: s.value });
    return s;
  }),
  handle(contract.adminCreateInvite, ({ body }) => {
    if (session.user()?.role !== "admin") return error(403, "forbidden", "Yetkin yok");
    const parsed = contract.adminCreateInvite.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Geçerli bir e-posta gir");
    const { email, displayName, clubId, role, sendEmail } = parsed.data;
    const existing = accounts.get(email);
    if (!existing && !displayName) {
      return error(400, "display_name_required", "Yeni hesap için ad gerekli");
    }
    if (role === "guest") {
      if (clubId) return error(400, "guest_no_club", "Misafire kulüp verilemez");
      if (existing?.user.role === "admin") {
        return error(409, "user_is_admin", "Bu kişi yönetici; misafir yapılamaz");
      }
      if (existing?.user.clubId) {
        return error(409, "user_has_club", "Bu kişinin zaten bir kulübü var");
      }
    }
    let club: InviteClub | null = null;
    if (clubId) {
      const row = clubs.find((c) => c.id === clubId);
      if (!row) return error(404, "not_found", "Kulüp bulunamadı");
      if (row.ownerName) {
        return error(409, "club_not_available", "Bu kulübün zaten bir sahibi var");
      }
      if (existing?.user.clubId) {
        return error(409, "user_has_club", "Bu kişinin zaten bir kulübü var");
      }
      const reserved = [...invites.values()].some(
        (i) => i.club?.id === clubId && !i.used && Date.parse(i.expiresAt) > Date.now(),
      );
      if (reserved) {
        return error(409, "club_reserved", "Bu kulüp için bekleyen başka bir davet var");
      }
      club = { id: row.id, name: row.name, shortName: row.shortName };
    }
    const token = crypto.randomUUID().replaceAll("-", "");
    const invite: MockInvite = {
      kind: existing ? "reset" : "new",
      email,
      displayName: existing?.user.displayName ?? displayName!,
      expiresAt: new Date(Date.now() + INVITE_TTL_MS).toISOString(),
      club,
      ...(role === "admin"
        ? { role: "admin" as const }
        : role === "guest" || (!role && !club && existing?.user.role === "guest")
          ? { role: "guest" as const }
          : {}),
      used: false,
    };
    invites.set(token, invite);
    // Kod ve e-posta kayda yazılmaz; yalnızca kime, hangi tür ve hangi kulüp.
    writeAudit(session.user(), "invite.create", invite.displayName, null, {
      kind: invite.kind,
      ...(club ? { club: club.name } : {}),
      ...(invite.role === "guest" || invite.role === "admin" ? { role: invite.role } : {}),
    });
    const { used: _used, ...info } = invite;
    // Mock'ta e-posta gönderilmez; istenince "gönderildi" sayılır.
    return { token, ...info, ...(sendEmail ? { emailed: true } : {}) };
  }),
  handle(contract.adminRunMatchday, () => {
    if (session.user()?.role !== "admin") return error(403, "forbidden", "Yetkin yok");
    const jobId = `mock-${Date.now()}`;
    writeAudit(session.user(), "matchday.run", jobId);
    return { jobId };
  }),

  handle(contract.adminStartSeason, ({ body }) => {
    if (session.user()?.role !== "admin") return error(403, "forbidden", "Yetkin yok");
    const parsed = contract.adminStartSeason.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Geçerli bir tarih seç");
    const divs = parsed.data.divisions;
    const problem = divs ? divisionMapProblem(divs, nextSeasonClubIds()) : null;
    if (problem) return error(400, "invalid_divisions", problem);
    // Mock'ta sezon hep sürüyor; yeni sezon yalnızca tüm maçlar bitince (oynanınca ya da iptal
    // edilince) açılır.
    if (fixtures.some((f) => f.status !== "played" && f.status !== "cancelled")) {
      return error(409, "season_in_progress", "Sezon bitmeden yeni sezon başlatılamaz");
    }
    const next = (fixtures[0]?.season ?? 0) + 1;
    const season = parsed.data.season ?? next;
    if (season > next) return error(400, "invalid_season", `En fazla ${next}. sezon`);
    const from = reusableSeason();
    if (season < next && (from === null || season < from)) {
      return error(409, "season_not_reusable", "Bu sezon numarası kullanılamaz");
    }
    const bots = parsed.data.bots ?? 0;
    if (nextSeasonClubIds().length + bots > numSetting("league.maxClubs")) {
      return error(409, "league_full", "Lig dolu");
    }
    setMockDivisions(divs ?? null);
    endInterim();
    return { season, fixtureCount: fixtures.length };
  }),
  handle(contract.adminGetMatchdaySpeeds, () => {
    if (session.user()?.role !== "admin") return error(403, "forbidden", "Yetkin yok");
    return { ...listMatchdaySpeeds(), tournament: tournamentSpeed() };
  }),
  handle(contract.adminSetTournamentSpeed, ({ params, body }) => {
    if (session.user()?.role !== "admin") return error(403, "forbidden", "Yetkin yok");
    const parsed = contract.adminSetTournamentSpeed.body.safeParse(body);
    if (!parsed.success) return error(400, "invalid_speed", "Hız geçersiz");
    const before = tournamentSpeed();
    if (params.tournamentId !== before.id) return error(404, "not_found", "Turnuva bulunamadı");
    if (before.speed !== parsed.data.speed) {
      setTournamentSpeed(parsed.data.speed);
      writeAudit(
        session.user(),
        "tournament.speed",
        before.id,
        { speed: before.speed },
        { speed: parsed.data.speed, liveFixtures: 0 },
      );
    }
    return tournamentSpeed();
  }),
  handle(contract.adminSetMatchdaySpeed, ({ params, body }) => {
    if (session.user()?.role !== "admin") return error(403, "forbidden", "Yetkin yok");
    const day = contract.adminSetMatchdaySpeed.params.shape.day.safeParse(params.day);
    const parsed = contract.adminSetMatchdaySpeed.body.safeParse(body);
    if (!day.success || !parsed.success)
      return error(400, "invalid_speed", "Gün ya da hız geçersiz");
    const res = setMatchdaySpeed(day.data, parsed.data.speed);
    if ("error" in res) {
      return res.error === "not_found"
        ? error(404, "not_found", "Bu günde maç yok")
        : error(409, "matchday_finished", "Günün bütün maçları bitti");
    }
    // Hız değişmezse kayıt yazılmaz (sunucuyla aynı).
    if (res.before !== res.day.speed) {
      writeAudit(
        session.user(),
        "matchday.speed",
        day.data,
        { speed: res.before },
        {
          speed: res.day.speed,
          liveFixtures: res.live,
        },
      );
    }
    return res.day;
  }),
  handle(contract.adminPostponeFixture, ({ params, body }) => {
    if (session.user()?.role !== "admin") return error(403, "forbidden", "Yetkin yok");
    const cupMatch = cupFixture(params.fixtureId);
    const f = fixtures.find((x) => x.id === params.fixtureId) ?? cupMatch;
    if (!f) return error(404, "not_found", "Maç bulunamadı");
    const parsed = contract.adminPostponeFixture.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Tarih ya da gerekçe geçersiz");
    if (f.status !== "scheduled" && f.status !== "locked") {
      return error(409, "fixture_not_postponable", "Oynanmış ya da canlı maç ertelenemez");
    }
    const before = { scheduledAt: f.scheduledAt };
    if (cupMatch) overrideCupFixture(f.id, { scheduledAt: parsed.data.scheduledAt });
    else f.scheduledAt = parsed.data.scheduledAt;
    writeAudit(session.user(), "fixture.postpone", f.id, before, {
      scheduledAt: parsed.data.scheduledAt,
      ...(parsed.data.reason ? { reason: parsed.data.reason } : {}),
    });
    return cupMatch ? cupFixture(f.id)! : f;
  }),
  handle(contract.adminReplayFixture, ({ params, body }) => {
    if (session.user()?.role !== "admin") return error(403, "forbidden", "Yetkin yok");
    if (cupFixture(params.fixtureId)) {
      return error(409, "fixture_not_replayable", "Kupa maçı yeniden oynatılamaz");
    }
    const f = fixtures.find((x) => x.id === params.fixtureId);
    if (!f) return error(404, "not_found", "Maç bulunamadı");
    const parsed = contract.adminReplayFixture.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Tarih ya da gerekçe geçersiz");
    if (f.status !== "played") {
      return error(409, "fixture_not_played", "Yalnızca oynanmış maç yeniden oynatılır");
    }
    const old = fixturesWithScores().find((x) => x.id === f.id)?.score;
    const before = {
      score: old ? `${old.home}–${old.away}` : null,
      seedHash: f.seedHash,
    };
    replayFixture(f, parsed.data.scheduledAt);
    writeAudit(session.user(), "match.replay", f.id, before, {
      seedHash: f.seedHash,
      scheduledAt: f.scheduledAt,
      reason: parsed.data.reason,
    });
    return f;
  }),
  handle(contract.adminCancelFixture, ({ params, body }) => {
    if (session.user()?.role !== "admin") return error(403, "forbidden", "Yetkin yok");
    const cupMatch = cupFixture(params.fixtureId);
    const f = fixtures.find((x) => x.id === params.fixtureId) ?? cupMatch;
    if (!f) return error(404, "not_found", "Maç bulunamadı");
    const parsed = contract.adminCancelFixture.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Seçim ya da gerekçe geçersiz");
    if (f.status !== "scheduled" && f.status !== "locked" && f.status !== "postponed") {
      return error(409, "fixture_not_cancellable", "Yalnızca oynanmamış maç iptal edilir");
    }
    const before = { status: f.status };
    const { mode, winner, reason } = parsed.data;
    if (cupMatch) {
      if (mode === "void" || !winner) {
        return error(
          409,
          "fixture_not_cancellable",
          "Kupa ve play-off maçı yalnızca hükmen iptal edilir",
        );
      }
      overrideCupFixture(f.id, { forfeitWinner: winner });
      const done = cupFixtureList(cupRules()).find((x) => x.id === f.id)!;
      writeAudit(session.user(), "fixture.cancel", f.id, before, {
        mode,
        ...(done.score ? { score: `${done.score.home}–${done.score.away}` } : {}),
        reason,
      });
      return done;
    }
    cancelFixture(f, mode, winner);
    writeAudit(session.user(), "fixture.cancel", f.id, before, {
      mode,
      ...(f.score ? { score: `${f.score.home}–${f.score.away}` } : {}),
      reason,
    });
    return f;
  }),
  handle(contract.adminCancelSeason, ({ body }) => {
    if (session.user()?.role !== "admin") return error(403, "forbidden", "Yetkin yok");
    const parsed = contract.adminCancelSeason.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Gerekçe geçersiz");
    const season = fixtures[0]?.season ?? 0;
    if (parsed.data.season !== season) {
      return error(409, "season_mismatch", "Sezon değişmiş");
    }
    if (fixtures.some((f) => f.status === "live")) {
      return error(409, "match_live", "Canlı maç bitmeden lig iptal edilemez");
    }
    const open = fixtures.filter((f) => f.status !== "played" && f.status !== "cancelled");
    for (const f of open) cancelFixture(f, "void");
    markSeasonCancelled(season);
    writeAudit(session.user(), "season.cancel", String(season), null, {
      cancelledCount: open.length,
      reason: parsed.data.reason,
    });
    return { season, cancelledCount: open.length };
  }),
  handle(contract.adminOpenTransferWindow, ({ body }) => {
    if (session.user()?.role !== "admin") return error(403, "forbidden", "Yetkin yok");
    const parsed = contract.adminOpenTransferWindow.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Gerekçe geçersiz");
    const r = adminOpenWindow();
    if (!r.ok) return error(409, r.code, r.message);
    writeAudit(session.user(), "auction.open", r.auction.id, null, {
      kind: r.auction.kind,
      season: r.auction.season,
      reason: parsed.data.reason,
    });
    return r.auction;
  }),
  handle(contract.adminCloseTransferWindow, ({ body }) => {
    if (session.user()?.role !== "admin") return error(403, "forbidden", "Yetkin yok");
    const parsed = contract.adminCloseTransferWindow.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Gerekçe geçersiz");
    const r = adminCloseWindow();
    if (!r.ok) return error(409, r.code, r.message);
    writeAudit(session.user(), "auction.close", r.auction.id, null, {
      kind: r.auction.kind,
      season: r.auction.season,
      reason: parsed.data.reason,
      early: true,
    });
    return r.auction;
  }),
  handle(contract.adminResetLeague, ({ body }) => {
    if (session.user()?.role !== "admin") return error(403, "forbidden", "Yetkin yok");
    const parsed = contract.adminResetLeague.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Gerekçe ya da onay geçersiz");
    if (fixtures.some((f) => f.status === "live")) {
      return error(409, "match_live", "Canlı maç bitmeden lig sıfırlanamaz");
    }
    // Mock veriyi silmez (geliştirme ekranları boş kalmasın); sonucu, kaydı ve ara dönemi üretir.
    setMockResetInterim(true);
    const deletedBots = clubs.filter((c) => c.isBot).length;
    const result = { clubs: clubs.length - deletedBots, deletedBots };
    writeAudit(session.user(), "league.reset", null, null, {
      ...result,
      reason: parsed.data.reason,
    });
    return result;
  }),
  handle(contract.adminRestartSeason, ({ body }) => {
    if (session.user()?.role !== "admin") return error(403, "forbidden", "Yetkin yok");
    const parsed = contract.adminRestartSeason.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Tarih ya da gerekçe geçersiz");
    const season = fixtures[0]?.season ?? 0;
    if (parsed.data.season !== season) {
      return error(409, "season_mismatch", "Sezon değişmiş");
    }
    if (fixtures.some((f) => f.status === "live")) {
      return error(409, "match_live", "Canlı maç bitmeden lig yeniden başlatılamaz");
    }
    const divs = parsed.data.divisions;
    const problem = divs ? divisionMapProblem(divs, nextSeasonClubIds()) : null;
    if (problem) return error(400, "invalid_divisions", problem);
    setMockDivisions(divs ?? null);
    restartSeason(parsed.data.startsOn);
    writeAudit(session.user(), "season.restart", String(season), null, {
      startsOn: parsed.data.startsOn,
      fixtureCount: fixtures.length,
      reason: parsed.data.reason,
    });
    return { season, fixtureCount: fixtures.length };
  }),
  handle(contract.adminJoiningClubs, () => {
    if (session.user()?.role !== "admin") return error(403, "forbidden", "Yetkin yok");
    return mockJoiningClubs();
  }),
  handle(contract.adminAdmitJoiningClubs, ({ body }) => {
    if (session.user()?.role !== "admin") return error(403, "forbidden", "Yetkin yok");
    const parsed = contract.adminAdmitJoiningClubs.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Gerekçe geçersiz");
    const status = mockJoiningClubs();
    if (status.season === null || parsed.data.season !== status.season) {
      return error(409, "season_mismatch", "Sezon değişmiş");
    }
    if (status.clubs.length === 0)
      return error(409, "no_joining_clubs", "Sırada bekleyen kulüp yok");
    if (status.started && !status.midSeason) {
      return error(409, "season_started", "Ligin kalan maçı yok; bekleyenler yeni sezonda girer");
    }
    // Mock'ta fikstür değişmez: kulüpler yalnızca bu sezonun kulübü sayılır.
    for (const c of clubs) if (status.clubs.some((j) => j.id === c.id)) delete c.joinsSeason;
    const midSeason = status.midSeason ?? null;
    const result = {
      season: status.season,
      fixtureCount:
        midSeason?.added ??
        fixtures.filter((f) => !f.competition || f.competition === "league").length,
      joined: status.clubs.length,
      midSeason,
    };
    writeAudit(session.user(), "season.admitJoining", String(status.season), null, {
      clubs: status.clubs.map((c) => c.name),
      joined: result.joined,
      fixtureCount: result.fixtureCount,
      ...(midSeason ? { midSeason } : {}),
      reason: parsed.data.reason,
    });
    return result;
  }),
  handle(contract.adminSeasonReschedulePreview, () => {
    if (session.user()?.role !== "admin") return error(403, "forbidden", "Yetkin yok");
    const preview = mockReschedulePreview();
    if (!preview) return error(409, "nothing_to_move", "Ligin taşınacak maçı yok");
    return preview;
  }),
  handle(contract.adminSeasonReschedule, ({ body }) => {
    if (session.user()?.role !== "admin") return error(403, "forbidden", "Yetkin yok");
    const parsed = contract.adminSeasonReschedule.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Gerekçe geçersiz");
    const preview = mockReschedulePreview();
    if (!preview || preview.movedMatchdays === 0) {
      return error(409, "nothing_to_move", "Kalan maçlar zaten bugünkü takvimde");
    }
    if (parsed.data.season !== preview.season)
      return error(409, "season_mismatch", "Sezon değişmiş");
    // Mock'ta tarihler değişmez: taşındı diye işaretlenir.
    mockRescheduled = true;
    writeAudit(session.user(), "season.reschedule", String(preview.season), null, {
      ...preview,
      reason: parsed.data.reason,
    });
    return preview;
  }),
  handle(contract.adminUpdatePlayer, ({ params, body }) => {
    if (session.user()?.role !== "admin") return error(403, "forbidden", "Yetkin yok");
    const parsed = contract.adminUpdatePlayer.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Değerler ya da gerekçe geçersiz");
    const r = updatePlayer(params.playerId!, parsed.data.changes);
    if (!r.ok) return error(r.status, r.code, r.message);
    writeAudit(session.user(), "player.update", r.player.id, r.before, {
      ...r.after,
      player: `${r.player.firstName} ${r.player.lastName}`,
      reason: parsed.data.reason,
    });
    return r.player;
  }),
  handle(contract.adminUpdateClub, ({ params, body }) => {
    if (session.user()?.role !== "admin") return error(403, "forbidden", "Yetkin yok");
    const parsed = contract.adminUpdateClub.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Değerler ya da gerekçe geçersiz");
    const r = updateClub(params.clubId!, parsed.data.changes);
    if (!r.ok) return error(r.status, r.code, r.message);
    writeAudit(session.user(), "club.update", r.club.id, r.before, {
      ...r.after,
      reason: parsed.data.reason,
    });
    return r.club;
  }),
  handle(contract.adminAdjustClubBudget, ({ params, body }) => {
    const admin = session.user();
    if (admin?.role !== "admin") return error(403, "forbidden", "Yetkin yok");
    const parsed = contract.adminAdjustClubBudget.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Tutar ya da gerekçe geçersiz");
    const club = clubs.find((c) => c.id === params.clubId);
    if (!club) return error(404, "not_found", "Kulüp bulunamadı");
    const r = adjustBudget(club.id, parsed.data.amount, parsed.data.reason);
    writeAudit(
      admin,
      "club.budget",
      club.id,
      { budget: r.before },
      {
        budget: r.after,
        amount: parsed.data.amount,
        club: club.name,
        reason: parsed.data.reason,
      },
    );
    return financeSummary(club.id);
  }),
  handle(contract.adminReleaseClub, ({ params, body }) => {
    const admin = session.user();
    if (admin?.role !== "admin") return error(403, "forbidden", "Yetkin yok");
    const parsed = contract.adminReleaseClub.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Gerekçe 5–200 karakter olmalı");
    const open = auctionState(null).auction?.status === "open";
    const r = releaseClub(params.clubId!, open);
    if (!r.ok) return error(r.status, r.code, r.message);
    // Menajer kulüpten çıkar, hesabı kalır.
    for (const [email, a] of accounts) {
      if (a.user.clubId === r.club.id)
        accounts.set(email, { ...a, user: { ...a.user, clubId: null } });
    }
    writeAudit(admin, "club.release", r.club.id, r.before, { reason: parsed.data.reason });
    return withDivision(r.club);
  }),
  handle(contract.adminKickVoiceParticipant, ({ params, body }) => {
    const admin = session.user();
    if (admin?.role !== "admin") return error(403, "forbidden", "Yetkin yok");
    const parsed = contract.adminKickVoiceParticipant.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Gerekçe 5–200 karakter olmalı");
    const r = kickFromVoice(
      seasonFixtures(),
      admin,
      params.roomId!,
      parsed.data.userId,
      voiceRules(),
    );
    if (!r.ok) return error(r.status, r.code, r.message);
    writeAudit(admin, "voice.kick", params.roomId!, null, {
      userId: parsed.data.userId,
      name: r.name,
      reason: parsed.data.reason,
      minutes: voiceRules().kickMinutes,
    });
    return { ok: true as const };
  }),
  handle(contract.adminStopVoiceShare, ({ params, body }) => {
    const admin = session.user();
    if (admin?.role !== "admin") return error(403, "forbidden", "Yetkin yok");
    const parsed = contract.adminStopVoiceShare.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Gerekçe 5–200 karakter olmalı");
    const r = stopVoiceShare(
      seasonFixtures(),
      admin,
      params.roomId!,
      parsed.data.userId,
      voiceRules(),
    );
    if (!r.ok) return error(r.status, r.code, r.message);
    writeAudit(admin, "voice.stopShare", params.roomId!, null, {
      userId: parsed.data.userId,
      name: r.name,
      reason: parsed.data.reason,
    });
    return { ok: true as const };
  }),
  handle(contract.adminCreateBotClub, ({ body }) => {
    if (session.user()?.role !== "admin") return error(403, "forbidden", "Yetkin yok");
    const parsed = contract.adminCreateBotClub.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Kulüp bilgileri geçersiz");
    const r = createBotClub(
      parsed.data,
      numSetting(botStrengthSettingKey(parsed.data.strength)),
      numSetting("league.maxClubs"),
    );
    if (!r.ok) return error(r.status, r.code, r.message);
    const { club, strength, startingElevenAbility, joinsSeason } = r.created;
    writeAudit(session.user(), "club.create", club.id, null, {
      name: club.name,
      shortName: club.shortName,
      strength,
      startingElevenAbility,
      joinsSeason,
    });
    return r.created;
  }),
  handle(contract.adminDeleteClub, ({ params, body }) => {
    const admin = session.user();
    if (admin?.role !== "admin") return error(403, "forbidden", "Yetkin yok");
    const parsed = contract.adminDeleteClub.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Gerekçe 5–200 karakter olmalı");
    const reserved = [...invites.values()].some(
      (i) => i.club?.id === params.clubId && !i.used && Date.parse(i.expiresAt) > Date.now(),
    );
    const r = deleteClub(params.clubId!, parsed.data.reason, reserved);
    if (!r.ok) return error(r.status, r.code, r.message);
    writeAudit(admin, "club.delete", r.value.club.id, null, {
      club: r.value.club.name,
      reason: parsed.data.reason,
    });
    return r.value;
  }),
  handle(contract.adminListTrashedClubs, () =>
    session.user()?.role === "admin" ? listTrashedClubs() : error(403, "forbidden", "Yetkin yok"),
  ),
  handle(contract.adminRestoreClub, ({ params, body }) => {
    const admin = session.user();
    if (admin?.role !== "admin") return error(403, "forbidden", "Yetkin yok");
    const parsed = contract.adminRestoreClub.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Gerekçe 5–200 karakter olmalı");
    const r = restoreClub(params.clubId!, numSetting("league.maxClubs"));
    if (!r.ok) return error(r.status, r.code, r.message);
    writeAudit(admin, "club.restore", r.value.id, null, {
      club: r.value.name,
      reason: parsed.data.reason,
    });
    return withDivision(r.value);
  }),
  handle(contract.createBugReport, ({ body }) => {
    const user = session.user();
    if (!user) return error(401, "unauthorized", "Giriş yapmalısın");
    const parsed = contract.createBugReport.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Bildirim geçersiz");
    const fixture = fixturesWithScores().find((f) => f.id === parsed.data.fixtureId);
    if (!fixture) return error(404, "not_found", "Maç bulunamadı");
    const name = (id: string) => clubs.find((c) => c.id === id)?.name ?? "?";
    addBugReport(
      parsed.data,
      user.displayName,
      `${name(fixture.homeClubId)} – ${name(fixture.awayClubId)}`,
    );
    return { ok: true as const };
  }),
  handle(contract.adminListBugReports, () => {
    if (session.user()?.role !== "admin") return error(403, "forbidden", "Yetkin yok");
    return listBugReports();
  }),
  handle(contract.adminSetBugReportDone, ({ params, body }) => {
    const admin = session.user();
    if (admin?.role !== "admin") return error(403, "forbidden", "Yetkin yok");
    const done = (body as { done: boolean }).done;
    const report = setBugReportDone(params.reportId!, done);
    if (!report) return error(404, "not_found", "Bildirim bulunamadı");
    writeAudit(admin, "bugReport.done", report.id, null, { done });
    return { ok: true as const };
  }),
  handle(contract.adminCreateAnnouncement, ({ body }) => {
    const admin = session.user();
    if (admin?.role !== "admin") return error(403, "forbidden", "Yetkin yok");
    const parsed = contract.adminCreateAnnouncement.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Başlık ya da metin geçersiz");
    const item = addAnnouncement(parsed.data.title, parsed.data.body);
    writeAudit(admin, "news.announce", item.id, null, { title: item.title });
    return item;
  }),
  handle(contract.adminCreateGroupInvite, ({ body }) => {
    const admin = session.user();
    if (admin?.role !== "admin") return error(403, "forbidden", "Yetkin yok");
    const parsed = contract.adminCreateGroupInvite.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Rol geçersiz");
    const token = crypto.randomUUID().replaceAll("-", "");
    const now = Date.now();
    const g: GroupInvite = {
      id: `group-${groupInvites.size + 1}`,
      role: parsed.data.role,
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(now + GROUP_INVITE_TTL_MS).toISOString(),
      joinedCount: 0,
      revoked: false,
    };
    groupInvites.set(token, g);
    writeAudit(admin, "group_invite.create", g.id, null, { role: g.role, expiresAt: g.expiresAt });
    return { ...g, token };
  }),
  handle(contract.adminListGroupInvites, () =>
    session.user()?.role === "admin"
      ? [...groupInvites.values()]
          .filter(activeGroupInvite)
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      : error(403, "forbidden", "Yetkin yok"),
  ),
  handle(contract.adminRevokeGroupInvite, ({ params }) => {
    const admin = session.user();
    if (admin?.role !== "admin") return error(403, "forbidden", "Yetkin yok");
    const g = [...groupInvites.values()].find((x) => x.id === params.inviteId);
    if (!g) return error(404, "not_found", "Bağlantı bulunamadı");
    if (!g.revoked) {
      g.revoked = true;
      writeAudit(admin, "group_invite.revoke", g.id, null, { joinedCount: g.joinedCount });
    }
    return g;
  }),
  handle(contract.adminGetCommentator, () =>
    session.user()?.role === "admin" ? commentatorState() : error(403, "forbidden", "Yetkin yok"),
  ),
  handle(contract.adminUpdateCommentator, ({ body }) => {
    if (session.user()?.role !== "admin") return error(403, "forbidden", "Yetkin yok");
    const parsed = contract.adminUpdateCommentator.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Değerler ya da gerekçe geçersiz");
    const r = updateCommentator(parsed.data.settings);
    if (!r.ok) return error(r.status, r.code, r.message);
    writeAudit(session.user(), "commentator.update", "spiker", r.before, {
      ...r.after,
      reason: parsed.data.reason,
    });
    return commentatorState();
  }),

  handle(contract.adminListMatchFixing, () => {
    if (session.user()?.role !== "admin") return error(403, "forbidden", "Yetkin yok");
    return mockMatchFixingCases(session.user());
  }),

  handle(contract.adminGetMatchFixing, ({ params }) => {
    if (session.user()?.role !== "admin") return error(403, "forbidden", "Yetkin yok");
    return (
      mockMatchFixingDetail(params.fixtureId ?? "", session.user()) ??
      error(404, "not_found", "Şüpheli maç bulunamadı")
    );
  }),

  handle(contract.adminPenalizeMatchFixing, ({ params, body }) => {
    if (session.user()?.role !== "admin") return error(403, "forbidden", "Yetkin yok");
    const parsed = contract.adminPenalizeMatchFixing.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Geçersiz istek");
    const r = mockPenalize(params.fixtureId ?? "", parsed.data, session.user());
    return r.ok ? r.value : error(r.status, r.code, r.message);
  }),

  handle(contract.adminClearMatchFixing, ({ params, body }) => {
    if (session.user()?.role !== "admin") return error(403, "forbidden", "Yetkin yok");
    const parsed = contract.adminClearMatchFixing.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Geçersiz istek");
    const r = mockClear(params.fixtureId ?? "", parsed.data, session.user());
    return r.ok ? r.value : error(r.status, r.code, r.message);
  }),

  handle(contract.adminSimulateMatchFixing, ({ params }) => {
    if (session.user()?.role !== "admin") return error(403, "forbidden", "Yetkin yok");
    const r = mockSimulate(params.fixtureId ?? "", session.user());
    return r.ok ? r.value : error(r.status, r.code, r.message);
  }),

  handle(contract.adminDecideMatchFixingClaim, ({ params, body }) => {
    if (session.user()?.role !== "admin") return error(403, "forbidden", "Yetkin yok");
    const parsed = contract.adminDecideMatchFixingClaim.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Geçersiz istek");
    const r = mockDecideClaim(params.claimId ?? "", parsed.data, session.user());
    return r.ok ? r.value : error(r.status, r.code, r.message);
  }),

  handle(contract.getMyMatchFixingClaims, () => mockMyClaims(session.user())),

  handle(contract.createMatchFixingClaim, ({ params, body }) => {
    const user = session.user();
    if (!user) return error(401, "unauthorized", "Giriş yap");
    const parsed = contract.createMatchFixingClaim.body.safeParse(body);
    if (!parsed.success) return error(400, "bad_request", "Geçersiz istek");
    const r = mockCreateClaim(params.fixtureId ?? "", parsed.data.reason, user);
    return r.ok ? r.value : error(r.status, r.code, r.message);
  }),

  ...liveHandlers(() => session.user()),
];
