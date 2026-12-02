import { Rng, generateSquad, startingElevenStrength, type GeneratedPlayer } from "@kagz/engine";
import type {
  AdminCreateBotClubBody,
  Club,
  CreateClubBody,
  CreatedBotClub,
  CreatedClub,
  User,
} from "@kagz/shared";
import { clubs, fixtures, playersByClub, publicSquad } from "./data";

/**
 * Hedef ilk 11 ortalamasına (seçilen güç) en yakın kadro: üreticinin PO ortalaması ikili aramayla
 * ayarlanır. Her denemede aynı seed kullanıldığı için sonuç deterministiktir.
 */
export function botSquad(seed: string, target: number): GeneratedPlayer[] {
  let lo = 15;
  let hi = 110;
  let best: { squad: GeneratedPlayer[]; gap: number } | null = null;
  for (let i = 0; i < 14; i++) {
    const mean = (lo + hi) / 2;
    const squad = generateSquad(new Rng(seed), { potentialMean: mean });
    const strength = startingElevenStrength(squad);
    const gap = Math.abs(strength - target);
    if (!best || gap < best.gap) best = { squad, gap };
    if (strength < target) lo = mean;
    else hi = mean;
  }
  return best!.squad;
}

export type BotOutcome =
  { ok: true; created: CreatedBotClub } | { ok: false; status: 409; code: string; message: string };

/** Admin bot takım oluşturur: sonraki sezon lige katılır (mock'ta sezon hep sürüyor). */
export function createBotClub(
  body: AdminCreateBotClubBody,
  target: number,
  maxClubs: number,
): BotOutcome {
  const same = (a: string, b: string) => a.toLocaleLowerCase("tr") === b.toLocaleLowerCase("tr");
  if (clubs.some((c) => same(c.name, body.name) || same(c.shortName, body.shortName))) {
    return {
      ok: false,
      status: 409,
      code: "club_name_taken",
      message: "Bu ad ya da kısaltma başka bir kulüpte",
    };
  }
  if (clubs.length >= maxClubs) {
    return {
      ok: false,
      status: 409,
      code: "league_full",
      message: `Ligde en fazla ${maxClubs} kulüp olabilir`,
    };
  }
  const joinsSeason = (fixtures[0]?.season ?? 0) + 1;
  const ids = new Set(clubs.map((c) => c.id));
  let n = clubs.length + 1;
  while (ids.has(`club-${n}`)) n++;
  const { strength, ...fields } = body;
  const club: Club = {
    ...fields,
    shortName: fields.shortName.toLocaleUpperCase("tr"),
    id: `club-${n}`,
    ownerName: null,
    isBot: true,
    joinsSeason,
  };
  const squad = botSquad(`bot:${club.name}`, target);
  clubs.push(club);
  playersByClub.set(club.id, publicSquad(club.id, squad, n));
  return {
    ok: true,
    created: {
      club,
      strength,
      startingElevenAbility: Math.round(startingElevenStrength(squad) * 10) / 10,
      playerCount: squad.length,
      joinsSeason,
    },
  };
}

/** Ligde oynayan kulüplerin ilk 11 ortalaması (kurulan kulübün hedef gücü). */
export function leagueAverageStrength(): number {
  const playing = clubs.filter((c) => c.joinsSeason === undefined);
  const values = playing.map((c) => startingElevenStrength(playersByClub.get(c.id) ?? []));
  return values.reduce((a, b) => a + b, 0) / Math.max(1, values.length);
}

/**
 * Menajer kendi kulübünü kurar (GAME_DESIGN › Kulüp kurma). Mock'ta sezon hep sürdüğü için kulüp
 * bir sonraki sezondan katılır; gerçek sunucuda hiç sezon başlamadıysa ilk sezona girer.
 */
export function createOwnClub(
  body: CreateClubBody,
  user: User,
  maxClubs: number,
): { ok: true; created: CreatedClub } | { ok: false; status: 409; code: string; message: string } {
  const same = (a: string, b: string) => a.toLocaleLowerCase("tr") === b.toLocaleLowerCase("tr");
  if (clubs.some((c) => same(c.name, body.name) || same(c.shortName, body.shortName))) {
    return {
      ok: false,
      status: 409,
      code: "club_name_taken",
      message: "Bu ad ya da kısaltma başka bir kulüpte",
    };
  }
  if (clubs.length >= maxClubs) {
    return {
      ok: false,
      status: 409,
      code: "league_full",
      message: `Ligde en fazla ${maxClubs} kulüp olabilir`,
    };
  }
  const ids = new Set(clubs.map((c) => c.id));
  let n = clubs.length + 1;
  while (ids.has(`club-${n}`)) n++;
  const season = fixtures[0]?.season;
  const club: Club = {
    ...body,
    shortName: body.shortName.toLocaleUpperCase("tr"),
    id: `club-${n}`,
    ownerName: user.displayName,
    isBot: false,
    ...(season !== undefined ? { joinsSeason: season + 1 } : {}),
  };
  const squad = botSquad(`club:${club.name}`, leagueAverageStrength());
  clubs.push(club);
  playersByClub.set(club.id, publicSquad(club.id, squad, n));
  return {
    ok: true,
    created: {
      club,
      startingElevenAbility: Math.round(startingElevenStrength(squad) * 10) / 10,
      playerCount: squad.length,
    },
  };
}
