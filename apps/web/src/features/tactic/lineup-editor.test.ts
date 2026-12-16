import { FORMATION_LAYOUTS, TacticSchema } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { isAvailable } from "@/features/squad/Availability";
import { playersByClub } from "@/mocks/data";
import {
  autoFill,
  BENCH_SIZE,
  changeFormation,
  initialDraft,
  lineupSummary,
  positionPenalty,
  removeFromBench,
  sameAsSaved,
  setInstruction,
  setRole,
  setScenarioInstruction,
  slotCandidates,
  slotsFor,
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

  it("otomatik doldurma kondisyonu tartar: yorgun oyuncunun yerine aynı mevkiden dinç oyuncu girer", () => {
    const d = autoFill(squad, "4-4-2");
    // Kondisyonu bilinmeyen oyuncu tam hazır sayılır: öneri değişmez.
    expect(autoFill(squad, "4-4-2", d.rest, () => undefined)).toEqual(d);

    // Aynı mevkide %80 gücünden güçlü bir yedeği olan saha oyuncusu yorulur.
    const fit = squad.filter(isAvailable);
    const starters = d.slots.map((id) => byId.get(id!)!);
    const pair = starters
      .filter((s) => s.position !== "GK")
      .map((s) => ({
        tired: s,
        fresh: fit.find(
          (p) =>
            !d.slots.includes(p.id) &&
            p.position === s.position &&
            p.currentAbility >= s.currentAbility * 0.8,
        ),
      }))
      .find((x) => x.fresh)!;
    expect(pair).toBeDefined();
    const condition = (id: string) => (id === pair.tired.id ? 20 : 100);
    const rested = autoFill(squad, "4-4-2", d.rest, condition);
    expect(rested.slots).not.toContain(pair.tired.id);
    expect(rested.slots).toContain(pair.fresh!.id);
    // Biraz yorgun (%95) oyuncu yerini korur.
    const slightly = autoFill(squad, "4-4-2", d.rest, (id) => (id === pair.tired.id ? 95 : 100));
    expect(slightly.slots).toContain(pair.tired.id);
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

  it("yerine kim: yuvaya girebilecek yedek ve kadro dışı oyuncular, fark ve ceza ile", () => {
    const d = autoFill(squad, "4-4-2");
    const slot = FORMATION_LAYOUTS["4-4-2"][6]!;
    const current = byId.get(d.slots[6]!)!;
    const opts = slotCandidates(d, squad, 6);
    // İlk 11'dekiler aday değil; kalan herkes (kaleciler hariç) aday.
    const outfieldOff = squad.filter((p) => !d.slots.includes(p.id) && p.position !== "GK");
    expect(opts.map((o) => o.player.id).sort()).toEqual(outfieldOff.map((p) => p.id).sort());
    for (const o of opts) {
      expect(o.slotPosition).toBe(slot.position);
      expect(o.penalty).toBe(positionPenalty(o.player.position, slot.position));
      expect(o.gain).toBe(
        o.player.currentAbility -
          o.penalty -
          (current.currentAbility - positionPenalty(current.position, slot.position)),
      );
      expect(o.spot.kind).toBe(d.bench.includes(o.player.id) ? "bench" : "reserve");
    }
    // Oynayabilenler önce (sakat, cezalı sona), her grupta fark büyükten küçüğe.
    const ok = opts.map((o) => isAvailable(o.player));
    expect(ok).toEqual([...ok].sort((a, b) => Number(b) - Number(a)));
    for (const group of [true, false]) {
      const gains = opts.filter((o) => isAvailable(o.player) === group).map((o) => o.gain);
      expect(gains).toEqual([...gains].sort((a, b) => b - a));
    }

    // Kale yuvasına yalnızca kaleciler.
    expect(slotCandidates(d, squad, 0).every((o) => o.player.position === "GK")).toBe(true);
  });

  it("kimin yerine: yedek oyuncunun girebileceği yuvalar; ilk 11'deki için boş", () => {
    const d = autoFill(squad, "4-4-2");
    const sub = d.bench.map((id) => byId.get(id)!).find((p) => p.position !== "GK")!;
    const opts = slotsFor(d, squad, sub.id);
    expect(opts).toHaveLength(10);
    expect(opts.every((o) => o.spot.kind === "slot" && o.slotPosition !== "GK")).toBe(true);
    const pens = opts.map((o) => o.penalty);
    expect(pens).toEqual([...pens].sort((a, b) => a - b));
    expect(slotsFor(d, squad, d.slots[3]!)).toEqual([]);

    // Seçilen yuvaya geçince çıkan oyuncu yedeğe iner.
    const target = opts[0]!;
    const index = (target.spot as { index: number }).index;
    const d2 = swap(d, { kind: "bench", index: d.bench.indexOf(sub.id) }, target.spot);
    expect(d2.slots[index]).toBe(sub.id);
    expect(d2.bench).toContain(target.current!.id);
  });

  it("ilk 11 özeti: güç ve kondisyon ortalaması, mevki dışı sayısı", () => {
    const d = autoFill(squad, "4-4-2");
    const xi = d.slots.map((id) => byId.get(id!)!);
    const avg = Math.round(xi.reduce((s, p) => s + p.currentAbility, 0) / 11);
    expect(lineupSummary(d, squad)).toEqual({
      average: avg,
      condition: null,
      outOfPosition: xi.filter(
        (p, i) => positionPenalty(p.position, FORMATION_LAYOUTS["4-4-2"][i]!.position) > 0,
      ).length,
      filled: 11,
    });
    expect(lineupSummary(d, squad, () => 80).condition).toBe(80);
    const empty = lineupSummary({ ...d, slots: d.slots.map(() => null) }, squad);
    expect(empty).toMatchObject({ average: null, filled: 0, outOfPosition: 0 });
  });
});
