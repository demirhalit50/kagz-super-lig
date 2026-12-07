import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { generateMatchSeed, hashSeed, verifySeed } from "../domain/commit-reveal";

const expected = (n: number) => createHash("sha256").update(`kagz-test-seed:${n}`).digest("hex");

describe("test kurulumu", () => {
  it("maç tohumları sabit ve sıralıdır; özet ve doğrulama gerçektir", () => {
    const seeds = [generateMatchSeed(), generateMatchSeed(), generateMatchSeed()];
    expect(seeds).toEqual([expected(0), expected(1), expected(2)]);
    expect(verifySeed(seeds[0]!, hashSeed(seeds[0]!))).toBe(true);
    expect(verifySeed(seeds[1]!, hashSeed(seeds[0]!))).toBe(false);
  });
});
