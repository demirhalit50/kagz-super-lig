import {
  ALL_ATTRIBUTES,
  GOALKEEPING_ATTRIBUTES,
  type PlayerPublic,
  type TrainingReport,
  type TrainingReportEntry,
} from "@kagz/shared";
import { playersByClub } from "./data";
import { youthSquad } from "./youth";

/** Lig saat diliminde bugünün günü (YYYY-MM-DD). */
const today = (now: number) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date(now));

const hashOf = (id: string) => [...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 9973, 7);

/**
 * Mock günlük antrenman raporu (GAME_DESIGN › Günlük gelişim): 24 yaş ve altı oyuncuların bir
 * kısmında bir iki özellik +1, birkaçında MY de +1. Ekranı geliştirmek için deterministik; sunucu
 * gerçek günlük kayıtlardan hesaplar, buradaki sayılar oyun kuralı değildir.
 */
export function mockTrainingReport(clubId: string, now = Date.now()): TrainingReport {
  const first = playersByClub.get(clubId) ?? [];
  const paf = youthSquad(clubId, true, now).players.map((y) => y.player);
  const roster: [PlayerPublic, TrainingReportEntry["squad"]][] = [
    ...first.map((p) => [p, "first"] as [PlayerPublic, "first"]),
    ...paf.map((p) => [p, "paf"] as [PlayerPublic, "paf"]),
  ];
  const players: TrainingReportEntry[] = [];
  for (const [p, squad] of roster) {
    const hash = hashOf(p.id);
    if (p.age > 24 || hash % 3 !== 0) continue;
    const keys = ALL_ATTRIBUTES.filter((k) =>
      p.position === "GK" ? true : !(GOALKEEPING_ATTRIBUTES as readonly string[]).includes(k),
    );
    const changes: TrainingReportEntry["changes"] = {};
    // Bir günde özellik bir ara puan (0,2; ekranda +1) artar.
    for (let n = 0; n < 1 + (hash % 2); n++) changes[keys[(hash * (n + 5)) % keys.length]!] = 0.2;
    players.push({
      playerId: p.id,
      firstName: p.firstName,
      lastName: p.lastName,
      position: p.position,
      squad,
      currentAbility: p.currentAbility,
      abilityChange: hash % 4 === 0 ? 1 : 0,
      changes,
    });
  }
  players.sort(
    (a, b) => b.abilityChange - a.abilityChange || a.lastName.localeCompare(b.lastName, "tr"),
  );
  return { clubId, day: today(now), trained: roster.length, players };
}
