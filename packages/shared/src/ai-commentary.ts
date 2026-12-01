import { z } from "zod";
import { IdSchema } from "./common";

/**
 * Maç ekranında yapay zeka spiker anlatımı (GAME_DESIGN › Yapay zeka spiker). Motorun olay listesi
 * maç günü sonunda dil modeline gönderilir; her satır bir olaya (`MatchEvent.seq`) bağlıdır ve
 * maç ekranında o olay gerçekleşince akışa düşer.
 *
 * Halit kararları (öneri, 2026-12-01):
 * - Anlatım maç günü sonunda toplu üretildiği için **canlı maçta yoktur** (`status: "pending"`,
 *   satır yok): sonucu önceden sızdırmaz. Canlıda kural tabanlı kısa anlatım sürer; tekrarda
 *   yapay zeka anlatımı gelir.
 * - Tekrarda kullanıcı "Spiker" ile "Kısa" anlatım arasında geçiş yapabilir. Yapay zeka satırı
 *   olmayan olaylarda kısa anlatım gösterilir.
 * - Üretim başarısız olduysa ya da spiker kapalıysa `status: "unavailable"`.
 */

export const CommentaryLineSchema = z
  .object({
    /** Bağlı olduğu olay (`MatchEvent.seq`). Bir olaya en fazla bir satır. */
    seq: z.number().int().min(0),
    text: z.string().min(1).max(500),
  })
  .strict();
export type CommentaryLine = z.infer<typeof CommentaryLineSchema>;

export const MatchCommentarySchema = z
  .object({
    fixtureId: IdSchema,
    status: z.enum(["ready", "pending", "unavailable"]),
    /** Spikerin görünen adı (ör. "Spiker Rıza"); hazır değilse null. */
    author: z.string().min(1).nullable(),
    lines: z.array(CommentaryLineSchema),
  })
  .strict()
  .refine((c) => new Set(c.lines.map((l) => l.seq)).size === c.lines.length, {
    message: "Bir olaya en fazla bir satır",
  })
  .refine((c) => c.status === "ready" || c.lines.length === 0, {
    message: "Hazır olmayan anlatımda satır olmaz",
  });
export type MatchCommentary = z.infer<typeof MatchCommentarySchema>;
