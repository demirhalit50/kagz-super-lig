import { DEFAULT_ENGINE_CONFIG } from "@kagz/engine";
import {
  AerialShotRatesSchema,
  DEFAULT_DECOR_RIGHTS,
  DecorRightsTableSchema,
  DEFAULT_LIVE_TACTIC_LEAD_SECONDS,
  DEFAULT_LIVE_TACTIC_WINDOWS,
  DEFAULT_PLAN_RULES,
  FACILITY_MAX_LEVEL,
  FORMATIONS,
  FormationSchema,
  KIT_CLASH_THRESHOLD_DEFAULT,
  LIVE_SPEEDS,
  LiveAdviceRulesSchema,
  LiveSpeedSchema,
  PlanRulesSchema,
  TRADE_MAX_VALUE_GAP,
  type CommentatorSettings,
  type Formation,
} from "@kagz/shared";
import { z } from "zod";
import { TROLL_TONES, type TrollTone } from "../ai/troll-tone";

/**
 * Denge ve kural değerlerinin VARSAYILANLARI. Canlıda değerler `settings` tablosundan okunur
 * (Değişmez kural 4). Kaynak: docs/GAME_DESIGN.md. Yeni bir sayı gerekiyorsa önce oraya bakılır;
 * orada yoksa uydurulmaz, sorulur ve `TODO(design)` ile işaretlenir.
 *
 * Motor ayarlarının varsayılanı motorun kendisinden gelir: model değişince ikisi ayrışmasın.
 */
export const SETTINGS = {
  "engine.homeAdvantage": {
    schema: z.number().min(0).max(0.1),
    default: DEFAULT_ENGINE_CONFIG.homeAdvantage,
    description: "Ev sahibi avantajı: ev sahibinin başarı oranlarına çarpan olarak eklenen pay",
  },
  "engine.xgMultiplier": {
    schema: z.number().min(0.5).max(1.5),
    default: DEFAULT_ENGINE_CONFIG.xgMultiplier,
    description: "Genel xG çarpanı (maç başı gol dengesi, 1 = etkisiz)",
  },
  "engine.tacticStrength": {
    schema: z.number().min(0).max(2),
    default: DEFAULT_ENGINE_CONFIG.tacticStrength,
    description:
      "Taktiklerin birbirini kesme gücü: 1 = orta (doğru karşı taktik ~5–10 kazanma puanı), 0 = kapalı",
  },
  // GAME_DESIGN › Vuruş tipi (Halit kararı, 2026-12-04). Hamıbıra onayı (2026-12-09): GAME_DESIGN
  // "yaklaşık" diyor; ölçüm (6000 maç): havadan gelen topa vuruşların %14,7'si vole, %1,1'i
  // rövaşata.
  "engine.aerialShots": {
    schema: AerialShotRatesSchema,
    default: DEFAULT_ENGINE_CONFIG.aerialShots,
    description:
      "Havadan gelen topa (orta, korner) vuruşta ortalama oyuncunun vole ve rövaşata olasılığı; gerisi kafa. Tekniği ve çevikliği yüksek oyuncu daha sık dener",
  },
  // GAME_DESIGN › Vurucular ve kaptan (kullanıcı isteği, 2026-12-07). Hamıbıra onayı (2026-12-09):
  // önerilen sayı.
  "engine.captain.maxRelief": {
    schema: z.number().min(0).max(1),
    default: DEFAULT_ENGINE_CONFIG.captainMaxRelief,
    description:
      "Kaptan sahadayken takımı gol yediğinde moral düşüşündeki en büyük azalma (1 = %100, düşüş hiç olmaz; kaptanın soğukkanlılık ve karar verme ortalaması 20'yken, 10 ve altında hiç). 0 = kaptanın etkisi yok",
  },
  // GAME_DESIGN › Kişilik maçta (kullanıcı isteği, 2026-12-07). Hamıbıra onayı (2026-12-09):
  // önerilen sayılar.
  "engine.personality.ambitiousBigMatch": {
    schema: z.number().min(0).max(2),
    default: 0.25,
    description:
      "Hırslı oyuncunun derbide, kupa finalinde ve play-off maçında bütün özelliklerine eklenen değer",
  },
  "engine.personality.lazyLateDrain": {
    schema: z.number().min(0).max(1),
    default: DEFAULT_ENGINE_CONFIG.personality.lazyLateDrain,
    description:
      "Tembel oyuncunun 75. dakikadan sonra kondisyon kaybındaki artış oranı (0,15 = %15 daha hızlı)",
  },
  // GAME_DESIGN › Oyuncu durumu › Toparlanma. Eksikle orantılı toparlanma (Halit kararı, 2026-12-16;
  // önce günde sabit puan: 10, 30, 12). 0,23 → 0,35 (Halit kararı, 2026-12-16: "5–6 maçta %70"
  // hedefi ortalama oyuncu içindi). Simülasyon (Pzt/Çar/Cum, her maç 90 dk, antrenörsüz): kondisyonu
  // 10 olan ortalama oyuncu hep oynarsa 6. maçta ~%71, sonra %70–78; kondisyonu 20 ve iyi
  // kondisyonerli ~%84–89. 0,35 → 0,40 (Halit kararı, 2026-12-17: "40 yap"). Sezon ölçümü
  // (`pnpm --filter @kagz/server measure`, 12 kulüp, antrenörsüz): hep oynayan oyuncu 6. maçtan
  // sonra ~%76 → ~%79, ligde 2 gün arayla girişte %82,6 → %84, 3 gün arayla %85,4 → %87,7.
  // 0,40 → 0,50 (Halit kararı, 2026-12-18; canlıda admin ayarından yapıldı, varsayılan eşitlendi).
  // Ölçüm: hep oynayan oyuncu ~%84, 2 gün arayla %86,5, 3 gün arayla %90,2; sakatlık ve gol aynı.
  "condition.recoveryRate": {
    schema: z.number().min(0.01).max(2),
    default: 0.5,
    description:
      "Maçlar arası toparlanma: ortalama oyuncunun bir günde kapattığı kondisyon eksiği oranı (0,35 = %35)",
  },
  // GAME_DESIGN › Maça giriş kondisyonu › Dinlenme bonusu (kullanıcı isteği, 2026-12-17: "1 maç
  // oynamayan oyuncu ekstra yüzde 30 alsın"; düz +30 puan).
  "condition.restBonus": {
    schema: z.number().int().min(0).max(100),
    default: 30,
    description:
      "Dinlenme bonusu: kulübünün resmî maçında oynamayan oyuncunun maç bitince kazandığı kondisyon puanı",
  },
  "condition.recoveryAgeFrom": {
    schema: z.number().int().min(14).max(45),
    default: 28,
    description: "Toparlanmanın yavaşlamaya başladığı yaş",
  },
  "condition.recoveryAgePenalty": {
    schema: z.number().min(0).max(0.5),
    default: 0.04,
    description: "Bu yaştan sonraki her yıl için toparlanma kaybı (oran; en fazla yarıya iner)",
  },
  "condition.recoveryStaminaSpread": {
    schema: z.number().min(0).max(1),
    // 0,2 → 0,1 (2026-12-16): kondisyon özelliğinin asıl etkisi maç içinde (motor, yavaş yorulma).
    default: 0.1,
    description: "Kondisyon özelliğinin toparlanmaya etkisi (1 → −oran, 20 → +oran)",
  },
  // --- Gelişim (GAME_DESIGN › Gelişim): ΔMY = B × GK × A × S × T × M × (PO − MY) / PO + ε ---
  // Sayılar GAME_DESIGN › Gelişim sayıları tablosunda (Hamıbıra kararı, 2026-12-01).
  "development.ageBase.young": {
    schema: z.number().min(0).max(5),
    default: 0.85,
    description: "Yaş tabanı B, 16–20 yaş (haftalık MY; potansiyele uzaklık oranı 1 iken)",
  },
  "development.ageBase.mid": {
    schema: z.number().min(0).max(5),
    default: 0.5,
    description: "Yaş tabanı B, 21–24 yaş",
  },
  "development.ageBase.late": {
    schema: z.number().min(0).max(5),
    default: 0.25,
    description: "Yaş tabanı B, 25–28 yaş (29 ve üstü 0)",
  },
  // GAME_DESIGN: düzenli oynayan 1,0, az oynayan 0,8, hiç oynamayan 0,5.
  "development.minutes.partialFactor": {
    schema: z.number().min(0).max(1),
    default: 0.8,
    description: "Süre faktörü S: son 4 haftada az oynayan",
  },
  "development.minutes.noneFactor": {
    schema: z.number().min(0).max(1),
    default: 0.5,
    description: "Süre faktörü S: son 4 haftada hiç oynamayan",
  },
  "development.minutes.regularShare": {
    schema: z.number().min(0).max(1),
    default: 0.5,
    description: "Düzenli oynayan sayılmak için son 4 maçtaki dakikaların en az bu oranı",
  },
  "development.personality.standard": {
    schema: z.number().min(0.5).max(1.5),
    default: 1,
    description: "Kişilik çarpanı: standart (oyuncuların çoğu)",
  },
  "development.personality.ambitious": {
    schema: z.number().min(0.5).max(1.5),
    default: 1.08,
    description: "Kişilik çarpanı: hırslı",
  },
  "development.personality.professional": {
    schema: z.number().min(0.5).max(1.5),
    default: 1.04,
    description: "Kişilik çarpanı: profesyonel",
  },
  "development.personality.mediaDarling": {
    schema: z.number().min(0.5).max(1.5),
    default: 0.97,
    description: "Kişilik çarpanı: medya düşkünü",
  },
  "development.personality.lazy": {
    schema: z.number().min(0.5).max(1.5),
    default: 0.9,
    description: "Kişilik çarpanı: tembel",
  },
  "development.noise": {
    schema: z.number().min(0).max(1),
    default: 0.03,
    description: "Haftalık rastgele sapma ε (MY puanı, ±)",
  },
  "development.secondaryShare": {
    schema: z.number().min(0).max(1),
    default: 0.5,
    description: "Mevkinin ana özellikleri dışındaki özelliklerin gelişim payı",
  },
  // --- Günlük gelişim (GAME_DESIGN › Günlük gelişim; kullanıcı isteği 2026-12-05, sayılar Hamıbıra
  // kararı). Sezonun haftalık gelişimi sezon günlerine bölünür; toplam aynı kalır.
  "development.dailyHour": {
    schema: z.number().int().min(0).max(23),
    default: 6,
    description: "Günlük gelişimin (antrenman) işlendiği saat, lig saat diliminde",
  },
  // --- Özellik antrenmanı (GAME_DESIGN › Özellik antrenmanı; kullanıcı isteği 2026-12-05). ---
  "attributeTraining.points": {
    schema: z.number().int().min(1).max(30),
    default: 6,
    description: "Kulübün özellik antrenmanı puanı (oyunculara dağıtılır)",
  },
  "attributeTraining.maxPlayers": {
    schema: z.number().int().min(1).max(10),
    default: 3,
    description: "Aynı anda özellik antrenmanı yapabilen en çok oyuncu",
  },
  "attributeTraining.daysAtFullPoints": {
    schema: z.number().int().min(1).max(365),
    // Kullanıcı kararı (2026-12-09): 28 gün çok uzundu, haftada +5. Haftada üç maç günüyle iki maç
    // arası (oyun içinde bir hafta) +5: 7 → 2 (Halit kararı, 2026-12-13).
    default: 2,
    description:
      "Bütün puanlar tek oyuncudayken özelliğin 1 artması (ekranda +5) için gereken antrenman günü (puan yarıya inerse süre iki katı)",
  },
  "development.ratingEffect": {
    schema: z
      .object({
        neutral: z.number().min(1).max(10),
        perPoint: z.number().min(0).max(1),
        min: z.number().min(0.5).max(1),
        max: z.number().min(1).max(1.5),
      })
      .strict(),
    default: { neutral: 6.5, perPoint: 0.1, min: 0.85, max: 1.15 },
    description:
      "Maç puanının gelişime etkisi: kulübün son 4 lig maçında aldığı puanların ortalaması neutral'dan 1 puan yukarıda perPoint kadar hızlı, aşağıda o kadar yavaş (min–max arası); puanı olmayan 1",
  },
  // --- Yaşlanma ve emeklilik (GAME_DESIGN › Yaşlanma ve emeklilik; Hamıbıra kararı, 2026-12-02) ---
  "aging.slow": {
    schema: z.number().min(0).max(5),
    default: 0.5,
    description: 'Yaşlanma: "yavaş düşer" (sezon başına özellik puanı)',
  },
  "aging.medium": {
    schema: z.number().min(0).max(5),
    default: 0.8,
    description: 'Yaşlanma: "düşer" (sezon başına özellik puanı)',
  },
  "aging.fast": {
    schema: z.number().min(0).max(5),
    default: 1.2,
    description: 'Yaşlanma: "hızlı düşer" (sezon başına özellik puanı)',
  },
  "aging.mentalGain": {
    schema: z.number().min(0).max(5),
    default: 0.3,
    description: "30–32 yaşta zihinsel özelliklerin sezonluk artışı",
  },
  "aging.profileShift": {
    schema: z.number().int().min(0).max(5),
    default: 2,
    description: "Erken / geç yaşlanan profilin tabloyu kaydırdığı yıl",
  },
  "aging.keeperDelay": {
    schema: z.number().int().min(0).max(6),
    default: 3,
    description: "Kalecilerin geç yaşlandığı yıl",
  },
  "retirement.fromAge": {
    schema: z.number().int().min(25).max(45),
    default: 36,
    description: "Emekliliğin başladığı yaş (profil ve kaleci kaydırması uygulanır)",
  },
  "retirement.baseChance": {
    schema: z.number().min(0).max(1),
    default: 0.25,
    description: "O yaştaki emeklilik olasılığı",
  },
  "retirement.stepChance": {
    schema: z.number().min(0).max(1),
    default: 0.2,
    description: "Her yıl eklenen emeklilik olasılığı",
  },
  "retirement.maxChance": {
    schema: z.number().min(0).max(1),
    default: 0.95,
    description: "Emeklilik olasılığının üst sınırı (hiçbir zaman kesin değil)",
  },
  // GAME_DESIGN: A takım kadrosu en az 18 oyuncu.
  "squad.minFirst": {
    schema: z.number().int().min(11).max(25),
    default: 18,
    description: "Sezon başında A takımda olması gereken en az oyuncu (eksik otomatik tamamlanır)",
  },
  "squad.fillAbilityOffset": {
    schema: z.number().min(-40).max(0),
    default: -12,
    description:
      "Kadro eksiği için üretilen oyuncunun gücü: lig A takım ortalaması + bu değer (MY)",
  },
  // GAME_DESIGN › Büyük anlar: ihtimal = 0,25 × önem × Y_yaş × (1 + zayıf takım bonusu).
  "bigMoments.baseChance": {
    schema: z.number().min(0).max(1),
    default: 0.25,
    description: "Büyük an formülündeki sabit",
  },
  "bigMoments.importance": {
    schema: z.object({
      title: z.number().min(0).max(1),
      lateWinner: z.number().min(0).max(1),
      giantKilling: z.number().min(0).max(1),
      performance: z.number().min(0).max(1),
    }),
    default: { title: 1, lateWinner: 0.7, giantKilling: 0.6, performance: 0.3 },
    description:
      "Önem puanları: şampiyonluk golü / kurtarışı, son dakika golü, güçlü rakibe gol, hat-trick ya da maçın oyuncusu",
  },
  "bigMoments.lateMinute": {
    schema: z.number().int().min(45).max(90),
    default: 85,
    description: "Kazandıran gol bu dakikadan sonra atıldıysa son dakika golü sayılır",
  },
  "bigMoments.starRating": {
    schema: z.number().min(1).max(10),
    default: 9,
    description: "Maçın oyuncusunun büyük an sayılması için en az maç puanı",
  },
  "bigMoments.age": {
    schema: z.object({
      fullTo: z.number().int().min(15).max(45),
      halfTo: z.number().int().min(15).max(45),
      halfFactor: z.number().min(0).max(1),
    }),
    // GAME_DESIGN: 18–21 yaş 1,0; 22–23 yaş 0,5; 24 ve üstü 0; 18'den küçükler 18–21 gibi.
    default: { fullTo: 21, halfTo: 23, halfFactor: 0.5 },
    description: "Yaş çarpanı: şu yaşa kadar tam, şu yaşa kadar yarım (çarpanıyla), sonrası sıfır",
  },
  "bigMoments.underdog": {
    schema: z.object({ max: z.number().min(0).max(2), fullGap: z.number().min(0).max(50) }),
    // Hamıbıra kararı (2026-12-08; GAME_DESIGN › Büyük anlar): 10 MY farkta tam.
    default: { max: 0.5, fullGap: 10 },
    description:
      "Zayıf takım bonusu: ilk 11 ortalama MY farkı şu kadar olunca en fazla bonus; arası doğrusal",
  },
  "bigMoments.strongerGap": {
    schema: z.number().min(0).max(50),
    // Hamıbıra kararı (2026-12-08; GAME_DESIGN › Büyük anlar › Tanımlar).
    default: 5,
    description: "Rakibin ilk 11 ortalama MY'si en az bu kadar yüksekse çok güçlü rakip sayılır",
  },
  "bigMoments.titleSaveMinute": {
    schema: z.number().int().min(0).max(90),
    // Hamıbıra kararı (2026-12-08; GAME_DESIGN › Büyük anlar › Tanımlar).
    default: 75,
    description: "Şampiyonluk maçında bu dakikadan sonra, sonucu koruyan kurtarış büyük an sayılır",
  },
  "bigMoments.gain": {
    schema: z.object({
      min: z.number().int().min(0).max(20),
      max: z.number().int().min(0).max(20),
    }),
    default: { min: 2, max: 5 },
    description: "Büyük an tutunca potansiyel artışı (iki uç dahil)",
  },
  "bigMoments.careerMax": {
    schema: z.number().int().min(0).max(10),
    default: 2,
    description: "Bir oyuncu kariyeri boyunca en fazla kaç büyük an yaşar",
  },
  // Halit kararı (2026-12-01): seçilen grup ×1,20, diğerleri ×0,93; "Dengeli"de hepsi ×1.
  "training.focusMultiplier": {
    schema: z.number().min(1).max(2),
    default: 1.2,
    description: "Antrenman odağı: seçilen özellik grubunun gelişim çarpanı",
  },
  "training.otherMultiplier": {
    schema: z.number().min(0).max(1),
    default: 0.93,
    description: "Antrenman odağı: diğer grupların gelişim çarpanı",
  },
  "auth.inviteTtlHours": {
    schema: z.number().min(1).max(720),
    // Halit kararı (ROADMAP Notlar): 24 saat.
    default: 24,
    description: "Davet / şifre belirleme bağlantısının geçerlilik süresi (saat)",
  },
  "auth.groupInviteTtlHours": {
    schema: z.number().min(1).max(720),
    // Halit kararı (GAME_DESIGN › Grup davet bağlantısı): 12 saat.
    default: 12,
    description: "Grup davet bağlantısının geçerlilik süresi (saat)",
  },
  // GAME_DESIGN › Teknik notlar › E-posta (Halit kararı, 2026-12-04) süre ve sınır vermiyor.
  "auth.passwordResetTtlMinutes": {
    schema: z.number().int().min(10).max(1440),
    // Hamıbıra onayı (2026-12-09): ROADMAP Notlar'daki öneri 60 dakika.
    default: 60,
    description: "Şifre sıfırlama bağlantısının geçerlilik süresi (dakika)",
  },
  "auth.passwordResetPerEmailPerHour": {
    schema: z.number().int().min(1).max(20),
    // Hamıbıra onayı (2026-12-09): Gmail'in günlük sınırı ve kötüye kullanım için öneri.
    default: 3,
    description: "Bir e-posta için bir saatte istenebilecek şifre sıfırlama bağlantısı",
  },
  "auth.passwordResetPerIpPerHour": {
    schema: z.number().int().min(1).max(200),
    // Hamıbıra onayı (2026-12-09): aynı yerden (ör. ev ağı) birkaç kişi için yeterli öneri.
    default: 10,
    description: "Bir IP adresinden bir saatte yapılabilecek şifre sıfırlama isteği",
  },
  // GAME_DESIGN › Teknik notlar › E-posta: hatırlatmalar.
  "email.tacticReminderHours": {
    schema: z.number().min(0.5).max(48),
    // Hamıbıra onayı (2026-12-09): GAME_DESIGN "taktik kilidinden önce" diyor, ne kadar önce
    // demiyor; öneri.
    default: 3,
    description:
      "Taktik hatırlatması: maçın taktik kilidinden bu kadar saat önce, kulüp o maç için taktik kaydetmediyse",
  },
  "email.reminderGapMinutes": {
    schema: z.number().int().min(1).max(1440),
    default: 60,
    description:
      "Bir kişiye iki hatırlatma e-postası arasında en az bu kadar dakika; arada birikenler tek e-postada gider (GAME_DESIGN: aynı saatte tek e-posta)",
  },
  // Zincirleme kayıt (GAME_DESIGN › Admin paneli ve güven › Zincirleme kayıt; Halit kararı,
  // 2026-12-07): bir önceki gün, lig saatiyle bu saatten sonra mühürlenir (gece biten canlı
  // maçların kaydı da girsin diye gece yarısından biraz sonra).
  "seal.rules": {
    schema: z.object({ hour: z.number().int().min(0).max(23) }),
    // Hamıbıra onayı (2026-12-09): saat GAME_DESIGN'da yok ("her gece"); öneri.
    default: { hour: 4 },
    description: "Günün mührü: bir önceki gün, lig saatiyle bu saatten sonra mühürlenir",
  },
  "inbox.keepDays": {
    schema: z.number().int().min(7).max(365),
    // Hamıbıra onayı (2026-12-09): mesajların ne kadar saklanacağı GAME_DESIGN'da yok; öneri.
    default: 60,
    description: "Mesaj kutusundaki mesajlar bu kadar gün sonra silinir",
  },
  // Telefon bildirimi (GAME_DESIGN › Teknik notlar › Telefon bildirimi; kullanıcı isteği,
  // 2026-12-07). Hamıbıra onayı (2026-12-09): önerilen üç sayı.
  "push.matchLeadMinutes": {
    schema: z.number().int().min(1).max(180),
    default: 15,
    description: "Telefon bildirimi: maçın başlamasına bu kadar dakika kala menajerlere bildirim",
  },
  "push.tournamentLeadMinutes": {
    schema: z
      .number()
      .int()
      .min(1)
      .max(24 * 60),
    // Hamıbıra onayı (2026-12-09): ROADMAP notu "kayıt kapanmadan 1 saat önce".
    default: 60,
    description:
      "Telefon bildirimi: Salı Turnuvası kaydının kapanmasına bu kadar dakika kala, katılmamış menajerlere",
  },
  // Dalga bitiyor bildirimi (kullanıcı isteği ve kararı, 2026-12-09: önde olan da son dakikada
  // geçilebilir, herkese gider).
  "push.waveEndingLeadMinutes": {
    schema: z.number().int().min(1).max(180),
    default: 10,
    description:
      "Telefon bildirimi: transfer dalgasının açık artırmalarının bitmesine bu kadar dakika kala kulübü olan herkese",
  },
  "push.maxPerHour": {
    schema: z.number().int().min(1).max(60),
    default: 4,
    description:
      "Telefon bildirimi: kişi başına saatte en çok bu kadar bildirim; fazlası yalnızca mesaj kutusunda kalır",
  },
  "push.quietHours": {
    schema: z.object({
      start: z.number().int().min(0).max(23),
      end: z.number().int().min(0).max(23),
    }),
    // Kullanıcı kararı (2026-12-10): 00:00 yerine 01:00'de başlar; kış dalgalarının 01:00'deki
    // bitişi için 00:50'deki "dalga bitiyor" bildirimi gitsin.
    default: { start: 1, end: 8 },
    description:
      "Telefon bildirimi: lig saatiyle bu saatler arasında (başlangıç dahil, bitiş hariç) yalnızca maç bildirimi gider, gece düşen mesajın bildirimi sessiz saat bitince gider; ikisi eşitse sessiz saat yok",
  },
  // Ses odası bildirimi (kullanıcı isteği ve kararı, 2026-12-08).
  "push.voiceCooldownMinutes": {
    schema: z.number().int().min(1).max(1440),
    default: 30,
    description:
      "Telefon bildirimi: boş ses odasına biri girince herkese bildirim gider; aynı oda için bu kadar dakikada en çok bir kez",
  },
  "auth.totpSessionHours": {
    schema: z.number().min(0.25).max(720),
    default: 12,
    description: "Admin panelinde kod doğrulamasının geçerli kaldığı süre (saat)",
  },
  "live.speedRequestTtlSeconds": {
    schema: z.number().int().min(5).max(300),
    default: 30,
    description: "Canlı maçta 2x isteğinin yanıt bekleme süresi (saniye)",
  },
  // GAME_DESIGN › Maç izleme kuralları › Bot takımlar (Hamıbıra kararı, 2026-12-01): rakip bot
  // ise onaylayacak menajer olmadığından istek hemen kabul edilir.
  "live.botAcceptsSpeed": {
    schema: z.boolean(),
    default: true,
    description: "Canlı maçta rakip bot ise 2x isteği kendiliğinden kabul edilir",
  },
  // GAME_DESIGN › Maç izleme kuralları › Admin'in maç günü hızı (Halit kararı, 2026-12-04; 30x ve
  // 60x: Hamıbıra kararı, 2026-12-04). 1x her zaman listededir (menajerlerin seçtiği hız).
  "live.adminSpeeds": {
    schema: z
      .array(LiveSpeedSchema)
      .min(1)
      .refine((list) => list.includes(1), "1x listede olmalı")
      .refine((list) => new Set(list).size === list.length, "Aynı hız iki kez yazılamaz"),
    default: [...LIVE_SPEEDS],
    description: "Adminin bir maç gününün tüm maçları için seçebileceği yayın hızları",
  },
  // GAME_DESIGN › Canlı taktik değişikliği (Halit kararı, 2026-12-03; sınırsız: kullanıcı kararı,
  // 2026-12-10).
  "live.tacticWindows": {
    schema: z.number().int().min(0).max(10),
    default: DEFAULT_LIVE_TACTIC_WINDOWS,
    description:
      "Canlı maçta takım başına taktik değişikliği penceresi (devre arası saymaz; 0 = sınırsız)",
  },
  "live.tacticLeadSeconds": {
    // Canlı yayının önden gönderdiği süre (30) + görsel hareketin ileriye bakışı (30) altında
    // olamaz: yoksa yayında gösterilmiş an değişebilir.
    schema: z.number().int().min(60).max(600),
    default: DEFAULT_LIVE_TACTIC_LEAD_SECONDS,
    description: "Canlı taktik değişikliğinin devreye girmesine kadar geçen süre (maç saniyesi)",
  },
  // GAME_DESIGN › Analist › Maç içi danışman (kullanıcı kararı, 2026-12-08; sayılar Hamıbıra onayı,
  // 2026-12-09).
  "liveAdvice.rules": {
    schema: LiveAdviceRulesSchema,
    default: {
      readMinuteBest: 15,
      readMinutePerPoint: 1,
      concreteFrom: 8,
      boldFrom: 15,
      tiredBelow: 55,
      bookedFrom: 60,
    },
    description:
      "Maç içi danışman: rakibi okuduğu dakika (20'de readMinuteBest, her eksik puanda +readMinutePerPoint), somut (concreteFrom) ve cesur (boldFrom) öneri eşikleri, yorgunluk (tiredBelow %) ve sarı kart (bookedFrom. dakikadan) uyarısı",
  },
  "league.matchdayCron": {
    schema: z.string().min(9),
    // GAME_DESIGN › Lig ve sezon yapısı: haftada üç, Pazartesi, Çarşamba ve Cuma 22:00 (Halit
    // kararı, 2026-12-13; önce haftada bir, Cuma). İki maç arası oyun içinde bir hafta sayılır.
    default: "0 22 * * 1,3,5",
    description: "Maç günü zamanlaması (cron)",
  },
  // GAME_DESIGN › Admin paneli › Bekleyen kulüpleri lige al (kullanıcı isteği, 2026-12-09).
  // Hamıbıra onayı (2026-12-09): 36 saat. Gün Çarşamba'ydı; Çarşamba maç günü olunca Pazar
  // 22:00 (Halit kararı, 2026-12-13).
  "league.catchUpCron": {
    schema: z.string().min(9),
    default: "0 22 * * 0",
    description:
      "Sezon ortasında lige alınan kulüp için ek maç günü adayları (cron, lig saat diliminde)",
  },
  "league.catchUpClashHours": {
    schema: z.number().int().min(0).max(168),
    default: 36,
    description: "Kupa maçına bu kadar saatten yakın ek maç günü adayı kullanılmaz",
  },
  "league.timezone": {
    schema: z.string(),
    default: "Europe/Istanbul",
    description: "Maç saatleri için saat dilimi",
  },
  // GAME_DESIGN › Kulüp müzesi. Hamıbıra onayı (2026-12-09): 5 Halit'in Claude'unun varsayılanı
  // (ROADMAP Notlar).
  "museum.legendCount": {
    schema: z.number().int().min(1).max(20),
    default: 5,
    description: "Kulüp müzesi: en çok maç ve en çok gol listelerinden efsane sayısı",
  },
  // GAME_DESIGN › İddia ve kara market (Halit kararı, 2026-12-01). Jeton kulüp kasasından ayrıdır.
  "betting.startBalance": {
    schema: z.number().int().min(0).max(1000000),
    default: 1000,
    description: "İddia: başlangıç jetonu",
  },
  "betting.winReward": {
    schema: z.number().int().min(0).max(1000000),
    default: 1500,
    description: "İddia: kulübün (misafirde favorinin) kazandığı maç başına jeton",
  },
  "betting.drawReward": {
    schema: z.number().int().min(0).max(1000000),
    default: 1000,
    description: "İddia: berabere kalınan maç başına jeton",
  },
  "betting.lossReward": {
    schema: z.number().int().min(0).max(1000000),
    default: 600,
    description: "İddia: kaybedilen maç başına jeton (Halit kararı, 2026-12-14)",
  },
  "betting.minStake": {
    schema: z.number().int().min(1).max(1000000),
    default: 10,
    description: "İddia: kuponda en az yatırılan jeton",
  },
  "betting.maxStake": {
    schema: z.number().int().min(1).max(1000000),
    default: 500,
    description: "İddia: kuponda en çok yatırılan jeton",
  },
  "betting.minBankos": {
    schema: z.number().int().min(1).max(10),
    default: 1,
    description: "İddia: kuponda en az banko",
  },
  "betting.maxBankos": {
    schema: z.number().int().min(1).max(10),
    default: 3,
    description: "İddia: kuponda en çok banko",
  },
  "betting.maxExtras": {
    schema: z.number().int().min(0).max(20),
    default: 8,
    description: "İddia: bankoların yanına en çok ek seçim",
  },
  "betting.closeMinutes": {
    schema: z
      .number()
      .min(0)
      .max(24 * 60),
    default: 1,
    description: "İddia: kupon maçtan kaç dakika önce kapanır",
  },
  "betting.liveOddsFactor": {
    schema: z.number().min(0.1).max(1),
    default: 0.6,
    description: "Canlı iddia: oranlar maç öncesi orana göre bu çarpanla düşük (0,6 = %60)",
  },
  "betting.liveCloseMinute": {
    schema: z.number().int().min(1).max(90),
    default: 80,
    description: "Canlı iddia: bu dakikadan sonra kapanır",
  },
  "betting.oddsBoost": {
    schema: z.number().min(0).max(1),
    default: 0.1,
    description: "İddia: oranlar adil orandan bu oranda cömert (0,1 = %10)",
  },
  // GAME_DESIGN › Kara market: kozmetik (Halit kararı, 2026-12-01). Fiyatlar jeton.
  "market.priceCommon": {
    schema: z.number().int().min(0).max(1000000),
    default: 500,
    description: "Kara market: sıradan kozmetik fiyatı (jeton)",
  },
  "market.priceRare": {
    schema: z.number().int().min(0).max(1000000),
    default: 2000,
    description: "Kara market: nadir kozmetik fiyatı (jeton)",
  },
  "market.priceLegendary": {
    schema: z.number().int().min(0).max(1000000),
    default: 6000,
    description: "Kara market: efsane kozmetik fiyatı (jeton)",
  },
  // GAME_DESIGN › Kara market: stadyum süsleri (Halit kararı, 2026-12-18): yeni kademeler.
  "market.priceSelect": {
    schema: z.number().int().min(0).max(1000000),
    default: 1000,
    description: "Kara market: seçkin eşya fiyatı (jeton)",
  },
  "market.priceEpic": {
    schema: z.number().int().min(0).max(1000000),
    default: 15000,
    description: "Kara market: destansı eşya fiyatı (jeton)",
  },
  "decor.rights": {
    schema: DecorRightsTableSchema,
    default: DEFAULT_DECOR_RIGHTS,
    description:
      "Stadyum süsleri: stadyum seviyesine (1–5) göre pankart, pano, LED ve gösterişli süs hakları; deplasman hakları",
  },
  "decor.boardMaxLength": {
    schema: z.number().int().min(1).max(80),
    default: 36,
    description: "Stadyum süsleri: pano ve LED yazısı en çok kaç karakter",
  },
  "market.bannerMaxLength": {
    schema: z.number().int().min(1).max(80),
    default: 40,
    description: "Kara market: pankart yazısı en çok kaç karakter",
  },
  // GAME_DESIGN › Kara market: trol (Halit kararı, 2026-12-01). Fiyatlar 24 saatlik, jeton.
  "troll.price.managerNickname": {
    schema: z.number().int().min(0).max(1000000),
    default: 300,
    description: "Trol: menajere lakap fiyatı (24 saat; 48 saat ×1,5, 72 saat ×2)",
  },
  "troll.price.playerNickname": {
    schema: z.number().int().min(0).max(1000000),
    default: 300,
    description: "Trol: oyuncuya lakap fiyatı (24 saat; 48 saat ×1,5, 72 saat ×2)",
  },
  "troll.price.emblemScribble": {
    schema: z.number().int().min(0).max(1000000),
    default: 500,
    description: "Trol: amblem karalama fiyatı (24 saat; 48 saat ×1,5, 72 saat ×2)",
  },
  "troll.price.stadiumName": {
    schema: z.number().int().min(0).max(1000000),
    default: 500,
    description: "Trol: stadyum adı fiyatı (24 saat; 48 saat ×1,5, 72 saat ×2)",
  },
  "troll.price.pinkKit": {
    schema: z.number().int().min(0).max(1000000),
    default: 700,
    description: "Trol: pembe forma fiyatı (24 saat; 48 saat ×1,5, 72 saat ×2)",
  },
  "troll.price.fakeNews": {
    schema: z.number().int().min(0).max(1000000),
    default: 800,
    description: "Trol: yalan haber fiyatı (24 saat; 48 saat ×1,5, 72 saat ×2)",
  },
  "troll.anonMultiplier": {
    schema: z.number().min(1).max(10),
    default: 2,
    description: "Trol: anonim kalmak fiyatı bu kadar katlar",
  },
  "troll.mirrorPrice": {
    schema: z.number().int().min(0).max(1000000),
    default: 1200,
    description: "Trol savunması: ayna fiyatı",
  },
  "troll.mirrorHours": {
    schema: z.number().int().min(1).max(720),
    default: 72,
    description: "Trol savunması: ayna kaç saat sürer",
  },
  "troll.fakeNewsRevealHours": {
    schema: z.number().int().min(1).max(720),
    default: 24,
    description: "Trol: yalan haber kaç saat sonra açıklanır",
  },
  "troll.nicknameMaxLength": {
    schema: z.number().int().min(1).max(40),
    default: 24,
    description: "Trol: lakap en çok kaç karakter",
  },
  "troll.stadiumNameMaxLength": {
    schema: z.number().int().min(1).max(60),
    default: 40,
    description: "Trol: stadyum adı en çok kaç karakter",
  },
  "troll.extraMaxLength": {
    schema: z.number().int().min(0).max(200),
    default: 120,
    description: "Trol: yalan haberin ek cümlesi en çok kaç karakter",
  },
  // GAME_DESIGN › Haftanın golü (Halit kararı, 2026-12-01).
  "goalOfWeek.candidates": {
    schema: z.number().int().min(1).max(10),
    default: 5,
    description: "Haftanın golü aday sayısı (zorluk puanı en yüksek goller)",
  },
  // GAME_DESIGN › Sezon özeti kartı (öneri sayı, TODO(design)).
  "seasonSummary.minRatedMatches": {
    schema: z.number().int().min(1).max(60),
    default: 5,
    description:
      "Sezon özeti kartında en yüksek puanlı oyuncu ve alımlar için gereken en az maç (puanı olan)",
  },
  // GAME_DESIGN › Ayın menajeri (öneri sayı, TODO(design)).
  "awards.managerOfMonthReward": {
    schema: z.number().int().min(0).max(100_000),
    default: 500,
    description: "Ayın menajerine verilen jeton (her 4 lig haftasında bir)",
  },
  // GAME_DESIGN › Haftanın 11'i (öneri sayı, TODO(design)).
  "teamOfWeek.minMinutes": {
    schema: z.number().int().min(0).max(90),
    default: 60,
    description: "Haftanın 11'ine girmek için o hafta en az oynanan dakika",
  },
  // GAME_DESIGN › Bot takımlar (Halit kararı): 5 güç seviyesi = ilk 11 ortalama MY. 2026-12-05'te
  // 10 MY yükseldi (önce 45 / 52 / 58 / 64 / 70).
  "bot.strength.veryWeak": {
    schema: z.number().min(1).max(100),
    default: 55,
    description: "Bot takım gücü, çok zayıf (ilk 11 ortalama MY)",
  },
  "bot.strength.weak": {
    schema: z.number().min(1).max(100),
    default: 62,
    description: "Bot takım gücü, zayıf (ilk 11 ortalama MY)",
  },
  "bot.strength.average": {
    schema: z.number().min(1).max(100),
    default: 68,
    description: "Bot takım gücü, orta (ilk 11 ortalama MY)",
  },
  "bot.strength.strong": {
    schema: z.number().min(1).max(100),
    default: 74,
    description: "Bot takım gücü, güçlü (ilk 11 ortalama MY)",
  },
  "bot.strength.veryStrong": {
    schema: z.number().min(1).max(100),
    default: 80,
    description: "Bot takım gücü, çok güçlü (ilk 11 ortalama MY)",
  },
  // GAME_DESIGN › Bot formasyonu (kullanıcı kararı, 2026-12-17): ölçümde 4-4-2'ye
  // karşı birçok formasyon kolay puan alıyordu; havuzdaki dördüne karşı kullanıcının ortalaması
  // 1,42 → 1,33 puan.
  "bot.formations": {
    schema: z
      .array(FormationSchema)
      .min(1)
      .max(FORMATIONS.length)
      .refine((pool) => new Set(pool).size === pool.length, "Aynı formasyon iki kez yazılamaz"),
    default: ["4-2-3-1", "4-3-3", "5-3-2", "5-4-1"] as Formation[],
    description:
      "Menajeri olmayan kulüplerin (bot) formasyon havuzu: her bot buradan kulüp kimliğiyle çekilen sabit bir formasyon oynar",
  },
  "league.maxClubs": {
    schema: z.number().int().min(2).max(40),
    default: 25,
    description: "Ligdeki en fazla kulüp sayısı (admin bu sayıya kadar bot takım oluşturabilir)",
  },
  "league.teams": {
    schema: z.number().int().min(2).max(40),
    default: 12,
    description: "Ligde en az takım sayısı; eksikler sezon başında bot takımla tamamlanır",
  },
  "league.fillBotOffset": {
    schema: z.number().min(-30).max(10),
    default: -5,
    description:
      "Eksikleri dolduran botların ilk 11 gücü: kullanıcı takımlarının ortalamasına göre MY farkı",
  },
  "league.tacticLockMinutes": {
    schema: z
      .number()
      .int()
      .min(0)
      .max(24 * 60),
    default: 60,
    description: "Taktik maçtan kaç dakika önce kilitlenir",
  },
  "discipline.directRedBan": {
    schema: z.number().int().min(0).max(10),
    default: 2,
    description: "Direkt kırmızı kartın cezası (maç)",
  },
  "discipline.secondYellowBan": {
    schema: z.number().int().min(0).max(10),
    default: 1,
    description: "İkinci sarıdan kırmızı kartın cezası (maç)",
  },
  "discipline.yellowLimit": {
    schema: z.number().int().min(2).max(20),
    default: 4,
    description: "Kaç sarı kartta ceza gelir (sezon içinde biriken)",
  },
  "discipline.yellowBan": {
    schema: z.number().int().min(0).max(10),
    default: 1,
    description: "Sarı kart sınırına ulaşmanın cezası (maç)",
  },
  // Halit kararı (2026-12-06): en çok 20 gün, uzun sakatlık nadir (GAME_DESIGN › Sakatlık).
  // Haftada üç maç günüyle süreler üçte bire indi (Halit kararı, 2026-12-13): kaçırılan maç sayısı
  // haftada bir maç günündeki gibi kalır (önce [2, 5, 9, 14, 17, 20]).
  "injury.days": {
    schema: z.array(z.number().min(0).max(60)).min(1).max(10),
    default: [1, 2, 3, 5, 6, 7],
    description:
      "Sakatlık süresi (gün): motorun verdiği ağırlık 1, 2, 3, 4, 5, 6 için sırayla (olasılık %45, %25, %15, %10, –, %5)",
  },
  // GAME_DESIGN › Süre isteyen oyuncu (kullanıcı isteği, 2026-12-07). Hamıbıra onayı (2026-12-09):
  // önerilen üç sayı; medya düşkünündeki 3 maçın ayar adı GAME_DESIGN'da yok.
  "playingTime.matches": {
    schema: z.number().int().min(1).max(10),
    default: 4,
    description: "Süre isteyen oyuncu: kulübün son kaç lig maçına bakılır",
  },
  "playingTime.mediaDarlingMatches": {
    schema: z.number().int().min(1).max(10),
    default: 3,
    description: "Süre isteyen oyuncu: medya düşkünü oyuncuda kaç lig maçı yeter",
  },
  "playingTime.minMinutes": {
    schema: z.number().int().min(1).max(360),
    default: 45,
    description:
      "Süre isteyen oyuncu: bakılan maçlarda toplam bu kadar dakikadan az oynayan süre ister; bir lig maçında bu kadar oynayınca etiket kalkar",
  },
  // GAME_DESIGN › Oyuncu morali (kullanıcı isteği, 2026-12-10: etki en çok ±0,5, dört tetikleyici,
  // kişilik etkili, yalnızca sahibine). Değişim sayıları ölçümle seçildi (20 000 maçlık benzetim:
  // güçlü takımın ilk 11'i ortalama +0,25, dipteki −0,12; ROADMAP Notlar).
  "morale.effect": {
    schema: z.number().min(0).max(1),
    default: DEFAULT_ENGINE_CONFIG.moraleEffect,
    description:
      "Oyuncu morali: seviye başına bütün özelliklere eklenen değer (yüksek +1 seviye, çok yüksek +2 seviye; düşükte eksi)",
  },
  "morale.levels": {
    schema: z.object({
      high: z.number().min(0.5).max(20),
      veryHigh: z.number().min(0.5).max(20),
      max: z.number().min(1).max(20),
    }),
    default: { high: 2, veryHigh: 6, max: 10 },
    description:
      "Oyuncu morali: moral puanı (−max…+max) en az high ise yüksek, en az veryHigh ise çok yüksek (eksi tarafta düşük ve çok düşük)",
  },
  "morale.changes": {
    schema: z.object({
      settle: z.number().min(0).max(1),
      win: z.number().min(0).max(10),
      loss: z.number().min(-10).max(0),
      derby: z.number().min(1).max(5),
      started: z.number().min(0).max(10),
      wantsPlayingTime: z.number().min(-10).max(0),
      goodRating: z.object({ at: z.number().min(1).max(10), delta: z.number().min(0).max(10) }),
      badRating: z.object({ at: z.number().min(1).max(10), delta: z.number().min(-10).max(0) }),
      contractEnding: z.number().min(-10).max(0),
    }),
    default: {
      settle: 0.35,
      win: 2,
      loss: -2,
      derby: 1.5,
      started: 0.5,
      wantsPlayingTime: -1.5,
      goodRating: { at: 7.5, delta: 1 },
      badRating: { at: 5.9, delta: -1 },
      contractEnding: -0.5,
    },
    description:
      "Oyuncu morali, kulübün her resmî maçından sonra: önce puanın settle oranı normale döner, sonra galibiyet (win) / mağlubiyet (loss; derbide ×derby), ilk 11'de oynama (started), süre isteme (wantsPlayingTime), maç puanı en az goodRating.at ya da en çok badRating.at, menajerli kulüpte sözleşmesinin son sezonu (contractEnding) eklenir",
  },
  "morale.personality": {
    schema: z.object({
      professional: z.number().min(0).max(3),
      mediaDarling: z.number().min(0).max(3),
      ambitiousLoss: z.number().min(0).max(3),
    }),
    default: { professional: 0.5, mediaDarling: 2, ambitiousLoss: 1.5 },
    description:
      "Oyuncu morali: kişiliğe göre değişim çarpanı (profesyonel bütün değişimlerde, medya düşkünü bütün değişimlerde, hırslı yalnızca mağlubiyette); normale dönüş herkeste aynı",
  },
  "league.squadMin": { schema: z.number().int(), default: 18, description: "A takım en az oyuncu" },
  "league.squadMax": {
    schema: z.number().int(),
    default: 25,
    description: "A takım en fazla oyuncu",
  },
  "league.pafMax": { schema: z.number().int(), default: 15, description: "PAF en fazla oyuncu" },
  "league.pafMaxAge": { schema: z.number().int(), default: 21, description: "PAF yaş sınırı" },
  // --- Transfer dönemleri ve ekonomi (Hamıbıra kararı, 2026-12-02; GAME_DESIGN › Transfer) ---
  "auction.enabled": {
    schema: z.boolean(),
    default: true,
    description: "Transfer dönemleri sezon başlatılırken takvime yazılsın mı",
  },
  "auction.poolPerPosition": {
    schema: z.object({
      summer: z.number().int().min(0).max(10),
      winter: z.number().int().min(0).max(10),
    }),
    default: { summer: 4, winter: 2 },
    description:
      "Havuz büyüklüğü: her dalgada her mevkiden ligin çıkardığı oyuncu sayısı, yaz ve kış (12 mevki × 6 dalga: yaz 4 → dönemde 288 oyuncu)",
  },
  "auction.pool": {
    schema: z.object({
      abilitySd: z.number().min(0).max(30),
      abilitySpread: z.number().min(0).max(40),
      starShare: z.number().min(0).max(1),
      starPotentialMin: z.number().int().min(1).max(100),
      starPotentialMax: z.number().int().min(1).max(100),
    }),
    // Hamıbıra onayı (2026-12-09): GAME_DESIGN "dengeli, birkaç yüksek potansiyelli genç" diyor;
    // sayılar seçildi. Halit kararı (2026-12-07): olgunlar lig ortalamasından en çok 5 uzak; sapma
    // 2,5.
    default: {
      abilitySd: 2.5,
      abilitySpread: 5,
      starShare: 0.1,
      starPotentialMin: 82,
      starPotentialMax: 92,
    },
    description:
      "Havuzun bileşimi: MY'nin lig ortalaması çevresindeki yayılımı (sapma, en çok fark; olgunlarda kesin sınır, gençlerde yarısı), yüksek potansiyelli gençlerin payı ve potansiyel aralığı",
  },
  // GAME_DESIGN › Transfer › Havuzun içeriği (Halit kararı, 2026-12-07): gençler yaşa göre zayıf.
  "auction.poolYoungGap": {
    schema: z
      .object({ at17: z.number().min(-40).max(10), at21: z.number().min(-40).max(10) })
      .strict(),
    default: { at17: -12, at21: -4 },
    description:
      "Havuzdaki 17–21 yaş gençlerin MY'si: lig ortalamasına göre 17 yaşında at17, 21 yaşında at21 (arası doğrusal); fark potansiyel payına eklenir",
  },
  // Halit kararı (2026-12-07): her transfer döneminde 1–2 istisna yıldız. Yaş, MY ve PO seçildi.
  "auction.poolWonderkids": {
    schema: z
      .object({
        countMin: z.number().int().min(0).max(10),
        countMax: z.number().int().min(0).max(10),
        ageMin: z.number().int().min(16).max(25),
        ageMax: z.number().int().min(16).max(25),
        abilityAboveMin: z.number().int().min(-20).max(30),
        abilityAboveMax: z.number().int().min(-20).max(30),
        potentialMin: z.number().int().min(1).max(100),
        potentialMax: z.number().int().min(1).max(100),
      })
      .strict(),
    default: {
      countMin: 1,
      countMax: 2,
      ageMin: 17,
      ageMax: 19,
      abilityAboveMin: 2,
      abilityAboveMax: 6,
      potentialMin: 88,
      potentialMax: 95,
    },
    description:
      "İstisna yıldızlar: her transfer döneminde countMin–countMax genç (ageMin–ageMax yaş); MY lig ortalamasının abilityAboveMin–Max üstü, PO potentialMin–Max. Havuzun sayısını değiştirmez",
  },
  // Dalgalı havuz (Halit kararı, 2026-12-04; GAME_DESIGN › Transfer › Dalgalı havuz).
  "auction.windowHours": {
    schema: z.number().min(1).max(336),
    default: 72,
    description: "Transfer döneminin süresi (saat); oyuncular bu sürede dalgalar halinde çıkar",
  },
  "auction.waveHours": {
    schema: z.number().min(1).max(336),
    default: 12,
    description:
      "Dalga aralığı ve süresi (saat): bu kadar saatte bir yeni dalga açılır, her dalganın açık artırması bu kadar sürer",
  },
  "auction.extensionMinutes": {
    schema: z.number().min(0).max(120),
    default: 10,
    description:
      "Son dakika koruması: bitişe bu kadar dakikadan az kala gelen teklif süreyi bu kadar uzatır",
  },
  "economy.openingBudget": {
    schema: z.number().int().min(0),
    default: 14_000_000,
    description: "Açılış bakiyesi (€): her kulübe lige katıldığı ilk sezonda bir kez",
  },
  "economy.lateOpeningBudgetFactor": {
    schema: z.number().min(0).max(3),
    default: 1,
    description:
      "Lige sonradan katılan kulübün açılış bakiyesi: menajerli kulüplerin ortalama bütçesinin bu katı (açılış bakiyesinden az değil)",
  },
  "economy.releaseCompensationRate": {
    schema: z.number().min(0).max(1),
    default: 0.5,
    description: "Serbest bırakma tazminatı: kalan sözleşme bedelinin bu oranı",
  },
  "loan.maxAmount": {
    schema: z.number().int().min(0),
    default: 5_000_000,
    description:
      "Kredi: bir kulübün çekebileceği en yüksek tutar (€; kullanıcı isteği, 2026-12-07)",
  },
  "loan.step": {
    schema: z.number().int().positive(),
    default: 500_000,
    description: "Kredi: tutar adımı ve en düşük tutar (€)",
  },
  "loan.interestRate": {
    schema: z.number().min(0).max(1),
    default: 0.1,
    description: "Kredi faizi: geri ödenecek tutar çekilenin (1 + oran) katı (çekerken sabitlenir)",
  },
  "loan.termMatches": {
    schema: z.number().int().min(1).max(60),
    default: 10,
    description: "Kredi vadesi (resmî maç; dostluk sayılmaz). Taksitli planda taksit sayısı",
  },
  "loan.graceMatches": {
    schema: z.number().int().min(1).max(60),
    default: 5,
    description: "Kredi: vadesinde ödenmeyen borca verilen ek süre (maç); her cezada yeniden",
  },
  "loan.penaltyPoints": {
    schema: z.number().int().min(1).max(30),
    default: 3,
    description: "Kredi: vadesinde (ya da ek sürede) ödenmeyen borç için silinen lig puanı",
  },
  // GAME_DESIGN › Sezon hedefi (kullanıcı isteği, 2026-12-07). Hamıbıra onayı (2026-12-09):
  // önerilen sayılar.
  "seasonGoal.reward": {
    schema: z.number().int().min(0),
    default: 3000,
    description: "Sezon hedefi: tutturan menajere verilen jeton",
  },
  "seasonGoal.youthMinutes": {
    schema: z.number().int().min(1),
    default: 1500,
    description:
      "Sezon hedefi (Gençlik): genç oyuncuların sezonun lig maçlarında oynaması gereken toplam dakika",
  },
  "seasonGoal.youthMaxAge": {
    schema: z.number().int().min(15).max(45),
    default: 21,
    description: "Sezon hedefi (Gençlik): sayılan en büyük yaş (bu yaş dahil)",
  },
  "economy.quickSaleRate": {
    schema: z.number().min(0).max(1),
    default: 0.75,
    description:
      "Lige direkt satış: oyuncunun taban fiyatının bu oranı hemen kulübe girer (Hamıbıra kararı, 2026-12-05)",
  },
  "auction.summerOpensDaysBefore": {
    schema: z.number().min(0).max(30),
    default: 7,
    description: "Yaz dönemi sezonun ilk maçından bu kadar gün önce açılır (sezon öncesi haftası)",
  },
  "auction.winterOpensAfterHours": {
    schema: z.number().min(0).max(96),
    default: 15,
    description:
      "Kış dönemi ilk yarının son maçından bu kadar saat sonra açılır (21:00 maçında ertesi gün 12:00)",
  },
  "league.midSeasonBreakDays": {
    schema: z.number().int().min(0).max(30),
    default: 4,
    description:
      "Devre arası: ikinci yarının ilk maçı, ilk yarının son maçından en az bu kadar gün sonra",
  },
  "auction.basePrice": {
    schema: z.object({
      base: z.number().min(1),
      growth: z.number().min(1).max(2),
      pivot: z.number().min(1).max(100),
    }),
    // Pivot 2026-12-05'te 50'den 64'e (Halit kararı): oyuncular ~14 MY güçlendi, fiyatlar aynı kalsın.
    // 2026-12-09'da 64'ten 62'ye (Hamıbıra kararı): MY ağırlıkları değişince (motor 0.35.0) kayıtlı
    // oyuncuların MY'si ortalama 2,4 düştü, kadro değeri %12 azaldı; 62 eski seviyeye getirir
    // (−%1,6). Yeni üretilen oyuncunun MY'si kaymaz: sıfırdan kurulan ligde fiyatlar 64'e göre %12
    // yüksektir.
    default: { base: 250_000, growth: 1.06, pivot: 62 },
    description: "Taban fiyat (€): base × growth^(MY − pivot) × yaş çarpanı",
  },
  "auction.ageFactors": {
    schema: z.object({
      youngTo: z.number().int(),
      young: z.number().min(0),
      primeTo: z.number().int(),
      prime: z.number().min(0),
      matureTo: z.number().int(),
      mature: z.number().min(0),
      old: z.number().min(0),
    }),
    default: {
      youngTo: 21,
      young: 1.3,
      primeTo: 27,
      prime: 1,
      matureTo: 30,
      mature: 0.8,
      old: 0.5,
    },
    description:
      "Taban fiyatın yaş çarpanı: 21'e kadar 1,3; 27'ye kadar 1; 30'a kadar 0,8; sonrası 0,5",
  },
  "economy.wageShare": {
    schema: z.number().min(0).max(1),
    default: 0.18,
    description: "Sezonluk maaş: oyuncunun taban fiyatının bu oranı",
  },
  "contract.seasons": {
    schema: z.object({
      youngTo: z.number().int(),
      young: z.number().int().min(1).max(3),
      primeTo: z.number().int(),
      prime: z.number().int().min(1).max(3),
      old: z.number().int().min(1).max(3),
    }),
    default: { youngTo: 23, young: 3, primeTo: 29, prime: 2, old: 1 },
    description: "Sözleşme süresi (sezon): 23 yaşa kadar 3, 29'a kadar 2, sonrası 1",
  },
  "economy.leagueSharePerClub": {
    schema: z.number().int().min(0),
    default: 6_000_000,
    description: "Kulüp başına sezonluk lig ortak geliri (€)",
  },
  "economy.wageCapMultiple": {
    schema: z.number().min(0).max(10),
    default: 0.6,
    description: "Maaş tavanı: lig ortak gelirinin bu katı (herkes için aynı)",
  },
  "economy.winBonus": {
    schema: z.number().int().min(0),
    default: 150_000,
    description: "Performans primi: galibiyet başına (€)",
  },
  "economy.drawBonus": {
    schema: z.number().int().min(0),
    default: 50_000,
    description: "Performans primi: beraberlik başına (€)",
  },
  // GAME_DESIGN › Sezon sonu sıralama ödülü (Halit kararı, 2026-12-07).
  "economy.leaguePrize": {
    schema: z.array(z.number().int().min(0)).max(20),
    default: [5_000_000, 3_000_000, 1_000_000],
    description:
      "Sezon sonu sıralama ödülü (€): sırayla 1., 2., 3. … bitirene; 1. Lig'de gelir çarpanıyla",
  },
  "economy.tickets": {
    schema: z.object({
      fullHouse: z.number().int().min(0),
      baseOccupancy: z.number().min(0).max(1),
      formStep: z.number().min(0).max(0.2),
      opponentSwing: z.number().min(0).max(0.5),
      minOccupancy: z.number().min(0).max(1),
    }),
    // GAME_DESIGN: bilet geliri = kapasite × doluluk; doluluk form ve rakibin gücüne bağlı.
    // Hamıbıra onayı (2026-12-09): sayılar seçildi (ortalama maç ≈ 225 bin €, gelirin ~%25'i).
    // Stadyum seviyesi (kapasite) Faz 5'te çarpan olarak eklenecek.
    default: {
      fullHouse: 300_000,
      baseOccupancy: 0.75,
      formStep: 0.03,
      opponentSwing: 0.1,
      minOccupancy: 0.4,
    },
    description:
      "Bilet geliri: dolu stadyum geliri (€), taban doluluk, son 5 maçın formu başına doluluk, rakibin sırasına göre en çok fark, en az doluluk",
  },
  "economy.revenueShares": {
    schema: z.object({ shared: z.number(), tickets: z.number(), performance: z.number() }),
    default: { shared: 0.6, tickets: 0.25, performance: 0.15 },
    description: "Gelir payları: ortak gelir, bilet, performans primi",
  },
  "economy.sellLevyRate": {
    schema: z.number().min(0).max(1),
    default: 0.15,
    description: "Oyuncu satışında lig ortak fonuna giden kesinti",
  },
  // GAME_DESIGN › Takas ve doğrudan satış (Halit kararı, 2026-12-04; süre ve açık teklif sınırı
  // Hamıbıra kararı, 2026-12-05).
  "trade.maxValueGap": {
    schema: z.number().min(0).max(1),
    default: TRADE_MAX_VALUE_GAP,
    description: "Takas adalet sınırı: küçük değer büyüğün en az (1 − bu oran) katı olmalı",
  },
  "trade.ttlHours": {
    schema: z.number().min(1).max(168),
    default: 24,
    description: "Takas teklifinin geçerlilik süresi (saat)",
  },
  "trade.maxOpen": {
    schema: z.number().int().min(1).max(50),
    default: 5,
    description: "Bir kulübün aynı anda açık tutabileceği giden takas teklifi sayısı",
  },
  // GAME_DESIGN › Kiralık oyuncu (kullanıcı isteği, 2026-12-07). Kulüp kredisi (`loan.*`) ayrıdır.
  // Hamıbıra onayı (2026-12-09): önerilen üç sayı.
  "loanPlayer.maxAge": {
    schema: z.number().int().min(14).max(60),
    default: 23,
    description: "Kiralanabilecek oyuncunun en büyük yaşı",
  },
  "loanPlayer.maxIn": {
    schema: z.number().int().min(0).max(25),
    default: 2,
    description: "Bir kulübün aynı anda kiralayabileceği oyuncu sayısı",
  },
  "loanPlayer.maxOut": {
    schema: z.number().int().min(0).max(25),
    default: 2,
    description: "Bir kulübün aynı anda kiraya verebileceği oyuncu sayısı",
  },
  // GAME_DESIGN › Dostluk maçı (Halit kararı, 2026-12-06: teklif, her zaman, etkisiz, herkes izler).
  // Saat ve sınır sayıları önerilip onaylandı (Halit, 2026-12-06).
  // Otomatik denetim: ligin nabzı (kullanıcı isteği, 2026-12-09; `health/league-pulse.ts`).
  // Hamıbıra onayı (2026-12-09): önerilen eşikler.
  "audit.pulse": {
    schema: z.object({
      minutes: z.number().int().min(5).max(1440),
      positionMy: z.number().min(0.1).max(50),
      priceIndexPct: z.number().min(1).max(100),
      playerMy: z.number().int().min(1).max(100),
    }),
    default: { minutes: 60, positionMy: 1.5, priceIndexPct: 10, playerMy: 6 },
    description:
      "Otomatik denetim: kaç dakikada bir ligin özeti alınır; mevki ortalama MY, fiyat endeksi (%) ve tek oyuncu MY değişimi bu eşikleri geçerse adminlere mesaj gider",
  },
  "friendly.minLeadMinutes": {
    schema: z.number().int().min(0).max(1440),
    default: 10,
    description: "Dostluk maçı en erken kaç dakika sonraya konur (izleyiciler gelebilsin)",
  },
  "friendly.maxLeadDays": {
    schema: z.number().int().min(1).max(60),
    default: 7,
    description: "Dostluk maçı en geç kaç gün sonraya konur",
  },
  "friendly.clashHours": {
    schema: z.number().min(0).max(48),
    default: 2,
    description: "Dostluk maçı iki kulübün başka bir maçına kaç saatten yakın olamaz",
  },
  "friendly.ttlHours": {
    schema: z.number().int().min(1).max(168),
    default: 24,
    description: "Dostluk maçı teklifinin geçerlilik süresi (saat)",
  },
  "friendly.maxOpen": {
    schema: z.number().int().min(1).max(20),
    default: 3,
    description: "Bir kulübün aynı anda açık tutabileceği giden dostluk maçı teklifi sayısı",
  },
  // GAME_DESIGN › Bahisli dostluk maçı. Hamıbıra onayı (2026-12-09): önerilen sayılar (kullanıcı
  // isteği, 2026-12-07).
  "friendly.wagerMin": {
    schema: z.number().int().min(1).max(1_000_000),
    default: 100,
    description: "Bahisli dostluk maçında bir tarafın koyabileceği en az jeton",
  },
  "friendly.wagerMax": {
    schema: z.number().int().min(1).max(1_000_000),
    default: 2000,
    description: "Bahisli dostluk maçında bir tarafın koyabileceği en çok jeton",
  },
  "friendly.wagersPerWeek": {
    schema: z.number().int().min(0).max(50),
    default: 2,
    description:
      "Bir menajerin lig haftasında oynayabileceği bahisli dostluk maçı sayısı (0: kapalı)",
  },
  // GAME_DESIGN › Stadyum ve ekonomi › Sponsor. Tutarlar ve hedef kuralı: Hamıbıra onayı
  // (2026-12-09); özellik Halit kararı (2026-12-04). Gelir farkı sınırına karşı
  // `league/sponsor-balance.test.ts` ölçer.
  "economy.sponsor": {
    schema: z.object({
      fixed: z.object({ upfront: z.number().int().min(0), bonus: z.number().int().min(0) }),
      target: z.object({ upfront: z.number().int().min(0), bonus: z.number().int().min(0) }),
      mixed: z.object({ upfront: z.number().int().min(0), bonus: z.number().int().min(0) }),
      targetMargin: z.number().int().min(0).max(10),
    }),
    default: {
      fixed: { upfront: 1_000_000, bonus: 0 },
      target: { upfront: 400_000, bonus: 1_400_000 },
      mixed: { upfront: 700_000, bonus: 600_000 },
      targetMargin: 1,
    },
    description:
      "Sponsor teklifleri (€): sabit, hedefli, karışık; peşin tutar seçilince, prim sezon sonunda hedef tutarsa. Hedef: kendi liginde ilk (sezon başı ilk 11 gücü sırası − targetMargin), en az ilk 1",
  },
  // GAME_DESIGN › Oyuncu modeli (Halit kararı, 2026-12-05): PO ortalaması 70, wonderkid (85+) payı
  // ~%2 kalsın diye sapma daraldı (Hamıbıra ölçümü: başlangıç kadrolarında 85+ ~%2).
  "generator.potentialMean": {
    schema: z.number().min(30).max(90),
    default: 70,
    description: "Üretilen oyuncuların PO ortalaması",
  },
  "generator.potentialSd": {
    schema: z.number().min(1).max(30),
    default: 7,
    description: "PO standart sapması (~%2'si 85 üstü)",
  },
  // GAME_DESIGN › Başlangıç A takımı (Halit kararı, 2026-12-05).
  "generator.squadAverage": {
    schema: z.number().min(30).max(90),
    default: 68,
    description:
      "Başlangıç A takımı (seed, lig sıfırlama, lig yokken kurulan kulüp): 20 oyuncunun MY ortalaması",
  },
  "generator.squadMinAbility": {
    schema: z.number().min(15).max(90),
    default: 60,
    description: "Üretilen A takımlarda MY tabanı: hiçbir oyuncu bunun altında değil",
  },
  // Hamıbıra onayı (2026-12-09): GAME_DESIGN "çok zayıf botta taban güce göre aşağı kayar" diyor,
  // ne kadar kaydığı yok. 2 → çok zayıf bot (ilk 11 55) tabanı 53; zayıf (62) ve üstü 60'ta kalır.
  "generator.squadFloorGap": {
    schema: z.number().min(0).max(30),
    default: 2,
    description:
      "İlk 11 hedefi tabana yakın botta taban: en çok (ilk 11 hedefi − bu sayı); çok zayıf bot için",
  },
  // GAME_DESIGN › Görünürlük: iyi bir hoca ±4'e, kötü bir hoca ±12'ye kadar açar. Hocasız kulüp
  // en geniş aralığı görür (Halit kararı, 2026-12-01).
  "potential.halfWidthBest": {
    schema: z.number().int().min(1).max(40),
    default: 4,
    description:
      "Potansiyel aralığı: en iyi hocanın (oyuncu tanıma 20) yarı genişliği. Değişirse aralıklar yeniden çekilir",
  },
  "potential.halfWidthWorst": {
    schema: z.number().int().min(1).max(40),
    default: 12,
    description:
      "Potansiyel aralığı: en kötü hocanın (oyuncu tanıma 1) ve hocasız kulübün yarı genişliği",
  },
  // --- Antrenör (GAME_DESIGN › Antrenör). Sözleşme süresi ve kovma tazminatı GAME_DESIGN'dan;
  // üretim aralıkları, maaş ve imza ücreti web mock'unun ölçeği.
  // GAME_DESIGN › Doğrudan anlaşma: ilk 11 MY'den aday genel seviyesine geçiş web mock'unun ölçeği
  // (3 MY = 1 seviye). Hamıbıra onayı (2026-12-09); ilk test sezonundan sonra verilerle gözden
  // geçirilir.
  "coach.shortlist": {
    schema: z.object({
      strengthPerLevel: z.number().min(0.5).max(20),
      maxLevel: z.number().min(0).max(6),
      jitter: z.number().int().min(0).max(3),
      freeAgentTolerance: z.number().min(0).max(20),
    }),
    default: { strengthPerLevel: 3, maxLevel: 3, jitter: 1, freeAgentTolerance: 1 },
    description:
      "Haftalık antrenör aday listesi: kulübün ilk 11 gücü lig ortalamasından her strengthPerLevel MY farkta adayların genel seviyesi 1 kayar (en fazla ±maxLevel; scout ağı kayması üstüne eklenir), her aday ayrıca ±jitter şans payı alır. Serbest antrenör, özellik ortalaması hedefe freeAgentTolerance kadar yakınsa yeni aday yerine listeye çıkar",
  },
  // Hamıbıra kararı (2026-12-08; GAME_DESIGN › Antrenör › Sayılar): üretim aralıkları.
  "coach.generator": {
    schema: z.object({
      strongMin: z.number().int().min(1).max(20),
      strongMax: z.number().int().min(1).max(20),
      otherMin: z.number().int().min(1).max(20),
      otherMax: z.number().int().min(1).max(20),
      weakMin: z.number().int().min(1).max(20),
      weakMax: z.number().int().min(1).max(20),
      ageMin: z.number().int().min(25).max(80),
      ageMax: z.number().int().min(25).max(80),
      levelSpread: z.number().int().min(0).max(6),
    }),
    default: {
      strongMin: 14,
      strongMax: 19,
      otherMin: 8,
      otherMax: 13,
      weakMin: 2,
      weakMax: 6,
      ageMin: 35,
      ageMax: 66,
      // Hamıbıra kararı (2026-12-02): antrenörlerin genel yeteneği de farklı olsun. ±3 ile
      // ortalamalar yaklaşık 6–17, maaşlar yaklaşık 100–470 bin € arasına yayılır.
      levelSpread: 3,
    },
    description:
      "Üretilen antrenör: 2 güçlü yön, 1 zayıf yön ve diğer 3 özelliğin aralıkları (1–20); yaş aralığı; genel seviye farkı (bütün aralıklar ±levelSpread kayar, çoğu antrenör ortada)",
  },
  // Hamıbıra kararı (2026-12-08; GAME_DESIGN › Antrenör › Sayılar): maaş ve imza ücreti.
  "coach.salary": {
    schema: z.object({
      base: z.number().min(1),
      growth: z.number().min(1).max(2),
      pivot: z.number().min(1).max(20),
    }),
    default: { base: 180_000, growth: 1.15, pivot: 10 },
    description: "Antrenörün sezonluk maaşı (€): base × growth^(özellik ortalaması − pivot)",
  },
  "coach.basePriceMultiple": {
    schema: z.number().min(0).max(20),
    default: 2.5,
    description: "Antrenörün imza ücreti (doğrudan anlaşma): sezonluk maaşının bu katı",
  },
  "coach.contractSeasons": {
    schema: z.object({ min: z.number().int().min(1).max(3), max: z.number().int().min(1).max(3) }),
    default: { min: 1, max: 3 },
    description: "Bot kulübün tuttuğu antrenörün sözleşmesi: bu aralıkta rastgele sezon sayısı",
  },
  "coach.fireCompensationRate": {
    schema: z.number().min(0).max(1),
    default: 0.5,
    description: "Antrenörü erken kovma tazminatı: kalan sözleşme bedelinin bu oranı",
  },
  // --- Antrenörün etkileri (GAME_DESIGN › Antrenör tablosu) ---
  "coach.developmentRange": {
    schema: z.object({ min: z.number().min(0.5).max(1), max: z.number().min(1).max(1.5) }),
    default: { min: 0.85, max: 1.15 },
    description:
      "T çarpanı: antrenörün ilgili antrenman özelliği 1 iken min, 20 iken max (GAME_DESIGN: 0,85–1,15)",
  },
  "coach.youthUnderAge": {
    schema: z.number().int().min(16).max(30),
    default: 21,
    description:
      "Bu yaşın altındaki oyuncunun gelişiminde antrenörün genç geliştirme özelliği de sayılır (ilgili çarpanla ortalaması)",
  },
  // Halit kararı (2026-12-01): antrenörsüz kulüpte gelişim nötr.
  "coach.noCoachMultiplier": {
    schema: z.number().min(0.5).max(1.5),
    default: 1,
    description: "Antrenörsüz kulübün gelişim çarpanı (1 = nötr)",
  },
  // Hamıbıra kararı (2026-12-08; GAME_DESIGN › Antrenör › Sayılar): ±%10.
  "coach.recoverySpread": {
    schema: z.number().min(0).max(0.5),
    // 0,1 → 0,2 (Halit isteği, 2026-12-16): kondisyoner farkı hissedilsin.
    default: 0.2,
    description:
      "Kondisyonerin maçlar arası toparlanmaya etkisi: özellik 20 iken +oran, 1 iken −oran",
  },
  // Hamıbıra kararı (2026-12-08; GAME_DESIGN › Antrenör › Sayılar): ±%15.
  "coach.injurySpread": {
    schema: z.number().min(0).max(0.9),
    default: 0.15,
    description:
      "Kondisyonerin sakatlık riskine etkisi: özellik 20 iken −oran, 1 iken +oran (motor girdisi)",
  },
  // Hamıbıra kararı (2026-12-08; GAME_DESIGN › Antrenör › Sayılar).
  // Ölçüm (800 maç): %6 kayıp kazanma olasılığını ~8 puan, %4 ~6 puan, %2 ~2 puan düşürür.
  "coach.tacticFamiliarity": {
    schema: z.object({
      maxLoss: z.number().min(0).max(0.5),
      window: z.number().int().min(1).max(50),
      matchesBest: z.number().min(1).max(20),
      matchesWorst: z.number().min(1).max(20),
      matchesNoCoach: z.number().min(1).max(20),
    }),
    default: { maxLoss: 0.06, window: 10, matchesBest: 1, matchesWorst: 5, matchesNoCoach: 4 },
    description:
      "Taktik uyumu: hiç oynanmamış formasyonun ilk maçındaki verim kaybı (maxLoss), bakılan maç sayısı (window) ve alışma süresi (antrenörün taktik bilgisi 20 iken matchesBest, 1 iken matchesWorst, antrenörsüz matchesNoCoach maç)",
  },
  // Hamıbıra kararı (2026-12-08; GAME_DESIGN › Antrenör › Sayılar).
  "coach.growth": {
    schema: z.object({
      topPositions: z.number().int().min(0).max(20),
      youthMinutesShare: z.number().min(0).max(1),
      declineFromAge: z.number().int().min(30).max(100),
      retireAge: z.number().int().min(30).max(100),
    }),
    default: { topPositions: 3, youthMinutesShare: 0.2, declineFromAge: 60, retireAge: 70 },
    description:
      "Sezon sonu: ligi ilk topPositions sırada bitiren kulübün antrenörüne taktik bilgisi +1; sezon dakikalarının en az youthMinutesShare'i genç oyunculardaysa genç geliştirme +1; declineFromAge yaşından sonra her sezon rastgele bir özellik −1; retireAge'de emekli",
  },
  // --- PAF takım (GAME_DESIGN › PAF takım ve altyapı; Hamıbıra kararları, 2026-12-02) ---
  // Başlangıç kadrosu karar (büyüklük ve yaşlar 2026-12-02, kalite 2026-12-08).
  "youth.initialSquad": {
    schema: z.object({
      size: z.number().int().min(0).max(15),
      ageMin: z.number().int().min(15).max(21),
      ageMax: z.number().int().min(15).max(21),
      averagePotential: z.number().min(30).max(90),
      wonderkidChance: z.number().min(0).max(1),
    }),
    // Ortalama potansiyel 2026-12-05'te 58'den 68'e (Halit kararı).
    default: { size: 12, ageMin: 16, ageMax: 20, averagePotential: 68, wonderkidChance: 0.03 },
    description:
      "Başlangıç PAF kadrosu (her kulübe bir kez): oyuncu sayısı, yaş aralığı, ortalama potansiyel ve wonderkid ihtimali",
  },
  "youth.intakeCount": {
    schema: z.array(z.number().int().min(0).max(15)).length(5),
    default: [3, 4, 4, 5, 6],
    description:
      "Her sezon avcının getirdiği genç sayısı, altyapı seviyesine göre (seviye 1–5); kadronun kalanı dolgu gençlerle tamamlanır (youth.fill)",
  },
  // Hamıbıra isteği (2026-12-09; GAME_DESIGN › PAF takım ve altyapı › Dolgu genç): avcının
  // gençlerinden sonra kadro eksikse dolgu gençlerle tamamlanır. Büyüklük istekten ("eksiği
  // fullesin": 15). TODO(design): dolgunun kalitesi burada seçildi: en zayıf avcı seviyesinin (62)
  // bir yayılım (7) altı, wonderkid ve hazır genç yok; böylece altyapı seviyesi ve avcı değerini
  // korur. size 0: dolgu kapalı (eski kural).
  "youth.fill": {
    schema: z.object({
      size: z.number().int().min(0).max(15),
      averagePotential: z.number().min(30).max(90),
      wonderkidChance: z.number().min(0).max(1),
      readyChance: z.number().min(0).max(1),
    }),
    default: { size: 15, averagePotential: 55, wonderkidChance: 0, readyChance: 0 },
    description:
      "Dolgu genç: avcının gençleri geldikten sonra PAF kadrosu size kişiye tamamlanır (0: kapalı). Dolgu gençlerin ortalama potansiyeli, wonderkid ve hazır genç ihtimali. Dolgu genç 21 yaşını geçmeden lige satılamaz, bırakılınca havuza girmez",
  },
  // --- Haftalık geliş (Halit kararı, 2026-12-24; GAME_DESIGN › PAF takım ve altyapı › Haftalık geliş) ---
  // Sezonda ~22 hafta olduğu için kalite sezonluk gelişten düşüktür: en iyi avcı sezonda ~90 genç
  // önerir, sezonluk wonderkid ihtimaliyle (%5) bu 4–5 wonderkid ederdi.
  "youth.weeklyCount": {
    schema: z
      .array(
        z.object({
          minAbility: z.number().int().min(1).max(20),
          count: z.number().int().min(0).max(15),
        }),
      )
      .min(1),
    default: [
      { minAbility: 1, count: 2 },
      { minAbility: 8, count: 3 },
      { minAbility: 15, count: 4 },
    ],
    description:
      "Avcının her hafta önerdiği genç sayısı: yeteneği minAbility ve üstündeki en yüksek basamak geçerli. Avcısız kulübe ve bot kulüplere öneri gelmez",
  },
  "youth.weeklyQuality": {
    schema: z.object({
      worst: z.object({
        averagePotential: z.number().min(30).max(90),
        wonderkidChance: z.number().min(0).max(1),
      }),
      best: z.object({
        averagePotential: z.number().min(30).max(90),
        wonderkidChance: z.number().min(0).max(1),
      }),
    }),
    default: {
      worst: { averagePotential: 55, wonderkidChance: 0 },
      best: { averagePotential: 68, wonderkidChance: 0.005 },
    },
    description:
      "Haftalık önerilerin kalitesi: avcının yeteneği 1 iken worst, 20 iken best; arası doğrusal (sezonluk gelişinki youth.intakeQuality)",
  },
  "youth.weeklyFillMaxPotential": {
    schema: z.number().int().min(40).max(99),
    default: 65,
    description:
      "Haftalık dolgu gencin en yüksek potansiyeli: gönderip yenisini bekleyerek iyi genç aranamasın. Kadro büyüklüğü ve ortalama potansiyel youth.fill'den",
  },
  "youth.intakeAges": {
    schema: z.object({
      min: z.number().int().min(15).max(21),
      max: z.number().int().min(15).max(21),
    }),
    default: { min: 16, max: 17 },
    description: "Altyapıdan gelen gençlerin yaş aralığı",
  },
  // Kalite genç yetenek avcısının yeteneğinden (1–20) gelir; avcısız kulüp en zayıf seviyededir.
  // Uçlar GAME_DESIGN'daki eski altyapı tablosunun uçlarıdır (wonderkid %1–%5); ortalamalar
  // 2026-12-05'te 10 yükseldi (önce 52–65; Halit kararı).
  "youth.intakeQuality": {
    schema: z.object({
      worst: z.object({
        averagePotential: z.number().min(30).max(90),
        wonderkidChance: z.number().min(0).max(1),
      }),
      best: z.object({
        averagePotential: z.number().min(30).max(90),
        wonderkidChance: z.number().min(0).max(1),
      }),
    }),
    default: {
      worst: { averagePotential: 62, wonderkidChance: 0.01 },
      best: { averagePotential: 75, wonderkidChance: 0.05 },
    },
    description:
      "Yeni gençlerin kalitesi: genç yetenek avcısının yeteneği 1 iken (ve avcısız kulüpte) worst, 20 iken best; arası doğrusal",
  }, // Hamıbıra kararı (kullanıcı isteği, 2026-12-05): GAME_DESIGN › PAF takım ve altyapı › Hazır genç.
  "youth.readyChance": {
    schema: z.object({ worst: z.number().min(0).max(1), best: z.number().min(0).max(1) }),
    default: { worst: 0.1, best: 0.25 },
    description:
      "Yeni gencin 'hazır genç' (MY'si potansiyeline yakın) gelme ihtimali: avcının yeteneği 1 iken (ve avcısız kulüpte, başlangıç PAF kadrosunda) worst, 20 iken best; arası doğrusal",
  },
  "youth.readyMaturity": {
    schema: z
      .object({ min: z.number().min(0).max(1), max: z.number().min(0).max(1) })
      .refine((v) => v.min <= v.max, "min en çok max olabilir"),
    default: { min: 0.4, max: 0.7 },
    description:
      "Hazır gencin olgunluğu: yaşına göre MY'si ile potansiyeli arasındaki yolun ne kadarını yürümüş (0: yaşıtları gibi, 1: potansiyelinde). 0,4–0,7: 16 yaşında potansiyelin ~%73–86'sı",
  },

  "youth.potentialSd": {
    schema: z.number().min(0).max(20),
    default: 7,
    description: "Yeni gençlerin potansiyelinin ortalama çevresindeki yayılımı (standart sapma)",
  },
  // Hamıbıra onayı (2026-12-09): basit PAF maçının sayıları GAME_DESIGN'da yok ("ayrıntılı
  // simülasyon yapılmaz"). Ölçüm (2000 maç): eşit takımlarda 2,70 gol, ev %44 / deplasman %31; 10
  // MY güçlü ev sahibi %70.
  "youth.match": {
    schema: z.object({
      baseGoals: z.number().min(0.1).max(4),
      abilityScale: z.number().min(0).max(0.2),
      homeEdge: z.number().min(0).max(0.5),
      missingPenalty: z.number().min(0).max(20),
      substitutions: z.number().int().min(0).max(7),
    }),
    default: {
      baseGoals: 1.35,
      abilityScale: 0.04,
      homeEdge: 0.08,
      missingPenalty: 3,
      substitutions: 3,
    },
    description:
      "Basit PAF maçı: eşit takımda takım başına beklenen gol, güç farkının etkisi (MY puanı başına), ev sahibi avantajı, eksik oyuncu cezası (MY), oyuncu değişikliği sayısı",
  },
  // --- Genç yetenek avcısı (GAME_DESIGN › PAF takım ve altyapı; Hamıbıra kararı, 2026-12-02) ---
  // İlk 11 gücünden aday yeteneğine geçiş antrenörle aynı yol ("kayma yeteneğe eklenir").
  // Hamıbıra onayı (2026-12-09); ilk test sezonundan sonra verilerle gözden geçirilir.
  "scout.shortlist": {
    schema: z.object({
      baseAbility: z.number().min(1).max(20),
      strengthPerLevel: z.number().min(0.5).max(20),
      maxLevel: z.number().min(0).max(10),
      jitter: z.number().int().min(0).max(6),
      freeAgentTolerance: z.number().min(0).max(20),
    }),
    default: {
      baseAbility: 10,
      strengthPerLevel: 3,
      maxLevel: 3,
      jitter: 3,
      freeAgentTolerance: 1,
    },
    description:
      "Haftalık avcı aday listesi: aday yeteneği baseAbility + kulübün ilk 11 gücü lig ortalamasından her strengthPerLevel MY farkta 1 (en fazla ±maxLevel) + scout ağı kayması + ±jitter şans payı. Serbest avcı, yeteneği hedefe freeAgentTolerance kadar yakınsa yeni aday yerine listeye çıkar",
  },
  "scout.generator": {
    schema: z.object({
      ageMin: z.number().int().min(25).max(80),
      ageMax: z.number().int().min(25).max(80),
    }),
    default: { ageMin: 30, ageMax: 66 },
    description: "Üretilen avcının yaş aralığı (yeteneği aday listesinde kulübe göre belirlenir)",
  },
  // Hamıbıra kararı (2026-12-08; GAME_DESIGN › Genç yetenek avcısı): etkisi antrenörden dar olduğu
  // için daha ucuz: yetenek 10 → 100 bin €, 20 → 310 bin €.
  "scout.salary": {
    schema: z.object({
      base: z.number().min(1),
      growth: z.number().min(1).max(2),
      pivot: z.number().min(1).max(20),
    }),
    default: { base: 100_000, growth: 1.12, pivot: 10 },
    description: "Avcının sezonluk maaşı (€): base × growth^(yetenek − pivot)",
  },
  "scout.basePriceMultiple": {
    schema: z.number().min(0).max(20),
    default: 2.5,
    description: "Avcının imza ücreti (doğrudan anlaşma): sezonluk maaşının bu katı",
  },
  "scout.fireCompensationRate": {
    schema: z.number().min(0).max(1),
    default: 0.5,
    description: "Avcıyı erken gönderme tazminatı: kalan sözleşme bedelinin bu oranı",
  },
  "scout.retireAge": {
    schema: z.number().int().min(30).max(100),
    default: 70,
    description: "Avcı bu yaşa gelince sezon sonunda emekli olur",
  },
  // --- Analist (Halit kararı, 2026-12-06; GAME_DESIGN › Analist). Kiralama antrenörle aynı kurallar;
  // maaş ve imza ücreti antrenör formülüyle (ölçek web mock'undan).
  // Üretim aralıkları ve ölçek: Hamıbıra onayı (2026-12-09); ilk test sezonundan sonra verilerle
  // gözden geçirilir.
  "analyst.shortlist": {
    schema: z.object({
      strengthPerLevel: z.number().min(0.5).max(20),
      maxLevel: z.number().min(0).max(6),
      jitter: z.number().int().min(0).max(3),
      freeAgentTolerance: z.number().min(0).max(20),
    }),
    default: { strengthPerLevel: 3, maxLevel: 3, jitter: 1, freeAgentTolerance: 1 },
    description:
      "Haftalık analist aday listesi: antrenör listesiyle aynı kural (ilk 11 gücü lig ortalamasından her strengthPerLevel MY farkta genel seviye 1 kayar, en fazla ±maxLevel; scout ağı kayması; ±jitter şans payı; serbest analist özellik ortalaması hedefe freeAgentTolerance kadar yakınsa listeye çıkar)",
  },
  "analyst.generator": {
    schema: z.object({
      strongMin: z.number().int().min(1).max(20),
      strongMax: z.number().int().min(1).max(20),
      otherMin: z.number().int().min(1).max(20),
      otherMax: z.number().int().min(1).max(20),
      weakMin: z.number().int().min(1).max(20),
      weakMax: z.number().int().min(1).max(20),
      ageMin: z.number().int().min(25).max(80),
      ageMax: z.number().int().min(25).max(80),
      levelSpread: z.number().int().min(0).max(6),
    }),
    default: {
      strongMin: 14,
      strongMax: 19,
      otherMin: 8,
      otherMax: 13,
      weakMin: 2,
      weakMax: 6,
      ageMin: 28,
      ageMax: 62,
      levelSpread: 3,
    },
    description:
      "Üretilen analist: 1 güçlü yön, 1 zayıf yön ve diğer özelliğin aralıkları (1–20); yaş aralığı; genel seviye farkı (bütün aralıklar ±levelSpread kayar, çoğu analist ortada)",
  },
  "analyst.salary": {
    schema: z.object({
      base: z.number().min(1),
      growth: z.number().min(1).max(2),
      pivot: z.number().min(1).max(20),
    }),
    default: { base: 120_000, growth: 1.12, pivot: 10 },
    description: "Analistin sezonluk maaşı (€): base × growth^(özellik ortalaması − pivot)",
  },
  "analyst.basePriceMultiple": {
    schema: z.number().min(0).max(20),
    default: 2.5,
    description: "Analistin imza ücreti (doğrudan anlaşma): sezonluk maaşının bu katı",
  },
  "analyst.contractSeasons": {
    schema: z.object({ min: z.number().int().min(1).max(3), max: z.number().int().min(1).max(3) }),
    default: { min: 1, max: 3 },
    description: "Bot kulübün tuttuğu analistin sözleşmesi: bu aralıkta rastgele sezon sayısı",
  },
  "analyst.fireCompensationRate": {
    schema: z.number().min(0).max(1),
    default: 0.5,
    description: "Analisti erken kovma tazminatı: kalan sözleşme bedelinin bu oranı",
  },
  // Rapor seviyesi ve Gözlem eşikleri (GAME_DESIGN › Analist; Hamıbıra onayı, 2026-12-09).
  "analyst.reportLevels": {
    schema: z.tuple([
      z.number().int().min(1).max(20),
      z.number().int().min(1).max(20),
      z.number().int().min(1).max(20),
    ]),
    default: [1, 8, 15],
    description:
      "Rapor derinliği: özellik (maç sonu raporunda Maç okuma, rakip raporunda Rakip analizi) bu eşiklere varınca seviye 1, 2, 3",
  },
  "analyst.observation": {
    schema: z.object({
      perInstruction: z.number().int().min(1).max(20),
      roles: z.array(
        z.object({ from: z.number().int().min(1).max(20), count: z.number().int().min(0).max(10) }),
      ),
    }),
    default: {
      perInstruction: 4,
      roles: [
        { from: 12, count: 3 },
        { from: 17, count: 6 },
      ],
    },
    description:
      "Rakibin gizli bilgileri: Gözlem her perInstruction puanda bir takım talimatı açar (sabit sırayla); roles eşiklerinde o kadar oyuncunun (kaleci hariç) rolü açılır",
  },
  // TODO(design): "Planın tuttu mu?" kartının sayım sınırları (Burak isteği, 2026-12-24).
  "analyst.planReview": {
    schema: PlanRulesSchema,
    default: DEFAULT_PLAN_RULES,
    description:
      "Planın tuttu mu? kartı: analistsiz kulübün satır sayısı, ortalaması alınan maç, artı / eksi eşiği, ağır yenilgi farkı ve sayım süreleri (sn)",
  },
  // GAME_DESIGN › Analist › Maça küçük etki (Hamıbıra onayı, 2026-12-09).
  "analyst.counterBonusMax": {
    schema: z.number().min(0).max(1),
    default: 0.5,
    description:
      "Kayıtlı taktik rakibe karşı doğru bir karşı taktikse, taktiklerin birbirini kesmesi tablosundaki etkilerden takımın lehine olanlar en çok bu oranda artar (Rakip analizi 20'de tamamı, oranla azalır; 0 kapatır)",
  },
  "analyst.retireAge": {
    schema: z.number().int().min(30).max(100),
    default: 70,
    description: "Analist bu yaşa gelince sezon sonunda emekli olur",
  },
  // --- Tesisler (GAME_DESIGN › Stadyum ve ekonomi; Hamıbıra kararı, 2026-12-02) ---
  "facility.constructionDays": {
    schema: z.array(z.number().int().min(1).max(120)).length(FACILITY_MAX_LEVEL - 1),
    // Kullanıcı kararı (2026-12-09): her seviye 14 gün çok uzundu, 2 / 3 / 5 / 7 oldu; 2026-12-10:
    // biraz uzun olsun, 3 / 5 / 7 / 10.
    default: [3, 5, 7, 10],
    description:
      "İnşaat süresi (gün): 2., 3., 4. ve 5. seviyeye yükseltme için sırayla (tesislerin üçünde aynı)",
  },
  "facility.stadium": {
    schema: z
      .array(
        z.object({
          capacity: z.number().int().min(0),
          upgradeCost: z.number().int().min(0),
          upkeepPerSeason: z.number().int().min(0),
        }),
      )
      .length(5),
    default: [
      { capacity: 12_000, upgradeCost: 0, upkeepPerSeason: 200_000 },
      { capacity: 18_000, upgradeCost: 2_500_000, upkeepPerSeason: 350_000 },
      { capacity: 25_000, upgradeCost: 4_000_000, upkeepPerSeason: 550_000 },
      { capacity: 32_000, upgradeCost: 6_000_000, upkeepPerSeason: 800_000 },
      { capacity: 40_000, upgradeCost: 9_000_000, upkeepPerSeason: 1_100_000 },
    ],
    description:
      "Stadyum seviyeleri (1–5): kapasite, o seviyeye yükseltme bedeli (€), sezonluk bakım (€). Bilet geliri kapasiteyle orantılıdır (1. seviye = economy.tickets.fullHouse)",
  },
  "facility.academy": {
    schema: z
      .array(
        z.object({
          upgradeCost: z.number().int().min(0),
          upkeepPerSeason: z.number().int().min(0),
        }),
      )
      .length(5),
    default: [
      { upgradeCost: 0, upkeepPerSeason: 150_000 },
      { upgradeCost: 1_500_000, upkeepPerSeason: 250_000 },
      { upgradeCost: 2_500_000, upkeepPerSeason: 400_000 },
      { upgradeCost: 4_000_000, upkeepPerSeason: 600_000 },
      { upgradeCost: 6_000_000, upkeepPerSeason: 850_000 },
    ],
    description:
      "Altyapı tesisi seviyeleri (1–5): o seviyeye yükseltme bedeli (€), sezonluk bakım (€). Gelen genç sayısı youth.intakeCount'tan",
  },
  // GAME_DESIGN › Scout ağı: altyapı tablosunun yaklaşık üçte ikisi (Hamıbıra onayı, 2026-12-09).
  "facility.scoutNetwork": {
    schema: z
      .array(
        z.object({
          candidates: z.number().int().min(0).max(20),
          levelShift: z.number().min(0).max(6),
          upgradeCost: z.number().int().min(0),
          upkeepPerSeason: z.number().int().min(0),
        }),
      )
      .length(5),
    default: [
      { candidates: 3, levelShift: 0, upgradeCost: 0, upkeepPerSeason: 100_000 },
      { candidates: 3, levelShift: 0.5, upgradeCost: 1_000_000, upkeepPerSeason: 175_000 },
      { candidates: 4, levelShift: 1, upgradeCost: 1_750_000, upkeepPerSeason: 275_000 },
      { candidates: 4, levelShift: 1.5, upgradeCost: 2_750_000, upkeepPerSeason: 400_000 },
      { candidates: 5, levelShift: 2, upgradeCost: 4_000_000, upkeepPerSeason: 575_000 },
    ],
    description:
      "Scout ağı seviyeleri (1–5): haftalık aday sayısı, aday seviyesi kayması (antrenörde altı özellik ortalamasına eklenir), o seviyeye yükseltme bedeli (€), sezonluk bakım (€)",
  },
  // --- Basın toplantısı (GAME_DESIGN › Basın toplantısı; Halit kararı, 2026-12-01) ---
  "press.harshSuccessChance": {
    schema: z.number().min(0).max(1),
    default: 0.7,
    description: "Basın toplantısında sert cevabın +1 getirme olasılığı (yoksa −1)",
  },
  "press.trollSuccessChance": {
    schema: z.number().min(0).max(1),
    default: 0.5,
    description: "Basın toplantısında trol cevabın +1 getirme olasılığı (yoksa −1)",
  },
  "press.moraleThreshold": {
    schema: z.number().int().min(1).max(3),
    default: 2,
    description: "Moralin değişmesi için 3 cevabın toplamının ulaşması gereken değer (±)",
  },
  "press.moraleEffect": {
    schema: z.number().min(0).max(2),
    default: 0.25,
    description:
      "Moral yüksek/düşükken o maçta bütün oyuncuların bütün özelliklerine eklenen değer",
  },
  // --- Derbiler (GAME_DESIGN › Derbiler; Halit kararı, 2026-12-01) ---
  "derby.threshold": {
    schema: z.number().int().min(1).max(100),
    default: 10,
    description: "Gerginlik bu puana ulaşınca eşleşme derbi olur",
  },
  "derby.points.redCard": {
    schema: z.number().int().min(0).max(20),
    default: 3,
    description: "Gerginlik: maçtaki her kırmızı kart",
  },
  "derby.points.yellowCard": {
    schema: z.number().int().min(0).max(20),
    default: 0,
    description: "Gerginlik: maçtaki her sarı kart",
  },
  "derby.points.closeResult": {
    schema: z.number().int().min(0).max(20),
    default: 1,
    description: "Gerginlik: bir farklı ya da berabere biten maç",
  },
  "derby.points.lateGoal": {
    schema: z.number().int().min(0).max(20),
    default: 1,
    description: "Gerginlik: son dakikalarda atılan her gol (bkz. derby.lateGoalMinute)",
  },
  "derby.points.thrashing": {
    schema: z.number().int().min(0).max(20),
    default: 3,
    description: "Gerginlik: 4 ve daha çok farklı biten maç",
  },
  "derby.points.pressRemark": {
    schema: z.number().int().min(0).max(20),
    default: 1,
    description: "Gerginlik: o maçın basın toplantısındaki her sert ya da trol cevap",
  },
  "derby.points.brawl": {
    schema: z.number().int().min(0).max(20),
    default: 5,
    description: "Gerginlik: maçta çıkan kavga (kartları ayrıca sayılır)",
  },
  "derby.lateGoalMinute": {
    schema: z.number().int().min(1).max(90),
    default: 80,
    description: "Bu dakika ve sonrasında atılan gol 'son dakika golü' sayılır",
  },
  "derby.seasonCarryOver": {
    schema: z.number().min(0).max(1),
    default: 0.5,
    description: "Yeni sezona devreden gerginlik oranı (aşağı yuvarlanır)",
  },
  "derby.attendanceBonus": {
    schema: z.number().min(0).max(1),
    default: 0.15,
    description: "Derbide stadyum doluluğuna eklenen pay (0,15 = +%15; en çok tam dolu)",
  },
  "derby.cardMultiplier": {
    schema: z.number().min(1).max(3),
    default: 1.25,
    description: "Derbide kart olasılığı çarpanı",
  },
  "derby.commentaryMultiplier": {
    schema: z.number().min(1).max(3),
    // "Spiker derbiyi daha çok anlatır": Hamıbıra kararı (2026-12-08), 30 → 45 satır.
    default: 1.5,
    description: "Derbide spikerin anlatım satırı sınırının çarpanı",
  },
  // --- Kavga (GAME_DESIGN › Derbiler › Kavga; kullanıcı isteği, 2026-12-04) ---
  "brawl.minTension": {
    schema: z.number().int().min(0).max(100),
    default: 5,
    description: "Kavga: iki kulübün gerginliği bunun altındaysa maçta kavga çıkmaz",
  },
  "brawl.chancePerTension": {
    schema: z.number().min(0).max(0.1),
    default: 0.005,
    description: "Kavga: gerginlik puanı başına maç başına kavga olasılığı (10 → %5)",
  },
  "brawl.maxChance": {
    schema: z.number().min(0).max(1),
    default: 0.15,
    description: "Kavga: maç başına en yüksek kavga olasılığı",
  },
  "brawl.redChance": {
    schema: z.number().min(0).max(1),
    default: 0.4,
    description: "Kavga: başlatanın doğrudan kırmızı görme olasılığı (yoksa sarı)",
  },
  "brawl.minCards": {
    schema: z.number().int().min(1).max(8),
    default: 2,
    description: "Kavga: kart gören en az oyuncu (başlatan dahil)",
  },
  "brawl.maxCards": {
    schema: z.number().int().min(1).max(8),
    default: 4,
    description: "Kavga: kart gören en çok oyuncu (başlatan dahil)",
  },
  // --- İki lig ve düşme-çıkma (GAME_DESIGN › Lig yapısı; Halit kararı, 2026-12-01) ---
  "league.relegationSpots": {
    schema: z.number().int().min(0).max(10),
    default: 2,
    description: "İki lig varken Süper Lig'den düşen ve 1. Lig'den çıkan takım sayısı",
  },
  "league.playoff": {
    schema: z.boolean(),
    default: true,
    description:
      "İki lig varken Süper Lig'in sondan bir üstü ile 1. Lig'in bir altı play-off oynar",
  },
  "league.firstDivisionIncomeFactor": {
    schema: z.number().min(0).max(1),
    default: 0.6,
    description: "1. Lig'de bilet ve lig ortak gelirinin Süper Lig'e oranı",
  },
  // --- Lig kupası (GAME_DESIGN › Lig kupası; Halit kararı, 2026-12-01) ---
  "cup.enabled": {
    schema: z.boolean(),
    default: true,
    description: "Lig kupası oynansın mı (sezon başlatılırken bakılır)",
  },
  "cup.matchCron": {
    schema: z.string().min(9),
    // GAME_DESIGN: lig maç günlerinden ayrı, Perşembe 21:00.
    default: "0 21 * * 4",
    description:
      "Kupa maçlarının günü ve saati (cron, lig saat diliminde); ligin o haftasından sonraki ilk an",
  },
  "cup.underdogGap": {
    schema: z.number().int().min(1).max(30),
    default: 4,
    description: "Kupa ateşi: ligde en az bu kadar sıra aşağıda olan takım",
  },
  "cup.underdogBonus": {
    schema: z.number().min(0).max(2),
    default: 0.5,
    description: "Kupa ateşi: o maçta bütün özelliklere eklenen değer",
  },
  "cup.extraTimeMinutes": {
    schema: z.number().int().min(0).max(60),
    default: 30,
    description: "Beraberlikte uzatma süresi (dakika); 0 = doğrudan penaltı",
  },
  "cup.prize.roundWin": {
    schema: z.number().int().min(0),
    default: 500_000,
    description: "Kupada tur geçen kulübe ödül (€)",
  },
  "cup.prize.runnerUp": {
    schema: z.number().int().min(0),
    default: 1_000_000,
    description: "Kupa finalinde kaybedene ödül (€)",
  },
  "cup.prize.winner": {
    schema: z.number().int().min(0),
    default: 2_000_000,
    description: "Kupa şampiyonuna ödül (€)",
  },
  // --- Salı Turnuvası (GAME_DESIGN › Salı Turnuvası; kullanıcı isteği, 2026-12-07) ---
  // Hamıbıra onayı (2026-12-09): sayıların hepsi önerildiği gibi.
  "tournament.enabled": {
    schema: z.boolean(),
    default: true,
    description: "Salı Turnuvası oynansın mı (kapalıyken yeni turnuva açılmaz)",
  },
  "tournament.cron": {
    schema: z.string().min(9),
    default: "0 21 * * 2",
    description: "Salı Turnuvası'nın günü ve saati (cron, lig saat diliminde)",
  },
  "tournament.entryCloseMinutes": {
    schema: z.number().int().min(5).max(1440),
    default: 60,
    description: "Salı Turnuvası kaydı, başlamadan kaç dakika önce kapanır (kura o an çekilir)",
  },
  "tournament.speed": {
    schema: LiveSpeedSchema,
    default: 15,
    description: "Salı Turnuvası maçlarının sabit yayın hızı (15x: bir maç yaklaşık 2 dakika)",
  },
  "tournament.roundGapMinutes": {
    schema: z.number().min(0).max(60),
    default: 3,
    description: "Salı Turnuvası'nda bir tur bitince sonraki turun başlamasına kadar ara (dakika)",
  },
  "tournament.prizeWinner": {
    schema: z.number().int().min(0),
    default: 1500,
    description: "Salı Turnuvası şampiyonunun jeton ödülü (menajerin cüzdanına)",
  },
  "tournament.prizeFinalist": {
    schema: z.number().int().min(0),
    default: 500,
    description: "Salı Turnuvası finalinde kaybedenin jeton ödülü (menajerin cüzdanına)",
  },
  // --- Sezon sonu ödülleri (GAME_DESIGN › Sezon sonu ödülleri; Halit kararı, 2026-12-01) ---
  "awards.votingDays": {
    schema: z.number().min(0).max(30),
    default: 3,
    description: "Ödül oylaması ligin son maçından sonra kaç gün açık",
  },
  "awards.candidates": {
    schema: z.number().int().min(1).max(30),
    default: 5,
    description: "Her ödülde aday sayısı",
  },
  "awards.minMatchShare": {
    schema: z.number().min(0).max(1),
    default: 0.5,
    description:
      "Kürdon'dor ve genç oyuncu adayı olmak için kulübünün lig maçlarının en az bu kadarında oynamış olmak",
  },
  "awards.youngMaxAge": {
    schema: z.number().int().min(14).max(30),
    default: 21,
    description: "Yılın genç oyuncusu: en çok bu yaş",
  },
  "awards.potentialChance": {
    schema: z.number().min(0).max(1),
    default: 0.25,
    description: "Ödül kazananının potansiyelinin artma olasılığı",
  },
  "awards.potentialBoost": {
    schema: z.number().int().min(0).max(20),
    default: 3,
    description: "Ödül kazananının potansiyel artışı (en çok 99)",
  },
  "awards.growthChance": {
    schema: z.number().min(0).max(1),
    default: 0.25,
    description: "Ödül kazananının gelişim katsayısının artma olasılığı (potansiyelden bağımsız)",
  },
  "awards.growthBoost": {
    schema: z.number().min(0).max(1),
    default: 0.1,
    description: "Ödül kazananının gelişim katsayısı artışı (en çok üretici tavanı)",
  },
  "awards.flop": {
    schema: z.object({
      reference: z.number().min(1).max(10),
      minMatches: z.number().int().min(0),
      assumedRating: z.number().min(1).max(10),
    }),
    // Hamıbıra onayı (2026-12-09): GAME_DESIGN yalnızca "pahalı ama kötü" diyor. Halit'in
    // mock'undaki formül: puan = ödenen bedel × (reference − maç puanı ortalaması); minMatches'tan
    // az oynayanın ortalaması assumedRating sayılır.
    default: { reference: 7, minMatches: 3, assumedRating: 5.5 },
    description:
      "Yılın Çöpü: puan = bedel × (referans − ortalama); az oynayanın ortalaması varsayılan",
  },
  // --- Sesli lobiler (GAME_DESIGN › Sesli lobiler; Halit kararı, 2026-12-01) ---
  "voice.matchRoomOpenMinutes": {
    schema: z.number().int().min(0).max(240),
    default: 15,
    description: "Maç ses odası maçtan kaç dakika önce açılır",
  },
  "voice.matchRoomCloseMinutes": {
    schema: z.number().int().min(0).max(240),
    default: 15,
    description: "Maç ses odası maç bittikten kaç dakika sonra kapanır",
  },
  "voice.matchRoomMaxMinutes": {
    schema: z.number().int().min(30).max(1440),
    // Hamıbıra onayı (2026-12-09): GAME_DESIGN'da yok; web mock'undaki değer (Halit). 1x'te maç 30
    // dk sürer.
    default: 180,
    description:
      "Kesinleşmeyen (takılıp kalan) maçın ses odası başlama saatinden kaç dakika sonra kapanır",
  },
  "voice.kickMinutes": {
    schema: z.number().int().min(1).max(10_080),
    // Hamıbıra onayı (2026-12-09): GAME_DESIGN'da yok; Halit'in önerisi.
    default: 60,
    description: "Admin ses odasından çıkardığı kişi kaç dakika giremez",
  },
  "voice.tokenMinutes": {
    schema: z.number().int().min(5).max(1440),
    default: 240,
    description: "Ses odası token'ının geçerlilik süresi (dakika; yalnızca odaya girerken bakılır)",
  },
  // --- Formalar (GAME_DESIGN › Forma tasarımı; Halit kararı, 2026-12-04) ---
  "kit.clashThreshold": {
    schema: z.number().min(1).max(100),
    default: KIT_CLASH_THRESHOLD_DEFAULT,
    description:
      "İki forma zemini bu göz farkının (Lab ΔE) altındaysa çok yakın: deplasman takımı deplasman formasını giyer, deplasman zemini iç sahaya bu kadar yakın kaydedilemez",
  },
  // --- Yapay zeka spiker (GAME_DESIGN › Yapay zeka spiker; Hamıbıra kararı, 2026-12-02) ---
  // Spikerin panelden yönetilen ayarları (model, karakter, aylık sınır) burada değil, aşağıdaki
  // COMMENTATOR_DEFAULTS'tadır: kendi admin ucu ve işlem kaydı vardır.
  "commentator.fallbackPrice": {
    schema: z.object({ inputPerMTok: z.number().min(0), outputPerMTok: z.number().min(0) }),
    // Hamıbıra onayı (2026-12-09): OpenRouter her yanıtta ücreti bildirir; bu yalnızca bildirmediği
    // durum için. Aylık sınır aşılmasın diye bilerek pahalı (en pahalı aday modelin üstünde)
    // tutuldu.
    default: { inputPerMTok: 5, outputPerMTok: 25 },
    description:
      "Sağlayıcı ücreti bildirmezse harcamaya yazılacak tahmini fiyat (ABD doları / 1 milyon belirteç)",
  },
  "commentator.generation": {
    schema: z.object({
      matchLines: z.number().int().min(5).max(80),
      maxAgeHours: z.number().int().min(1).max(720),
      attempts: z.number().int().min(1).max(10),
      perRun: z.number().int().min(1).max(50),
    }),
    // Hamıbıra kararı (2026-12-08; GAME_DESIGN › Yapay zeka spiker › Maç anlatımı ne zaman yazılır).
    // Bir maçta ~80 önemli olay var (şutların çoğu dahil); 30 satır goller, kartlar, değişiklikler ve
    // en büyük fırsatlar için yetiyor. Yazılmamış eski maçlar (spiker kapalıyken ya da sınır
    // dolmuşken oynananlar) sonradan yazılmaz.
    default: { matchLines: 30, maxAgeHours: 48, attempts: 3, perRun: 6 },
    description:
      "Spiker üretimi: maç başına en çok anlatım satırı, en çok kaç saat önce oynanmış maç yazılır, maç başına deneme hakkı, bir çalışmada en çok kaç maç",
  },
  // Trol üslubu (GAME_DESIGN › Yapay zeka spiker › Trol üslubu; Halit kararı, 2026-12-07). Yalnızca
  // sosyal akış, dedikodu, derbi öncesi ve ödül töreni; ciddi haberler değişmez.
  "commentator.trollTone": {
    schema: z.enum(TROLL_TONES),
    default: "savage" as TrollTone,
    description:
      "Trol üslubu (sosyal akış, transfer dedikodusu, derbi öncesi, ödül töreni): savage = ağır dalga ve yer yer küfür, soft = uslu (küfür en çok bir kez)",
  },
  // Troll bot (GAME_DESIGN › Yapay zeka spiker › Troll bot; Halit kararı, 2026-12-07). Menajere
  // kişiye özel dalga geçen mesaj (yalnızca mesaj kutusu, e-posta yok); cevap yarı yarıya haber olur.
  // Eskime ve deneme hakkı spikerinkiyle aynıdır (`commentator.generation`); "Sosyal akış" özelliği
  // kapalıyken yazmaz.
  "trollBot.rules": {
    schema: z.object({
      enabled: z.boolean(),
      name: z.string().trim().min(1).max(40),
      chance: z.object({
        loss: z.number().min(0).max(1),
        draw: z.number().min(0).max(1),
        win: z.number().min(0).max(1),
        purchase: z.number().min(0).max(1),
      }),
      maxPerUserPerDay: z.number().int().min(0).max(20),
      replyPublishChance: z.number().min(0).max(1),
      replyDays: z.number().int().min(1).max(30),
      perRun: z.number().int().min(1).max(50),
    }),
    // Hamıbıra onayı (2026-12-09): olasılıklar ve günlük sınır GAME_DESIGN'da yok; öneri. Cevabın
    // yayımlanma şansı (%50) ve botun adı Halit kararı.
    default: {
      enabled: true,
      name: "Ahmet Çakamaz",
      chance: { loss: 0.8, draw: 0.5, win: 0.25, purchase: 0.4 },
      maxPerUserPerDay: 2,
      replyPublishChance: 0.5,
      replyDays: 3,
      perRun: 6,
    },
    description:
      "Troll bot: açık mı, adı, olaya göre mesaj atma olasılığı (yenilgi, beraberlik, galibiyet, transferde alım), kişi başı günde en çok mesaj, cevabın haber olma olasılığı, cevap süresi (gün), bir çalışmada en çok kaç metin",
  },
  // Sosyal akış (GAME_DESIGN › Sosyal akış; kullanıcı isteği, 2026-12-05). Eskime ve deneme hakkı
  // spikerinkiyle aynıdır (`commentator.generation`).
  "feed.generation": {
    schema: z.object({
      perRun: z.number().int().min(1).max(50),
      replies: z.number().int().min(0).max(6),
      salesPerDay: z.number().int().min(1).max(10),
    }),
    default: { perRun: 6, replies: 3, salesPerDay: 3 },
    description:
      "Sosyal akış: bir çalışmada en çok kaç paylaşım, paylaşım başına en çok kaç hesap yorumu, günün satışları paylaşımında en çok kaç oyuncu",
  },
  "feed.commentCooldownSeconds": {
    schema: z.number().int().min(0).max(3600),
    default: 10,
    description: "Sosyal akış: bir üyenin art arda iki yorumu arasındaki en kısa süre (saniye)",
  },
  // Yorum bildirimi ve ana sayfa kartı (Burak isteği, 2026-12-24). TODO(design): sayılar öneri.
  "feed.commentNotifyMinutes": {
    schema: z.number().int().min(0).max(1440),
    default: 30,
    description:
      "Sosyal akış: aynı paylaşıma bu kadar dakika içinde gelen yorumlar tek bildirimde toplanır",
  },
  "feed.commentNotifyMaxClubs": {
    schema: z.number().int().min(0).max(25),
    default: 2,
    description:
      "Sosyal akış: en çok bu kadar kulübü ilgilendiren paylaşımda yorum o kulüplerin menajerlerine bildirilir (0: yalnızca kulübün taraftar hesabının paylaşımı)",
  },
  "feed.commentPreviewChars": {
    schema: z.number().int().min(20).max(180),
    default: 80,
    description: "Sosyal akış: yorum bildiriminde yorumun en çok bu kadar karakteri görünür",
  },
  "feed.highlightDays": {
    schema: z.number().int().min(1).max(60),
    default: 7,
    description: "Ana sayfa › Ligde konuşulan: bu kadar günden eski yorum ve paylaşım gösterilmez",
  },
  // --- Şike tespiti (GAME_DESIGN › Admin paneli ve güven › Şike tespiti; kullanıcı kararı,
  // 2026-12-08). Hamıbıra onayı (2026-12-09): bütün sayılar Halit'in Claude'unun önerisi ("eşikleri
  // sen ayarla").
  "matchFixing.rules": {
    schema: z.object({
      /** Kırmızı bülten eşiği ve "Şüpheli maçlar" listesine girme eşiği. */
      threshold: z.number().int().min(1).max(100),
      watch: z.number().int().min(0).max(100),
      /** En iyi 11'e giren en düşük kondisyon. */
      fitCondition: z.number().min(0).max(100),
      strength: z.object({
        free: z.number().min(0),
        perPoint: z.number().min(0),
        max: z.number().int().min(0).max(100),
      }),
      position: z.object({
        minPenalty: z.number().int().min(1),
        perPlayer: z.number().int().min(0),
        keeper: z.number().int().min(0),
        max: z.number().int().min(0).max(100),
      }),
      passive: z.object({
        recentMatches: z.number().int().min(1).max(20),
        baseline: z.number().min(2).max(10),
        free: z.number().min(0),
        perPoint: z.number().min(0),
        max: z.number().int().min(0).max(100),
      }),
      ownBet: z.number().int().min(0).max(100),
      othersBet: z.object({ minStake: z.number().int().min(1), points: z.number().int().min(0) }),
      race: z.object({ gap: z.number().int().min(0), points: z.number().int().min(0) }),
      trade: z.object({
        days: z.number().int().min(1),
        ratio: z.number().min(1),
        points: z.number().int().min(0),
      }),
      exceptions: z.object({
        injuredMin: z.number().int().min(1),
        rotationDays: z.number().min(0),
        factor: z.number().min(0).max(1),
      }),
    }),
    default: {
      threshold: 50,
      watch: 30,
      fitCondition: 80,
      strength: { free: 3, perPoint: 5, max: 40 },
      position: { minPenalty: 12, perPlayer: 8, keeper: 20, max: 30 },
      passive: { recentMatches: 5, baseline: 6, free: 1, perPoint: 8, max: 24 },
      ownBet: 30,
      othersBet: { minStake: 500, points: 10 },
      race: { gap: 3, points: 10 },
      trade: { days: 30, ratio: 2, points: 15 },
      exceptions: { injuredMin: 3, rotationDays: 2, factor: 0.5 },
    },
    description:
      "Şike tespiti: kırmızı bülten ve izleme eşiği, en iyi 11 için kondisyon, işaret ağırlıkları (kadro gücü, mevki dışı, pasif taktik, kendi takımına iddia, başkasının iddiası, rakip yarışta, dengesiz takas) ve istisnalar",
  },
  "matchFixing.claimsPerSeason": {
    schema: z.number().int().min(0).max(20),
    // Kullanıcı kararı (sezonda 3).
    default: 3,
    description: "Şike iddiası: menajer başına sezonda en çok iddia",
  },
  "matchFixing.moralePenalty": {
    schema: z.object({
      amount: z.number().min(0).max(2),
      matches: z.number().int().min(1).max(10),
    }),
    // Hamıbıra onayı (2026-12-09): basın toplantısının düşük morali (press.moraleEffect) kadar, 3
    // maç.
    default: { amount: 0.25, matches: 3 },
    description:
      "Şike moral cezası: sonraki kaç lig maçında bütün oyuncuların özelliklerinden ne kadar düşülür",
  },
  // Canlı maçta zayıflatan oyuncu değişikliği (Halit isteği, 2026-12-14). TODO(design): sayılar
  // öneri; kadro gücü işaretiyle aynı ölçek (yuva gücü, MY).
  "matchFixing.liveSubs": {
    schema: z.object({
      /** Değişiklik başına serbest güç kaybı. */
      free: z.number().min(0).max(20),
      /** Serbest kısmı aşan her güç puanı başına şüphe puanı. */
      perPoint: z.number().min(0).max(20),
      max: z.number().int().min(0).max(100),
    }),
    default: { free: 3, perPoint: 3, max: 30 },
    description:
      "Şike: canlı maçta giren oyuncu çıkandan zayıfsa (sakat çıkan hariç) şüphe puanı: serbest fark, puan başına, en çok",
  },
  // Taraftarsız maç cezası (Halit isteği, 2026-12-14). TODO(design): maç sayısı öneri.
  "matchFixing.closedDoorMatches": {
    schema: z.number().int().min(1).max(10),
    default: 1,
    description:
      "Şike taraftarsız maç cezası: kulübün kaç iç saha lig maçı seyircisiz oynanır (bilet geliri ve ev sahibi avantajı yok)",
  },
  "matchFixing.simulations": {
    schema: z.number().int().min(10).max(1000),
    // Kullanıcı kararı (~200).
    default: 200,
    description: "Şike taraması: karşı-olgu simülasyonunda her dizilim için oynatılan maç sayısı",
  },
} as const satisfies Record<
  string,
  { schema: z.ZodTypeAny; default: unknown; description: string }
>;

/**
 * Spiker ayarlarının varsayılanı (admin panelinden değişir; `settings` tablosunda `commentator`
 * anahtarında durur). Hamıbıra kararları (2026-12-02): tek sağlayıcı OpenRouter, belirleyici olan
 * fiyat. Kapalı başlar: anahtar sunucuya eklenince panelden açılır.
 *
 * Model (Hamıbıra kararı, 2026-12-09; GAME_DESIGN › Yapay zeka spiker): rutin metin (maç anlatımı,
 * kısa haber) Claude Haiku 5.5, öne çıkan içerik (manşet, röportaj) Claude Sonnet 5.5. Fiyata ve
 * genel yeteneğe göre seçildi; Türkçe anlatım kalitesi yan yana ölçülmedi (`ai:compare` aynı maçı
 * birkaç modele yazdırır). Aylık sınır 3 $: kaba tahminle harcama ayda ~1 $ (öne çıkan metin
 * sayısına bağlı); sınır bir hata durumunda zararı da sınırlar.
 */
export const COMMENTATOR_DEFAULTS: CommentatorSettings = {
  enabled: false,
  provider: "openrouter",
  routineModel: "anthropic/claude-haiku-5.5",
  featuredModel: "anthropic/claude-sonnet-5.5",
  persona: {
    name: "Spiker Rıza",
    style:
      "Trol, esprili ama kırıcı olmayan bir futbol spikeri. Kısa cümleler, abartılı benzetmeler.",
  },
  monthlyBudgetUsd: 3,
  features: { matchCommentary: true, news: true, social: true },
};

export type SettingKey = keyof typeof SETTINGS;
export type SettingValue<K extends SettingKey> = z.infer<(typeof SETTINGS)[K]["schema"]>;

export const isSettingKey = (k: string): k is SettingKey => k in SETTINGS;
