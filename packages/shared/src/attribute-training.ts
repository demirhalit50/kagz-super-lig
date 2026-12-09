import { z } from "zod";
import { AttributeKeySchema, VisibleAttributeValueSchema } from "./attributes";
import { IdSchema, IsoDateTimeSchema } from "./common";
import { PositionSchema } from "./player";

/**
 * Özellik antrenmanı (GAME_DESIGN › Özellik antrenmanı): kulübün antrenman puanları (varsayılan 6)
 * en çok 3 oyuncuya dağıtılır; her oyuncu tek bir özellik çalışır. Bütün puanlarla özellik 7
 * antrenman gününde 1 artar (ekranda +5; kullanıcı kararı, 2026-12-09, önce 28); süre puanla ters
 * orantılıdır. Artış gün gün gelir: her antrenman gününün payı o sabah özelliğe işlenir (ara
 * puanlar, ekranda birer birer), yani `value` antrenman sürerken yükselir. Antrenman +5'i verince
 * bitmez, aynı özellikte kendiliğinden yeni tura geçer; yalnızca özellik 20'ye ya da potansiyel
 * sınırına varınca biter ve puanları geri gelir. İlerleme ve süre gizli değildir: oyuncunun gelişim
 * katsayısına bağlı değildir.
 */
export const AttributeTrainingProgramSchema = z
  .object({
    playerId: IdSchema,
    firstName: z.string().min(1),
    lastName: z.string().min(1),
    position: PositionSchema,
    /** A takım ya da PAF. */
    squad: z.enum(["first", "paf"]),
    attribute: AttributeKeySchema,
    /** Özelliğin şu anki görünen değeri (1–20, ara puanlı: 14,4 ekranda 72). */
    value: VisibleAttributeValueSchema,
    points: z.number().int().min(1),
    /**
     * Bu turun ne kadarı işlendi (0–1): turun +1 tam puanının (ekranda +5) bu kadarı oyuncuya
     * geçti. Tur bitince 0'dan yeniden sayılır. Ekranda "+N / +5" için `progress × 5` (aşağı
     * yuvarlanır).
     */
    progress: z.number().min(0).max(1),
    /** Bu puanla turun (sıradaki +5'in) bitmesine kalan antrenman günü. */
    daysLeft: z.number().int().min(0),
    startedAt: IsoDateTimeSchema,
  })
  .strict();
export type AttributeTrainingProgram = z.infer<typeof AttributeTrainingProgramSchema>;

/**
 * Antrenman sonucu. `improved`: bir tur tamamlandı (+1 tam puan, ekranda +5); antrenman aynı
 * özellikte sürer, özellik 20'ye vardıysa biter. `capped`: tam puan artışı MY'yi potansiyelin
 * üstüne çıkaracağı için özellik sınırda durdu, antrenman bitti (o ana kadarki ara puanlar oyuncuda
 * kalır, puanlar geri gelir).
 */
export const AttributeTrainingResultSchema = z
  .object({
    playerId: IdSchema,
    firstName: z.string().min(1),
    lastName: z.string().min(1),
    attribute: AttributeKeySchema,
    outcome: z.enum(["improved", "capped"]),
    /** Sonucun antrenman günü (lig saat diliminde, YYYY-MM-DD). */
    day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  })
  .strict();
export type AttributeTrainingResult = z.infer<typeof AttributeTrainingResultSchema>;

/** Kulübün özellik antrenmanı (yalnızca sahibine). */
export const AttributeTrainingSchema = z
  .object({
    clubId: IdSchema,
    /** Kulübün toplam antrenman puanı. */
    points: z.number().int().min(1),
    /** Aynı anda en çok kaç oyuncu. */
    maxPlayers: z.number().int().min(1),
    /** Bütün puanlarla bir artış kaç antrenman günü sürer. */
    daysAtFullPoints: z.number().int().min(1),
    programs: z.array(AttributeTrainingProgramSchema),
    /** Son sonuçlar: tamamlanan turlar ve biten antrenmanlar (en yeni önce, en çok 10). */
    recent: z.array(AttributeTrainingResultSchema),
  })
  .strict();
export type AttributeTraining = z.infer<typeof AttributeTrainingSchema>;

/**
 * Bir oyuncunun antrenmanını başlat ya da değiştir. Aynı özellikte puan değişirse antrenman kaldığı
 * yerden sürer; başka özellik seçilirse yenisi sıfırdan başlar (kazanılan ara puanlar oyuncuda kalır).
 */
export const SaveAttributeTrainingBodySchema = z
  .object({
    attribute: AttributeKeySchema,
    points: z.number().int().min(1).max(100),
  })
  .strict();
export type SaveAttributeTrainingBody = z.infer<typeof SaveAttributeTrainingBodySchema>;

/** 409 kodları: puan yetmiyor, oyuncu sınırı dolu, özellik 20'de, saha oyuncusu kalecilik çalışamaz. */
export const ATTRIBUTE_TRAINING_ERROR_CODES = [
  "not_enough_points",
  "too_many_players",
  "attribute_maxed",
  "goalkeeping_attribute",
] as const;
export type AttributeTrainingErrorCode = (typeof ATTRIBUTE_TRAINING_ERROR_CODES)[number];

/** Bu puanla bir artışın (ekranda +5) kaç antrenman günü sürdüğü (ör. 6 puandan 3'ü: 14 gün). */
export const attributeTrainingDays = (points: number, totalPoints: number, daysAtFull: number) =>
  Math.ceil((daysAtFull * totalPoints) / Math.max(1, points));
