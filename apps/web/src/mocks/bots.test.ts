import { startingElevenStrength } from "@kagz/engine";
import { describe, expect, it } from "vitest";
import { botSquad } from "./bots";

describe("bot kadrosu", () => {
  it("seçilen güce yakın kurulur, seviyeler sırayla güçlenir, deterministiktir", () => {
    const targets = [45, 52, 58, 64, 70];
    const got = targets.map((t) => startingElevenStrength(botSquad("bot:deneme", t)));
    got.forEach((g, i) => expect(Math.abs(g - targets[i]!)).toBeLessThan(2.5));
    for (let i = 1; i < got.length; i++) expect(got[i]!).toBeGreaterThan(got[i - 1]!);
    expect(botSquad("bot:deneme", 58)).toEqual(botSquad("bot:deneme", 58));
  });
});
