import { describe, expect, it } from "vitest";
import { renderFakeNews, trollPrice, trollProblem, type TrollRules } from "./trolls";

const rules: TrollRules = {
  prices: {
    managerNickname: 300,
    playerNickname: 300,
    emblemScribble: 500,
    stadiumName: 500,
    pinkKit: 700,
    fakeNews: 800,
  },
  anonMultiplier: 2,
  shieldPrice: 800,
  shieldHours: 48,
  mirrorPrice: 1200,
  mirrorHours: 72,
  fakeNewsRevealHours: 24,
  nicknameMaxLength: 24,
  stadiumNameMaxLength: 40,
  extraMaxLength: 120,
};

describe("trol", () => {
  it("fiyat: süreyle artar, anonim iki kat, yalan haber hep 24 saat", () => {
    expect(trollPrice("pinkKit", 24, false, rules)).toBe(700);
    expect(trollPrice("pinkKit", 48, false, rules)).toBe(1050);
    expect(trollPrice("pinkKit", 72, true, rules)).toBe(2800);
    expect(trollPrice("fakeNews", 72, false, rules)).toBe(800);
  });
  it("kurallar ve küfür filtresi", () => {
    const b = { targetClubId: "c2", hours: 24 as const, anonymous: false };
    expect(trollProblem({ ...b, kind: "managerNickname", text: "Tahta Bacak" }, rules)).toBeNull();
    expect(trollProblem({ ...b, kind: "managerNickname", text: " " }, rules)).toMatch(/Lakap/);
    expect(trollProblem({ ...b, kind: "playerNickname", text: "Kel" }, rules)).toMatch(/Oyuncu/);
    expect(trollProblem({ ...b, kind: "stadiumName", text: "amk arena" }, rules)).toMatch(
      /uygunsuz/,
    );
    expect(trollProblem({ ...b, kind: "fakeNews", templateId: "leave" }, rules)).toMatch(/Oyuncu/);
    expect(trollProblem({ ...b, kind: "fakeNews", templateId: "crisis" }, rules)).toBeNull();
    expect(trollProblem({ ...b, kind: "pinkKit" }, rules)).toBeNull();
  });
  it("yalan haber kalıbı", () => {
    const n = { manager: "Halit", club: "Boğaziçi", player: "Ali Kaya" };
    expect(renderFakeNews("resign", n)).toBe("Halit istifayı düşünüyor");
    expect(renderFakeNews("leave", { ...n, player: null })).toBeNull();
  });
});
