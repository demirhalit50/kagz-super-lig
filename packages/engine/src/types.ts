import type {
  AerialShotRates,
  Attributes,
  BrawlConfig,
  ConditionSample,
  Formation,
  LineupSlot,
  MatchEvent,
  MatchLineups,
  MatchRatings,
  MatchStats,
  PerScenario,
  Personality,
  PersonalityEffects,
  Position,
  PositionFrame,
  Score,
  Side,
  Tactic,
  TeamInstructions,
} from "@kagz/shared";
import type { ShootoutKick } from "./shootout";

/** Motora giren oyuncu. Yalnızca görünen değerler; gizli değerler (PO, GK, yaşlanma) GİRMEZ. */
export interface EnginePlayer {
  id: string;
  name: string;
  shirtNumber: number | null;
  position: Position;
  age: number;
  attributes: Attributes;
  /**
   * Maça giriş kondisyonu (0–100). Yoksa 100. Son maçında yorulan oyuncu eksik başlayabilir;
   * toparlanmayı sunucu hesaplar (GAME_DESIGN › Oyuncu durumu).
   */
  condition?: number;
  /** Günün formu: −2 çok kötü … +2 çok iyi. Yoksa 0 (normal). Sunucu üretir. */
  form?: number;
  /**
   * Oyuncu morali (GAME_DESIGN › Oyuncu morali): −2 çok düşük … +2 çok yüksek. Yoksa 0 (normal).
   * Sunucu son maçlardan hesaplar ve kilitte dondurur; her seviye bütün özelliklere
   * `EngineConfig.moraleEffect` ekler (basın toplantısı moralinden ayrıdır, onunla toplanır).
   */
  morale?: number;
  /**
   * Kişilik (GAME_DESIGN › Kişilik maçta): maça küçük, yalnızca o maç için geçerli etkiler. Herkese
   * açık bir oyuncu değeridir (kimlik değil); yoksa standart (etkisiz).
   */
  personality?: Personality;
}

/** Motora giren takım. */
export interface EngineTeam {
  /** Yalnızca çıktıya etiket olarak kopyalanır; motor mantığında KULLANILMAZ. */
  meta?: { id: string; name: string; owner?: string | null };
  players: EnginePlayer[];
  tactic: Tactic;
  /**
   * Antrenörün maça etkileri (GAME_DESIGN › Antrenör). Sunucu antrenörün özelliklerinden hesaplar
   * ve maç girdisiyle birlikte dondurur; motor antrenörü tanımaz. Verilmezse etkisizdir.
   */
  staff?: TeamStaff;
  /**
   * Basın toplantısından gelen moral (GAME_DESIGN › Basın toplantısı): o maçta bütün oyuncuların
   * bütün özelliklerine eklenen değer (moral yüksekken +0,25, düşükken −0,25). Sunucu kilit anında
   * hesaplar ve girdiyle dondurur; yoksa 0. Maç içi moralden (gol sevinci) ayrıdır.
   */
  moraleBonus?: number;
  /**
   * Kupa ateşi (GAME_DESIGN › Lig kupası): ligde en az `cup.underdogGap` sıra aşağıdaki takıma o
   * kupa maçında bütün özelliklere eklenen değer (+0,5). Moralle toplanır; yoksa 0.
   */
  underdogBonus?: number;
}

export interface TeamStaff {
  /** Kondisyoner: takımın oyuncularının sakatlanma olasılığının çarpanı (1 nötr; yoksa 1). */
  injuryRisk?: number;
  /**
   * Taktik uyumu: takım yeni formasyonuna henüz alışmadıysa verim kaybı (0–0,5; yoksa 0). Topa
   * sahipken başarı oranları (1 − değer) ile çarpılır, savunurken rakibinki aynı oranda artar.
   */
  unfamiliarity?: number;
  /**
   * Senaryo formasyonlarının alışma kaybı (paket 2: senaryoda formasyon değişikliği), senaryoya
   * göre, 0–0,5. Senaryo o formasyona geçince `unfamiliarity` yerine geçer; yoksa kayıp yok.
   */
  scenarioUnfamiliarity?: PerScenario<number>;
  /**
   * Analistin karşı taktik etkisi (GAME_DESIGN › Analist › Maça küçük etki): kayıtlı taktik rakibe
   * karşı doğru bir karşı taktikse sunucu analistin Rakip analizine göre yazar (0–1; yoksa 0).
   * Taktiklerin birbirini kesmesi tablosundaki etkilerden (hat, pres, genişlik, hava, kontra) takımın
   * lehine olanlar bu oranda güçlenir: hücumda da savunmada da; rakibin talimatları etkilenmez.
   */
  counterBonus?: number;
}

/**
 * Denge ayarları. Sunucu bunları `settings` tablosundan okuyup verir.
 * Motor yalnızca varsayılanları bilir.
 */
export interface EngineConfig {
  /** Kilitlenen maç girdisiyle taşınır. Eski canlı maçlar eski karar yolunda kalır. */
  tacticalMovement?: boolean;
  /** Yalnızca kurgusal taslak maçta açık koridor ve bitiriş kararları. */
  trialFinishing?: boolean;
  /** V5.5 taslak maçı. Canlı ve arşiv maçlarının kararları değişmez. */
  trialShotControl?: boolean;
  /** V5.6 denemesi. Yalnızca taktik hareket ve şut kontrolüyle kullanılır. */
  trialContact?: boolean;
  /** V5.7 deneme maçında ceza sahası ve hava topu kararları. */
  trialBalance?: boolean;
  /** Yalnızca deneme maçında seken top ve ikinci hamle. */
  trialDynamics?: boolean;
  /** V6.0 denemesi. Kademeyi ve presi sahadaki mesafelere göre ayarla. */
  trialCover?: boolean;
  /**
   * Ev sahibi avantajı. Topa sahip takımın başarı oranları ev sahibi hücumda (1 + 4·değer),
   * deplasman hücumda (1 − 4·değer) ile çarpılır. 0,015 ≈ %50'lik bir olasılıkta ±1,5 puan.
   */
  homeAdvantage: number;
  /** Tüm şutların xG'sine (oran olarak) uygulanan genel çarpan; maç başı gol dengesi. 1 = etkisiz. */
  xgMultiplier: number;
  /**
   * Taktiklerin birbirini kesme gücü (GAME_DESIGN › Taktiklerin birbirini kesmesi). 1 = orta
   * (doğru karşı taktik ~5–10 kazanma puanı), 0 = eşleşmeler kapalı. Admin `settings` ile ayarlar.
   */
  tacticStrength: number;
  /**
   * Oyuncu değişikliği (sakatlık, yorgunluk, senaryo listesi). Web yedeklerin adını gösterene kadar
   * varsayılan kapalı; sunucu gerçek maçlarda açar. Senaryo talimatları her zaman uygulanır.
   */
  substitutions: boolean;
  /** Maç süresi (saniye). */
  matchLengthSeconds: number;
  /** Konum örnekleme aralığı (saniye). 0,5 = saniyede 2 örnek. */
  frameIntervalSeconds: number;
  /**
   * Konum örneklerini üret. Maçlar her zaman `true` ile oynanır; yalnızca toplu denge
   * simülasyonları hız için kapatır. Sonucu (skor, olaylar) ETKİLEMEZ.
   */
  recordFrames: boolean;
  /**
   * Kart olasılığı çarpanı (GAME_DESIGN › Derbiler: derbide ×1,25). Bütün faullerin sarı ve
   * doğrudan kırmızı kart olasılığı bununla çarpılır. 1 = etkisiz.
   */
  cardMultiplier: number;
  /**
   * Uzatma (GAME_DESIGN › Lig kupası): normal süre berabere biterse bu kadar saniye daha oynanır
   * (2×15 dakika = 1800). 0 = uzatma yok (lig maçı).
   */
  extraTimeSeconds: number;
  /** Uzatmadan (ya da uzatma yoksa normal süreden) sonra eşitlik sürerse penaltı atışları. */
  penaltyShootout: boolean;
  /**
   * Kavga (GAME_DESIGN › Derbiler › Kavga): sunucu iki kulübün gerginliğinden hesaplar. null =
   * kavga yok; maç bu ayar hiç yokmuş gibi oynanır (rastgele sayı tüketilmez).
   */
  brawl: BrawlConfig | null;
  /**
   * Havadan gelen topa (orta, korner) vole ve rövaşata oranları (GAME_DESIGN › Vuruş tipi):
   * ortalama oyuncu için; tekniği ve çevikliği yüksek oyuncu daha sık dener. Gerisi kafa.
   */
  aerialShots: AerialShotRates;
  /**
   * Kaptan (GAME_DESIGN › Vurucular ve kaptan): kaptan sahadayken takımı gol yediğinde moral
   * düşüşü en çok bu oranda azalır (kaptanın soğukkanlılık ve karar verme ortalaması 20'yken;
   * 10 ve altında hiç, arası doğrusal). 1 = en iyi kaptanla düşüş hiç olmaz; 0 = kaptanın etkisi
   * yok.
   */
  captainMaxRelief: number;
  /**
   * Kişiliğin maça etkileri (GAME_DESIGN › Kişilik maçta). `ambitiousBonus` yalnızca büyük maçta
   * (derbi, kupa finali, play-off) sıfırdan büyüktür; sunucu kilitte yazar.
   */
  personality: PersonalityEffects;
  /**
   * Oyuncu moralinin seviye başına bütün özelliklere etkisi (GAME_DESIGN › Oyuncu morali;
   * `morale.effect`). Moralsiz oyuncuda (eski girdiler dahil) etkisizdir.
   */
  moraleEffect: number;
}

export const DEFAULT_ENGINE_CONFIG: EngineConfig = {
  homeAdvantage: 0.015,
  xgMultiplier: 1,
  tacticStrength: 1,
  substitutions: false,
  matchLengthSeconds: 90 * 60,
  frameIntervalSeconds: 0.5,
  recordFrames: true,
  cardMultiplier: 1,
  extraTimeSeconds: 0,
  penaltyShootout: false,
  brawl: null,
  aerialShots: { volley: 0.15, bicycle: 0.01 },
  // GAME_DESIGN › Vurucular ve kaptan, Kişilik maçta (Hamıbıra onayı, 2026-12-09).
  captainMaxRelief: 1,
  personality: { ambitiousBonus: 0, lazyLateDrain: 0.15 },
  moraleEffect: 0.25,
};

/**
 * Motor sürümü. Aynı seed farklı sürümlerde farklı maç üretebilir; maçı yeniden oynatarak
 * doğrulamak (commit-reveal) için maçın hangi sürümle oynandığı bilinmeli.
 */
export const ENGINE_VERSION = "0.66.0";

/**
 * Bir takımın bir andaki taktiği (`MatchResult.tactics`): formasyon, o an geçerli talimatlar
 * (senaryo ya da canlı emir dahil) ve sahadaki oyuncuların yuvası ile rolü (yuva sırasıyla).
 */
export interface TacticSnapshot {
  /** Maç saniyesi (olaylardaki `t` gibi). */
  t: number;
  side: Side;
  formation: Formation;
  instructions: TeamInstructions;
  lineup: LineupSlot[];
}

export interface MatchResult {
  meta: {
    home: EngineTeam["meta"] | null;
    away: EngineTeam["meta"] | null;
    seed: string;
    engineVersion: string;
  };
  score: Score;
  stats: MatchStats;
  lineups: MatchLineups;
  events: MatchEvent[];
  frames: PositionFrame[];
  /** Dakika başına (0…90) 11+11 oyuncunun kondisyonu, yuva sırasında (`MatchReplay.condition`). */
  condition: ConditionSample[];
  /** Oyuncu puanları (1–10) ve maçın oyuncusu (GAME_DESIGN › Maç sonu raporu). */
  ratings: MatchRatings;
  playerOfTheMatchId: string | null;
  /** Oynayan her oyuncunun maçı bıraktığı andaki kondisyonu (oyuncu id'si → 0–100). */
  finalCondition: { home: Record<string, number>; away: Record<string, number> };
  /** Maçta sakatlananlar ve kaç maç oynayamayacakları (sunucu kadro dışı bırakır). */
  injuries: { side: Side; playerId: string; minute: number; matches: number }[];
  /** Uzatma oynandı mı (skor uzatma sonrası skordur). */
  extraTime: boolean;
  /** Penaltı atışlarının skoru; atış olmadıysa null. */
  penalties: Score | null;
  /** Penaltı atışları sırasıyla (atış olmadıysa boş). */
  shootout: ShootoutKick[];
  /**
   * Takımların maç içindeki taktik geçmişi (yalnızca bilgi; maçı etkilemez): başlama vuruşunda ve
   * talimat, diziliş, oyuncu değişikliği ya da kırmızı kartla taktik her değiştiğinde o tarafın
   * hali, zaman sırasıyla. Sunucu canlı danışmanda rakibin o an geçerli taktiğini buradan okur.
   */
  tactics: TacticSnapshot[];
}
