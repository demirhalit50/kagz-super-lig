import {
  GOALKEEPING_ATTRIBUTES,
  attributeValue,
  type AttributeKey,
  type AttributeTraining,
  type AttributeTrainingErrorCode,
  type AttributeTrainingResult,
  type PlayerPublic,
  type SaveAttributeTrainingBody,
} from "@kagz/shared";
import { playersByClub } from "./data";
import { youthSquad } from "./youth";

/**
 * Mock özellik antrenmanı (GAME_DESIGN › Özellik antrenmanı): sunucuyla aynı kurallar (6 puan, en
 * çok 3 oyuncu, bütün puanlarla 28 antrenman günü). Mock'ta gün işlemez; ilerleme sabit kalır.
 */
const RULES = { points: 6, maxPlayers: 3, daysAtFullPoints: 28 };

interface Program {
  playerId: string;
  attribute: AttributeKey;
  points: number;
  progress: number;
  startedAt: string;
}

const programs = new Map<string, Map<string, Program>>();
const results = new Map<string, AttributeTrainingResult[]>();

function rosterOf(clubId: string): [PlayerPublic, "first" | "paf"][] {
  const first = (playersByClub.get(clubId) ?? []).map(
    (p) => [p, "first"] as [PlayerPublic, "first"],
  );
  const paf = youthSquad(clubId, true).players.map(
    (y) => [y.player, "paf"] as [PlayerPublic, "paf"],
  );
  return [...first, ...paf];
}

const daysLeft = (p: Program) =>
  Math.max(
    0,
    Math.ceil(((1 - p.progress) * RULES.points * RULES.daysAtFullPoints) / p.points - 1e-9),
  );

/** Testler için: ilk hâl (kulüp 1'de yarısı bitmiş bir antrenman ve bir biten antrenman). */
export function resetAttributeTraining() {
  programs.clear();
  results.clear();
  const roster = rosterOf("club-1");
  const young = roster
    .filter(([p, squad]) => squad === "first" && p.position !== "GK" && p.age <= 23)
    .map(([p]) => p);
  const [a, b] = young;
  if (a) {
    programs.set(
      "club-1",
      new Map([
        [
          a.id,
          {
            playerId: a.id,
            attribute: "pace",
            points: 3,
            progress: 0.4,
            startedAt: "2026-11-20T09:00:00.000Z",
          },
        ],
      ]),
    );
  }
  if (b) {
    results.set("club-1", [
      {
        playerId: b.id,
        firstName: b.firstName,
        lastName: b.lastName,
        attribute: "passing",
        outcome: "improved",
        day: "2026-11-30",
      },
    ]);
  }
}
resetAttributeTraining();

export function mockAttributeTraining(clubId: string): AttributeTraining {
  const roster = new Map(rosterOf(clubId).map(([p, squad]) => [p.id, { p, squad }]));
  const list = [...(programs.get(clubId)?.values() ?? [])].filter((x) => roster.has(x.playerId));
  return {
    clubId,
    ...RULES,
    programs: list.map((x) => {
      const { p, squad } = roster.get(x.playerId)!;
      return {
        playerId: p.id,
        firstName: p.firstName,
        lastName: p.lastName,
        position: p.position,
        squad,
        attribute: x.attribute,
        value: attributeValue(p.attributes, x.attribute),
        points: x.points,
        progress: x.progress,
        daysLeft: daysLeft(x),
        startedAt: x.startedAt,
      };
    }),
    recent: results.get(clubId) ?? [],
  };
}

type Outcome =
  | { ok: true; state: AttributeTraining }
  | {
      ok: false;
      status: 404 | 409;
      code: AttributeTrainingErrorCode | "not_found";
      message: string;
    };

export function saveMockAttributeTraining(
  clubId: string,
  playerId: string,
  body: SaveAttributeTrainingBody,
): Outcome {
  const player = rosterOf(clubId).find(([p]) => p.id === playerId)?.[0];
  if (!player) return { ok: false, status: 404, code: "not_found", message: "Oyuncu bulunamadı" };
  if (
    player.position !== "GK" &&
    (GOALKEEPING_ATTRIBUTES as readonly string[]).includes(body.attribute)
  ) {
    return {
      ok: false,
      status: 409,
      code: "goalkeeping_attribute",
      message: "Saha oyuncusu kalecilik özelliği çalışamaz",
    };
  }
  if (attributeValue(player.attributes, body.attribute) >= 20) {
    return {
      ok: false,
      status: 409,
      code: "attribute_maxed",
      message: "Bu özellik zaten en üstte",
    };
  }
  const club = programs.get(clubId) ?? new Map<string, Program>();
  const others = [...club.values()].filter((x) => x.playerId !== playerId);
  if (others.length + 1 > RULES.maxPlayers) {
    return {
      ok: false,
      status: 409,
      code: "too_many_players",
      message: `Aynı anda en çok ${RULES.maxPlayers} oyuncu özellik antrenmanı yapabilir`,
    };
  }
  const free = RULES.points - others.reduce((s, x) => s + x.points, 0);
  if (body.points > free) {
    return {
      ok: false,
      status: 409,
      code: "not_enough_points",
      message: `Boşta ${free} antrenman puanın var`,
    };
  }
  const existing = club.get(playerId);
  club.set(
    playerId,
    existing && existing.attribute === body.attribute
      ? { ...existing, points: body.points }
      : {
          playerId,
          attribute: body.attribute,
          points: body.points,
          progress: 0,
          startedAt: new Date().toISOString(),
        },
  );
  programs.set(clubId, club);
  return { ok: true, state: mockAttributeTraining(clubId) };
}

export function cancelMockAttributeTraining(clubId: string, playerId: string): Outcome {
  if (!programs.get(clubId)?.delete(playerId)) {
    return { ok: false, status: 404, code: "not_found", message: "Özellik antrenmanı bulunamadı" };
  }
  return { ok: true, state: mockAttributeTraining(clubId) };
}
