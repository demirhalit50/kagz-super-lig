import { Rng, autoPickTactic, generateBalancedSquads } from "@kagz/engine";
import type { PlayerInternal, Tactic } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import {
  isUsableTactic,
  repairTactic,
  resolveMatchTactic,
  resolveMatchTacticSource,
} from "./tactics";

const squad: PlayerInternal[] = generateBalancedSquads(new Rng("tactics-test"), 1)[0]!.map(
  (p, i) => ({
    ...p,
    id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`,
    clubId: null,
    shirtNumber: i + 1,
  }),
);

/** Geçerli bir 4-3-3 taktiği: özel talimatlar ve bir senaryo değişikliğiyle. */
function validTactic(): Tactic {
  const base = autoPickTactic(
    squad.map((p) => ({ id: p.id, position: p.position, currentAbility: p.currentAbility })),
    "4-3-3",
    { mentality: 4, pressing: 5, defensiveLine: 4, tempo: 3, width: 1, passingStyle: 2 },
  );
  const out = base.lineup[9]!.playerId;
  const into = base.bench[0]!;
  return { ...base, substitutions: { losing: [{ outPlayerId: out, inPlayerId: into }] } };
}

describe("son taktiğin korunması (repairTactic)", () => {
  it("kadro değişmediyse taktik aynen kalır", () => {
    const t = validTactic();
    expect(repairTactic(t, squad)).toEqual(t);
  });

  it("kadrodan çıkan ilk 11 oyuncusunun yuvası doldurulur; gerisi korunur", () => {
    const t = validTactic();
    const gone = t.lineup[4]!.playerId;
    const left = squad.filter((p) => p.id !== gone);
    const r = repairTactic(t, left);
    expect(r.formation).toBe("4-3-3");
    expect(r.instructions).toEqual(t.instructions);
    expect(r.lineup.filter((s) => s.slot !== 4)).toEqual(t.lineup.filter((s) => s.slot !== 4));
    const filled = r.lineup.find((s) => s.slot === 4)!;
    expect(filled.role).toBe(t.lineup[4]!.role);
    expect(left.some((p) => p.id === filled.playerId)).toBe(true);
    // Yedekten çekildiyse yedekte kalmaz.
    expect(r.bench).not.toContain(filled.playerId);
  });

  it("kadrodan çıkan yedek ve ona bağlı senaryo değişikliği düşer", () => {
    const t = validTactic();
    const gone = t.bench[0]!;
    const r = repairTactic(
      t,
      squad.filter((p) => p.id !== gone),
    );
    expect(r.bench).not.toContain(gone);
    expect(r.substitutions?.losing).toEqual([]);
    expect(r.lineup).toEqual(t.lineup);
  });

  it("paket 2 ve 3: senaryolar, senaryo formasyonu, vurucular ve oyuncu talimatları korunur", () => {
    const base = validTactic();
    const ids = base.lineup.map((s) => s.playerId);
    // Senaryo formasyonu: aynı 11, kaleci yerinde, diğerleri ters sırada.
    const shapeLineup = base.lineup.map((s) => ({ ...s, slot: s.slot === 0 ? 0 : 11 - s.slot }));
    const t: Tactic = {
      ...base,
      scenarios: { downToTen: { mentality: 1 }, drawingLate: { corners: "farPost" } },
      substitutions: {
        ...base.substitutions,
        downToTen: [{ outPlayerId: ids[10]!, inPlayerId: base.bench[1]!, minute: 30 }],
      },
      scenarioShapes: { losing: { formation: "4-2-3-1", lineup: shapeLineup } },
      setPieceTakers: { penalty: ids[9]!, corner: ids[4]!, captain: ids[5]! },
      targetForwardId: ids[9]!,
      playerInstructions: [{ playerId: ids[4]!, positioning: "getForward" }],
    };
    expect(repairTactic(t, squad)).toEqual(t);

    // 4. yuvadaki oyuncu kadrodan çıktı: yerine gelen senaryo formasyonunda da onun yerinde;
    // onu gösteren kornerci ve oyuncu talimatı düşer, diğerleri kalır.
    const gone = ids[4]!;
    const r = repairTactic(
      t,
      squad.filter((p) => p.id !== gone),
    );
    const filled = r.lineup.find((s) => s.slot === 4)!.playerId;
    expect(r.substitutions?.downToTen).toEqual(t.substitutions!.downToTen);
    expect(r.scenarios).toEqual(t.scenarios);
    const shape = r.scenarioShapes!.losing!;
    expect(shape.formation).toBe("4-2-3-1");
    expect(shape.lineup.find((s) => s.slot === 7)!.playerId).toBe(filled);
    expect(r.setPieceTakers).toEqual({ penalty: ids[9]!, captain: ids[5]! });
    expect(r.targetForwardId).toBe(ids[9]!);
    expect(r.playerInstructions).toEqual([]);
  });

  it("okunamayan taktik ya da kayıt yoksa otomatik dizilim", () => {
    const auto = resolveMatchTactic(null, squad);
    expect(repairTactic({ formation: "yok" }, squad)).toEqual(auto);
    expect(resolveMatchTactic(undefined, squad)).toEqual(auto);
    expect(auto.lineup).toHaveLength(11);
  });
});

describe("maç taktiğinin kaynağı (resolveMatchTacticSource)", () => {
  it("kayıtlı taktik `saved`: aynen ya da onarılmış haliyle", () => {
    const t = validTactic();
    expect(resolveMatchTacticSource(t, squad)).toEqual({ tactic: t, source: "saved" });

    const gone = t.lineup[4]!.playerId;
    const left = squad.filter((p) => p.id !== gone);
    const repaired = resolveMatchTacticSource(t, left);
    expect(repaired.source).toBe("saved");
    expect(repaired.tactic).toEqual(repairTactic(t, left));
    expect(repaired.tactic.lineup.map((s) => s.playerId)).not.toContain(gone);
  });

  it("kayıt yoksa ya da okunamıyorsa `auto`", () => {
    const auto = resolveMatchTactic(null, squad);
    for (const saved of [null, undefined, { formation: "yok" }]) {
      expect(resolveMatchTacticSource(saved, squad)).toEqual({ tactic: auto, source: "auto" });
    }
  });

  it("kullanılabilir kayıt: var ve şemaya uyuyor", () => {
    expect(isUsableTactic(validTactic())).toBe(true);
    for (const saved of [null, undefined, { formation: "yok" }]) {
      expect(isUsableTactic(saved)).toBe(false);
    }
  });
});
