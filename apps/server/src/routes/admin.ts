import { contract } from "@kagz/shared";
import { and, eq, max, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { discardMatchFeed } from "../ai/feed";
import { writeAudit } from "../audit/audit";
import { backupFromDeps } from "../backup/pre-risky";
import type { Db } from "../db/client";
import { activeClub } from "../db/active-clubs";
import {
  aiNews,
  clubs,
  fixtures,
  matchEvents,
  matchInputs,
  matches,
  news,
  rivalryEntries,
  seasons,
  settings,
} from "../db/schema";
import { CLUBS_LOCK, clubNameTaken } from "../domain/clubs";
import { generateMatchSeed, hashSeed } from "../domain/commit-reveal";
import { toClubKits } from "../domain/kits";
import { HttpError, badRequest, notFound } from "../http/errors";
import { registerRoute } from "../http/route";
import { seasonPlan } from "../league/divisions";
import {
  currentSeason,
  insertBotClub,
  squadForStrength,
  squadRules,
  startSeason,
} from "../league/service";
import { SETTINGS, isSettingKey } from "../settings/defaults";
import { getAllSettings, getSetting } from "../settings/service";
import { toFixture } from "./matches";
import { realSeason } from "../league/competition";

type FixtureRow = typeof fixtures.$inferSelect;

/** Kulüp oluşturma işlemleri sıraya girer (transaction boyunca tutulan danışma kilidi). */

/** Lig saat dilimindeki bugünün tarihi (YYYY-MM-DD). */
function todayIn(timezone: string, now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/** Maç satırını işlem boyunca kilitler (maç günü işiyle aynı anda işlenmesin); yoksa 404. */
async function lockFixtureRow(tx: Db, id: string): Promise<FixtureRow> {
  await tx.execute(sql`select id from fixtures where id = ${id} for update`);
  const [fixture] = await tx.select().from(fixtures).where(eq(fixtures.id, id));
  if (!fixture) throw notFound("Maç");
  return fixture;
}

function futureDate(iso: string): Date {
  const at = new Date(iso);
  if (!(at.getTime() > Date.now())) throw badRequest("Yeni maç saati gelecekte olmalı");
  return at;
}

/**
 * Admin uçları. Hepsi `access: "admin"` (route.ts kontrol eder) ve her DEĞİŞİKLİK
 * aynı transaction içinde audit_log'a yazılır (Değişmez kural 5).
 */
export function adminRoutes(app: FastifyInstance, deps: AppDeps) {
  const { db, jobs } = deps;
  // Sezon başlatmadan önce veritabanı yedeği (backup/pre-risky.ts).
  const backup = backupFromDeps(deps, (msg, err) => app.log.error({ err }, msg));
  registerRoute(app, contract.adminListSettings, async () => getAllSettings(db));

  registerRoute(app, contract.adminUpdateSetting, async ({ params, body, user }) => {
    if (!isSettingKey(params.key)) throw notFound("Ayar");
    const key = params.key;
    const def = SETTINGS[key];
    const parsed = def.schema.safeParse(body.value);
    if (!parsed.success) {
      throw new HttpError(
        400,
        "invalid_value",
        "Değer bu ayar için geçersiz",
        parsed.error.flatten(),
      );
    }

    await db.transaction(async (tx) => {
      const [before] = await tx.select().from(settings).where(eq(settings.key, key));
      await tx
        .insert(settings)
        .values({ key, value: parsed.data, updatedBy: user!.id })
        .onConflictDoUpdate({
          target: settings.key,
          set: { value: parsed.data, updatedBy: user!.id, updatedAt: new Date() },
        });
      // `{ value }` biçimi: işlem kaydı sayfası tek satırda "önce → sonra" gösterir.
      await writeAudit(tx, {
        actor: user,
        action: "settings.update",
        target: key,
        before: { value: before ? before.value : def.default },
        after: { value: parsed.data },
      });
    });
    return {
      key,
      value: parsed.data,
      isDefault: false,
      defaultValue: def.default,
      description: def.description,
    };
  });

  /**
   * Bot takım (GAME_DESIGN › Bot takımlar): seçilen güce göre üretilmiş kadroyla. Sezon sürüyorsa
   * fikstürü bozmamak için sonraki sezon lige katılır (`startSeason` o an var olan bütün kulüpleri
   * alır).
   */
  registerRoute(app, contract.adminCreateBotClub, async ({ body, user }) =>
    db.transaction(async (transaction) => {
      const tx = transaction as unknown as Db;
      // Ad denetimi ve kulüp sayısı sınırı eşzamanlı isteklerde de tutsun.
      await tx.execute(sql`select pg_advisory_xact_lock(${CLUBS_LOCK})`);
      const existing = await tx
        .select({ id: clubs.id, name: clubs.name, shortName: clubs.shortName })
        .from(clubs)
        .where(activeClub());
      const shortName = body.shortName.toLocaleUpperCase("tr");
      if (clubNameTaken(existing, { name: body.name, shortName })) {
        throw new HttpError(409, "club_name_taken", "Bu ad ya da kısaltma başka bir kulüpte");
      }
      const maxClubs = await getSetting(tx, "league.maxClubs");
      if (existing.length >= maxClubs) {
        throw new HttpError(409, "league_full", `Ligde en fazla ${maxClubs} kulüp olabilir`);
      }

      const { strength, ...identity } = body;
      const created = await insertBotClub(
        tx,
        { ...identity, shortName },
        squadForStrength(await getSetting(tx, `bot.strength.${strength}`), await squadRules(tx)),
      );
      const [last] = await tx
        .select({ season: max(fixtures.season) })
        .from(fixtures)
        .where(realSeason());
      const joinsSeason = (last?.season ?? 0) + 1;
      const startingElevenAbility = Math.round(created.startingElevenAbility * 10) / 10;
      await writeAudit(tx, {
        actor: user,
        action: "club.create",
        target: created.id,
        after: { name: body.name, shortName, strength, startingElevenAbility, joinsSeason },
      });
      return {
        club: {
          id: created.id,
          ...identity,
          shortName,
          ownerName: null,
          isBot: true,
          kits: toClubKits({ id: created.id, ...identity, kitPattern: null }),
          // Hiç sezon yokken oluşturulan kulüp herkesle birlikte ilk sezona girer.
          ...(last?.season == null ? {} : { joinsSeason }),
        },
        strength,
        startingElevenAbility,
        playerCount: created.playerCount,
        joinsSeason,
      };
    }),
  );

  registerRoute(app, contract.adminRunMatchday, async ({ user }) => {
    if (!jobs)
      throw new HttpError(503, "scheduler_disabled", "Zamanlayıcı kapalı (ENABLE_SCHEDULER)");
    const jobId = await jobs.enqueueNow();
    await writeAudit(db, { actor: user, action: "matchday.run", target: jobId });
    return { jobId };
  });

  /**
   * Yeni sezon: eksikler bot, doğrulanabilir kura, fikstür (league/service.ts › startSeason).
   * İşlem kaydı `season.start` orada, aynı transaction'da yazılır.
   */
  /** Yeni sezon formunun lig dağılımı önerisi (GAME_DESIGN › Lig yapısı › Öneri). */
  registerRoute(app, contract.adminGetSeasonPlan, async () => seasonPlan(db));

  registerRoute(app, contract.adminStartSeason, async ({ body, user }) => {
    // Geçmiş bir günden başlatılırsa ilk haftalar anında oynanırdı.
    if (body.startsOn < todayIn(await getSetting(db, "league.timezone"))) {
      throw badRequest("Sezon geçmiş bir günden başlatılamaz");
    }
    await backup?.run("sezon-baslat");
    const result = await startSeason(db, {
      startsOn: body.startsOn,
      actor: user,
      ...(body.divisions ? { divisions: body.divisions } : {}),
      ...(body.season !== undefined ? { season: body.season } : {}),
      ...(body.bots !== undefined ? { bots: body.bots } : {}),
    });
    return { season: result.season, fixtureCount: result.fixtureCount };
  });

  /**
   * Maçı erteler: yalnızca oynanmamış maç, yeni saat gelecekte. Maç kilitliyse kilit geri alınır
   * (dondurulan girdi ve yayımlanan özeti silinir, taktikler yeniden açılır); yeni saatine
   * `league.tacticLockMinutes` kala yeniden kilitlenir.
   */
  registerRoute(app, contract.adminPostponeFixture, async ({ params, body, user }) => {
    const scheduledAt = futureDate(body.scheduledAt);
    return db.transaction(async (transaction) => {
      const tx = transaction as unknown as Db;
      const fixture = await lockFixtureRow(tx, params.fixtureId);
      if (fixture.status !== "scheduled" && fixture.status !== "locked") {
        throw new HttpError(409, "fixture_not_postponable", "Oynanmış ya da canlı maç ertelenemez");
      }
      await tx.delete(matchInputs).where(eq(matchInputs.fixtureId, fixture.id));
      const [updated] = await tx
        .update(fixtures)
        .set({ scheduledAt, status: "scheduled", inputHash: null })
        .where(eq(fixtures.id, fixture.id))
        .returning();
      await writeAudit(tx, {
        actor: user,
        action: "fixture.postpone",
        target: fixture.id,
        before: { scheduledAt: fixture.scheduledAt.toISOString() },
        after: {
          scheduledAt: scheduledAt.toISOString(),
          ...(body.reason ? { reason: body.reason } : {}),
        },
      });
      return toFixture(updated!, null);
    });
  });

  /**
   * Oynanmış maçı yeniden oynatır (Halit kararı): sonuç, olaylar ve dondurulan girdi silinir,
   * **yeni seed** üretilir ve hash'i hemen yayımlanır (commit-reveal korunur); maç verilen saatte
   * yeniden oynanır. O maçta yazılan kartlar, cezalar ve sakatlıklar geçerli kalır (Hamıbıra
   * kararı). Yalnızca içinde bulunulan sezonun maçı: biten sezonun maç tohumları yeni sezonun
   * kurasına girmiştir.
   */
  registerRoute(app, contract.adminReplayFixture, async ({ params, body, user }) => {
    const scheduledAt = futureDate(body.scheduledAt);
    return db.transaction(async (transaction) => {
      const tx = transaction as unknown as Db;
      const fixture = await lockFixtureRow(tx, params.fixtureId);
      if (fixture.status !== "played") {
        throw new HttpError(409, "fixture_not_played", "Yalnızca oynanmış maç yeniden oynatılır");
      }
      // Kupa maçının sonucu sonraki turun kurasına ve ödüllere girdi: yeniden oynatılamaz.
      if (fixture.competition !== "league") {
        throw new HttpError(409, "fixture_not_replayable", "Kupa maçı yeniden oynatılamaz");
      }
      const [closed] = await tx
        .select({ endedAt: seasons.endedAt, cancelledAt: seasons.cancelledAt })
        .from(seasons)
        .where(eq(seasons.season, fixture.season));
      // Sezon kapandıysa (yaşlanma ve emeklilik işlendiyse) ya da lig iptal edildiyse maçları
      // yeniden açılmaz.
      if (fixture.season !== (await currentSeason(tx)) || closed?.endedAt || closed?.cancelledAt) {
        throw new HttpError(
          409,
          "fixture_not_replayable",
          "Biten sezonun maçı yeniden oynatılamaz",
        );
      }
      const [old] = await tx
        .select({ homeScore: matches.homeScore, awayScore: matches.awayScore })
        .from(matches)
        .where(eq(matches.fixtureId, fixture.id));

      await tx.delete(matchEvents).where(eq(matchEvents.fixtureId, fixture.id));
      // Spikerin anlatımı maç kaydıyla birlikte silinir (yabancı anahtar); eski maçın raporu da
      // (yeni maç oynanınca yeniden yazılır).
      await tx.delete(matches).where(eq(matches.fixtureId, fixture.id));
      await tx
        .delete(news)
        .where(
          and(eq(news.fixtureId, fixture.id), eq(news.source, "ai"), eq(news.kind, "matchReport")),
        );
      await tx.delete(aiNews).where(eq(aiNews.key, `matchReport:${fixture.id}`));
      await discardMatchFeed(tx, [fixture.id]);
      // Maçın derbi gerginliği kalemleri yeni maçla yeniden yazılır; derbi kararı yeni kilitte.
      await tx.delete(rivalryEntries).where(eq(rivalryEntries.fixtureId, fixture.id));
      await tx.delete(matchInputs).where(eq(matchInputs.fixtureId, fixture.id));
      const seed = generateMatchSeed();
      const [updated] = await tx
        .update(fixtures)
        .set({
          seed,
          seedHash: hashSeed(seed),
          inputHash: null,
          status: "scheduled",
          scheduledAt,
          derby: false,
          // Hükmen verilmiş maç yeniden oynatılınca gerçekten oynanır.
          forfeit: false,
        })
        .where(eq(fixtures.id, fixture.id))
        .returning();
      // Yeni seed ASLA kayda yazılmaz; yalnızca hash'i.
      await writeAudit(tx, {
        actor: user,
        action: "match.replay",
        target: fixture.id,
        before: {
          score: old ? `${old.homeScore}–${old.awayScore}` : null,
          seedHash: fixture.seedHash,
        },
        after: {
          seedHash: updated!.seedHash,
          scheduledAt: scheduledAt.toISOString(),
          reason: body.reason,
        },
      });
      return toFixture(updated!, null);
    });
  });
}
