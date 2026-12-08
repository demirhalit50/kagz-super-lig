import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { drawTournament, tournamentDrawSeed } from "./tournament-draw";

const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");
const startsAt = new Date("2030-01-01T18:00:00.000Z");
const club = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const never = (n: number) => ({ clubId: club(n), lastPlayedAt: null });
const range = (count: number, from = 1) => Array.from({ length: count }, (_, i) => from + i);

/** Belgedeki tarifin bağımsız hesabı (shared `tournament.ts`). */
const orderBy = (ids: string[], drawSeed: string, part: "select" | "bracket") => {
  const key = (id: string) => sha256(`${drawSeed}:${part}:${id}`);
  return [...ids].sort((a, b) => (key(a) < key(b) ? -1 : 1));
};

describe("Salı Turnuvası kurası", () => {
  it("kura tohumu belgedeki formüldür ve katılanların sırasından bağımsızdır", () => {
    const ids = [club(3), club(1), club(2)];
    const expected = sha256(
      `kagz-tournament-draw:v1|2030-01-01T18:00:00.000Z|${club(1)},${club(2)},${club(3)}|tohum`,
    );
    expect(tournamentDrawSeed(startsAt, ids, "tohum")).toBe(expected);
    expect(tournamentDrawSeed(startsAt, [...ids].reverse(), "tohum")).toBe(expected);
    expect(tournamentDrawSeed(startsAt, ids, "baska")).not.toBe(expected);
  });

  it("4'ten az kulüple turnuva yok; 4–7 kulüple 4, 8 ve üstüyle 8 kulüp oynar", () => {
    const draw = (count: number) =>
      drawTournament({ startsAt, seed: "tohum", entrants: range(count).map(never) });
    expect(draw(3)).toBeNull();
    expect(draw(4)).toMatchObject({ size: 4, left: [] });
    expect(draw(7)!.size).toBe(4);
    expect(draw(7)!.left).toHaveLength(3);
    expect(draw(8)).toMatchObject({ size: 8, left: [] });
    expect(draw(11)!.size).toBe(8);
    expect(draw(11)!.left).toHaveLength(3);
  });

  it("eşleşme sırası kura tohumundan yeniden hesaplanır", () => {
    const entrants = range(8).map(never);
    const ids = entrants.map((e) => e.clubId);
    const draw = drawTournament({ startsAt, seed: "tohum", entrants })!;
    expect(draw.drawSeed).toBe(tournamentDrawSeed(startsAt, ids, "tohum"));
    expect(draw.order).toEqual(orderBy(ids, draw.drawSeed, "bracket"));
    expect([...draw.order].sort()).toEqual([...ids].sort());
    // Aynı girdi aynı kura; başka tohum başka kura.
    expect(drawTournament({ startsAt, seed: "tohum", entrants })).toEqual(draw);
    expect(drawTournament({ startsAt, seed: "baska", entrants })!.order).not.toEqual(draw.order);
  });

  it("yer yetmezse en uzun süredir oynamayanlar girer; eşitlikte seçim sırası belirler", () => {
    const day = (n: number) => new Date(startsAt.getTime() - n * 86_400_000);
    const entrants = [
      // Geçen hafta oynayan üç kulüp.
      ...range(3).map((n) => ({ clubId: club(n), lastPlayedAt: day(7) })),
      // Üç hafta önce oynayan bir kulüp ve hiç oynamamış altı kulüp.
      { clubId: club(4), lastPlayedAt: day(21) },
      ...range(6, 5).map(never),
    ];
    const draw = drawTournament({ startsAt, seed: "tohum", entrants })!;
    expect(draw.size).toBe(8);
    // Hiç oynamayanlar ve en eski oynayan kesin girer.
    for (const n of range(7, 4)) expect(draw.order).toContain(club(n));
    // Geçen hafta oynayan üç kulüpten biri girer: seçim sırasında en öndeki.
    const lastWeek = range(3).map(club);
    const ids = entrants.map((e) => e.clubId);
    const ranked = orderBy(ids, draw.drawSeed, "select").filter((id) => lastWeek.includes(id));
    expect(draw.order).toContain(ranked[0]);
    expect(draw.left).toEqual(ranked.slice(1));
    expect(draw.order).toEqual(
      orderBy(
        ids.filter((id) => !draw.left.includes(id)),
        draw.drawSeed,
        "bracket",
      ),
    );
  });
});
