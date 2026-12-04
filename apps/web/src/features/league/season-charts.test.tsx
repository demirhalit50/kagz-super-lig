import { computeStandings, type Fixture } from "@kagz/shared";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { BudgetChart, budgetDomain } from "@/features/finance/BudgetChart";
import { budgetSeries } from "@/features/finance/budget-series";
import { teamComparison } from "@/features/tactic/OpponentAnalysisCard";
import { teamProfile } from "@/features/player/attribute-profile";
import { RadarChart } from "@/features/player/AttributeRadar";
import { fixturesWithScores, playersByClub } from "@/mocks/data";
import { SeasonPositionChart } from "./SeasonPositionChart";
import { seasonPositions } from "./season-positions";

afterEach(cleanup);

describe("takım altıgeni", () => {
  const squad = playersByClub.get("club-1")!;
  const other = playersByClub.get("club-2")!;

  it("saha oyuncularının ortalaması (ham ölçek); kaleci sayılmaz", () => {
    const field = squad.filter((p) => p.position !== "GK").slice(0, 3);
    const keeper = squad.find((p) => p.position === "GK")!;
    const withKeeper = teamProfile([...field, keeper])!;
    expect(withKeeper).toEqual(teamProfile(field));
    expect(withKeeper).toHaveLength(6);
    for (const p of withKeeper) {
      expect(p.value).toBeGreaterThanOrEqual(1);
      expect(p.value).toBeLessThanOrEqual(20);
    }
    expect(teamProfile([keeper])).toBeNull();
  });

  it("rakipte MY'si en yüksek 10 saha oyuncusu sayılır", () => {
    const strongest = other
      .filter((p) => p.position !== "GK")
      .sort((a, b) => b.currentAbility - a.currentAbility)
      .slice(0, 10);
    const t = teamComparison(squad.slice(0, 11), other)!;
    expect(t.theirs).toEqual(teamProfile(strongest));
    expect(t.mine).toEqual(teamProfile(squad.slice(0, 11)));
  });

  it("değerler 100 üzerinden tam sayı yazılır", () => {
    const a = [{ key: "pace", label: "Hız", value: 12.4 }];
    const b = [{ key: "pace", label: "Hız", value: 11 }];
    render(<RadarChart a={a} b={b} label="Takım altıgeni" />);
    expect(screen.getByRole("img").getAttribute("aria-label")).toBe(
      "Takım altıgeni: Hız 62. Karşılaştırılan: Hız 55",
    );
  });
});

describe("sezon sıra grafiği", () => {
  const club = "club-1";
  const fixtures = fixturesWithScores();

  it("her oynanmış hafta için o haftaya kadarki puan tablosundaki sıra", () => {
    const points = seasonPositions(club, fixtures, undefined);
    const playedRounds = new Set(fixtures.filter((f) => f.status === "played").map((f) => f.round));
    expect(points.map((p) => p.round)).toEqual([...playedRounds].sort((a, b) => a - b));
    const last = points.at(-1)!;
    const ids = [...new Set(fixtures.flatMap((f) => [f.homeClubId, f.awayClubId]))];
    const table = computeStandings(ids, fixtures);
    expect(last.position).toBe(table.find((r) => r.clubId === club)!.position);
    expect(last.points).toBe(table.find((r) => r.clubId === club)!.points);
  });

  it("kupa maçları ve başka ligin maçları sayılmaz; maçı olmayan kulüpte boş", () => {
    const played = fixtures.find((f) => f.status === "played" && f.homeClubId === club)!;
    const cup: Fixture = {
      ...played,
      id: "cup-x",
      competition: "cup",
      round: 1,
      score: { home: 9, away: 0 },
    };
    expect(seasonPositions(club, [...fixtures, cup], undefined)).toEqual(
      seasonPositions(club, fixtures, undefined),
    );
    expect(seasonPositions(club, fixtures, "first")).toEqual([]);
  });

  it("son hafta seçili; dokununca o hafta yazılır", () => {
    const points = [
      { round: 1, position: 5, points: 0 },
      { round: 2, position: 2, points: 3 },
      { round: 3, position: 1, points: 6 },
    ];
    render(<SeasonPositionChart points={points} clubCount={12} />);
    expect(screen.getByText("3. hafta · 1. sıra · 6 puan")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "1. hafta: 5. sıra, 0 puan" }));
    expect(screen.getByText("1. hafta · 5. sıra · 0 puan")).toBeInTheDocument();
  });
});

describe("bütçe seyri", () => {
  const tx = (at: string, amount: number) => ({ at, amount });

  it("gün gün toplanır ve bugünkü bütçede biter", () => {
    const s = budgetSeries(1_300, [
      tx("2026-11-03T10:00:00Z", -200),
      tx("2026-11-03T08:00:00Z", 500),
      tx("2026-11-01T09:00:00Z", 1_000),
    ]);
    expect(s.map((p) => [p.day, p.balance, p.change])).toEqual([
      ["2026-11-01", 1_000, 1_000],
      ["2026-11-03", 1_300, 300],
    ]);
  });

  it("İstanbul gece yarısından sonrası ertesi gün sayılır", () => {
    const s = budgetSeries(0, [tx("2026-11-01T21:30:00Z", 10), tx("2026-11-01T20:30:00Z", -10)]);
    expect(s.map((p) => p.day)).toEqual(["2026-11-01", "2026-11-02"]);
  });

  it("eksen verinin aralığına göre; bütçe eksiye düşmediyse 0'ın altına inmez", () => {
    const [lo, hi] = budgetDomain([20_000_000, 20_400_000]);
    expect(lo).toBeGreaterThan(19_000_000);
    expect(lo).toBeLessThan(20_000_000);
    expect(hi).toBeGreaterThan(20_400_000);
    expect(budgetDomain([0, 1_000])[0]).toBe(0);
    expect(budgetDomain([-200, 1_000])[0]).toBeLessThan(-200);
  });

  it("ok tuşlarıyla gün seçilir", () => {
    const s = budgetSeries(1_300, [
      tx("2026-11-03T08:00:00Z", 300),
      tx("2026-11-01T09:00:00Z", 1_000),
    ]);
    render(<BudgetChart points={s} />);
    const slider = screen.getByRole("slider", { name: "Bütçe seyri" });
    expect(slider).toHaveAttribute("aria-valuenow", "1");
    fireEvent.keyDown(slider, { key: "ArrowLeft" });
    expect(slider).toHaveAttribute("aria-valuenow", "0");
    expect(slider.getAttribute("aria-valuetext")).toContain("€1 bin");
  });
});
