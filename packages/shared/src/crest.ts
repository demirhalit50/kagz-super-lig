import { z } from "zod";

/**
 * Kulüp arması (Halit kararı, 2026-12-02; GAME_DESIGN › Kulüp arması). Menajer ya hazır
 * şablondan (şekil + sembol, renkler kulübün renkleri) seçer ya da dışarıda tasarlattığı PNG'yi
 * yükler. Alanı olmayan kulüp kısaltmalı renkli rozetle görünür.
 */
export const CREST_SHAPES = ["shield", "round", "hexagon", "diamond", "pennant"] as const;
export const CrestShapeSchema = z.enum(CREST_SHAPES);
export type CrestShape = z.infer<typeof CrestShapeSchema>;
export const CREST_SHAPE_LABELS: Record<CrestShape, string> = {
  shield: "Kalkan",
  round: "Yuvarlak",
  hexagon: "Altıgen",
  diamond: "Baklava",
  pennant: "Flama",
};

export const CREST_SYMBOLS = [
  "ball",
  "star",
  "crown",
  "bolt",
  "wave",
  "mountain",
  "flame",
  "initials",
] as const;
export const CrestSymbolSchema = z.enum(CREST_SYMBOLS);
export type CrestSymbol = z.infer<typeof CrestSymbolSchema>;
export const CREST_SYMBOL_LABELS: Record<CrestSymbol, string> = {
  ball: "Top",
  star: "Yıldız",
  crown: "Taç",
  bolt: "Şimşek",
  wave: "Dalga",
  mountain: "Dağ",
  flame: "Alev",
  initials: "Kısaltma",
};

/** Yüklenen arma: kare, şeffaf arka planlı PNG. */
export const CREST_IMAGE_SIZE = 512;
export const CREST_IMAGE_MAX_BYTES = 300 * 1024;

export const CrestTemplateSchema = z
  .object({ kind: z.literal("template"), shape: CrestShapeSchema, symbol: CrestSymbolSchema })
  .strict();
export type CrestTemplate = z.infer<typeof CrestTemplateSchema>;

/**
 * Kulübün görünen arması. `image` için `url` sunucunun verdiği PNG adresidir (önbellek için
 * sürüm içerebilir, ör. `/api/clubs/<id>/crest.png?v=3`).
 */
export const CrestSchema = z.discriminatedUnion("kind", [
  CrestTemplateSchema,
  z.object({ kind: z.literal("image"), url: z.string().min(1) }).strict(),
]);
export type Crest = z.infer<typeof CrestSchema>;

/**
 * Arma değiştirme gövdesi. `image`: PNG dosyasının base64 hali (önek yok). Sunucu PNG imzasını,
 * 512×512 ölçüyü ve 300 KB sınırını doğrular; aksi 400 `bad_crest_image`.
 */
export const SetClubCrestBodySchema = z.discriminatedUnion("kind", [
  CrestTemplateSchema,
  z
    .object({
      kind: z.literal("image"),
      pngBase64: z
        .string()
        .min(1)
        .max(Math.ceil((CREST_IMAGE_MAX_BYTES * 4) / 3) + 4),
    })
    .strict(),
]);
export type SetClubCrestBody = z.infer<typeof SetClubCrestBodySchema>;

/**
 * Menajerin arma durumu. Arma sezonda bir kez değişir; ilk seçim ve admin kaldırdıktan sonraki
 * seçim bu hakkı harcamaz. `canChange` false ise `nextChangeSeason` hangi sezon değişebileceğini
 * söyler.
 */
export const CrestStatusSchema = z
  .object({
    crest: CrestSchema.nullable(),
    canChange: z.boolean(),
    nextChangeSeason: z.number().int().min(1).nullable(),
  })
  .strict();
export type CrestStatus = z.infer<typeof CrestStatusSchema>;

/** Claude / ChatGPT gibi bir araca verilecek hazır istem (kulüp adı ve renkler eklenir). */
export function crestPrompt(club: {
  name: string;
  primaryColor: string;
  secondaryColor: string;
}): string {
  return [
    `"${club.name}" adlı uydurma bir futbol kulübü için arma (logo) tasarla.`,
    `Renkler: ana renk ${club.primaryColor}, ikinci renk ${club.secondaryColor}; en fazla 3 renk.`,
    `Çıktı: ${CREST_IMAGE_SIZE}×${CREST_IMAGE_SIZE} piksel, kare, şeffaf arka planlı PNG; arma kareyi ortalı doldursun.`,
    "Sade, düz renkli (gradient yok), küçük boyutta (32 px) da okunabilir olsun.",
    "Gerçek bir kulübün, ligin ya da markanın armasına benzemesin; yazı kullanacaksan yalnızca kulübün kısaltması olsun.",
  ].join("\n");
}
