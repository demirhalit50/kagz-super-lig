import { ATTRIBUTE_GROUPS, computeCurrentAbility } from "@kagz/engine";
import {
  GOALKEEPING_ATTRIBUTES,
  attributeValue,
  visibleAttributes,
  type AttributeKey,
  type AttributeProgress,
  type AttributeTraining,
  type AttributeTrainingErrorCode,
  type Attributes,
  type SaveAttributeTrainingBody,
} from "@kagz/shared";
import { and, asc, desc, eq, isNull, ne, or } from "drizzle-orm";
import { inActiveClub } from "../db/active-clubs";
import type { Db } from "../db/client";
import {
  attributeTraining,
  attributeTrainingDays,
  attributeTrainingResults,
  clubs,
  players,
} from "../db/schema";
import { HttpError, notFound } from "../http/errors";
import { getSetting } from "../settings/service";
import { isInjured } from "../domain/discipline";

/** Son sonuçlardan (tamamlanan tur ya da biten antrenman) kaçı gösterilir. */
const RECENT_RESULTS = 10;
/** Kayan nokta artığı: ilerleme 1'e bu kadar yakınsa artış gelir. */
const EPSILON = 1e-9;
/** Potansiyel sınırında bekleyen özelliğin ilerlemesi (gelişimdeki değerle aynı). */
const PROGRESS_AT_CAP = 0.999;

type PlayerRow = typeof players.$inferSelect;

/** Özellik antrenmanı sayıları (`settings` › `attributeTraining.*`). */
export interface AttributeTrainingRules {
  /** Kulübün toplam antrenman puanı. */
  points: number;
  /** Aynı anda en çok kaç oyuncu. */
  maxPlayers: number;
  /** Bütün puanlarla bir artış kaç antrenman günü sürer. */
  daysAtFullPoints: number;
}

export async function attributeTrainingRules(db: Db): Promise<AttributeTrainingRules> {
  return {
    points: await getSetting(db, "attributeTraining.points"),
    maxPlayers: await getSetting(db, "attributeTraining.maxPlayers"),
    daysAtFullPoints: await getSetting(db, "attributeTraining.daysAtFullPoints"),
  };
}

/**
 * Bir antrenman gününde ilerleme: bütün puanlarla `1 / daysAtFullPoints`, puanla orantılı
 * (6 puandan 3'ü yarı hız). Oyuncunun yaşına ve gizli değerlerine bağlı değildir.
 */
export const dailyAttributeProgress = (points: number, rules: AttributeTrainingRules) =>
  points / (rules.points * rules.daysAtFullPoints);

/** Bu ilerleme ve puanla turun (sıradaki +1 tam puanın, ekranda +5) bitmesine kalan antrenman günü. */
export const attributeTrainingDaysLeft = (
  progress: number,
  points: number,
  rules: AttributeTrainingRules,
) => Math.max(0, Math.ceil((1 - progress) / dailyAttributeProgress(points, rules) - EPSILON));

/** Özelliği 1 artırılmış kopya. */
function increment(a: Attributes, key: AttributeKey): Attributes {
  const next = structuredClone(a);
  for (const [group, keys] of Object.entries(ATTRIBUTE_GROUPS) as [
    keyof Attributes,
    readonly AttributeKey[],
  ][]) {
    if (keys.includes(key)) {
      const g = next[group] as Record<string, number>;
      g[key] = (g[key] ?? 0) + 1;
    }
  }
  return next;
}

/** Bir antrenman gününün oyuncuya etkisi. */
export interface TrainedAttribute {
  attributes: Attributes;
  progress: AttributeProgress;
  currentAbility: number;
  /**
   * Antrenman burada biter: tam puan artışı MY'yi potansiyelin üstüne çıkaracağı için özellik
   * sınırda durdu ("capped") ya da özellik 20'ye vardı ("maxed").
   */
  stopped: "capped" | "maxed" | null;
}

/**
 * Antrenmanın günlük payını oyuncunun özellik ilerlemesine ekler (GAME_DESIGN › Özellik
 * antrenmanı, Ara puanlar). Normal gelişimle AYNI birikimi besler: ara puan gün gün artar,
 * ilerleme 1'i geçince tam puan artar. Tam puan MY'yi potansiyelin üstüne çıkaracaksa artmaz,
 * ilerleme sınırın hemen altında (0,999) bekler (gelişimdeki kuralın aynısı). Saf fonksiyon.
 */
export function trainAttribute(
  player: Pick<PlayerRow, "attributes" | "attributeProgress" | "position" | "potential">,
  key: AttributeKey,
  delta: number,
): TrainedAttribute {
  const progress: AttributeProgress = { ...player.attributeProgress };
  const same = (stopped: TrainedAttribute["stopped"]): TrainedAttribute => ({
    attributes: player.attributes,
    progress,
    currentAbility: computeCurrentAbility(player.attributes, player.position),
    stopped,
  });
  if (attributeValue(player.attributes, key) >= 20) return same("maxed");
  const acc = (progress[key] ?? 0) + delta;
  if (acc < 1 - EPSILON) {
    progress[key] = acc;
    return same(null);
  }
  const attributes = increment(player.attributes, key);
  const currentAbility = computeCurrentAbility(attributes, player.position);
  if (currentAbility > player.potential) {
    progress[key] = PROGRESS_AT_CAP;
    return same("capped");
  }
  const maxed = attributeValue(attributes, key) >= 20;
  // 20'deki özellik ilerleme biriktirmez (ara puanı yoktur).
  progress[key] = maxed ? 0 : Math.max(0, acc - 1);
  return { attributes, progress, currentAbility, stopped: maxed ? "maxed" : null };
}

const conflict = (code: AttributeTrainingErrorCode, message: string) =>
  new HttpError(409, code, message);

/** Kulübün sürmekte olan antrenmanları (oyuncusu hâlâ kulüpte olanlar). */
const activePrograms = (db: Db, clubId: string) =>
  db
    .select({ t: attributeTraining, p: players })
    .from(attributeTraining)
    .innerJoin(players, eq(players.id, attributeTraining.playerId))
    .where(and(eq(attributeTraining.clubId, clubId), eq(players.clubId, clubId)))
    .orderBy(asc(attributeTraining.startedAt), asc(attributeTraining.playerId));

/** Kulübün özellik antrenmanı durumu (GAME_DESIGN › Özellik antrenmanı). */
export async function attributeTrainingOf(db: Db, clubId: string): Promise<AttributeTraining> {
  const rules = await attributeTrainingRules(db);
  const rows = await activePrograms(db, clubId);
  const recent = await db
    .select({
      r: attributeTrainingResults,
      firstName: players.firstName,
      lastName: players.lastName,
    })
    .from(attributeTrainingResults)
    .innerJoin(players, eq(players.id, attributeTrainingResults.playerId))
    .where(eq(attributeTrainingResults.clubId, clubId))
    .orderBy(desc(attributeTrainingResults.id))
    .limit(RECENT_RESULTS);
  return {
    clubId,
    points: rules.points,
    maxPlayers: rules.maxPlayers,
    daysAtFullPoints: rules.daysAtFullPoints,
    programs: rows.map(({ t, p }) => ({
      playerId: p.id,
      firstName: p.firstName,
      lastName: p.lastName,
      position: p.position,
      squad: p.squad,
      attribute: t.attribute,
      value: attributeValue(visibleAttributes(p.attributes, p.attributeProgress), t.attribute),
      points: t.points,
      progress: Math.min(1, Math.max(0, t.progress)),
      daysLeft: attributeTrainingDaysLeft(t.progress, t.points, rules),
      startedAt: t.startedAt.toISOString(),
    })),
    recent: recent.map(({ r, firstName, lastName }) => ({
      playerId: r.playerId,
      firstName,
      lastName,
      attribute: r.attribute,
      outcome: r.outcome,
      day: r.day,
    })),
  };
}

/**
 * Oyuncunun özellik antrenmanını başlatır ya da değiştirir. Aynı özellikte yalnızca puan değişirse
 * antrenman kaldığı yerden sürer; başka özellik seçilirse yenisi sıfırdan başlar (o güne kadar
 * işlenen ara puanlar oyuncuda kalır). Kulübün puanı ve oyuncu sınırı aşılmaz; 20'deki özellik ve
 * saha oyuncusu için kalecilik çalışılamaz.
 */
export async function saveAttributeTraining(
  db: Db,
  clubId: string,
  playerId: string,
  body: SaveAttributeTrainingBody,
  now: Date,
): Promise<void> {
  await db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    // Aynı kulübün iki isteği puanı birlikte aşmasın.
    await tx.select({ id: clubs.id }).from(clubs).where(eq(clubs.id, clubId)).for("update");
    const rules = await attributeTrainingRules(tx);
    const [player] = await tx
      .select()
      .from(players)
      .where(and(eq(players.id, playerId), eq(players.clubId, clubId)));
    if (!player) throw notFound("Oyuncu");
    if (
      player.position !== "GK" &&
      (GOALKEEPING_ATTRIBUTES as readonly string[]).includes(body.attribute)
    ) {
      throw conflict("goalkeeping_attribute", "Saha oyuncusu kalecilik özelliği çalışamaz");
    }
    if (attributeValue(player.attributes, body.attribute) >= 20) {
      throw conflict("attribute_maxed", "Bu özellik zaten en üstte");
    }
    // Kulüpten ayrılmış oyuncuların eski antrenmanları puan tutmasın.
    const stale = await tx
      .select({ id: attributeTraining.playerId })
      .from(attributeTraining)
      .innerJoin(players, eq(players.id, attributeTraining.playerId))
      .where(
        and(
          eq(attributeTraining.clubId, clubId),
          or(isNull(players.clubId), ne(players.clubId, clubId)),
        ),
      );
    for (const s of stale) {
      await tx.delete(attributeTraining).where(eq(attributeTraining.playerId, s.id));
    }
    const current = await activePrograms(tx, clubId);
    const others = current.filter(({ t }) => t.playerId !== playerId);
    if (others.length + 1 > rules.maxPlayers) {
      throw conflict(
        "too_many_players",
        `Aynı anda en çok ${rules.maxPlayers} oyuncu özellik antrenmanı yapabilir`,
      );
    }
    const free = rules.points - others.reduce((sum, { t }) => sum + t.points, 0);
    if (body.points > free) {
      throw conflict("not_enough_points", `Boşta ${free} antrenman puanın var`);
    }
    const existing = current.find(({ t }) => t.playerId === playerId)?.t;
    if (existing && existing.attribute === body.attribute) {
      await tx
        .update(attributeTraining)
        .set({ points: body.points, updatedAt: now })
        .where(eq(attributeTraining.playerId, playerId));
      return;
    }
    const fresh = {
      clubId,
      attribute: body.attribute,
      points: body.points,
      progress: 0,
      startedAt: now,
      updatedAt: now,
    };
    await tx
      .insert(attributeTraining)
      .values({ playerId, ...fresh })
      .onConflictDoUpdate({ target: attributeTraining.playerId, set: fresh });
  });
}

/**
 * Antrenmanı bitirir; puanlar geri gelir. O güne kadar işlenen ara puanlar oyuncuda kalır (günün
 * payı her sabah özelliğe işlenir). Yoksa 404.
 */
export async function cancelAttributeTraining(
  db: Db,
  clubId: string,
  playerId: string,
): Promise<void> {
  const deleted = await db
    .delete(attributeTraining)
    .where(and(eq(attributeTraining.playerId, playerId), eq(attributeTraining.clubId, clubId)))
    .returning({ id: attributeTraining.playerId });
  if (deleted.length === 0) throw notFound("Özellik antrenmanı");
}

/**
 * Günün özellik antrenmanını bir kez işler (`attribute_training_days`); o gün işlendiyse false.
 * Çağıran işlem gelişim kilidini (`DEVELOPMENT_LOCK`) tutar.
 */
export async function runAttributeTrainingDay(tx: Db, day: string, now: Date): Promise<boolean> {
  const inserted = await tx
    .insert(attributeTrainingDays)
    .values({ day, ranAt: now })
    .onConflictDoNothing()
    .returning({ day: attributeTrainingDays.day });
  if (inserted.length === 0) return false;
  await runAttributeTraining(tx, day, now);
  return true;
}

/**
 * Bir antrenman günü (günlük gelişimle aynı işlemde, ondan önce: günün kaydı artışı da içerir).
 * Her antrenman puanı kadar ilerler ve o günün payı hemen oyuncunun özelliğine işlenir
 * (`trainAttribute`): özellik tek seferde değil gün gün, ara puanlarla artar. Antrenman bir tam
 * puanlık ilerleme (ekranda +5) verince "improved" sonucu yazılır ve antrenman aynı özellikte
 * kendiliğinden sürer: tur baştan sayılır (kullanıcı kararı, 2026-12-09). Antrenman yalnızca
 * özellik 20'ye varınca ("improved") ya da tam puan MY'yi potansiyelin üstüne çıkaracağı için
 * özellik sınırda durunca ("capped") biter; o zaman puanlar geri gelir. Kulüpten ayrılan oyuncunun
 * antrenmanı silinir; çöp kutusundaki kulübün antrenmanı donar.
 *
 * @returns Yazılan sonuç sayısı (tamamlanan tur ya da biten antrenman).
 */
export async function runAttributeTraining(tx: Db, day: string, now: Date): Promise<number> {
  const rules = await attributeTrainingRules(tx);
  const rows = await tx
    .select({ t: attributeTraining, p: players })
    .from(attributeTraining)
    .innerJoin(players, eq(players.id, attributeTraining.playerId))
    .orderBy(asc(attributeTraining.playerId));
  const active = new Set(
    (
      await tx
        .select({ id: players.id })
        .from(players)
        .innerJoin(attributeTraining, eq(attributeTraining.playerId, players.id))
        .where(inActiveClub(tx))
    ).map((r) => r.id),
  );
  let finished = 0;
  for (const { t, p } of rows) {
    if (p.clubId !== t.clubId) {
      await tx.delete(attributeTraining).where(eq(attributeTraining.playerId, t.playerId));
      continue;
    }
    if (!active.has(p.id)) continue;
    // Sakat oyuncu antrenman yapmaz: çalışması sakatlık bitene kadar bekler (Halit kararı, 2026-12-06).
    if (isInjured(p.injuredUntil, now)) continue;
    const delta = dailyAttributeProgress(t.points, rules);
    const trained = trainAttribute(p, t.attribute, delta);
    await tx
      .update(players)
      .set({
        attributes: trained.attributes,
        attributeProgress: trained.progress,
        currentAbility: trained.currentAbility,
        updatedAt: now,
      })
      .where(eq(players.id, p.id));
    const progress = t.progress + delta;
    const lap = progress >= 1 - EPSILON;
    if (trained.stopped === null) {
      // Kendiliğinden devam: tur bitince baştan sayılır, antrenman ve puanlar yerinde kalır.
      await tx
        .update(attributeTraining)
        .set({ progress: lap ? Math.max(0, progress - 1) : progress, updatedAt: now })
        .where(eq(attributeTraining.playerId, p.id));
      if (!lap) continue;
    } else {
      await tx.delete(attributeTraining).where(eq(attributeTraining.playerId, p.id));
    }
    await tx.insert(attributeTrainingResults).values({
      clubId: t.clubId,
      playerId: p.id,
      attribute: t.attribute,
      outcome: trained.stopped === "capped" ? "capped" : "improved",
      day,
      createdAt: now,
    });
    finished++;
  }
  return finished;
}
