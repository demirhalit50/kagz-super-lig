import { z } from "zod";
import { IdSchema } from "./common";
import { LineupEntrySchema } from "./match";
import { FormationSchema, TacticSourceSchema } from "./tactic";

/**
 * Maç önü (kullanıcı isteği, 2026-12-08; GAME_DESIGN › Maç öncesi görünürlük). Yaklaşan bir maçın
 * iki takımının muhtemel dizilimi: formasyon ve ilk 11. Ligdeki herkes görür (kullanıcı kararı,
 * 2026-12-08); roller, talimatlar, senaryolar ve yedekler gizli kalır.
 *
 * - `source: "saved"`: kulübün kayıtlı taktiği (kadro değiştiyse maç günü işiyle aynı onarımla).
 * - `source: "auto"`: kayıtlı taktik yok ya da kullanılamıyor; maçta otomatik dizilim oynar.
 * - Dizilim maç saatindeki kadroya göredir (o saate kadar iyileşen oyuncu görünür, cezalı
 *   görünmez). Maç kilitlendiyse dondurulmuş girdideki kesin dizilim döner.
 * - Takım 11 kişi çıkaramıyorsa o taraf `null`.
 */
export const PreviewLineupSchema = z
  .object({
    formation: FormationSchema,
    starters: z.array(LineupEntrySchema).length(11),
    source: TacticSourceSchema,
    /** Maç kilitlendi: dizilim kesin (maçta oynayacak olanın aynısı). */
    final: z.boolean(),
  })
  .strict();
export type PreviewLineup = z.infer<typeof PreviewLineupSchema>;

export const MatchPreviewSchema = z
  .object({
    fixtureId: IdSchema,
    home: PreviewLineupSchema.nullable(),
    away: PreviewLineupSchema.nullable(),
  })
  .strict();
export type MatchPreview = z.infer<typeof MatchPreviewSchema>;
