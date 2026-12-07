import { MAX_SUBSTITUTIONS, MatchLineupsSchema, type TeamInstructions } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { MODEL } from "./model";
import { simulateMatch } from "./simulate";
import { makeBalancedTeams } from "./test-helpers";
import type { EngineTeam, MatchResult } from "./types";

/**
 * Oyuncu değişikliği ve senaryo taktikleri (GAME_DESIGN › Senaryo taktikleri). Sonuçlar
 * deterministiktir.
 */

const [A, B] = makeBalancedTeams("substitutions", 2) as [EngineTeam, EngineTeam];
const N = 150;
const ON = { recordFrames: false, substitutions: true } as const;

const play = (home: EngineTeam, away: EngineTeam, label: string, n = N): MatchResult[] =>
  Array.from({ length: n }, (_, i) => simulateMatch(home, away, `subs:${label}:${i}`, ON));

/** Golden sonraki skor (o ana kadarki gol olaylarından). */
const scoreAt = (r: MatchResult, seq: number) => {
  const s = { home: 0, away: 0 };
  for (const e of r.events) {
    if (e.seq > seq) break;
    if (e.type === "goal" && e.side) s[e.side]++;
  }
  return s;
};

describe("oyuncu değişikliği", () => {
  it("varsayılan kapalı: değişiklik olmaz ama yedekler kadroda yazılı", () => {
    const r = simulateMatch(A, B, "subs-off", { recordFrames: false });
    expect(r.events.some((e) => e.type === "substitution")).toBe(false);
    expect(r.lineups.bench!.home).toHaveLength(A.tactic.bench.length);
    expect(() => MatchLineupsSchema.parse(r.lineups)).not.toThrow();
  });

  it("motorun hak sayısı shared ile aynı", () => {
    expect(MODEL.substitutions.max).toBe(MAX_SUBSTITUTIONS);
  });

  const results = play(A, B, "basic");

  it("takım başına en fazla 5 değişiklik; giren yedekten, çıkan sahadan; kimse iki kez girmez", () => {
    let total = 0;
    for (const r of results) {
      for (const side of ["home", "away"] as const) {
        const bench = new Set(r.lineups.bench![side].map((p) => p.playerId));
        const onPitch = new Set(r.lineups[side].map((p) => p.playerId));
        const subs = r.events.filter((e) => e.type === "substitution" && e.side === side);
        expect(subs.length).toBeLessThanOrEqual(MAX_SUBSTITUTIONS);
        total += subs.length;
        for (const s of subs) {
          expect(bench.has(s.playerId!)).toBe(true);
          expect(onPitch.has(s.targetPlayerId!)).toBe(true);
          bench.delete(s.playerId!);
          onPitch.delete(s.targetPlayerId!);
          onPitch.add(s.playerId!);
        }
      }
    }
    expect(total / results.length).toBeGreaterThan(2);
  });

  it("çıkan oyuncunun sonradan, giren oyuncunun önceden olayı yok", () => {
    for (const r of results) {
      for (const s of r.events.filter((e) => e.type === "substitution")) {
        const after = r.events.filter((e) => e.seq > s.seq && e.type !== "substitution");
        const before = r.events.filter((e) => e.seq < s.seq);
        expect(after.some((e) => e.playerId === s.targetPlayerId)).toBe(false);
        expect(before.some((e) => e.playerId === s.playerId)).toBe(false);
      }
    }
  });

  it("sakatlanan oyuncu (hak varsa) değiştirilir; kırmızı kart görenin yerine kimse girmez", () => {
    let injuries = 0;
    let replaced = 0;
    for (const r of results) {
      for (const inj of r.events.filter((e) => e.type === "injury")) {
        injuries++;
        const sub = r.events.find(
          (e) => e.type === "substitution" && e.targetPlayerId === inj.playerId && e.seq > inj.seq,
        );
        if (sub) {
          replaced++;
          // Değişiklik sakatlığın duraklaması bitince, ilk dakika kontrolünde yapılır. Saat o arada
          // duraklamalar kadar ilerler (sakatlık 75 sn; penaltı, gol ya da kart eklenirse birkaç
          // dakika); arada oynanan oyun ise en çok bir duran top ve devamıdır.
          const between = r.events.filter((e) => e.seq > inj.seq && e.seq < sub.seq);
          expect(between.length).toBeLessThanOrEqual(12);
        }
      }
      for (const red of r.events.filter((e) => e.type === "redCard")) {
        expect(
          r.events.some((e) => e.type === "substitution" && e.targetPlayerId === red.playerId),
        ).toBe(false);
      }
    }
    expect(injuries).toBeGreaterThan(0);
    expect(replaced / injuries).toBeGreaterThan(0.8);
  });

  it("kaleci yalnızca sakatlıkta değişir; kaleci yuvasına kaleci, saha yuvasına saha oyuncusu girer", () => {
    for (const r of results) {
      for (const side of ["home", "away"] as const) {
        const slotOf = new Map(r.lineups[side].map((p) => [p.playerId, p.slot]));
        const benchGk = r.lineups.bench![side].some((p) => p.position === "GK");
        const position = new Map(r.lineups.bench![side].map((p) => [p.playerId, p.position]));
        for (const s of r.events.filter((e) => e.type === "substitution" && e.side === side)) {
          const slot = slotOf.get(s.targetPlayerId!)!;
          slotOf.set(s.playerId!, slot);
          if (slot === 0) {
            const injured = r.events.some(
              (e) => e.type === "injury" && e.playerId === s.targetPlayerId && e.seq < s.seq,
            );
            expect(injured).toBe(true);
            if (benchGk) expect(position.get(s.playerId!)).toBe("GK");
          } else {
            expect(position.get(s.playerId!)).not.toBe("GK");
          }
        }
      }
    }
  });

  it("deterministiktir", () => {
    expect(simulateMatch(A, B, "subs-det", ON)).toEqual(simulateMatch(A, B, "subs-det", ON));
  });
});

describe("senaryo taktikleri", () => {
  const attacking: Partial<TeamInstructions> = { mentality: 5, tempo: 5, pressing: 5 };
  const withScenario: EngineTeam = {
    ...A,
    tactic: { ...A.tactic, scenarios: { losing: attacking } },
  };

  it("geriye düşünce senaryoya geçilir, eşitlenince asıl taktiğe dönülür", () => {
    let checked = 0;
    for (const r of play(withScenario, B, "scenario", 80)) {
      for (const tc of r.events.filter((e) => e.type === "tacticChange" && e.side === "home")) {
        const s = scoreAt(r, tc.seq);
        // Geçiş: geride; dönüş: eşit (önde senaryosu tanımlı değil, asıl taktikte kalınır).
        expect(s.home <= s.away).toBe(true);
        checked++;
      }
      // Geride kalınan her maçta en az bir geçiş olur.
      const firstBehind = r.events.find((e) => {
        if (e.type !== "goal") return false;
        const s = scoreAt(r, e.seq);
        return s.home < s.away;
      });
      if (firstBehind) {
        expect(
          r.events.some(
            (e) => e.type === "tacticChange" && e.side === "home" && e.seq > firstBehind.seq,
          ),
        ).toBe(true);
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  it("geride kalınca hücuma geçen takım (senaryo) o sırada daha çok şut çeker", () => {
    /**
     * Ev sahibinin gerideyken dakika başına şutu. Toplam şut sayısı geride geçen süreye bağlı
     * olduğundan gürültülüdür; oran senaryonun etkisini ölçer (dört seed'de +%12 ile +%29; motor
     * 0.21.0'da yorgunluk değişikliği seçici olunca üç seed'de 400 maçla +%10 ile +%25).
     */
    const shotRateWhileBehind = (rs: MatchResult[]) => {
      let shots = 0;
      let seconds = 0;
      for (const r of rs) {
        const s = { home: 0, away: 0 };
        let last = 0;
        for (const e of r.events) {
          const t = e.t;
          if (s.home < s.away) seconds += t - last;
          last = t;
          if (e.type === "goal" && e.side) s[e.side]++;
          if (e.type === "shot" && e.side === "home" && s.home < s.away) shots++;
        }
      }
      return shots / seconds;
    };
    const withPlan = shotRateWhileBehind(play(withScenario, B, "pressure", 400));
    const without = shotRateWhileBehind(play(A, B, "pressure", 400));
    expect(withPlan).toBeGreaterThan(without * 1.05);
  });

  it("senaryosu olmayan takım taktik değiştirmez", () => {
    for (const r of play(A, B, "no-scenario", 40)) {
      expect(r.events.some((e) => e.type === "tacticChange")).toBe(false);
    }
  });

  it("senaryo değişikliği yalnızca senaryo devredeyken ve dakikası gelince yapılır", () => {
    const out = A.tactic.lineup.find((s) => s.slot === 9)!.playerId;
    const incoming = A.tactic.bench[A.tactic.bench.length - 1]!;
    const planned: EngineTeam = {
      ...withScenario,
      tactic: {
        ...withScenario.tactic,
        substitutions: { losing: [{ outPlayerId: out, inPlayerId: incoming, minute: 30 }] },
      },
    };
    let executed = 0;
    for (const r of play(planned, B, "planned", 120)) {
      // 60. dakikadan sonra aynı değişiklik yorgunluk için de yapılabilir: yalnızca öncesi sayılır.
      const sub = r.events.find(
        (e) =>
          e.type === "substitution" &&
          e.playerId === incoming &&
          e.targetPlayerId === out &&
          e.minute < MODEL.substitutions.fatigueMinute,
      );
      if (!sub) continue;
      // Çıkan oyuncu sakatlanmışsa aynı değişiklik sakatlık için erken de yapılabilir.
      const injured = r.events.some(
        (e) => e.type === "injury" && e.playerId === out && e.seq < sub.seq,
      );
      if (injured) continue;
      executed++;
      expect(sub.minute).toBeGreaterThanOrEqual(30);
      const s = scoreAt(r, sub.seq);
      expect(s.home).toBeLessThan(s.away);
    }
    expect(executed).toBeGreaterThan(0);
  });
});

describe("maç sonu kondisyonu", () => {
  it("oynayan her oyuncu için yazılır; oynamayan yedek için yazılmaz", () => {
    const results = play(A, B, "final-condition", 40);
    let subbed = 0;
    for (const r of results) {
      for (const side of ["home", "away"] as const) {
        const team = side === "home" ? A : B;
        const final = r.finalCondition[side];
        const starters = r.lineups[side].map((p) => p.playerId);
        // İlk 11'in hepsi oynadı: değeri var, 0–100 arasında ve maç yorar (100'ün altında).
        for (const id of starters) {
          expect(final[id]).toBeGreaterThanOrEqual(0);
          expect(final[id]).toBeLessThan(100);
        }
        // Yazılanlar: ilk 11 + oyuna giren yedekler; kadro dışından kimse yok.
        const squad = new Set(team.players.map((p) => p.id));
        const extra = Object.keys(final).filter((id) => !starters.includes(id));
        expect(extra.every((id) => squad.has(id) && team.tactic.bench.includes(id))).toBe(true);
        const subs = r.events.filter((e) => e.type === "substitution" && e.side === side).length;
        expect(extra).toHaveLength(subs);
        subbed += extra.length;
      }
    }
    expect(subbed).toBeGreaterThan(0);
  });

  it("son dakika örneğiyle tutarlı: sahada bitiren oyuncunun değeri son kondisyon örneğidir", () => {
    const r = simulateMatch(A, B, "final-condition-sample", { recordFrames: false });
    const last = r.condition.at(-1)!;
    r.lineups.home.forEach((p, slot) => {
      expect(Math.abs(r.finalCondition.home[p.playerId]! - last.home[slot]!)).toBeLessThanOrEqual(
        1,
      );
    });
  });
});
