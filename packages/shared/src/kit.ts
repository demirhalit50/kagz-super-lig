import { z } from "zod";

/**
 * Kulüp formaları (Halit kararı, 2026-12-04; GAME_DESIGN › Admin paneli ve güven › Forma
 * tasarımı). Her kulübün bir iç saha ve bir deplasman forması vardır: şablon (desen, kol rengi,
 * yaka, numara rengi) + isteğe bağlı görseller (ön ve arka yüz; vitrinde, ön yüz ayrıca taktik
 * ekranının ve maç önünün sahasında; maçta şablon çizilir).
 */

export const HexColorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/);

/**
 * Forma deseni (Halit kararı, 2026-12-02; GAME_DESIGN › Kulüp kurma). Zemin rengi üstüne desen
 * rengiyle çizilir. Kulüp kurarken seçilen desen ilk iç saha formasıdır.
 */
export const KIT_PATTERNS = [
  "plain",
  "verticalStripes",
  "horizontalStripes",
  "halves",
  "sash",
  "chestBand",
] as const;
export const KitPatternSchema = z.enum(KIT_PATTERNS);
export type KitPattern = z.infer<typeof KitPatternSchema>;
export const KIT_PATTERN_LABELS: Record<KitPattern, string> = {
  plain: "Düz",
  verticalStripes: "Dikey çizgili",
  horizontalStripes: "Yatay çizgili",
  halves: "İkiye bölünmüş",
  sash: "Çapraz şerit",
  chestBand: "Göğüs bandı",
};

export const KIT_COLLARS = ["round", "v", "polo"] as const;
export const KitCollarSchema = z.enum(KIT_COLLARS);
export type KitCollar = z.infer<typeof KitCollarSchema>;
export const KIT_COLLAR_LABELS: Record<KitCollar, string> = {
  round: "Yuvarlak",
  v: "V yaka",
  polo: "Polo",
};

export const KIT_KINDS = ["home", "away"] as const;
export const KitKindSchema = z.enum(KIT_KINDS);
export type KitKind = z.infer<typeof KitKindSchema>;
export const KIT_KIND_LABELS: Record<KitKind, string> = {
  home: "İç saha",
  away: "Deplasman",
};

/**
 * Yüklenen görselin formanın hangi yüzü olduğu (Hamıbıra, kullanıcı isteği 2026-12-07): ön yüz ve
 * arka yüz ayrı yüklenir ve ayrı kaldırılır. İsteklerde verilmezse ön yüz.
 */
export const KIT_IMAGE_SIDES = ["front", "back"] as const;
export const KitImageSideSchema = z.enum(KIT_IMAGE_SIDES);
export type KitImageSide = z.infer<typeof KitImageSideSchema>;
export const KIT_IMAGE_SIDE_LABELS: Record<KitImageSide, string> = {
  front: "Ön yüz",
  back: "Arka yüz",
};

/** Yüklenen forma görseli: armayla aynı biçim (kare, şeffaf arka planlı PNG). */
export const KIT_IMAGE_SIZE = 512;
export const KIT_IMAGE_MAX_BYTES = 300 * 1024;

/**
 * İki zemin rengi bu göz farkının (CIE76 ΔE, Lab) altındaysa "çok yakın" sayılır (Halit kararı,
 * 2026-12-04). Sunucuda `settings` › `kit.clashThreshold`; burada yalnızca varsayılanı.
 */
export const KIT_CLASH_THRESHOLD_DEFAULT = 30;

/** Görünen (çözülmüş) forma: bütün renkler dolu. Maçta ve vitrinde bu çizilir. */
export const KitDesignSchema = z
  .object({
    pattern: KitPatternSchema,
    /** Zemin rengi; 2D maç ekranında oyuncular bu renkte çizilir. */
    base: HexColorSchema,
    patternColor: HexColorSchema,
    sleeveColor: HexColorSchema,
    collar: KitCollarSchema,
    numberColor: HexColorSchema,
    /**
     * Yüklenen ön yüz görseli (vitrin; taktik ekranı ve maç önü sahasında oyuncular da bununla
     * çizilir). Sunucunun verdiği PNG adresi; önbellek için sürüm içerir
     * (ör. `/api/clubs/<id>/kits/home.png?v=3`). Alan yoksa görsel yok.
     */
    imageUrl: z.string().min(1).optional(),
    /** Yüklenen arka yüz görseli (yalnızca vitrin; ör. `/api/clubs/<id>/kits/home-back.png?v=4`). */
    backImageUrl: z.string().min(1).optional(),
  })
  .strict();
export type KitDesign = z.infer<typeof KitDesignSchema>;

export const ClubKitsSchema = z.object({ home: KitDesignSchema, away: KitDesignSchema }).strict();
export type ClubKits = z.infer<typeof ClubKitsSchema>;

/** İç saha şablonu: zemin kulübün ana rengi, desen ikinci rengi (kulüp renkleri sabit). */
export const HomeKitTemplateSchema = z
  .object({
    pattern: KitPatternSchema,
    sleeveColor: HexColorSchema,
    collar: KitCollarSchema,
    numberColor: HexColorSchema,
  })
  .strict();
export type HomeKitTemplate = z.infer<typeof HomeKitTemplateSchema>;

/** Deplasman şablonu: zemin ve desen rengi serbest. */
export const AwayKitTemplateSchema = HomeKitTemplateSchema.extend({
  base: HexColorSchema,
  patternColor: HexColorSchema,
}).strict();
export type AwayKitTemplate = z.infer<typeof AwayKitTemplateSchema>;

/**
 * İki formanın şablonu birlikte kaydedilir (görseller ayrı uçla). Deplasman zemini iç saha
 * zeminine (kulübün ana rengi) `kit.clashThreshold`tan yakınsa 400 `kit_too_close`.
 */
export const SetClubKitsBodySchema = z
  .object({ home: HomeKitTemplateSchema, away: AwayKitTemplateSchema })
  .strict();
export type SetClubKitsBody = z.infer<typeof SetClubKitsBodySchema>;

/**
 * Forma görseli yükleme gövdesi: PNG dosyasının base64 hali (önek yok) ve formanın yüzü (`side`;
 * verilmezse ön yüz). Sunucu PNG imzasını, 512×512 ölçüyü ve 300 KB sınırını doğrular; aksi 400
 * `bad_kit_image`.
 */
export const SetKitImageBodySchema = z
  .object({
    pngBase64: z
      .string()
      .min(1)
      .max(Math.ceil((KIT_IMAGE_MAX_BYTES * 4) / 3) + 4),
    side: KitImageSideSchema.optional(),
  })
  .strict();
export type SetKitImageBody = z.infer<typeof SetKitImageBodySchema>;

/** Forma görselini kaldırma sorgusu: hangi yüz (`?side=back`; verilmezse ön yüz). */
export const RemoveKitImageQuerySchema = z.object({ side: KitImageSideSchema.optional() }).strict();
export type RemoveKitImageQuery = z.infer<typeof RemoveKitImageQuerySchema>;

/** Kaydın görsel alanı: ön yüz `imageUrl`, arka yüz `backImageUrl`. */
export const kitImageField = (side: KitImageSide) =>
  side === "back" ? ("backImageUrl" as const) : ("imageUrl" as const);

/**
 * Menajerin forma durumu. Şablonlar (iki forma birlikte) sezonda bir kez değişir; ilk tasarım ve
 * admin görseli kaldırdıktan sonraki değişiklik hakkı harcamaz, ara dönemde sınır yoktur. Görsel
 * yüklemek ya da kaldırmak hak harcamaz (Halit kararı, 2026-12-04). `canChange` false ise
 * `nextChangeSeason` şablonların hangi sezon değişebileceğini söyler. Tasarlanmamış kulüpte
 * `kits` varsayılanlardır (`defaultClubKits`).
 */
export const KitStatusSchema = z
  .object({
    kits: ClubKitsSchema,
    canChange: z.boolean(),
    nextChangeSeason: z.number().int().min(1).nullable(),
  })
  .strict();
export type KitStatus = z.infer<typeof KitStatusSchema>;

// ---------------------------------------------------------------------------
// Renk yakınlığı ve maçta giyilen forma (sunucu ve web aynı kuralı kullanır)
// ---------------------------------------------------------------------------

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function hexToLab(hex: string): [number, number, number] {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const [r, g, b] = hexToRgb(hex).map(lin) as [number, number, number];
  // sRGB → XYZ (D65), beyaz noktaya bölünmüş.
  const x = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047;
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883;
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(x);
  const fy = f(y);
  const fz = f(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

/** İki rengin göz farkı (CIE76 ΔE): 0 aynı renk, ~2 zor fark edilir, 100'e yakın siyah–beyaz. */
export function colorDistance(a: string, b: string): number {
  const p = hexToLab(a);
  const q = hexToLab(b);
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}

/** İki renk "çok yakın" mı (`kit.clashThreshold`). */
export function colorsClash(a: string, b: string, threshold = KIT_CLASH_THRESHOLD_DEFAULT) {
  return colorDistance(a, b) < threshold;
}

/** Açık renk mi (göreli parlaklık). */
export function isLightColor(hex: string): boolean {
  const [r, g, b] = hexToRgb(hex);
  return 0.299 * r + 0.587 * g + 0.114 * b > 160;
}

/** Zemin üstünde okunur numara rengi: açık zeminde siyah, koyu zeminde beyaz. */
export function contrastColor(hex: string): string {
  return isLightColor(hex) ? "#111827" : "#FFFFFF";
}

/** Deplasman zemini varsayılanı: beyaz; iç saha zemini açıksa koyu lacivert. */
export const AWAY_KIT_WHITE = "#FFFFFF";
export const AWAY_KIT_NAVY = "#1B2A4A";

type KitClub = {
  primaryColor: string;
  secondaryColor: string;
  kitPattern?: KitPattern;
  kits?: ClubKits;
};

/**
 * Tasarlanmamış kulübün formaları (Halit kararı, 2026-12-04). İç saha: kurulan desen, kol ana
 * renk, yuvarlak yaka, numara ikinci renk. Deplasman: beyaz düz (iç saha açıksa lacivert), kol
 * zeminle aynı, yuvarlak yaka, numara zemine zıt.
 */
export function defaultClubKits(club: Omit<KitClub, "kits">): ClubKits {
  const awayBase = isLightColor(club.primaryColor) ? AWAY_KIT_NAVY : AWAY_KIT_WHITE;
  return {
    home: {
      pattern: club.kitPattern ?? "plain",
      base: club.primaryColor,
      patternColor: club.secondaryColor,
      sleeveColor: club.primaryColor,
      collar: "round",
      numberColor: club.secondaryColor,
    },
    away: {
      pattern: "plain",
      base: awayBase,
      patternColor: awayBase,
      sleeveColor: awayBase,
      collar: "round",
      numberColor: contrastColor(awayBase),
    },
  };
}

/** Kulübün formaları: sunucu gönderdiyse onlar, yoksa varsayılanlar. */
export function clubKits(club: KitClub): ClubKits {
  return club.kits ?? defaultClubKits(club);
}

/**
 * Maçta giyilen formalar (GAME_DESIGN › Forma tasarımı › Maçta hangi forma). Ev sahibi iç saha
 * formasını giyer; deplasman takımı da, ancak iki iç saha zemini çok yakınsa deplasman formasını
 * giyer.
 */
export function matchKits(
  home: ClubKits,
  away: ClubKits,
  threshold = KIT_CLASH_THRESHOLD_DEFAULT,
): { home: KitDesign; away: KitDesign } {
  const clash = colorsClash(home.home.base, away.home.base, threshold);
  return { home: home.home, away: clash ? away.away : away.home };
}

/**
 * Claude / ChatGPT gibi bir araca verilecek hazır istem (kulüp adı ve formanın renkleri eklenir).
 * Arka yüz isteminde forma arkadan çizdirilir (sırtta numara olabilir, oyuncu adı yazılmaz).
 */
export function kitPrompt(
  club: { name: string },
  kind: KitKind,
  kit: KitDesign,
  side: KitImageSide = "front",
): string {
  const back = side === "back";
  return [
    `"${club.name}" adlı uydurma bir futbol kulübü için ${kind === "home" ? "iç saha" : "deplasman"} forması${back ? "nın arka yüzünü" : ""} tasarla.`,
    `Zemin rengi ${kit.base}, desen rengi ${kit.patternColor}, kollar ${kit.sleeveColor}, numara ${kit.numberColor}; en fazla 3–4 renk.`,
    `Çıktı: ${KIT_IMAGE_SIZE}×${KIT_IMAGE_SIZE} piksel, kare, şeffaf arka planlı PNG; forma ${back ? "arkadan (sırt tarafı)" : "önden"}, kareyi ortalı doldursun.`,
    ...(back
      ? ["Ön yüzle aynı formanın arkası olsun; sırtta numara olabilir, oyuncu adı yazma."]
      : []),
    "Sade, düz renkli (gradient yok), mankensiz ve oyuncusuz yalnızca forma olsun.",
    "Gerçek bir kulübün ya da markanın formasına benzemesin; logo ve sponsor yazısı kullanma.",
  ].join("\n");
}
