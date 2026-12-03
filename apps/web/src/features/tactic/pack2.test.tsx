import { FORMATION_LAYOUTS, TacticSchema } from "@kagz/shared";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { playersByClub } from "@/mocks/data";
import { InstructionsEditor } from "./InstructionsEditor";
import {
  advancedCount,
  autoFill,
  initialDraft,
  scenarioShape,
  setScenarioFormation,
  setScenarioSetPiece,
  setSetPiece,
  setTaker,
  swap,
  swapScenarioSlots,
  toggleScenario,
  toTactic,
  type LineupDraft,
} from "./lineup-editor";

const players = playersByClub.get("club-1")!;
const base = () => autoFill(players, "4-4-2");
const saved = (d: LineupDraft) => {
  const t = toTactic(d);
  if (!("tactic" in t)) throw new Error(t.error);
  expect(TacticSchema.safeParse(t.tactic).success).toBe(true);
  return t.tactic;
};

describe("taktik paket 2 (taslak)", () => {
  it("duran top talimatı: varsayılana dönünce silinir, senaryoda ayrıca yazılır", () => {
    let d = setSetPiece(base(), "corners", "farPost");
    expect(saved(d).instructions.corners).toBe("farPost");
    d = setSetPiece(d, "corners", "mixed");
    expect(saved(d).instructions).not.toHaveProperty("corners");
    d = toggleScenario(d, "drawingLate", true);
    d = setScenarioSetPiece(d, "drawingLate", "freeKicks", "shoot");
    expect(saved(d).scenarios?.drawingLate?.freeKicks).toBe("shoot");
    expect(advancedCount(d)).toBe(2); // açık paket 2 senaryosu + senaryodaki talimat
  });

  it("senaryo formasyonu aynı 11'le kurulur, yuvalar değişir; senaryo kapalıysa kaydedilmez", () => {
    let d = toggleScenario(base(), "losing", true);
    d = setScenarioFormation(d, "losing", "4-3-3", players);
    const shape = scenarioShape(d, "losing", players)!;
    expect(shape.formation).toBe("4-3-3");
    expect(new Set(shape.lineup.map((s) => s.playerId))).toEqual(new Set(d.slots));
    expect(shape.lineup.map((s) => s.role)).toEqual(FORMATION_LAYOUTS["4-3-3"].map((s) => s.role));

    const a = shape.lineup.find((s) => s.slot === 9)!.playerId;
    const b = shape.lineup.find((s) => s.slot === 10)!.playerId;
    d = swapScenarioSlots(d, "losing", 9, 10, players);
    const after = scenarioShape(d, "losing", players)!;
    expect(after.lineup.find((s) => s.slot === 9)!.playerId).toBe(b);
    expect(after.lineup.find((s) => s.slot === 10)!.playerId).toBe(a);
    expect(saved(d).scenarioShapes?.losing?.formation).toBe("4-3-3");

    // Aynı formasyon seçilirse ya da senaryo kapanırsa formasyon kaydedilmez.
    expect(setScenarioFormation(d, "losing", "4-4-2", players).rest.scenarioShapes).toBeUndefined();
    expect(saved(toggleScenario(d, "losing", false))).not.toHaveProperty("scenarioShapes");
  });

  it("senaryo formasyonunda kaleci 0. yuvada kalır, yer değiştiremez", () => {
    // Kaleci yuvasına kaleci olmayan biri konsa bile senaryoda o kalır.
    let d = swap(base(), { kind: "slot", index: 0 }, { kind: "slot", index: 5 });
    d = toggleScenario(d, "losing", true);
    d = setScenarioFormation(d, "losing", "3-4-3", players);
    const keeper = d.slots[0];
    expect(scenarioShape(d, "losing", players)!.lineup.find((s) => s.slot === 0)!.playerId).toBe(
      keeper,
    );
    const after = swapScenarioSlots(d, "losing", 0, 4, players);
    expect(after).toBe(d);
    expect(saved(d).scenarioShapes?.losing?.lineup.find((s) => s.slot === 0)?.playerId).toBe(
      keeper,
    );
  });

  it("ilk 11 değişince senaryo formasyonu yeni 11'le yeniden kurulur", () => {
    let d = toggleScenario(base(), "winning", true);
    d = setScenarioFormation(d, "winning", "5-3-2", players);
    const reserve = players.find((p) => !d.slots.includes(p.id) && !d.bench.includes(p.id))!;
    d = swap(d, { kind: "slot", index: 5 }, { kind: "reserve", playerId: reserve.id });
    const shape = saved(d).scenarioShapes!.winning!;
    expect(shape.formation).toBe("5-3-2");
    expect(shape.lineup.map((s) => s.playerId)).toContain(reserve.id);
  });

  it("vurucu ilk 11'den çıkınca kaydedilmez; kayıtlı taktikten geri yüklenir", () => {
    let d = setTaker(base(), "penalty", base().slots[10]!);
    d = setTaker(d, "captain", d.slots[4]!);
    expect(saved(d).setPieceTakers).toEqual({ penalty: d.slots[10], captain: d.slots[4] });
    const back = initialDraft(players, saved(d)).draft;
    expect(back.rest.setPieceTakers).toEqual(saved(d).setPieceTakers);

    const reserve = players.find((p) => !d.slots.includes(p.id) && !d.bench.includes(p.id))!;
    d = swap(d, { kind: "slot", index: 10 }, { kind: "reserve", playerId: reserve.id });
    expect(saved(d).setPieceTakers).toEqual({ captain: d.slots[4] });
    expect(
      setTaker(setTaker(d, "penalty", undefined), "captain", undefined).rest.setPieceTakers,
    ).toBeUndefined();
  });
});

describe("taktik ekranında paket 2", () => {
  function Harness({ pack2, advanced }: { pack2: boolean; advanced: boolean }) {
    const [d, setD] = useState(base());
    return (
      <InstructionsEditor
        draft={d}
        players={players}
        onChange={setD}
        pack2={pack2}
        advanced={advanced}
        onAdvancedChange={() => {}}
      />
    );
  }

  it("bayrak kapalıyken ya da Temel görünümde paket 2 görünmez", () => {
    const { unmount } = render(<Harness pack2={false} advanced />);
    expect(screen.queryByRole("heading", { name: "Duran toplar" })).toBeNull();
    expect(screen.queryByRole("switch", { name: /10 kişi kalırsak/ })).toBeNull();
    unmount();
    render(<Harness pack2 advanced={false} />);
    expect(screen.queryByRole("heading", { name: "Duran toplar" })).toBeNull();
    expect(screen.queryByRole("switch", { name: /Erken gol yersek/ })).toBeNull();
  });

  it("duran top, vurucu, yeni senaryo ve senaryoda formasyon seçilir", () => {
    render(<Harness pack2 advanced />);
    fireEvent.click(screen.getByRole("radio", { name: "Korner: Kısa" }));
    expect(screen.getByRole("radio", { name: "Korner: Kısa" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(screen.getByText(/gol şansı düşer/)).toBeInTheDocument();

    const penalty = screen.getByLabelText("Penaltı");
    const option = within(penalty).getAllByRole("option")[3]!;
    fireEvent.change(penalty, { target: { value: option.getAttribute("value") } });
    expect(penalty).toHaveValue(option.getAttribute("value"));

    fireEvent.click(screen.getByRole("switch", { name: /10 kişi kalırsak/ }));
    const formation = screen.getByRole("combobox", { name: "10 kişi kalırsak: formasyon" });
    fireEvent.change(formation, { target: { value: "5-3-2" } });
    const shape = screen.getByRole("list", { name: "10 kişi kalırsak: dizilim" });
    expect(within(shape).getAllByRole("listitem")).toHaveLength(11);
  });
});
