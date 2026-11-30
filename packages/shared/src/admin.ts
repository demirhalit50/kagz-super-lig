import { z } from "zod";
import { IsoDateTimeSchema } from "./common";

/**
 * Admin lig yönetimi (GAME_DESIGN > Admin paneli ve güven). Her işlem sunucuda `audit_log`a yazılır
 * ve herkese açık işlem kaydında görünür.
 */

/** "YYYY-MM-DD" (İstanbul takvim günü). */
export const DateOnlySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD olmalı");

/**
 * Yeni sezon: çift devreli fikstür `startsOn` gününden itibaren `league.matchdayCron` saatlerine
 * yerleştirilir. Devam eden (oynanmamış maçı olan) sezon varken 409 `season_in_progress`.
 */
export const StartSeasonBodySchema = z.object({ startsOn: DateOnlySchema }).strict();
export const StartSeasonResponseSchema = z
  .object({ season: z.number().int().min(1), fixtureCount: z.number().int().min(0) })
  .strict();

export const ADMIN_REASON_MIN = 5;
export const ADMIN_REASON_MAX = 200;
const ReasonSchema = z.string().trim().min(ADMIN_REASON_MIN).max(ADMIN_REASON_MAX);

/** Erteleme: yalnızca oynanmamış (`scheduled` / `locked`) maç. Aksi 409 `fixture_not_postponable`. */
export const PostponeFixtureBodySchema = z
  .object({ scheduledAt: IsoDateTimeSchema, reason: ReasonSchema.optional() })
  .strict();

/**
 * Yeniden oynatma (Halit kararı): oynanmış maçın sonucu silinir, **yeni seed** üretilir ve yeni
 * seed'in hash'i hemen yayımlanır (commit-reveal korunur); maç `scheduledAt`te yeniden oynanır.
 * Gerekçe zorunlu ve işlem kaydına düşer. Oynanmamış maçta 409 `fixture_not_played`.
 */
export const ReplayFixtureBodySchema = z
  .object({ scheduledAt: IsoDateTimeSchema, reason: ReasonSchema })
  .strict();
