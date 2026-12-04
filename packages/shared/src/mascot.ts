import { z } from "zod";

/**
 * Kulüp maskotu ve sloganı (Halit kararı, 2026-12-04; GAME_DESIGN › Kulüp maskotu ve sloganı).
 * Maskot arma gibidir: menajer hazır listeden bir hayvan seçer (kulübün renkleriyle çizilir) ya da
 * dışarıda tasarlattığı PNG'yi yükler. Maskota isteğe bağlı bir ad verilebilir. Alanı olmayan
 * kulübün maskotu yoktur.
 */
export const MASCOT_ANIMALS = [
  "wolf",
  "lion",
  "eagle",
  "bull",
  "bear",
  "fox",
  "tiger",
  "horse",
  "shark",
  "owl",
  "dragon",
  "goat",
  "rooster",
  "snake",
  "cat",
  "dog",
] as const;
export const MascotAnimalSchema = z.enum(MASCOT_ANIMALS);
export type MascotAnimal = z.infer<typeof MascotAnimalSchema>;
export const MASCOT_ANIMAL_LABELS: Record<MascotAnimal, string> = {
  wolf: "Kurt",
  lion: "Aslan",
  eagle: "Kartal",
  bull: "Boğa",
  bear: "Ayı",
  fox: "Tilki",
  tiger: "Kaplan",
  horse: "At",
  shark: "Köpek balığı",
  owl: "Baykuş",
  dragon: "Ejderha",
  goat: "Keçi",
  rooster: "Horoz",
  snake: "Yılan",
  cat: "Kedi",
  dog: "Köpek",
};
/** Şablon maskotun çizimi: hayvanın emojisi, kulübün renklerinden bir rozetin içinde. */
export const MASCOT_ANIMAL_EMOJI: Record<MascotAnimal, string> = {
  wolf: "🐺",
  lion: "🦁",
  eagle: "🦅",
  bull: "🐂",
  bear: "🐻",
  fox: "🦊",
  tiger: "🐯",
  horse: "🐎",
  shark: "🦈",
  owl: "🦉",
  dragon: "🐉",
  goat: "🐐",
  rooster: "🐓",
  snake: "🐍",
  cat: "🐱",
  dog: "🐶",
};

/** Yüklenen maskot: armayla aynı biçim (kare, şeffaf arka planlı PNG). */
export const MASCOT_IMAGE_SIZE = 512;
export const MASCOT_IMAGE_MAX_BYTES = 300 * 1024;
export const MASCOT_NAME_MAX = 20;
export const CLUB_SLOGAN_MAX = 60;

const MascotNameSchema = z.string().trim().min(1).max(MASCOT_NAME_MAX);

export const MascotTemplateSchema = z
  .object({
    kind: z.literal("template"),
    animal: MascotAnimalSchema,
    name: MascotNameSchema.optional(),
  })
  .strict();
export type MascotTemplate = z.infer<typeof MascotTemplateSchema>;

/**
 * Kulübün görünen maskotu. `image` için `url` sunucunun verdiği PNG adresidir (önbellek için
 * sürüm içerir, ör. `/api/clubs/<id>/mascot.png?v=3`).
 */
export const MascotSchema = z.discriminatedUnion("kind", [
  MascotTemplateSchema,
  z
    .object({ kind: z.literal("image"), url: z.string().min(1), name: MascotNameSchema.optional() })
    .strict(),
]);
export type Mascot = z.infer<typeof MascotSchema>;

/**
 * Maskot değiştirme gövdesi. `image`: PNG dosyasının base64 hali (önek yok). Sunucu PNG imzasını,
 * 512×512 ölçüyü ve 300 KB sınırını doğrular; aksi 400 `bad_mascot_image`.
 */
export const SetClubMascotBodySchema = z.discriminatedUnion("kind", [
  MascotTemplateSchema,
  z
    .object({
      kind: z.literal("image"),
      pngBase64: z
        .string()
        .min(1)
        .max(Math.ceil((MASCOT_IMAGE_MAX_BYTES * 4) / 3) + 4),
      name: MascotNameSchema.optional(),
    })
    .strict(),
]);
export type SetClubMascotBody = z.infer<typeof SetClubMascotBodySchema>;

/**
 * Menajerin maskot durumu. Maskot (arma gibi) sezonda bir kez değişir; ilk seçim ve admin
 * kaldırdıktan sonraki seçim bu hakkı harcamaz.
 */
export const MascotStatusSchema = z
  .object({
    mascot: MascotSchema.nullable(),
    canChange: z.boolean(),
    nextChangeSeason: z.number().int().min(1).nullable(),
  })
  .strict();
export type MascotStatus = z.infer<typeof MascotStatusSchema>;

/** Slogan: herkese görünür, istendiği an değişir; boş metin sloganı kaldırır. */
export const SetClubSloganBodySchema = z
  .object({ slogan: z.string().trim().max(CLUB_SLOGAN_MAX) })
  .strict();
export type SetClubSloganBody = z.infer<typeof SetClubSloganBodySchema>;

export const ClubSloganSchema = z.object({ slogan: z.string().nullable() }).strict();
export type ClubSlogan = z.infer<typeof ClubSloganSchema>;

/** Claude / ChatGPT gibi bir araca verilecek hazır istem (kulüp adı ve renkler eklenir). */
export function mascotPrompt(club: {
  name: string;
  primaryColor: string;
  secondaryColor: string;
}): string {
  return [
    `"${club.name}" adlı uydurma bir futbol kulübü için sevimli bir maskot karakteri tasarla.`,
    `Renkler: ana renk ${club.primaryColor}, ikinci renk ${club.secondaryColor}; kulübün formasını giyebilir.`,
    `Çıktı: ${MASCOT_IMAGE_SIZE}×${MASCOT_IMAGE_SIZE} piksel, kare, şeffaf arka planlı PNG; karakter kareyi ortalı doldursun.`,
    "Çizgi film tarzı, sade ve küçük boyutta (48 px) da tanınabilir olsun.",
    "Gerçek bir kulübün, markanın ya da bilinen bir çizgi film karakterinin maskotuna benzemesin; yazı kullanma.",
  ].join("\n");
}
