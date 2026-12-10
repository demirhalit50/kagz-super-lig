import { minutesPlayed } from "@kagz/engine";
import type { Personality, PlayerPublic } from "@kagz/shared";
import { and, asc, desc, eq, inArray, or, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import {
  clubs,
  fixtures,
  matchEvents,
  matchInputs,
  matches,
  playingTimeRequests,
  players,
} from "../db/schema";
import { injuredAt } from "../domain/discipline";
import { queueClubEmails } from "../mail/notifications";
import { getSetting } from "../settings/service";
import { isExhibition, leagueOnly } from "./competition";

/**
 * Süre isteyen oyuncu (GAME_DESIGN › Süre isteyen oyuncu; shared `WantsPlayingTimeSchema`). Az
 * oynayan iyi oyuncu "süre istiyor" etiketi alır. Gücüne ve gelişimine etkisi yoktur; etiket
 * sürdükçe her resmî maçtan sonra morali düşer (GAME_DESIGN › Oyuncu morali; `league/morale.ts`).
 * Etiket görünür (kadro, oyuncu profili, takas tahtası), menajere mesaj gider, sosyal akış ve
 * troll bot malzeme yapar.
 *
 * Etiket `playing_time_requests` satırıdır; resmi maç kesinleşince (`jobs/matchday.ts` ›
 * `finalizeFixture`, sonuç herkese açılırken: yayındaki maçın sonucu etiketten sızmaz) güncellenir:
 * - **Kalkar:** oyuncu bu lig maçında en az `playingTime.minMinutes` dakika oynadıysa, sakatsa ya da
 *   kulübün A takımında değilse (satıldı, takas edildi, serbest kaldı, PAF'a indi). Kupa ve play-off
 *   maçında yalnızca sakatlanan ve ayrılanın etiketi kalkar.
 * - **Verilir (yalnızca lig maçından sonra):** A takım oyuncusu sakat ya da cezalı değilse, MY'si bu
 *   maça çıkan ilk 11'in MY ortalamasından yüksekse ve kulübün bu sezonki son `playingTime.matches`
 *   (medya düşkünü oyuncuda `playingTime.mediaDarlingMatches`) lig maçında toplam
 *   `playingTime.minMinutes` dakikadan az oynadıysa.
 *
 * GAME_DESIGN'da ayrıntısı olmayan seçimler (ROADMAP Notlar):
 * - "İlk 11 ortalaması": kulübün o lig maçına çıkan 11 oyuncusunun güncel MY ortalaması.
 * - Oyuncu bakılan maçların hepsinde maç kadrosunda olmalı (kilitte dondurulan girdi: o maçta
 *   kulüpte, A takımda, sakat ve cezalı değil). Yeni gelen, sakatlıktan ya da cezadan dönen oyuncu
 *   oynayamadığı maçlar için süre istemez; kulüp o sezon yeterince lig maçı oynamadıysa kimse istemez.
 * - Hükmen biten maç sayılmaz (oynanmadı). Sezon değişince etiket durur (yaz transfer döneminde
 *   takas tahtasında görünür); yeni sezonda ilk lig maçından itibaren aynı kurallarla kalkar.
 * - Yalnızca menajeri olan kulüpte verilir; bot ya da menajersiz kulübün etiketleri silinir.
 */

export interface PlayingTimeRules {
  /** Kulübün son kaç lig maçına bakılır. */
  matches: number;
  /** Medya düşkünü oyuncuda kaç maç yeter. */
  mediaDarlingMatches: number;
  /** Bakılan maçlarda toplam bu kadar dakikadan az oynayan süre ister. */
  minMinutes: number;
}

export async function playingTimeRules(db: Db): Promise<PlayingTimeRules> {
  return {
    matches: await getSetting(db, "playingTime.matches"),
    mediaDarlingMatches: await getSetting(db, "playingTime.mediaDarlingMatches"),
    minMinutes: await getSetting(db, "playingTime.minMinutes"),
  };
}

/** Kulübün oynanmış bir lig maçı (kulübün tarafı). */
export interface ClubLeagueMatch {
  fixtureId: string;
  /** Maça çıkan ilk 11. */
  eleven: readonly string[];
  /** Maç kadrosu (kilitte dondurulan girdi): o maçta oynayabilecek durumda olanlar. */
  squad: ReadonlySet<string>;
  /** Oyuncu → oynadığı dakika (oynamayan yok). */
  minutes: Readonly<Record<string, number>>;
}

export interface PlayingTimeCandidate {
  id: string;
  currentAbility: number;
  personality: Personality;
  /** Şu an sakat ya da cezalı. */
  unavailable: boolean;
}

/** Oyuncu için bakılan maç sayısı (medya düşkünü daha çabuk sesini çıkarır). */
export const playingTimeWindow = (personality: Personality, rules: PlayingTimeRules) =>
  personality === "mediaDarling" ? rules.mediaDarlingMatches : rules.matches;

/** İlk 11'in MY ortalaması; oyuncu yoksa (kayıt eksik) null. */
export function elevenAverage(abilities: readonly number[]): number | null {
  if (abilities.length === 0) return null;
  return abilities.reduce((sum, a) => sum + a, 0) / abilities.length;
}

/**
 * Oyuncu süre ister mi (saf). `recent`: kulübün bu sezonki oynanmış lig maçları, yeniden eskiye;
 * `average`: son maça çıkan ilk 11'in MY ortalaması.
 */
export function wantsPlayingTime(
  player: PlayingTimeCandidate,
  recent: readonly Pick<ClubLeagueMatch, "squad" | "minutes">[],
  average: number | null,
  rules: PlayingTimeRules,
): boolean {
  if (player.unavailable || average === null || player.currentAbility <= average) return false;
  const window = playingTimeWindow(player.personality, rules);
  if (recent.length < window) return false;
  const last = recent.slice(0, window);
  // Oynayamadığı maç (kulüpte değildi, sakattı, cezalıydı) için süre istemez.
  if (!last.every((m) => m.squad.has(player.id))) return false;
  const played = last.reduce((sum, m) => sum + (m.minutes[player.id] ?? 0), 0);
  return played < rules.minMinutes;
}

/** Mesaj kutusundaki metin (menajere; yalnızca herkese açık bilgi). */
export function playingTimeMessage(names: readonly string[], minMinutes: number) {
  const list =
    names.length <= 1
      ? (names[0] ?? "")
      : `${names.slice(0, -1).join(", ")} ve ${names[names.length - 1]}`;
  return {
    title: names.length === 1 ? `${names[0]} süre istiyor` : `${names.length} oyuncun süre istiyor`,
    body: `${list} son lig maçlarında çok az oynadı ve süre istiyor. Bir lig maçında en az ${minMinutes} dakika oynayınca etiket kalkar. Etiket sürdükçe oyuncunun morali düşer; etiketi herkes görür.`,
  };
}

/** Kulübün bu sezonki son oynanmış lig maçları (hükmen bitenler hariç), yeniden eskiye. */
async function recentLeagueMatches(
  tx: Db,
  clubId: string,
  season: number,
  limit: number,
): Promise<ClubLeagueMatch[]> {
  const rows = await tx
    .select({
      id: fixtures.id,
      homeClubId: fixtures.homeClubId,
      lineups: matches.lineups,
      homeSquad: sql<
        string[] | null
      >`jsonb_path_query_array(${matchInputs.input}, '$.home.players[*].id')`,
      awaySquad: sql<
        string[] | null
      >`jsonb_path_query_array(${matchInputs.input}, '$.away.players[*].id')`,
    })
    .from(fixtures)
    .innerJoin(matches, eq(matches.fixtureId, fixtures.id))
    .leftJoin(matchInputs, eq(matchInputs.fixtureId, fixtures.id))
    .where(
      and(
        eq(fixtures.season, season),
        leagueOnly(),
        eq(fixtures.status, "played"),
        eq(fixtures.forfeit, false),
        or(eq(fixtures.homeClubId, clubId), eq(fixtures.awayClubId, clubId)),
      ),
    )
    .orderBy(desc(fixtures.scheduledAt), desc(fixtures.round))
    .limit(limit);
  if (rows.length === 0) return [];
  const events = await tx
    .select({
      fixtureId: matchEvents.fixtureId,
      type: matchEvents.type,
      minute: matchEvents.minute,
      side: matchEvents.side,
      playerId: matchEvents.playerId,
      targetPlayerId: matchEvents.targetPlayerId,
    })
    .from(matchEvents)
    .where(
      and(
        inArray(
          matchEvents.fixtureId,
          rows.map((r) => r.id),
        ),
        inArray(matchEvents.type, ["substitution", "redCard"]),
      ),
    )
    .orderBy(asc(matchEvents.fixtureId), asc(matchEvents.seq));
  return rows.map((r) => {
    const home = r.homeClubId === clubId;
    return {
      fixtureId: r.id,
      eleven: (home ? r.lineups.home : r.lineups.away).map((p) => p.playerId),
      squad: new Set((home ? r.homeSquad : r.awaySquad) ?? []),
      minutes: minutesPlayed(
        events.filter((e) => e.fixtureId === r.id) as Parameters<typeof minutesPlayed>[0],
        r.lineups,
      ),
    };
  });
}

type FixtureRef = Pick<
  typeof fixtures.$inferSelect,
  "id" | "season" | "competition" | "homeClubId" | "awayClubId"
>;

async function updateClub(
  tx: Db,
  clubId: string,
  fixture: FixtureRef,
  rules: PlayingTimeRules,
  at: Date,
): Promise<void> {
  const league = fixture.competition === "league";
  const labeled = new Set(
    (
      await tx
        .select({ playerId: playingTimeRequests.playerId })
        .from(playingTimeRequests)
        .where(eq(playingTimeRequests.clubId, clubId))
    ).map((r) => r.playerId),
  );
  if (labeled.size === 0 && !league) return;
  const [club] = await tx
    .select({ isBot: clubs.isBot, ownerUserId: clubs.ownerUserId })
    .from(clubs)
    .where(eq(clubs.id, clubId));
  if (!club || club.isBot || club.ownerUserId === null) {
    // Bot ya da menajersiz kulüpte etiket yok.
    if (labeled.size > 0) {
      await tx.delete(playingTimeRequests).where(eq(playingTimeRequests.clubId, clubId));
    }
    return;
  }
  const squad = await tx
    .select({
      id: players.id,
      firstName: players.firstName,
      lastName: players.lastName,
      currentAbility: players.currentAbility,
      personality: players.personality,
      injuredMatches: players.injuredMatches,
      injuredUntil: players.injuredUntil,
      suspendedMatches: players.suspendedMatches,
    })
    .from(players)
    .where(and(eq(players.clubId, clubId), eq(players.squad, "first")))
    .orderBy(desc(players.currentAbility), asc(players.lastName), asc(players.id));
  const byId = new Map(squad.map((p) => [p.id, p]));

  // Kalkar: kulübün A takımından ayrıldı ya da sakat.
  const drop = new Set<string>();
  for (const id of labeled) {
    const p = byId.get(id);
    if (!p || injuredAt(p, at)) drop.add(id);
  }
  let granted: typeof squad = [];
  if (league) {
    const recent = await recentLeagueMatches(
      tx,
      clubId,
      fixture.season,
      Math.max(rules.matches, rules.mediaDarlingMatches),
    );
    const current = recent[0];
    // Sıra dışı kesinleşen eski bir maçta (olmamalı) yalnızca yukarıdaki temizlik yapılır.
    if (current?.fixtureId === fixture.id) {
      // Kalkar: bu lig maçında yeterince oynadı.
      for (const id of labeled) {
        if ((current.minutes[id] ?? 0) >= rules.minMinutes) drop.add(id);
      }
      // İlk 11'de PAF'tan tamamlanan oyuncu da olabilir: MY'ler ayrıca okunur.
      const eleven = current.eleven.length
        ? await tx
            .select({ currentAbility: players.currentAbility })
            .from(players)
            .where(inArray(players.id, [...current.eleven]))
        : [];
      const average = elevenAverage(eleven.map((p) => p.currentAbility));
      granted = squad.filter(
        (p) =>
          !labeled.has(p.id) &&
          wantsPlayingTime(
            {
              id: p.id,
              currentAbility: p.currentAbility,
              personality: p.personality,
              unavailable: injuredAt(p, at) || p.suspendedMatches > 0,
            },
            recent,
            average,
            rules,
          ),
      );
    }
  }

  if (drop.size > 0) {
    await tx
      .delete(playingTimeRequests)
      .where(
        and(
          eq(playingTimeRequests.clubId, clubId),
          inArray(playingTimeRequests.playerId, [...drop]),
        ),
      );
  }
  if (granted.length === 0) return;
  await tx
    .insert(playingTimeRequests)
    .values(granted.map((p) => ({ playerId: p.id, clubId, fixtureId: fixture.id, since: at })))
    // Başka kulüpten kalmış eski satır (oyuncu oradan ayrıldı, o kulüp henüz maç oynamadı).
    .onConflictDoUpdate({
      target: playingTimeRequests.playerId,
      set: { clubId, fixtureId: fixture.id, since: at },
    });
  // Menajere haber: etiket ilk verildiğinde, maç başına tek mesaj.
  const message = playingTimeMessage(
    granted.map((p) => `${p.firstName} ${p.lastName}`),
    rules.minMinutes,
  );
  await queueClubEmails(tx, [
    { clubId, topic: "squad", key: `playingTime:${fixture.id}`, ...message, path: "/club" },
  ]);
}

/**
 * Resmi maç kesinleşince iki kulübün "süre istiyor" etiketlerini günceller (bkz. dosya başı).
 * Maçla aynı transaction'da, oyuncuların sakatlık ve cezaları yazıldıktan sonra çağrılır. Dostluk
 * ve Salı Turnuvası maçı hiçbir şeyi değiştirmez.
 */
export async function updatePlayingTime(tx: Db, fixture: FixtureRef, at: Date): Promise<void> {
  if (isExhibition(fixture.competition)) return;
  const rules = await playingTimeRules(tx);
  for (const clubId of [fixture.homeClubId, fixture.awayClubId]) {
    await updateClub(tx, clubId, fixture, rules, at);
  }
}

export interface PlayingTimeRequest {
  playerId: string;
  clubId: string;
  /** Oyuncunun adı ve soyadı (herkese açık). */
  name: string;
  since: Date;
}

/**
 * Geçerli etiketler: oyuncu hâlâ etiketin verildiği kulübün A takımında ve sakat değil (ayrılan ya
 * da sakatlanan oyuncunun satırı kulübün sonraki maçında silinir; o zamana kadar sayılmaz).
 * Kulüp içinde MY'ye göre sıralı.
 */
async function activeRequests(
  db: Db,
  filter: { playerIds: readonly string[] } | { clubIds: readonly string[] },
  now: Date,
): Promise<PlayingTimeRequest[]> {
  const ids = "playerIds" in filter ? filter.playerIds : filter.clubIds;
  if (ids.length === 0) return [];
  const rows = await db
    .select({
      playerId: playingTimeRequests.playerId,
      clubId: playingTimeRequests.clubId,
      since: playingTimeRequests.since,
      firstName: players.firstName,
      lastName: players.lastName,
      injuredMatches: players.injuredMatches,
      injuredUntil: players.injuredUntil,
    })
    .from(playingTimeRequests)
    .innerJoin(
      players,
      and(
        eq(players.id, playingTimeRequests.playerId),
        eq(players.clubId, playingTimeRequests.clubId),
        eq(players.squad, "first"),
      ),
    )
    .where(
      "playerIds" in filter
        ? inArray(playingTimeRequests.playerId, [...ids])
        : inArray(playingTimeRequests.clubId, [...ids]),
    )
    .orderBy(desc(players.currentAbility), asc(players.lastName), asc(players.id));
  return rows
    .filter((r) => !injuredAt(r, now))
    .map((r) => ({
      playerId: r.playerId,
      clubId: r.clubId,
      name: `${r.firstName} ${r.lastName}`,
      since: r.since,
    }));
}

/** Verilen oyunculardan süre isteyenler: oyuncu → etiketin verildiği an. */
export async function playingTimeRequestsOf(
  db: Db,
  playerIds: readonly string[],
  now: Date,
): Promise<Map<string, Date>> {
  return new Map((await activeRequests(db, { playerIds }, now)).map((r) => [r.playerId, r.since]));
}

/**
 * Kulüplerin süre isteyen oyuncuları (kulüp → oyuncular, MY'ye göre). Sosyal akış ve troll bot
 * bunu malzeme yapar; yalnızca herkese açık bilgi (ad ve etiket) içerir.
 */
export async function clubPlayingTimeRequests(
  db: Db,
  clubIds: readonly string[],
  now: Date,
): Promise<Map<string, PlayingTimeRequest[]>> {
  const out = new Map<string, PlayingTimeRequest[]>();
  for (const r of await activeRequests(db, { clubIds: [...new Set(clubIds)] }, now)) {
    out.set(r.clubId, [...(out.get(r.clubId) ?? []), r]);
  }
  return out;
}

/** Oyuncuya "süre istiyor" etiketini ekler (etiketi yoksa olduğu gibi döner). */
export function withPlayingTime(
  player: PlayerPublic,
  requests: ReadonlyMap<string, Date>,
): PlayerPublic {
  const since = requests.get(player.id);
  return since ? { ...player, wantsPlayingTime: { since: since.toISOString() } } : player;
}
