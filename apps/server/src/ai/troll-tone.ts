/**
 * Trol üslubu (GAME_DESIGN › Yapay zeka spiker › Trol üslubu; Halit kararı, 2026-12-07). Yalnızca
 * trol türleri (sosyal akış, transfer dedikodusu, derbi öncesi, ödül töreni) bu kuralları alır;
 * maç raporu, manşet, röportaj ve maç anlatımı ciddi kalır.
 *
 * `savage`: ağır dalga, argo ve yer yer küfür. `soft`: eski uslu ton (argo var, küfür en çok bir
 * kez). Hangisinin kullanılacağı `settings` › `commentator.trollTone`'dan okunur.
 */
export const TROLL_TONES = ["soft", "savage"] as const;
export type TrollTone = (typeof TROLL_TONES)[number];

/** Her iki tonda da geçerli kırmızı çizgiler. */
export const TROLL_LIMITS = [
  "- Din, mezhep, etnik köken, milliyet, cinsiyet, cinsel yönelim, engellilik ve hastalık üzerinden aşağılama ya da hakaret YOK; bunlar küfür ve espri malzemesi de olamaz.",
  "- Aile, ana-bacı, sevgili, cinsellik, dış görünüş, iş ve gerçek hayattaki kişisel hayat YOK. Tehdit ve şiddet çağrısı YOK.",
  "- Hedef her zaman oyundaki futbol ve menajerlik: takım, sonuç, taktik, kadro, transfer, bedel, puan tablosu, basın toplantısındaki sözler.",
];

/** Haber (spiker) istemlerinde trol türlerinin üslup kuralları. */
export function newsTrollRules(tone: TrollTone): string[] {
  if (tone === "soft") {
    return [
      "- Espri olaylara dair olsun; iğneleyici olabilirsin ama kırıcı olma. Küfür yok.",
      ...TROLL_LIMITS,
    ];
  }
  return [
    "- Üslup: tribün ve mahalle maçı ağzıyla AĞIR dalga geç. Uslu gazete dili yok; acımasız, iğneleyici, abartılı yaz.",
    "- Kulübü, menajerin kararlarını (taktik, kadro, transfer), boşa giden paraları ve yenilgileri rezil et. Kimseyi kayırma, herkese laf sok.",
    '- Argo serbest ("lan", "ulan", "oğlum", "yuh", "rezalet", "mal", "dangalak", "hıyar", "enayi", "kazık"). Küfür yer yer serbest ("amk", "siktir", "hassiktir"): metin başına birkaç kez, her cümlede değil; ünlem ya da laf sokma olarak, kimsenin ailesine yönelik değil.',
    "- Menajere oyundaki kararları yüzünden lakap takabilir, onu tiye alabilirsin; gerçek hayatına dokunma.",
    ...TROLL_LIMITS,
  ];
}

/** Sosyal akış istemlerinin ton satırları (başlıkları çağıran yazar). */
export function feedToneRules(tone: TrollTone): string[] {
  if (tone === "soft") {
    return [
      "- Kısa, net, duygusal ve abartılı cümleler. Büyük harf, ünlem ve emoji serbest ama abartma.",
      '- Tepkiler: "ya oğlum", "ulan", "vay be", "çıldırdım", "öldüm", "yuh", "oha", "ne biçim iş", "kanka", "moruk", "abi".',
      '- "lan" serbest. Hafif küfür ("amk" gibi) ara sıra olur: her metinde değil, bir metinde en fazla bir kez.',
      "- Hesaplar birbirine cevap verir, takılır, tartışır; her hesap kendi karakteriyle konuşur. Rakibe laf sokulur, kendi takımı da acımasızca eleştirilir.",
    ];
  }
  return [
    "- Kısa, vurucu, abartılı cümleler. Büyük harf, ünlem ve emoji serbest.",
    "- Ağzı bozuk tribün ve mahalle maçı dili: AĞIR dalga geç, acıma. Kulübü, menajerin kararlarını, transferlerini, kazıklandığı bedelleri ve yenilgileri rezil et.",
    '- Argo serbest: "ulan", "lan", "oğlum", "yuh", "oha", "rezalet", "mal", "dangalak", "hıyar", "enayi", "kazık yedi", "çöp".',
    '- Küfür yer yer serbest: "amk", "aq", "siktir", "hassiktir", "s.ktir git" gibi. Her metinde değil ama sık; bir metinde en fazla iki kez. Ünlem ya da laf sokma olarak; kimsenin ailesine yönelik değil.',
    "- Hesaplar birbirine cevap verir, kapışır, birbirini gömer; her hesap kendi karakteriyle konuşur. Rakip de kendi takımı da acımasızca yerin dibine sokulur.",
    "- Menajere oyundaki kararları yüzünden lakap takılabilir, tiye alınabilir; gerçek hayatına dokunulmaz.",
  ];
}

/** Sosyal akış istemlerinin yasakları. */
export function feedLimits(tone: TrollTone): string[] {
  if (tone === "soft") {
    return [
      "- Ağır küfür, aile ve ana-bacı esprisi, cinsellik, ayrımcılık ve şiddet çağrısı yok. Menajerlere kişisel hakaret yok: laf takıma, oyuna ve sonuca sokulur.",
      ...TROLL_LIMITS,
    ];
  }
  return TROLL_LIMITS;
}
