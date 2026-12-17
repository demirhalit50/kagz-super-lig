import { TacticSchema, type NextOpponent } from "@kagz/shared";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { playersByClub } from "@/mocks/data";
import { InstructionsEditor } from "./InstructionsEditor";
import { hasFullBacks } from "./Pack3Editors";
import {
  advancedCount,
  autoFill,
  initialDraft,
  setOpponentInstructions,
  setPack3Pick,
  setPlayerInstruction,
  setPlayStyle,
  setScenarioPlayStyle,
  setTightMarking,
  swap,
  toggleScenario,
  toTactic,
  type LineupDraft,
} from "./lineup-editor";

const players = playersByClub.get("club-1")!;
const rivals = playersByClub.get("club-2")!.slice(0, 11);
const opponent = {
  opponentClubId: "club-2",
  lineup: {
    formation: "4-4-2",
    starters: rivals.map((p) => ({
      playerId: p.id,
      name: `${p.firstName} ${p.lastName}`,
      shirtNumber: p.shirtNumber,
      position: p.position,
    })),
  },
} as unknown as NextOpponent;
const base = () => autoFill(players, "4-4-2");
const saved = (d: LineupDraft) => {
  const t = toTactic(d);
  if (!("tactic" in t)) throw new Error(t.error);
  expect(TacticSchema.safeParse(t.tactic).success).toBe(true);
  return t.tactic;
};

describe("taktik paket 3 (taslak)", () => {
  it("oyun tarzı talimatı: varsayılana dönünce silinir, senaryoda ayrıca yazılır", () => {
    let d = setPlayStyle(base(), "dribbling", "free");
    expect(saved(d).instructions.dribbling).toBe("free");
    d = setPlayStyle(d, "dribbling", "balanced");
    expect(saved(d).instructions).not.toHaveProperty("dribbling");
    d = toggleScenario(d, "winning", true);
    d = setScenarioPlayStyle(d, "winning", "timeWasting", true);
    expect(saved(d).scenarios?.winning?.timeWasting).toBe(true);
    expect(advancedCount(d)).toBe(1);
  });

  it("oyuncu talimatı: normale dönen oyuncu listeden çıkar; serbest dolaş tek oyuncuda", () => {
    const [, , a, , , , , , , b] = base().slots as string[];
    let d = setPlayerInstruction(base(), a!, { positioning: "getForward", freeRole: true });
    d = setPlayerInstruction(d, b!, { focus: "shootMore" });
    d = setPlayerInstruction(d, b!, { freeRole: true });
    expect(saved(d).playerInstructions).toEqual([
      { playerId: a, positioning: "getForward" },
      { playerId: b, focus: "shootMore", freeRole: true },
    ]);
    d = setPlayerInstruction(d, a!, { positioning: undefined });
    expect(saved(d).playerInstructions).toEqual([
      { playerId: b, focus: "shootMore", freeRole: true },
    ]);
    expect(initialDraft(players, saved(d)).draft.rest.playerInstructions).toEqual(
      saved(d).playerInstructions,
    );

    // İlk 11'den çıkan oyuncunun talimatı kaydedilmez.
    const reserve = players.find((p) => !d.slots.includes(p.id) && !d.bench.includes(p.id))!;
    d = swap(d, { kind: "slot", index: 9 }, { kind: "reserve", playerId: reserve.id });
    expect(saved(d)).not.toHaveProperty("playerInstructions");
  });

  it("hedef forvet ilk 11'de değilse, çift markaj yakın markajla aynıysa kaydedilmez", () => {
    let d = setPack3Pick(base(), "targetForwardId", base().slots[10]!);
    d = setTightMarking(d, rivals[0]!.id);
    d = setPack3Pick(d, "doubleMarking", rivals[1]!.id);
    d = setOpponentInstructions(d, [{ playerId: rivals[2]!.id, action: "hardTackle" }]);
    const t = saved(d);
    expect(t.targetForwardId).toBe(d.slots[10]);
    expect(t.doubleMarking).toBe(rivals[1]!.id);
    expect(t.opponentInstructions).toHaveLength(1);
    expect(advancedCount(d)).toBe(4);

    expect(saved(setTightMarking(d, rivals[1]!.id))).not.toHaveProperty("doubleMarking");
    const reserve = players.find((p) => !d.slots.includes(p.id) && !d.bench.includes(p.id))!;
    d = swap(d, { kind: "slot", index: 10 }, { kind: "reserve", playerId: reserve.id });
    expect(saved(d)).not.toHaveProperty("targetForwardId");
  });
});

describe("taktik ekranında paket 3", () => {
  function Harness({
    pack3,
    advanced,
    formation = "4-4-2",
  }: {
    pack3: boolean;
    advanced: boolean;
    formation?: "4-4-2" | "3-5-2";
  }) {
    const [d, setD] = useState(() => autoFill(players, formation));
    return (
      <InstructionsEditor
        draft={d}
        players={players}
        opponent={opponent}
        onChange={setD}
        pack2={false}
        pack3={pack3}
        advanced={advanced}
        onAdvancedChange={() => {}}
      />
    );
  }

  it("bayrak kapalıyken ya da Temel görünümde paket 3 görünmez", () => {
    const { unmount } = render(<Harness pack3={false} advanced />);
    expect(screen.queryByRole("heading", { name: "Oyun tarzı" })).toBeNull();
    unmount();
    render(<Harness pack3 advanced={false} />);
    expect(screen.queryByRole("heading", { name: "Oyuncu talimatları" })).toBeNull();
  });

  it("beksiz dizilişte bek bindirmesinin etkisiz olduğu yazılır", () => {
    const note = /Bu dizilişte bek yok/;
    const { unmount } = render(<Harness pack3 advanced />);
    expect(screen.queryByText(note)).toBeNull();
    unmount();
    const view = render(<Harness pack3 advanced formation="3-5-2" />);
    expect(screen.getAllByText(note).length).toBeGreaterThan(0);
    view.unmount();
    expect(hasFullBacks("3-5-2")).toBe(false);
    expect(hasFullBacks("4-3-3")).toBe(true);
  });

  it("oyun tarzı, hedef forvet, oyuncu ve rakip talimatı seçilir", () => {
    render(<Harness pack3 advanced />);
    expect(screen.queryByLabelText("Hedef forvet")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Hedef forvete oyna: Evet" }));
    expect(screen.getByText(/tek kanala bağlı/)).toBeInTheDocument();
    const target = screen.getByLabelText("Hedef forvet");
    expect(within(target).getAllByRole("option")).toHaveLength(3); // motor + iki forvet

    const name = players.find((p) => p.id === base().slots[9])!;
    const label = `${name.shirtNumber ?? "–"} ${name.firstName} ${name.lastName} (${name.position})`;
    fireEvent.change(screen.getByRole("combobox", { name: `${label}: oyun tarzı` }), {
      target: { value: "shootMore" },
    });
    expect(screen.getByRole("combobox", { name: `${label}: oyun tarzı` })).toHaveValue("shootMore");

    const double = screen.getByRole("combobox", { name: "Çift markaj" });
    fireEvent.change(double, { target: { value: rivals[3]!.id } });
    const first = screen.getByRole("combobox", { name: "Rakip oyuncu 1" });
    // Aynı rakip oyuncu iki satırda seçilemez.
    fireEvent.change(first, { target: { value: rivals[4]!.id } });
    const second = screen.getByRole("combobox", { name: "Rakip oyuncu 2" });
    expect(
      within(second).queryByRole("option", { name: new RegExp(rivals[4]!.lastName) }),
    ).toBeNull();
    fireEvent.change(screen.getByRole("combobox", { name: "Rakip oyuncu 1: talimat" }), {
      target: { value: "hardTackle" },
    });
    expect(screen.getByRole("combobox", { name: "Rakip oyuncu 1: talimat" })).toHaveValue(
      "hardTackle",
    );
  });
});
