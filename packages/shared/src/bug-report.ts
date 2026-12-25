import { z } from "zod";
import { IdSchema, IsoDateTimeSchema } from "./common";

/**
 * Maç ekranındaki "Hata bildir" düğmesi (Burak, 2026-12-25): izleyen gördüğü hataya dokunur, maç ve
 * dakika kendiliğinden eklenir. Yalnızca adminler okur.
 */
export const BUG_KINDS = ["ball", "player", "rule", "sound", "slow", "other"] as const;
export const BugKindSchema = z.enum(BUG_KINDS);
export type BugKind = z.infer<typeof BugKindSchema>;

export const BUG_NOTE_MAX = 300;
/** Bir kişinin bir günde gönderebileceği bildirim. */
export const BUG_REPORTS_PER_DAY = 30;

export const CreateBugReportBodySchema = z
  .object({
    /** Lig, kupa ya da hazırlık maçı. */
    fixtureId: IdSchema,
    /** Hatanın görüldüğü maç saniyesi (tekrarda o anı açar). */
    second: z.number().min(0).max(20_000),
    kind: BugKindSchema,
    note: z.string().trim().max(BUG_NOTE_MAX).default(""),
    /** Sahanın görünümü. */
    view: z.enum(["3d", "2d"]),
  })
  .strict();

export const BugReportSchema = z
  .object({
    id: IdSchema,
    fixtureId: IdSchema,
    second: z.number(),
    kind: BugKindSchema,
    note: z.string(),
    view: z.enum(["3d", "2d"]),
    /** Bildirenin adı. */
    by: z.string(),
    /** "Ev – Deplasman". */
    match: z.string(),
    createdAt: IsoDateTimeSchema,
    done: z.boolean(),
  })
  .strict();
export type BugReport = z.infer<typeof BugReportSchema>;
