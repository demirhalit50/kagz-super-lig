import {
  POSITIONS,
  assignSlots as sharedAssign,
  slotAbility as sharedSlotAbility,
} from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { FORMATION_SLOTS } from "./formations";
import { generateSquad } from "./generator";
import { assignSlots, autoPickTactic, slotAbility } from "./lineup";
import { Rng } from "./rng";

const squads = Array.from({ length: 20 }, (_, i) =>
  generateSquad(new Rng(`lineup:${i}`)).map((p, j) => ({ ...p, id: `p${j}` })),
);

describe("otomatik dizilim", () => {
  it("yuvadaki güç shared'daki kopyayla (web) aynı", () => {
    for (const squad of squads.slice(0, 5)) {
      for (const p of squad) {
        for (const slot of POSITIONS) {
          expect(slotAbility(p, slot)).toBe(sharedSlotAbility(p, slot));
        }
      }
      const slots = FORMATION_SLOTS["4-2-3-1"].map((s) => s.position);
      expect(assignSlots(squad, slots)).toEqual(sharedAssign(squad, slots));
      // Kondisyon ağırlığıyla da aynı (web "Otomatik doldur", sunucu otomatik dizilim).
      const weighted = squad.map((p, i) => ({ ...p, weight: 0.7 + (i % 4) * 0.1 }));
      expect(assignSlots(weighted, slots)).toEqual(sharedAssign(weighted, slots));
    }
  });

  it("ağırlık: yorgun oyuncu (düşük ağırlık) yerini aynı mevkiden yakın güçteki oyuncuya bırakır", () => {
    for (const squad of squads) {
      const t = autoPickTactic(squad, "4-4-2");
      const keeperId = t.lineup[0]!.playerId;
      const keeper = squad.find((p) => p.id === keeperId)!;
      const backup = squad.find((p) => p.position === "GK" && p.id !== keeperId)!;
      // Ağırlıksız: aynı dizilim (varsayılan 1).
      expect(autoPickTactic(squad.map((p) => ({ ...p, weight: 1 })))).toEqual(t);
      const factor = (backup.currentAbility / keeper.currentAbility) * 0.95;
      const tired = autoPickTactic(
        squad.map((p) => (p.id === keeperId ? { ...p, weight: factor } : p)),
        "4-4-2",
      );
      expect(tired.lineup[0]!.playerId).toBe(backup.id);
      // Yedekler de ağırlıklı güce göre sıralı (yorgun oyuncu geriye düşer).
      const strength = (id: string) => {
        const p = squad.find((x) => x.id === id)!;
        return p.currentAbility * (id === keeperId ? factor : 1);
      };
      const values = tired.bench.map(strength);
      expect(values).toEqual([...values].sort((a, b) => b - a));
    }
  });

  it("önce herkes kendi mevkisinde: o mevkiden oyuncu varsa yuvaya o konur", () => {
    for (const squad of squads) {
      for (const f of ["4-4-2", "4-2-3-1", "3-5-2"] as const) {
        const t = autoPickTactic(squad, f);
        const slots = FORMATION_SLOTS[f].map((s) => s.position);
        for (const pos of new Set(slots)) {
          const placed = t.lineup.filter(
            (e) =>
              slots[e.slot] === pos && squad.find((p) => p.id === e.playerId)!.position === pos,
          ).length;
          const wanted = slots.filter((s) => s === pos).length;
          const have = squad.filter((p) => p.position === pos).length;
          expect(placed).toBe(Math.min(wanted, have));
        }
      }
    }
  });

  it("aynı mevkiden çok oyuncu varsa güçlüsü oynar", () => {
    for (const squad of squads) {
      const t = autoPickTactic(squad, "4-4-2");
      const keeper = squad.find((p) => p.id === t.lineup[0]!.playerId)!;
      const best = Math.max(
        ...squad.filter((p) => p.position === "GK").map((p) => p.currentAbility),
      );
      expect(keeper.currentAbility).toBe(best);
    }
  });

  it("kendi mevkisinden oyuncu kalmayan yuva, yuvada en güçlü kalan oyuncuyla dolar", () => {
    for (const full of squads) {
      const squad = full.filter((p) => p.position !== "LB");
      const t = autoPickTactic(squad, "4-4-2");
      const slot = FORMATION_SLOTS["4-4-2"].findIndex((s) => s.position === "LB");
      const chosen = squad.find((p) => p.id === t.lineup[slot]!.playerId)!;
      const others = new Set(t.lineup.filter((e) => e.slot !== slot).map((e) => e.playerId));
      const best = Math.max(
        ...squad.filter((p) => !others.has(p.id)).map((p) => slotAbility(p, "LB")),
      );
      expect(slotAbility(chosen, "LB")).toBe(best);
    }
  });

  it("yuvadaki güç: kendi mevkisinde MY, başka mevkide o mevkinin ağırlıkları eksi ceza", () => {
    const p = squads[0]!.find((x) => x.position === "CB")!;
    expect(slotAbility(p, "CB")).toBe(p.currentAbility);
    expect(slotAbility(p, "ST")).toBeLessThan(p.currentAbility);
  });
});
