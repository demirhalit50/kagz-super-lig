import { FORMATION_LAYOUTS, TacticSchema } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { playersByClub } from "@/mocks/data";
import {
  autoFill,
  BENCH_SIZE,
  changeFormation,
  initialDraft,
  removeFromBench,
  sameAsSaved,
  setInstruction,
  setRole,
  setScenarioInstruction,
  swap,
  toggleScenario,
  toTactic,
} from "./lineup-editor";

const squad = playersByClub.get("club-1")!;
const byId = new Map(squad.map((p) => [p.id, p]));

describe("dizilim düzenleyici", () => {
  it("otomatik doldurma kaleciyi kaleye koyar, 7 yedek seçer ve geçerli taktik üretir", () => {
    const d = autoFill(squad, "4-3-3");
    expect(byId.get(d.slots[0]!)!.position).toBe("GK");
    expect(d.bench).toHaveLength(BENCH_SIZE);
    expect(d.bench.some((id) => byId.get(id)!.position === "GK")).toBe(true);
    const t = toTactic(d);
    expect("tactic" in t && TacticSchema.safeParse(t.tactic).success).toBe(true);
  });

  it("ilk 11 ile kadro dışı, yedek ile boş yer arasında yer değiştirir", () => {
    const d = autoFill(squad, "4-4-2");
    const reserve = squad.find((p) => !d.slots.includes(p.id) && !d.bench.includes(p.id))!;
    const out = d.slots[5]!;
    const d2 = swap(d, { kind: "slot", index: 5 }, { kind: "reserve", playerId: reserve.id });
    expect(d2.slots[5]).toBe(reserve.id);
    expect(d2.slots.includes(out) || d2.bench.includes(out)).toBe(false);

    const d3 = removeFromBench(d2, 0);
    expect(d3.bench).toHaveLength(BENCH_SIZE - 1);
    const d4 = swap(
      d3,
      { kind: "reserve", playerId: out },
      { kind: "bench", index: d3.bench.length },
    );
    expect(d4.bench.at(-1)).toBe(out);
  });

  it("formasyon değişince oyuncular korunur, roller yeni varsayılanlara döner", () => {
    const d = autoFill(squad, "4-4-2");
    const d2 = changeFormation(d, "3-5-2", squad);
    expect(new Set(d2.slots)).toEqual(new Set(d.slots));
    expect(byId.get(d2.slots[0]!)!.position).toBe("GK");
    expect(d2.roles).toEqual(FORMATION_LAYOUTS["3-5-2"].map((s) => s.role));
  });

  it("rol yalnızca yuvanın mevkiine uygunsa değişir", () => {
    const d = autoFill(squad, "4-4-2");
    expect(setRole(d, 0, "sweeperKeeper").roles[0]).toBe("sweeperKeeper");
    expect(setRole(d, 0, "poacher").roles[0]).toBe("goalkeeper");
  });

  it("kayıtlı taktikten başlar; kaydedilenle aynıysa değişiklik yok sayılır", () => {
    const t = toTactic(autoFill(squad, "4-2-3-1"));
    if (!("tactic" in t)) throw new Error(t.error);
    const { draft, fromSaved } = initialDraft(squad, t.tactic);
    expect(fromSaved).toBe(true);
    expect(sameAsSaved(draft, t.tactic)).toBe(true);
    expect(
      sameAsSaved(swap(draft, { kind: "slot", index: 1 }, { kind: "slot", index: 2 }), t.tactic),
    ).toBe(false);
  });

  it("kadroda olmayan oyuncu içeren eski taktik yerine öneriyle başlar", () => {
    const t = toTactic(autoFill(squad, "4-4-2"));
    if (!("tactic" in t)) throw new Error(t.error);
    const { fromSaved } = initialDraft(squad.slice(1), t.tactic);
    expect(fromSaved).toBe(false);
  });

  it("boş yuva varken kaydedilemez", () => {
    const d = autoFill(squad, "4-4-2");
    const r = toTactic({ ...d, slots: [...d.slots.slice(0, 10), null] });
    expect(r).toEqual({ error: "İlk 11'de 1 boş yuva var." });
  });

  it("talimat ve senaryolar değişir; senaryo kapanınca kaldırılır", () => {
    let d = setInstruction(autoFill(squad, "4-4-2"), "pressing", 5);
    expect(d.rest.instructions.pressing).toBe(5);
    d = toggleScenario(d, "losing", true);
    expect(d.rest.scenarios?.losing?.pressing).toBe(5);
    d = setScenarioInstruction(d, "losing", "mentality", 5);
    const t = toTactic(d);
    expect("tactic" in t && t.tactic.scenarios?.losing?.mentality).toBe(5);
    d = toggleScenario(d, "losing", false);
    expect(d.rest.scenarios).toBeUndefined();
    expect(setScenarioInstruction(d, "winning", "tempo", 1)).toBe(d);
  });
});
