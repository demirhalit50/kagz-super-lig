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
    }
  });

  it("kendi mevkisinde oyuncusu olan yuvaya çoğunlukla o mevkiden oyuncu konur", () => {
    let natural = 0;
    let total = 0;
    for (const squad of squads) {
      const t = autoPickTactic(squad, "4-4-2");
      for (const e of t.lineup) {
        const slot = FORMATION_SLOTS["4-4-2"][e.slot]!.position;
        if (!squad.some((p) => p.position === slot)) continue;
        total++;
        if (squad.find((p) => p.id === e.playerId)!.position === slot) natural++;
      }
    }
    // Eski seçim (MY − ceza, yuva sırasıyla) bu kadrolarda ~%45 veriyordu.
    expect(natural / total).toBeGreaterThan(0.8);
  });

  it("yuvadaki güç: kendi mevkisinde MY, başka mevkide o mevkinin ağırlıkları eksi ceza", () => {
    const p = squads[0]!.find((x) => x.position === "CB")!;
    expect(slotAbility(p, "CB")).toBe(p.currentAbility);
    expect(slotAbility(p, "ST")).toBeLessThan(p.currentAbility);
  });
});
