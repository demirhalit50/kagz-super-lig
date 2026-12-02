import { Rng } from "@kagz/engine";
import {
  PRESS_QUESTIONS_PER_MATCH,
  PRESS_TONES,
  type Morale,
  type PressConference,
  type PressRules,
  type PressTone,
} from "@kagz/shared";
import { and, asc, desc, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { clubs, fixtures, pressQuestions } from "../db/schema";
import { PRESS_TEMPLATES } from "../domain/press-questions";
import { secretSeed } from "../domain/secret-seed";
import { tacticLock } from "../domain/tactic-lock";
import { HttpError, notFound } from "../http/errors";
import { getSetting } from "../settings/service";
import { leagueOnly } from "./competition";

/**
 * Basın toplantısı (GAME_DESIGN › Basın toplantısı). Kulübün sıradaki lig maçından önce 3 soru;
 * her birine sakin, sert ya da trol cevap. Cevaplar taktik kilidine kadar verilir, değiştirilemez.
 * Toplam eşiği geçerse o maçta moral yükselir ya da düşer: kilitte maç girdisine yazılır
 * (`moraleBonus`), motor bütün özelliklere ekler. Moral yalnızca kulübün sahibine görünür.
 */

/** Yeni soru seçilirken son bu kadar toplantının soruları tekrar sorulmaz (havuz yetiyorsa). */
const RECENT_CONFERENCES = 2;

export async function pressRules(db: Db): Promise<PressRules> {
  return {
    harshSuccessChance: await getSetting(db, "press.harshSuccessChance"),
    trollSuccessChance: await getSetting(db, "press.trollSuccessChance"),
    threshold: await getSetting(db, "press.moraleThreshold"),
    effect: await getSetting(db, "press.moraleEffect"),
  };
}

export const moraleOf = (total: number, threshold: number): Morale =>
  total >= threshold ? 1 : total <= -threshold ? -1 : 0;

/** Kulübün sıradaki maçı ve kilidi (taktik kilidiyle aynı hesap); maç yoksa null. */
async function currentLock(db: Db, clubId: string, now: Date) {
  const pending = await db
    .select({
      id: fixtures.id,
      scheduledAt: fixtures.scheduledAt,
      status: fixtures.status,
      homeClubId: fixtures.homeClubId,
      awayClubId: fixtures.awayClubId,
    })
    .from(fixtures)
    .where(
      and(
        or(eq(fixtures.homeClubId, clubId), eq(fixtures.awayClubId, clubId)),
        inArray(fixtures.status, ["scheduled", "locked", "live"]),
        // Basın toplantısı lig maçlarından önce (GAME_DESIGN › Basın toplantısı).
        leagueOnly(),
      ),
    );
  const lock = tacticLock(pending, now, await getSetting(db, "league.tacticLockMinutes"));
  if (!lock) return null;
  const fixture = pending.find((f) => f.id === lock.fixtureId)!;
  const opponentClubId = fixture.homeClubId === clubId ? fixture.awayClubId : fixture.homeClubId;
  return { ...lock, opponentClubId };
}

/**
 * Toplantının sorularını ilk açılışta seçer: kalıplardan, maç ve kulüp başına sabit bir sırayla,
 * kulübün son toplantılarında sorulanlar dışında. Aynı anda iki istek gelirse biri kazanır.
 */
async function ensureQuestions(
  db: Db,
  fixtureId: string,
  clubId: string,
  opponentClubId: string,
): Promise<void> {
  const [existing] = await db
    .select({ id: pressQuestions.id })
    .from(pressQuestions)
    .where(and(eq(pressQuestions.fixtureId, fixtureId), eq(pressQuestions.clubId, clubId)))
    .limit(1);
  if (existing) return;

  const recentFixtures = await db
    .selectDistinct({ fixtureId: pressQuestions.fixtureId, createdAt: pressQuestions.createdAt })
    .from(pressQuestions)
    .where(and(eq(pressQuestions.clubId, clubId), ne(pressQuestions.fixtureId, fixtureId)))
    .orderBy(desc(pressQuestions.createdAt))
    .limit(RECENT_CONFERENCES * PRESS_QUESTIONS_PER_MATCH);
  const recentIds = [...new Set(recentFixtures.map((r) => r.fixtureId))].slice(
    0,
    RECENT_CONFERENCES,
  );
  const recent = new Set(
    recentIds.length === 0
      ? []
      : (
          await db
            .select({ template: pressQuestions.template })
            .from(pressQuestions)
            .where(
              and(eq(pressQuestions.clubId, clubId), inArray(pressQuestions.fixtureId, recentIds)),
            )
        ).map((r) => r.template),
  );
  const active = PRESS_TEMPLATES.map((t, i) => ({ t, i })).filter((x) => !x.t.retired);
  const fresh = active.filter((x) => !recent.has(x.i));
  const pool = fresh.length >= PRESS_QUESTIONS_PER_MATCH ? fresh : active;

  const rng = new Rng(`kagz-press-questions:${fixtureId}:${clubId}`);
  const picked: typeof pool = [];
  const rest = [...pool];
  while (picked.length < PRESS_QUESTIONS_PER_MATCH && rest.length > 0) {
    picked.push(rest.splice(rng.int(0, rest.length - 1), 1)[0]!);
  }

  const names = new Map(
    (
      await db
        .select({ id: clubs.id, name: clubs.name })
        .from(clubs)
        .where(inArray(clubs.id, [clubId, opponentClubId]))
    ).map((c) => [c.id, c.name]),
  );
  const fill = (text: string) =>
    text
      .replaceAll("{rakip}", names.get(opponentClubId) ?? "Rakip")
      .replaceAll("{kulüp}", names.get(clubId) ?? "Kulüp");
  await db
    .insert(pressQuestions)
    .values(
      picked.map(({ t, i }, position) => ({
        fixtureId,
        clubId,
        position,
        template: i,
        text: fill(t.text),
        options: PRESS_TONES.map((tone) => ({ tone, text: fill(t[tone]) })),
      })),
    )
    .onConflictDoNothing();
}

async function conferenceOf(
  db: Db,
  lock: NonNullable<Awaited<ReturnType<typeof currentLock>>>,
  clubId: string,
): Promise<PressConference> {
  const rules = await pressRules(db);
  const rows = await db
    .select()
    .from(pressQuestions)
    .where(and(eq(pressQuestions.fixtureId, lock.fixtureId), eq(pressQuestions.clubId, clubId)))
    .orderBy(asc(pressQuestions.position));
  const questions = rows.map((r) => ({
    id: r.id,
    text: r.text,
    options: r.options,
    answer: r.tone !== null && r.delta !== null ? { tone: r.tone, delta: r.delta } : null,
  }));
  const total = questions.reduce((sum, q) => sum + (q.answer?.delta ?? 0), 0);
  return {
    fixtureId: lock.fixtureId,
    opponentClubId: lock.opponentClubId,
    deadline: lock.locksAt.toISOString(),
    open: !lock.locked,
    questions,
    total,
    morale: moraleOf(total, rules.threshold),
    rules,
  };
}

/** Kulübün sıradaki maçının basın toplantısı (yalnızca sahibine); maç yoksa null. */
export async function pressConference(
  db: Db,
  clubId: string,
  now: Date,
): Promise<PressConference | null> {
  const lock = await currentLock(db, clubId, now);
  if (!lock) return null;
  await ensureQuestions(db, lock.fixtureId, clubId, lock.opponentClubId);
  return conferenceOf(db, lock, clubId);
}

/**
 * Cevabın puanı: sakin 0; sert ve trol ayardaki olasılıkla +1, yoksa −1. Sonuç sunucunun gizli
 * anahtarıyla soru ve tona bağlı belirlenir: tahmin edilemez, aynı cevap hep aynı sonucu verir.
 */
export function answerDelta(questionId: string, tone: PressTone, rules: PressRules): number {
  if (tone === "calm") return 0;
  const chance = tone === "harsh" ? rules.harshSuccessChance : rules.trollSuccessChance;
  return new Rng(secretSeed(`kagz-press-answer:${questionId}:${tone}`)).chance(chance) ? 1 : -1;
}

/**
 * Bir soruya cevap verir. 404 `not_found` (soru yok ya da kulübün değil), 409 `stale_fixture`
 * (soru sıradaki maça ait değil), `press_closed` (kilit geçti), `already_answered`.
 */
export async function answerPress(
  db: Db,
  clubId: string,
  body: { fixtureId: string; questionId: string; tone: PressTone },
  now: Date,
): Promise<PressConference> {
  const [question] = await db
    .select()
    .from(pressQuestions)
    .where(and(eq(pressQuestions.id, body.questionId), eq(pressQuestions.clubId, clubId)));
  if (!question) throw notFound("Soru");
  const lock = await currentLock(db, clubId, now);
  if (!lock || lock.fixtureId !== body.fixtureId || question.fixtureId !== lock.fixtureId) {
    throw new HttpError(
      409,
      "stale_fixture",
      "Bu soru sıradaki maçın basın toplantısına ait değil",
    );
  }
  if (lock.locked) {
    throw new HttpError(409, "press_closed", "Basın toplantısı taktik kilidiyle kapandı");
  }
  const delta = answerDelta(question.id, body.tone, await pressRules(db));
  const updated = await db
    .update(pressQuestions)
    .set({ tone: body.tone, delta, answeredAt: now })
    .where(and(eq(pressQuestions.id, question.id), isNull(pressQuestions.tone)))
    .returning({ id: pressQuestions.id });
  if (updated.length === 0) {
    throw new HttpError(409, "already_answered", "Bu soru cevaplandı; cevap değiştirilemez");
  }
  return conferenceOf(db, lock, clubId);
}

/** Kilitte maç girdisine yazılacak moral (moral normalse 0). */
export async function pressMoraleBonus(db: Db, fixtureId: string, clubId: string): Promise<number> {
  const [row] = await db
    .select({ total: sql<number>`coalesce(sum(${pressQuestions.delta}), 0)::int` })
    .from(pressQuestions)
    .where(and(eq(pressQuestions.fixtureId, fixtureId), eq(pressQuestions.clubId, clubId)));
  const rules = await pressRules(db);
  return moraleOf(row?.total ?? 0, rules.threshold) * rules.effect;
}

/** Kulübün bir maç öncesi verdiği cevaplar (röportaj haberi için; puanlar olmadan). */
export async function pressAnswers(
  db: Db,
  fixtureId: string,
  clubId: string,
): Promise<{ question: string; answer: string }[]> {
  const rows = await db
    .select()
    .from(pressQuestions)
    .where(and(eq(pressQuestions.fixtureId, fixtureId), eq(pressQuestions.clubId, clubId)))
    .orderBy(asc(pressQuestions.position));
  return rows.flatMap((r) => {
    const option = r.options.find((o) => o.tone === r.tone);
    return option ? [{ question: r.text, answer: option.text }] : [];
  });
}
