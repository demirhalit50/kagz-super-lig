import { it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { fixturesWithScores, matchDetail } from "@/mocks/data";
import { Deadline } from "@/pages/Deadline";
import { roundGoals } from "./WeeklyFilm";
import { ReplayRibbon } from "./ReplayRibbon";
import { crowdSeats, END_GAP } from "./stands";

const ms = fixturesWithScores()
  .filter((f) => f.score)
  .slice(0, 12)
  .map((f) => matchDetail(f));

it("haftalık yayın, kaydı değiştirmeden lig gollerini sırayla alır", () => {
  const saved = JSON.stringify(ms);
  const clips = roundGoals(ms);
  expect(clips.length).toBeGreaterThan(0);
  expect(clips.map((g) => g.candidate.t)).toEqual(
    ms
      .filter((m) => (m.fixture.competition ?? "league") === "league" && !m.fixture.forfeit)
      .flatMap((m) => m.events.filter((e) => e.type === "goal").map((e) => e.t)),
  );
  expect(JSON.stringify(ms) === saved).toBe(true);
  expect(
    roundGoals(ms.map((m) => ({ ...m, fixture: { ...m.fixture, forfeit: true } }))),
  ).toHaveLength(0);
});
it("pano yalnız son gün görünür, kapanışta kalkar", () => {
  const panel = (remaining: number) => renderToStaticMarkup(<Deadline remaining={remaining} />);
  expect(panel(86400001)).toBe("");
  expect(panel(86400000)).toContain("SON GÜN");
  expect(panel(990)).toContain("01");
  expect(panel(0)).toBe("");
});
it("tekrar grafiği ileri dakikadaki golü sızdırmaz", () => {
  const m = ms.find((m) => m.events.filter((e) => e.type === "goal").length > 1)!;
  const g = m.events.find((e) => e.type === "goal")!;
  const html = renderToStaticMarkup(
    <ReplayRibbon events={m.events} goal={g} angle="GOL" lineups={m.lineups} />,
  );
  expect(html).toContain(g.side === "home" ? "1 – 0" : "0 – 1");
});
it("deplasman taraftarı ayrılan blokta kalır", () => {
  const seats = crowdSeats().filter((s) => s.fan === "away");
  expect(seats.length).toBeGreaterThan(0);
  expect(seats.every((s) => s.x >= 52.5 + END_GAP && Math.abs(s.z) <= 29.5)).toBe(true);
});
