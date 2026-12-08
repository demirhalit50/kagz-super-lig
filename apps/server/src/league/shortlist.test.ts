import { describe, expect, it, vi } from "vitest";
import { shortlistRefreshesAt, shortlistSeed, shortlistStale } from "./shortlist";

// Bu dosya tohum üretiminin gerçeğini sınar (testlerde sabit tohum: src/test/setup.ts).
vi.unmock("./shortlist");

const DAY = 86_400_000;
const generatedAt = new Date("2026-12-04T19:00:00Z");
const row = { clubId: "c", kind: "coach" as const, generation: "2:5", generatedAt, signedAt: null };

describe("aday listesinin haftası", () => {
  const friday = new Date("2026-12-11T19:00:00Z");

  it("sezon içinde: hafta değişince (gelişim hesaplanınca) eskir, saate bakılmaz", () => {
    const week = { generation: "2:5", weekEndsAt: friday };
    expect(shortlistStale(row, week, new Date(generatedAt.getTime() + 20 * DAY))).toBe(false);
    expect(shortlistStale(row, { ...week, generation: "2:6" }, generatedAt)).toBe(true);
    expect(shortlistRefreshesAt(row, week)).toEqual(friday);
  });

  it("sezon dışında (oynanacak lig maçı yok): üretildikten 7 gün sonra eskir", () => {
    const week = { generation: "2:5", weekEndsAt: null };
    expect(shortlistStale(row, week, new Date(generatedAt.getTime() + 7 * DAY - 1))).toBe(false);
    expect(shortlistStale(row, week, new Date(generatedAt.getTime() + 7 * DAY))).toBe(true);
    expect(shortlistRefreshesAt(row, week)).toEqual(new Date(generatedAt.getTime() + 7 * DAY));
    // Yeni sezon başlayınca hafta değişir.
    expect(shortlistStale(row, { generation: "3:0", weekEndsAt: friday }, generatedAt)).toBe(true);
  });
});

it("gerçek aday listesi tohumu rastgeledir (128 bit, hex)", () => {
  const [a, b] = [shortlistSeed(), shortlistSeed()];
  expect(a).toMatch(/^[0-9a-f]{32}$/);
  expect(b).not.toBe(a);
});
