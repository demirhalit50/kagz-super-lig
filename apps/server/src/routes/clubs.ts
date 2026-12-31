import { leaguePortraits } from "../domain/portraits";
import { effectiveForm } from "@kagz/engine";
import {
  OPPONENT_ANALYSIS_MATCHES,
  POSITIONS,
  TacticSchema,
  contract,
  type Club,
  type DayForm,
  type Division,
  type MatchTactic,
} from "@kagz/shared";
import { and, asc, desc, eq, inArray, or, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { writeAudit } from "../audit/audit";
import type { Db } from "../db/client";
import { activeClub } from "../db/active-clubs";
import { clubs, fixtures, matchInputs, matches, players, tactics, users } from "../db/schema";
import { CLUBS_LOCK, clubNameTaken } from "../domain/clubs";
import { entryCondition, recoveryRules } from "../domain/condition";
import { toCrest, type StoredCrest } from "../domain/crest";
import { toClubKits, type StoredKits } from "../domain/kits";
import { toMascot, type StoredMascot } from "../domain/mascot";
import { dayForm } from "../domain/day-form";
import { moraleRules, playerMorale } from "../league/morale";
import { matchSquad } from "../domain/discipline";
import { rowToInternal, rowToPublic } from "../domain/players";
import { tacticLock } from "../domain/tactic-lock";
import {
  isUsableTactic,
  normalizeRoles,
  repairTactic,
  resolveMatchTacticSource,
} from "../domain/tactics";
import { HttpError, badRequest, forbidden, notFound } from "../http/errors";
import { registerRoute } from "../http/route";
import { clubRecoveryFactor, tacticFamiliarity } from "../league/coach-effects";
import { autoFormationOf } from "../league/auto-formation";
import { entryConditionsAt } from "../league/entry-conditions";
import {
  attributeTrainingOf,
  cancelAttributeTraining,
  saveAttributeTraining,
} from "../league/attribute-training";
import { trainingRates, trainingReport } from "../league/development";
import { playingTimeRequestsOf, withPlayingTime } from "../league/playing-time";
import { seasonRatings, withSeasonRating } from "../league/ratings";
import { pricingRules } from "../league/auction";
import { withMarketValue } from "../league/squad-values";
import { viewerPotentialView } from "../league/scouting";
import { divisionMapOf } from "../league/divisions";
import {
  clubStrengths,
  currentSeason,
  insertBotClub,
  joinsSeasonOf,
  squadForStrength,
  squadRules,
  startingSquad,
} from "../league/service";
import { getSetting } from "../settings/service";
import { toFixture } from "./matches";
import { official } from "../league/competition";

/** `Club` yanıtının sütunları (sahip adı `users` ile birleştirilerek gelir). */
export const clubColumns = {
  id: clubs.id,
  name: clubs.name,
  shortName: clubs.shortName,
  ownerName: users.displayName,
  isBot: clubs.isBot,
  primaryColor: clubs.primaryColor,
  secondaryColor: clubs.secondaryColor,
  stadiumName: clubs.stadiumName,
  kitPattern: clubs.kitPattern,
  kits: clubs.kits,
  kitHomeImage: clubs.kitHomeImage,
  kitAwayImage: clubs.kitAwayImage,
  kitHomeBackImage: clubs.kitHomeBackImage,
  kitAwayBackImage: clubs.kitAwayBackImage,
  crest: clubs.crest,
  mascot: clubs.mascot,
  slogan: clubs.slogan,
};

type ClubRow = Omit<Club, "kitPattern" | "kits" | "joinsSeason" | "crest" | "mascot" | "slogan"> & {
  kitPattern: Club["kitPattern"] | null;
  /** Saklanan forma şablonları ve görsel sürümleri; yeni kurulan kulüpte yoktur (varsayılanlar). */
  kits?: StoredKits | null;
  kitHomeImage?: number | null;
  kitAwayImage?: number | null;
  kitHomeBackImage?: number | null;
  kitAwayBackImage?: number | null;
  /** Saklanan arma; yeni kurulan kulüpte yoktur. */
  crest?: StoredCrest | null;
  /** Saklanan maskot ve slogan; yeni kurulan kulüpte yoktur. */
  mascot?: StoredMascot | null;
  slogan?: string | null;
};

/**
 * Satır → shared `Club`: forma tipi yoksa (düz), arma yoksa (kısaltmalı rozet) ve katılım sezonu
 * yoksa alan hiç gönderilmez. Formalar her zaman dolu: tasarlanmamış kulüpte varsayılanlar.
 */
export function toClub(row: ClubRow, joinsSeason?: number, division?: Division): Club {
  const {
    kitPattern,
    kits: storedKits,
    kitHomeImage,
    kitAwayImage,
    kitHomeBackImage,
    kitAwayBackImage,
    crest: stored,
    mascot: storedMascot,
    slogan,
    ...club
  } = row;
  const crest = toCrest(club.id, stored ?? null);
  const mascot = toMascot(club.id, storedMascot ?? null);
  const kits = toClubKits({
    id: club.id,
    primaryColor: club.primaryColor,
    secondaryColor: club.secondaryColor,
    kitPattern: kitPattern ?? null,
    kits: storedKits ?? null,
    kitHomeImage: kitHomeImage ?? null,
    kitAwayImage: kitAwayImage ?? null,
    kitHomeBackImage: kitHomeBackImage ?? null,
    kitAwayBackImage: kitAwayBackImage ?? null,
  });
  return {
    ...club,
    ...(kitPattern ? { kitPattern } : {}),
    kits,
    ...(crest ? { crest } : {}),
    ...(mascot ? { mascot } : {}),
    ...(slogan ? { slogan } : {}),
    ...(joinsSeason === undefined ? {} : { joinsSeason }),
    // İki lig oynanan sezonda kulübün ligi (tek ligde alan yok).
    ...(division ? { division } : {}),
  };
}

/** İçinde bulunulan sezonun lig dağılımı (tek ligde boş). */
async function currentDivisions(db: Db): Promise<Map<string, Division>> {
  return (await divisionMapOf(db, await currentSeason(db))) ?? new Map();
}

export function clubRoutes(app: FastifyInstance, { db }: AppDeps) {
  registerRoute(app, contract.listClubs, async () => {
    const rows = await db
      .select(clubColumns)
      .from(clubs)
      .leftJoin(users, eq(users.id, clubs.ownerUserId))
      .where(activeClub())
      .orderBy(asc(clubs.name));
    // Sezon ortasında oluşturulan kulüp lige sonraki sezon katılır.
    const joins = await joinsSeasonOf(db);
    const divisions = await currentDivisions(db);
    return rows.map((club) => toClub(club, joins(club.id), divisions.get(club.id)));
  });

  /**
   * Menajer kendi kulübünü kurar (GAME_DESIGN › Kulüp kurma): kulübü olmayan, misafir olmayan
   * kullanıcı ad, kısaltma, stadyum, iki renk ve forma tipi seçer. Kadro normal üreticiyle, ilk 11
   * gücü ligdeki kulüplerin ilk 11 ortalamasına yakın olacak şekilde üretilir. Sezon sürüyorsa
   * kulüp bir sonraki sezondan lige katılır (bot kulüp kuralı). Kuruluş işlem kaydına düşer.
   */
  registerRoute(app, contract.createClub, async ({ body, user }) => {
    if (!user) throw forbidden();
    if (user.role === "guest") {
      throw new HttpError(403, "guest_cannot_own_club", "Misafir hesabı kulüp kuramaz");
    }
    if (body.primaryColor.toLowerCase() === body.secondaryColor.toLowerCase()) {
      throw badRequest("Ana renk ve ikinci renk farklı olmalı");
    }
    return db.transaction(async (transaction) => {
      const tx = transaction as unknown as Db;
      // Ad denetimi, kulüp sayısı sınırı ve "tek kulüp" kuralı eşzamanlı isteklerde de tutsun.
      await tx.execute(sql`select pg_advisory_xact_lock(${CLUBS_LOCK})`);
      const existing = await tx
        .select({
          id: clubs.id,
          name: clubs.name,
          shortName: clubs.shortName,
          ownerUserId: clubs.ownerUserId,
        })
        .from(clubs)
        .where(activeClub());
      if (existing.some((c) => c.ownerUserId === user.id)) {
        throw new HttpError(409, "user_has_club", "Zaten bir kulübün var");
      }
      const shortName = body.shortName.toLocaleUpperCase("tr");
      if (clubNameTaken(existing, { name: body.name, shortName })) {
        throw new HttpError(409, "club_name_taken", "Bu ad ya da kısaltma başka bir kulüpte");
      }
      const maxClubs = await getSetting(tx, "league.maxClubs");
      if (existing.length >= maxClubs) {
        throw new HttpError(409, "league_full", `Ligde en fazla ${maxClubs} kulüp olabilir`);
      }

      // Kadro: ligdeki kulüplerin ilk 11 ortalamasında; henüz kulüp yoksa başlangıç A takımı kuralı
      // (GAME_DESIGN › Kulüp kurma, Başlangıç A takımı).
      const strengths = [...(await clubStrengths(tx)).values()];
      const rules = await squadRules(tx);
      const squad = strengths.length
        ? squadForStrength(
            strengths.reduce((s, v) => s + v, 0) / strengths.length,
            rules,
            "maturity",
          )
        : startingSquad(rules);
      const created = await insertBotClub(
        tx,
        {
          name: body.name,
          shortName,
          stadiumName: body.stadiumName,
          primaryColor: body.primaryColor,
          secondaryColor: body.secondaryColor,
          kitPattern: body.kitPattern,
          ownerUserId: user.id,
        },
        squad,
      );
      const joinsSeason = (await joinsSeasonOf(tx))(created.id);
      const startingElevenAbility = Math.round(created.startingElevenAbility * 10) / 10;
      await writeAudit(tx, {
        actor: user,
        action: "club.found",
        target: created.id,
        after: {
          name: body.name,
          shortName,
          owner: user.displayName,
          startingElevenAbility,
          ...(joinsSeason === undefined ? {} : { joinsSeason }),
        },
      });
      return {
        club: toClub(
          {
            id: created.id,
            name: body.name,
            shortName,
            ownerName: user.displayName,
            isBot: false,
            primaryColor: body.primaryColor,
            secondaryColor: body.secondaryColor,
            stadiumName: body.stadiumName,
            kitPattern: body.kitPattern,
          },
          joinsSeason,
        ),
        startingElevenAbility,
        playerCount: created.playerCount,
      };
    });
  });

  registerRoute(app, contract.getClub, async ({ params, user }) => {
    const [club] = await db
      .select(clubColumns)
      .from(clubs)
      .leftJoin(users, eq(users.id, clubs.ownerUserId))
      .where(eq(clubs.id, params.clubId));
    if (!club) throw notFound("Kulüp");
    const joins = await joinsSeasonOf(db);
    // Potansiyel aralığı bakanın kendi hocasına göredir (giriş yapmayan en geniş aralığı görür).
    const view = await viewerPotentialView(db, user?.clubId);
    const rows = await db
      .select()
      .from(players)
      .where(and(eq(players.clubId, club.id), eq(players.squad, "first")));
    const order = (p: (typeof rows)[number]) => POSITIONS.indexOf(p.position);
    rows.sort((a, b) => order(a) - order(b) || (a.shirtNumber ?? 99) - (b.shirtNumber ?? 99));
    const ratings = await seasonRatings(
      db,
      await currentSeason(db),
      rows.map((r) => r.id),
    );
    const pricing = await pricingRules(db);
    const wantsTime = await playingTimeRequestsOf(
      db,
      rows.map((r) => r.id),
      new Date(),
    );
    const photos = await leaguePortraits(db);
    return {
      club: toClub(club, joins(club.id), (await currentDivisions(db)).get(club.id)),
      players: rows.map((r) => ({
        ...withPlayingTime(
          withMarketValue(withSeasonRating(rowToPublic(r, view), ratings), pricing),
          wantsTime,
        ),
        portraitSlot: photos.get(r.id) ?? null,
      })),
    };
  });

  /** Taktik yalnızca kulübün sahibine açıktır (rakip maçtan önce göremez). */
  const assertOwner = async (
    clubId: string,
    userClubId: string | null | undefined,
    message = "Yalnızca kendi kulübünün taktiğini görebilirsin",
  ) => {
    const [club] = await db.select({ id: clubs.id }).from(clubs).where(eq(clubs.id, clubId));
    if (!club) throw notFound("Kulüp");
    if (userClubId !== clubId) throw forbidden(message);
  };

  /**
   * Kulübün sıradaki maçında oynayacak taktik ve kaynağı (maç günü işinin `loadTeam`'iyle aynı
   * hesap): maç saatinde sakat ve cezalı olmayan kadroya göre kayıtlı taktik onarılır, kayıt yoksa
   * otomatik dizilim kurulur. Maç kilitlendiyse dondurulmuş girdideki taktik döner (oynanacak
   * olanın aynısı). Sıradaki maç yoksa şu anki kadroya göre. 11 oyuncu çıkmıyorsa null.
   */
  const matchTacticOf = async (
    clubId: string,
    saved: unknown,
    fixture: typeof fixtures.$inferSelect | null,
  ): Promise<MatchTactic | null> => {
    const frozen = fixture ? await frozenTeam(fixture, clubId) : null;
    const locked = frozen ? TacticSchema.safeParse(frozen.tactic) : null;
    if (locked?.success) {
      return { tactic: locked.data, source: isUsableTactic(saved) ? "saved" : "auto" };
    }
    const rows = await db
      .select()
      .from(players)
      .where(eq(players.clubId, clubId))
      .orderBy(asc(players.shirtNumber), asc(players.id));
    // Rakibinden kiralanan oyuncu o maçta oynayamaz (`nextFixture` yalnızca resmi maç döner).
    const opponentClubId = fixture
      ? fixture.homeClubId === clubId
        ? fixture.awayClubId
        : fixture.homeClubId
      : null;
    const at = fixture?.scheduledAt ?? new Date();
    const squad = matchSquad(rows, at, opponentClubId);
    if (squad.length < 11) return null;
    // Taktiği olmayan kulübün otomatik dizilimi maç saatindeki kondisyonla (maç günü işiyle aynı).
    const conditions = await entryConditionsAt(db, clubId, squad, at);
    return resolveMatchTacticSource(
      saved,
      squad.map(rowToInternal),
      (id) => conditions.get(id),
      await autoFormationOf(db, clubId),
    );
  };

  registerRoute(app, contract.getTactic, async ({ params, user }) => {
    await assertOwner(params.clubId, user?.clubId);
    const [row] = await db.select().from(tactics).where(eq(tactics.clubId, params.clubId));
    const fixture = await nextFixture(params.clubId);
    return {
      tactic: row
        ? { clubId: row.clubId, tactic: row.tactic, updatedAt: row.updatedAt.toISOString() }
        : null,
      matchTactic: await matchTacticOf(params.clubId, row?.tactic, fixture),
      familiarity: await tacticFamiliarity(db, params.clubId, fixture, new Date()),
    };
  });

  registerRoute(app, contract.saveTactic, async ({ params, body, user }) => {
    await assertOwner(params.clubId, user?.clubId);

    // Kilit: sıradaki maça `league.tacticLockMinutes` kala (ya da maç başladıysa) maç oynanana
    // kadar taktik değişmez; maçta kilit anındaki taktik oynar (teslim etmeyen son taktiğini oynar).
    const lockMinutes = await getSetting(db, "league.tacticLockMinutes");
    const pending = await db
      .select({ id: fixtures.id, scheduledAt: fixtures.scheduledAt, status: fixtures.status })
      .from(fixtures)
      .where(
        and(
          or(eq(fixtures.homeClubId, params.clubId), eq(fixtures.awayClubId, params.clubId)),
          inArray(fixtures.status, ["scheduled", "locked", "live"]),
        ),
      );
    const lock = tacticLock(pending, new Date(), lockMinutes);
    if (lock?.locked) {
      throw new HttpError(
        409,
        "tactic_locked",
        `Taktik maçtan ${lockMinutes} dakika önce kilitlenir; maç bitince yeniden açılır`,
        { fixtureId: lock.fixtureId, locksAt: lock.locksAt.toISOString() },
      );
    }

    // İlk 11 ve yedekler yalnızca A takımdan (maç günü yalnızca A takım yüklenir).
    // TODO(Faz 5): PAF oyuncusu yedeğe yazılabilecek (ROADMAP Notlar).
    const squad = await db
      .select({ id: players.id })
      .from(players)
      .where(and(eq(players.clubId, params.clubId), eq(players.squad, "first")));
    const ids = new Set(squad.map((p) => p.id));
    const used = [...body.lineup.map((s) => s.playerId), ...body.bench];
    const foreign = used.filter((id) => !ids.has(id));
    if (foreign.length) {
      throw badRequest("A takım kadrosunda olmayan oyuncu", { playerIds: foreign });
    }

    // Mevkisine uymayan rol (elle gönderilen istek) yuvanın varsayılan rolüyle kaydedilir.
    const tactic = normalizeRoles(body);
    const updatedAt = new Date();
    await db
      .insert(tactics)
      .values({ clubId: params.clubId, tactic, updatedAt })
      .onConflictDoUpdate({ target: tactics.clubId, set: { tactic, updatedAt } });
    return { clubId: params.clubId, tactic, updatedAt: updatedAt.toISOString() };
  });

  /**
   * Antrenman odağı (GAME_DESIGN › Gelişim, A çarpanı): kulüp bütün A takım için tek odak seçer.
   * Taktik gibi yalnızca sahibine açıktır; kilit yoktur, ertesi sabahki günlük gelişimde geçerli
   * olur.
   */
  const training = async (clubId: string) => {
    const [row] = await db
      .select({ focus: clubs.trainingFocus, updatedAt: clubs.trainingUpdatedAt })
      .from(clubs)
      .where(eq(clubs.id, clubId));
    return {
      clubId,
      focus: row!.focus,
      updatedAt: row!.updatedAt?.toISOString() ?? null,
      rates: await trainingRates(db),
    };
  };
  registerRoute(app, contract.getTraining, async ({ params, user }) => {
    await assertOwner(
      params.clubId,
      user?.clubId,
      "Yalnızca kendi kulübünün antrenmanını görebilirsin",
    );
    return training(params.clubId);
  });
  registerRoute(app, contract.getTrainingReport, async ({ params, user }) => {
    await assertOwner(
      params.clubId,
      user?.clubId,
      "Yalnızca kendi kulübünün antrenman raporunu görebilirsin",
    );
    return trainingReport(db, params.clubId);
  });
  // Özellik antrenmanı (GAME_DESIGN › Özellik antrenmanı): yalnızca kulübün sahibi.
  registerRoute(app, contract.getAttributeTraining, async ({ params, user }) => {
    await assertOwner(
      params.clubId,
      user?.clubId,
      "Yalnızca kendi kulübünün özellik antrenmanını görebilirsin",
    );
    return attributeTrainingOf(db, params.clubId);
  });
  registerRoute(app, contract.saveAttributeTraining, async ({ params, body, user }) => {
    await assertOwner(
      params.clubId,
      user?.clubId,
      "Yalnızca kendi kulübünün özellik antrenmanını değiştirebilirsin",
    );
    await saveAttributeTraining(db, params.clubId, params.playerId, body, new Date());
    return attributeTrainingOf(db, params.clubId);
  });
  registerRoute(app, contract.cancelAttributeTraining, async ({ params, user }) => {
    await assertOwner(
      params.clubId,
      user?.clubId,
      "Yalnızca kendi kulübünün özellik antrenmanını değiştirebilirsin",
    );
    await cancelAttributeTraining(db, params.clubId, params.playerId);
    return attributeTrainingOf(db, params.clubId);
  });
  registerRoute(app, contract.saveTraining, async ({ params, body, user }) => {
    await assertOwner(
      params.clubId,
      user?.clubId,
      "Yalnızca kendi kulübünün antrenmanını değiştirebilirsin",
    );
    await db
      .update(clubs)
      .set({ trainingFocus: body.focus, trainingUpdatedAt: new Date() })
      .where(eq(clubs.id, params.clubId));
    return training(params.clubId);
  });

  /** Kulübün sıradaki maçı: oynanmamış, ertelenmemiş en erken maç (yoksa null). */
  const nextFixture = async (clubId: string) => {
    const [row] = await db
      .select()
      .from(fixtures)
      .where(
        and(
          or(eq(fixtures.homeClubId, clubId), eq(fixtures.awayClubId, clubId)),
          inArray(fixtures.status, ["scheduled", "locked"]),
          official(),
        ),
      )
      .orderBy(asc(fixtures.scheduledAt), asc(fixtures.round))
      .limit(1);
    return row ?? null;
  };
  /** Kilitlenmiş maçın dondurulmuş girdisinde bu kulübün tarafı (kilitlenmemişse null). */
  const frozenInput = async (fixture: typeof fixtures.$inferSelect) => {
    if (fixture.status !== "locked") return null;
    const [row] = await db.select().from(matchInputs).where(eq(matchInputs.fixtureId, fixture.id));
    return row?.input ?? null;
  };
  const frozenTeam = async (fixture: typeof fixtures.$inferSelect, clubId: string) => {
    const input = await frozenInput(fixture);
    if (!input) return null;
    return fixture.homeClubId === clubId ? input.home : input.away;
  };

  /**
   * Günün formu ve maça giriş kondisyonu (yalnızca kulübün sahibine; rakip göremez). İkisi de
   * sıradaki maça aittir: form o maçın seed'inden türetilir, kondisyon maç saatine kadar
   * toparlanmış değerdir. Maç kilitlendiyse dondurulmuş girdideki değerler döner.
   */
  registerRoute(app, contract.getSquadCondition, async ({ params, user }) => {
    await assertOwner(
      params.clubId,
      user?.clubId,
      "Form ve kondisyonu yalnızca kulübün sahibi görür",
    );
    const fixture = await nextFixture(params.clubId);
    const rules = await recoveryRules(db);
    const coachRecovery = await clubRecoveryFactor(db, params.clubId);
    const rows = await db
      .select()
      .from(players)
      .where(and(eq(players.clubId, params.clubId), eq(players.squad, "first")))
      .orderBy(asc(players.shirtNumber), asc(players.id));
    const input = fixture ? await frozenInput(fixture) : null;
    const frozen = input ? (fixture!.homeClubId === params.clubId ? input.home : input.away) : null;
    const locked = new Map(frozen?.players.map((p) => [p.id, p]));
    const at = fixture?.scheduledAt ?? new Date();
    // Oyuncu morali (GAME_DESIGN › Oyuncu morali): kilitten sonra dondurulan seviye ve etki.
    const morale = await moraleRules(db);
    const frozenEffect = input?.config.moraleEffect ?? morale.effect;
    return {
      clubId: params.clubId,
      fixtureId: fixture?.id ?? null,
      players: rows.map((row) => {
        const inInput = locked.get(row.id);
        return {
          playerId: row.id,
          // Profesyonelin formu "çok kötü" çıkmaz (GAME_DESIGN › Kişilik maçta): maçta geçerli
          // olan değer gösterilir (motorla aynı kural).
          form: fixture
            ? (effectiveForm(
                inInput?.form ?? dayForm(fixture.seed, row.id),
                row.personality,
              ) as DayForm)
            : 0,
          condition: Math.round(
            inInput?.condition ??
              entryCondition(
                {
                  condition: row.condition,
                  conditionAt: row.conditionAt,
                  age: row.age,
                  stamina: row.attributes.physical.stamina,
                },
                at,
                rules,
                coachRecovery,
              ),
          ),
          morale: playerMorale(
            row,
            morale,
            // Maç kadrosu dışındaki oyuncu (sakat, cezalı) güncel moraliyle görünür.
            inInput ? { level: inInput.morale ?? 0, effect: frozenEffect } : undefined,
          ),
        };
      }),
    };
  });

  /**
   * Sıradaki maç ve rakibin dizilimi (GAME_DESIGN › Maç öncesi görünürlük): yalnızca formasyon ve
   * ilk 11; roller, talimatlar, senaryolar ve yedekler gizli. Kilitten önce rakibin o an kayıtlı
   * taktiği (maça çıkabilecek kadroya uydurulmuş hâliyle), kilitten sonra dondurulmuş dizilim.
   * Rakibin kayıtlı taktiği yoksa `lineup: null` (maçta otomatik dizilim oynar).
   */
  registerRoute(app, contract.getNextOpponent, async ({ params, user }) => {
    await assertOwner(params.clubId, user?.clubId, "Yalnızca kendi maçının rakibini görebilirsin");
    const fixture = await nextFixture(params.clubId);
    if (!fixture) return null;
    const opponentClubId =
      fixture.homeClubId === params.clubId ? fixture.awayClubId : fixture.homeClubId;
    const base = { fixture: toFixture(fixture, null), opponentClubId };

    const frozen = await frozenTeam(fixture, opponentClubId);
    if (frozen) {
      const byId = new Map(frozen.players.map((p) => [p.id, p]));
      return {
        ...base,
        lineup: {
          formation: frozen.tactic.formation,
          starters: frozen.tactic.lineup.map((s) => {
            const p = byId.get(s.playerId)!;
            return {
              slot: s.slot,
              playerId: p.id,
              shirtNumber: p.shirtNumber,
              name: p.name,
              position: p.position,
            };
          }),
        },
      };
    }

    const [saved] = await db.select().from(tactics).where(eq(tactics.clubId, opponentClubId));
    const rows = await db.select().from(players).where(eq(players.clubId, opponentClubId));
    // Sakatlık maç saatine göre: maçtan önce iyileşecek oyuncu dizilimde görünür. Rakibin bu
    // kulüpten kiraladığı oyuncu bu maçta oynayamaz.
    const squad = matchSquad(rows, fixture.scheduledAt, params.clubId);
    if (!saved || squad.length < 11) return { ...base, lineup: null };
    const tactic = repairTactic(saved.tactic, squad.map(rowToInternal));
    const byId = new Map(squad.map((p) => [p.id, p]));
    return {
      ...base,
      lineup: {
        formation: tactic.formation,
        starters: tactic.lineup.map((s) => {
          const p = byId.get(s.playerId)!;
          return {
            slot: s.slot,
            playerId: p.id,
            shirtNumber: p.shirtNumber,
            name: `${p.firstName} ${p.lastName}`,
            position: p.position,
          };
        }),
      },
    };
  });

  /**
   * Rakip analizi (GAME_DESIGN › Paket 1 ayrıntıları; yalnızca kulübün sahibine): sıradaki rakibin
   * son oynanmış maçlarındaki formasyonu, skoru ve talimatları. Veri, maçtan sonra doğrulama için
   * zaten açıklanan dondurulmuş girdiden gelir; yayındaki (`live`) ve henüz oynanmamış maçların
   * girdisi burada da gizlidir. Sıradaki maç yoksa `null`.
   */
  registerRoute(app, contract.getOpponentAnalysis, async ({ params, user }) => {
    await assertOwner(params.clubId, user?.clubId, "Rakip analizini yalnızca kulübün sahibi görür");
    const fixture = await nextFixture(params.clubId);
    if (!fixture) return null;
    const opponentClubId =
      fixture.homeClubId === params.clubId ? fixture.awayClubId : fixture.homeClubId;
    const rows = await db
      .select({
        fixture: fixtures,
        homeScore: matches.homeScore,
        awayScore: matches.awayScore,
        input: matchInputs.input,
      })
      .from(fixtures)
      .innerJoin(matches, eq(matches.fixtureId, fixtures.id))
      .innerJoin(matchInputs, eq(matchInputs.fixtureId, fixtures.id))
      .where(
        and(
          eq(fixtures.status, "played"),
          official(),
          or(eq(fixtures.homeClubId, opponentClubId), eq(fixtures.awayClubId, opponentClubId)),
        ),
      )
      .orderBy(desc(fixtures.scheduledAt), desc(fixtures.round))
      .limit(OPPONENT_ANALYSIS_MATCHES);
    return {
      opponentClubId,
      matches: rows.map((r) => {
        const home = r.fixture.homeClubId === opponentClubId;
        const { tactic } = home ? r.input.home : r.input.away;
        return {
          fixtureId: r.fixture.id,
          playedAt: r.fixture.scheduledAt.toISOString(),
          againstClubId: home ? r.fixture.awayClubId : r.fixture.homeClubId,
          home,
          score: {
            for: home ? r.homeScore : r.awayScore,
            against: home ? r.awayScore : r.homeScore,
          },
          formation: tactic.formation,
          instructions: tactic.instructions,
        };
      }),
    };
  });
}
