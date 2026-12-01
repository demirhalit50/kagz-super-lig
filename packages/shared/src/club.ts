import { z } from "zod";
import { IdSchema } from "./common";
import { DivisionSchema } from "./divisions";
import { PlayerPublicSchema } from "./player";

const HexColorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/);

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
    stadiumName: z.string(),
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
