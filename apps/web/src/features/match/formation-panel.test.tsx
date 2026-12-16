import { FORMATION_LAYOUTS, type Formation, type LineupEntry } from "@kagz/shared";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { FormationPanel, averageAbility, formationOf } from "./FormationPanel";

afterEach(cleanup);

function lineup(formation: Formation, prefix: string): LineupEntry[] {
  return FORMATION_LAYOUTS[formation].map((s, slot) => ({
    slot,
    playerId: `${prefix}${slot}`,
    shirtNumber: slot + 1,
    name: `Ad ${prefix.toUpperCase()}${slot}`,
    position: s.position,
  }));
}

describe("Diziliş paneli", () => {
  it("formasyonu ilk 11'in yuva mevkilerinden bulur", () => {
    for (const f of Object.keys(FORMATION_LAYOUTS) as Formation[]) {
      expect(formationOf(lineup(f, "h"))).toBe(f);
    }
    const odd = lineup("4-4-2", "h").map((p) => ({ ...p, position: "ST" }));
    expect(formationOf(odd)).toBeNull();
  });

  it("güç ortalaması yalnızca gücü bilinen oyunculardan", () => {
    const l = lineup("4-4-2", "h");
    expect(
      averageAbility(
        l,
        new Map([
          ["h0", 60],
          ["h1", 71],
        ]),
      ),
    ).toBe(66);
    expect(averageAbility(l, undefined)).toBeNull();
  });

  it("rakibi açar; dizilişi, güçleri ve takım ortalamasını gösterir", () => {
    const home = lineup("4-4-2", "h");
    const away = lineup("4-3-3", "a");
    const abilities = new Map([...away.map((p, i) => [p.playerId, 70 + (i % 3)] as const)]);
    render(
      <FormationPanel
        lineups={{ home, away }}
        abilities={abilities}
        homeName="Ev FK"
        awayName="Dep SK"
        initialSide="away"
      />,
    );
    expect(screen.getByRole("list", { name: "Dizilim 4-3-3" })).toBeTruthy();
    expect(screen.getByRole("listitem", { name: /Ad A0, güç 70/ })).toBeTruthy();
    expect(screen.getByRole("tab", { name: /Dep SK.*4-3-3.*güç ort\. 71/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: /Ev FK/ }));
    expect(screen.getByRole("list", { name: "Dizilim 4-4-2" })).toBeTruthy();
  });

  it("oyuncu değişikliğinden sonra giren oyuncu yuvasında görünür, diziliş değişmez", () => {
    const home = lineup("4-2-3-1", "h");
    const onPitch = home.map((p) =>
      p.slot === 10 ? { ...p, playerId: "sub", name: "Giren Oyuncu", position: "CM" } : p,
    );
    render(
      <FormationPanel
        lineups={{ home, away: lineup("4-4-2", "a") }}
        onPitch={{ home: onPitch, away: lineup("4-4-2", "a") }}
        homeName="Ev FK"
        awayName="Dep SK"
      />,
    );
    expect(screen.getByRole("list", { name: "Dizilim 4-2-3-1" })).toBeTruthy();
    expect(screen.getByRole("listitem", { name: /Giren Oyuncu/ })).toBeTruthy();
  });
});
