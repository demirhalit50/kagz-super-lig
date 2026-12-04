import { z } from "zod";
import { IdSchema } from "./common";
import { CrestSchema } from "./crest";
import { CLUB_SLOGAN_MAX, MascotSchema } from "./mascot";
import { DivisionSchema } from "./divisions";
import { PlayerPublicSchema } from "./player";
import { ClubSponsorSchema } from "./sponsor";

const HexColorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/);

/**
 * Forma tipi (Halit kararı, 2026-12-02; GAME_DESIGN › Kulüp kurma). İki renkle çizilir: ana renk
 * zemin, ikinci renk desen. Alanı olmayan kulüp düz formalıdır. 2D maç ekranında oyuncular ana
 * renkte kalır.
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

export const ClubSchema = z
  .object({
    id: IdSchema,
    name: z.string().min(1),
    shortName: z.string().min(2).max(4),
    /** Kulübü yöneten kullanıcının görünen adı; bot kulüpte null. */
    ownerName: z.string().nullable(),
    isBot: z.boolean(),
    primaryColor: HexColorSchema,
    secondaryColor: HexColorSchema,
    /** Forma tipi; alan yoksa düz (`plain`). */
    kitPattern: KitPatternSchema.optional(),
    /** Kulüp arması (bkz. crest.ts); alan yoksa kısaltmalı renkli rozet. */
    crest: CrestSchema.optional(),
    /** Kulüp maskotu (bkz. mascot.ts); alan yoksa maskot yok. */
    mascot: MascotSchema.optional(),
    /** Kulübün sloganı (herkese görünür); alan yoksa slogan yok. */
    slogan: z.string().min(1).max(CLUB_SLOGAN_MAX).optional(),
    stadiumName: z.string(),
    /** Bu sezonun sponsoru (bkz. sponsor.ts); seçilmediyse ya da sezon yoksa alan yok. */
    sponsor: ClubSponsorSchema.optional(),
    /**
     * Yalnızca lige henüz katılmamış kulüpte: sezon ortasında oluşturulan bot takım bu sezondan
     * itibaren lige ve kupaya girer. Alan yoksa kulüp ligde oynuyor.
     */
    joinsSeason: z.number().int().min(1).optional(),
    /** İki lig oynanan sezonda kulübün ligi; tek ligde alan yok (bkz. `divisions.ts`). */
    division: DivisionSchema.optional(),
  })
  .strict();
export type Club = z.infer<typeof ClubSchema>;

export const ClubDetailSchema = z
  .object({
    club: ClubSchema,
    players: z.array(PlayerPublicSchema),
  })
  .strict();
export type ClubDetail = z.infer<typeof ClubDetailSchema>;

/**
 * Menajerin kendi kulübünü kurması (Halit kararı, 2026-12-02; GAME_DESIGN › Kulüp kurma). Kulübü
 * olmayan menajer (`role: player`, `clubId: null`) adı, kısaltmayı, stadyumu, iki rengi ve forma
 * tipini seçer; kadroyu sunucu normal üreticiyle, ilk 11 gücü ligdeki kulüplerin ilk 11
 * ortalamasına yakın olacak şekilde üretir. Hiç sezon başlamadıysa kulüp ilk sezona girer; sezon
 * sürüyorsa `joinsSeason` ile bir sonraki sezondan katılır (bot kulüp kuralı).
 *
 * Hatalar: 403 `guest_cannot_own_club` (misafir), 409 `user_has_club`, 409 `club_name_taken`
 * (ad ya da kısaltma başka kulüpte, büyük/küçük harf duyarsız), 409 `league_full`. İşlem kaydı:
 * `club.found`, hedef yeni kulüp id'si; `after`: `name`, `shortName`, `owner`,
 * `startingElevenAbility`, `joinsSeason` (varsa).
 */
export const CreateClubBodySchema = z
  .object({
    name: z.string().trim().min(2).max(40),
    shortName: z
      .string()
      .trim()
      .min(2)
      .max(4)
      .regex(/^[A-Za-zÇĞİÖŞÜçğıöşü]+$/),
    stadiumName: z.string().trim().min(2).max(40),
    primaryColor: HexColorSchema,
    secondaryColor: HexColorSchema,
    kitPattern: KitPatternSchema,
  })
  .strict();
export type CreateClubBody = z.infer<typeof CreateClubBodySchema>;

/**
 * Kulüp kimliği: ad, kısaltma, stadyum adı, iki renk ve forma tipi. Kuruluştan sonra değişmez;
 * yalnızca ara dönemde (admin ligi iptal etti, yeni sezon başlamadı; GAME_DESIGN › Ligi iptal et)
 * menajer istediği kadar değiştirir. Değişiklikte kurallar kuruluştakiyle aynı
 * (`UpdateClubIdentityBodySchema`); yanıt, eski kulüplerin verisi de geçsin diye `ClubSchema`dan.
 */
export const ClubIdentitySchema = ClubSchema.pick({
  name: true,
  shortName: true,
  stadiumName: true,
  primaryColor: true,
  secondaryColor: true,
})
  .extend({ kitPattern: KitPatternSchema })
  .strict();
export type ClubIdentity = z.infer<typeof ClubIdentitySchema>;

/** Kendi kulübünün kimliği ve şu an değiştirilip değiştirilemeyeceği (yalnızca ara dönemde). */
export const ClubIdentityStatusSchema = z
  .object({ identity: ClubIdentitySchema, canChange: z.boolean() })
  .strict();
export type ClubIdentityStatus = z.infer<typeof ClubIdentityStatusSchema>;

/** Değişecek alanlar (en az biri). */
export const UpdateClubIdentityBodySchema = CreateClubBodySchema.partial()
  .strict()
  .refine((c) => Object.keys(c).length > 0, "En az bir alan değişmeli");
export type UpdateClubIdentityBody = z.infer<typeof UpdateClubIdentityBodySchema>;

export const CreatedClubSchema = z
  .object({
    club: ClubSchema,
    /** Üretilen kadronun otomatik dizilimdeki ilk 11 ortalama MY'si (açık değer). */
    startingElevenAbility: z.number().min(1).max(100),
    playerCount: z.number().int().min(1),
  })
  .strict();
export type CreatedClub = z.infer<typeof CreatedClubSchema>;
