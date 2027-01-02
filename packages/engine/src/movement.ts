import { noteKick } from "./kick-log";
import { diagonalTarget, receptionX } from "./finish-plan";
import { coverInstead, supportPoint, guardRunner } from "./unit-shape";
import { meetingPoint } from "./meeting";
import { deliverySkill, runSkill, staysBack } from "./pass-options";
import { openLane, supportDistance, throughDistance } from "./space-run";
import type { ConditionSample, PositionFrame, Side, TeamInstructions } from "@kagz/shared";
import { nextGroundPass, passRhythm } from "./pass-rhythm";
import { tiredness } from "./condition";
import type { RoleBias } from "./model";
import { styledBias, type PersonalStyle } from "./play-style";
import {
  BALL_SPEED,
  GOAL_POST_HALF,
  PITCH_L,
  PITCH_W,
  type BallPhase,
  type BrawlSpot,
  type DuelSpot,
  type Keyframe,
} from "./positions";
import { hashUnit4 } from "./rng";
import { attackX, attackY, defendX, defendY } from "./shape";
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
/** Kendi ceza sahasında topa çıkan savunmacının yeri (m; `depth` saha boyu oranı; görsel). */
const BOX_GUARD = { depth: 0.18, gap: 1.8, chase: 1.5 } as const;
/** Ofsayt aranmayan duran toplar. */
const ONSIDE_FREE: ReadonlySet<BallPhase> = new Set([
  "throwIn",
  "longThrow",
  "corner",
  "goalKick",
  "kickoff",
]);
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
 * Adam adama markaj: savunan her saha oyuncusu yerine en yakın rakibi tutar (bir rakibe bir
 * markajcı), adamının kale tarafında bu kadar (m) yakınında durur. Adamı yerinden `MARK_REACH`
 * m'den uzaksa alanında kalır.
 */
const MARK_GAP = 1.5;
const MARK_REACH = 30;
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
/**
 * Ofsayt çizgisi (GAME_DESIGN › Ofsayt; yalnızca görsel): hücumcu pas çıkana dek çizginin `gap` m
 * gerisinde durur; bayrak kalkacak koşucu `caught` m ilerisine çıkar. Öne
 * çıkan hattın `rise` sn sonraki yeri gözetilir. Pasa `track` sn kala, koşucunun
 * uçuşta yetişemeyeceği kadar derine atılacak pası savunmanın en yakın oyuncusu geriye koşup
 * izler (çizgi onunla iner). Alıcı hâlâ ilerideyse pas en çok `wait` sn bekler.
 */
const ONSIDE = { gap: 0.8, caught: 2, rise: 0.6, track: 5, wait: 1.5 } as const;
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

export interface MovementInput {
  lab?: boolean;
  /** Şutun ilk fizik noktasını oyuncularla birlikte, uçuş başlamadan kaydet. */
  releases?: Map<number, PositionFrame>;
  inspect?: (seq: number, frame: PositionFrame) => void;
  /** Bayrak kalkacak pasın ayaktan çıktığı an (vuruş anına göre; olayın anlık görüntüsü olur). */
  flagged?: Map<number, PositionFrame>;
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
  condition: readonly ConditionSample[];
  /** Kavgalar (görsel; bkz. `BrawlSpot`). Yoksa ya da boşsa kavga yok. */
  brawls?: readonly BrawlSpot[];
  /** İkili mücadeleler (görsel; bkz. `DuelSpot`). Yoksa savunmacı topa ayrıca koşturulmaz. */
  duels?: readonly DuelSpot[];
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
  const done = movementSteps(input, eventTimes, recordFrames).next();
  if (!done.done) throw new Error("Unexpected movement pause");
  return done.value;
}

// Duraklatılabilir tek hareket akışı. Henüz verilmemiş kararları okuyamaz.
export function* movementSteps(
  input: MovementInput,
  eventTimes: readonly number[],
  recordFrames: boolean,
  until = Infinity,
): Generator<PositionFrame, MovementResult, number> {
  const { keyframes, teams, seedHash, end, dt } = input;
  const N = 22;
  const px = new Float64Array(N);
  const py = new Float64Array(N);
  const vx = new Float64Array(N);
  const vy = new Float64Array(N);
  const prevX = new Float64Array(N);
  const prevY = new Float64Array(N);
  const tx = new Float64Array(N);
  const ty = new Float64Array(N);
  const burst = new Float64Array(N);
  const speed = new Float64Array(N);
  const accel = new Float64Array(N);
  const carry = new Float64Array(N);
  const running = new Float64Array(N),
    delivery = new Float64Array(N);
  const combinationSkill = new Float64Array(N);

  const setPlayer = (idx: number, p: EnginePlayer) => {
    burst[idx] = 0;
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
   * Ofsayt çizgisi: hücum yönünde, orta çizgiden metre olarak (rakibin sondan ikinci oyuncusu, top
   * ya da orta çizgi; en ilerideki).
   */
  const offsideLine = (attackingHome: boolean, ballX: number, now: number): number => {
    const first = attackingHome ? 11 : 0;
    let deepest = -Infinity;
    let second = -Infinity;
    for (let j = first; j < first + 11; j++) {
      if (now >= offAt[j]!) continue;
      const x = attackingHome ? px[j]! : L - px[j]!;
      if (x > deepest) {
        second = deepest;
        deepest = x;
      } else if (x > second) second = x;
    }
    return Math.max(second, attackingHome ? ballX : L - ballX, L / 2);
  };

  /** Oyuncunun hücum yönündeki derinliği (m). */
  const ahead = (idx: number) => (idx < 11 ? px[idx]! : L - px[idx]!);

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
      if (flight && (flight.fetch || flight.t1 <= start + 1e-9)) land(flight);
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
        const restartThrow =
          stepping &&
          phase === "throwIn" &&
          k.speed === BALL_SPEED.throwIn &&
          target >= 0 &&
          !k.stray;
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
        if (stepping && holder >= 0 && kicks && !restartThrow) {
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
          !restartThrow &&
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
        // Alıcı çizginin ilerisindeyse (bayrak kalkacaksa gerisindeyse) pas kısa süre bekler.
        if (
          stepping &&
          !input.lab &&
          k.phase === "open" &&
          !ONSIDE_FREE.has(phase) &&
          holder >= 0 &&
          target >= 0 &&
          target !== holder &&
          holder < 11 === target < 11 &&
          k.speed < BALL_SPEED.shot &&
          (k.offside
            ? // Bayraktan önce çıkmalı.
              now + dt <= k.t - 0.5
            : now < start + ONSIDE.wait &&
              now + dt <= k.t - len(k.x / 10 - bx, k.y / 10 - by) / (MAX_STRETCH * k.speed))
        ) {
          const over = ahead(target) - offsideLine(target < 11, bx, now);
          if (k.offside ? over < 1 : over > 0) break;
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
          if (
            input.lab &&
            !k.stray &&
            (kspeed === BALL_SPEED.pass || kspeed === BALL_SPEED.longBall) &&
            Math.abs(ky - W / 2) < 12
          ) {
            const depth = 11.5 + Math.min(2, Math.abs(vx[target]!) * 0.28);
            // Savunmacı kendi altıpasında kaleciye dönük pas beklemesin.
            kx = receptionX(kx, L, depth, target, holder);
          }
          if (
            input.lab &&
            !cut &&
            !k.stray &&
            holder >= 0 &&
            holder < 11 === target < 11 &&
            target % 11 !== 0 &&
            Math.abs(by - W / 2) < 17 &&
            (target < 11 ? L - kx : kx) < 29 &&
            (kspeed === BALL_SPEED.pass || kspeed === BALL_SPEED.longBall)
          ) {
            const forward = (target < 11 ? 1 : -1) * (kx - px[target]!);
            const diagonal = diagonalTarget(
              py[target]!,
              ky,
              forward,
              k.t - t0,
              speed[target]! * fatigue[target]!,
            );
            if (diagonal !== null && Math.abs(diagonal - W / 2) < 14) {
              const base = target < 11 ? 11 : 0;
              let open = 6,
                straight = 6;
              for (let i = base + 1; i <= base + 10; i++) {
                if (now >= offAt[i]!) continue;
                const dx = kx - px[i]!;
                open = Math.min(open, len(dx, diagonal - py[i]!));
                straight = Math.min(straight, len(dx, ky - py[i]!));
              }
              if (open >= 2 && open >= straight - 0.4) ky = diagonal;
            }
          }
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
          // Merkezde ayağa servis: hızını koşucunun buluşma noktasında söndür.
          if (
            input.lab &&
            !k.stray &&
            (kspeed === BALL_SPEED.pass || kspeed === BALL_SPEED.longBall) &&
            Math.abs(ky - W / 2) < 13
          ) {
            const depth = 10 + Math.min(2, Math.abs(vx[target]!) * 0.36);
            // Savunmacı kendi altıpasında kaleciye dönük pas beklemesin.
            kx = receptionX(kx, L, depth, target, holder);
          }
          // Top alıcıya doğru kaydıysa alıcı onu motorun noktasına taşır (bkz. `carryTarget`).
          if (!k.stray) spot = [ox, oy];
        }
        // Kısa taçta sabit olay saati ile alıcının koşusu aynı noktada bitsin.
        // Sonraki pasın vuruş hazırlığına küçük bir kontrol aralığı bırak.
        if (restartThrow && k.t > t0) {
          const window = k.t - t0;
          const run = Math.max(0, window - dt * 0.55);
          const [mx, my] = meetingPoint(
            px[target]!,
            py[target]!,
            vx[target]!,
            vy[target]!,
            speed[target]! * fatigue[target]!,
            accel[target]!,
            kx,
            ky,
            run,
            dt,
            ARRIVE,
          );
          kx = clamp(mx, 0.5, L - 0.5);
          ky = clamp(my, 0.4, W - 0.4);
          const span = len(kx - bx, ky - by);
          linkAt = t0 + Math.min(window, Math.max(span / (MAX_STRETCH * kspeed), run));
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
          !restartThrow &&
          linkAt !== undefined &&
          (linkAt <= t0 || d < 9 * (linkAt - t0) || d > 20 * (linkAt - t0))
        )
          linkAt = undefined;
        const t1 = linkAt ?? arrival(d);
        const avg = t1 > t0 ? d / (t1 - t0) : 0;
        const shot = kspeed >= BALL_SPEED.shot;
        if (
          shot &&
          input.releases &&
          k.kickAt !== undefined &&
          !k.stray &&
          !input.releases.has(k.kickAt)
        ) {
          input.releases.set(k.kickAt, snapshot(k.kickAt, px, py, bx, by, bz));
        }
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
          if (stepping && !ONSIDE_FREE.has(phase)) {
            noteKick(() => ({
              t: t0,
              side: k.side,
              receiver: target % 11,
              over: ahead(target) - offsideLine(target < 11, bx, now),
              offside: k.offside === true,
            }));
          }
          if (k.offside && k.kickAt !== undefined)
            input.flagged?.set(k.kickAt, snapshot(k.kickAt, px, py, bx, by, bz));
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
          (input.lab &&
            !k.stray &&
            k.phase === "open" &&
            target >= 0 &&
            (kspeed === BALL_SPEED.pass || kspeed === BALL_SPEED.longBall) &&
            Math.abs(ky - W / 2) < 13 &&
            Math.min(kx, L - kx) < 18) ||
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
      // Vuruştan önce top, motorun vuruş noktasına (son kayıt) taşınır.
      return next.phase === "open" && len(bx - lastPointX, by - lastPointY) > KICK_SPOT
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
    const x = inPos ? attackX(s, styled[side][slot]!, 0.5) : defendX(s, ins[side], 0.5);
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
  const duelHoldEnd = (d: DuelSpot) => {
    let lo = 0;
    let hi = keyframes.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (keyframes[mid]!.t <= d.t) lo = mid + 1;
      else hi = mid;
    }
    const next = keyframes[lo]?.t ?? d.t;
    return d.t + Math.min(DUEL_HOLD_MAX, Math.max(DUEL_HOLD, next - d.t));
  };
  const duelEnd = duels.map(duelHoldEnd);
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

  /** Topun açık oyunda son el değiştirdiği an ve yeri (mutlak x, m; kontra koşusu). */
  let regainSide: Side = possSide;
  let regainAt = -Infinity;
  let regainX = 0;
  const onBreak = (side: Side, now: number) =>
    regainSide === side &&
    now - regainAt < COUNTER_SECONDS &&
    (side === "home" ? regainX / L : 1 - regainX / L) < COUNTER_FROM_X;
  /**
   * Bu adımdaki koşu (`move`): 1 tam hız (top, pas, pres, markaj, kontra), 2 pas yolunu kapatan
   * (topa yakınlıktan hızlanmaz), 0 tempo.
   */
  const rush = new Uint8Array(N);
  /** Adam adama markajda her oyuncunun tuttuğu rakip (−1: alanında); eşleşmede kullanılanlar. */
  const follow = new Int32Array(N).fill(-1),
    nextFollow = new Int32Array(N).fill(-1);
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
    const length = COMPACT_LENGTH + COMPACT_PRESS * (tIns.pressing - 3);
    const midY = sumY / n;
    const squeeze = clamp((rbx - SQUEEZE_FROM) / (SQUEEZE_TO - SQUEEZE_FROM), 0, 1);
    const anchor = back + (front - back) * COMPACT_SQUEEZE * squeeze;
    for (let slot = 1; slot < 11; slot++) {
      const idx = base + slot;
      blockX[idx] = anchor + (blockX[idx]! - anchor) * length;
      blockY[idx] = midY + (blockY[idx]! - midY) * COMPACT_WIDTH;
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
    const flank = rby - 0.5;
    // Ters taraftaki oyuncu stoper-bek arasına çapraz girer. Yakın
    // oyuncu topa destek verdiği için iki koşucu tek noktaya yığılmaz.
    if (
      input.lab &&
      slot.x > 0.59 &&
      rbx > 0.57 &&
      rbx < 0.85 &&
      (slot.y - 0.5) * flank < 0 &&
      Math.abs(flank) > 0.085
    ) {
      const sign = slot.y < 0.5 ? -1 : 1;
      return [
        Math.min(0.895, rbx + 0.135 + running[idx]! * 0.044),
        0.5 + sign * (0.076 + 0.05 * (1 - running[idx]!)),
      ];
    }
    // Bindirme ve derinlemesine koşu: takım topa sahipken (top ayakta ya da paslaşmada).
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
    // Top dışarıdayken ve atan çizgide beklerken koşu kesilmesin.
    // Başarısız taçta da kayıtlı rakip aynı fizik sınırlarına tabidir.
    const throwIndex = next?.phase === "throwIn" && next.place ? kIdx + 1 : kIdx;
    const delivery = keyframes[throwIndex];
    const throwing =
      stepping &&
      !brawl &&
      delivery?.speed === BALL_SPEED.throwIn &&
      keyframes[throwIndex - 1]?.phase === "throwIn" &&
      delivery.t > now &&
      (throwIndex === kIdx || fetching || flight?.receiver === -1);
    if (throwing && delivery.holder >= 0) {
      setReceiver = holderIdx(delivery.side, delivery.holder);
      [setRX, setRY] = landingOf(throwIndex);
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
    const receiverNext = (ph === "open" || SET_DELIVERY.has(ph)) && !brawl ? nextReceiver() : -1;
    if (ph === "open" && !brawl) {
      upcomingRuns(now);
    } else {
      runTo.fill(-1);
      runPace.fill(0);
    }
    const cutterNext = ph === "open" && !brawl ? nextCutter(now) : -1;
    const ask = ph === "open" && !brawl ? askFor(now) : null;
    const askerNext = ask ? nextAsker(now, ask) : -1;
    if (ph === "open" && !brawl) activeDuels(now);
    else duelOf.fill(null);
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
      const inPos = side === ps;
      // Top havadayken pasörü kovalamayı bırak. Yalnız çıkmış pası oku,
      // rakibin sonraki kararını veya sonucun gol olup olmadığını kullanma.
      const incoming =
        input.lab &&
        !inPos &&
        ph === "open" &&
        flight &&
        !flight.fetch &&
        flight.receiver >= 0 &&
        flight.receiverSide === ps
          ? flight
          : null;
      const lead = incoming ? clamp(1.1 - (incoming.t1 - now) * 0.27, 0.45, 1) : 0;
      // Tehlikeli taşımanın yarım adım önünü kapat. Sadece mevcut hızı kullan.
      const chase =
        input.lab &&
        !inPos &&
        ph === "open" &&
        !flight &&
        holder >= 0 &&
        (home ? bx : L - bx) < 26 &&
        Math.abs(by - W * 0.5) < 18 &&
        (home ? -1 : 1) * vx[holder]! > 3.5;
      const focusX = incoming
        ? sbx + (incoming.ex - sbx) * lead
        : chase
          ? clamp(bx + 0.32 * vx[holder]!, 0, L)
          : sbx;
      const focusY = incoming
        ? sby + (incoming.ey - sby) * lead
        : chase
          ? clamp(by + 0.34 * vy[holder]!, 0, W)
          : sby;
      const rbx = home ? (chase ? bx : focusX) / L : 1 - (chase ? bx : focusX) / L;
      const rby = home ? (chase ? by : focusY) / W : 1 - (chase ? by : focusY) / W;
      const oppLine = home ? 1 - lineAway / L : lineHome / L;
      const tIns = ins[side];

      // Baskı: topa en yakın 1 (yoğun preste 2) saha oyuncusu, top `PRESS_REACH` içindeyse.
      let press1 = -1;
      let press2 = -1;
      /** Yoğun pres yoksa ikinci en yakın topa basmaz, arkada kapatır (`COVER_DIST`). */
      let cover = -1;
      if (!inPos && ph === "open") {
        let d1 = Infinity;
        let d2 = Infinity;
        for (let slot = 1; slot < 11; slot++) {
          const idx = base + slot;
          if (now >= offAt[idx]!) continue;
          const dx = px[idx]! - (incoming || chase ? focusX : bx);
          const dy = py[idx]! - (incoming || chase ? focusY : by);
          // Ceza alanında arkadan yetişmeye çalışmak yerine kaleyle
          // top arasında kalabilecek oyuncuyu öne çıkar.
          const behind = input.lab && rbx < 0.34 ? Math.max(0, (home ? dx : -dx) + 0.8) : 0;
          const d = dx * dx + dy * dy + 2.4 * behind * behind;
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
        const reach = PRESS_REACH + PRESS_REACH_STEP * (tIns.pressing - 3);
        if (d1 > reach * reach) {
          press1 = -1;
          press2 = -1;
        } else if (input.lab ? coverInstead(tIns.pressing, rbx, rby, d2) : tIns.pressing < 4) {
          if (rbx < COVER_MAX_X) cover = press2;
          press2 = -1;
        }
      }
      if (!inPos) defendBlock(side, rbx, rby, now);
      // Alan markajı: koşu yönüne göre iki tehlikeyi paylaş. Presçi ve
      // kademeci görevlerini korur. Bir savunmacı merkezde serbest kalır.
      // Pasör baskı altında değilse savunma hattı körlemesine öne çıkmaz.
      // Dengesiz hatta veya pas çıktıktan sonra derinliği koru.
      const lineDepth = home ? lineHome : L - lineAway;
      const coordinated =
        input.lab &&
        !inPos &&
        tIns.offsideTrap &&
        tIns.defensiveLine >= 4 &&
        !flight &&
        ph === "open" &&
        holder >= 0 &&
        press1 >= 0 &&
        rbx > 0.33 &&
        rbx < 0.67 &&
        len(px[press1]! - bx, py[press1]! - by) < 3.8 &&
        Math.abs(lineDepth - rbx * L) < 25 &&
        (home ? -1 : 1) * vx[holder]! < 1.2;
      const trap =
        coordinated ||
        (tIns.offsideTrap &&
          tIns.defensiveLine >= 4 &&
          !flight &&
          ph === "open" &&
          press1 >= 0 &&
          holder >= 0 &&
          rbx > 0.32 &&
          rbx < 0.64 &&
          len(px[press1]! - bx, py[press1]! - by) < 3.6 &&
          Math.abs((home ? lineHome / L : 1 - lineAway / L) - rbx) < 0.24);
      const sign = home ? 1 : -1;
      if (
        input.lab &&
        !inPos &&
        ph === "open" &&
        !trap &&
        !brawl &&
        rbx < 0.65 &&
        tIns.marking !== "man"
      ) {
        let available = 0;
        for (let j = base + 1; j < base + 11; j++) {
          if (
            j !== press1 &&
            j !== press2 &&
            j !== cover &&
            now < offAt[j]! &&
            shapes[side].slots[j - base]!.x <= 0.34
          )
            available++;
        }
        let used = -1,
          first = -1;
        for (let rank = 0; rank < Math.min(2, available - 1); rank++) {
          let target = -1,
            threat = 0.65,
            rx = 0,
            ry = 0;
          for (let j = 12 - base; j < 22 - base; j++) {
            if (j === holder || j === incoming?.receiver || j === first || now >= offAt[j]!)
              continue;
            const u = (home ? px[j]! / L : 1 - px[j]! / L) + (sign * vx[j]! * 0.55) / L;
            const v = (home ? py[j]! / W : 1 - py[j]! / W) + (sign * vy[j]! * 0.4) / W;
            const cost = u + 0.52 * Math.abs(v - 0.5);
            if (cost < threat && u < rbx + 0.12) {
              target = j;
              threat = cost;
              rx = u;
              ry = v;
            }
          }
          if (target < 0) break;
          first = target;
          let pick = -1,
            best = 18;
          for (let j = base + 1; j < base + 11; j++) {
            if (
              j === used ||
              j === press1 ||
              j === press2 ||
              j === cover ||
              now >= offAt[j]! ||
              shapes[side].slots[j - base]!.x > 0.34
            )
              continue;
            const gap = len(px[j]! - (home ? rx : 1 - rx) * L, py[j]! - (home ? ry : 1 - ry) * W);
            const cost = gap + Math.abs(blockY[j]! - ry) * 9 - (follow[j] === target ? 3.4 : 0);
            if (cost < best) {
              best = cost;
              pick = j;
            }
          }
          if (pick < 0) continue;
          used = pick;
          nextFollow[pick] = target;
        }
      }
      if (input.lab)
        for (let j = base; j < base + 11; j++) {
          follow[j] = nextFollow[j]!;
          nextFollow[j] = -1;
        }
      for (let slot = 0; slot < 11; slot++) markOf[base + slot] = -1;
      if (!inPos && ph === "open" && !brawl && tIns.marking === "man") assignMarks(side, now);
      // Kontra: top kendi yarımızda ya da orta sahada yeni kazanıldıysa öndekiler ileri koşar.
      const counterRun =
        inPos && ph === "open" && onBreak(side, now)
          ? COUNTER_RUN[tIns.transition ?? "balanced"]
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
        holder >= 0 &&
        receiverNext >= 0 &&
        next?.speed === BALL_SPEED.pass &&
        !next.stray &&
        next.phase === "open"
      ) {
        const [ex, ey] = landingOf(kIdx);
        const depth = home ? ex / L : 1 - ex / L,
          width = home ? ey / W : 1 - ey / W;
        // Kanatta iç destek, merkezde baskının tersine çapraz koşu.
        // Önce iki pas açısında da rakibin kapatabileceği alanı karşılaştır.
        if (depth > 0.25 && depth < 0.9) {
          const flank = Math.abs(width - 0.5) > 0.21;
          if (flank) {
            wingX = depth;
            wingY = width;
          }
          const direct = counterRun > 0 || tIns.transition === "direct";
          let best = 0;
          for (const sign of [-1, 1]) {
            const laneY = width + sign * (flank && tIns.fullBackRuns === "underlap" ? 0.23 : 0.155);
            if (laneY < 0.06 || laneY > 0.94) continue;
            const laneX = depth + (direct ? 0.082 : flank ? -0.045 : 0.038);
            const gx = (home ? laneX : 1 - laneX) * L,
              gy = (home ? laneY : 1 - laneY) * W;
            let room = 8;
            for (let z = 1 + 11 - base; z < 22 - base; z++) {
              if (now >= offAt[z]!) continue;
              const dx = gx - ex,
                dy = gy - ey;
              const u = clamp(
                ((px[z]! - ex) * dx + (py[z]! - ey) * dy) / (dx * dx + dy * dy),
                0.3,
                1,
              );
              room = Math.min(room, len(px[z]! - ex - u * dx, py[z]! - ey - u * dy));
            }
            if (room < 1.4) continue;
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
              const gap = len(gx - px[z]!, gy - py[z]!);
              if (gap > 18) continue;
              const value = room + 4 * running[z]! - 0.34 * gap;
              if (value > best) {
                third = z;
                thirdX = laneX;
                thirdY = laneY;
                best = value;
              }
            }
          }
        }
      }
      // Taçta pası alacak oyuncu çizgiye yaklaşınca biri içeri açılır,
      // rakip en yakın saha oyuncusuyla dönüş yolunu kapatır.
      let outlet = -1,
        outletX = 0,
        outletY = 0;
      if (throwing && setReceiver >= 0 && delivery.side === ps) {
        const near = setRY < W / 2;
        outletX = clamp(setRX + (inPos ? (home ? 1 : -1) * 6 : (home ? -1 : 1) * 2.1), 2, L - 2);
        outletY = clamp(setRY + (near ? 1 : -1) * (inPos ? 8 : 2.2), 2, W - 2);
        let best = 16;
        for (let z = base + 1; z < base + 11; z++) {
          if (
            z === taker ||
            z === holder ||
            z === setReceiver ||
            now >= offAt[z]! ||
            duelOf[z] ||
            runTo[z]! >= 0 ||
            (inPos && !freeToRun(z, side))
          )
            continue;
          const gap = len(outletX - px[z]!, outletY - py[z]!);
          if (gap < best) {
            best = gap;
            outlet = z;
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
          (idx === press1 && tIns.pressing >= PRESS_SPRINT) ||
          idx === press2 ||
          markOf[idx]! >= 0 ||
          (counterRun >= COUNTER_RUN.direct && slot > 0 && shapes[side].slots[slot]!.x >= FORWARD_X)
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
        if (idx === outlet) {
          tx[idx] = outletX;
          ty[idx] = outletY;
          paceOf[idx] = 0.85;
          continue;
        }
        if (idx === setReceiver) {
          if (throwing) {
            const due = Math.max(dt, delivery.t - now - 0.8);
            const gap = len(setRX - px[idx]!, setRY - py[idx]!);
            paceOf[idx] = clamp(gap / (due * speed[idx]! * fatigue[idx]!), JOG, 1);
          }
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
          // Top sürerken kapalı merkezi zorlamadan önce kalçayı çevir.
          if (
            input.lab &&
            controls &&
            ct &&
            ph === "open" &&
            Math.abs(ay - W / 2) < 13 &&
            (home ? L - ax : ax) < 11.5
          ) {
            const depth = 11.5 + Math.min(2, Math.abs(vx[idx]!) * 0.27);
            tx[idx] = home
              ? Math.min(ax, Math.max(px[idx]!, L - depth))
              : Math.max(ax, Math.min(px[idx]!, depth));
          }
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
          // Santra sonrası hemen baskıya gidecek oyuncu çemberin kendi tarafında bekler.
          const restart = next?.phase === "kickoff" ? next.t : prevKeyT;
          const press =
            !inPos &&
            slot > 0 &&
            duels[duelPtr]?.idx === idx &&
            duels[duelPtr]!.t >= restart &&
            duels[duelPtr]!.t <= restart + 3;
          const [rx, ry] = press ? ([0.405, 0.5] as const) : kickoffRel(side, slot, false, ps);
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
          rx = lookX(attackX(s, styled[side][slot]!, rbx), tIns, s.x, true, rbx);
          if (s.x >= FORWARD_X) rx += counterRun;
          ry = attackY(s, styled[side][slot]!, tIns, rbx);
          if (input.lab && ph === "open" && Math.abs(s.y - 0.5) > 0.21)
            ry = clamp(ry + Math.sign(s.y - 0.5) * (tIns.width - 3) * 0.033, 0.045, 0.955);
        } else if (mark >= 0) {
          // Adam adama: adamının kale tarafında, yapışık.
          const gx = home ? 0 : L;
          const dx = gx - px[mark]!;
          const dy = W / 2 - py[mark]!;
          const d = Math.max(len(dx, dy), 1e-6);
          const mx = px[mark]! + (dx / d) * MARK_GAP + (input.lab ? vx[mark]! * 0.32 : 0);
          const my = py[mark]! + (dy / d) * MARK_GAP + (input.lab ? vy[mark]! * 0.32 : 0);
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
          if (
            input.lab &&
            ph === "open" &&
            !run &&
            idx !== third &&
            idx !== outlet &&
            freeToRun(idx, side)
          )
            [rx, ry] = supportPoint(rx, ry, rbx, rby, s.x, s.y, tIns.passingStyle <= 2);
          // İki yüksek hat arasında saha daralır. Top henüz çıkmadıysa
          // koşuya çizginin gerisinden başla, pas çıktıktan sonra serbest bırak.
          const highOverlap =
            input.lab && ph === "open" && !flight
              ? Math.max(
                  0,
                  Math.min(tIns.defensiveLine, ins[home ? "away" : "home"].defensiveLine) - 3,
                )
              : 0;
          const reserve = (highOverlap * (0.85 + 0.55 * running[idx]!)) / L;
          const line = highOverlap
            ? Math.max(0.5, 1 - oppLine - reserve, rbx)
            : Math.max(1 - oppLine, rbx);
          if (rx > line) rx = line;
          if (input.lab && ph === "open" && Math.abs(ry - 0.5) < 0.21 && !flight)
            rx = Math.min(rx, 1 - (10.8 + Math.min(2, Math.abs(vx[idx]!) * 0.33)) / L);
        }
        if (idx === press1) {
          if (input.lab && (incoming || chase || rbx < 0.32)) rush[idx] = 1;
          const closeLane = input.lab && rbx < 0.36 && Math.abs(rby - 0.5) < 0.24;
          const advance = holder >= 0 ? (home ? -1 : 1) * vx[holder]! : 0;
          rx = rbx - (closeLane ? 0.018 + clamp(advance, 0, 7) * 0.004 : input.lab ? 0.022 : 0.012);
          ry = input.lab ? rby + clamp((0.5 - rby) * 0.24, -0.038, 0.038) : rby;
          // Kendi ceza sahasında: topla kalenin ortası arasına girer. Net pozisyonda yetişemez,
          // topun arkasından kovalar.
          if (!input.lab && ph === "open" && rbx < BOX_GUARD.depth) {
            if (keyframes[kIdx - 1]?.clear) rx = rbx + BOX_GUARD.chase / L;
            else {
              const gx = rbx * L;
              const gy = (rby - 0.5) * W;
              const k = Math.min(BOX_GUARD.gap, 0.6 * len(gx, gy)) / Math.max(len(gx, gy), 1e-6);
              rx = rbx - (gx * k) / L;
              ry = rby - (gy * k) / W;
            }
            rush[idx] = 1;
          }
        } else if (idx === press2) {
          // İkinci presçi dikine çıkış yolunu gölgeler, birinciyle aynı çizgiye yüklenmez.
          rx = rbx - (input.lab ? 0.067 + 0.015 * Math.abs(2 * rby - 1) : 0.04);
          ry = rby + (ry > rby ? 0.05 : -0.05);
        } else if (idx === cover) {
          // Topla kendi kalesinin ortası arasında, topun gerisinde.
          const gx = -rbx * L;
          const gy = (0.5 - rby) * W;
          const d = Math.max(len(gx, gy), 1e-6);
          const depth = input.lab
            ? Math.min(
                d * 0.58,
                (rbx < 0.3 ? 3.7 : COVER_DIST) + (3 - tIns.pressing) * 0.45 + (incoming ? 0.6 : 0),
              )
            : COVER_DIST;
          if (input.lab && rbx < 0.34) rush[idx] = 1;
          rx = rbx + (gx / d) * (depth / L);
          ry = rby + (gy / d) * (depth / W);
          // İlk baskının arkasında en yakın iç koşucuya giden pas açısını daralt.
          if (markOf[idx] === -1) {
            let best = 16;
            let screenY = ry;
            for (let z = 12 - base; z < 22 - base; z++) {
              if (z === holder || now >= offAt[z]!) continue;
              const x = home ? px[z]! / L : 1 - px[z]! / L;
              const y = home ? py[z]! / W : 1 - py[z]! / W;
              const gap = len((rbx - x) * L, (rby - y) * W);
              if (x < rbx - 0.025 && gap < best && gap > 3) {
                best = gap;
                screenY = rby + (y - rby) * Math.min(0.75, depth / gap);
              }
            }
            const spread = input.lab && rbx < 0.3 ? 0.028 : 0.064;
            ry += clamp(screenY - ry, -spread, spread);
          }
        }
        if (
          input.lab &&
          !inPos &&
          ph === "open" &&
          slot > 0 &&
          shapes[side].slots[slot]!.x < 0.34 &&
          idx !== press1 &&
          idx !== press2
        ) {
          // Baskıya çıkmayan hat geniş hücumda top tarafına kayar. Tuzak
          // için öne çıkan hat, pas çıktıktan sonra boşluğu geri kapatır.
          const runner = follow[idx]!;
          const runnerX =
            runner < 0
              ? Infinity
              : (home ? px[runner]! / L : 1 - px[runner]! / L) + (sign * vx[runner]! * 0.55) / L;
          const runnerY =
            runner < 0
              ? 0.5
              : (home ? py[runner]! / W : 1 - py[runner]! / W) + (sign * vy[runner]! * 0.4) / W;
          const drop = ins[home ? "away" : "home"].passingStyle >= 4;
          rx = coordinated
            ? clamp(Math.max(rx, (lineDepth + 2.8) / L), 0.035, Math.min(0.5, rbx - 0.045))
            : clamp(rx + (trap ? 0.022 : drop ? -0.021 : -0.008), 0.035, 0.55);
          if (coordinated) rush[idx] = 1;
          ry = clamp(ry + clamp((rby - 0.5) * 0.13, -0.045, 0.045), 0.04, 0.96);
          if (runner >= 0 && runnerX < rbx) rush[idx] = 1;
          if (mark < 0 && idx !== cover && !trap)
            [rx, ry] = guardRunner(rx, ry, rbx, rby, s.y, runnerX, runnerY);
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
    held.fill(0);
    if (
      stepping &&
      !input.lab &&
      !brawl &&
      !ONSIDE_FREE.has(ph) &&
      (ph === "open" || ph === "freeKick")
    )
      holdOnside(now, ps);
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

  /** Çizgide bekletilen hücumcu: koşusunu çizgiyi aşmadan durabilecek hızla bitirir (`move`). */
  const held = new Uint8Array(N);
  /** Hücumcuları pas çıkana dek ofsayt çizgisinin gerisinde tutar (bkz. `ONSIDE`). */
  const holdOnside = (now: number, side: Side) => {
    const home = side === "home";
    const base = home ? 0 : 11;
    const toX = (forward: number) => clamp(home ? forward : L - forward, 0.5, L - 0.5);
    const spot = flight && !flight.fetch ? flight.ex : bx;
    // Öne çıkan hat: koşucu, çizginin birazdan olacağı yere göre durur.
    let last = -1;
    for (let j = 12 - base; j < 22 - base; j++)
      if (now < offAt[j]! && (last < 0 || ahead(j) < ahead(last))) last = j;
    const rise = last < 0 ? 0 : clamp(last < 11 ? vx[last]! : -vx[last]!, 0, 8) * ONSIDE.rise;
    const now0 = offsideLine(home, spot, now);
    const line = Math.max(now0 - rise, L / 2, home ? spot : L - spot);
    /** Topsuz çizgi: son savunmacı ya da orta çizgi. */
    const rest = offsideLine(home, home ? 0 : L, now);
    // Sıradaki pas: alıcısı ve kalan süre.
    const next = keyframes[kIdx];
    const coming =
      next && !next.place && next.speed !== undefined && next.speed < BALL_SPEED.shot
        ? next
        : undefined;
    const mate = coming && coming.side === side ? holderIdx(coming.side, coming.holder) : -1;
    for (let idx = base + 1; idx < base + 11; idx++) {
      if (idx === holder || now >= offAt[idx]!) continue;
      if (flight && !flight.fetch && idx === flight.receiver) continue;
      const want = home ? tx[idx]! : L - tx[idx]!;
      // Sonraki paslardan birini alacaksa çizgi, o pasın çıkacağı yere göredir (top geri gelebilir).
      const run = idx === mate ? kIdx : runTo[idx]!;
      const from = run > kIdx ? keyframes[run - 1]!.x / 10 : run === kIdx ? lastPointX : -1;
      const limit = from < 0 ? line : Math.min(line, Math.max(rest, home ? from : L - from));
      if (run >= 0 && keyframes[run]!.offside) {
        tx[idx] = toX(Math.max(want, now0 + ONSIDE.caught));
        rush[idx] = 1;
        // Savunma çizgisi koşucunun gerisinde kalacak kadar öne çıkar.
        const step = Math.max(ahead(idx) - ONSIDE.caught, L / 2 + 1);
        for (let j = 12 - base; j < 22 - base; j++) {
          if (now >= offAt[j]! || duelOf[j] || L - ahead(j) <= step) continue;
          tx[j] = clamp(home ? step : L - step, 0.5, L - 0.5);
          rush[j] = 1;
        }
        continue;
      }
      if (want > limit - ONSIDE.gap) {
        tx[idx] = toX(limit - ONSIDE.gap);
        held[idx] = 1;
      }
      // Çizginin ilerisinde kalan, pası alacaksa koşarak döner.
      if (run >= 0 && ahead(idx) > limit - ONSIDE.gap) rush[idx] = 1;
    }
    // Top kazanılınca hemen ileri atılabilsin diye rakibin öndekileri de kendi çizgisini aşmaz.
    const back = offsideLine(!home, bx, now) - ONSIDE.gap;
    for (let idx = 11 - base + 1; idx < 22 - base; idx++) {
      if (now >= offAt[idx]! || duelOf[idx]) continue;
      const want = home ? L - tx[idx]! : tx[idx]!;
      if (want > back) tx[idx] = clamp(home ? L - back : back, 0.5, L - 0.5);
    }
    // Derine atılacak pas: çizgi koşucuyla birlikte iner.
    if (mate < 0 || coming!.offside || coming!.stray || flight || holder < 0) return;
    const left = startOf(coming!, prevKeyT) - now;
    if (left > ONSIDE.track) return;
    const [ex, ey] = landingOf(kIdx);
    const depth = home ? ex : L - ex;
    const flightT = len(ex - bx, ey - by) / coming!.speed!;
    const need = depth - REACH_MARGIN * reachIn(mate, flightT, home ? 1 : -1, 0);
    const close = ahead(mate) + ONSIDE.gap;
    const deep = Math.max(need, close > line && left < 2.5 ? close : 0);
    if (deep <= line) return;
    const rivals = home ? 11 : 0;
    let best = -1;
    let cost = Infinity;
    for (let j = rivals + 1; j < rivals + 11; j++) {
      if (now >= offAt[j]! || duelOf[j]) continue;
      const d = len((ahead(j) - (L - deep)) * 1.2, py[j]! - ey);
      if (d < cost) {
        cost = d;
        best = j;
      }
    }
    if (best < 0) return;
    tx[best] = clamp(home ? deep + ONSIDE.gap : L - deep - ONSIDE.gap, 0.5, L - 0.5);
    rush[best] = 1;
  };

  const move = (now: number) => {
    updateFatigue(now);
    const open = tPhase === "open";
    const preparing = input.lab && open && !flight ? nextReceiver() : -1;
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
      if (input.lab && idx % 11 !== 0) {
        // Top çıkana dek zamanlaması iyi koşucu çizgide kalır. Ofsayt
        // tuzağındaki savunmanın öne adımı ve koşucunun ataleti korunur.
        if (
          open &&
          !flight &&
          (idx === preparing || runTo[idx]! >= 0) &&
          (idx < 11 ? "home" : "away") === possSide
        ) {
          const home = idx < 11;
          let limit = home ? Math.max(52.5, bx) : Math.min(52.5, bx);
          for (let j = home ? 12 : 1; j < (home ? 22 : 11); j++) {
            if (now >= offAt[j]!) continue;
            limit = home ? Math.max(limit, px[j]!) : Math.min(limit, px[j]!);
          }
          const gap = home ? limit - px[idx]! : px[idx]! - limit;
          if ((home ? dx : -dx) > 0 && gap < 6 && gap >= 0)
            vmax *= clamp(0.98 - running[idx]! * (1 - gap / 6), 0.32, 1);
        }
        // Mesafe bütçesi yalnız kesintisiz yüksek hızda tükenir. İkinci
        // depar için düşük hızda toparlanma gerekir. Kondisyonu değiştirme.
        const v = Math.sqrt(cvx * cvx + cvy * cvy);
        const effort = burst[idx]!;
        const threshold = 19 + 8 * running[idx]!;
        if (open && effort > threshold)
          vmax = Math.min(vmax, speed[idx]! * clamp(1 - (effort - threshold) * 0.055, 0.64, 1));
        burst[idx] = !open ? 0 : clamp(effort + dt * (v >= 6 ? v : v < 4 ? -5 : -1.5), 0, 43);
      }
      // Temas noktasına son adımda tam hızla dalıp topu geçme.
      // Bir sonraki hız değişiminde durabilecek mesafeyi bırak.
      let approach = vmax;
      // Topsuz keskin dönüşte önce basan bacağa yüklen. Çevik oyuncu daha az hız kaybeder.
      if (
        open &&
        !rush[idx] &&
        idx !== holder &&
        idx !== flight?.receiver &&
        d2 > 1 &&
        cvx * cvx + cvy * cvy > 9
      ) {
        const cosine = (dx * cvx + dy * cvy) / Math.sqrt(d2 * (cvx * cvx + cvy * cvy));
        const agility = clamp((accel[idx]! - ACCEL_MIN) / ACCEL_RANGE, 0, 1);
        approach *= 1 - clamp(0.7 - cosine, 0, 1) * (0.5 - 0.32 * agility);
      }
      if (
        open &&
        d2 > 0 &&
        (held[idx] === 1 ||
          (flight?.receiver === idx &&
            !flight.fetch &&
            !flight.apex &&
            !flight.bounce &&
            flight.t1 > now - dt))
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
      let amax = accel[idx]! * dt;
      if (input.lab && open && idx === holder && controlledBy === holder && d2 > 0.01) {
        const pace = Math.sqrt(cvx * cvx + cvy * cvy);
        const alignment = pace > 0.2 ? (dx * cvx + dy * cvy) / (pace * Math.sqrt(d2)) : 1;
        // Ters yöne kırarken önce frenle. Uzun dokunuştan sonra yeniden hızlan.
        const skill = running[idx]!;
        if (alignment < 0.2 && pace > 3) {
          ax = -cvx + 0.21 * (ax + cvx);
          ay = -cvy + 0.21 * (ay + cvy);
        }
        amax *= pace < 3 ? 0.84 + skill * 0.26 : 0.92 + 0.08 * skill;
      }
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
    }
    while (shapePtr < shapeChanges.length && shapeChanges[shapePtr]!.t <= now) {
      const ch = shapeChanges[shapePtr++]!;
      shapes[ch.side] = ch.shape;
      restyle(ch.side);
    }
    while (subPtr < input.subs.length && input.subs[subPtr]!.t <= now) {
      const s = input.subs[subPtr++]!;
      const idx = sideIndex(s.side) * 11 + s.slot;
      if (!subbed[idx]) {
        subbed[idx] = 1;
        restyle(s.side);
      }
      setPlayer(idx, s.player);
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
      if (!halfDone && now >= input.half) {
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

  for (let i = 0; i * dt <= input.end; i++) {
    const now = i * dt;
    while (now > until && now <= input.end) {
      until = yield frames[frames.length - 1]!;
      for (let idx = 0; idx < N; idx++)
        offAt[idx] = (idx < 11 ? teams.home : teams.away).sentOffAt[idx % 11]!;
      while (duelEnd.length < duels.length) duelEnd.push(duelHoldEnd(duels[duelEnd.length]!));
    }
    if (now > input.end) break;
    if (i > 0) {
      prevX.set(px);
      prevY.set(py);
      prevBX = bx;
      prevBY = by;
      prevBZ = bz;
      applyTimeline(now);
      processKeyframes(now);
      if (!halfDone && now >= input.half) {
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
      input.inspect?.(eIdx, snapshots[eIdx]!);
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
