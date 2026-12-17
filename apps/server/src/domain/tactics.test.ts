import { FORMATION_SLOTS, Rng, autoPickTactic, generateBalancedSquads } from "@kagz/engine";
import type { PlayerInternal, Tactic } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import {
  isUsableTactic,
  normalizeRoles,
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

  it("yedek kulübesi eksilmez: boşalan yer kalan en güçlü oyuncuyla dolar", () => {
    const t = validTactic();
    expect(t.bench).toHaveLength(7);
    const inTactic = new Set([...t.lineup.map((s) => s.playerId), ...t.bench]);
    const spare = squad.filter((p) => !inTactic.has(p.id));
    expect(spare.length).toBeGreaterThanOrEqual(2);
    const best = [...spare].sort(
      (a, b) => b.currentAbility - a.currentAbility || a.id.localeCompare(b.id),
    )[0]!;

    // İlk 11'den biri oynayamıyor (sakat, cezalı, satıldı): yuvası dolar, kulübe yine 7 kişi.
    const gone = t.lineup[4]!.playerId;
    const r = repairTactic(
      t,
      squad.filter((p) => p.id !== gone),
    );
    const starters = new Set(r.lineup.map((s) => s.playerId));
    expect(r.bench).toHaveLength(7);
    expect(new Set(r.bench).size).toBe(7);
    expect(r.bench.some((id) => starters.has(id) || id === gone)).toBe(false);
    // Menajerin seçtiği yedeklerden kalanlar sırasıyla yerinde; yeni gelen sona eklenir.
    const kept = t.bench.filter((id) => !starters.has(id));
    expect(r.bench.slice(0, kept.length)).toEqual(kept);

    // Yedeklerden biri kadrodan çıktı: yerine boştaki en güçlü oyuncu.
    const soldSub = t.bench[3]!;
    const r2 = repairTactic(
      t,
      squad.filter((p) => p.id !== soldSub),
    );
    expect(r2.bench).toEqual([...t.bench.filter((id) => id !== soldSub), best.id]);
  });

  it("kulübe menajerin bıraktığından büyümez; kalecisiz kalan kulübeye önce kaleci gelir", () => {
    const t = validTactic();
    // Menajer 3 yedekle yetinmiş: onarım kulübeyi 7'ye çıkarmaz.
    const short = { ...t, bench: t.bench.slice(0, 3), substitutions: undefined };
    const gone = t.lineup[4]!.playerId;
    expect(
      repairTactic(
        short,
        squad.filter((p) => p.id !== gone),
      ).bench.length,
    ).toBeLessThanOrEqual(3);

    // Kulübede kaleci yok, boşta bir kaleci var: boşalan yere güçlü saha oyuncusu değil o gelir.
    const starters = new Set(t.lineup.map((s) => s.playerId));
    const rest = squad.filter((p) => !starters.has(p.id));
    const keeper = rest.find((p) => p.position === "GK")!;
    const outfield = rest.filter((p) => p.position !== "GK");
    expect(keeper).toBeDefined();
    expect(outfield.length).toBeGreaterThanOrEqual(8);
    const noKeeper = {
      ...t,
      bench: outfield.slice(0, 7).map((p) => p.id),
      substitutions: undefined,
    };
    const r = repairTactic(
      noKeeper,
      squad.filter((p) => p.id !== noKeeper.bench[0]),
    );
    expect(r.bench).toEqual([...noKeeper.bench.slice(1), keeper.id]);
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
    // Senaryo formasyonu: aynı 11, kaleci yerinde, diğerleri ters sırada; roller yeni yuvanın.
    const shapeLineup = base.lineup.map((s) => {
      const slot = s.slot === 0 ? 0 : 11 - s.slot;
      return { ...s, slot, role: FORMATION_SLOTS["4-2-3-1"][slot]!.role };
    });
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

  it("mevkisine uymayan rol yuvanın varsayılan rolüne döner (ilk 11 ve senaryo dizilişi)", () => {
    const base = validTactic();
    // Geçerli taktik aynen kalır (aynı nesne).
    expect(normalizeRoles(base)).toBe(base);
    // 4-3-3: yuva 2 stoper, yuva 9 forvet. Stopere forvet rolü, senaryo dizilişinde kaleciye bek rolü.
    const t: Tactic = {
      ...base,
      lineup: base.lineup.map((s) => (s.slot === 2 ? { ...s, role: "poacher" } : s)),
      scenarioShapes: {
        losing: {
          formation: "4-4-2",
          lineup: base.lineup.map((s) => (s.slot === 0 ? { ...s, role: "wingBack" } : s)),
        },
      },
    };
    const fixed = normalizeRoles(t);
    expect(fixed.lineup.find((s) => s.slot === 2)!.role).toBe("centralDefender");
    expect(fixed.lineup.filter((s) => s.slot !== 2)).toEqual(t.lineup.filter((s) => s.slot !== 2));
    const shape = fixed.scenarioShapes!.losing!.lineup;
    expect(shape.find((s) => s.slot === 0)!.role).toBe("goalkeeper");
    // 4-3-3'ün rolleri 4-4-2'nin yuvalarına uymuyorsa onlar da varsayılana döner; hepsi geçerli.
    expect(normalizeRoles(fixed)).toBe(fixed);
    // Maçta da aynı: onarılan taktikte stoper forvet rolüyle oynamaz.
    expect(repairTactic(t, squad).lineup.find((s) => s.slot === 2)!.role).toBe("centralDefender");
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

  it("otomatik dizilimin formasyonu verilebilir (bot); verilmezse 4-4-2, kayıtlı taktiğe dokunulmaz", () => {
    expect(resolveMatchTactic(null, squad).formation).toBe("4-4-2");
    const bot = resolveMatchTacticSource(null, squad, undefined, "5-3-2");
    expect(bot.source).toBe("auto");
    expect(bot.tactic.formation).toBe("5-3-2");
    expect(bot.tactic.lineup.map((s) => s.slot)).toEqual([...Array(11).keys()]);
    const t = validTactic();
    expect(resolveMatchTacticSource(t, squad, undefined, "5-4-1")).toEqual({
      tactic: t,
      source: "saved",
    });
  });

  it("otomatik dizilim kondisyonu tartar: çok yorgun oyuncu dinlenir, biraz yorgun oynar; kayıtlı taktiğe dokunulmaz", () => {
    const auto = resolveMatchTactic(null, squad);
    // Kondisyon bilinmiyorsa ya da herkes tam hazırsa dizilim değişmez.
    expect(resolveMatchTactic(null, squad, () => undefined)).toEqual(auto);
    expect(resolveMatchTactic(null, squad, () => 100).lineup).toEqual(auto.lineup);

    // Aynı mevkide yakın güçte yedeği olan saha oyuncusu.
    const starters = new Set(auto.lineup.map((s) => s.playerId));
    const byId = new Map(squad.map((p) => [p.id, p]));
    const pair = auto.lineup
      .map((s) => byId.get(s.playerId)!)
      .filter((p) => p.position !== "GK")
      .map((tired) => ({
        tired,
        fresh: squad.find(
          (p) =>
            !starters.has(p.id) &&
            p.position === tired.position &&
            p.currentAbility >= tired.currentAbility * 0.85,
        ),
      }))
      .find((x) => x.fresh)!;
    expect(pair).toBeDefined();
    const ids = (t: Tactic) => t.lineup.map((s) => s.playerId);
    const rested = resolveMatchTactic(null, squad, (id) => (id === pair.tired.id ? 30 : 100));
    expect(ids(rested)).not.toContain(pair.tired.id);
    expect(ids(rested)).toContain(pair.fresh!.id);
    const slightly = resolveMatchTactic(null, squad, (id) => (id === pair.tired.id ? 97 : 100));
    expect(ids(slightly)).toContain(pair.tired.id);

    // Kayıtlı taktik menajerin seçimidir: kondisyon onu değiştirmez.
    const t = validTactic();
    expect(resolveMatchTactic(t, squad, () => 20)).toEqual(t);
  });

  it("kullanılabilir kayıt: var ve şemaya uyuyor", () => {
    expect(isUsableTactic(validTactic())).toBe(true);
    for (const saved of [null, undefined, { formation: "yok" }]) {
      expect(isUsableTactic(saved)).toBe(false);
    }
  });
});
