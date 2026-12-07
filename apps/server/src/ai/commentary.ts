import type { MatchCommentary, MatchEventType, Side } from "@kagz/shared";
import { and, asc, eq, gte, inArray, isNull, lt, or, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { clubs, fixtures, matchCommentaries, matchEvents, matches } from "../db/schema";
import { notFound } from "../http/errors";
import { getSetting } from "../settings/service";
import { blockedReason, commentatorSettings, generate } from "./commentator";
import {
  STORY_EVENT_TYPES,
  commentaryPrompt,
  parseCommentary,
  type StoryMatch,
  type StoryPrompt,
} from "./match-commentary";
import type { AiClients } from "./provider";

/**
 * Yapay zeka maç anlatımı: kesinleşen maçların anlatımını arka planda yazar ve maç ekranına
 * sunar (GAME_DESIGN › Yapay zeka spiker; shared `ai-commentary.ts`).
 *
 * - Yalnızca `played` maç yazılır: canlı maçın sonucu sızmaz.
 * - Spiker kapalıyken, sınır dolmuşken ya da `maxAgeHours`'tan eski maçlar sonradan yazılmaz.
 * - Aynı maç iki işçi tarafından yazılmasın diye satır önce `working` olarak alınır.
 */

/** Yarıda kalan (işçi çöktü) bir yazımın yeniden alınabileceği süre. */
const STALE_WORKING_MS = 15 * 60_000;
/**
 * Satır başına yanıt payı (belirteç); tek isteğin ücretini sınırlar. 200 karakterlik Türkçe bir
 * satır JSON'uyla ~100 belirteç tutar; model satırları uzatırsa yanıt yarıda kesilmesin diye pay
 * geniştir (ücret yazılan kadar ödenir, sınır kadar değil).
 */
export const TOKENS_PER_LINE = 160;
export const TOKENS_BASE = 400;

/** Anlatım istemi için maçın herkese açık verisi; maç kesinleşmemişse ya da hükmense null. */
export async function storyMatch(db: Db, fixtureId: string): Promise<StoryMatch | null> {
  const [row] = await db
    .select({
      round: fixtures.round,
      status: fixtures.status,
      forfeit: fixtures.forfeit,
      derby: fixtures.derby,
      homeClubId: fixtures.homeClubId,
      awayClubId: fixtures.awayClubId,
      homeScore: matches.homeScore,
      awayScore: matches.awayScore,
      stats: matches.stats,
      lineups: matches.lineups,
      playerOfTheMatchId: matches.playerOfTheMatchId,
    })
    .from(fixtures)
    .innerJoin(matches, eq(matches.fixtureId, fixtures.id))
    .where(eq(fixtures.id, fixtureId));
  // Hükmen maç oynanmadı: anlatılacak olay yok.
  if (!row || row.status !== "played" || row.forfeit) return null;
  const names = new Map(
    (
      await db
        .select({ id: clubs.id, name: clubs.name })
        .from(clubs)
        .where(inArray(clubs.id, [row.homeClubId, row.awayClubId]))
    ).map((c) => [c.id, c.name]),
  );
  const events = await db
    .select({
      seq: matchEvents.seq,
      minute: matchEvents.minute,
      added: matchEvents.added,
      type: matchEvents.type,
      side: matchEvents.side,
      playerId: matchEvents.playerId,
      targetPlayerId: matchEvents.targetPlayerId,
      xg: matchEvents.xg,
      woodwork: matchEvents.woodwork,
    })
    .from(matchEvents)
    .where(and(eq(matchEvents.fixtureId, fixtureId), inArray(matchEvents.type, STORY_EVENT_TYPES)))
    .orderBy(asc(matchEvents.seq));
  return {
    home: names.get(row.homeClubId) ?? "Ev sahibi",
    away: names.get(row.awayClubId) ?? "Deplasman",
    round: row.round,
    score: { home: row.homeScore, away: row.awayScore },
    stats: row.stats,
    lineups: row.lineups,
    playerOfTheMatchId: row.playerOfTheMatchId,
    derby: row.derby,
    events: events.map((e) => ({
      ...e,
      type: e.type as MatchEventType,
      side: e.side as Side | null,
    })),
  };
}

/** Maçın anlatım istemi (model karşılaştırması da aynısını kullanır). */
export async function matchCommentaryPrompt(
  db: Db,
  fixtureId: string,
): Promise<(StoryPrompt & { maxOutputTokens: number }) | null> {
  const match = await storyMatch(db, fixtureId);
  if (!match) return null;
  const { persona } = await commentatorSettings(db);
  const base = (await getSetting(db, "commentator.generation")).matchLines;
  // Derbide spiker daha çok anlatır (GAME_DESIGN › Derbiler).
  const matchLines = match.derby
    ? Math.round(base * (await getSetting(db, "derby.commentaryMultiplier")))
    : base;
  return {
    ...commentaryPrompt(persona, match, matchLines),
    maxOutputTokens: matchLines * TOKENS_PER_LINE + TOKENS_BASE,
  };
}

export interface CommentaryRunSummary {
  /** Anlatımı yazılan maçlar. */
  written: string[];
  /** Bu çalışmada başarısız olanlar (deneme hakkı kaldıysa sonra yeniden denenir). */
  failed: { fixtureId: string; error: string }[];
  /** Hiç yazılmadıysa ya da yarıda durduysa nedeni (spiker kapalı, sınır doldu …). */
  stopped: string | null;
}

/**
 * Bu maçı yazmak için satırı alır ve o ana kadarki deneme sayısını döner; başka bir işçi yazıyorsa
 * ya da gerek kalmadıysa null.
 */
async function claim(
  db: Db,
  fixtureId: string,
  attempts: number,
  now: Date,
): Promise<number | null> {
  const stale = new Date(now.getTime() - STALE_WORKING_MS);
  const rows = await db.execute<{ attempts: number }>(sql`
    insert into match_commentaries (fixture_id, status, attempts, updated_at)
    values (${fixtureId}, 'working', 0, ${now.toISOString()}::timestamptz)
    on conflict (fixture_id) do update set status = 'working', updated_at = excluded.updated_at
    where (match_commentaries.status = 'failed' and match_commentaries.attempts < ${attempts})
       or (match_commentaries.status = 'working'
           and match_commentaries.updated_at < ${stale.toISOString()}::timestamptz)
    returning attempts`);
  return rows[0] ? Number(rows[0].attempts) : null;
}

/**
 * Anlatımı yazılmamış kesinleşmiş maçları yazar (maç günü işinden bağımsız, arka planda).
 * Dil modeli isteği uzun sürebilir; bu yüzden maçları kilitleyip oynatan işi bekletmez.
 */
export async function runMatchCommentaries(
  db: Db,
  clients: AiClients,
  now: Date,
): Promise<CommentaryRunSummary> {
  const summary: CommentaryRunSummary = { written: [], failed: [], stopped: null };
  const blocked = await blockedReason(db, clients, "matchCommentary", now);
  if (blocked) return { ...summary, stopped: blocked.message };

  const gen = await getSetting(db, "commentator.generation");
  const since = new Date(now.getTime() - gen.maxAgeHours * 3_600_000);
  const stale = new Date(now.getTime() - STALE_WORKING_MS);
  const candidates = await db
    .select({ id: fixtures.id })
    .from(fixtures)
    .innerJoin(matches, eq(matches.fixtureId, fixtures.id))
    .leftJoin(matchCommentaries, eq(matchCommentaries.fixtureId, fixtures.id))
    .where(
      and(
        eq(fixtures.status, "played"),
        eq(fixtures.forfeit, false),
        gte(matches.playedAt, since),
        or(
          isNull(matchCommentaries.fixtureId),
          and(eq(matchCommentaries.status, "failed"), lt(matchCommentaries.attempts, gen.attempts)),
          and(eq(matchCommentaries.status, "working"), lt(matchCommentaries.updatedAt, stale)),
        ),
      ),
    )
    .orderBy(asc(fixtures.scheduledAt), asc(fixtures.id))
    .limit(gen.perRun);

  for (const { id } of candidates) {
    const tried = await claim(db, id, gen.attempts, now);
    if (tried === null) continue;
    const prompt = await matchCommentaryPrompt(db, id);
    const settings = await commentatorSettings(db);
    const out = prompt
      ? await generate(db, clients, {
          feature: "matchCommentary",
          tier: "routine",
          system: prompt.system,
          prompt: prompt.prompt,
          maxOutputTokens: prompt.maxOutputTokens,
          temperature: 0.9,
          json: true,
          subject: id,
          now,
        })
      : ({ ok: false, reason: "provider_error", message: "Maç kaydı bulunamadı" } as const);

    // Yanıt belirteç sınırında kesildiyse kurtarılan satırlar maçın yalnızca başını anlatır. Deneme
    // hakkı varken yarım anlatım yazılmaz, sonraki çalışmada yeniden denenir; son denemede eldeki
    // satırlar yazılır (hiç anlatım olmamasından iyidir).
    const partial = out.ok && out.truncated && tried + 1 < gen.attempts;
    if (out.ok && !partial) {
      const lines = parseCommentary(out.text, prompt!.seqs);
      if (lines.length > 0) {
        await db
          .update(matchCommentaries)
          .set({
            status: "ready",
            author: settings.persona.name,
            lines,
            model: out.model,
            attempts: sql`${matchCommentaries.attempts} + 1`,
            error: null,
            updatedAt: now,
          })
          .where(eq(matchCommentaries.fixtureId, id));
        summary.written.push(id);
        continue;
      }
    }
    if (!out.ok && out.reason !== "provider_error") {
      // Çalışma sırasında sınır doldu ya da spiker kapatıldı: deneme sayılmaz, sonra (koşullar
      // uygunsa) yeniden alınır.
      await db
        .update(matchCommentaries)
        .set({ status: "failed", error: out.message, updatedAt: now })
        .where(eq(matchCommentaries.fixtureId, id));
      summary.stopped = out.message;
      break;
    }
    const error = !out.ok
      ? out.message
      : partial
        ? "Yanıt belirteç sınırında kesildi (anlatım yarım kaldı)"
        : "Yanıttan anlatım satırı çıkmadı";
    await db
      .update(matchCommentaries)
      .set({
        status: "failed",
        error,
        attempts: sql`${matchCommentaries.attempts} + 1`,
        updatedAt: now,
      })
      .where(eq(matchCommentaries.fixtureId, id));
    summary.failed.push({ fixtureId: id, error });
  }
  return summary;
}

/**
 * Maç ekranındaki anlatım (shared `MatchCommentary`). Oynanmamış ya da canlı maçta `pending`;
 * yazıldıysa `ready`. Yazılmadıysa: yine yazılabilecekse `pending`, yazılamayacaksa (spiker
 * kapalı, sınır dolu, deneme hakkı bitti, maç eski) `unavailable`. 404 `not_found`.
 */
export async function matchCommentary(
  db: Db,
  clients: AiClients,
  fixtureId: string,
  now: Date,
): Promise<MatchCommentary> {
  const [fixture] = await db
    .select({ status: fixtures.status, forfeit: fixtures.forfeit, playedAt: matches.playedAt })
    .from(fixtures)
    .leftJoin(matches, eq(matches.fixtureId, fixtures.id))
    .where(eq(fixtures.id, fixtureId));
  if (!fixture) throw notFound("Maç");
  const empty = { fixtureId, author: null, lines: [] };
  // İptal edilen ya da hükmen biten maç oynanmadı: anlatım hiç yazılmaz.
  if (fixture.status === "cancelled" || fixture.forfeit) return { ...empty, status: "unavailable" };
  if (fixture.status !== "played" || !fixture.playedAt) return { ...empty, status: "pending" };

  const [row] = await db
    .select()
    .from(matchCommentaries)
    .where(eq(matchCommentaries.fixtureId, fixtureId));
  if (row?.status === "ready") {
    return { fixtureId, status: "ready", author: row.author, lines: row.lines };
  }
  const gen = await getSetting(db, "commentator.generation");
  const tooOld = now.getTime() - fixture.playedAt.getTime() > gen.maxAgeHours * 3_600_000;
  const exhausted = row?.status === "failed" && row.attempts >= gen.attempts;
  if (tooOld || exhausted || (await blockedReason(db, clients, "matchCommentary", now))) {
    return { ...empty, status: "unavailable" };
  }
  return { ...empty, status: "pending" };
}
