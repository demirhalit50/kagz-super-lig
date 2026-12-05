import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { GENESIS_DIGEST, drawOrder, drawSeed, genesisDigest, seasonDigest } from "./fixture-draw";

const clubs = ["c3", "c1", "c4", "c2", "c6", "c5"];

describe("doğrulanabilir fikstür kurası", () => {
  it("tohum yalnızca sezon, kulüp listesi ve önceki sezon özetine bağlı", () => {
    const seed = drawSeed(2, clubs, "ozet");
    expect(seed).toMatch(/^[0-9a-f]{64}$/);
    // Kulüplerin veriliş sırası önemsiz.
    expect(drawSeed(2, [...clubs].reverse(), "ozet")).toBe(seed);
    // Girdilerden biri değişince tohum değişir.
    expect(drawSeed(3, clubs, "ozet")).not.toBe(seed);
    expect(drawSeed(2, clubs, "baska")).not.toBe(seed);
    expect(drawSeed(2, [...clubs, "c7"], "ozet")).not.toBe(seed);
  });

  it("tohum belgelenen formülle elle hesaplanabilir", () => {
    const expected = createHash("sha256")
      .update(`kagz-fixture-draw:v1|1|c1,c2,c3,c4,c5,c6|${GENESIS_DIGEST}`)
      .digest("hex");
    expect(drawSeed(1, clubs, GENESIS_DIGEST)).toBe(expected);
  });

  it("önceki sezon özeti maç tohumlarının sırasından bağımsız", () => {
    expect(seasonDigest(["b", "a", "c"])).toBe(seasonDigest(["c", "b", "a"]));
    expect(seasonDigest(["a", "b"])).not.toBe(seasonDigest(["a", "c"]));
    expect(seasonDigest(["a", "b"])).toBe(createHash("sha256").update("a\nb").digest("hex"));
  });

  it("kura sırası: sha256(tohum:kulüp) değerine göre; aynı girdi aynı sıra", () => {
    const seed = drawSeed(1, clubs, GENESIS_DIGEST);
    const order = drawOrder(clubs, seed);
    expect([...order].sort()).toEqual([...clubs].sort());
    expect(drawOrder([...clubs].reverse(), seed)).toEqual(order);
    const byHand = [...clubs].sort((a, b) => {
      const h = (id: string) => createHash("sha256").update(`${seed}:${id}`).digest("hex");
      return h(a) < h(b) ? -1 : 1;
    });
    expect(order).toEqual(byHand);
  });

  it("farklı tohum farklı sıra verir (karıştırıyor)", () => {
    const orders = new Set(
      Array.from({ length: 20 }, (_, i) => drawOrder(clubs, drawSeed(i + 1, clubs, "x")).join(",")),
    );
    expect(orders.size).toBeGreaterThan(10);
  });
});

describe("1. sezonun kura tuzu", () => {
  it("tuz varsa genesis:<tuz>; farklı tuz farklı kura sırası verir", () => {
    const clubs = ["c1", "c2", "c3", "c4", "c5", "c6"];
    expect(genesisDigest(null)).toBe(GENESIS_DIGEST);
    expect(genesisDigest("ab12")).toBe(`${GENESIS_DIGEST}:ab12`);
    const orders = new Set(
      Array.from({ length: 10 }, (_, i) =>
        drawOrder(clubs, drawSeed(1, clubs, genesisDigest(`tuz${i}`))).join(","),
      ),
    );
    expect(orders.size).toBeGreaterThan(1);
  });
});
