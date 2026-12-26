import { meetingPoint } from "./meeting";
import { deliverySkill, runSkill, staysBack } from "./pass-options";
import { openLane, supportDistance, throughDistance } from "./space-run";
import type { ConditionSample, PositionFrame, Side, TeamInstructions } from "@kagz/shared";
import { nextGroundPass, passRhythm } from "./pass-rhythm";
import { tiredness } from "./condition";
import type { RoleBias } from "./model";
import { defensiveWidth, styledBias, type PersonalStyle } from "./play-style";
import {
  BALL_SPEED,
  GOAL_POST_HALF,
  PITCH_L,
  PITCH_W,
  type BallPhase,
  type BrawlSpot,
  type BeatenSpot,
  type CloseDown,
  type MarkDuty,
  type DuelSpot,
  type Keyframe,
} from "./positions";
import { hashUnit4 } from "./rng";
import { attackX, attackY, defendX, defendY } from "./shape";
import { blockDepth } from "./counters";
import { counterIntent } from "./identity";
import type { TeamShape, TeamState } from "./team";
import type { EnginePlayer } from "./types";
import { zoneKey } from "./zones";

/**
 * Gerçekçi oyuncu hareketi (Faz 1). Yalnızca görsel: skoru ve olayları ETKİLEMEZ.
 *
 * Maç bittikten sonra topun izinden (`Keyframe`) yarım saniyelik adımlarla 22 oyuncunun ve topun
 * hareketi hesaplanır. Her oyuncu her adımda bir hedefe doğru koşar; ışınlanma yoktur:
 * - azami hız oyuncunun hız özelliğinden (≈5–9 m/s), ivme çeviklikten gelir; yorgunluk yavaşlatır,
 *   top ayaktayken dribling ne kadar iyiyse o kadar az yavaşlanır;
 * - topu taşıyan topla ilerler; pası alacak oyuncu pastan önce boşa koşar, top alıcının
 *   yetişebileceği yere iner; vuran oyuncu topa yetişmediyse vuruş kısa bir süre bekler;
 * - topa en yakın savunmacı (yoğun preste iki kişi) baskıya çıkar, diğerleri takım şeklinde durur
 *   (`shape.ts`, motorun kullandığı formülün aynısı); hücumcular son savunmacının gerisinde kalır;
 * - ölü topta oyuncular sıradaki duran topa dizilir (santra, korner, penaltı, serbest vuruşta
 *   9,15 m, kale vuruşu, taç; uzun taçta ceza sahası korner gibi dolar) ve top yerine taşınır;
 *   kornerden ve uzun taçtan top havadayken diziliş korunur;
 * - oyuna giren yedek kenar çizgisinden koşarak girer, kırmızı kart gören kenara yürür.
 * Top vuruşlarda belirtilen ortalama hızla uçar (geç kalırsa en fazla 1,5 katı) ve uçarken yavaşlar
 * (yerden pas en çok, şut en az); ayaktayken onunla gider. Alıcıya yetişemediği yere inmez: inişte
 * alıcının hızlanarak koşabileceği yol hesaba katılır. Alıcı yine de geç kalırsa top aynı yönde
 * yuvarlanmaya devam eder ve sürtünmeyle durur (geri dönmez); alıcı topa koşar.
 *
 * Koordinatlar içeride metre (x 0–105, y 0–68), çıktıda desimetre tamsayı.
 */

const L = PITCH_L / 10;
const W = PITCH_W / 10;
const SIDES = ["home", "away"] as const;

/** Hız ve ivme: özellik 1–20 → m/s, m/s². */
const SPEED_MIN = 5.2;
const SPEED_RANGE = 3.8;
const ACCEL_MIN = 2.5;
const ACCEL_RANGE = 3.5;
/** Top ayaktayken hız çarpanı: dribling 1 → 0,7, dribling 20 → 0,95. */
const CARRY_MIN = 0.7;
const CARRY_RANGE = 0.25;
/** Yorgunluk hızı en fazla bu oranda düşürür. */
const FATIGUE_SLOW = 0.3;
/** Hedefe yaklaşırken yavaşlama süresi (s). */
const ARRIVE = 0.5;
const INV_ARRIVE = 1 / ARRIVE;
/** Oyuncu topa bu kadar yaklaşınca top ayağına gelir (m). */
const CONTROL = 1.5;
/** Başıboş top (sahibi değişen, vuruşsuz) hızı (m/s). */
const LOOSE_SPEED = 12;
/** Top kapmada top yeni sahibine doğru en az bu kadar seker (m). */
const LOOSE_ROLL = 3;
/** Top kapmada yeni sahibin topa yetişmesi için sıradaki aksiyondan sonra tanınan pay (s). */
const LOOSE_WAIT = 1;
/**
 * Uçuştan sonra kimsenin ayağına gelmeyen topun yavaşlaması (m/s²): alıcının karşıladığı bölgede
 * çabuk durur (yerden pas ≈ 8 m/s varır, ≈ 3 m sonra durur).
 */
const FRICTION = 10;
/**
 * Yuvarlanan topu karşılama: topun önündeki (top ona doğru gelen) oyuncu topa CONTROL +
 * CATCH_PER_SPEED × topun hızı (m) kadar yaklaşınca alır, hızlı gelen topa bir adım çıkar. Topun
 * arkasında kalan oyuncu ona CONTROL kadar yetişmelidir (top geri sekmesin).
 */
const CATCH_PER_SPEED = 0.25;
/** Topun sahibi yuvarlanan topun önüne koşar: topa varış süresinin bu katı kadar ilerisine. */
const LEAD = 0.6;
/** Topu alan oyuncunun ilk dokunuşu: top geldiği yönde bu kadar öne alınır (m). */
const FIRST_TOUCH = 1.5;
/**
 * Uçuşta yavaşlama: yol `f + EASE·f·(1 − f)` ile ilerler; top ortalama hızın (1 + EASE) katıyla
 * çıkar, (1 − EASE) katıyla varır. Yerden pas en çok, havadan top ve orta daha az, şut en az.
 */
const EASE_PASS = 0.5;
const EASE_AIR = 0.25;
const EASE_SHOT = 0.15;
const EASE_LOOSE = 0.3;
/** Çıkış hızı sınırı (m/s): geç kalan pas hızlanırken bile bundan hızlı çıkmaz (şutta daha yüksek). */
const MAX_LAUNCH = 32;
const MAX_LAUNCH_SHOT = 45;
/** Alıcının yetişme tahmini payı: koşabileceği yolun bu oranı + kontrol mesafesi. */
const REACH_MARGIN = 0.9;
/** Ayağa pasta top, alıcının yetişebileceği yere en fazla bu kadar kayar (m). */
const RECEIVE_SHIFT = 60;
/** Kaçan pasta (taca çıkacak top; `Keyframe.stray`) iniş yerinin alıcıya doğru en fazla kayması (m). */
const STRAY_SHIFT = 2;
/** Bloktan korner için auta seken topun süresi en az bu kadar (s) ve hızı en çok bu kadar (m/s). */
const BLOCK_OUT_MIN = 0.4;
const BLOCK_OUT_MAX = 24;
/**
 * Kesilen pasta kesenin topa yetişmesi için uçuştan (ve sıradaki aksiyonuna kadar geçen süreden)
 * sonra tanınan pay (s): vuruş, vuran topa yetişene kadar en çok `KICK_WAIT` bekler. Pay büyüdükçe
 * top motorun noktasında kalır ama kesen ona yetişemeden oynanır (30 maç; pay 0,5 / 1 / 2 sn: top
 * kesene 3 m'den yakın gelmeden oynanan kesme %2,1 / %2,8 / %6,0; kesmeden sonra ekrandaki topun
 * motorun topundan >15 m uzak olduğu karar %12 / %9 / %7).
 */
const CUT_WAIT = 1;
/** Vuran oyuncu topa yetişene kadar vuruş en fazla bu kadar bekler (s). */
const KICK_WAIT = 2.5;
/** Arkasından şut gelen pas, vuruştan en çok bu kadar (s) önce alıcıya ulaşır (bir iki dokunuş). */
const SHOT_SETTLE = 0.6;
/** Vuruştan önce top, motorun vuruş noktasından bu kadar (m) uzaksa oraya taşınır. */
const KICK_SPOT = 2;
/** Pasın varışından bu kadar (s) içinde alıcı başka yere taşınıyorsa top doğrudan oraya gider. */
const MERGE_CARRY = 0.5;
/** Top vuruş hızının en fazla bu katıyla uçar (varışa yetişmek için hızlanırken). */
const MAX_STRETCH = 1.5;
/** Top çizgiyi en fazla bu kadar geçebilir (m): auta giden şut kalenin arkasında durur. */
const BALL_MARGIN = 2;
/** Çizgiden çıkan top yerine taşınmadan önce dışarıda bu kadar kalır (s). */
const OUT_REST = 2;
/** Duran toptan pas (serbest vuruş, taç, aut): alacak arkadaş topun gideceği yere önceden geçer. */
const SET_DELIVERY: ReadonlySet<BallPhase> = new Set(["freeKick", "throwIn", "goalKick"]);
/**
 * Kornerde ve uzun taçta topa vuracak oyuncu, topun geleceği yerin `back` m gerisinde bekler ve
 * vuruşa `before` sn kala oraya koşar.
 */
const HEADER_RUN = { back: 6, before: 0.5 } as const;
/** Ölü topta oyuncular sıradaki duran topa en fazla bu kadar önceden dizilmeye başlar (s). */
const SET_LOOKAHEAD = 30;
/**
 * Golden sonra santraya dizilme daha geç başlar: gol sevinci 30–50 sn sürer, top en az ~10 sn
 * ağlarda kalır (santra kaydı 30 sn sonraysa top hemen ağlardan çıkmasın).
 */
const KICKOFF_LOOKAHEAD = 20;
/** Duran topta top yerine bu hızla taşınır (m/s). */
const FETCH_SPEED = 8;
/**
 * Gol sevinci (yalnızca görsel): golü atan, golden `CELEBRATE` sn boyunca kale tarafındaki köşe
 * bayrağına koşar; ona `CELEBRATE_JOIN` m içindeki en çok `CELEBRATE_MAX` takım arkadaşı yanına
 * koşup çevresinde toplanır. Yenen takım santra yerlerine ağır ağır yürür, kalecisi topu ağdan
 * almaya gider. Sevinç bitince herkes santra yerine yürür ve santradan `KICKOFF_EARLY` sn önce
 * yerinde olacak hızla gider (`STROLL`–`WALK`): önceden ~10 sn yürüyüp santraya kadar donuk
 * bekliyorlardı (motor ~80–90 sn ölü zaman tutar).
 */
const CELEBRATE = 22;
const CELEBRATE_JOIN = 35;
const CELEBRATE_MAX = 6;
const CELEBRATE_RING = 1.6;
const CELEBRATE_PACE = 0.85;
const CELEBRATE_JOIN_PACE = 0.75;
const CONCEDE_PACE = 0.3;
const KICKOFF_EARLY = 6;
const STROLL = 0.15;
/** Direğe (ya da bloğa) çarpan top bu ortalama hızla seker (m/s; yavaşlayarak). */
const BOUNCE_SPEED = 9;
/**
 * Kesilen pasta top, pasın gittiği arkadaşa giden yolun bu aralığında kesilir (0 vuran, 1 arkadaş;
 * yalnızca görsel): araya giren yola en yakın noktada, ama pasör ya da arkadaşın dibinde değil.
 */
const CUT_MIN = 0.3;
const CUT_MAX = 1.2;
/** Kesilen pasta arkadaş en az bu kadar uzakta olmalı (m). */
const MIN_CUT_PASS = 6;
/**
 * Kesilen pasın yolu, motorun kesme noktasının en çok bu kadar yanından geçer (m); yakınından
 * geçen yol yoksa top noktanın kendisine atılır. Motor sıradaki kararı o noktaya göre verir: top
 * başka yerde kesilirse ekranda yanlış yerde görünür (motor 0.46.0'da pas arasından sonraki
 * kararların %60–85'inde top >15 m uzaktaydı).
 */
const CUT_NEAR = 8;
/** Pası kesecek savunmacı vuruşa bu kadar kala pas yoluna koşmaya başlar (s). */
const CUT_LOOKAHEAD = 2.5;
/**
 * Kesilecek pası isteyen arkadaş (yalnızca görsel): pas yoluna (vurandan motorun kesme noktasına
 * giden doğru; noktanın `short` katından `beyond` m ötesine kadar) en yakın arkadaş, vuruşa `ahead`
 * sn kala yola koşar. Pas ona atılmış, savunmacı önüne geçmiş görünür; yola `near`'dan yakın kimse
 * yoksa kimse koşmaz (boşa atılmış pas).
 */
const CUT_ASK = { ahead: 5, near: 20, short: 0.9, beyond: 25 } as const;
/**
 * İkili mücadeleye (top kapma, faul, çalım) girecek savunmacı olaydan bu kadar önce topa (top henüz
 * mücadele edeceği rakipte değilse o rakibe) koşmaya başlar (s); olaydan sonra en az `DUEL_HOLD`
 * kadar topun yanında kalır. Önceden savunmacı bloğunda kalıyordu: top kapan oyuncu olay anında
 * topa ortalama ~20 m uzakta görünüyordu. 5 → 7 sn (motor 0.41.1): kapma anında medyan ~3,5 → ~2 m.
 */
const DUEL_LOOKAHEAD = 7;
const DUEL_HOLD = 0.5;
/** Mücadeleden sonra savunmacının topun yanında kalabileceği en uzun süre (s). */
const DUEL_HOLD_MAX = 4;
/**
 * Boşa koşu (yalnızca görsel): sıradaki `RUN_CHAIN` pasın alıcıları, vuruşa `RUN_AHEAD` sn kala
 * topun gideceği yere koşmaya başlar (top henüz bir öncekine giderken de) ve vuruştan `RUN_DUE` sn
 * sonra orada olacak hızla koşar (erken başlayan jogla gider). Yoksa alıcı pas çıkarken bile çoğu
 * zaman ~20 m uzakta kalır ve top motorun seçtiği yerden kayar.
 */
const RUN_AHEAD = 8;
const RUN_CHAIN = 3;
const RUN_DUE = 1;
/**
 * Havadan giden topun tepe yüksekliği (m; yalnızca görsel): mesafe × oran, alt ve üst sınırla.
 * Uzun top 2,5–9 m, orta (korner dahil) 1,5–4 m; pas ve şut yerden gider.
 */
const LOFT = { longBall: { per: 0.16, min: 2.5, max: 9 }, cross: { per: 0.1, min: 1.5, max: 4 } };
const loftApex = (speed: number, d: number) => {
  const l =
    speed === BALL_SPEED.longBall ? LOFT.longBall : speed === BALL_SPEED.cross ? LOFT.cross : null;
  return l ? clamp(d * l.per, l.min, l.max) : 0;
};
/** Duran toplarda yürüme / hafif koşu çarpanı. */
const WALK = 0.45;
const JOG = 0.75;
/**
 * Açık oyunda tempo (yalnızca görsel): topla, pasla, presle, markajla ya da kontrayla işi olmayan
 * oyuncu yerine azami hızının bu oranıyla (jog) gider ve yerine `CRUISE_ARRIVE` sn'de yavaşlayarak
 * varır. Topa `PACE_BALL_FAR` m'den yaklaştıkça hızlanır, `PACE_BALL_NEAR` m'de tam hız; yerinden
 * `PACE_GAP_NEAR` m'den uzak düştükçe hızlanır, `PACE_GAP_FAR` m'de kendi kalesine doğru
 * `RECOVER_PACE` (geri koşu), ileri `ADVANCE_PACE`.
 */
const CRUISE_PACE = 0.5;
const RECOVER_PACE = 0.9;
/** Yerinden uzak düşen oyuncunun ileri çıkışı (kendi kalesinden uzağa) bundan hızlı olmaz. */
const ADVANCE_PACE = 0.65;
const CRUISE_ARRIVE = 1.5;
const INV_CRUISE_ARRIVE = 1 / CRUISE_ARRIVE;
const PACE_BALL_NEAR = 12;
const PACE_BALL_FAR = 25;
const PACE_GAP_NEAR = 5;
const PACE_GAP_FAR = 15;

// --- Taktik ekranda seçilir (yalnızca görsel; GAME_DESIGN › Maç izleme kuralları) ---
// Motorun yerleşimi (`shape.ts`) talimatlarla birkaç metre kayar; ekranda bu fark aynı yönde
// büyütülür ki izleyen rakibin ne oynadığını görsün. Koordinatlar takıma göreli (x: 0 kendi kalesi).
/** Savunma hattı, her basamakta: savunurken bütün blok, hücumda arka hat bu kadar ileri / geri. */
const LOOK_LINE_DEFEND = 0.04;
const LOOK_LINE_ATTACK = 0.03;
/** Anlayış, her basamakta: takım bu kadar ileri (hücumcu) / geri (defansif). */
const LOOK_MENTALITY = 0.03;
/** Kayma, top kendi kalemize bu kadar yaklaşınca biter (hat topun gerisinde kalsın). */
const LOOK_FADE_FROM = 0.5;
const LOOK_FADE_TO = 0.15;
/** Geri kayma oyuncuyu kalesine bundan (göreli x) daha fazla yaklaştırmaz. */
const LOOK_MIN_X = 0.08;
/** Arka hat ve öndekiler: dizilimde x'i bundan küçük / büyük yuvalar. */
const BACK_LINE_X = 0.25;
const FORWARD_X = 0.45;
/** Kontra: top kendi yarımızda ya da orta sahada kazanılınca öndekiler bu süre (sn) ileri koşar. */
const COUNTER_SECONDS = 6;
const COUNTER_FROM_X = 0.6;
/**
 * Kontra koşusu ("Top kazanınca" talimatına göre): hemen ileri (öndekiler depar atar) / dengeli /
 * topu tut.
 */
const COUNTER_RUN = { direct: 0.15, balanced: 0.05, hold: 0 } as const;
/**
 * Kontracı takım (0.59.0; `identity.ts` › `counterIntent`, niyet tamken): koşu bu kadar daha uzun ve
 * sürer, `COUNTER_RUNNERS` kişi birden koşar (öndekiler, yetmezse en ilerideki orta sahalar).
 */
const COUNTER_RUN_INTENT = 0.12;
const COUNTER_SECONDS_INTENT = 2;
const COUNTER_RUNNERS = 4;
/**
 * Kontracı takım topsuzken en hızlı `OUTLETS` hücumcusunu ileride bırakır: orta çizginin hemen
 * gerisinde (`OUTLET_X`), stoperlerin yanındaki boşlukta (`OUTLET_Y`, ortadan uzaklık) beklerler.
 */
const OUTLETS = 2;
const OUTLET_X = 0.49;
const OUTLET_Y = 0.14;
/** Geride bekleyen blok daha dar ve kısadır (`blockDepth` 1 iken boy ve en çarpanından düşülen). */
const DEEP_SQUEEZE = { length: 0.06, width: 0.1 } as const;
/** Genişlik talimatı ekranda, her basamakta: hücum eni bu kadar daha açılır / daralır. */
const LOOK_WIDTH = 0.05;
/**
 * Savunma eni ekranda (0.60.0), etkin savunma genişliğinin her basamağında (`play-style.ts` ›
 * `defensiveWidth`): önceden dar ya da geniş savunan takım ekranda aynı ende duruyordu.
 */
const LOOK_DEFEND_WIDTH = 0.045;
/**
 * "Top kaybedince" ekranda (0.60.0): top açık oyunda el değiştirdikten sonra bu kadar sn hemen basan
 * takımın en yakın iki oyuncusu `LOSS_REACH` m'den topa koşar; yerine dönen takımda kimse topa
 * çıkmaz, topun önünde kalanlar yerlerine depar atar.
 */
const LOSS_SECONDS = 5;
const LOSS_REACH = 30;
/** Serbest dolaşan oyuncu hücumda topa bu oranda yaklaşır (yalnızca görsel; 0.60.0). */
const ROAM_SHARE = 0.35;
/**
 * Pas stili: kısa oynayan takımın orta sahası topa yaklaşıp üçgen kurar, uzun oynayanınki uzaklaşır
 * (her basamakta topa olan uzaklığın payı; top `SUPPORT_REACH` m içindeyken).
 */
const SUPPORT_SHARE = 0.12;
const SUPPORT_REACH = 32;
/**
 * Adam adama markaj: savunan her saha oyuncusu yerine en yakın rakibi tutar (bir rakibe bir
 * markajcı), adamının kale tarafında bu kadar (m) yakınında durur. Adamı yerinden `MARK_REACH`
 * m'den uzaksa alanında kalır.
 */
const MARK_GAP = 1.5;
const MARK_REACH = 30;
/** Yakın markajdaki oyuncu, adamını kendi bakışından bu boya (göreli x) kadar izler (0.60.0). */
const DUTY_MAX_X = 0.62;
/**
 * Kompakt blok (yalnızca görsel): savunan takımın saha oyuncuları arka hattına doğru bu oranda
 * sıkışır (pres her basamakta `COMPACT_PRESS` kadar açar: önde baskı yapan takım daha uzun durur),
 * enine de ortalarına doğru `COMPACT_WIDTH` oranında daralır. Top rakip yarıda ilerledikçe
 * (`SQUEEZE_FROM` → `SQUEEZE_TO`, göreli x) sıkışma noktası arka hattan bloğun ortasına doğru
 * `COMPACT_SQUEEZE` kadar çıkar: savunma öne gelir, forvetler fazla düşmez. Gerçek maçta savunan
 * blok ~30–38 m boyunda, ~35–42 m enindedir.
 */
const COMPACT_LENGTH = 0.72;
const COMPACT_PRESS = 0.04;
const COMPACT_WIDTH = 0.85;
const COMPACT_SQUEEZE = 0.5;
const SQUEEZE_FROM = 0.4;
const SQUEEZE_TO = 0.7;
/**
 * Baskı: topa en yakın saha oyuncusu top `PRESS_REACH` m içindeyse basar (pres her basamakta
 * `PRESS_REACH_STEP` m uzatır / kısaltır); daha uzaktaysa bloğunda kalır, rakip stoperler topu kendi
 * yarısında rahat dolaştırır. Pres `PRESS_SPRINT` ve üstündeyse topa depar atar, altında topa
 * yaklaştıkça hızlanır (`move` › tempo).
 */
const PRESS_REACH = 20;
const PRESS_REACH_STEP = 5;
const PRESS_SPRINT = 4;
/**
 * Yoğun pres yoksa topa en yakın ikinci oyuncu basmaz, topla kendi kalesi arasında `COVER_DIST` m
 * geride pas yolunu kapatır; topun peşinden koşmaz, jogla kayar. Top kendi bakışından
 * `COVER_MAX_X`'ten ilerideyse (rakip kendi yarısında) kapatan yok.
 */
const COVER_DIST = 7;
const COVER_MAX_X = 0.6;
/**
 * Karşılama (0.58.0, yalnızca görsel): pres 3'ün altındayken topa çıkan oyuncu dibine girmez, topla
 * kalesi arasında basamak başına `STAND_OFF` m mesafe bırakıp geri çekilir. Kendi ceza sahasının
 * önünde (`BOX_PRESS`: göreli x ve orta koridor) her takım topa çıkar, ikinci oyuncu da yakından
 * örter: orada boş bırakılan oyuncu vurur.
 */
const STAND_OFF = 1.6;
const BOX_PRESS = { x: 0.19, y: 0.3, gap: 1, cover: 3.5 } as const;
/**
 * Şut yerine çıkış (`CloseDown`): top gelmeden `ahead` sn önce en yakın savunmacı oraya koşar, topla
 * kalesi arasında durur; ikinci en yakın `cover` m geride örter. Vuruştan sonra `hold` sn kalırlar.
 */
const CLOSE = { ahead: 3.2, hold: 0.8, cover: 3 } as const;
/**
 * Geçilen savunmacı (`BeatenSpot`): `stumble` sn dengesini toplar (`pace` hız payı), sonra `chase`
 * sn topun arkasından kovalar. O sırada basan ve örten seçiminde sayılmaz: arkasındaki boşluk görünür.
 */
const BEATEN = { stumble: 1.4, pace: 0.3, chase: 2.6 } as const;
/**
 * Topsuz koşular (yalnızca görsel; Halit notu, 2026-12-08). Ver-kaç: rakip yarıya yakın pas veren
 * orta saha ya da forvet `GIVE_GO_SECONDS` sn uygun pas koridoruna koşar.
 */
const GIVE_GO_SECONDS = 2.5;
/** Ver-kaç, top (pas anında) bu göreli x'in ötesindeyken ve pası veren bu yuvanın önündeyse. */
const GIVE_GO_FROM = 0.35;
const GIVE_GO_MIN_SLOT_X = 0.3;
/**
 * Bindirme: arkadaşı topu kanatta (`OVERLAP_Y`), hücum yarısında (`OVERLAP_FROM_X`) tutarken o
 * kanadın beki topun `OVERLAP_AHEAD` m önüne koşar: "bindir" talimatında çizgiden, "içeriden"
 * talimatında iç koridordan, "dengeli"de bazen (`OVERLAP_CYCLE` sn'lik dilimlerin yarısında),
 * "yerinde kal"da hiç.
 */
const OVERLAP_FROM_X = 0.45;
const OVERLAP_Y = 0.2;
const OVERLAP_AHEAD = 10;
const OVERLAP_CYCLE = 8;
/** Bek yuvası: kendi yarısında (`x`) ve kanatta (`y`, ortadan uzaklık). */
const FULLBACK_SLOT = { maxX: 0.32, minY: 0.3 } as const;
/** İç koridor (bindirme "içeriden"; göreli y, ortadan uzaklık) ve çizgi (dışarıdan). */
const UNDERLAP_Y = 0.2;
const OVERLAP_LINE_Y = 0.45;
/**
 * Derinlemesine koşu: arkadaşı topu orta alanda (`DEEP_RUN_X`) tutarken forvet, `DEEP_RUN_CYCLE`
 * sn'lik dilimlerin `DEEP_RUN_SHARE`'inde ilk `DEEP_RUN_ACTIVE` kesri boyunca ofsayt çizgisi
 * boyunca çapraz koşar (`DEEP_RUN_SHIFT`, göreli y).
 */
const DEEP_RUN_X = { from: 0.4, to: 0.8 } as const;
const DEEP_RUN_CYCLE = 6;
const DEEP_RUN_SHARE = 0.35;
const DEEP_RUN_ACTIVE = 0.5;
const DEEP_RUN_SHIFT = 0.13;
/** Derinlemesine koşan yuvalar: forvetler ve kanat forvetleri (yuvanın x'i). */
const DEEP_RUN_SLOT_X = 0.5;
/**
 * Kanattan serbest vuruş (yalnızca görsel): top hücum edenin bakışından bu x'in ötesinde ve kale
 * ortasından en az bu kadar yanda (göreli) ise ceza sahası korner gibi dolar.
 */
const WIDE_FK_X = 0.65;
const WIDE_FK_Y = 0.2;
/** Kanattan serbest vuruşta savunma çizgisi (kendi kalesinden göreli x; ~10 m) ve en (göreli y). */
const WIDE_FK_LINE = 0.095;
const WIDE_FK_SPREAD = { from: 0.33, step: 0.068 } as const;

// --- Kavga (görsel; GAME_DESIGN › Derbiler › Kavga) ---
/** Birim çemberde 12 yön (sabit sayılar: `sin`/`cos` platformlar arası birebir aynı değil). */
const DIRS: readonly (readonly [number, number])[] = [
  [1, 0],
  [0.866, 0.5],
  [0.5, 0.866],
  [0, 1],
  [-0.5, 0.866],
  [-0.866, 0.5],
  [-1, 0],
  [-0.866, -0.5],
  [-0.5, -0.866],
  [0, -1],
  [0.5, -0.866],
  [0.866, -0.5],
];
/** −1…1 üçgen dalga (dört işlem ve `floor`). */
const tri = (x: number) => {
  const f = x - Math.floor(x);
  return f < 0.5 ? 4 * f - 1 : 3 - 4 * f;
};
/** Kavgaya karışanların halkası (m): yüz yüze itişirler. */
const BRAWL_INNER = 1.1;
/** Toplananların halkası (m). */
const BRAWL_OUTER = 2.7;
/** Her takımdan kavganın yanına koşan (karışmayan) en yakın saha oyuncusu sayısı. */
const BRAWL_CROWD = 3;
/** İtişmenin genliği (m) ve sıklığı (Hz): ileri geri ve yana. */
const SHOVE_AMP = 0.25;
const SHOVE_HZ = 0.4;
const SWAY_AMP = 0.45;
/**
 * Ölü topta bekleyenin kıpırdanması (yalnızca görsel): hedefinin çevresinde `WANDER_AMP` m, yavaş
 * (`WANDER_HZ`); topa `WANDER_CLEAR` m'den yakın olan (baraj, duran topu kullanan) yerinde kalır.
 */
const WANDER_AMP = 1;
const WANDER_HZ = 0.07;
const WANDER_CLEAR = 12;
const WANDER_CLEAR_KICKOFF = 3;
const SWAY_HZ = 0.17;
/** Tutan pasın yolundan çekilen savunmacı: ne kadar önce (sn), ne kadar yakınsa, nereye (m); `guard`: kaleye yakın. */
const LANE = { ahead: 1.6, near: 2, clear: 2.8, guard: 22 } as const;

export interface MovementInput {
  keyframes: readonly Keyframe[];
  teams: Record<Side, TeamState>;
  insChanges: readonly { t: number; side: Side; ins: TeamInstructions }[];
  subs: readonly { t: number; side: Side; slot: number; player: EnginePlayer }[];
  /** Senaryoda formasyon değişiklikleri (paket 2); yoksa asıl diziliş. */
  shapeChanges?: readonly { t: number; side: Side; shape: TeamShape }[];
  /** Canlı taktikte oyuncu talimatı değişiklikleri (yuvaya göre, o an sahadakilerin). */
  /** Kornerde yerleşim ağırlıkları zaman çizelgesi (bkz. `MatchContext.boxWeights`). */
  boxWeights?: readonly {
    t: number;
    side: Side;
    attack: readonly number[];
    defend: readonly number[];
  }[];
  personalChanges?: readonly {
    t: number;
    side: Side;
    personal: readonly (PersonalStyle | undefined)[];
  }[];
  /** Yakın ve çift markaj görevleri (görsel; bkz. `MarkDuty`). */
  markDuties?: readonly MarkDuty[];
  condition: readonly ConditionSample[];
  /** Kavgalar (görsel; bkz. `BrawlSpot`). Yoksa ya da boşsa kavga yok. */
  brawls?: readonly BrawlSpot[];
  /** İkili mücadeleler (görsel; bkz. `DuelSpot`). Yoksa savunmacı topa ayrıca koşturulmaz. */
  duels?: readonly DuelSpot[];
  /** Geçilen savunmacılar (görsel; bkz. `BeatenSpot`). */
  beaten?: readonly BeatenSpot[];
  /** Şut yerindeki rakibe çıkışlar (görsel; bkz. `CloseDown`). */
  closeDowns?: readonly CloseDown[];
  seedHash: number;
  end: number;
  half: number;
  dt: number;
}

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
/** Vektör uzunluğu (`Math.hypot` yerine: `sqrt` her platformda birebir aynı yuvarlanır). */
const len = (x: number, y: number) => Math.sqrt(x * x + y * y);
const sideIndex = (s: Side) => (s === "home" ? 0 : 1);

interface Flight {
  /** Alıcının ilk kontrol mesafesi (m). */
  touch?: number;
  /** Tek vuruşa (pas, kafa, vole) giden top vurana gelir, yuvarlanmaz. */
  drop?: boolean;
  sx: number;
  sy: number;
  ex: number;
  ey: number;
  t0: number;
  t1: number;
  /** Varışta topu alacak oyuncu (−1: kimse). */
  receiver: number;
  receiverSide: Side;
  /** Duran top için yerine taşınan top: sıradaki kayıt başlarsa hemen yerine konur. */
  fetch?: boolean;
  /** Uçuşta yavaşlama (bkz. `EASE_PASS`); 0 ise sabit hız. */
  ease: number;
  /** Havadan giden topun tepe yüksekliği (m); yoksa top yerden gider. Yükseklik parabol çizer. */
  apex?: number;
  /** Uçuşun başındaki ve sonundaki yükseklik (m; direğe çarpan şut). Yoksa 0. */
  z0?: number;
  z1?: number;
  /** Top varış noktasına (direk) çarpınca yön değiştirip buraya seker. */
  bounce?: { x: number; y: number };
  /** Top çarpmadan hemen önceki örnekte direkte kaydedildi (bkz. `moveBall`). */
  snapped?: boolean;
  /** Sekmenin ortalama hızı (m/s); yoksa `BOUNCE_SPEED`. */
  bounceSpeed?: number;
}

/** Vuruş hızına göre uçuşta yavaşlama (`BALL_SPEED`: pas < orta, uzun top < şut). */
const easeFor = (speed: number) =>
  speed >= BALL_SPEED.shot ? EASE_SHOT : speed > BALL_SPEED.pass ? EASE_AIR : EASE_PASS;

/** Çıkış hızı sınırını aşmayacak yavaşlama: ortalama hız `avg` ile (1 + ease)·avg ≤ sınır. */
const cappedEase = (ease: number, avg: number, limit: number) =>
  avg > 0 ? clamp(limit / avg - 1, 0, ease) : ease;

/** Kale ağzının yarı genişliği (m; 7,32 m'lik kale). */
const POST_HALF = GOAL_POST_HALF;
/** Kaleci gövdesinin ortası kale ortasından yana en çok bu kadar kayar (direğin biraz içi; m). */
const KEEPER_LATERAL = 3.2;
/** Kalecinin çizgiden en az ve en çok uzaklığı (m). */
const KEEPER_MIN_DEPTH = 0.6;
const KEEPER_MAX_DEPTH = 10;
/** Açıortay noktasından öne çıkış: `1 m + KEEPER_DEPTH_PER_M × topa uzaklık` (m). */
const KEEPER_DEPTH_PER_M = 0.085;

/**
 * Kalecinin yeri, kendi kalesine göre metre (x kale çizgisinden, y kenar çizgisinden; kale ortası
 * y = W/2). Gerçek kaleci gibi: topun iki direkle yaptığı açının açıortayında durur; açıortayın
 * kale çizgisini kestiği noktadan topa doğru, top uzaklaştıkça daha öne çıkar (top rakip
 * kalesindeyken ≈ 9,5 m), yaklaştıkça çizgisine döner. Dar açıda (top kenardan kale çizgisine
 * yakın) yakın direğe yapışır; yana direk hizasının dışına çıkmaz. Kornerde kale ortasında, uzak
 * direğe bir adım yakın; penaltıda çizginin ortasında.
 */
export function keeperSpot(
  bx: number,
  by: number,
  phase: BallPhase,
  defending: boolean,
): [number, number] {
  const mid = W / 2;
  if (defending && phase === "penalty") return [0, mid];
  if (defending && (phase === "corner" || phase === "longThrow")) {
    return [1, mid + (by < mid ? 1 : -1)];
  }
  const x = Math.max(0, bx);
  // Açıortay teoremi: açıortay kale çizgisini, direklere uzaklıkların oranında böler.
  const d1 = len(x, by - (mid - POST_HALF));
  const d2 = len(x, by - (mid + POST_HALF));
  const qy = mid - POST_HALF + (2 * POST_HALF * d1) / Math.max(1e-6, d1 + d2);
  const dq = len(x, by - qy);
  const r = clamp(1 + KEEPER_DEPTH_PER_M * dq, KEEPER_MIN_DEPTH, KEEPER_MAX_DEPTH);
  const k = dq > 1e-6 ? r / dq : 0;
  return [
    clamp(x * k, KEEPER_MIN_DEPTH, KEEPER_MAX_DEPTH),
    clamp(qy + (by - qy) * k, mid - KEEPER_LATERAL, mid + KEEPER_LATERAL),
  ];
}

export interface MovementResult {
  frames: PositionFrame[];
  /** `eventTimes` ile aynı sırada, o andaki konumlar. */
  snapshots: PositionFrame[];
}

/**
 * Hareketi hesaplar. `eventTimes` artan sırada olmalı (olay anları); her biri için iki adım
 * arasında ara değerle bir anlık görüntü döner. `recordFrames` kapalıysa (denge simülasyonu,
 * testler) adım adım hareket hesaplanmaz: anlık görüntülerde oyuncular hedef konumlarındadır.
 */
export function simulateMovement(
  input: MovementInput,
  eventTimes: readonly number[],
  recordFrames: boolean,
): MovementResult {
  const { keyframes, teams, seedHash, end, half, dt } = input;
  const N = 22;
  const px = new Float64Array(N);
  const py = new Float64Array(N);
  const vx = new Float64Array(N);
  const vy = new Float64Array(N);
  const prevX = new Float64Array(N);
  const prevY = new Float64Array(N);
  const tx = new Float64Array(N);
  const ty = new Float64Array(N);
  const speed = new Float64Array(N);
  const accel = new Float64Array(N);
  const carry = new Float64Array(N);
  const running = new Float64Array(N),
    delivery = new Float64Array(N);
  const combinationSkill = new Float64Array(N);

  const setPlayer = (idx: number, p: EnginePlayer) => {
    const a = p.attributes;
    running[idx] = runSkill(a);
    delivery[idx] = deliverySkill(a);
    combinationSkill[idx] =
      (2 * a.technical.firstTouch + a.technical.passing + a.mental.decisions) / 4;
    speed[idx] = SPEED_MIN + (SPEED_RANGE * (a.physical.pace - 1)) / 19;
    accel[idx] = ACCEL_MIN + (ACCEL_RANGE * (a.physical.agility - 1)) / 19;
    carry[idx] = CARRY_MIN + (CARRY_RANGE * (a.technical.dribbling - 1)) / 19;
  };
  for (const side of SIDES) {
    teams[side].starters.forEach((p, slot) => setPlayer(sideIndex(side) * 11 + slot, p));
  }

  // Talimatlar zamanla değişir (senaryo taktikleri).
  const ins: Record<Side, TeamInstructions> = {
    home: teams.home.baseIns,
    away: teams.away.baseIns,
  };
  let insPtr = 0;
  let subPtr = 0;
  // Diziliş de zamanla değişir (senaryoda formasyon).
  const shapes: Record<Side, TeamShape> = {
    home: teams.home.baseShape,
    away: teams.away.baseShape,
  };
  const shapeChanges = input.shapeChanges ?? [];
  let shapePtr = 0;
  // Roller oyun tarzı (bek bindirmesi) ve oyuncu talimatlarıyla kayar (motorla aynı: `play-style.ts`);
  // oyuncu talimatı yalnızca o yuvada maça başlayan oyuncu oynarken geçerlidir.
  const subbed = new Uint8Array(22);
  const personal: Record<Side, readonly (PersonalStyle | undefined)[]> = {
    home: teams.home.basePersonal,
    away: teams.away.basePersonal,
  };
  const personalChanges = input.personalChanges ?? [];
  let personalPtr = 0;
  const duties: Record<Side, MarkDuty["pairs"]> = { home: [], away: [] };
  const markDuties = input.markDuties ?? [];
  let dutyPtr = 0;
  const boxTimeline = input.boxWeights ?? [];
  let boxPtr = 0;
  const box: Record<Side, { attack: readonly number[]; defend: readonly number[] } | null> = {
    home: null,
    away: null,
  };
  const styled: Record<Side, RoleBias[]> = { home: [], away: [] };
  const restyle = (side: Side) => {
    const team = teams[side];
    const shape = shapes[side];
    styled[side] = shape.bias.map((b, slot) =>
      slot === 0
        ? b
        : styledBias(
            b,
            shape.slots[slot]!,
            ins[side].fullBackRuns ?? "balanced",
            subbed[sideIndex(side) * 11 + slot] ? undefined : personal[side][slot],
            team.strength,
          ),
    );
  };
  restyle("home");
  restyle("away");

  // --- Top ---
  let bx = L / 2;
  let by = W / 2;
  let holder = -1; // 0–21
  /** Topu ayağında tutan oyuncu (−1: kimse). Top ona ulaşana dek sahibi topa koşar. */
  let controlledBy = -1;
  /** Ver-kaç: son pası veren (−1: yok), pas anı ve yeri (m). */
  let giveGo = -1;
  let firstTouch = FIRST_TOUCH;
  let giveGoAt = -Infinity;
  let giveGoX = 0;
  let giveGoY = 0;
  let returnIndex = -1;
  const orderOf = (i: number) =>
    subbed[i] ? undefined : personal[i < 11 ? "home" : "away"][i % 11];
  const freeToRun = (i: number, side: Side) =>
    i % 11 !== 0 && !staysBack(ins[side], orderOf(i), shapes[side].slots[i % 11]!);
  const lane = (
    idx: number,
    partner: number,
    x: number,
    y: number,
    fromX: number,
    fromY: number,
    range: number,
    through: boolean,
    now: number,
  ) => {
    const others: [number, number, boolean][] = [];
    for (let j = 0; j < N; j++) {
      if (j === idx || j === partner || now >= offAt[j]!) continue;
      const prediction = through ? 0.42 : 0.65;
      others.push([
        px[j]! + vx[j]! * prediction,
        py[j]! + vy[j]! * prediction,
        idx < 11 !== j < 11,
      ]);
    }
    return openLane(
      { x, y, dir: idx < 11 ? 1 : -1, fromX, fromY, range, skill: running[idx]!, through },
      others,
    );
  };
  let possSide: Side = "home";
  let flight: Flight | null = null;
  /** Topun yerden yüksekliği (m; yalnızca uçuşta, `Flight.apex`). */
  let bz = 0;
  /** Uçuştan sonra kimsenin ayağına gelmeyen topun yuvarlanma hızı (m/s). */
  let rvx = 0;
  let rvy = 0;
  /**
   * Topu ayağında tutan (taşımayan) oyuncunun durduğu yer: ilk dokunuştan sonra pası orada bekler
   * (topu önündeki noktaya kovalayıp sürünmesin). `holdFor` hangi oyuncu için geçerli olduğu.
   */
  let holdX = 0;
  let holdY = 0;
  let holdFor = -1;
  let phase: BallPhase = "kickoff";
  let kIdx = 0;
  /** Topun beklenen konumu (sonraki vuruşun çıkış noktası tahmini için). */
  let lastPointX = bx;
  let lastPointY = by;

  const holderIdx = (side: Side, slot: number) => (slot < 0 ? -1 : sideIndex(side) * 11 + slot);

  /**
   * Oyuncunun `T` saniyede (dx, dy) birim yönünde koşabileceği yol (m): o yöndeki şimdiki hızından
   * çevikliğiyle hızlanır, azami hızı yorgunlukla düşer.
   */
  const reachIn = (idx: number, T: number, dx: number, dy: number) => {
    if (T <= 0) return 0;
    const vmax = speed[idx]! * fatigue[idx]!;
    const a = accel[idx]!;
    const v0 = clamp(vx[idx]! * dx + vy[idx]! * dy, 0, vmax);
    const ta = (vmax - v0) / a;
    return T <= ta ? v0 * T + 0.5 * a * T * T : v0 * ta + 0.5 * a * ta * ta + vmax * (T - ta);
  };

  /**
   * Uçuş biter: top varış noktasında; alıcı yoksa ya da uzaktaysa aynı yönde yuvarlanır. Direğe
   * çarpan top oradan seker; `hold` verilirse sekme o anda başlar (top o örnekte direkte görünür).
   */
  const land = (fl: Flight, hold?: number) => {
    firstTouch = fl.touch ?? FIRST_TOUCH;
    bx = fl.ex;
    by = fl.ey;
    rvx = 0;
    rvy = 0;
    if (fl.bounce) {
      // Direğe çarpan top yön değiştirir: çarptığı yükseklikten yavaşlayarak yere iner.
      bz = fl.z1 ?? 0;
      const d = len(fl.bounce.x - bx, fl.bounce.y - by);
      const t0 = hold !== undefined && !fl.snapped ? Math.max(fl.t1, hold) : fl.t1;
      flight = {
        sx: bx,
        sy: by,
        ex: fl.bounce.x,
        ey: fl.bounce.y,
        t0,
        t1: t0 + d / (fl.bounceSpeed ?? BOUNCE_SPEED),
        // Bloktan seken top savunmacıda kalır (o topa koşar); direkten seken top kimsede değil.
        receiver: fl.receiver,
        receiverSide: fl.receiverSide,
        ease: EASE_PASS,
        z0: bz,
      };
      return;
    }
    bz = 0;
    const d = len(fl.ex - fl.sx, fl.ey - fl.sy);
    // Tek vuruşa gelen top (`drop`) vurana iner, yuvarlanıp geçmez.
    if (!fl.fetch && !fl.drop && d > 0.01 && fl.t1 > fl.t0) {
      const arrive = (d / (fl.t1 - fl.t0)) * (1 - fl.ease);
      rvx = ((fl.ex - fl.sx) / d) * arrive;
      rvy = ((fl.ey - fl.sy) / d) * arrive;
    }
    if (fl.receiver >= 0) {
      holder = fl.receiver;
      controlledBy = -1;
      possSide = fl.receiverSide;
    }
    flight = null;
  };

  /** Vuruşun başlangıç anı: verilmişse o, yoksa varıştan uçuş süresi kadar geriye. */
  const kickStart = (k: Keyframe, prevT: number) => {
    if (k.kickAt !== undefined) return k.kickAt;
    const d = len(k.x / 10 - lastPointX, k.y / 10 - lastPointY);
    return Math.max(prevT, k.t - d / (k.speed ?? BALL_SPEED.pass));
  };

  /** Sıradaki top kaydının başlama anı. */
  const startOf = (k: Keyframe, prevT: number) =>
    k.place ? k.t : k.speed !== undefined ? kickStart(k, prevT) : k.t;

  /**
   * Kesilen pasın yolu (yalnızca görsel): vuranın takımından (kaleci ve oyundan atılanlar hariç) bir
   * arkadaş seçilir ve top ona giden yolun `CUT_MIN`–`CUT_MAX` aralığındaki, araya girene
   * (`cutter`) en yakın noktada kesilir. Arkadaş, araya girenin yoluna yakınlığına ve kayıttaki
   * noktaya (`x`, `y`: pasın gittiği bölge) uzaklığına göre seçilir. Dönüş: kesilme noktası ya da
   * uygun arkadaş yoksa null.
   */
  const cutPoint = (
    kicker: number,
    cutter: number,
    x: number,
    y: number,
    now: number,
  ): [number, number] | null => {
    const first = kicker < 11 ? 0 : 11;
    let best: [number, number] | null = null;
    let bestScore = Infinity;
    for (let idx = first + 1; idx < first + 11; idx++) {
      if (idx === kicker || now >= offAt[idx]!) continue;
      const lx = px[idx]! - bx;
      const ly = py[idx]! - by;
      const l2 = lx * lx + ly * ly;
      if (l2 < MIN_CUT_PASS * MIN_CUT_PASS) continue;
      const u = clamp(((x - bx) * lx + (y - by) * ly) / l2, CUT_MIN, CUT_MAX);
      const cx = bx + lx * u;
      const cy = by + ly * u;
      const score = len(x - cx, y - cy);
      if (score < bestScore) {
        bestScore = score;
        best = [cx, cy];
      }
    }
    return bestScore <= CUT_NEAR ? best : null;
  };

  let prevKeyT = 0;
  /** Duran top ortası havadayken korunan diziliş ve bitiş anı. */
  let holdPhase: BallPhase = "open";
  let holdUntil = -1;
  /** Adım adım hareket mi (kareler), yoksa hızlı yol mu (oyuncular doğrudan hedefte). */
  const stepping = recordFrames;
  const processKeyframes = (now: number) => {
    while (kIdx < keyframes.length) {
      const k = keyframes[kIdx]!;
      const start = startOf(k, prevKeyT);
      if (start > now + 1e-9) break;
      let kx = k.x / 10;
      let ky = k.y / 10;
      /** Motorun noktası: top başka yere indiyse (alıcıya doğru kaydıysa) sonraki vuruş yine buradan. */
      let spot: [number, number] | null = null;
      const target = holderIdx(k.side, k.holder);
      // Önceki uçuş bu kayıttan önce bitmişse önce onu tamamla (top varış noktasında, alıcıda).
      // Adım adımda "bitmiş" bu adımın anına göredir: kapılan top vuruş anı ile adım arasında
      // durduysa sahibi bilinmeden vuruluyor, pas alıcının koşusunu beklemeden çıkıyordu.
      const done = stepping ? Math.max(start, now) : start;
      if (flight && (flight.fetch || flight.t1 <= done + 1e-9)) land(flight);
      if (k.place) {
        rvx = 0;
        rvy = 0;
        const d = len(kx - bx, ky - by);
        if (stepping && d > 1) {
          // Duran top: top yerine taşınır (ışınlanmaz); vuracak oyuncu da oraya gider.
          flight = {
            sx: bx,
            sy: by,
            ex: kx,
            ey: ky,
            t0: now,
            t1: now + d / FETCH_SPEED,
            receiver: target,
            receiverSide: k.side,
            fetch: true,
            ease: 0,
          };
          holder = -1;
          controlledBy = -1;
        } else {
          bx = kx;
          by = ky;
          flight = null;
          holder = target;
          controlledBy = -1;
        }
        if (target >= 0) possSide = k.side;
      } else if (k.speed !== undefined) {
        // Vuran oyuncu topa henüz yetişmediyse vuruş biraz bekler (en fazla KICK_WAIT); top
        // vuruşsuz uçmasın. Sonraki uçuş, varış anına yetişmek için kısalır.
        // Şut, sonu taç / aut / gol olsa da (faz "open" değil) gelen topu bekler: önceden duran
        // toptan ortada kafa vuruşu top havadayken, kafacıya ulaşmadan çıkıyordu.
        const kicks = k.phase === "open" || k.speed >= BALL_SPEED.shot;
        // Kaçan pas taca çıkarken (`stray`): top önce pasın gittiği yere varır, oradan çizgiye
        // gider; pas gecikmiş olsa da top havadayken yön değiştirmez.
        if (stepping && keyframes[kIdx - 1]?.stray && flight && !flight.fetch && flight.t1 > now) {
          break;
        }
        if (stepping && kicks && now < start + KICK_WAIT) {
          // Pas ve şut, gelen top vurana ulaşınca çıkar (tek vuruş, kafa, vole): yoksa top havadayken
          // yön değiştirir. Sahipsiz top (top kapmadan sonra) da vuran ona yetişince vurulur.
          if (flight && !flight.fetch && flight.t1 > now) break;
          const prev = keyframes[kIdx - 1];
          const kicker = prev ? holderIdx(prev.side, prev.holder) : -1;
          if (holder < 0 && kicker >= 0 && len(px[kicker]! - bx, py[kicker]! - by) > CONTROL) break;
        }
        // Havadan gelen topa tek vuruş (kafa, vole): top vurana iner, yuvarlanıp geçmez (`drop`).
        // Önceden orta ~1 sn erken inip kafacının yanından metrelerce yuvarlanıyor, şut topun
        // durduğu yerden çıkıyordu.
        const oneTouch =
          stepping &&
          k.phase === "open" &&
          holder >= 0 &&
          target >= 0 &&
          target !== holder &&
          holder < 11 === target < 11 &&
          k.speed < BALL_SPEED.shot &&
          loftApex(k.speed, len(kx - bx, ky - by)) > 0 &&
          shotFollows(kIdx);
        if (stepping && holder >= 0 && kicks) {
          // Bekleme payı: top varışa normal hızın en fazla 1,3 katıyla yetişebilmeli. Şut da
          // (sonu aut / gol olsa da) vuran topa yetişince çıkar.
          const distance = len(kx - bx, ky - by);
          const slack = k.t - start - distance / (1.3 * k.speed);
          // Kısa pasta son adıma kadar bekle. Uzun uçuşta alıcının
          // yetişeceği süreyi koru, gecikmeyi sonraki paslara taşıma.
          const close =
            k.speed === BALL_SPEED.pass &&
            k.phase === "open" &&
            phase === "open" &&
            !k.stray &&
            target >= 0 &&
            holder < 11 === target < 11 &&
            distance < 22;
          const budget = close ? Math.max(slack, k.t - start + dt) : slack;
          if (
            now < start + Math.min(KICK_WAIT, budget) &&
            len(px[holder]! - bx, py[holder]! - by) > CONTROL
          ) {
            break;
          }
        }
        // Pasör alıcının koşusunu bekler: alıcı topun ineceği yere uçuş süresinde yetişemiyorsa pas,
        // varış anına yetişeceği son ana kadar çıkmaz (alıcı bu sırada oraya koşar). Önceden top
        // hemen çıkıyor, alıcıya doğru kayıyor ve ekranda motorun noktasından uzakta kalıyordu.
        if (
          stepping &&
          k.phase === "open" &&
          holder >= 0 &&
          target >= 0 &&
          target !== holder &&
          holder < 11 === target < 11 &&
          k.speed < BALL_SPEED.shot &&
          !k.stray &&
          !k.via &&
          !k.block
        ) {
          const [ex, ey] = landingOf(kIdx);
          const flightT = len(ex - bx, ey - by) / k.speed;
          // Arkasından şut gelen pas şutun hemen öncesinde ulaşır: alıcı topla buluşacağı yere koşar
          // ve vurur. Önceden pas erken çıkıyor, alıcı topu ceza sahasında sürüp bekliyordu.
          if (shotFollows(kIdx) && now + dt <= k.t - flightT - SHOT_SETTLE + 1e-9) break;
          if (now + dt <= k.t - flightT + 1e-9) {
            const gx = ex - px[target]!;
            const gy = ey - py[target]!;
            const gap = len(gx, gy);
            // Açık oyunda alıcı çok uzaktaysa bütün pas süresini bekleme.
            // Kalan uçuş süresine uygun buluşmayı aşağıda çöz.
            const waitForRun =
              k.speed !== BALL_SPEED.pass ||
              phase !== "open" ||
              shotFollows(kIdx) ||
              (now + dt <= start + 1.1 && now + dt + Math.max(0.42, flightT) < k.t - 0.16);
            if (
              waitForRun &&
              gap > CONTROL &&
              gap > REACH_MARGIN * reachIn(target, flightT, gx / gap, gy / gap) + CONTROL
            ) {
              break;
            }
          }
        }
        // Yayına ham taktik gitmez.
        // Basış saatini ikinci pasla eşleştirirken normal pasın hızını ve
        // pasörün bekleme sınırını koru. Kapalı hatta sonradan pas üretme.
        let pace = k.speed;
        let linkAt: number | undefined;
        let touch: number | undefined;
        if (
          stepping &&
          phase === "open" &&
          k.phase === "open" &&
          k.speed === BALL_SPEED.pass &&
          holder >= 0 &&
          target >= 0 &&
          holder !== target &&
          holder < 11 === target < 11 &&
          k.holder > 0 &&
          k.kickAt !== undefined &&
          !k.stray &&
          !k.via &&
          !k.block
        ) {
          const [ex, ey] = landingOf(kIdx);
          let space = Infinity;
          const opponent = k.side === "home" ? 11 : 0;
          for (let j = opponent; j < opponent + 11; j++)
            if (now < offAt[j]!) space = Math.min(space, len(px[j]! - ex, py[j]! - ey));
          const distance = len(ex - bx, ey - by);
          const n = keyframes[kIdx + 1];
          const home = k.side === "home";
          const plan = passRhythm(ins[k.side], {
            order: subbed[target] ? undefined : personal[k.side][k.holder],
            technique: combinationSkill[target]!,
            space,
            distance,
            returnPass: n?.holder === holder % 11,
            forward: home ? ex > bx : ex < bx,
            counter: onBreak(k.side, now),
            depth: home ? bx / L : 1 - bx / L,
          });
          pace = plan.speed;
          touch = plan.touch;
          if (
            plan.link &&
            nextGroundPass(k, n) &&
            len(px[holder]! - bx, py[holder]! - by) <= CONTROL
          ) {
            const at = Math.floor((k.t + 1e-9) / dt) * dt;
            const duration = at - now;
            const gx = ex - px[target]!,
              gy = ey - py[target]!;
            const gap = len(gx, gy);
            if (
              duration >= 0.28 &&
              duration < distance / 9 + 1.3 &&
              (gap <= CONTROL ||
                gap < CONTROL + REACH_MARGIN * reachIn(target, duration, gx / gap, gy / gap))
            ) {
              // Topu alıcının ayağında bekletme. Pasör en çok bir
              // adım hazırlanabilir, alıcı kalan sürede koşusunu yapar.
              if (now + dt <= start + 1.1 && duration - dt > distance / pace) break;
              linkAt = at;
            }
          }
        }
        // Vuruş: top yuvarlanıyorsa (vuran beklerken de yuvarlanmıştı) olduğu yerden yeniden çıkar.
        rvx = 0;
        rvy = 0;
        const t0 = stepping && now - start >= dt ? now : start;
        const kspeed = k.speed;
        // Top varış anına yetişir; ama normal hızın MAX_STRETCH katını geçmez (gerekirse geç varır).
        const arrival = (d: number) =>
          Math.max(
            t0 + d / (MAX_STRETCH * kspeed),
            Math.min(Math.max(t0 + d / pace, t0 + 0.2), Math.max(k.t, t0 + 0.2)),
          );
        let cut: [number, number] | null = null;
        if (
          stepping &&
          k.phase === "open" &&
          !k.via &&
          !k.block &&
          kspeed < BALL_SPEED.shot &&
          holder >= 0 &&
          target >= 0 &&
          holder < 11 !== target < 11
        ) {
          // Kesilen pas (pas, uzun top, orta): top rakibin ayağına değil, pasın gittiği arkadaşa
          // (kayıttaki noktaya en yakın arkadaş) atılır ve araya giren onu bu yol üstünde keser.
          cut = cutPoint(holder, target, kx, ky, now);
          if (cut) {
            kx = cut[0];
            ky = cut[1];
          }
        }
        if (k.phase === "open" && target >= 0 && target !== holder && !k.via && !k.block) {
          // Kesilen pasta top, kesenin yerine gider (pasın asıl alıcısına değil).
          if (!cut) [kx, ky] = landingOf(kIdx);
          // Ver-kaç ve ara pası yalnız sonuçlanmış yerden pasta,
          // alıcının hızı ve vuruş anındaki talimatlarla planlanır.
          if (touch !== undefined && freeToRun(target, k.side) && !shotFollows(kIdx)) {
            const dir = k.side === "home" ? 1 : -1;
            const depth = dir === 1 ? bx / L : 1 - bx / L;
            const split = throughDistance(
              ins[k.side],
              dir * (kx - bx),
              depth,
              delivery[holder]!,
              running[target]!,
              onBreak(k.side, now),
            );
            if (kIdx === returnIndex && giveGo === target && len(giveGoX - kx, giveGoY - ky) < 14) {
              kx = giveGoX;
              ky = giveGoY;
            } else if (split > 0) {
              // İleriye yazılmış bir pası ikinci kez uzatma.
              const ahead = Math.max(0, dir * (kx - px[target]!));
              const range = Math.max(0, split - ahead);
              if (range > 0) [kx, ky] = lane(target, holder, kx, ky, bx, by, range, true, now);
            }
          }
          // Ayağa pas: alıcı topun düşeceği yere yetişemiyorsa top, alıcının topun gerçek uçuş
          // süresinde (hızlanarak) koşabileceği en uzak noktaya iner (en fazla RECEIVE_SHIFT kadar
          // kayar; yalnızca görsel). İniş noktası uçuş süresini değiştirdiği için birkaç kez.
          const ox = kx;
          const oy = ky;
          // Kaçan pas (taca çıkacak) hedefinden kaymaz: alıcı yetişemezse top önünden geçer.
          // Kesilen pasta kesen, uçuştan sonra sıradaki aksiyonuna kadar da topa koşabilir
          // (`cutGrace`): top yalnızca o zaman da yetişemeyeceği kadar ona doğru kayar.
          const cutting = holder >= 0 && holder < 11 !== target < 11;
          const maxShift = k.stray ? STRAY_SHIFT : RECEIVE_SHIFT;
          const grace = cutting ? cutGrace(kIdx) : 0;
          const gx = ox - px[target]!;
          const gy = oy - py[target]!;
          const gap = len(gx, gy);
          if (gap > CONTROL) {
            for (let it = 0; it < 3; it++) {
              const T = arrival(len(kx - bx, ky - by)) - t0 + grace;
              const reach = REACH_MARGIN * reachIn(target, T, gx / gap, gy / gap) + CONTROL;
              const shift = gap > reach ? Math.min(gap - reach, maxShift) : 0;
              kx = ox - (gx / gap) * shift;
              ky = oy - (gy / gap) * shift;
            }
          }
          // Geriye koşan alıcıyı duruyor varsayma. Kesilen pasta da savunmacı
          // top geçtikten sonra değil, uçuşun sonunda erişebilmeli.
          if (
            stepping &&
            phase === "open" &&
            kspeed === BALL_SPEED.pass &&
            !k.stray &&
            holder >= 0 &&
            target % 11 !== 0 &&
            !shotFollows(kIdx) &&
            gap > CONTROL
          ) {
            for (let n = 0; n < 4; n++) {
              const span = (linkAt ?? arrival(len(kx - bx, ky - by))) - t0;
              const [mx, my] = meetingPoint(
                px[target]!,
                py[target]!,
                vx[target]!,
                vy[target]!,
                speed[target]! * fatigue[target]!,
                accel[target]!,
                kx,
                ky,
                Math.max(0, span),
                dt,
                ARRIVE,
              );
              const miss = len(kx - mx, ky - my);
              if (miss < 0.8) break;
              const keep = 0.55 / miss;
              kx = clamp(mx + (kx - mx) * keep, 0.5, L - 0.5);
              ky = clamp(my + (ky - my) * keep, 0.3, W - 0.3);
            }
          }
          // Top alıcıya doğru kaydıysa alıcı onu motorun noktasına taşır (bkz. `carryTarget`).
          if (!k.stray) spot = [ox, oy];
        }
        // Direğe çarpan şut: top önce direğe gider, oradan asıl yerine seker (`land`).
        // Direğe ya da bloğa çarpan top: önce çarptığı yere (`via`), oradan `bounceTo`'ya seker.
        let via = k.via ? { x: k.via.x / 10, y: k.via.y / 10, z: k.via.z } : null;
        let bounceTo = via ? { x: k.x / 10, y: k.y / 10 } : null;
        if (k.block) {
          // Bloklanan şut: topun şu anki yerinden kaleye doğru (şut çizgisinde) savunmacıya çarpar.
          const b = k.block;
          const gx = (b.shooter === "home" ? L : 0) - bx;
          const gy = W / 2 - by;
          const gl = Math.max(0.1, len(gx, gy));
          const reach = Math.min(b.d, gl * 0.5);
          via = { x: bx + (gx / gl) * reach, y: by + (gy / gl) * reach, z: b.z };
          bounceTo = { x: k.x / 10, y: k.y / 10 };
          if (b.back) {
            // Geriye (kaleden uzağa), yana saçılarak.
            const dx = -gx / gl - (gy / gl) * b.back.spread;
            const dy = -gy / gl + (gx / gl) * b.back.spread;
            const dl = Math.max(0.01, len(dx, dy));
            bounceTo = {
              x: clamp(via.x + (dx / dl) * b.back.r, 0.5, L - 0.5),
              y: clamp(via.y + (dy / dl) * b.back.r, 0.3, W - 0.3),
            };
          }
        }
        if (via) {
          kx = via.x;
          ky = via.y;
        }
        const d = len(kx - bx, ky - by);
        // Varış noktasını alıcının koşusuna göre kaydırdıktan sonra
        // tek pas için gereken ortalama hızı tekrar sınırla (m/s).
        if (
          linkAt !== undefined &&
          (linkAt <= t0 || d < 9 * (linkAt - t0) || d > 20 * (linkAt - t0))
        )
          linkAt = undefined;
        const t1 = linkAt ?? arrival(d);
        const avg = t1 > t0 ? d / (t1 - t0) : 0;
        const shot = kspeed >= BALL_SPEED.shot;
        const ease = cappedEase(easeFor(kspeed), avg, shot ? MAX_LAUNCH_SHOT : MAX_LAUNCH);
        // Duran toptan yapılan ortada (uzun taç dahil) top havadayken diziliş korunur (ceza sahası
        // dolu kalır).
        if (phase === "corner" || phase === "freeKick" || phase === "longThrow") {
          holdPhase = phase;
          holdUntil = t1;
        }
        if (
          k.phase === "open" &&
          holder >= 0 &&
          target >= 0 &&
          target !== holder &&
          holder < 11 === target < 11 &&
          kspeed < BALL_SPEED.shot
        ) {
          giveGo = holder;
          giveGoAt = t0;
          const n = keyframes[kIdx + 1];
          const wall = touch !== undefined && nextGroundPass(k, n) && n?.holder === holder % 11;
          returnIndex = wall ? kIdx + 1 : -1;
          const x = px[holder]!,
            y = py[holder]!;
          const range = supportDistance(
            ins[k.side],
            orderOf(holder),
            running[holder]! * fatigue[holder]!,
            wall,
            onBreak(k.side, now),
          );
          if (freeToRun(holder, k.side) && !k.stray && !k.block && !k.via) {
            [giveGoX, giveGoY] = lane(holder, target, x, y, kx, ky, range, false, now);
          } else giveGo = -1;
        }
        flight = {
          sx: bx,
          sy: by,
          ex: kx,
          ey: ky,
          t0,
          t1,
          receiver: target,
          receiverSide: k.side,
          ease,
          ...(loftApex(kspeed, d) > 0 ? { apex: loftApex(kspeed, d) } : {}),
          ...(via && bounceTo ? { z1: via.z, bounce: bounceTo } : {}),
          touch,
          ...(oneTouch ||
          linkAt !== undefined ||
          (kspeed === BALL_SPEED.pass &&
            !k.stray &&
            !via &&
            holder >= 0 &&
            target >= 0 &&
            holder < 11 !== target < 11 &&
            k.phase === "open" &&
            phase === "open")
            ? { drop: true }
            : {}),
        };
        if (k.block && !k.block.back && via && bounceTo) {
          // Korner için auta seken top: sıradaki duran topa (korner) kadar çizgiyi geçsin.
          const rest = Math.max(BLOCK_OUT_MIN, k.t - t1);
          flight.bounceSpeed = clamp(
            len(bounceTo.x - via.x, bounceTo.y - via.y) / rest,
            BOUNCE_SPEED,
            BLOCK_OUT_MAX,
          );
        }
        if (bounceTo) {
          kx = bounceTo.x;
          ky = bounceTo.y;
        }
        holder = -1;
        controlledBy = -1;
      } else if (target < 0) {
        holder = -1;
        controlledBy = -1;
      } else if (flight && !flight.fetch && flight.receiver === target) {
        // Top henüz havada, aynı oyuncuya gidiyor (motor alıcıyı topu aldığı anda taşıdı): uçuş
        // sürer, top kapma değildir.
      } else if (target !== holder) {
        // Vuruşsuz el değiştirme (top kapma): top yeni sahibine doğru kısa bir süre seker, sonra
        // durur; yeni sahibi topa koşar. Top yalnızca oyuncunun sıradaki aksiyona kadar
        // yetişemeyeceği kadarını kendisi gider (top oyuncuya mıknatısla çekilmez).
        rvx = 0;
        rvy = 0;
        const gx = px[target]! - bx;
        const gy = py[target]! - by;
        const gap = len(gx, gy);
        const next = keyframes[kIdx + 1];
        const T = (next ? Math.max(0, startOf(next, k.t) - now) : 1) + LOOSE_WAIT;
        const reach = gap > 0 ? REACH_MARGIN * reachIn(target, T, -gx / gap, -gy / gap) : 0;
        const travel = Math.max(0, gap - CONTROL);
        const roll = Math.min(travel, Math.max(LOOSE_ROLL, travel - reach));
        const ex = gap > 0 ? bx + (gx / gap) * roll : bx;
        const ey = gap > 0 ? by + (gy / gap) * roll : by;
        flight = {
          sx: bx,
          sy: by,
          ex,
          ey,
          t0: now,
          t1: now + Math.max(0.3, roll / LOOSE_SPEED),
          receiver: target,
          receiverSide: k.side,
          ease: EASE_LOOSE,
        };
        holder = -1;
        controlledBy = -1;
      }
      if (k.phase === "goal" && phase !== "goal") startCelebration(k, now);
      phase = k.phase;
      lastPointX = spot ? spot[0] : kx;
      lastPointY = spot ? spot[1] : ky;
      prevKeyT = k.t;
      kIdx++;
    }
  };

  /** Topu taşıyanın gideceği yer: sıradaki kayıt aynı oyuncunun taşımasıysa onun noktası. */
  const carryTarget = (): [number, number] | null => {
    const next = keyframes[kIdx];
    if (!next || next.place) return null;
    if (next.speed !== undefined) {
      // Vuruştan önce top, motorun vuruş noktasına (son kayıt) taşınır. Şutta sonucu gol, aut ya da
      // korner olsa da: önceden yalnızca kurtarılan ve bloklanan şutta taşınıyor, gol olan uzun top
      // atağında oyuncu topu aldığı yerde (kaleye 50–60 m) durup oradan vuruyordu.
      return (next.phase === "open" || next.speed >= BALL_SPEED.shot) &&
        len(bx - lastPointX, by - lastPointY) > KICK_SPOT
        ? [lastPointX, lastPointY]
        : null;
    }
    if (holderIdx(next.side, next.holder) !== holder) return null;
    return [next.x / 10, next.y / 10];
  };

  /** `j` kaydında topu kesenin, top indikten sonra ona yetişmek için süresi (s; bkz. `CUT_WAIT`). */
  const cutGrace = (j: number): number => {
    const k = keyframes[j]!;
    const next = keyframes[j + 1];
    return (next ? Math.max(0, startOf(next, k.t) - k.t) : 0) + CUT_WAIT;
  };

  /**
   * Pasın ineceği yer (m): kayıttaki nokta; ama motor alıcıyı topu aldığı anda başka yere taşıyorsa
   * (`MERGE_CARRY`; ör. şut yeri) orası: top doğrudan oraya gider, şut motorun şut noktasından çıkar.
   */
  const landingOf = (j: number): [number, number] => {
    const k = keyframes[j]!;
    const kn = keyframes[j + 1];
    return kn &&
      !kn.place &&
      kn.speed === undefined &&
      kn.phase === "open" &&
      kn.side === k.side &&
      kn.holder === k.holder &&
      kn.t - k.t <= MERGE_CARRY
      ? [kn.x / 10, kn.y / 10]
      : [k.x / 10, k.y / 10];
  };

  /**
   * `j` kaydında topu alan oyuncu onu hemen vuruyor mu (şut; arada en çok `MERGE_CARRY` sn'lik
   * taşıma kaydı olabilir).
   */
  const shotFollows = (j: number): boolean => {
    const k = keyframes[j]!;
    let n = keyframes[j + 1];
    if (
      n &&
      !n.place &&
      n.speed === undefined &&
      n.side === k.side &&
      n.holder === k.holder &&
      n.t - k.t <= MERGE_CARRY
    ) {
      n = keyframes[j + 2];
    }
    return !!n && !n.place && n.speed !== undefined && n.speed >= BALL_SPEED.shot;
  };

  /** Sıradaki pasların alıcılarının koşacağı top kaydı (`RUN_AHEAD`; −1: yok) ve hızı. */
  const runTo = new Int32Array(N);
  /** Boşa koşanın hızı (azami hızın oranı; 0: tempo kuralı, bkz. `move`). */
  const runPace = new Float64Array(N);
  const upcomingRuns = (now: number) => {
    runTo.fill(-1);
    runPace.fill(0);
    let kicker = holder >= 0 ? holder : flight && !flight.fetch ? flight.receiver : -1;
    if (kicker < 0) return;
    const side: Side = kicker < 11 ? "home" : "away";
    let n = 0;
    for (let j = kIdx; j < keyframes.length && n < RUN_CHAIN; j++) {
      const k = keyframes[j]!;
      if (k.place || k.side !== side || k.phase !== "open") break;
      const r = holderIdx(k.side, k.holder);
      if (r < 0) break;
      if (k.speed !== undefined) {
        if ((k.kickAt ?? k.t) - now > RUN_AHEAD) break;
        if (r !== kicker && r !== holder && runTo[r]! < 0) runTo[r] = j;
        n++;
      } else if (r !== kicker) {
        break;
      }
      kicker = r;
    }
  };

  /** Sıradaki pasın alıcısı (top ayaktayken boşa koşu için; −1: yok). */
  const nextReceiver = (): number => {
    if (holder < 0) return -1;
    const next = keyframes[kIdx];
    if (!next || next.place || next.speed === undefined || next.side !== possSide) return -1;
    const r = holderIdx(next.side, next.holder);
    return r === holder ? -1 : r;
  };

  /**
   * Sıradaki pası kesecek rakip (pas gelmeden önce pas yoluna koşar; −1: yok). Yalnızca vuruşa
   * `CUT_LOOKAHEAD` saniye kala: savunmacı pası okur, diziliş baştan bozulmaz.
   */
  const nextCutter = (now: number): number => {
    if (holder < 0) return -1;
    const next = keyframes[kIdx];
    if (!next || next.place || next.speed === undefined || next.via || next.block) return -1;
    if (next.phase !== "open" || next.side === possSide || next.speed >= BALL_SPEED.shot) return -1;
    const look = next.speed === BALL_SPEED.pass ? CUT_LOOKAHEAD + 0.6 : CUT_LOOKAHEAD;
    if (startOf(next, prevKeyT) - now > look) return -1;
    return holderIdx(next.side, next.holder);
  };

  /** Sıradaki kayıt, `CUT_ASK.ahead` sn içinde vurulacak ve rakibin keseceği pas mı (değilse null). */
  const askFor = (now: number): Keyframe | null => {
    if (holder < 0) return null;
    const next = keyframes[kIdx];
    if (!next || next.place || next.speed === undefined || next.via || next.block) return null;
    if (next.phase !== "open" || next.side === possSide || next.speed >= BALL_SPEED.shot)
      return null;
    return startOf(next, prevKeyT) - now > CUT_ASK.ahead ? null : next;
  };

  /** `idx` oyuncusunun, kesilecek pasın (`cut`) yolunda koşacağı yer: yola en yakın nokta. */
  const askSpot = (idx: number, cut: Keyframe): [number, number] => {
    const ex = cut.x / 10 - bx;
    const ey = cut.y / 10 - by;
    const d = len(ex, ey);
    if (d < 1e-6) return [bx, by];
    const along = ((px[idx]! - bx) * ex + (py[idx]! - by) * ey) / d;
    const s = clamp(along, d * CUT_ASK.short, d + CUT_ASK.beyond);
    return [bx + (ex / d) * s, by + (ey / d) * s];
  };

  /** Kesilecek pası isteyen arkadaş (`CUT_ASK`; −1: yola yakın kimse yok). */
  const nextAsker = (now: number, cut: Keyframe): number => {
    const first = holder < 11 ? 0 : 11;
    let best = -1;
    let bestD: number = CUT_ASK.near;
    for (let idx = first + 1; idx < first + 11; idx++) {
      if (idx === holder || now >= offAt[idx]!) continue;
      const [sx, sy] = askSpot(idx, cut);
      const d = len(px[idx]! - sx, py[idx]! - sy);
      if (d < bestD) {
        bestD = d;
        best = idx;
      }
    }
    return best;
  };

  // --- Hedefler ---
  /** Yorgunluk hız çarpanı (oyuncu başına, dakikada bir güncellenir). */
  const fatigue = new Float64Array(N).fill(1);
  let fatigueMinute = -1;
  const updateFatigue = (now: number) => {
    const samples = input.condition;
    if (samples.length === 0) return;
    const m = Math.min(samples.length - 1, Math.floor(now / 60));
    if (m === fatigueMinute) return;
    fatigueMinute = m;
    for (const side of SIDES) {
      const row = samples[m]![side];
      for (let slot = 0; slot < 11; slot++) {
        fatigue[sideIndex(side) * 11 + slot] = 1 - FATIGUE_SLOW * tiredness(row[slot] ?? 100);
      }
    }
  };

  /** Canlılık gürültüsü: 3 sn'lik dönemlerin uçları önbellekte (her adımda hash yok). */
  const NOISE_PERIOD = 3;
  const noiseK = new Int32Array(N).fill(-1);
  const nx0 = new Float64Array(N);
  const nx1 = new Float64Array(N);
  const ny0 = new Float64Array(N);
  const ny1 = new Float64Array(N);
  const noiseX = new Float64Array(N);
  const noiseY = new Float64Array(N);
  const updateNoise = (now: number) => {
    const k = Math.floor(now / NOISE_PERIOD);
    const f = now / NOISE_PERIOD - k;
    const sm = f * f * (3 - 2 * f);
    for (let idx = 0; idx < N; idx++) {
      const id = (idx < 11 ? 16 : 32) + (idx % 11);
      if (noiseK[idx] !== k) {
        if (noiseK[idx] === k - 1) {
          nx0[idx] = nx1[idx]!;
          ny0[idx] = ny1[idx]!;
        } else {
          nx0[idx] = hashUnit4(seedHash, id, 1, k);
          ny0[idx] = hashUnit4(seedHash, id, 2, k);
        }
        nx1[idx] = hashUnit4(seedHash, id, 1, k + 1);
        ny1[idx] = hashUnit4(seedHash, id, 2, k + 1);
        noiseK[idx] = k;
      }
      noiseX[idx] = nx0[idx]! + (nx1[idx]! - nx0[idx]!) * sm - 0.5;
      noiseY[idx] = ny0[idx]! + (ny1[idx]! - ny0[idx]!) * sm - 0.5;
    }
  };

  /** Hedefi takıma göreli koordinattan yazar (mutlak metre, saha içinde). */
  const setTarget = (idx: number, home: boolean, rx: number, ry: number) => {
    tx[idx] = clamp(home ? rx * L : (1 - rx) * L, 0.5, L - 0.5);
    ty[idx] = clamp(home ? ry * W : (1 - ry) * W, 0.3, W - 0.3);
  };

  /** Santra dizilişi (kendi yarı sahası); `taker` orta noktada. Takıma göreli. */
  const kickoffRel = (side: Side, slot: number, taker: boolean, ps: Side): [number, number] => {
    if (taker) return [0.5, 0.5];
    if (slot === 0) return [0.04, 0.5];
    const shape = shapes[side];
    const s = shape.slots[slot]!;
    const inPos = side === ps;
    const x = inPos
      ? attackX(s, styled[side][slot]!, ins[side], 0.5, teams[side].strength)
      : defendX(s, ins[side], 0.5);
    const y = inPos ? attackY(s, styled[side][slot]!, ins[side], 0.5) : defendY(s, 0.5);
    return [Math.min(x - 0.08, 0.46), y];
  };

  // Kırmızı kart anları (oyuncu başına; maç sonunda kesinleşmiş durumdadır).
  const offAt = new Float64Array(N);
  for (let idx = 0; idx < N; idx++) {
    offAt[idx] = (idx < 11 ? teams.home : teams.away).sentOffAt[idx % 11]!;
  }

  const OWN_BOX_KEY = zoneKey({ band: 0, lane: 1 });

  // Kavga: karışanlar iç halkada itişir, iki takımdan en yakın birkaç oyuncu dış halkaya koşar,
  // ötekiler yerinde bekler; top yerinde kalır. Halka kavga başlarken bir kez kurulur.
  // İkili mücadele: savunmacı olay anına kadar mücadelenin yerine koşar (bkz. `DUEL_LOOKAHEAD`).
  const duels = input.duels ?? [];
  let duelPtr = 0;
  // Mücadeleden sonra savunmacı topun yanında kalır: en az `DUEL_HOLD`, top kazandıysa top ona
  // geçene kadar (mücadeleden sonraki ilk kayıt; en çok `DUEL_HOLD_MAX`). Önceden yarım saniye
  // sonra yerine dönüyor, topu kazanınca geri koşuyordu.
  const duelEnd = duels.map((d) => {
    let lo = 0;
    let hi = keyframes.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (keyframes[mid]!.t <= d.t) lo = mid + 1;
      else hi = mid;
    }
    const next = keyframes[lo]?.t ?? d.t;
    return d.t + Math.min(DUEL_HOLD_MAX, Math.max(DUEL_HOLD, next - d.t));
  });
  const closeDowns = input.closeDowns ?? [];
  let closePtr = 0;
  /** Süren çıkış ve çıkan iki oyuncu (dibine giren, örten); seçim çıkış başlarken bir kez yapılır. */
  let closing: CloseDown | null = null;
  const closers = [-1, -1];
  const activeClose = (now: number): void => {
    while (closePtr < closeDowns.length && now > closeDowns[closePtr]!.t + CLOSE.hold) closePtr++;
    const next = closeDowns[closePtr];
    if (!next || now < next.t - CLOSE.ahead) {
      closing = null;
      return;
    }
    if (closing === next) return;
    closing = next;
    closers.fill(-1);
    const best = [Infinity, Infinity];
    const base = next.side === "home" ? 0 : 11;
    for (let idx = base + 1; idx < base + 11; idx++) {
      if (now >= offAt[idx]! || duelOf[idx] || isBeaten(idx, now)) continue;
      const d = len(px[idx]! - next.x / 10, py[idx]! - next.y / 10);
      if (d < best[0]!) {
        [best[1], closers[1]] = [best[0]!, closers[0]!];
        [best[0], closers[0]] = [d, idx];
      } else if (d < best[1]!) [best[1], closers[1]] = [d, idx];
    }
  };
  /** Oyuncunun geçildiği an (sn); kovalamayı bitirince −sonsuz. */
  const beatenAt = new Float64Array(N).fill(-Infinity);
  const beaten = input.beaten ?? [];
  let beatenPtr = 0;
  /** Oyuncu az önce geçildi mi: geride kalır, topa basan sayılmaz. */
  const isBeaten = (idx: number, now: number) =>
    now < beatenAt[idx]! + BEATEN.stumble + BEATEN.chase;
  const markBeaten = (now: number): void => {
    for (; beatenPtr < beaten.length && beaten[beatenPtr]!.t <= now; beatenPtr++) {
      const b = beaten[beatenPtr]!;
      let who = b.idx ?? -1;
      if (who < 0) {
        // Pasla kırılan pres: topa en yakın saha oyuncusu.
        const base = b.side === "home" ? 0 : 11;
        let best = PRESS_REACH;
        for (let idx = base + 1; idx < base + 11; idx++) {
          const d = len(px[idx]! - bx, py[idx]! - by);
          if (now < offAt[idx]! && d < best) [best, who] = [d, idx];
        }
      }
      if (who >= 0) beatenAt[who] = b.t;
    }
  };
  /** Oyuncu başına şu an süren mücadele (aynı anda birden çok mücadele olabilir). */
  const duelOf: (DuelSpot | null)[] = Array.from({ length: N }, () => null);
  const activeDuels = (now: number): void => {
    duelOf.fill(null);
    while (duelPtr < duels.length && now > duelEnd[duelPtr]!) duelPtr++;
    for (let k = duelPtr; k < duels.length && now >= duels[k]!.t - DUEL_LOOKAHEAD; k++) {
      const d = duels[k]!;
      // Bitmiş mücadele atlanır; oyuncunun en yakın mücadelesi geçerli.
      if (now > duelEnd[k]! || duelOf[d.idx]) continue;
      duelOf[d.idx] = d;
    }
  };

  const brawls = input.brawls ?? [];
  let brawlPtr = 0;
  let ringFor = -1;
  /** Kavganın yeri (m): kavga başlarken topun durduğu yer. */
  let ringX = 0;
  let ringY = 0;
  const ringPos = new Map<number, { dir: readonly [number, number]; inner: boolean }>();
  let inBrawl = false;
  const activeBrawl = (now: number): BrawlSpot | null => {
    while (brawlPtr < brawls.length && now >= brawls[brawlPtr]!.t1) brawlPtr++;
    const b = brawls[brawlPtr];
    return b && now >= b.t0 ? b : null;
  };
  const buildRing = (b: BrawlSpot, now: number) => {
    ringPos.clear();
    const sx = (ringX = bx);
    const sy = (ringY = by);
    const on = (idx: number) => now < offAt[idx]!;
    // İki takım sırayla dizilir: komşular rakip olsun (yüz yüze).
    const interleave = (list: number[]) => {
      const h = list.filter((i) => i < 11);
      const a = list.filter((i) => i >= 11);
      const out: number[] = [];
      for (let k = 0; k < Math.max(h.length, a.length); k++) {
        if (k < h.length) out.push(h[k]!);
        if (k < a.length) out.push(a[k]!);
      }
      return out;
    };
    const inner = interleave(b.players.filter(on));
    const crowd: number[] = [];
    for (const base of [0, 11]) {
      const near: [number, number][] = [];
      for (let slot = 1; slot < 11; slot++) {
        const idx = base + slot;
        if (!on(idx) || inner.includes(idx)) continue;
        const dx = px[idx]! - sx;
        const dy = py[idx]! - sy;
        near.push([dx * dx + dy * dy, idx]);
      }
      near.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
      crowd.push(...near.slice(0, BRAWL_CROWD).map((n) => n[1]));
    }
    const place = (list: number[], innerRing: boolean) =>
      list.forEach((idx, k) => {
        const at = (Math.round((k * 12) / list.length) + (innerRing ? 0 : 1)) % 12;
        ringPos.set(idx, { dir: DIRS[at]!, inner: innerRing });
      });
    place(inner, true);
    place(interleave(crowd), false);
  };
  /** Kavgada oyuncunun hedefi: halkadaki yeri, itişme ve sallanmayla; halkada değilse yerinde. */
  const brawlTarget = (idx: number, now: number) => {
    const spot = ringPos.get(idx);
    if (!spot) {
      tx[idx] = px[idx]!;
      ty[idx] = py[idx]!;
      return;
    }
    const [dx, dy] = spot.dir;
    const phase = idx * 0.37;
    const r = spot.inner
      ? BRAWL_INNER + SHOVE_AMP * tri(now * SHOVE_HZ + phase)
      : BRAWL_OUTER + 0.4 * tri(now * SWAY_HZ * 2 + phase);
    const side = (spot.inner ? SWAY_AMP : 0.25) * tri(now * SWAY_HZ + phase * 1.7);
    tx[idx] = clamp(ringX + dx * r - dy * side, 0.5, L - 0.5);
    ty[idx] = clamp(ringY + dy * r + dx * side, 0.3, W - 0.3);
  };

  /** Hedeflerin kullandığı oyun durumu (ölü topta sıradaki duran topun durumu). */
  let tPhase: BallPhase = "kickoff";
  /** Son gol: anı, atan takım, sevinen (köşeye koşan) oyuncu, koşacağı köşe, sevince katılanlar. */
  let goalAt = -Infinity;
  let goalSide: Side = "home";
  let celebrant = -1;
  let cornerX = 0;
  let cornerY = 0;
  const joins = new Int8Array(N).fill(-1);
  /** Bu adımda oyuncuya özel hız (azami hızın oranı; 0: duruma göre, bkz. `move`). */
  const paceOf = new Float64Array(N);
  /** Golden sonraki santranın anı (yoksa `Infinity`). */
  let goalKickoffAt = Infinity;
  /** Golden sonraki santraya yürüyüşte santranın anı (−1: yürüyüş yok). */
  let strollTo = -1;
  const startCelebration = (k: Keyframe, now: number) => {
    goalAt = now;
    goalSide = k.side;
    const base = goalSide === "home" ? 0 : 11;
    const goalX = k.x / 10;
    // Golü atan: son vuruşu yapan (kendi kalesine golde atan takımın topa en yakın saha oyuncusu).
    const shot = keyframes[kIdx - 1];
    let who = shot ? holderIdx(shot.side, shot.holder) : -1;
    if (who < base || who >= base + 11 || who === base || now >= offAt[who]!) {
      who = -1;
      let best = Infinity;
      for (let slot = 1; slot < 11; slot++) {
        const idx = base + slot;
        if (now >= offAt[idx]!) continue;
        const d = len(px[idx]! - goalX, py[idx]! - W / 2);
        if (d < best) {
          best = d;
          who = idx;
        }
      }
    }
    celebrant = who;
    joins.fill(-1);
    if (who < 0) return;
    cornerX = goalX > L / 2 ? L - 2 : 2;
    cornerY = py[who]! < W / 2 ? 2.5 : W - 2.5;
    const near: [number, number][] = [];
    for (let slot = 1; slot < 11; slot++) {
      const idx = base + slot;
      if (idx === who || now >= offAt[idx]!) continue;
      const d = len(px[idx]! - px[who]!, py[idx]! - py[who]!);
      if (d <= CELEBRATE_JOIN) near.push([d, idx]);
    }
    near.sort((a, b) => a[0] - b[0]);
    near.slice(0, CELEBRATE_MAX).forEach(([, idx], i) => (joins[idx] = i));
    const next = keyframes.slice(kIdx + 1).find((n) => n.phase === "kickoff");
    goalKickoffAt = next ? next.t : Infinity;
  };
  /** Ölü topta top, sıradaki duran topun yerine taşınıyor mu. */
  let fetching = false;
  let fetchX = 0;
  let fetchY = 0;

  /** Kontra niyeti, koşacaklar ve topsuzken ileride bekleyenler (yuva başına; bkz. `COUNTER_RUNNERS`). */
  const intent: Record<Side, number> = { home: 0, away: 0 };
  const runners: Record<Side, boolean[]> = { home: [], away: [] };
  const outlets: Record<Side, boolean[]> = { home: [], away: [] };
  /** Talimat, dizilim ya da oyuncu değişince yeniden seçilir. */
  const pickRunners = (side: Side) => {
    intent[side] = counterIntent(ins[side]);
    const slots = shapes[side].slots;
    const base = side === "home" ? 0 : 11;
    const order = slots
      .map((s, slot) => ({ slot, x: s.x, speed: speed[base + slot]! }))
      .filter((s) => s.slot > 0 && s.x >= BACK_LINE_X);
    const front = order.filter((s) => s.x >= FORWARD_X);
    runners[side] = slots.map((s) => s.x >= FORWARD_X);
    outlets[side] = slots.map(() => false);
    if (intent[side] <= 0) return;
    const count = Math.round(COUNTER_RUNNERS * intent[side]);
    order.sort((a, b) => b.x - a.x || b.speed - a.speed || a.slot - b.slot);
    for (const s of order.slice(0, count)) runners[side][s.slot] = true;
    front.sort((a, b) => b.speed - a.speed || a.slot - b.slot);
    for (const s of front.slice(0, OUTLETS)) outlets[side][s.slot] = true;
  };
  for (const side of SIDES) pickRunners(side);

  /** Topun açık oyunda son el değiştirdiği an ve yeri (mutlak x, m; kontra koşusu). */
  let regainSide: Side = possSide;
  let regainAt = -Infinity;
  let regainX = 0;
  const onBreak = (side: Side, now: number) =>
    regainSide === side &&
    now - regainAt < COUNTER_SECONDS + COUNTER_SECONDS_INTENT * intent[side] &&
    (side === "home" ? regainX / L : 1 - regainX / L) < COUNTER_FROM_X;
  /**
   * Bu adımdaki koşu (`move`): 1 tam hız (top, pas, pres, markaj, kontra), 2 pas yolunu kapatan
   * (topa yakınlıktan hızlanmaz), 0 tempo.
   */
  const rush = new Uint8Array(N);
  /** Adam adama markajda her oyuncunun tuttuğu rakip (−1: alanında); eşleşmede kullanılanlar. */
  const markOf = new Int32Array(N).fill(-1);
  const marked = new Uint8Array(N);
  const zoneX = new Float64Array(11);
  const zoneY = new Float64Array(11);
  /** Savunan takımın yerleri (takıma göreli; kompakt blok, bkz. `defendBlock`). */
  const blockX = new Float64Array(N);
  const blockY = new Float64Array(N);

  /**
   * Savunan takımın blok yerleri: motorun şekli (`defendX`, `defendY`) ve taktiğin ekrandaki
   * kayması (`lookX`), sonra arka hatta ve ortaya doğru sıkışma (`COMPACT_*`).
   */
  const defendBlock = (side: Side, rbx: number, rby: number, now: number) => {
    const base = side === "home" ? 0 : 11;
    const shape = shapes[side];
    const tIns = ins[side];
    let back = Infinity;
    let front = -Infinity;
    let sumY = 0;
    let n = 0;
    for (let slot = 1; slot < 11; slot++) {
      const idx = base + slot;
      const s = shape.slots[slot]!;
      blockX[idx] = lookX(defendX(s, tIns, rbx), tIns, s.x, false, rbx);
      blockY[idx] = defendY(s, rby);
      if (now >= offAt[idx]!) continue;
      if (blockX[idx]! < back) back = blockX[idx]!;
      if (blockX[idx]! > front) front = blockX[idx]!;
      sumY += blockY[idx]!;
      n++;
    }
    if (n === 0) return;
    const depth = blockDepth(tIns.defensiveLine, tIns.mentality);
    const length =
      COMPACT_LENGTH + COMPACT_PRESS * (tIns.pressing - 3) - DEEP_SQUEEZE.length * depth;
    // Dar oynayan takım dar savunur; "savunma genişliği" talimatı da görünür (`LOOK_DEFEND_WIDTH`).
    const wide = defensiveWidth(tIns, tIns.defensiveWidth ?? "normal", teams[side].strength) - 3;
    const width = COMPACT_WIDTH - DEEP_SQUEEZE.width * depth + LOOK_DEFEND_WIDTH * wide;
    const midY = sumY / n;
    const squeeze = clamp((rbx - SQUEEZE_FROM) / (SQUEEZE_TO - SQUEEZE_FROM), 0, 1);
    const anchor = back + (front - back) * COMPACT_SQUEEZE * squeeze;
    for (let slot = 1; slot < 11; slot++) {
      const idx = base + slot;
      blockX[idx] = anchor + (blockX[idx]! - anchor) * length;
      blockY[idx] = midY + (blockY[idx]! - midY) * width;
      if (outlets[side][slot]) {
        const wait = intent[side];
        const y = 0.5 + (shape.slots[slot]!.y < 0.5 ? -OUTLET_Y : OUTLET_Y);
        blockX[idx] = Math.max(blockX[idx]!, blockX[idx]! + (OUTLET_X - blockX[idx]!) * wait);
        blockY[idx] = blockY[idx]! + (y - blockY[idx]!) * wait;
      }
    }
  };

  /**
   * Taktiğin ekrandaki kayması (göreli x; bkz. `LOOK_*`). Top kendi kalemize yaklaştıkça söner;
   * geri kayma oyuncuyu motorun yerinden ya da `LOOK_MIN_X`'ten daha geriye itmez.
   */
  const lookX = (rx: number, ins: TeamInstructions, slotX: number, inPos: boolean, rbx: number) => {
    const fade = clamp((rbx - LOOK_FADE_TO) / (LOOK_FADE_FROM - LOOK_FADE_TO), 0, 1);
    const line = inPos ? (slotX < BACK_LINE_X ? LOOK_LINE_ATTACK : 0) : LOOK_LINE_DEFEND;
    const shift = fade * (LOOK_MENTALITY * (ins.mentality - 3) + line * (ins.defensiveLine - 3));
    return shift >= 0 ? rx + shift : Math.max(rx + shift, Math.min(rx, LOOK_MIN_X));
  };

  /** Genişlik talimatının ekrandaki payı: hücum eni ortadan açılır ya da daralır (`LOOK_WIDTH`). */
  const lookWide = (ry: number, ins: TeamInstructions) =>
    clamp(0.5 + (ry - 0.5) * (1 + LOOK_WIDTH * (ins.width - 3)), 0.03, 0.97);

  /** Pas stilinin ekrandaki payı: orta saha topa yaklaşır ya da uzaklaşır (`SUPPORT_SHARE`). */
  const supportBall = (
    rx: number,
    ry: number,
    rbx: number,
    rby: number,
    passingStyle: number,
  ): [number, number] => {
    const near = 1 - len((rx - rbx) * L, (ry - rby) * W) / SUPPORT_REACH;
    if (passingStyle === 3 || near <= 0) return [rx, ry];
    const k = SUPPORT_SHARE * (3 - passingStyle);
    return [rx + (rbx - rx) * k, clamp(ry + (rby - ry) * k, 0.03, 0.97)];
  };

  /**
   * Adam adama markaj: savunan takımın saha oyuncuları en geridekinden başlayarak (dizilimdeki
   * yerine göre) alan yerine en yakın, henüz tutulmayan rakip saha oyuncusunu alır (`markOf`):
   * defans forvetleri, orta saha orta sahayı tutar.
   */
  const assignMarks = (side: Side, now: number) => {
    const home = side === "home";
    const base = home ? 0 : 11;
    const oBase = 11 - base;
    const shape = shapes[side];
    for (let slot = 1; slot < 11; slot++) {
      const rx = blockX[base + slot]!;
      const ry = blockY[base + slot]!;
      zoneX[slot] = home ? rx * L : (1 - rx) * L;
      zoneY[slot] = home ? ry * W : (1 - ry) * W;
    }
    for (let o = 0; o < 11; o++) marked[oBase + o] = 0;
    // `marked` kendi tarafımızda: bu turda sırası geçen markajcılar.
    for (let slot = 0; slot < 11; slot++) marked[base + slot] = slot === 0 ? 1 : 0;
    for (;;) {
      let pick = -1;
      let depth = Infinity;
      for (let slot = 1; slot < 11; slot++) {
        const idx = base + slot;
        if (marked[idx] || now >= offAt[idx]!) continue;
        const x = shape.slots[slot]!.x;
        if (x < depth) {
          depth = x;
          pick = slot;
        }
      }
      if (pick < 0) break;
      marked[base + pick] = 1;
      let best = -1;
      let bd = MARK_REACH;
      for (let o = 1; o < 11; o++) {
        const j = oBase + o;
        if (marked[j] || now >= offAt[j]!) continue;
        const d = len(px[j]! - zoneX[pick]!, py[j]! - zoneY[pick]!);
        if (d <= bd) {
          bd = d;
          best = j;
        }
      }
      if (best >= 0) {
        markOf[base + pick] = best;
        marked[best] = 1;
      }
    }
  };

  /**
   * Topsuz koşu (yalnızca görsel): ver-kaç, bindirme, derinlemesine koşu. Koşanın hedefi (takıma
   * göre x, y; ofsayt çizgisi sonra uygulanır) ya da null. `shapeY` yuvanın o anki y'si.
   */
  const offBallRun = (
    idx: number,
    side: Side,
    slot: { x: number; y: number },
    shapeY: number,
    rbx: number,
    rby: number,
    now: number,
  ): [number, number] | null => {
    if (possSide !== side || !freeToRun(idx, side)) return null;
    const home = side === "home";
    if (
      idx === giveGo &&
      now >= giveGoAt &&
      now - giveGoAt < GIVE_GO_SECONDS &&
      slot.x >= GIVE_GO_MIN_SLOT_X &&
      (home ? px[idx]! / L : 1 - px[idx]! / L) >= GIVE_GO_FROM
    ) {
      return [home ? giveGoX / L : 1 - giveGoX / L, home ? giveGoY / W : 1 - giveGoY / W];
    }
    // Bindirme ve derinlemesine koşu: takım topa sahipken (top ayakta ya da paslaşmada).
    const flank = rby - 0.5;
    const mode = ins[side].fullBackRuns ?? "balanced";
    if (
      mode !== "stay" &&
      slot.x <= FULLBACK_SLOT.maxX &&
      Math.abs(slot.y - 0.5) >= FULLBACK_SLOT.minY &&
      (slot.y - 0.5) * flank > 0 &&
      Math.abs(flank) >= OVERLAP_Y &&
      rbx >= OVERLAP_FROM_X &&
      (mode !== "balanced" ||
        // hashUnit4 −1…1 arasıdır: < 0 dilimlerin yarısı.
        hashUnit4(seedHash, 48 + idx, 3, Math.floor(now / OVERLAP_CYCLE)) < 0)
    ) {
      const lane = mode === "underlap" ? UNDERLAP_Y : OVERLAP_LINE_Y;
      return [rbx + OVERLAP_AHEAD / L, 0.5 + (flank > 0 ? lane : -lane)];
    }
    if (slot.x >= DEEP_RUN_SLOT_X && rbx >= DEEP_RUN_X.from && rbx <= DEEP_RUN_X.to) {
      // Çizgi boyunca çapraz, ortaya doğru.
      const k = Math.floor(now / DEEP_RUN_CYCLE);
      if (
        now - k * DEEP_RUN_CYCLE < DEEP_RUN_CYCLE * DEEP_RUN_ACTIVE &&
        (hashUnit4(seedHash, 64 + idx, 4, k) + 1) / 2 < DEEP_RUN_SHARE
      ) {
        return [1, shapeY + (shapeY < 0.5 ? DEEP_RUN_SHIFT : -DEEP_RUN_SHIFT)];
      }
    }
    return null;
  };

  const computeTargets = (now: number) => {
    updateNoise(now);
    const brawl = activeBrawl(now);
    inBrawl = brawl !== null;
    if (brawl && ringFor !== brawlPtr) {
      ringFor = brawlPtr;
      buildRing(brawl, now);
    }
    // Ölü top: sıradaki kayıt duran top (korner, serbest vuruş, penaltı, kale vuruşu) ise
    // oyuncular bekleme süresinde şimdiden ona göre dizilir; top yeri ve vuracak oyuncu onun.
    let ph = now < holdUntil ? holdPhase : phase;
    let ps = possSide;
    let sbx = bx;
    let sby = by;
    let taker = -1;
    /** Duran topu kullanacak oyuncunun gideceği yer (m). */
    let takerX = 0;
    let takerY = 0;
    /** Duran toptan (serbest vuruş, taç, aut) pası alacak arkadaş ve topun gideceği yer. */
    let setReceiver = -1;
    let setRX = 0;
    let setRY = 0;
    fetching = false;
    const next = keyframes[kIdx];
    if (
      stepping &&
      !brawl &&
      !flight &&
      next?.place &&
      now >= prevKeyT - 1e-9 &&
      (next.t - now <= (next.phase === "kickoff" ? KICKOFF_LOOKAHEAD : SET_LOOKAHEAD) ||
        // Sevinç bitince santra dizilişine yürünür, top orta noktaya taşınır.
        (phase === "goal" && now >= goalAt + CELEBRATE)) &&
      (next.phase === "kickoff") === (phase === "goal")
    ) {
      // Aynı anda art arda konan toplarda (serbest vuruştan şut) asıl yer sonuncusu.
      let j = kIdx;
      while (keyframes[j + 1]?.place && keyframes[j + 1]!.t === next.t) j++;
      const spot = keyframes[j]!;
      ph = next.phase;
      ps = spot.side;
      sbx = spot.x / 10;
      sby = spot.y / 10;
      taker = holderIdx(spot.side, spot.holder);
      takerX = sbx;
      takerY = sby;
      // Duran toptan pas: alacak arkadaş dizilirken topun gideceği yere geçer (yoksa top, ona
      // yetişsin diye bambaşka bir yere, ör. geriye gider).
      const delivery = keyframes[j + 1];
      if (
        SET_DELIVERY.has(spot.phase) &&
        delivery &&
        !delivery.place &&
        delivery.speed !== undefined &&
        delivery.side === spot.side
      ) {
        const r = holderIdx(delivery.side, delivery.holder);
        if (r >= 0 && r !== taker) {
          setReceiver = r;
          setRX = delivery.x / 10;
          setRY = delivery.y / 10;
        }
      }
      fetching = true;
      fetchX = sbx;
      fetchY = sby;
    }
    // Top dışarı giderken (taç, korner, aut) atacak oyuncu topun konacağı yere şimdiden koşar;
    // önceden top durana kadar yerinde bekliyor, atış anında metrelerce uzakta görünüyordu.
    if (
      taker < 0 &&
      stepping &&
      !brawl &&
      flight &&
      flight.receiver < 0 &&
      next?.place &&
      next.phase !== "kickoff" &&
      next.t - now <= SET_LOOKAHEAD
    ) {
      taker = holderIdx(next.side, next.holder);
      takerX = next.x / 10;
      takerY = next.y / 10;
    }
    // Kavgaya koşarak gidilir.
    tPhase = brawl ? "open" : ph;
    paceOf.fill(0);
    /** Gol sevinci sürüyor (bkz. `CELEBRATE`). */
    const celebrating = ph === "goal" && stepping && celebrant >= 0 && now < goalAt + CELEBRATE;
    // Golden sonra santrayı yenen takım yapar: diziliş baştan ona göre (sonradan yer değiştirmez).
    if (ph === "goal") ps = goalSide === "home" ? "away" : "home";
    /** Golden sonraki santraya yürüyüş: santradan `KICKOFF_EARLY` sn önce yerinde olacak hızla. */
    strollTo = ph === "kickoff" && phase === "goal" && stepping ? goalKickoffAt : -1;
    const receiverNext =
      (ph === "open" ||
        SET_DELIVERY.has(ph) ||
        (ph === "kickoff" && (next?.kickAt ?? now) < now)) &&
      !brawl
        ? nextReceiver()
        : -1;
    // Kornerde ve uzun taçta topa vuracak oyuncu: önceden dizilişteki yerinde (çoğu kez orta sahada)
    // bekliyor, top ona doğru kayıyor ve kafa 40 m'den vuruluyordu.
    const headerNext = (ph === "corner" || ph === "longThrow") && !brawl ? nextReceiver() : -1;
    if (ph === "open" && !brawl) {
      upcomingRuns(now);
    } else {
      runTo.fill(-1);
      runPace.fill(0);
    }
    const cutterNext = ph === "open" && !brawl ? nextCutter(now) : -1;
    const ask = ph === "open" && !brawl ? askFor(now) : null;
    const askerNext = ask ? nextAsker(now, ask) : -1;
    markBeaten(now);
    if (ph === "open" && !brawl) activeDuels(now);
    else duelOf.fill(null);
    if (ph === "open" && !brawl) activeClose(now);
    else closing = null;
    // Ofsayt çizgisi: her takımın en geride kalan saha oyuncusu (kendi bakışından).
    let lineHome = L;
    let lineAway = 0;
    for (let slot = 1; slot < 11; slot++) {
      if (now < offAt[slot]! && px[slot]! < lineHome) lineHome = px[slot]!;
      if (now < offAt[11 + slot]! && px[11 + slot]! > lineAway) lineAway = px[11 + slot]!;
    }
    // Top açık oyunda el değiştirdi: kontra koşusu bu andan sayılır.
    if (possSide !== regainSide) {
      regainSide = possSide;
      regainAt = ph === "open" ? now : -Infinity;
      regainX = bx;
    }

    for (const side of SIDES) {
      const team = teams[side];
      const home = side === "home";
      const base = home ? 0 : 11;
      const rbx = home ? sbx / L : 1 - sbx / L;
      const rby = home ? sby / W : 1 - sby / W;
      const inPos = side === ps;
      const oppLine = home ? 1 - lineAway / L : lineHome / L;
      const tIns = ins[side];

      // Baskı: topa en yakın 1 (yoğun preste 2) saha oyuncusu, top `PRESS_REACH` içindeyse.
      let press1 = -1;
      let press2 = -1;
      /** Yoğun pres yoksa ikinci en yakın topa basmaz, arkada kapatır (`COVER_DIST`). */
      let cover = -1;
      /** Top kendi ceza sahamızın içinde ya da hemen önünde: topa çıkılır, ikinci oyuncu örter. */
      const danger = !inPos && rbx < BOX_PRESS.x && Math.abs(rby - 0.5) < BOX_PRESS.y;
      const lost = !inPos && ph === "open" && now - regainAt < LOSS_SECONDS;
      const chasing = lost && tIns.onLoss === "press";
      const retreating = lost && tIns.onLoss === "regroup";
      if (!inPos && ph === "open") {
        let d1 = Infinity;
        let d2 = Infinity;
        for (let slot = 1; slot < 11; slot++) {
          const idx = base + slot;
          if (now >= offAt[idx]! || isBeaten(idx, now)) continue;
          const dx = px[idx]! - bx;
          const dy = py[idx]! - by;
          const d = dx * dx + dy * dy;
          if (d < d1) {
            d2 = d1;
            press2 = press1;
            d1 = d;
            press1 = idx;
          } else if (d < d2) {
            d2 = d;
            press2 = idx;
          }
        }
        const reach = chasing ? LOSS_REACH : PRESS_REACH + PRESS_REACH_STEP * (tIns.pressing - 3);
        if (d1 > reach * reach || (retreating && !danger)) {
          press1 = -1;
          press2 = -1;
        } else if ((tIns.pressing < 4 && !chasing) || danger) {
          if (rbx < COVER_MAX_X) cover = press2;
          press2 = -1;
        }
      }
      if (!inPos) defendBlock(side, rbx, rby, now);
      for (let slot = 0; slot < 11; slot++) markOf[base + slot] = -1;
      if (!inPos && ph === "open" && !brawl) {
        if (tIns.marking === "man") assignMarks(side, now);
        // Yakın ve çift markaj: görevli kendi yarısında alanını bırakır, adamına yapışır.
        for (const [marker, target] of duties[side]) {
          const man = 11 - base + target;
          const deep = home ? px[man]! / L : 1 - px[man]! / L;
          if (now < offAt[man]! && deep < DUTY_MAX_X) markOf[base + marker] = man;
        }
      }
      // Kontra: top kendi yarımızda ya da orta sahada yeni kazanıldıysa öndekiler ileri koşar.
      const counterRun =
        inPos && ph === "open" && onBreak(side, now)
          ? COUNTER_RUN[tIns.transition ?? "balanced"] + COUNTER_RUN_INTENT * intent[side]
          : 0;

      // Kanattaki alıcıya aynı çizgiye yığılmadan iç koridordan
      // bir üçüncü oyuncu eşlik etsin. Önceden atanmış koşuyu ezme.
      let third = -1,
        thirdX = 0,
        thirdY = 0,
        wingX = 0,
        wingY = 0;
      if (
        inPos &&
        ph === "open" &&
        !brawl &&
        !closing &&
        holder >= 0 &&
        receiverNext >= 0 &&
        next?.speed === BALL_SPEED.pass &&
        !next.stray &&
        next.phase === "open"
      ) {
        const [ex, ey] = landingOf(kIdx);
        const depth = home ? ex / L : 1 - ex / L,
          width = home ? ey / W : 1 - ey / W;
        if (depth > 0.33 && depth < 0.88 && Math.abs(width - 0.5) > 0.21) {
          wingX = depth;
          wingY = width;
          thirdX = depth + (counterRun > 0 ? 0.055 : -0.04);
          thirdY =
            width + (width > 0.5 ? -1 : 1) * (tIns.fullBackRuns === "underlap" ? 0.25 : 0.17);
          let best = 19;
          for (let z = base + 1; z < base + 11; z++) {
            if (
              z === holder ||
              z === receiverNext ||
              z === giveGo ||
              now >= offAt[z]! ||
              runTo[z]! >= 0 ||
              duelOf[z] ||
              !freeToRun(z, side) ||
              shapes[side].slots[z - base]!.x < 0.34
            )
              continue;
            const gap = len(
              (home ? thirdX : 1 - thirdX) * L - px[z]!,
              (home ? thirdY : 1 - thirdY) * W - py[z]!,
            );
            if (gap < best) {
              third = z;
              best = gap;
            }
          }
        }
      }
      for (let slot = 0; slot < 11; slot++) {
        const idx = base + slot;
        // Oyunda işi olan tam hızla koşar (bkz. `move`); ötekiler yerine tempoyla gider.
        rush[idx] =
          brawl ||
          idx === taker ||
          idx === setReceiver ||
          idx === holder ||
          (flight !== null && idx === flight.receiver) ||
          idx === receiverNext ||
          idx === cutterNext ||
          idx === askerNext ||
          duelOf[idx] !== null ||
          (closing !== null && (idx === closers[0] || idx === closers[1])) ||
          (idx === press1 && (danger || chasing || tIns.pressing >= PRESS_SPRINT)) ||
          (retreating && slot > 0 && (home ? px[idx]! / L : 1 - px[idx]! / L) > rbx) ||
          (idx === cover && danger) ||
          idx === press2 ||
          markOf[idx]! >= 0 ||
          (counterRun >= COUNTER_RUN.direct && runners[side][slot])
            ? 1
            : idx === cover
              ? 2
              : 0;
        if (now >= offAt[idx]!) {
          // Kırmızı kart: orta çizgi hizasında kenara yürür.
          tx[idx] = L / 2 + (home ? -4 : 4) + slot * 0.3;
          ty[idx] = 0.3;
          continue;
        }
        if (brawl) {
          brawlTarget(idx, now);
          continue;
        }
        if (celebrating) {
          if (idx === celebrant) {
            tx[idx] = cornerX;
            ty[idx] = cornerY;
            paceOf[idx] = CELEBRATE_PACE;
            continue;
          }
          const j = joins[idx]!;
          if (j >= 0) {
            // Golü atanın çevresinde toplanır (halkada yeri sırasına göre).
            const a = (j / CELEBRATE_MAX) * 2 * Math.PI;
            tx[idx] = clamp(px[celebrant]! + Math.cos(a) * CELEBRATE_RING, 0.5, L - 0.5);
            ty[idx] = clamp(py[celebrant]! + Math.sin(a) * CELEBRATE_RING, 0.3, W - 0.3);
            paceOf[idx] = CELEBRATE_JOIN_PACE;
            continue;
          }
          if (side !== goalSide) {
            if (slot === 0) {
              // Yenen kaleci topu ağdan almaya gider.
              tx[idx] = clamp(bx, 0.5, L - 0.5);
              ty[idx] = clamp(by, 0.3, W - 0.3);
            } else {
              const [rx, ry] = kickoffRel(side, slot, false, ps);
              setTarget(idx, home, rx, ry);
            }
            paceOf[idx] = CONCEDE_PACE;
            continue;
          }
        }
        if (idx === taker) {
          // Duran topu kullanacak oyuncu topun konacağı yere.
          tx[idx] = clamp(takerX, 0.5, L - 0.5);
          ty[idx] = clamp(takerY, 0.3, W - 0.3);
          continue;
        }
        if (idx === setReceiver) {
          tx[idx] = clamp(setRX, 0.5, L - 0.5);
          ty[idx] = clamp(setRY, 0.3, W - 0.3);
          continue;
        }
        if (!fetching && (idx === holder || (holder < 0 && flight && idx === flight.receiver))) {
          // Topu taşıyan sıradaki noktaya, pası alacak oyuncu topun gideceği yere.
          // Top henüz ayağında değilse önce topa gider.
          const controls = idx === holder && controlledBy === holder;
          const ct = controls ? carryTarget() : null;
          let stay: [number, number] | null = null;
          if (controls && !ct) {
            // Topu taşımıyor: ilk dokunuşun yerinde pası bekler.
            if (holdFor !== idx) {
              holdFor = idx;
              holdX = px[idx]!;
              holdY = py[idx]!;
            }
            stay = [holdX, holdY];
          } else if (ct) {
            holdFor = -1;
          }
          let lead: [number, number] | null = null;
          if (!controls && idx === holder && (rvx !== 0 || rvy !== 0)) {
            // Yuvarlanan topun önüne koşar (top yavaşladığı için varış süresinin bir kısmı kadar).
            const tau = clamp(len(px[idx]! - bx, py[idx]! - by) / speed[idx]!, 0, 1.5) * LEAD;
            lead = [bx + rvx * tau, by + rvy * tau];
          }
          // Pası hazırlarken yakın rakiple top arasına gir. Yalnız top
          // ayaktayken ve sonraki kayıt açık oyun yer pasıysa.
          if (
            stay &&
            ph === "open" &&
            next?.speed === BALL_SPEED.pass &&
            !next.stray &&
            !next.place &&
            next.phase === "open" &&
            !duelOf[idx]
          ) {
            const baseOpp = home ? 11 : 0;
            let closest = 3.8;
            for (let z = baseOpp + 1; z < baseOpp + 11; z++) {
              if (now >= offAt[z]!) continue;
              const dx = holdX - px[z]!,
                dy = holdY - py[z]!,
                d = len(dx, dy);
              if (d < 0.1 || d >= closest) continue;
              closest = d;
              const slip = Math.min(0.95, (3.8 - d) * 0.45);
              stay = [holdX + (slip * dx) / d, holdY + (slip * dy) / d];
            }
          }
          const [ax, ay] =
            ct ?? stay ?? lead ?? (holder < 0 && flight ? [flight.ex, flight.ey] : [bx, by]);
          tx[idx] = clamp(ax, 0.5, L - 0.5);
          ty[idx] = clamp(ay, 0.3, W - 0.3);
          continue;
        }
        // Sıradaki pasın alıcısı olduğunda da duvar koşusunu tamamla.
        // Pas çıkmadan çizgiyi aşma. Sonrasında hedefi uçuş belirler.
        if (
          ph === "open" &&
          inPos &&
          idx === giveGo &&
          returnIndex >= kIdx &&
          runTo[idx] === returnIndex &&
          freeToRun(idx, side) &&
          len(giveGoX - keyframes[returnIndex]!.x / 10, giveGoY - keyframes[returnIndex]!.y / 10) <
            14
        ) {
          const line = Math.max(0.5, 1 - oppLine, rbx) * L;
          tx[idx] = home ? Math.min(giveGoX, line) : Math.max(giveGoX, L - line);
          ty[idx] = giveGoY;
          rush[idx] = 1;
          continue;
        }
        if (runTo[idx]! >= 0 && idx !== receiverNext) {
          // Sonraki paslardan birini alacak: topun gideceği yere önceden, yetişecek hızla koşar.
          const run = keyframes[runTo[idx]!]!;
          const [lx, ly] = landingOf(runTo[idx]!);
          tx[idx] = clamp(lx, 0.5, L - 0.5);
          ty[idx] = clamp(ly, 0.3, W - 0.3);
          const due = Math.max(0.5, (run.kickAt ?? run.t) + RUN_DUE - now);
          const gap = len(tx[idx]! - px[idx]!, ty[idx]! - py[idx]!);
          runPace[idx] = clamp(gap / due / (speed[idx]! * fatigue[idx]!), CRUISE_PACE, 1);
          continue;
        }
        if (idx === receiverNext) {
          // Pas gelmeden önce boşa koşu: topun gideceği yere.
          const next = keyframes[kIdx]!;
          const [x, y] =
            next.speed === BALL_SPEED.pass && ph === "open"
              ? landingOf(kIdx)
              : [next.x / 10, next.y / 10];
          tx[idx] = clamp(x, 0.5, L - 0.5);
          ty[idx] = clamp(y, 0.3, W - 0.3);
          continue;
        }
        if (idx === headerNext) {
          // Vuruşa kadar topun geleceği yerin gerisinde bekler, top gelirken oraya girer.
          const next = keyframes[kIdx]!;
          const back = startOf(next, prevKeyT) - now > HEADER_RUN.before ? HEADER_RUN.back : 0;
          tx[idx] = clamp(next.x / 10 - (home ? back : -back), 0.5, L - 0.5);
          ty[idx] = clamp(next.y / 10, 0.3, W - 0.3);
          continue;
        }
        const duelNow = duelOf[idx];
        if (duelNow && idx !== holder) {
          // İkili mücadeleye giren savunmacı: top mücadeleye gireceği rakipteyse (ya da ona
          // gidiyorsa) topa, değilse o rakibe koşar. Önceden hep topun o anki yerine koşuyordu:
          // top mücadeleden önce o rakibe pas gidince savunmacı yanlış yöne koşuyor, top kapma
          // topun metrelerce uzağında görünüyor, top kazanan oyuncu sonradan topa kayıyordu.
          let [dx, dy] = flight ? [flight.ex, flight.ey] : [bx, by];
          const carrier = duelNow.carrier;
          const ballFor = flight ? flight.receiver : holder;
          if (carrier !== undefined && carrier !== ballFor && now < offAt[carrier]!) {
            [dx, dy] = [px[carrier]!, py[carrier]!];
          }
          tx[idx] = clamp(dx, 0.5, L - 0.5);
          ty[idx] = clamp(dy, 0.3, W - 0.3);
          continue;
        }
        if (closing && idx !== holder && (idx === closers[0] || idx === closers[1])) {
          // Şut yerine çıkan: topun geleceği yerle kalenin ortası arasında.
          const cx = closing.x / 10;
          const cy = closing.y / 10;
          const gx = (home ? 0 : L) - cx;
          const gy = W / 2 - cy;
          const d = Math.max(len(gx, gy), 1e-6);
          const gap = idx === closers[0] ? closing.gap : closing.gap + CLOSE.cover;
          tx[idx] = clamp(cx + (gx / d) * gap, 0.5, L - 0.5);
          ty[idx] = clamp(cy + (gy / d) * gap, 0.3, W - 0.3);
          continue;
        }
        if (idx === askerNext) {
          // Kesilecek pası isteyen arkadaş: pas yoluna koşar.
          const [sx, sy] = askSpot(idx, ask!);
          tx[idx] = clamp(sx, 0.5, L - 0.5);
          ty[idx] = clamp(sy, 0.3, W - 0.3);
          continue;
        }
        if (idx === cutterNext) {
          // Pası okuyan savunmacı: topu keseceği yere (motorun kesme noktası) koşar.
          const next = keyframes[kIdx]!;
          const [cx, cy] = cutPoint(holder, idx, next.x / 10, next.y / 10, now) ?? [
            next.x / 10,
            next.y / 10,
          ];
          tx[idx] = clamp(cx, 0.5, L - 0.5);
          ty[idx] = clamp(cy, 0.3, W - 0.3);
          continue;
        }
        if (ph === "kickoff" || ph === "goal") {
          const [rx, ry] = kickoffRel(side, slot, false, ps);
          setTarget(idx, home, rx, ry);
          continue;
        }
        if (slot === 0) {
          // Kaleci: topla direkler arasındaki açının ortasında (`keeperSpot`).
          const [kx, ky] = keeperSpot(rbx * L, rby * W, ph, !inPos);
          setTarget(idx, home, kx / L, ky / W);
          continue;
        }
        const shape = shapes[side];
        const s = shape.slots[slot]!;
        let rx: number;
        let ry: number;
        const mark = markOf[idx]!;
        if (inPos) {
          rx = lookX(
            attackX(s, styled[side][slot]!, tIns, rbx, team.strength),
            tIns,
            s.x,
            true,
            rbx,
          );
          ry = lookWide(attackY(s, styled[side][slot]!, tIns, rbx), tIns);
          if (runners[side][slot]) rx += counterRun;
          else if (s.x < FORWARD_X && s.x >= BACK_LINE_X) {
            [rx, ry] = supportBall(rx, ry, rbx, rby, tIns.passingStyle);
          }
          if (personal[side][slot]?.freeRole && !subbed[idx] && rbx >= COUNTER_FROM_X - 0.2) {
            rx += (rbx - rx) * ROAM_SHARE;
            ry += (rby - ry) * ROAM_SHARE;
          }
        } else if (mark >= 0) {
          // Adam adama: adamının kale tarafında, yapışık.
          const gx = home ? 0 : L;
          const dx = gx - px[mark]!;
          const dy = W / 2 - py[mark]!;
          const d = Math.max(len(dx, dy), 1e-6);
          const mx = px[mark]! + (dx / d) * MARK_GAP;
          const my = py[mark]! + (dy / d) * MARK_GAP;
          rx = home ? mx / L : 1 - mx / L;
          ry = home ? my / W : 1 - my / W;
        } else {
          rx = blockX[idx]!;
          ry = blockY[idx]!;
        }
        rx += 0.012 * noiseX[idx]!;
        ry += 0.02 * noiseY[idx]!;
        // Bek, top çizgiye varmadan bindirmeye başlar. İçten bindirmede
        // üçüncü adam bekle aynı şeride girmesin.
        const flankRun =
          wingX > 0 && s.x <= FULLBACK_SLOT.maxX && Math.abs(s.y - 0.5) >= FULLBACK_SLOT.minY;
        const run =
          inPos && ph === "open"
            ? offBallRun(idx, side, s, ry, flankRun ? wingX : rbx, flankRun ? wingY : rby, now)
            : null;
        if (idx === third) {
          rx = thirdX;
          ry = thirdY;
          rush[idx] = 1;
        } else if (run) {
          [rx, ry] = run;
          rush[idx] = 1;
        }
        // Kanattan (köşeye yakın) serbest vuruşta da ceza sahası dolar: savunma çizgi tutar, hücum
        // ofsayta düşmeden çizginin önünde bekler.
        const wideFreeKick =
          ph === "freeKick" &&
          (inPos ? rbx : 1 - rbx) >= WIDE_FK_X &&
          Math.abs(rby - 0.5) >= WIDE_FK_Y;
        if (ph === "corner" || ph === "longThrow" || wideFreeKick) {
          const known = box[side];
          const weights = known
            ? inPos
              ? known.attack
              : known.defend
            : inPos
              ? team.aerialTargets
              : team.defendWeights[OWN_BOX_KEY]!;
          const r = rankIn(weights, slot);
          if ((inPos && weights[slot]! > 0 && r < 5) || (!inPos && r < 6)) {
            if (wideFreeKick) {
              rx = inPos ? 1 - WIDE_FK_LINE - 0.01 : WIDE_FK_LINE + 0.006 * (r % 2);
              ry = WIDE_FK_SPREAD.from + WIDE_FK_SPREAD.step * (inPos ? r + 0.5 : r);
            } else {
              rx = inPos ? 0.9 + 0.012 * (r % 2) : 0.025 + 0.02 * (r % 3);
              ry = 0.38 + 0.06 * r;
            }
          }
        } else if (ph === "penalty") {
          // Penaltıda ceza sahasında yalnızca atan ve kaleci.
          rx = inPos ? Math.min(rx, 0.82) : Math.max(rx, 0.18);
        } else if (inPos) {
          // Ofsayt: son savunmacının gerisinde (top daha ilerideyse topun hizasına kadar).
          const line = Math.max(1 - oppLine, rbx);
          if (rx > line) rx = line;
        }
        if (!inPos && ph === "open" && isBeaten(idx, now)) {
          // Geçildi: önce dengesini toplar, sonra topla kalesi arasına girmeye koşar.
          if (now < beatenAt[idx]! + BEATEN.stumble) paceOf[idx] = BEATEN.pace;
          else rush[idx] = 1;
          const goalward = clamp(rbx - 0.03, 0.02, 1);
          rx = goalward;
          ry = rby + (0.5 - rby) * 0.15;
        } else if (idx === press1) {
          // Basan topun dibine girer; karşılayan topla kalesi arasında mesafe bırakır.
          const gap = danger ? BOX_PRESS.gap : 1.26 + STAND_OFF * Math.max(0, 3 - tIns.pressing);
          const gx = -rbx * L;
          const gy = (0.5 - rby) * W;
          const d = Math.max(len(gx, gy), 1e-6);
          rx = rbx + (gx / d) * (gap / L);
          ry = rby + (gy / d) * (gap / W);
        } else if (idx === press2) {
          rx = rbx - 0.04;
          ry = rby + (ry > rby ? 0.05 : -0.05);
        } else if (idx === cover) {
          // Topla kendi kalesinin ortası arasında, topun gerisinde.
          const gx = -rbx * L;
          const gy = (0.5 - rby) * W;
          const d = Math.max(len(gx, gy), 1e-6);
          const back = danger ? BOX_PRESS.cover : COVER_DIST;
          rx = rbx + (gx / d) * (back / L);
          ry = rby + (gy / d) * (back / W);
        }
        setTarget(idx, home, rx, ry);
        if (ph === "freeKick" && !inPos) {
          // Serbest vuruşta rakip topa 9,15 m'den yaklaşamaz.
          const ddx = tx[idx]! - sbx;
          const ddy = ty[idx]! - sby;
          const d = len(ddx, ddy);
          if (d < 9.15) {
            if (d > 0.01) {
              tx[idx] = clamp(sbx + (ddx * 9.15) / d, 0.5, L - 0.5);
              ty[idx] = clamp(sby + (ddy * 9.15) / d, 0.3, W - 0.3);
            }
            // Saha kenarına sıkışırsa (ya da tam üstündeyse) kendi kalesi yönünde geri çekilir.
            if (len(tx[idx]! - sbx, ty[idx]! - sby) < 9) {
              tx[idx] = clamp(sbx + (home ? -9.15 : 9.15), 0.5, L - 0.5);
            }
          }
        }
      }
    }
    if (stepping && ph === "open") {
      // Tutan yerden pas rakibin içinden geçmesin: yolda kalan savunmacı topu kaçırmış gibi yana
      // açılır (motor pasın tuttuğunu zaten bilir; sonuç değişmez).
      const next = keyframes[kIdx];
      const toMate = flight
        ? !flight.apex && flight.receiver >= 0 && flight.receiverSide === possSide
        : receiverNext >= 0 &&
          !!next &&
          next.speed === BALL_SPEED.pass &&
          startOf(next, prevKeyT) - now < LANE.ahead;
      if (toMate) {
        const [ex, ey] = flight ? [flight.ex, flight.ey] : [next!.x / 10, next!.y / 10];
        const [lx, ly] = [ex - bx, ey - by];
        const long = len(lx, ly);
        const rivals = possSide === "home" ? 11 : 0;
        // Kale önünde savunmacı yerini bırakmaz: şuta çıkar, örter (`BOX_PRESS`).
        const deep = possSide === "home" ? L - ex : ex;
        if (long > 6 && deep > LANE.guard)
          for (let idx = rivals + 1; idx < rivals + 11; idx++) {
            if (now >= offAt[idx]! || duelOf[idx] || idx === cutterNext) continue;
            // Yakın markajdaki adamını bırakmaz.
            if (duties[possSide === "home" ? "away" : "home"].some(([m]) => m === idx % 11))
              continue;
            const [ox, oy] = [px[idx]! - bx, py[idx]! - by];
            const along = (ox * lx + oy * ly) / long;
            const off = (oy * lx - ox * ly) / long;
            if (along < 1.5 || along > long - 1.5 || Math.abs(off) > LANE.near) continue;
            const side = off < 0 ? -1 : 1;
            const reach = LANE.clear * side - off;
            tx[idx] = clamp(px[idx]! - (ly / long) * reach, 0.5, L - 0.5);
            ty[idx] = clamp(py[idx]! + (lx / long) * reach, 0.3, W - 0.3);
            rush[idx] = 1;
          }
      }
    }
    // Ölü topta bekleyenler yerinde hafifçe kıpırdanır (`WANDER_*`): önceden golden, fauldan,
    // karttan ve sakatlıktan sonra yerine varan oyuncu 30–60 sn hiç kıpırdamıyordu.
    if (stepping && ph !== "open" && !brawl) {
      for (let idx = 0; idx < N; idx++) {
        // Kaleci kalesinin önündeki yerinde kalır (`keeperSpot`).
        if (idx % 11 === 0 || rush[idx] || idx === taker || idx === setReceiver) continue;
        if (now >= offAt[idx]!) continue;
        if (celebrating && (idx === celebrant || joins[idx]! >= 0)) continue;
        // Santrada baraj yok: orta yuvarlağın çevresindekiler de kıpırdanır.
        const clear = ph === "kickoff" || ph === "goal" ? WANDER_CLEAR_KICKOFF : WANDER_CLEAR;
        if (len(tx[idx]! - sbx, ty[idx]! - sby) < clear) continue;
        const ph0 = idx * 0.37;
        tx[idx] = clamp(tx[idx]! + WANDER_AMP * tri(now * WANDER_HZ + ph0), 0.5, L - 0.5);
        ty[idx] = clamp(
          ty[idx]! + WANDER_AMP * tri(now * WANDER_HZ * 0.71 + ph0 * 1.7 + 0.25),
          0.3,
          W - 0.3,
        );
      }
    }
  };

  const move = (now: number) => {
    updateFatigue(now);
    const open = tPhase === "open";
    const pace = tPhase === "goal" || tPhase === "kickoff" ? WALK : open ? 1 : JOG;
    for (let idx = 0; idx < N; idx++) {
      const dx = tx[idx]! - px[idx]!;
      const dy = ty[idx]! - py[idx]!;
      const cvx = vx[idx]!;
      const cvy = vy[idx]!;
      const d2 = dx * dx + dy * dy;
      // Hedefinde ve duran oyuncu: hesap yok.
      if (d2 < 1e-4 && cvx === 0 && cvy === 0) continue;
      let p = now >= offAt[idx]! ? 0.35 : pace;
      if (now < offAt[idx]!) {
        if (paceOf[idx]! > 0) p = paceOf[idx]!;
        else if (strollTo > 0 && strollTo < Infinity) {
          // Santraya `KICKOFF_EARLY` sn kala yerinde olacak hız (yürüyüş ile ağır adım arası).
          const left = strollTo - KICKOFF_EARLY - now;
          const v = speed[idx]! * fatigue[idx]!;
          p = left > 0.5 && v > 0 ? clamp(Math.sqrt(d2) / (left * v), STROLL, WALK) : WALK;
        }
      }
      let invArrive = INV_ARRIVE;
      if (open && p === 1 && rush[idx] !== 1) {
        // Tempo: işi olmayan oyuncu yerine jogla gider; topa yaklaştıkça ya da yerinden çok
        // uzak düştükçe hızlanır (gerçek maçta oyuncular zamanın çoğunu yürüyüp jogla geçirir).
        const toBall = len(px[idx]! - bx, py[idx]! - by);
        const near =
          rush[idx] === 2
            ? 0
            : clamp((PACE_BALL_FAR - toBall) / (PACE_BALL_FAR - PACE_BALL_NEAR), 0, 1);
        const gap = Math.sqrt(d2);
        const late = clamp((gap - PACE_GAP_NEAR) / (PACE_GAP_FAR - PACE_GAP_NEAR), 0, 1);
        // Kendi kalesine doğru geri koşu hızlı, ileri çıkış sakin.
        const back = idx < 11 ? dx < 0 : dx > 0;
        p = Math.max(
          CRUISE_PACE + (1 - CRUISE_PACE) * near,
          CRUISE_PACE + ((back ? RECOVER_PACE : ADVANCE_PACE) - CRUISE_PACE) * late,
        );
        if (runPace[idx]! > p) p = runPace[idx]!;
        if (p < 1) invArrive = INV_CRUISE_ARRIVE;
      }
      let vmax = speed[idx]! * fatigue[idx]! * p;
      if (idx === holder) vmax *= carry[idx]!;
      // Temas noktasına son adımda tam hızla dalıp topu geçme.
      // Bir sonraki hız değişiminde durabilecek mesafeyi bırak.
      let approach = vmax;
      if (
        open &&
        flight?.receiver === idx &&
        !flight.fetch &&
        !flight.apex &&
        !flight.bounce &&
        flight.t1 > now - dt &&
        d2 > 0
      ) {
        const brake = accel[idx]! * dt * 0.5;
        approach = Math.min(
          vmax,
          Math.sqrt(brake * brake + 2 * accel[idx]! * Math.sqrt(d2)) - brake,
        );
      }
      let ax = -cvx;
      let ay = -cvy;
      if (d2 >= 1e-4) {
        const dist = Math.sqrt(d2);
        const desired = Math.min(dist * invArrive, approach) / dist;
        ax += dx * desired;
        ay += dy * desired;
      }
      const amax = accel[idx]! * dt;
      const da2 = ax * ax + ay * ay;
      if (da2 > amax * amax) {
        const k = amax / Math.sqrt(da2);
        ax *= k;
        ay *= k;
      }
      let nvx = cvx + ax;
      let nvy = cvy + ay;
      const v2 = nvx * nvx + nvy * nvy;
      if (v2 > vmax * vmax) {
        const k = vmax / Math.sqrt(v2);
        nvx *= k;
        nvy *= k;
      } else if (v2 < 1e-6) {
        nvx = 0;
        nvy = 0;
      }
      vx[idx] = nvx;
      vy[idx] = nvy;
      px[idx] = px[idx]! + nvx * dt;
      py[idx] = py[idx]! + nvy * dt;
    }
  };

  /** `roll`: son çağrıdan beri geçen süre (s); 0 ise top kendiliğinden yuvarlanmaz. */
  const moveBall = (now: number, roll: number) => {
    // Direğe çarpan şut: konum saniyede 2 kez örneklendiği için çarpma anına en yakın örnekte top
    // direkte kaydedilir (ya çarpmadan hemen önceki ya da hemen sonraki örnek; sekme ona göre
    // başlar). Yoksa top direğe değmeden yön değiştirmiş görünür.
    if (stepping && flight?.bounce && !flight.snapped && now < flight.t1) {
      if (flight.t1 - now <= dt / 2) {
        bx = flight.ex;
        by = flight.ey;
        bz = flight.z1 ?? 0;
        flight.snapped = true;
        return;
      }
    }
    if (flight) {
      const f =
        flight.t1 > flight.t0 ? clamp((now - flight.t0) / (flight.t1 - flight.t0), 0, 1) : 1;
      if (f >= 1) {
        const bounced = flight.bounce !== undefined;
        land(flight, stepping ? now : undefined);
        // Sekme bu adımda başladı: topun sekme üzerindeki yeri hemen hesaplanır.
        if (bounced) moveBall(now, 0);
        return;
      }
      const s = f + flight.ease * f * (1 - f);
      bx = flight.sx + (flight.ex - flight.sx) * s;
      by = flight.sy + (flight.ey - flight.sy) * s;
      const z0 = flight.z0 ?? 0;
      bz = z0 + ((flight.z1 ?? 0) - z0) * s + (flight.apex ? 4 * flight.apex * f * (1 - f) : 0);
      return;
    }
    bz = 0;
    // Kavgada top faulün yerinde bekler.
    if (inBrawl) return;
    // Çizgiden çıkan top (aut, taç) önce bir süre dışarıda kalır, sonra yerine taşınır.
    const resting = phase === "out" && now < prevKeyT + OUT_REST;
    if (fetching && roll > 0 && !resting) {
      // Ölü top duran topun yerine taşınır.
      const d = len(fetchX - bx, fetchY - by);
      const k = d > 0 ? Math.min(1, (FETCH_SPEED * roll) / d) : 1;
      bx += (fetchX - bx) * k;
      by += (fetchY - by) * k;
      return;
    }
    if (holder < 0) return;
    // Top ayakta: oyuncu topa ulaşınca top ayağındadır ve onunla, hücum yönünde biraz önde gider.
    // Ulaşana dek top uçuştaki yönünde yuvarlanıp yavaşlar (geri dönmez); oyuncu topa koşar.
    if (controlledBy !== holder) {
      const d = len(px[holder]! - bx, py[holder]! - by);
      const v = len(rvx, rvy);
      // Topun önündeki oyuncu hızlı gelen topa bir adım çıkar; arkasında kalan topa yetişmeli.
      const ahead = (px[holder]! - bx) * rvx + (py[holder]! - by) * rvy > 0;
      if (d > CONTROL + (ahead ? CATCH_PER_SPEED * v : 0)) {
        if (roll > 0 && phase === "open" && v > 0) {
          const nv = Math.max(0, v - FRICTION * roll);
          // Bu adımda alınan yol: ortalama hız × süre (durursa yalnızca durana kadar).
          const run = nv > 0 ? ((v + nv) / 2) * roll : (v * v) / (2 * FRICTION);
          bx = clamp(bx + (rvx / v) * run, 0, L);
          by = clamp(by + (rvy / v) * run, 0, W);
          rvx = (rvx / v) * nv;
          rvy = (rvy / v) * nv;
        }
        return;
      }
      controlledBy = holder;
      // İlk dokunuş: top geldiği yönde biraz öne alınır, oyuncu orada durur.
      holdFor = holder;
      holdX = clamp(px[holder]! + (v > 0 ? (rvx / v) * firstTouch : 0), 0.5, L - 0.5);
      holdY = clamp(py[holder]! + (v > 0 ? (rvy / v) * firstTouch : 0), 0.3, W - 0.3);
      rvx = 0;
      rvy = 0;
    }
    const dir = holder < 11 ? 1 : -1;
    bx = clamp(px[holder]! + 0.6 * dir, 0, L);
    by = py[holder]!;
  };

  const resetToKickoff = (taker: number) => {
    for (const side of SIDES) {
      for (let slot = 0; slot < 11; slot++) {
        const idx = sideIndex(side) * 11 + slot;
        const [rx, ry] = kickoffRel(side, slot, idx === taker, possSide);
        setTarget(idx, side === "home", rx, ry);
        px[idx] = tx[idx]!;
        py[idx] = ty[idx]!;
        vx[idx] = 0;
        vy[idx] = 0;
      }
    }
  };

  const applyTimeline = (now: number) => {
    while (insPtr < input.insChanges.length && input.insChanges[insPtr]!.t <= now) {
      const ch = input.insChanges[insPtr++]!;
      ins[ch.side] = ch.ins;
      restyle(ch.side);
      pickRunners(ch.side);
    }
    while (shapePtr < shapeChanges.length && shapeChanges[shapePtr]!.t <= now) {
      const ch = shapeChanges[shapePtr++]!;
      shapes[ch.side] = ch.shape;
      restyle(ch.side);
      pickRunners(ch.side);
    }
    while (subPtr < input.subs.length && input.subs[subPtr]!.t <= now) {
      const s = input.subs[subPtr++]!;
      const idx = sideIndex(s.side) * 11 + s.slot;
      if (!subbed[idx]) {
        subbed[idx] = 1;
        restyle(s.side);
      }
      setPlayer(idx, s.player);
      pickRunners(s.side);
      // Yedek kenar çizgisinden (orta çizgi hizası) girer.
      px[idx] = L / 2 + (s.side === "home" ? -3 : 3);
      py[idx] = 0.5;
      vx[idx] = 0;
      vy[idx] = 0;
    }
    while (boxPtr < boxTimeline.length && boxTimeline[boxPtr]!.t <= now) {
      const b = boxTimeline[boxPtr++]!;
      box[b.side] = b;
    }
    while (dutyPtr < markDuties.length && markDuties[dutyPtr]!.t <= now) {
      const duty = markDuties[dutyPtr++]!;
      duties[duty.side] = duty.pairs;
    }
    // Yeni talimatlar o an sahadaki oyunculara aittir (aynı andaki değişikliklerden sonra).
    while (personalPtr < personalChanges.length && personalChanges[personalPtr]!.t <= now) {
      const ch = personalChanges[personalPtr++]!;
      personal[ch.side] = ch.personal;
      subbed.fill(0, sideIndex(ch.side) * 11, sideIndex(ch.side) * 11 + 11);
      restyle(ch.side);
    }
  };

  const coords = (fx: Float64Array, fy: Float64Array, base: number): number[] => {
    const out = new Array<number>(22);
    for (let slot = 0; slot < 11; slot++) {
      const x = fx[base + slot]!;
      const y = fy[base + slot]!;
      out[2 * slot] = Math.round((x < 0 ? 0 : x > L ? L : x) * 10);
      out[2 * slot + 1] = Math.round((y < 0 ? 0 : y > W ? W : y) * 10);
    }
    return out;
  };

  const snapshot = (
    t: number,
    fx: Float64Array,
    fy: Float64Array,
    ballX: number,
    ballY: number,
    ballZ: number,
  ): PositionFrame => {
    const height = Math.round(ballZ * 10);
    return {
      t: Math.round(t * 10) / 10,
      ball: [
        Math.round(clamp(ballX, -BALL_MARGIN, L + BALL_MARGIN) * 10),
        Math.round(clamp(ballY, -BALL_MARGIN, W + BALL_MARGIN) * 10),
      ],
      ...(height > 0 ? { ballHeight: height } : {}),
      home: coords(fx, fy, 0),
      away: coords(fx, fy, 11),
    };
  };

  // --- Adım adım ---
  const frames: PositionFrame[] = [];
  const snapshots: PositionFrame[] = [];
  let eIdx = 0;
  const ix = new Float64Array(N);
  const iy = new Float64Array(N);
  let prevBX = bx;
  let prevBY = by;
  let prevBZ = bz;
  let prevT = 0;

  processKeyframes(0);
  resetToKickoff(holder);
  moveBall(0, 0);
  let halfDone = false;

  if (!recordFrames) {
    // Hızlı yol (denge simülasyonu, testler): adım adım hareket yok; her olay anında oyuncular
    // doğrudan hedef konumlarında (takım şekli, baskı, duran top dizilişi), top izinde.
    let last = 0;
    for (; eIdx < eventTimes.length; eIdx++) {
      const te = eventTimes[eIdx]!;
      const now = Math.min(end, Math.max(last, te));
      last = now;
      applyTimeline(now);
      processKeyframes(now);
      if (!halfDone && now >= half) {
        halfDone = true;
        resetToKickoff(holder);
      }
      computeTargets(now);
      px.set(tx);
      py.set(ty);
      moveBall(now, 0);
      snapshots.push(snapshot(te, px, py, bx, by, bz));
    }
    return { frames, snapshots };
  }

  const steps = Math.floor(end / dt);

  for (let i = 0; i <= steps; i++) {
    const now = i * dt;
    if (i > 0) {
      prevX.set(px);
      prevY.set(py);
      prevBX = bx;
      prevBY = by;
      prevBZ = bz;
      applyTimeline(now);
      processKeyframes(now);
      if (!halfDone && now >= half) {
        halfDone = true;
        resetToKickoff(holder);
      }
      computeTargets(now);
      move(now);
      moveBall(now, dt);
    } else {
      prevX.set(px);
      prevY.set(py);
      prevBX = bx;
      prevBY = by;
      prevBZ = bz;
    }
    // Olay anlık görüntüleri: önceki adım ile bu adım arasında ara değer.
    while (eIdx < eventTimes.length && eventTimes[eIdx]! <= now + 1e-9) {
      const te = eventTimes[eIdx]!;
      const f = now > prevT ? clamp((te - prevT) / (now - prevT), 0, 1) : 1;
      for (let k = 0; k < N; k++) {
        ix[k] = prevX[k]! + (px[k]! - prevX[k]!) * f;
        iy[k] = prevY[k]! + (py[k]! - prevY[k]!) * f;
      }
      snapshots.push(
        snapshot(
          te,
          ix,
          iy,
          prevBX + (bx - prevBX) * f,
          prevBY + (by - prevBY) * f,
          prevBZ + (bz - prevBZ) * f,
        ),
      );
      eIdx++;
    }
    if (recordFrames) frames.push(snapshot(now, px, py, bx, by, bz));
    prevT = now;
  }
  // Maç sonundan sonraki olaylar (yuvarlama) son konumu alır.
  while (eIdx < eventTimes.length) {
    snapshots.push(snapshot(eventTimes[eIdx]!, px, py, bx, by, bz));
    eIdx++;
  }
  return { frames, snapshots };
}

/** `weights` içinde `slot`un büyükten küçüğe sırası (0 = en büyük); kaleci (0) hariç. */
function rankIn(weights: readonly number[], slot: number): number {
  const w = weights[slot]!;
  let rank = 0;
  for (let i = 1; i < weights.length; i++) {
    if (i === slot) continue;
    if (weights[i]! > w || (weights[i]! === w && i < slot)) rank++;
  }
  return rank;
}
