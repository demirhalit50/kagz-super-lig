import type { Role } from "@kagz/shared";

/**
 * Motor modelinin katsayıları (Faz 1). Bütün sayılar burada; mantık `modifiers.ts`, `selector.ts`
 * ve `actions.ts` içinde.
 *
 * Bunlar modelin iç yapısıdır (bir aksiyonun taban olasılığı, bir özelliğin etkisi). Lig
 * yöneticisinin ayarlayacağı denge düğmeleri (ev sahibi avantajı, genel xG çarpanı) `EngineConfig`
 * üzerinden `settings` tablosundan gelir.
 *
 * Diziler bant indeksine göredir (0 kendi ceza sahası … 4 rakip ceza sahası, bkz. `zones.ts`).
 * Çarpan katsayıları `scale(fark, k)` içindir: özellik 10'dan 1 puan iyiyse oran (odds) ×(1 + k).
 */

export type Action = "pass" | "longBall" | "dribble" | "cross" | "shot";
export const ACTIONS: readonly Action[] = ["pass", "longBall", "dribble", "cross", "shot"];

type Weights = Record<Action, number>;
type PerBand = readonly [number, number, number, number, number];

export const MODEL = {
  /** Kısa pasın alıcısı (bkz. `pass-options.ts` › `passSense`); m ve çarpan. TODO(design) */
  receiver: { own: 0.5, comfort: 22, fade: 16, floor: 0.06, lane: 4, blocked: 0.3 },
  /**
   * Özellik farklarının merkezi. Saha oyuncuları 10; kaleciler 13 (oyuncu üreticinin ilk 11'deki
   * kalecilerinin ortalaması, birçok takım setinde ~13). xG "ortalama bir kaleciye karşı" gol
   * olasılığı olduğu için kaleci merkezi lig ortalamasıyla aynı olmalı; yoksa toplam gol xG'den sapar.
   */
  pivot: {
    outfield: 10,
    keeper: 13,
    /**
     * Kalecinin saha özellikleri (çeviklik, karar verme, soğukkanlılık): kalecilerde bunlar
     * kalecilik özellikleri kadar yüksek üretilir (başlangıç kadrolarında ortalama ~14,2); maç
     * seviyesi kaymasından sonra ortalama kaleci bu değerdedir.
     */
    keeperMind: 12.5,
  },

  /**
   * Maç seviyesi: etkin özellikler maçtaki iki ilk 11'in ortalama seviyesine göre kaydırılır
   * (`team.ts` › `setMatchLevel`). Böylece her karşılaştırma rakibe görelidir: herkesin güçlendiği
   * bir lig, ortalama bir ligle aynı gol ve beraberlik oranını verir (Denge hedefleri); güçlü takım
   * zayıfa karşı yine güçlüdür. Referanslar eski üreticinin dengeli kadrolarının ilk 11 ortalaması
   * (30 takım seti): saha oyuncularının teknik/zihinsel/fiziksel özellikleri ve kalecilerin
   * kalecilik özellikleri. Kayma göreli olduğu için güçlü başlangıç kadroları da bu seviyeye
   * taşınır; kadro biçiminin farkı `shot.openPlayOdds` ile dengelenir.
   */
  level: { outfield: 10.5, keeper: 12.9 },

  /**
   * Bölge profili: topa sahip oyuncunun aksiyon eğilimleri (taban ağırlıklar). Orta bantta (kaleye
   * 35–70 m) şut yok (0.48.0; önce 0,5 ve 0,2: maç başı ~2 şut 50–65 m'den çekiliyordu).
   * 0.51.0 (şüpheli an avcısı, `pnpm decisions`): ceza sahasının ortasında önü açık oyuncu %55 şut
   * çekiyordu (gerçek ~%75–80): orta son bantta şut 11,5 → 16 (pas 32 → 30, çalım 12 → 10); bedeli
   * olarak ceza sahası dışından şut 2,8 → 2 (30 m+ şut %7,6 → %6). Kendi ceza sahasında çalım
   * azaldı (orta 2 → 1, kanat 5 → 2): maç başı ~6 riskli oyun (gerçek ~1–2).
   * 0.57.0 (Burak isteği): ceza sahasında açı bulan oyuncu vurur, topu altıpasa sürmez: şut 16 → 22,
   * çalım 10 → 7 (iyi pozisyonda şut payı ~%50 → ~%60). TODO(design): sayılar öneridir, Hamıbıra
   * onaylayacak.
   * 0.61.0 (Burak isteği, 2026-12-25): kendi ceza sahasında çalım 1 → 0,3, kanatta 2 → 0,7; yerine
   * uzaklaştırma. TODO(design): sayılar öneridir.
   */
  actionWeights: {
    central: [
      { pass: 70, longBall: 26, dribble: 0.3, cross: 0, shot: 0 },
      { pass: 76, longBall: 14, dribble: 5, cross: 0, shot: 0 },
      { pass: 72, longBall: 9, dribble: 12, cross: 0, shot: 0 },
      { pass: 60, longBall: 4, dribble: 16, cross: 0, shot: 2 },
      { pass: 30, longBall: 0, dribble: 7, cross: 0, shot: 22 },
    ] as readonly Weights[],
    wide: [
      { pass: 72, longBall: 20, dribble: 0.7, cross: 0, shot: 0 },
      { pass: 72, longBall: 12, dribble: 10, cross: 0, shot: 0 },
      { pass: 68, longBall: 8, dribble: 16, cross: 1.5, shot: 0 },
      { pass: 56, longBall: 2, dribble: 18, cross: 9, shot: 1 },
      { pass: 36, longBall: 0, dribble: 16, cross: 30, shot: 2 },
    ] as readonly Weights[],
  },

  /** Aksiyon seçimini değiştiren özellik ve talimat etkileri. */
  choice: {
    longBallStyle: 0.45,
    longBallVision: 0.03,
    dribbleSkill: 0.07,
    dribbleMentality: 0.1,
    crossWidth: 0.25,
    crossSkill: 0.04,
    shotMentality: 0.15,
    shotSkill: 0.05,
    /** İyi karar veren oyuncu uzaktan daha az şut çeker (ceza sahası dışı). */
    longShotDecisions: 0.06,
    /** Pozisyon kalitesi (0 normal, 1 iyi, 2 net) şut ağırlığını çarpar. */
    shotQuality: [1, 2.5, 6] as readonly number[],
  },

  /** Kısa pasın yönü. */
  direction: {
    /** Son bantta pasın ceza sahasına gitme olasılığı: [ceza sahasından (yan pas), kanattan (geri çevrim)]. */
    intoBox: [0.3, 0.5] as readonly [number, number],
    /** İleri pas olasılığı (banda göre). Son bantta ileri yok. */
    forward: [0.55, 0.42, 0.3, 0.22, 0] as PerBand,
    /** Geri pas olasılığı (banda göre). */
    back: [0, 0.05, 0.1, 0.16, 0.3] as PerBand,
    mentality: 0.04,
    tempo: 0.03,
  },

  pass: {
    /** Taban başarı: hedef bant ileriyse `forward[hedef]`, değilse `lateral[başlangıç]`. */
    forward: [0.92, 0.92, 0.84, 0.66, 0.27] as PerBand,
    lateral: [0.95, 0.94, 0.9, 0.8, 0.74] as PerBand,
    skill: 0.09,
    pressing: 0.08,
    /**
     * Savunan takımın o bölgedeki savunma okuması (`defendSkill`: pozisyon alma, müdahale, karar
     * verme; 0.35.0'dan önce yalnızca pozisyon alma) puanı başına.
     */
    positioning: 0.04,
    /**
     * Yüksek tempoda pas isabeti düşer (dengeden her puan ÷(1+k), düşük tempoda ×(1+k)). 0,05 → 0,03
     * (0.45.0): tempo artık rakibe göre kazandırıp kaybettiriyor (pres, alçak blok, kondisyon).
     */
    tempo: 0.03,
    /** Kısa pas stili kısa pasları daha isabetli yapar, uzun pas stili daha az (pas stili farkı başına). */
    style: 0.08,
  },

  longBall: {
    /** Taban başarı, hedef banda göre. */
    base: [0.6, 0.6, 0.56, 0.42, 0.2] as PerBand,
    skill: 0.07,
    aerial: 0.05,
    /** Yüksek savunma hattının arkasına atılan topun başarısı. */
    highLine: 0.1,
    /** Rakip hattı yüksekse topun son banda (arkaya) gitme olasılığı. */
    behindBase: 0.35,
    behindLine: 0.04,
    /**
     * Yüksek hattın (hat > 3) uzun topa açıklığı, derin hattın korumasının bu kadarıdır (motor
     * 0.37.0). Üç etki (`highLine`, `behindLine`, `counters.longBallLine`) hat yükseldikçe tam
     * sayılırken yüksek hat nötr rakibe karşı bile kaybettiriyordu (hat 5: maç başına −0,07 puan,
     * direkt oynayan rakibe −0,23); hattın bütün bedeli bu üç etkiydi. Derin hat (hat < 3) aynı.
     * Ölçümle ayarlandı; Hamıbıra onayı (2026-12-09).
     */
    // 0.60.0: 0,5 → 0,36; dikine oynayan her takım yüksek hatta karşı hedefin (5–10 puan) üstünde kazanıyordu.
    highLineShare: 0.36,
    /**
     * Uzun topu atan takım geride bekliyorsa yüksek hat daha çok öne çıkmıştır: atan takımın kendi
     * hattı 3'ün altındaki her kademe için paya bu kadar eklenir (hat 2: 0,65; hat 1: 0,8; en çok
     * 1). Pay herkese aynı olunca derin blok + kontranın yüksek hatta karşı üstünlüğü siliniyordu
     * (taktik tipleri tablosunda 1,49 → 1,40; bununla 1,47). Ölçümle ayarlandı; Hamıbıra onayı
     * (2026-12-09).
     */
    // 0.60.0: 0,15 → 0,05 (aynı neden: kontra – pres + yüksek hat 1,83).
    highLineDeep: 0.05,
  },

  /** Pası alan oyuncunun baskı altında topu kaybetmesi ("kayıp"). */
  touch: {
    base: [0.02, 0.025, 0.04, 0.06, 0.07] as PerBand,
    /** Uzun topu karşılamak kısa pastan zordur (oran çarpanı): direkt oyunun bedeli. */
    longBall: 2.5,
    skill: 0.08,
    pressing: 0.18,
  },

  /** Çalım: hücumcu ile savunmacının ikili mücadelesi. */
  duel: {
    base: [0.55, 0.52, 0.5, 0.42, 0.36] as PerBand,
    /**
     * Çalım becerisi − müdahale becerisi farkı başına (0.35.0: 0,10 → 0,13). Hamıbıra onayı
     * (2026-12-09).
     */
    skill: 0.13,
    pressing: 0.04,
  },

  /** Kaybedilen ikili mücadelenin faulle bitme olasılığı. Ceza sahası içinde 0 (penaltı yok). */
  foul: {
    base: [0.18, 0.2, 0.24, 0.28, 0.3] as PerBand,
    tackling: 0.06,
    pressing: 0.15,
  },

  /**
   * Çalışkanlık (MY denetimi, motor 0.34.0): özellik MY'ye giriyor ama maçta hiçbir şeyi
   * değiştirmiyordu. Dört yerde işler; hepsi iki takımın farkına ya da maç ortalamasına görelidir.
   * Hamıbıra onayı (2026-12-09): sayılar ölçümle ayarlandı, GAME_DESIGN'da yok.
   */
  effort: {
    /** Pas: hedef bölgede topu isteyenlerin çalışkanlığı − kapatanların çalışkanlığı (puan başına oran). */
    pass: 0.015,
    /** Top kontrolü: kapatan oyuncuların çalışkanlığı ortalamadan her puan iyi olunca kayıp oranı artar. */
    touch: 0.03,
    /** Geri koşu: topu kaybeden takımın ortalama çalışkanlığı kontraya çıkılmasını zorlaştırır. */
    trackBack: 0.04,
    /** Yoğun pres (dengeden yoğun kısım) çalışkan takımda daha etkili, tembel takımda daha az. */
    press: 0.04,
  },

  /**
   * Hız (MY denetimi, motor 0.34.0): kanat ve bek mevkilerinde MY'nin beşte biri olduğu halde
   * yalnızca yüksek hatta ve kontrada işe yarıyordu. Hamıbıra onayı (2026-12-09): sayılar ölçümle
   * ayarlandı.
   */
  speed: {
    /** Kanada atılan ileri pas: koşan oyuncuların hızı − karşılayanların hızı (puan başına oran). */
    widePass: 0.011,
    /** Çalımda hız düellosu (çalım atan − savunmacı; puan başına oran): kanatta ve merkezde. */
    wideDribble: 0.016,
    centralDribble: 0.005,
    /**
     * Hattın arkasına koşu dengeli hatta da hız yarışıdır: hat 3 iken açıklık bu kadar, hat 2'de
     * yarısı, hat 1'de (ceza sahasına gömülü) 0. Yüksek hatta eskisi gibi hat başına +0,5 eklenir.
     */
    footraceBase: 0.25,
  },

  /**
   * Kalecinin saha özellikleri (MY denetimi, motor 0.34.0): çeviklik, karar verme ve soğukkanlılık
   * kaleci MY'sinin dörtte biri olduğu halde çeviklik hiç, diğer ikisi yalnızca pasta işliyordu.
   * Her biri `pivot.keeperMind`'dan farkıyla, kalecilik becerisine eklenir (puan başına bu kadar
   * beceri puanı). Hamıbıra onayı (2026-12-09): sayılar ölçümle ayarlandı.
   */
  keeperMind: {
    /** Şut kurtarma: çeviklik. */
    agility: 0.2,
    /** Çıkış (orta, korner, karşı karşıya): karar verme. */
    decisions: 0.4,
    /** Karşı karşıya pozisyon, penaltı ve hata: soğukkanlılık. */
    composure: 0.5,
    /** Karşı karşıya pozisyonda (net pozisyon, ayak şutu) çıkış becerisinin payı. */
    oneOnOne: 0.5,
    /** Arkaya atılan pas ve uzun top: kalecinin çıkış becerisi ortalamadan her puan iyi olunca oran düşer. */
    sweep: 0.03,
  },

  cross: {
    /** Taban başarı (topun bir arkadaşa ulaşması), banda göre; yalnızca 3 ve 4 kullanılır. */
    base: [0, 0, 0.1, 0.14, 0.2] as PerBand,
    /**
     * Orta becerisi puanı başına (0.35.0: 0,08 → 0,13; orta özelliği neredeyse etkisizdi). Hamıbıra
     * onayı (2026-12-09).
     */
    skill: 0.13,
    /**
     * Ortanın kalitesi: isabetli ortadan gelen vuruşun xG'si, ortayı yapanın orta becerisinin
     * ortalamadan her puan farkıyla bu kadar değişir (iyi orta adrese gelir). İyi ortacı daha sık
     * orta yaptığı (`actions.crossSkill`) ve orta verimsiz bir seçim olduğu için yalnızca isabet
     * oranı yetmiyor, özelliğin net etkisi sıfıra yakın kalıyordu (0.35.0). Hamıbıra onayı
     * (2026-12-09): öneri.
     */
    delivery: 0.06,
    aerial: 0.06,
    keeperClaim: 0.03,
  },

  /**
   * Havadan gelen topa vole ve rövaşata (GAME_DESIGN › Vuruş tipi). Oranlar `EngineConfig.aerialShots`
   * (`settings` › `engine.aerialShots`); burada yalnızca teknik + çevikliğin etkisi: ortalamadan
   * her puan farkı oranı bu kadar (oran olarak) değiştirir. Hamıbıra onayı (2026-12-09): öneri.
   */
  aerialShot: { skill: 0.1 },

  corner: {
    base: 0.28,
    aerial: 0.06,
    keeperClaim: 0.03,
  },

  /**
   * Şut. Taban xG'ler açık oyun içindir; penaltı, kendi kalesine gol ve kaleci hatası eklendiğinde
   * (Faz 1 nadir olaylar) toplam golü 2,5–2,8'de tutmak için ~%9 düşürüldü; Faz 1 denge
   * hedeflerinde (maç seviyesi ve taktik ayarından sonra) ~%2 daha.
   */
  shot: {
    /** Ayak şutu taban xG, penaltı noktasından: pozisyon kalitesine göre (0, 1, 2). */
    boxXg: [0.087, 0.147, 0.26] as readonly number[],
    /** Son bandın kanat koridoru (dar açı): ceza sahası xG'sinin bu kadarı. */
    wideBoxFactor: 0.5,
    /** Ceza sahası dışı ayak şutu taban xG, bant 0–3; [orta koridor, kanat koridoru]. */
    outsideXg: [
      [0, 0],
      [0.005, 0.005],
      [0.0107, 0.0087],
      [0.0305, 0.0176],
    ] as readonly (readonly [number, number])[],
    /** Ceza sahası dışında pozisyon kalitesinin xG'ye etkisi (kalite başına). */
    outsideQuality: 0.5,
    headerXg: 0.07,
    /** Vole kafadan biraz, rövaşata çok daha düşük gol olasılığıyla vurulur (GAME_DESIGN › Vuruş tipi). */
    volleyXg: 0.06,
    bicycleXg: 0.025,
    cornerHeaderXg: 0.065,
    freeKickXg: 0.052,
    /**
     * Penaltı dışındaki şutların xG'sine oran çarpanı. Güçlü başlangıç kadroları (MY tabanı 60,
     * potansiyeline yaklaşmış oyuncular) maç seviyesi kaydırmasından sonra da daha çok ve daha iyi
     * pozisyon üretiyor: 10 başlangıç ligi setinde çarpansız 2,82 gol, %24 beraberlik. 0,92 ile
     * 2,6–2,7 gol, ~%25 beraberlik (Denge hedefleri). Taçla (0.20.0) ölü top süresi arttı, maçta
     * daha az aksiyon var: 0,92 → 0,94 (10 000 maçta 2,64 gol, %25,7 beraberlik). Otomatik dizilim
     * oyuncuları kendi mevkisine koyunca (0.26.0) takımlar güçlendi, 2,87 gol: 0,94 → 0,89 (1000
     * maçta 2,76 gol, %25,0 beraberlik). Çalışkanlık, hız ve kaleci zihni maça girince (0.34.0)
     * savunma biraz ağır bastı, 2,52 gol: 0,89 → 0,91 (4000 maçta 2,56 gol, %25,4 beraberlik).
     * MY ağırlıkları ölçüme göre yenilenince (0.35.0) üretilen oyuncuların savunma özellikleri
     * (müdahale, kafa, pozisyon alma) yükseldi, 2,42 gol: 0,91 → 0,98 (okuma düzeyi sabitlendikten
     * sonra, `defence.level`; 4000 maçta 2,61 gol, %24,0 beraberlik). Eski tabloyla üretilmiş
     * kadrolarla (mevcut ligler) aynı ayarda 2,75 gol, %24,3 beraberlik: ikisi de hedef aralıkta.
     * Orta bantta (kaleye 35–70 m) şut kalkınca ve kısa pas kanattan kanada geçmeyince (0.48.0)
     * boşa giden atak azaldı, 2,75 gol: 0,98 → 0,93 (4000 maçta 2,65 gol, %25,2 beraberlik).
     * Ceza sahasının ortasında daha çok şut çekilince (0.51.0) 2,86 gol, %22,6 beraberlik:
     * 0,93 → 0,85 (4000 maçta 2,64 gol, %23,6 beraberlik; #482 dahil).
     * 0.57.0: ceza sahasında daha çok ama daha uzaktan şut çekiliyor, xG artık vuruşun gerçek
     * yerinden (`spotGeometry`: penaltı noktasında 1) ve kaleci daha etkili; çarpan 0,85 ile 2,29 gol:
     * 0,85 → 0,95.
     * Penaltı ve seri penaltı etkilenmez.
     */
    openPlayOdds: 1,
    skill: 0.07,
    pressure: 0.03,
    block: { box: 0.16, outside: 0.26, positioning: 0.04 },
    /** Gol olmayan, bloke edilmeyen şutun kaleyi bulma olasılığı. */
    onTarget: 0.38,
    onTargetSkill: 0.05,
    /**
     * Kalecinin etkisi (kaleci becerisi ortalamadan her puan farklı olunca gol oranı ÷ ya da
     * ×(1+k)). 0,07 → 0,09 (0.57.0): iyi kaleci daha çok hissedilir (0,1'de
     * güçlü ile zayıf takımın farkı da belirgin büyüyordu).
     */
    keeper: 0.09,
    /**
     * Şut adayı (`actions.ts` › `rangeArrival`): ceza sahası dışında sıradaki kararın çekimi bundan
     * büyükse top şutun çekileceği yere gelir. Şut payı (en çok ~%10) bunun içinde kalır.
     */
    candidate: 0.85,
  },

  /**
   * Baskı, pres ve karşılama (`pressure.ts`; GAME_DESIGN › Defans ve pres; motor 0.58.0, Burak
   * isteği). TODO(design): bütün sayılar öneridir, Hamıbıra onaylayacak.
   */
  pressure: {
    /** Ceza sahasında ve dışındaki şut yerinde topu alanın dibinde rakip olması / boş kalması. */
    box: { tight: 0.42, free: 0.2 },
    range: { tight: 0.3, free: 0.3 },
    /** Karşılayan takım ceza sahasını doldurur (dengeden her basamak eksik pres için). */
    boxBlock: 0.12,
    /** Ceza sahası dışında pres yapan şutöre çıkar, karşılayan çıkmaz (basamak başına). */
    rangePress: 0.25,
    /** Savunma okuması (puan başına). */
    reading: 0.03,
    /** Net pozisyonda (adam geçildi) baskı oranı ÷. */
    clearChance: 4,
    /** Pres kırıldıysa baskı oranı ÷: basan oyuncular geride kaldı. */
    beatenGap: 3,
    /** Baskı düzeyine göre karar ağırlıkları (0 boş, 1 yanında, 2 dibinde). */
    choice: [
      { shot: 1.25, dribble: 0.8 },
      {},
      { shot: 0.9, dribble: 0.35, pass: 1.25 },
    ] as readonly Partial<Record<Action, number>>[],
    /** Baskı düzeyine göre xG ve blok oranı çarpanı. */
    shot: [
      { xg: 1.5, block: 0.45 },
      { xg: 1, block: 0.95 },
      { xg: 0.78, block: 1.7 },
    ] as const,
    /** Baskı düzeyine göre savunmacının ekranda bıraktığı mesafe (m; yalnızca görsel). */
    closeGap: [0, 2.2, 0.9] as readonly number[],
    /** Pres: rakibin kendi yarısında ve ortada kaybettiği top (etkin presin fazlası başına). */
    highWin: [0.1, 0.12, 0.08] as readonly number[],
    /** Pres: rakip yarıda kapılan topun hızlı hücuma dönmesi (basamak başına). */
    highRegain: 0.12,
    /** Presin tek ileri pasla / çalımla kırılması (basamak başına), beceri ve yorgunluk payı. */
    beaten: { pass: 0.05, dribble: 0.2 },
    beatenSkill: 0.06,
    beatenTired: 0.6,
    /** Kırılan presten sonra boşluğun sürdüğü aksiyon sayısı. */
    beatenActions: 3,
    /** Boşlukta ileri pasın başarı oranı ×(1+k); ceza sahasına girince pozisyonun netleşmesi. */
    beatenPass: 0.15,
    beatenQuality: 0.2,
    /**
     * Karşılama: bant 3'te şut ve orta payı artar, ceza sahasına pas zorlaşır (basamak başına);
     * kısa pasla girmeye çalışan rakibe daha çok (pas stilinin her kısa basamağı için `entryShort`
     * katı; 0.60.0: düşük presin topa sahip olmak isteyen rakibe karşı artısı kaybolmuştu).
     */
    standOff: { shot: 0.18, cross: 0.08, entry: 0.02, entryShort: 5 },
  },

  /**
   * Taç (GAME_DESIGN › Taç; sayılar kullanıcı kararıyla "gerçekçi": maç başına iki takım toplam
   * ~40 taç, sim ile ayarlandı). Top yan çizgiden şu oranlarla çıkar ([kanat, orta] koridor):
   * kaçan pas ve uzun top (taç rakibin), top kapmada seken top ve ceza sahasından uzaklaştırma
   * (taç topa sahip takımda).
   */
  throwIn: {
    passOut: [0.18, 0.045] as readonly [number, number],
    longBallOut: [0.27, 0.11] as readonly [number, number],
    tackleOut: [0.11, 0.027] as readonly [number, number],
    clearOut: 0.14,
    /** Kısa taçta topun arkadaşa ulaşma oranı (ev sahibi avantajıyla). */
    success: 0.88,
    /**
     * Uzun taç denemesi: takımın en iyi uzun taç atanının gücü (3 × kuvvet + orta) / 4,
     * `longPivot`'u geçen her puan için `longPerPoint` (en çok `longMax`). Son bantta (çizgiye
     * yakın) tam, hücum bandında `longFarFactor` katı.
     */
    longPivot: 11,
    longPerPoint: 0.2,
    longMax: 0.9,
    longFarFactor: 0.6,
    /**
     * Uzun taçla gelen topun kafaya ulaşma oranı: korner ortası oranının `longOdds` katı; atanın
     * gücü `longSkillPivot`'un üstünde fark başına (1 + `longSkill`). Hücum bandından atılan top
     * daha uzun yol alır (×`longFarOdds`).
     */
    longOdds: 0.85,
    longSkill: 0.05,
    longSkillPivot: 14,
    longFarOdds: 0.8,
  },

  /**
   * Direk (GAME_DESIGN › Direk): kaçan şutun direğe çarpma olasılığı ve bunların üst direk payı.
   * Yalnızca görsel ve anlatım (görsel rastgelelikten seçilir): sonucu ve sıradaki olayları
   * değiştirmez. Maç başına ~12 kaçan şut → ~0,7 direk (gerçek maç ortalaması).
   */
  woodwork: { chance: 0.055, barShare: 0.4 },

  /**
   * Ofsayt (GAME_DESIGN › Ofsayt): tutmayan arkaya pasın (`pass`) ve hattın arkasına atılıp tutmayan
   * uzun topun (`longBall`) ofsayt olma olasılığı. Savunma hattının her kademesi (3'e göre) oranı
   * `line` kadar artırır ya da azaltır. Varsayılan taktiklerle maç başına ≈ 3,5 ofsayt (gerçek maç
   * ortalaması). Ofsayt tuzağı ayrıdır (`options.trapCatch`): tutan pasları da keser.
   */
  offside: { pass: 0.095, longBall: 0.035, line: 0.2 },

  /**
   * Uzatma dakikaları (GAME_DESIGN › Uzatma dakikaları). Duraklamalar (`pause`, sn) bir sonraki ölü
   * topta saatten düşer: o sürede oyun durur, kondisyon düşmez. Devrenin normal süresi dolunca o
   * devrede işlenen duraklamalar dakikaya yuvarlanır ve devrenin sonuna eklenir (en az `min`, en
   * çok `max` dakika: ilk yarı / ikinci yarı). Böylece oynanan süre duraklamalardan etkilenmez;
   * ortalama ilk yarı +2, ikinci yarı +5 (gerçek maç ortalaması).
   */
  stoppage: {
    pause: {
      goal: 45,
      substitution: 25,
      yellowCard: 30,
      redCard: 60,
      injury: 75,
      penalty: 40,
      brawl: 60,
    },
    min: 1,
    max: [5, 10] as readonly [number, number],
  },
  restart: {
    blockCorner: 0.3,
    saveCorner: 0.25,
    crossCorner: 0.25,
    /** Hücum bandının ortasındaki serbest vuruştan direkt şut. */
    freeKickShot: 0.35,
    /** Kanattaki serbest vuruşun ortaya çevrilmesi. */
    freeKickCross: 0.5,
    /**
     * Hücum bandında kısa oynanan serbest vuruş: geriye ve yana pasın payı açık oyundakinin bu
     * katına iner, kalanı ileri oynanır. TODO(design): sayı öneridir, Hamıbıra onaylayacak.
     */
    freeKickRetreat: 0.45,
  },

  /** Ev sahibi avantajı: `homeAdvantage` × bu sayı, başarı oranlarına çarpan olarak eklenir. */
  homeOdds: 4,

  /**
   * Maç içi kondisyon (GAME_DESIGN › Maç içi dinamikler, Oyuncu durumu). Kondisyon 0–100.
   * Hamıbıra onayı (2026-12-09): GAME_DESIGN yalnızca yönü veriyor (yaşla ve presle hızlanır, yoğun
   * preste 60. dakikadan sonra düşüş); sayılar burada seçildi.
   */
  condition: {
    /** Ortalama bir saha oyuncusunun dengeli preste dakika başına kaybı (90 dakikada ~32). */
    drainPerMinute: 0.36,
    keeperDrainPerMinute: 0.1,
    /**
     * Kondisyon özelliği 10'dan her puan iyi olunca kayıp oranı 1 / (1 + k) ile çarpılır.
     * 0,08 → 0,04 (motor 0.39.0, Halit kararı 2026-12-16): 90 dakikada kondisyonu 20 olan ~23,
     * 10 olan ~32, 1 olan ~44 kaybeder; fark maçlar arası toparlanmayla birlikte dengelenir.
     */
    stamina: 0.04,
    /** Bu yaştan sonra her yıl kayıp %2,5 artar. */
    ageFrom: 29,
    agePerYear: 0.025,
    /** Pres talimatı dengeden her puan yoğun olunca kayıp (1 + k) ile çarpılır. */
    pressing: 0.15,
    /**
     * Tempo talimatı dengeden her puan yüksekse kayıp ×(1+k), düşükse ÷(1+k) (kullanıcı kararı,
     * 2026-12-18; motor 0.45.0): yüksek tempo kondisyonu çabuk bitirir, düşük tempo korur.
     * TODO(design): öneri.
     */
    tempo: 0.05,
    floor: 20,
    /** Bu kondisyonun altında özellikler düşmeye başlar; 0'da fiziksel %50, diğerleri %25 düşük. */
    threshold: 85,
    physicalLoss: 0.5,
    otherLoss: 0.25,
  },

  /**
   * Disiplin ve nadir olaylar (GAME_DESIGN › Nadir olaylar). Hedef sıklıklar maç başına: sarı ~3,5,
   * kırmızı ~0,1, penaltı ~0,3, kendi kalesine gol ~0,05, kaleci hatası ~0,04, sakatlık ~0,25.
   * Hamıbıra onayı (2026-12-09): kart ve sakatlık sayıları GAME_DESIGN'da yok; burada seçildi.
   */
  discipline: {
    /** Faulün sarı kartla bitme olasılığı. */
    yellow: 0.15,
    /** Faulün doğrudan kırmızı kartla bitme olasılığı. */
    straightRed: 0.002,
    /**
     * Sarı kartlı oyuncu: faule daha az girer ve hakem ikinci sarıda daha hoşgörülüdür
     * (ikisi de bu oranla çarpılır).
     */
    bookedCaution: 0.5,
    /** Eksik oyuncu başına, eksik takımın başarı oranı çarpanı (rakibinki aynı oranda artar). */
    manDown: 0.85,
  },
  penalty: {
    /**
     * Ceza sahası içindeki faul olasılığı, dışarıdakinin bu kadarı. 0,3 → 0,4 (0.57.0): oyuncu ceza
     * sahasında topu daha az sürdüğü için penaltı maç başına 0,27'den 0,19'a düşüyordu.
     */
    foulFactor: 0.4,
    xg: 0.76,
    skill: 0.03,
  },
  injury: {
    /** Faulde, faul yapılan oyuncunun sakatlanma olasılığı (yorgunken artar). */
    perFoul: 0.01,
    /** Sakatlanan oyuncu (oyuncu değişikliği gelene kadar) bu kondisyonla devam eder. */
    conditionAfter: 35,
    /** Kaç maç yok: olasılık ağırlıkları. */
    matches: [1, 2, 3, 4, 6] as readonly number[],
    weights: [45, 25, 15, 10, 5] as readonly number[],
  },
  ownGoal: {
    /** Uzaklaştırma ya da blokta topun kendi kalesine girme olasılığı (soğukkanlılık azaltır). */
    perTouch: 0.0015,
    composure: 0.08,
  },
  keeperError: {
    /** Kurtarılacak şutta kalecinin hata yapıp gol yemesi (top tutma azaltır). */
    perSave: 0.0055,
    handling: 0.1,
  },

  /**
   * Taktiklerin birbirini kesmesi (GAME_DESIGN). Her katsayı `tacticStrength` ile çarpılır.
   * Hamıbıra onayı (2026-12-09): GAME_DESIGN yalnızca yönü ve "orta" büyüklüğü veriyor; sayılar
   * burada seçildi.
   */
  counters: {
    /**
     * Yüksek hat rakibi hapseder: rakibin kendi yarısına (bant 1–2) ileri pası zorlaşır. 0.18 → 0,24
     * (0.43.0): yüksek hat hiçbir rakipte belirgin artı vermiyordu (ort. −0,03); derin hatta rakip
     * kendi yarısında daha rahat ilerler.
     */
    lineTrap: 0.24,
    /** Ceza sahasına giriş: yüksek hat boşluk bırakır, derin hat kalabalık (hat başına). */
    lineSpace: 0.02,
    /**
     * Derin hattın önü: ceza sahası çevresine (bant 3) pas derin hatta kolaylaşır. 0.14 → 0,2
     * (0.43.0): derin hat neredeyse bedavaydı (hat 1 ort. +0,03, en kötü rakibe −0,02).
     */
    // 0.60.0: 0,2 → 0,17.
    lineFront: 0.17,
    /** Uzun top derin hatta zorlaşır (koşacak boşluk yok), yüksek hatta kolaylaşır (hat başına). */
    longBallLine: 0.06,
    /** Yüksek hattın arkasına atılan topta hız yarışı (hız farkı × hat yüksekliği). */
    footrace: 0.05,
    /** Hız yarışını kazanan forvetin kaleciyle karşı karşıya kalma olasılığı (taban). */
    footraceChance: 0.1,
    /** Yoğun pres teknikçe zayıf ve kısa pasla çıkan rakibe daha etkili. */
    pressTechnique: 0.06,
    pressShortPassing: 0.3,
    /**
     * Tempo presi kırar (kullanıcı kararı, 2026-12-18; motor 0.45.0): presin dengeden yoğun kısmı,
     * presi yiyen takımın tempo talimatı dengeden her puan yüksekse ÷(1+k), düşükse ×(1+k). Hızlı
     * dolaşan top pres gelmeden çıkar; yavaş kuran takım presde top kaptırır. TODO(design): öneri.
     */
    pressTempo: 0.24,
    /**
     * Presin karşısındaki takıma göre büyümesinin üst sınırı (0.60.0): kısa pas, düşük tempo ve
     * zayıf teknik üst üste binince pres üç katına yaklaşıyor, topa sahip olma oyunu yoğun prese
     * karşı kabaca 19 kazanma puanı yitiriyordu (hedef 5–10).
     */
    pressStack: 1.5,
    /**
     * Tempo ve alçak blok (kullanıcı kararı, 2026-12-18; motor 0.45.0): son üçte birde (hedef bant
     * 3–4) pas başarı oranı, rakip ne kadar derinde bekliyorsa (`blockDepth`, 0–1) tempo dengeden her
     * puan düşükse ×(1+k), yüksekse ÷(1+k). Sabırlı takım boşluğu bulur, aceleci takım bloğa çarpar.
     * TODO(design): öneri.
     */
    // 0.60.0: 0,2 → 0,17.
    tempoBlock: 0.17,
    /**
     * Presi kıran tempo (kullanıcı kararı, 2026-12-18; motor 0.45.0): yüksek tempolu takım yoğun pres
     * yapan rakibe karşı kendi yarısından ya da orta sahadan (bant 0–2) ileri oynayınca, önde
     * yakalanan rakibe karşı atağın kontraya dönme olasılığı: k × tempo fazlası × pres fazlası
     * (ikisi de dengeden puan; pres yorgunlukla azalır). TODO(design): öneri.
     */
    // 0.60.0: 0,03 → 0,02.
    tempoBreak: 0.02,
    /** Presin yorgunlukla zayıflaması: takım ort. kondisyonu bu aralıkta 1'den 0'a iner. */
    pressFreshAt: 80,
    pressSpentAt: 45,
    /**
     * Düşük pres (alçak blok, 0.42.0): kendi ceza sahası önünde (bant 3–4) pres eksiğinin kapanan
     * payı. 1: blok orada normal basar, rakip yalnızca kendi yarısında rahat dolaşır. Önce pres 1
     * her rakibe karşı −0,05 ile −0,14 arası zarar ettiriyordu.
     */
    lowBlockHold: 1,
    /** Dar savunma: orta ve kanat oyunu kolaylaşır, merkez zorlaşır (genişlik farkı başına). */
    narrowCross: 0.1,
    narrowWing: 0.05,
    narrowCenter: 0.03,
    /**
     * Hücum genişliği savunmayı açar: geniş oynayan takımın merkezden ceza sahasına girişi ve
     * çalımı kolaylaşır, dar oynayanınki zorlaşır (savunma derli toplu kalır; genişlik farkı başına).
     */
    stretch: 0.05,
    /** Hava hakimiyetinin orta ve kafa vuruşuna ek etkisi (kafa gücü farkı başına). */
    aerial: 0.04,
    /** Kontra: kendi yarısında top kazanınca. Taban olasılık ve etkiler. */
    counterBase: 0.08,
    /** Kontraya hazırlık: topu kazanan takımın defansif anlayışı (puan başına). */
    counterSetup: 0.2,
    /**
     * Kontraya hazırlık: topu kazanan takımın derin hattı (kademe başına). 0.43.0'a kadar anlayışla
     * aynı katsayıydı (0,2); derin hat ve defansif anlayış aynı artıyı iki kez alıyordu, hat payı
     * yarıya indi.
     */
    counterSetupLine: 0.1,
    /** Kontraya açıklık: topu kaybeden takımın yüksek hattı (kademe başına). */
    // 0.60.0: 0,3 → 0,18; kontranın yüksek hatta karşı üç ayrı artısı üst üste biniyordu.
    counterExposure: 0.18,
    /**
     * Kontraya açıklık: topu kaybeden takımın hücumcu anlayışı (puan başına). 0.3 → 0,45 (0.43.0):
     * hücumcu anlayışın son üçte birdeki artısıyla (`defence.support`) birlikte bedeli de büyüdü.
     */
    // 0.60.0: 0,45 → 0,32; hücumcu anlayış tiplerin en zayıfıydı.
    counterExposureMentality: 0.32,
    counterPace: 0.05,
    counterActions: 2,
    counterForward: 0.35,
    counterSuccess: 2,
    counterLongBall: 1.5,
  },

  /**
   * Oyun kimliği (`identity.ts`; motor 0.59.0, Burak isteği): talimatların birleşiminden hücuma
   * katılım ve kontra niyeti. TODO(design): sayılar öneridir (Hamıbıra onayı bekler).
   */
  identity: {
    /** Kontra niyeti: derinliğin (0–1) ağırlığı; hat 2 + anlayış 2 dörtte üç sayılır. */
    depth: 1.5,
    /** Kontra niyeti: tempo ve uzun pasın her basamağı, "hemen ileri" talimatı. */
    urge: 0.3,
    urgeDirect: 0.5,
    /** Hücuma katılım topun bu boyları arasında tam değerine çıkar (göreli x). */
    commitFrom: 0.42,
    commitTo: 0.72,
    /** Hücumcu anlayışın her puanı: hat başına ileri kayma (göreli x; 0,01 ≈ 1 m). */
    commit: { back: 0.025, fullBack: 0.085, holding: 0.02, mid: 0.055, front: 0.015 },
    /** Defansif anlayışın her puanı: aynı oyuncular bu kadar geride kalır. */
    stay: { back: 0.01, fullBack: 0.045, holding: 0.015, mid: 0.03, front: 0 },
    /** Topa sahip olma (`patience` tamken): bekler ve orta saha topla birlikte yükselir. */
    patient: { back: 0, fullBack: 0.09, holding: 0, mid: 0.02, front: 0 },
    /** Kontra niyeti tamken kontraya çıkma oranı ×(1+k) ve kontranın süresi (aksiyon) +1. */
    counterChance: 0.1,
    /** Kontra hazırlığının, acelesi olmayan (tempo ve pas dengede) derin takımda geçerli payı. */
    setupIdle: 0.4,
    counterLong: 0.5,
    /** Kontra dışında, oturmuş savunmaya: son üçte birde başarı oranı ÷(1+k × niyet) (az adam). */
    settled: 0.22,
    /** Defansif anlayış öne az adamla çıkar: kontra dışında, son üçte birde puan başına ÷(1+k). */
    fewUp: 0.05,
    /** Aynısı orta sahada: defansif takım topu rakibe bırakır (0.60.0). */
    fewUpMid: 0.3,
    /**
     * Kontracının ileride bıraktığı iki hücumcu savunmaya gelmez: rakibin ceza sahası önüne (bant 3)
     * pasının oranı ×(1+k × niyet).
     */
    outletGap: 0.12,
    /** Defansif anlayış kendi yarısında topu uzaklaştırır: uzun top ağırlığı puan başına ×(1+k). */
    clear: 0.6,
  },

  /**
   * Ayrıntılı talimatlar (GAME_DESIGN › Ayrıntılı talimatlar; `options.ts`). Her talimatın güçlü
   * olduğu bir durum ve bir bedeli vardır; etkiler `tacticStrength` ile ölçeklenir ve varsayılan
   * seçeneklerde tam olarak 1'dir (talimat yok = bugünkü davranış).
   * Hamıbıra onayı (2026-12-09): katsayılar burada seçildi; ölçüm `pnpm --filter @kagz/engine
   * tactics`.
   */
  options: {
    // --- Top kazanınca ---
    /** Top kazanıldıktan sonra talimatın geçerli olduğu aksiyon sayısı. */
    transitionWindow: 4,
    /** Hemen ileri: kontraya çıkma oranı ×(1+k). */
    transitionCounter: 1.2,
    /** Topu tut: kontraya çıkma oranı ÷(1+k). */
    holdCounter: 0.3,
    /** Topu tut: pencere içinde ileri pas payından çıkarılan miktar. */
    holdForward: 0.06,
    /** Pencere içinde ileri pas payına eklenen / çıkarılan miktar. */
    transitionForward: 0.12,
    /**
     * Hemen ileri: pencere içinde pas ve uzun top başarı oranı ÷(1+k) (aceleyle top kaybı).
     * Taktik adaleti (motor 0.41.0): 0,18'de nötr rakibe +0,08 ile +0,11 puandı ve hiçbir rakip
     * tipine karşı eksiye düşmüyordu (bedeli yoktu); 0,21'e çıktı. Ölçüm (3000 maç, seçen takımın
     * maç başına puanı): nötr +0,03, hücumcu ve yüksek hatlı rakip +0,01, derin ve defansif rakip
     * +0,01; sekiz rakip tipinde ortalama +0,03 → −0,02. 0,25'te ortalama −0,04, 0,30'da derin
     * rakibe −0,07 (her rakibe zarar). Bedel motor 0.52.0'dan beri rakibin açıklığına bağlıdır
     * (`rushOpen`).
     */
    transitionRush: 0.21,
    /**
     * Hemen ileri: aceleyle top kaybının rakibin açıklığına duyarlılığı. Bedel ×(1 − k × açıklık);
     * açıklık rakibin savunma hattı ve hücum anlayışının dengeden farkı (−1 … 1, `openness`):
     * hücumcu, yüksek hatlı rakibe (5, 5) bedel yarıya iner, derin ve defansif rakibe (1, 1)
     * 1,5 katına çıkar. Önce (motor 0.49.0) bedel rakipten bağımsızdı ve seçenek hücumcu, yüksek
     * hatlı rakibe karşı da kazandırmıyordu (−0,01). TODO(design): motor 0.52.0'da seçildi.
     */
    rushOpen: 0.5,
    /** Topu tut: pencere içinde, kendi yarısında pas başarısı; rakip pres dengeden her puan
     * düşükse ×(1+k), her puan yüksekse ÷(1+k). */
    holdPress: 0.055,
    /** Topu tut: kendi yarısında, rakip pres dengeden her puan düşükse pas başarısı ×(1+k). */
    holdEase: 0.07,
    /** Topu tut: pencere içinde güvenli pas, başarı oranı ×(1+k). */
    holdCalm: 0.08,
    /** Topu tut: kondisyon kaybı bu oranda azalır. */
    holdRest: 0.04,
    // --- Markaj: adam adama ---
    /** Top kontrolü ve çalım hücumcunun tekniğine daha duyarlı olur (özellik puanı başına). */
    manSkill: 0.08,
    /** Yakın takip savunana avantajdır: hücumcu ancak dengenin bu kadar üstündeyse kazançlı çıkar. */
    manEdge: 2,
    /** Adamını geçen oyuncunun arkasında boşluk: pozisyon kalitesinin bir artma olasılığı. */
    manBeaten: 0.25,
    /** Adam adama markaj yorar: kondisyon kaybı bu oranda artar. */
    manDrain: 0.06,
    // --- Ofsayt tuzağı ---
    /** Arkaya atılan topta forvetin ofsayta düşme olasılığı (taban). */
    trapCatch: 0.17,
    /**
     * Tuzak bozulursa forvetin kaleciyle karşı karşıya kalma olasılığı (taban). Taktik adaleti
     * (motor 0.41.0): 0,2'de tuzak bedavaydı (altı taktik tipinin hepsine +0,04 ile +0,09 puan,
     * kötü savunmayla bile +0,01); 0,4'e çıktı. Ölçüm (3000 maç, seçen takımın maç başına puanı):
     * nötr +0,01, yüksek hat ve iyi pozisyon alan savunma +0,05, derin hat ve zayıf savunma −0,01;
     * sekiz rakip tipinde (hat 3) ortalama +0,04 → −0,02.
     */
    trapBeaten: 0.4,
    /** Savunmanın pozisyon alması (özellik puanı başına) ve hat yüksekliği (hat başına). */
    trapPositioning: 0.1,
    trapLine: 0.3,
    // --- Hücum yönü ---
    /** Seçilen koridorun pas ağırlığı çarpanı. */
    sideBias: 2.2,
    /**
     * Tahmin edilebilirlik: merkez kaleye en kısa yoldur, yığılınca en çok o kapanır; merkez
     * seçilince orada (orta saha ve ilerisi) başarı oranı ÷(1+k). Kanat oyununun bedeli kendi
     * içindedir (ortaya dayanır, pozisyon değeri düşüktür).
     */
    sidePredictableCenter: 0.22,
    /** Kanada yığılma sayısal üstünlük kurar: seçilen kanatta başarı oranı ×(1+k). */
    sideOverloadWing: 0.1,
    /**
     * Yığılma rakibin o koridordaki savunmacılarını yalnız bırakır: seçilen koridorda başarı,
     * oradaki savunmanın okumasına daha duyarlı olur (özellik puanı başına). Ölçü okumanın
     * referans düzeyidir (`defence.level`): ortalama savunmaya karşı etkisiz, zayıfa karşı
     * kazandırır, güçlüye karşı ataklar tıkanır. Ölçüm (0.35.0, 1600 maç, xG farkı): dengi
     * rakibe karşı sol −0,07, merkez −0,06, sağ −0,08 (puan ~0); rakibin o kanadı 5 puan zayıfsa
     * +0,05, 5 puan güçlüyse −0,13.
     */
    sideIsolation: 0.1,
    // --- Oyun kurulumu ---
    /** Kaleci ve kendi ceza sahasındaki oyuncunun uzun top ağırlığı çarpanı. */
    buildShort: 0.35,
    buildLong: 2.5,
    /** Kısa kurulum: kendi savunma üçlüsünde pas ve top kontrolü, rakip presine göre (pres başına). */
    buildPress: 0.11,
    /**
     * Kısa kurulum: kendi savunma üçlüsünde pas ve top kontrolü, presten bağımsız taban (k).
     * 0.47.0: taban 0 → 0,2, pres 0,18 → 0,25. Önce kısa kurulum kalecinin uzun topunu kesip
     * karşılığında yalnızca pres farkını alıyordu (0.45.0: dengi rakibe −0,07, pres yapmayan
     * rakibe +0,01).
     * Ölçüm (3000 maç): nötr −0,03, pres yapmayan rakip +0,16, yoğun pres −0,03.
     * TODO(design): katsayılar Hamıbıra onayı bekler.
     */
    buildBase: 0.2,
    /** Uzun kurulum: kendi savunma üçlüsünden atılan uzun topun başarı oranı ÷(1+k) (top kaybı). */
    buildLongCost: 1,
    /** Uzun kurulum hava topuna dayanır: hedef bölgedeki kafa gücü farkı başına (özellik puanı). */
    buildAerial: 0.1,
    /** Uzun kurulum presi atlar: rakip pres dengeden her puan yüksekse uzun top başarısı ×(1+k). */
    buildSkip: 0.12,
    /**
     * Uzun kurulumun bedeli (ikinci top): havada kaybedilen uzun kurulum topunu savunmacının ileri
     * (orta sahaya) kafayla gönderme olasılığı, hava gücü eşitken; oranı rakip savunma hattının
     * hava üstünlüğüyle (özellik puanı başına ×(1+k)) artar. İkinci top hızlı hücumdur. Ölçüm
     * (0.36.0, 3000 maç, seçen takımın maç başına puanı; önce → sonra): nötr rakip +0,08 → +0,01,
     * havada güçlü stoperler 0,00 → −0,06, kafası iyi forvetler + yoğun presli rakip +0,11 →
     * +0,07 (yalnız yoğun pres +0,07, yalnız kafası iyi forvetler +0,03). Hamıbıra onayı
     * (2026-12-09).
     */
    buildSecondBall: 0.4,
    buildSecondAerial: 1,
    // --- Sertlik ---
    /**
     * Sert: ikili mücadelede top kazanma oranı ×(1+k); dikkatli: ÷(1+k).
     * Taktik adaleti (motor 0.41.0): sert oyun her rakibe karşı +0,01 ile +0,10 puan getiriyordu;
     * bedeli (faul, kart, penaltı) kazancından küçüktü. Kazanma 0,25 → 0,2, faul 0,25 → 0,4, kart
     * 0,2 → 0,3. Ölçüm (3000 maç): nötr rakip +0,06 → +0,02, maç başına sarı kart +0,9 → +1,3,
     * verilen penaltı +0,05 → +0,07; dikkatli −0,15 → −0,06; sekiz rakip tipinde ortalama
     * +0,05 → −0,01 (yeni katsayılarla, kart cezası maç dışında ayrıca bedel).
     */
    aggressionWin: 0.2,
    /**
     * Sert: teknik rakip yıldırılır. Topa sahip oyuncunun tekniği (top kontrolü ya da çalım becerisi)
     * ortalamanın (`pivot.outfield`) üstündeyse, üstündeki her puan için savunanın kazanma oranı
     * ×(1+k) daha artar; ortalama ve altındaki oyuncuda ek etki yoktur.
     * Hamıbıra onayı (2026-12-09): GAME_DESIGN yalnızca "teknik rakip yıldırılır" der; büyüklük
     * burada seçildi.
     */
    aggressionIntimidate: 0.04,
    /** Sert: faul oranı ×(1+k); dikkatli: ÷(1+k). */
    aggressionFoul: 0.4,
    /** Sert: faulün kartla bitme oranı ×(1+k); dikkatli: ÷(1+k). */
    aggressionCard: 0.3,
    // --- Yakın markaj ---
    /**
     * Markajdaki oyuncunun topu alma ağırlığı bu oranda azalır. 0.42.0: 0,45 → 0,6 ve başarı
     * 0,3 → 0,45; yıldıza yakın markaj bile zarar ettiriyordu (3000 maç: yıldıza −0,01, sıradan
     * orta sahaya −0,09; yeni değerlerle bkz. GAME_DESIGN › Zayıf seçeneklere karşılık).
     */
    tightReceive: 0.6,
    /** Markajdaki oyuncunun pas, çalım ve top kontrolü başarı oranı ÷(1+k). */
    tightSuccess: 0.45,
    /** Markajı yapan oyuncunun kondisyon kaybı bu oranda artar. */
    tightDrain: 0.25,
    /** Markajı yapan oyuncunun kendi bölgesindeki savunma ağırlığı bu oranda azalır. */
    tightVacate: 0.6,
    /**
     * Markajı yapan oyuncunun bıraktığı boşluk: bir bölgedeki savunma ağırlığındaki payı kadar,
     * rakibin o bölgedeki başarı oranı artar (pay 1 iken ×(1+k)).
     */
    tightGap: 0.6,
    // --- Top kaybedince (paket 1) ---
    /** Açık oyunda top kaybından sonra talimatın geçerli olduğu rakip aksiyon sayısı. */
    lossWindow: 2,
    /**
     * Hemen bas: topu kazanan oyuncunun pas, çalım ve top kontrolü tekniğine daha duyarlı olur
     * (özellik puanı başına): tekniği zayıf oyuncu topu geri verir, iyi olan presten çıkar.
     */
    pressSkill: 0.1,
    /** Baskı savunana avantajdır: rakip ancak dengenin bu kadar üstündeyse kazançlı çıkar. */
    pressEdge: 3,
    /** Pres kırıldı: pencere içinde tamamlanan ileri pas ya da çalımdan sonra kontraya dönme olasılığı. */
    pressBroken: 0.18,
    /** Hemen basmak yorar: kondisyon kaybı bu oranda artar. */
    pressDrain: 0.05,
    /** Yerine dön: rakibin kontraya çıkma oranı ÷(1+k). */
    regroupCounter: 1.2,
    /** Yerine dön: yine de çıkılan kontrada rakibin pas ve uzun top başarı oranı ÷(1+k). */
    regroupCover: 0.5,
    /** Yerine dön: yerleşmiş savunma; pencere içinde rakibin ileri pası ve çalımı ÷(1+k). */
    regroupBlock: 0.12,
    /**
     * Yerine dön: topa baskı yoktur; pencere içinde rakibin yan / geri pası ve top kontrolü
     * başarı oranı ×(1+k) (sabırlı rakip rahatça topa sahip olur).
     */
    regroupEase: 0.65,
    // --- Son bölge (paket 1) ---
    /** Orta aç: son üçte birde orta ağırlığı çarpanı. */
    crossMore: 1.6,
    /** Orta aç: hava topuna dayanır; ceza sahasındaki kafa gücü farkı başına (özellik puanı). */
    crossAerial: 0.2,
    /** Orta aç: beklenen orta, başarı oranı ÷(1+k). */
    crossPredictable: 0.04,
    /** Araya pas: hücum bandından (bant 3) ileri pas payına eklenen miktar. */
    throughForward: 0.15,
    /** Araya pas: son banda atılan pasın başarısı; rakip hattı dengeden her puan yüksekse ×(1+k), derinse ÷(1+k). */
    throughLine: 0.12,
    /** Araya pas riskli pastır: başarı oranı ÷(1+k). */
    // 0.60.0: 0,08 → 0,16; araya pas nötr rakibe de kazandırıyordu, artısı artık yüksek hatta (`throughChanceLine`).
    throughRisk: 0.16,
    /** Araya pas tutarsa forvetin savunmanın arkasında kalma olasılığı (taban; hatla ölçeklenir). */
    throughChance: 0.072,
    /** Yukarıdaki olasılığın rakip hattına duyarlılığı (hat başına oran). */
    throughChanceLine: 1,
    /** Ceza sahasına gir: ceza sahası dışından şut ve orta ağırlığı çarpanı. */
    workShot: 0.75,
    workCross: 0.75,
    /** Ceza sahasına gir: son banttan ceza sahasına pas olasılığına ve bant 3'te ileri pas payına eklenen miktar. */
    workBox: 0.08,
    workForward: 0.03,
    /** Ceza sahasına pas, rakibin savunma genişliğine daha duyarlı (genişlik başına): dar savunmada tıkanır. */
    workWidth: 0.15,
    /** Kalabalık bölgede sabırlı oyun: ceza sahasına pasın başarı oranı ÷(1+k). */
    workCrowd: 0.25,
    /** Ceza sahasına pasla giren oyuncunun pozisyon kalitesinin bir artma olasılığı. */
    workQuality: 0.08,
  },

  /**
   * Duran top talimatları ve vurucular (GAME_DESIGN › Paket 2 ayrıntıları; `set-pieces.ts`). Oran
   * etkileri `tacticStrength` ile ölçeklenir; varsayılan seçeneklerde tam olarak 1.
   * Hamıbıra onayı (2026-12-09); ölçüm `pnpm --filter @kagz/engine tactics --only "duran top"`.
   */
  setPieces: {
    /**
     * Korner ve kanattan serbest vuruşta ortacının etkisi: ortanın başarı oranı, vurucunun orta
     * becerisinin `takerPivot`'tan farkı başına (1 + k). Pivot, motorun seçtiği vurucunun (sahadaki
     * en iyi ortacı) dengeli kadrolardaki ortalamasıdır: vurucu seçmeyen takım için etki ~1.
     */
    takerSkill: 0.04,
    takerPivot: 14.6,
    // --- Korner ---
    /** Yakın direk: top kalecinin önünden geçer (kalecinin çıkışı etkisizleşir), kafa açısı dar. */
    nearReach: 0.12,
    nearKeeper: 1,
    nearXg: 0.25,
    /** Uzak direk: kafa gücü farkı daha belirleyici (fark başına), top havada uzun kalır (kaleci). */
    farAerial: 0.08,
    farKeeper: 0.04,
    farCost: 0.1,
    /** Kısa korner: yakındaki arkadaşa pas; taban başarı ve pasörün pas becerisi (fark başına). */
    shortBase: 0.85,
    shortSkill: 0.05,
    /** Ceza yayı: yerden geri pas ve ilk vuruş; taban başarı ve pasörün pas becerisi. */
    edgeBase: 0.45,
    edgeSkill: 0.05,
    // --- Korner savunması ---
    /** Alan: havadan gelen ortanın başarısı ÷(1+k); ama boştaki koşucu daha iyi vurur (xG ×(1+k)). */
    zoneAerial: 0.12,
    zoneFree: 0.15,
    /** Alan: hücumcuların kafa gücü üstünlüğünün etkisini azaltır (fark başına). */
    zoneEdge: 0.03,
    /** Alan: kısa ve ceza yayı kornerlerinde boşluk (başarı oranı ×(1+k)). */
    zoneGap: 0.15,
    /** Adam: ikili mücadele; kafa gücü farkı daha belirleyici, kafa xG'si ÷(1+k), perdelemeyle kaçan koşucu. */
    manEdge: 0.06,
    manXg: 0.15,
    manSlip: 0.12,
    /** Adam: kısa ve ceza yayı kornerlerinde oyuncular takip edilir (başarı oranı ÷(1+k)). */
    manTrack: 0.12,
    /** İleride adam bırakan takım kornerde bir eksik savunur (başarı oranı ×(1+k)); kontra olasılığı. */
    leaveCost: 0.15,
    leaveCounter: 0.35,
    // --- Serbest vuruş (seçim olasılıkları) ---
    /** Direkt şut: hücum bandının ortasında şut olasılığı, kanatta orta olasılığı. */
    shootShot: 0.8,
    shootCross: 0.35,
    /** Orta: hücum bandının ortasında şut ve orta olasılığı, kanatta orta olasılığı. */
    crossShot: 0.1,
    crossCentral: 0.6,
    crossWide: 0.85,
  },

  /**
   * Oyun tarzı talimatları ve oyuncu talimatları (GAME_DESIGN › Paket 3 ayrıntıları; `play-style.ts`).
   * "×" ağırlık ya da oran çarpanı, "k" `scale` katsayısıdır (oran ×(1+k) ya da ÷(1+k), fark başına).
   * Bütün etkiler `tacticStrength` ile ölçeklenir. Hamıbıra onayı (2026-12-09): sayılar seçildi,
   * bedel ölçümüyle (`pnpm --filter @kagz/engine tactics --only "oyun tarzı"`) ayarlandı.
   */
  playStyle: {
    // --- Şut tercihi ---
    /**
     * Gördüğün yerde vur: ceza sahası dışından ve ceza sahasında (kalite 0) şut ağırlığı ×. 0.51.0'da
     * uzaktan şut tabanı 2,8 → 2 inince talimatın kattığı uzak şut aynı kalsın diye 1,4 → 1,55.
     */
    earlyLong: 1.55,
    earlyBox: 1.15,
    /** Uzaktan şutun xG'si şutçunun şut becerisine daha duyarlı (puan başına k). */
    earlySkill: 0.12,
    /** Kalabalık savunmaya (defansif rakip) karşı uzaktan şutun xG'si (anlayış puanı başına k). */
    earlyCrowd: 0.1,
    /** Aceleyle vurulan uzaktan şutun xG'si ÷(1+k) (taban bedel). */
    earlyRush: 0.1,
    /** Sabırlı: ceza sahası dışından ve ceza sahasında (kalite 0) şut ağırlığı ×. */
    patientLong: 0.45,
    patientBox: 0.7,
    /** Sabırlı: ceza sahasına pasla girince pozisyon kalitesinin artma olasılığı. */
    patientQuality: 0.08,
    /** Sabırlı: kalabalık savunmada ceza sahasına pas zorlaşır (rakibin anlayışı puan başına k). */
    patientCrowd: 0.25,
    /** Sabırlı oyunda savunma yerleşir: ceza sahasına pas her rakibe karşı ÷(1+k) (0.60.0). */
    patientSettle: 0.08,
    // --- Orta tipi ---
    /** Erken orta: hücum bandında (bant 3) orta ağırlığı ×, son bantta ×. */
    earlyCross3: 1.35,
    earlyCross4: 0.8,
    /** Erken orta isabetsizdir (k); hızlı forvete göre (ceza sahasında hız farkı puan başına k). */
    earlyCrossCost: 0.05,
    earlyCrossPace: 0.25,
    /** Çizgiye in: hücum bandında orta ağırlığı ×, kanatta çalım ×, son bantta orta ağırlığı ×. */
    bylineCross3: 0.45,
    bylineDribble: 1.35,
    bylineCross4: 1.35,
    /** Çizgiden orta (geri çevrim açısı) daha isabetli (k). */
    bylineOdds: 0.2,
    /**
     * Derinde bekleyen savunmaya karşı çizgiden orta: isabet farkı (1 − k × derinlik) puan
     * (`blockDepth`; derinlik 1/k'nın üstünde bonus cezaya döner).
     */
    bylineOddsBlock: 2,
    /** Çizgiden (son bant) isabetli ortanın geri çevrim olma olasılığı (ayakla vuruş, iyi pozisyon). */
    bylineCutback: 0.35,
    /** Geri çevrim ortayı yapanın çalım becerisine duyarlı (puan başına k). */
    bylineSkill: 0.4,
    /**
     * Derinde bekleyen savunma geri çevrimi keser: tam derin blokta olasılık ×(1−k).
     * 0.47.0: geri çevrim, çalım becerisi ve derin blok yeni (`bylineCutback`, `bylineSkill`,
     * `bylineBlock`, `bylineOddsBlock`). Önce çizgiye in son bantta kafa vuruşuna giden ortayı
     * artırıyordu ve hiçbir rakibe karşı kazandırmıyordu (nötr −0,04, çalımcı kanatlar −0,05).
     * Ölçüm (3000 maç): nötr (açık savunma) +0,06, derin blok −0,04; çalımcı kanatlarla (+4 çalım
     * ve hız) attığı gol +0,09, çalımı zayıf kanatlarla 0,00 (puan +0,05 / +0,03).
     * TODO(design): katsayılar Hamıbıra onayı bekler.
     */
    bylineBlock: 1,
    /** Yerden kes: hava gücüne bağlı değil (kafa farkı puan başına k, tersine); kesilmesi kolay (k). */
    lowAerial: 0.15,
    lowCost: 0.2,
    // --- Bek bindirmesi (LB / RB yuvaları) ---
    /** Bindir: bek ileri çıkar (x), orta ağırlığı ×; dar savunan rakibe karşı kanatta (genişlik puanı başına k). */
    overlapAdvance: 0.1,
    overlapCross: 1.25,
    overlapWide: 0.08,
    /** İçe kat et: bek ileri ve içe çıkar; geniş savunan rakibe karşı merkezde (genişlik puanı başına k). */
    underlapAdvance: 0.06,
    underlapInside: 0.12,
    underlapCentral: 0.14,
    /** Bindiren / içe kat eden takım top kaybedince arkada boşluk: rakibin kontra oranı ×(1+k). */
    overlapCounter: 0.5,
    underlapCounter: 0.3,
    /** Yerinde kal: bek geride kalır (x), orta ağırlığı ×; rakibin kontra oranı ÷(1+k), kanat hücumu ÷(1+k). */
    stayAdvance: -0.06,
    stayCross: 0.8,
    stayCover: 0.45,
    stayAttack: 0.06,
    // --- Hedef forvet ---
    /** Uzun top ağırlığı × (kaleci dahil); uzun topun hedef forvete gitme olasılığı; ortada hedef olma ağırlığı ×(1+k). */
    targetLong: 1.3,
    targetShare: 0.6,
    targetPick: 2,
    /**
     * Uzun top ve ortada hedef forvetin kafa gücü − onu karşılayan stoperinki (puan başına k);
     * tahmin edilebilirlik (k). 0.49.0: karşılayan, rakibin sahadaki havada en güçlü stoperidir
     * (`targetMarkerAerial`; stoper yoksa bölgenin savunma ortalaması). Önce bölge ortalamasıyla
     * kıyaslanıyordu: hedef forvet (takımın en iyi kafacısı) hep ~1,5–1,9 puan önde başlıyor,
     * 15 rakip tipinin 13'ünde kazandırıyordu (0.47.0, ortalama +0,05). Katsayılar değişmedi. Ölçüm:
     * kafası iyi forvetlerle +0,13, nötr −0,06, kafası iyi stoperlere −0,13 (3000 maç).
     */
    targetAerial: 0.15,
    targetPredictable: 0.3,
    // --- Çalım ---
    /** Serbest / az: çalım ağırlığı ×. */
    freeDribble: 1.6,
    lessDribble: 0.5,
    /** Az çalım: top pasla taşınır, pas arkadaşı hazırdır; pasın oranı ×(1+k) (0.60.0; önce yalnız zarardı). */
    lessPass: 0.08,
    /** Serbest: çalım başarısı ÷(1+k) taban, tekniğe (puan başına k) ve kanatta hız farkına (puan başına k) duyarlı. */
    freeCost: 0.06,
    freeSkill: 0.08,
    freePace: 0.06,
    /** Serbest: kaybedilen çalımdan sonra rakibin kontra oranı ×(1+k). */
    freeCounter: 0.4,
    // --- Pres yönü ---
    /** Zorlanan koridorun (içe: merkez, kanada: kanatlar) rakip pas ağırlığı ×. */
    forceShift: 1.6,
    /**
     * Zorlanan koridorda (bant 1–3) rakibin pas ve çalımı oradaki tekniğinin maçın çıkış tekniğine
     * göre farkına duyarlı (puan başına k; motor 0.52.0'da 0,1 → 0,5, fark artık mutlak 10'a değil
     * iki takımın ortalamasına göre); içe zorlamada merkezde tuzak ÷(1+k).
     */
    forceSkill: 0.5,
    forceTrap: 0.1,
    /**
     * Kanada zorla: kanat rakibe bırakılır, zorlanan koridorlarda (bant 1–3) rakibin pas ve çalımı
     * ×(1+k). TODO(design): motor 0.52.0'da seçildi (önce kanatta da tuzak vardı, yarı yarıya).
     */
    forceRoom: 0.15,
    // --- Savunma genişliği ---
    /** Dar / geniş: savunmanın genişliği (genişlik talimatı ölçeğinde) bu kadar daralır / açılır. */
    widthShift: 2,
    /**
     * Dar (motor 0.52.0): rakibin merkezden son üçte bire / ceza sahasına pası ve uzun topu ÷(1+k)
     * (`narrowShut`); kanattan pası, uzun topu ve ortası ×(1+k) (`narrowOpen`).
     * TODO(design): motor 0.52.0'da seçildi.
     */
    narrowShut: 0.4,
    narrowOpen: 0.25,
    // --- Ortaya karşı ---
    /** Ortayı engelle: rakip ortası ÷(1+k); kanatta çalım ×(1+k); beklerin kondisyon kaybı ×(1+k). */
    blockCross: 0.3,
    blockDribble: 0.15,
    blockDrain: 0.15,
    /** İçeri davet et: rakip orta ağırlığı ×; orta kafa gücü farkına duyarlı (puan başına k); merkez ÷(1+k). */
    inviteMore: 1.5,
    inviteAerial: 0.5,
    /** İçeri davet edilen rakip ortayı rahat yapar: orta ×(1+k). */
    inviteFree: 0.3,
    /**
     * 0.42.0: kafa duyarlılığı 0,15 → 0,5, merkez 0,05 → 0,3. Önce en iyi durumunda bile zarar
     * ettiriyordu (havada güçlü savunma −0,03).
     */
    inviteCentral: 0.3,
    // --- Kaleci dağıtımı ---
    /** Hızlı çıkar: kaleci topu alınca kontra olasılığı (taban) ve öne çıkmış rakibe göre (hat + anlayış puanı başına k). */
    fastCounter: 0.3,
    fastLine: 0.5,
    /** Hızlı çıkar: kalecinin pası ÷(1+k) (hatalı çıkış); saha oyuncularının kondisyon kaybı ×(1+k). */
    fastError: 0.08,
    fastDrain: 0.02,
    /** Yavaşlat: kaleci topu bekletir (saniye), pası ×(1+k). */
    slowSeconds: 6,
    slowSafe: 0.15,
    // --- Zaman geçir (yalnızca öndeyken) ---
    /** Ölü topta geçen ek süre (saniye) ve sarı kart olasılığı; şut ağırlığı ÷(1+k), ileri pas payı −. */
    wasteSeconds: 12,
    wasteCard: 0.02,
    wasteShot: 0.2,
    wasteForward: 0.04,
    // --- Çift markaj (iki oyuncu takip eder) ---
    /** Hedefin topu alma ağırlığı bu oranda azalır; pas, çalım ve top kontrolü ÷(1+k). */
    doubleReceive: 0.65,
    doubleSuccess: 0.5,
    /**
     * İki markajcının her birinin kendi bölgesindeki savunma ağırlığı ve hücuma katılımı bu oranda
     * azalır. Yakın markajdakinden (`tightVacate`) küçüktür: işi iki kişi paylaşır; ikisinin toplam
     * bıraktığı boşluk yine de tek markajcınınkinden büyüktür ("başka bir rakip boş kalır").
     */
    doubleVacate: 0.35,
    // --- Oyuncu talimatları ---
    /** İleri çık: x, şut ağırlığı ×, ileri pas payı; savunmadaki ağırlığı ×(1−k), arkasındaki boşluk (k). */
    forwardAdvance: 0.1,
    forwardShot: 1.35,
    forwardPush: 0.04,
    /**
     * 0.42.0: ilerleme 0,07 → 0,1, şut 1,25 → 1,35, boşluk 0,25 → 0,15; topla buluşma ve orta
     * eklendi. Önce hücumcu bekle de golcü orta sahayla da zarar ettiriyordu (−0,05).
     */
    forwardVacate: 0.15,
    /** İleri çıkan oyuncu son üçte birde (bant 3–4) topla daha çok buluşur: ağırlık ×. */
    forwardInvolve: 1.4,
    /** İleri çıkan oyuncunun orta ağırlığı ×. */
    forwardCross: 1.4,
    /** Yerinde kal: x, şut ağırlığı ×, ileri pas payı; savunmadaki ağırlığı ×(1+k). */
    holdAdvance: -0.08,
    holdShot: 1,
    holdPush: -0.06,
    /**
     * 0.42.0: koruma 0,35 → 0,15, ilerleme −0,05 → −0,08, ileri pas −0,02 → −0,06, şut 0,8 → 1.
     * Önce bedavaydı (orta sahada nötr rakibe +0,07); daha az şut bedel değil kazançtı.
     */
    holdCover: 0.15,
    /** Daha çok şut / pas: şut ağırlığı ×; daha çok pasta ileri pas payı ve çalım ×. */
    shootMore: 1.5,
    passMoreShot: 0.7,
    passMorePush: 0.03,
    passMoreDribble: 0.8,
    /** Daha çok pas: oyuncunun pası vizyonuna duyarlı (puan başına k). */
    passMoreSkill: 0.1,
    /**
     * Daha çok pas: oyuncunun hücum bandından ceza sahasına isabetli pası pozisyonu bir kademe
     * iyileştirir; olasılık vizyonun ortalamanın üstündeki her 5 puanı için bu kadar.
     * 0.47.0: önce daha çok pas yalnızca şutu azaltıyordu, pasörün becerisi sayılmıyordu (0.45.0:
     * pasör orta saha 0,00, forvetler −0,06). Ölçüm (2500 maç): pasör orta saha (+4 vizyon ve pas)
     * +0,09, pasör yıldız +0,06, sıradan orta saha 0,00, forvetler −0,01, golcü yıldız −0,04.
     * TODO(design): katsayılar Hamıbıra onayı bekler.
     */
    passMoreCreate: 0.8,
    /** Serbest dolaş: hücumda topu alma ağırlığı × (bant 2+), çalım ×, ileri pas payı; savunmada ×(1−k). */
    freeRoleInvolve: 1.35,
    freeRoleDribble: 1.15,
    freeRolePush: 0.04,
    freeRoleVacate: 0.35,
    /** Serbest dolaşan oyuncunun pası vizyonuna duyarlı (puan başına k). */
    freeRoleSkill: 0.1,
    /** Savunmadan çekilen oyuncunun bıraktığı boşluk (yerinde kalanınki koruma): bölgedeki payı × çekilme kadar, rakibin başarısı (puan başına k). */
    exposeGap: 0.6,
    // --- Rakip oyuncuya talimat ---
    /** Sert gir: hedefin top kontrolü ve çalımı ÷(1+k), soğukkanlılığına duyarlı (puan başına k). */
    hardWin: 0.35,
    hardComposure: 0.1,
    /** Sert gir: hedefe faul ×(1+k), kart ×(1+k), sakatlık ×(1+k). */
    hardFoul: 0.5,
    hardCard: 0.3,
    hardInjury: 0.5,
    /** Pres yap: hedefin pas ve top kontrolü ÷(1+k), kondisyon özelliğine duyarlı (puan başına k). */
    pressOn: 0.18,
    pressStamina: 0.05,
    /** Pres yap: hedefin kondisyon kaybı ×(1+k); presi yapan (en yakın oyuncu) ×(1+k). */
    pressTire: 0.15,
    pressDrain: 0.35,
  },

  /**
   * Formasyonda sayı üstünlüğü (`numbers.ts`, motor 0.44.0): saldıranın hedefi son üçte birdeyse
   * (bant ≥ `fromBand`) pas, çalım, orta ve uzun topun başarı oranı (hücumdaki adam yoğunluğu
   * oranı)^`attack` / (topun gerisindeki savunmacı oranı)^`defence` ile çarpılır (oranlar 4-4-2'ye
   * göre, ağırlıklar × taktik gücü). Hücum yoğunluğu bölge ortasına uzaklığın Gauss çekirdeğidir
   * (`spread`: saha boyunun payı, yanlara √2 kat geniş). Savunmada topla kale arasındaki oyuncular
   * sayılır: kenar yumuşaklığı `edge`, şeride yakınlık Gauss `lateral` genişliğinde (saha eninin
   * payı). TODO(design): sayılar öneridir (kalibrasyon: formasyon matrisi, motor 0.44.0).
   *
   * Motor 0.54.0: iki ağırlık yarıya indi (0,2 → 0,1 ve 1 → 0,5). 0.52.0'da beşli savunmalar
   * maç başı 1,12 gol yiyip formasyon tablosunun tepesindeydi, savunma oranı 1 olan 4-4-2 ile
   * 4-4-1-1 ve ince savunmalı 3-4-3 dibindeydi (formasyon ortalamaları 1,31–1,43, sapma 0,045).
   * Yarı ağırlıkla 1,33–1,44 (sapma 0,028); oran aynı kaldığı için hücum ile savunmanın payı
   * değişmedi.
   */
  numbers: {
    attack: 0.1,
    defence: 0.5,
    fromBand: 3,
    spread: 0.12,
    edge: 0.03,
    lateral: 0.2,
  },

  /**
   * Oyun anlayışının savunma tarafı: defansif takım geride daha kalabalıktır. Savunan takımın
   * anlayışı dengeden her puan defansif oldukça rakibin son üçte birdeki (bant 3–4) pas, çalım ve
   * orta başarı oranı 1 / (1 + k) ile çarpılır; hücumcu takım ise geride boşluk bırakır.
   */
  defence: {
    compactness: 0.11,
    /**
     * Hücumcu anlayışın hücum tarafı (0.43.0): topa sahip takımın anlayışı dengeden her hücumcu puan
     * için son üçte birdeki (bant 3–4) pas, çalım ve orta başarı oranı 1 + k ile çarpılır. Önce
     * hücumcu anlayış yalnızca şut ve çalım seçimini artırıyordu; hiçbir rakipte belirgin artı yoktu
     * (hücum 5 ort. −0,03), gerideyken hücuma çıkmak bile ±0'dı. Yalnızca hücumcu yönde işler.
     */
    support: 0.065,
    /**
     * Bölge savunmasının okuması (pas arası, şut baskısı, blok): savunan takımın kendi bakışından
     * banda göre `defendSkill` payı; kalanı `pressSkill`. Kendi yarı sahasında (bant 0–1) klasik
     * savunma, rakip yarı sahada (3–4) önde baskı, orta bantta yarı yarıya. Böylece forvetin
     * savunmaya katkısı müdahalesinden değil koşusundan gelir. Hamıbıra onayı (2026-12-09): öneri
     * (motor 0.35.0).
     */
    deepShare: [1, 1, 0.5, 0, 0] as PerBand,
    /**
     * Okumanın referans düzeyi, banda göre (savunan takımın kendi bakışı): maç başında iki takımın
     * okuma ortalaması bu değere çekilir, iki takıma aynı kayma uygulanır (maç seviyesi
     * kaymasının okumadaki karşılığı; takımlar arasındaki fark aynı kalır). Okuma savunma görevi
     * olanların özelliklerinden oluştuğu için düzeyi kadronun nasıl üretildiğine bağlıdır: yeni MY
     * tablosuyla üretilen kadrolarda kendi yarı sahasında 12,4 / 12,2, eski tabloyla üretilenlerde
     * 11,6 / 11,0. Pivota göre yazılmış formüller (pas arası, şut baskısı, blok, hücum yönü) her
     * kadroda aynı çalışsın diye düzey 0.34.2'deki ortalamaya sabitlenir. Sabitlenmeden önce yeni
     * kadrolarda hücum yönü seçenekleri dengi rakibe karşı maç başına 0,1–0,2 puan kaybettiriyordu
     * (0.34.2'de ~0). Ölçümle ayarlandı; Hamıbıra onayı (2026-12-09).
     */
    level: [11.25, 10.65, 10.9, 11.25, 11.25] as PerBand,
    /**
     * Savunma görevi: bölge savunmasının okumasında yuvanın mevkisine göre pay çarpanı (yakınlık
     * ağırlığıyla çarpılır). Savunmacılar ve ön libero tam, hücumcular düşük: orta sahada topa aynı
     * uzaklıktaki forvetin okuması stoperinki kadar sayılmaz. Yalnızca bu ortalamayı etkiler; kimin
     * araya girdiğini ya da top kaptığını (olaylar, maç puanı) değiştirmez. Hamıbıra onayı
     * (2026-12-09): öneri.
     */
    duty: {
      GK: 0,
      CB: 1,
      LB: 1,
      RB: 1,
      DM: 1,
      CM: 0.8,
      LM: 0.7,
      RM: 0.7,
      AM: 0.5,
      LW: 0.45,
      RW: 0.45,
      ST: 0.35,
    },
  },

  /**
   * Paket 2 senaryolarının zamanları, dakika (GAME_DESIGN › Paket 2 ayrıntıları): "son 15 dakika"
   * 75. dakikadan sonra berabereyken; "erken gol yiyince" ilk 20 dakikada yenen golle, 45. dakikaya
   * kadar.
   */
  scenarios: { lateFrom: 75, earlyGoalBefore: 20, earlyUntil: 45 },

  /**
   * Oyuncu değişikliği (GAME_DESIGN › Senaryo taktikleri). `max` shared `MAX_SUBSTITUTIONS` ile
   * aynı olmalı (test eder). Hamıbıra onayı (2026-12-09): sayılar GAME_DESIGN'da yok.
   */
  substitutions: {
    max: 5,
    /** Senaryo değişikliğinde dakika verilmezse en erken bu dakika. */
    scenarioMinute: 60,
    /** Otomatik yorgunluk değişikliği: bu dakikadan sonra, kondisyon bu değerin altındaysa. */
    fatigueMinute: 60,
    fatigueBelow: 72,
    /** Yorgunluk değişikliklerinde sakatlık için yedekte tutulan hak. */
    reserveForInjury: 1,
    /** Yorgunluk değişikliğinde yedeğin mevki cezası en çok bu kadar olur (aynı ya da yakın mevki). */
    fatigueMaxPenalty: 12,
    /**
     * Yorgunluk değişikliğinde yedek, çıkanın yorgunlukla düşmüş gücünden (1–100) en çok bu kadar
     * zayıf olabilir. Hamıbıra onayı (2026-12-09): öneri.
     */
    fatigueMaxDrop: 12,
  },

  /**
   * Oyuncu puanı (1–10, bir ondalık; `ratings.ts`). Taban + olaylar. Hedef: ortalama ~6,6, maçın
   * oyuncusu ~8, maçların ~%10–15'inde 9+ (büyük anlar mekaniği 9+'ı kullanır).
   * Hamıbıra onayı (2026-12-09): GAME_DESIGN'da formül yok. Onaylı plandaki ağırlıklarla başlandı;
   * sık olaylar (pas, araya girme, çalım, kurtarış) motorun olay hacmine göre küçültüldü ki dağılım
   * hedefte kalsın.
   *
   * Mevki dengesi (kullanıcı isteği, 2026-12-08): her mevkinin ortalaması birbirine yakın olmalı
   * (puan haftalık gelişimi ve ödülleri etkiler). Önce forvet 6,9, orta saha 6,7, kaleci 6,4,
   * savunma 6,3'tü; maçın oyuncusu %52 forvet, %6 savunmacıydı. Savunmacının işi olay listesinde az
   * görünür (pozisyon alma, alan kapatma olay değildir): top kapması ve gol yememesi daha değerli,
   * yediği gol daha hafif sayılır; kalecinin kurtarışı biraz daha değerlidir; isabetli şut ve
   * çalımın payı küçüldü.
   */
  ratings: {
    base: 5.9,
    minMinutes: 10,
    goal: 1,
    penaltyGoal: 0.6,
    assist: 0.6,
    keyPass: 0.1,
    shotOnTarget: 0.05,
    dribble: 0.04,
    cross: 0.05,
    /**
     * 0.50.0: yola çıkmış topu artık oraya en yakın duran aldığı için (`pickInterceptor`) top
     * kesmelerde savunmacının payı %34'ten %54'e çıktı, orta sahanınki %46'dan %31'e indi. Eski
     * ağırlıklarla (0,03 / 0,05) savunma ortalaması 6,58 → 6,79, orta saha 6,66 → 6,57 oluyordu;
     * bu değerlerle 6,65 / 6,63 (1200 maç, `ratings.test.ts` grupları).
     */
    defensiveAction: 0.035,
    /** Savunmacının (stoper, bek) top kapması, araya girmesi ve bloğu: gol engeller. */
    defensiveActionDefender: 0.04,
    /** Forvetin (santrfor, açık) top kapması: çoğu rakip savunmanın çıkıştaki pas hatasıdır. */
    defensiveActionForward: 0.02,
    passCompleted: 0.004,
    passFailed: -0.02,
    save: 0.22,
    concededKeeper: -0.3,
    concededDefender: -0.12,
    cleanSheetKeeper: 0.6,
    cleanSheetDefender: 0.45,
    cleanSheetMinutes: 60,
    yellow: -0.3,
    red: -1.5,
    ownGoal: -1,
    keeperError: -1,
    penaltyConceded: -0.5,
    win: 0.3,
    loss: -0.3,
    /**
     * Maçın tamamını oynamayan oyuncu (yedek, erken çıkan): oynamadığı sürenin payı kadar eklenir.
     * Tam maç oynayan ortalama bir oyuncunun sık olaylardan (pas, top kapma, çalım) topladığı
     * puandır; yoksa 25 dakika oynayan yedek tabanın az üstünde kalır (önce ortalama 6,1). Kırmızı
     * kartla çıkan oyuncuya eklenmez.
     */
    partialFill: 0.55,
  },

  /**
   * Gol zorluk puanı ağırlıkları (`difficulty.ts`). Hamıbıra onayı (2026-12-09): GAME_DESIGN
   * yalnızca etkenleri sayıyor.
   */
  difficulty: {
    lowXg: 45,
    distance: 20,
    angle: 15,
    perDribble: 5,
    maxDribbles: 3,
    penalty: 5,
    /** Vuruş tipi: rövaşata en zoru (GAME_DESIGN › Vuruş tipi). */
    kind: { volley: 15, bicycle: 35, header: 5, cornerHeader: 5, freeKick: 20 } as Partial<
      Record<
        "foot" | "header" | "volley" | "bicycle" | "freeKick" | "cornerHeader" | "penalty",
        number
      >
    >,
  },

  /** Günün formu: seviye başına (−2…+2) tüm özelliklere eklenen puan (GAME_DESIGN › Oyuncu durumu). */
  form: { perLevel: 0.5 },

  /**
   * Maç içi moral (GAME_DESIGN › Maç içi dinamikler): gol atınca yükselir, yiyince düşer, zamanla
   * dengeye döner. Takımlar arası moral farkı başarı oranlarını çarpanla etkiler
   * (`successOdds`): gol yiyen kaptansız takımda fark 0,45, oran çarpanı ~%7 (ev sahibi avantajı
   * kadar) ve dakikada %4 söner (yarısı ~17 dakikada). Kaptan düşüşü azaltır (`MODEL.captain`).
   *
   * Sayılar ölçümle seçildi (kullanıcı isteği, 2026-12-08; eşit takımlar): eski sayılarla (düşüş
   * 0,15, sönme %2, etki 0,06) oran çarpanı en çok %1,5'ti ve en iyi kaptanın değeri maç başına
   * +0,003 puandı (ölçülemez). Bu sayılarla en iyi kaptan (ortalama 20) kaptansıza göre maç
   * başına ~+0,03 puan; beraberlik ve gol ortalaması aynı kalır, ilk golü yiyen takımın
   * kaybetmeme oranı ~1 puan düşer.
   * Hamıbıra onayı (2026-12-09): önerilen sayılar.
   */
  morale: {
    goalFor: 0.1,
    goalAgainst: 0.35,
    /** Dakika başına dengeye dönüş oranı. */
    decayPerMinute: 0.04,
    max: 1,
    effect: 0.15,
  },

  /**
   * Kaptan (GAME_DESIGN › Vurucular ve kaptan): gol yiyince moral düşüşündeki azalma, kaptanın
   * soğukkanlılık ve karar verme ortalaması (görünen özellikler) `from` ve altındayken 0,
   * `full`'de `cfg.captainMaxRelief` (varsayılan 1: düşüş hiç olmaz); arası doğrusal.
   * Hamıbıra onayı (2026-12-09): önerilen sayılar.
   */
  captain: { from: 10, full: 20 },

  /**
   * Kişilik maçta (GAME_DESIGN › Kişilik maçta); ayarlanabilir sayılar `cfg.personality`'de.
   * Hamıbıra onayı (2026-12-09): önerilen sayılar.
   */
  personality: {
    /** Profesyonelin günün formu bundan kötü olamaz ("çok kötü" çıkarsa "kötü" sayılır). */
    professionalMinForm: -1,
    /** Medya düşkününde basın toplantısı moralinin çarpanı (±0,25 → ±0,5). */
    mediaMorale: 2,
    /** Tembel oyuncunun kondisyonu bu dakikadan sonra daha hızlı düşer. */
    lazyFromMinute: 75,
    /**
     * Tembel oyuncunun çalışkanlığı maçta bu kadar puan düşük sayılır (motor 0.34.0). Geç kondisyon
     * kaybı tek başına ölçülemiyordu (11 tembel oyuncuyla 3000 maçta fark 0). Hamıbıra onayı
     * (2026-12-09): öneri.
     */
    lazyWorkRate: 3,
  },

  /** Aksiyon süreleri (saniye). */
  /**
   * Kavga (GAME_DESIGN › Derbiler › Kavga). Kıvılcım kartla biten fauldür; maç başına olasılık
   * (`cfg.brawl.chance`) ortalama kıvılcım sayısına bölünür. Ölçüm (0.17.0, 600 maç): kartla
   * biten faul maç başına ~3,5 (derbide kart ×1,25 ile ~4,4: derbide kavga biraz daha sık).
   */
  brawl: {
    sparksPerMatch: 3.5,
    /** Kavganın süresi (sn): oyuncular olay yerine koşar, itişir, hakem ayırır. */
    duration: [20, 30] as readonly [number, number],
  },
  duration: {
    action: [2.5, 5] as readonly [number, number],
    tempo: 0.06,
    /** Ceza sahasına tutan pasın süresi, öbür pasların bu katı: alıcı topu bekletmeden vurur. */
    boxPass: 0.7,
    /**
     * Şut yerine koşu (`actions.ts` › `runIn`): oyuncunun hızı (m/s), topu düzeltmesi ve eklenecek en
     * çok süre (sn).
     */
    run: { speed: 6.5, settle: 1, max: 7 },
    longBallExtra: 1.5,
    /** İkinci top: kafayla uzaklaştırılan topun takım arkadaşına düşmesi (saniye). */
    secondBall: 1.5,
    foul: [15, 30] as readonly [number, number],
    goal: [30, 50] as readonly [number, number],
    miss: [6, 12] as readonly [number, number],
    corner: [15, 25] as readonly [number, number],
    /**
     * Taç: top çıktıktan sonra atılana kadar geçen ölü süre; bunun sonundaki `throwHold` saniye
     * top atanın elinde (`throwIn` olayından atışa; 3D'de taç hareketi). Topun havada kaldığı süre.
     */
    throwIn: [4, 8] as readonly [number, number],
    throwHold: 1.5,
    throwFlight: 1.5,
  },
} as const;

/**
 * Rollerin olasılıklara etkisi. GAME_DESIGN yalnızca klasik kanat (çizgiye iner, orta yapar) ve
 * ters ayaklı kanadı (içe kat eder, şut çeker) tanımlar; diğer roller için küçük eğilimler seçildi.
 * Hamıbıra onayı (2026-12-09): rol etkileri GAME_DESIGN'da tanımlı değil; değerler burada seçildi.
 */
export interface RoleBias {
  /** Aksiyon seçim ağırlığı çarpanları. */
  shot: number;
  dribble: number;
  cross: number;
  longBall: number;
  /** İleri pas olasılığına eklenen pay. */
  forward: number;
  /** Savunmada ikili mücadele gücü (rakibin çalım oranını böler). */
  tackle: number;
  /** Faul eğilimi (oran çarpanı). */
  foul: number;
  /** Hava toplarında hedef olma ağırlığı. */
  aerial: number;
  /** Hücumda konum kayması: ileri (x, saha boyunun oranı) ve kanattan içe (y). */
  advance: number;
  inside: number;
  /** "Yerinde kal" denen oyuncu: takımın hücuma katılımına uymaz (`identity.ts` › `commitment`). */
  holds?: boolean;
}

const N: RoleBias = {
  shot: 1,
  dribble: 1,
  cross: 1,
  longBall: 1,
  forward: 0,
  tackle: 1,
  foul: 1,
  aerial: 1,
  advance: 0,
  inside: 0,
};

/**
 * Rol eğilimleri. TODO(design): sayılar öneridir (ROADMAP › Faz 1 notu).
 *
 * Motor 0.55.0, rol dengesi (GAME_DESIGN › Rollerin dengesi): her mevkide bir rol her rakibe karşı
 * önde ya da geride kalıyordu (formasyonun varsayılan rollerine göre, 3–4 formasyon × 3 rakip,
 * hücre başına 1000 maç). Derin oyun kurucu +0,05 (çapa 0,00), fırsatçı golcü +0,04 (hedef
 * santrfor −0,01), oyun kurucu stoper +0,04 (stoper +0,01), kanat bek +0,02 (bek −0,01), oyun
 * kurucu +0,02 (box-to-box −0,02), klasik kanat ters ayaklıdan −0,03. Önde olanlara bedel, geride
 * olanlara güç verildi: derin oyun kurucu uzun top 1,3 → 1,15 ve ikili mücadelede zayıf (0,88);
 * çapanın ileri pası −0,04 → −0,02; fırsatçı golcü şut 1,25 → 1,12 ve havada zayıf (0,85); oyun
 * kurucu stoper ileri pas 0,06 → 0,05 ve ikili mücadelede zayıf (0,88); oyun kurucu ileri pas
 * 0,06 → 0,04; box-to-box ikili mücadelede 1,06; bek ikili mücadelede 1,08; klasik kanat şut
 * 0,8 → 0,9.
 */
export const ROLE_BIAS: Record<Role, RoleBias> = {
  goalkeeper: { ...N, longBall: 1.3 },
  sweeperKeeper: { ...N, longBall: 0.6 },
  centralDefender: { ...N, longBall: 1.2, aerial: 1.1 },
  ballPlayingDefender: { ...N, longBall: 1.1, forward: 0.05, dribble: 1.2, tackle: 0.88 },
  fullBack: { ...N, tackle: 1.08 },
  wingBack: { ...N, advance: 0.08, cross: 1.2, dribble: 1.1 },
  anchor: { ...N, advance: -0.04, forward: -0.02, tackle: 1.12 },
  deepPlaymaker: { ...N, advance: -0.02, forward: 0.06, longBall: 1.15, tackle: 0.88 },
  boxToBox: { ...N, advance: 0.05, shot: 1.15, tackle: 1.06 },
  playmaker: { ...N, forward: 0.04 },
  ballWinner: { ...N, tackle: 1.15, foul: 1.3 },
  advancedPlaymaker: { ...N, forward: 0.06, dribble: 1.1 },
  shadowStriker: { ...N, advance: 0.07, shot: 1.25 },
  classicWinger: { ...N, cross: 1.35, dribble: 1.1, shot: 0.9 },
  invertedWinger: { ...N, cross: 0.65, shot: 1.3, dribble: 1.15, inside: 0.1 },
  targetMan: { ...N, aerial: 1.4, dribble: 0.8 },
  poacher: { ...N, advance: 0.04, shot: 1.12, dribble: 0.85, aerial: 0.85 },
  falseNine: { ...N, advance: -0.08, forward: 0.06, shot: 0.85, dribble: 1.1 },
};
