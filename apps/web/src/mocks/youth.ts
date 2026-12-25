/**
 * Mock PAF takımları ve PAF ligi. Kurallar shared `youth.ts`'teki gibi: en fazla 15 kişi, 21 yaş
 * sınırı, oyuncu başına haftada bir taşıma, A takım en fazla 25. PAF skorları maç başına sabit
 * seed'le basitçe üretilir (gerçekte sunucunun basit PAF simülasyonu).
 */
import { Rng, generatePlayer } from "@kagz/engine";
import {
  POSITIONS,
  YOUTH_MAX_AGE,
  YOUTH_SQUAD_MAX,
  computeStandings,
  type AgeOutDecision,
  type PlayerPublic,
  type YouthLeague,
  type YouthLineup,
  type YouthProspects,
  type YouthResult,
  type YouthSquad,
} from "@kagz/shared";
import { clubs, leagueClubIds, fixtures, playersByClub } from "./data";
import { shortlistRefreshesAt, weekOf as shortlistWeekOf } from "./coach";
import { fillerIds, isLockedWeekly, weeklyIds } from "./economy";
import { scoutAbilityOf, weeklyCountOf } from "./scout";

const FIRST_SQUAD_MAX = 25;
const WEEK = 7 * 86_400_000;
/** Haftalar pazartesi 00:00 UTC'de döner (1970-01-05 pazartesi). */
const weekOf = (ms: number) => Math.floor((ms - Date.UTC(1970, 0, 5)) / WEEK);

interface Youth {
  player: PlayerPublic;
  joinedSeason: number;
}
/** Bu sezon gelen dört gençten ikisi avcının bulduğu, ikisi kadroyu tamamlayan dolgu genç. */
const isSeedFiller = (index: number) => index === 2 || index === 3;
const youthByClub = new Map<string, Youth[]>();
const lineups = new Map<string, YouthLineup>();
const decisions = new Map<string, Map<string, AgeOutDecision>>();
/** playerId → taşındığı hafta. */
const moved = new Map<string, number>();

/** Alınan öneriler (listeden düşer). */
const taken = new Set<string>();

const season = () => Math.max(...fixtures.map((f) => f.season));

function buildYouth(clubId: string, ci: number): Youth[] {
  const rng = new Rng(`kagz-mock-youth-${ci}`);
  // 12 genç: 4'ü bu sezon gelen 16–17'lik, 2'si sezon sonunda 21'i geçecek.
  const ages = [16, 16, 17, 17, 18, 18, 19, 19, 20, 20, 21, 21];
  return ages.map((age, i) => {
    const g = generatePlayer(rng, { position: POSITIONS[i % POSITIONS.length]!, age });
    const below = 2 + ((i * 5 + ci) % 9);
    const min = Math.max(g.currentAbility, g.potential - below);
    return {
      joinedSeason: i < 4 ? season() : season() - 1 - (i % 3),
      player: {
        id: `${clubId}-y${i + 1}`,
        clubId,
        firstName: g.firstName,
        lastName: g.lastName,
        age,
        position: g.position,
        shirtNumber: null,
        attributes: g.attributes,
        currentAbility: g.currentAbility,
        personality: g.personality,
        potentialRange: { min, max: Math.min(100, min + 18) },
      },
    };
  });
}

export function resetYouth() {
  youthByClub.clear();
  fillerIds.clear();
  weeklyIds.clear();
  taken.clear();
  clubs.forEach((c, ci) => {
    const youth = buildYouth(c.id, ci);
    youthByClub.set(c.id, youth);
    youth.forEach((y, i) => isSeedFiller(i) && fillerIds.add(y.player.id));
  });
  lineups.clear();
  decisions.clear();
  moved.clear();
}
resetYouth();

export const findYouthPlayer = (id: string) => {
  for (const list of youthByClub.values()) {
    const y = list.find((x) => x.player.id === id);
    if (y) return y.player;
  }
  return undefined;
};

export function youthSquad(clubId: string, isOwner: boolean, now = Date.now()): YouthSquad {
  const week = weekOf(now);
  const list = youthByClub.get(clubId) ?? [];
  return {
    clubId,
    season: season(),
    players: list.map((y) => ({
      player: y.player,
      isNew: y.joinedSeason === season(),
      isFiller: fillerIds.has(y.player.id),
      isWeekly: isLockedWeekly(y.player),
      agesOut: y.player.age >= YOUTH_MAX_AGE,
      movedThisWeek: moved.get(y.player.id) === week,
    })),
    lineup: isOwner ? (lineups.get(clubId) ?? null) : null,
    decisions: isOwner ? Object.fromEntries(decisions.get(clubId) ?? []) : null,
  };
}

type Fail = { ok: false; status: 400 | 404 | 409; code: string; message: string };
export type YouthOutcome = { ok: true; squad: YouthSquad } | Fail;
const fail = (status: Fail["status"], code: string, message: string): Fail => ({
  ok: false,
  status,
  code,
  message,
});

export function saveLineup(clubId: string, lineup: YouthLineup | null): YouthOutcome {
  if (lineup) {
    const ids = new Set((youthByClub.get(clubId) ?? []).map((y) => y.player.id));
    if (![...lineup.starters, ...lineup.bench].every((id) => ids.has(id))) {
      return fail(400, "invalid_lineup", "Seçilen oyuncular PAF kadrosunda değil");
    }
    lineups.set(clubId, lineup);
  } else {
    lineups.delete(clubId);
  }
  return { ok: true, squad: youthSquad(clubId, true) };
}

/**
 * Taşınan oyuncuyu kayıtlı PAF kadrosundan çıkarır. İlk 11'deyse yerine ilk yedek geçer; yedek
 * yoksa kadro otomatiğe döner.
 */
function dropFromLineup(clubId: string, playerId: string) {
  const l = lineups.get(clubId);
  if (!l) return;
  const bench = l.bench.filter((id) => id !== playerId);
  if (!l.starters.includes(playerId)) return void lineups.set(clubId, { ...l, bench });
  const [sub, ...rest] = bench;
  if (!sub) return void lineups.delete(clubId);
  lineups.set(clubId, {
    starters: l.starters.map((id) => (id === playerId ? sub : id)),
    bench: rest,
  });
}

export function movePlayer(
  clubId: string,
  playerId: string,
  to: "first" | "youth",
  now = Date.now(),
): YouthOutcome {
  const youth = youthByClub.get(clubId) ?? [];
  const first = playersByClub.get(clubId) ?? [];
  const inYouth = youth.findIndex((y) => y.player.id === playerId);
  const inFirst = first.findIndex((p) => p.id === playerId);
  if (inYouth < 0 && inFirst < 0) return fail(404, "not_found", "Oyuncu kulübünde değil");
  if ((to === "youth" && inYouth >= 0) || (to === "first" && inFirst >= 0)) {
    return fail(409, "already_there", "Oyuncu zaten orada");
  }
  const week = weekOf(now);
  if (moved.get(playerId) === week) {
    return fail(409, "moved_this_week", "Bu oyuncu bu hafta zaten taşındı");
  }
  if (to === "first") {
    if (first.length >= FIRST_SQUAD_MAX) return fail(409, "first_squad_full", "A takım dolu");
    const [y] = youth.splice(inYouth, 1);
    first.push({ ...y!.player, shirtNumber: null });
    dropFromLineup(clubId, playerId);
    decisions.get(clubId)?.delete(playerId);
  } else {
    const p = first[inFirst]!;
    if (p.age > YOUTH_MAX_AGE) return fail(409, "too_old", "PAF'a yalnızca 21 yaş ve altı");
    if (youth.length >= YOUTH_SQUAD_MAX) return fail(409, "youth_full", "PAF kadrosu dolu");
    first.splice(inFirst, 1);
    youth.push({ player: { ...p, shirtNumber: null }, joinedSeason: season() - 1 });
  }
  moved.set(playerId, week);
  return { ok: true, squad: youthSquad(clubId, true, now) };
}

/**
 * PAF oyuncusunu serbest bırak (GAME_DESIGN › PAF takım ve altyapı › Serbest bırakma): tazminat
 * yok; oyuncu PAF'tan ve maç kadrosundan çıkar (yerine ilk yedek geçer), kararı düşer.
 */
export function releaseYouth(clubId: string, playerId: string): boolean {
  const youth = youthByClub.get(clubId) ?? [];
  const i = youth.findIndex((y) => y.player.id === playerId);
  if (i < 0) return false;
  youth.splice(i, 1);
  dropFromLineup(clubId, playerId);
  decisions.get(clubId)?.delete(playerId);
  return true;
}

/** Avcının haftalık önerileri: hafta başına sabit tohumla üretilir, avcısız kulüpte boştur. */
export function youthProspects(clubId: string, now = Date.now()): YouthProspects {
  const ability = scoutAbilityOf(clubId);
  const week = shortlistWeekOf(now);
  const rng = new Rng(`kagz-mock-prospects-${clubId}-${week}`);
  const prospects = Array.from({ length: weeklyCountOf(ability) }, (_, i) => {
    const g = generatePlayer(rng, { position: rng.pick(POSITIONS), age: rng.int(16, 17) });
    const min = Math.max(g.currentAbility, g.potential - rng.int(2, 10));
    return {
      fromSeasonIntake: false,
      player: {
        id: `${clubId}-w${week}-${i + 1}`,
        clubId: null,
        firstName: g.firstName,
        lastName: g.lastName,
        age: g.age,
        position: g.position,
        shirtNumber: null,
        attributes: g.attributes,
        currentAbility: g.currentAbility,
        personality: g.personality,
        potentialRange: { min, max: Math.min(100, min + 18) },
      },
    };
  }).filter((p) => !taken.has(p.player.id));
  return {
    clubId,
    prospects,
    hasScout: ability !== null,
    refreshesAt: shortlistRefreshesAt(now),
  };
}

/** Öneriyi al: kadro doluysa seçilen genç ayrılır, yer varsa kimse bırakılmaz. */
export function acceptProspect(
  clubId: string,
  prospectId: string,
  releasePlayerId: string | null,
): YouthOutcome {
  const found = youthProspects(clubId).prospects.find((p) => p.player.id === prospectId);
  if (!found) return fail(404, "prospect_not_found", "Öneri artık yok; liste yenilenmiş olabilir");
  const youth = youthByClub.get(clubId) ?? [];
  if (youth.length >= YOUTH_SQUAD_MAX) {
    if (releasePlayerId === null) {
      return fail(409, "youth_full", "PAF kadrosu dolu; yerine gidecek genci seç");
    }
    if (!releaseYouth(clubId, releasePlayerId)) return fail(404, "not_found", "Oyuncu bulunamadı");
  }
  taken.add(prospectId);
  weeklyIds.add(prospectId);
  youth.push({ player: { ...found.player, clubId }, joinedSeason: season() });
  return { ok: true, squad: youthSquad(clubId, true) };
}

export function saveDecision(
  clubId: string,
  playerId: string,
  decision: AgeOutDecision | null,
): YouthOutcome {
  const y = (youthByClub.get(clubId) ?? []).find((x) => x.player.id === playerId);
  if (!y) return fail(404, "not_found", "Oyuncu PAF kadrosunda değil");
  if (y.player.age < YOUTH_MAX_AGE) {
    return fail(409, "not_aging_out", "Bu oyuncu sezon sonunda PAF'ta kalabilir");
  }
  const m = decisions.get(clubId) ?? new Map<string, AgeOutDecision>();
  if (decision) m.set(playerId, decision);
  else m.delete(playerId);
  decisions.set(clubId, m);
  return { ok: true, squad: youthSquad(clubId, true) };
}

/** PAF maçı: A takım fikstürüyle aynı eşleşmeler, sabit seed'li basit skor ve golcüler. */
function youthResult(f: (typeof fixtures)[number]): YouthResult {
  const rng = new Rng(`kagz-mock-youth-match-${f.id}`);
  const scorers: YouthResult["scorers"] = [];
  const goals = (clubId: string) => {
    const n = rng.int(0, 4);
    const outfield = (youthByClub.get(clubId) ?? []).filter((y) => y.player.position !== "GK");
    for (let i = 0; i < n && outfield.length; i++) {
      const p = rng.pick(outfield).player;
      scorers.push({
        playerId: p.id,
        name: `${p.firstName} ${p.lastName}`,
        clubId,
        minute: rng.int(1, 90),
      });
    }
    return n;
  };
  const score = { home: goals(f.homeClubId), away: goals(f.awayClubId) };
  return {
    homeClubId: f.homeClubId,
    awayClubId: f.awayClubId,
    score,
    scorers: scorers.sort((a, b) => a.minute - b.minute),
  };
}

export function youthLeague(): YouthLeague {
  const played = fixtures.filter((f) => f.status === "played");
  const results = new Map(played.map((f) => [f.id, youthResult(f)]));
  const rows = computeStandings(
    leagueClubIds(),
    played.map((f) => ({ ...f, score: results.get(f.id)!.score })),
  );
  const round = played.length ? Math.max(...played.map((f) => f.round)) : null;
  return {
    season: season(),
    rows,
    lastRound:
      round === null
        ? null
        : {
            round,
            results: played.filter((f) => f.round === round).map((f) => results.get(f.id)!),
          },
  };
}
