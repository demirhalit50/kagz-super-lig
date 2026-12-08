import { describe, expect, it } from "vitest";
import {
  addYellow,
  applyAftermath,
  injuredAt,
  injuryDays,
  injuryUntil,
  isInjured,
  matchAftermath,
  matchSquad,
  type SquadCandidate,
} from "./discipline";

const rules = { directRedBan: 2, secondYellowBan: 1, yellowLimit: 4, yellowBan: 1 };
const yellow = (playerId: string) => ({ type: "yellowCard" as const, playerId });
const red = (playerId: string) => ({ type: "redCard" as const, playerId });

describe("kart ve sakatlık sonuçları", () => {
  it("tek sarı birikime sayılır; ceza yok", () => {
    const a = matchAftermath([yellow("p1"), yellow("p2")], [], rules);
    expect(a.countedYellows.sort()).toEqual(["p1", "p2"]);
    expect(a.bans.size).toBe(0);
  });

  it("ikinci sarıdan kırmızı: 1 maç; o maçtaki sarılar birikime sayılmaz", () => {
    const a = matchAftermath([yellow("p1"), yellow("p1"), red("p1")], [], rules);
    expect([...a.bans]).toEqual([["p1", 1]]);
    expect(a.countedYellows).toEqual([]);
  });

  it("direkt kırmızı: 2 maç; önceki tek sarısı birikime sayılır", () => {
    const direct = matchAftermath([red("p1")], [], rules);
    expect([...direct.bans]).toEqual([["p1", 2]]);
    const withYellow = matchAftermath([yellow("p1"), red("p1")], [], rules);
    expect([...withYellow.bans]).toEqual([["p1", 2]]);
    expect(withYellow.countedYellows).toEqual(["p1"]);
  });

  it("sakatlık süresi oyuncuya yazılır; kart olmayan olaylar yok sayılır", () => {
    const a = matchAftermath(
      [
        { type: "foul", playerId: "p9" },
        { type: "injury", playerId: "p3" },
      ],
      [{ playerId: "p3", matches: 3 }],
      rules,
    );
    expect([...a.injuries]).toEqual([["p3", 3]]);
    expect(a.bans.size + a.countedYellows.length).toBe(0);
  });

  it("sarı kart birikimi: sınıra ulaşınca ceza gelir ve sayaç sıfırlanır", () => {
    expect(addYellow(0, rules)).toEqual({ yellowCards: 1, ban: 0 });
    expect(addYellow(2, rules)).toEqual({ yellowCards: 3, ban: 0 });
    expect(addYellow(3, rules)).toEqual({ yellowCards: 0, ban: 1 });
  });
});

describe("maç kadrosu", () => {
  const player = (id: string, over: Partial<SquadCandidate> = {}): SquadCandidate => ({
    id,
    squad: "first",
    currentAbility: 50,
    injuredMatches: 0,
    suspendedMatches: 0,
    ...over,
  });
  const firstTeam = (n: number) => Array.from({ length: n }, (_, i) => player(`a${i}`));

  it("sakat ve cezalı oyuncular kadroya girmez; PAF'a dokunulmaz", () => {
    const squad = [
      ...firstTeam(12),
      player("sakat", { injuredMatches: 2 }),
      player("cezali", { suspendedMatches: 1 }),
      player("genc", { squad: "paf", currentAbility: 90 }),
    ];
    const ids = matchSquad(squad).map((p) => p.id);
    expect(ids).toHaveLength(12);
    expect(ids).not.toContain("sakat");
    expect(ids).not.toContain("cezali");
    expect(ids).not.toContain("genc");
  });

  it("11 kişi çıkmıyorsa eksik kadar PAF oyuncusu eklenir (en iyiler)", () => {
    const squad = [
      ...firstTeam(9),
      player("sakat", { injuredMatches: 1 }),
      player("g1", { squad: "paf", currentAbility: 40 }),
      player("g2", { squad: "paf", currentAbility: 60 }),
      player("g3", { squad: "paf", currentAbility: 55 }),
      player("g4", { squad: "paf", currentAbility: 70, injuredMatches: 1 }),
    ];
    const ids = matchSquad(squad).map((p) => p.id);
    expect(ids).toHaveLength(11);
    expect(ids.slice(9)).toEqual(["g2", "g3"]);
  });

  it("PAF da yetmezse son çare: önce sakat, sonra cezalı oyuncu", () => {
    const squad = [
      ...firstTeam(8),
      player("cezali", { suspendedMatches: 1, currentAbility: 99 }),
      player("sakat-uzun", { injuredMatches: 4 }),
      player("sakat-kisa", { injuredMatches: 1 }),
      player("g1", { squad: "paf" }),
    ];
    const ids = matchSquad(squad).map((p) => p.id);
    expect(ids).toHaveLength(11);
    expect(ids.slice(8)).toEqual(["g1", "sakat-kisa", "sakat-uzun"]);
  });

  it("kiralık oyuncu sahibi olan kulübe karşı kadro dışıdır; başka rakibe ve dostlukta oynar", () => {
    const squad = [
      ...firstTeam(11),
      player("kiralik", { loanFromClubId: "sahip", currentAbility: 99 }),
    ];
    const at = new Date(0);
    expect(matchSquad(squad, at, "sahip").map((p) => p.id)).not.toContain("kiralik");
    expect(matchSquad(squad, at, "baska").map((p) => p.id)).toContain("kiralik");
    // Rakip verilmezse (dostluk maçı) kısıt yok.
    expect(matchSquad(squad, at).map((p) => p.id)).toContain("kiralik");
    expect(matchSquad(squad, at, null).map((p) => p.id)).toContain("kiralik");
  });

  it("11 kişi çıkmıyorsa kiralık oyuncu en son çaredir (PAF, sakat ve cezalıdan sonra)", () => {
    const squad = [
      ...firstTeam(7),
      player("kiralik", { loanFromClubId: "sahip", currentAbility: 99 }),
      player("cezali", { suspendedMatches: 1 }),
      player("sakat", { injuredMatches: 1 }),
      player("g1", { squad: "paf" }),
    ];
    const ids = matchSquad(squad, new Date(0), "sahip").map((p) => p.id);
    expect(ids).toHaveLength(11);
    expect(ids.slice(7)).toEqual(["g1", "sakat", "cezali", "kiralik"]);
    // 10 kişiyle yetinilmez ama gerekmedikçe de alınmaz.
    const enough = [...firstTeam(10), player("g1", { squad: "paf" }), squad[7]!];
    expect(matchSquad(enough, new Date(0), "sahip").map((p) => p.id)).not.toContain("kiralik");
  });
});

describe("maç sonucunun oyunculara etkisi (saf)", () => {
  const DAY = 86_400_000;
  const at = new Date("2027-01-10T18:00:00Z");
  const DAYS = [2, 5, 9, 14, 17, 20];
  const injury = { matchAt: at, days: DAYS };
  const row = (
    id: string,
    injuredMatches = 0,
    suspendedMatches = 0,
    yellowCards = 0,
    injuredUntil: Date | null = null,
  ) => ({ id, injuredMatches, suspendedMatches, yellowCards, injuredUntil });

  it("kadro dışı kalan cezalı (ve eski sayaçlı sakat) bir maçını tamamlar; oynayan tamamlamaz", () => {
    const out = applyAftermath(
      [row("out", 2, 1), row("lastResort", 2)],
      new Set(["lastResort"]),
      matchAftermath([], [], rules),
      rules,
      injury,
    );
    expect(out.map((r) => [r.injuredMatches, r.suspendedMatches])).toEqual([
      [1, 0],
      [2, 0],
    ]);
  });

  it("maçtaki sakatlık zamanla yazılır (maç × gün); kırmızı ve sarı birikimi eklenir", () => {
    const out = applyAftermath(
      [row("inj"), row("red"), row("y", 0, 0, 3)],
      new Set(["inj", "red", "y"]),
      matchAftermath([red("red"), yellow("y")], [{ playerId: "inj", matches: 2 }], rules),
      rules,
      injury,
    );
    expect(out).toEqual([
      row("inj", 0, 0, 0, new Date(at.getTime() + 5 * DAY)),
      row("red", 0, 2),
      row("y", 0, 1, 0),
    ]);
  });

  it("daha uzun süren sakatlık kısalmaz", () => {
    const later = new Date(at.getTime() + 25 * DAY);
    expect(injuryUntil(later, at, 6, DAYS)).toBe(later);
    expect(injuryUntil(null, at, 1, DAYS).getTime()).toBe(at.getTime() + 2 * DAY);
  });

  it("gün tablosu: ağırlık 1–6, en çok 20 gün; tablo kısaysa son değer", () => {
    expect([1, 2, 3, 4, 6].map((m) => injuryDays(m, DAYS))).toEqual([2, 5, 9, 14, 20]);
    expect(injuryDays(9, DAYS)).toBe(20);
    expect(injuryDays(0, DAYS)).toBe(2);
    expect(injuryDays(4, [3, 7])).toBe(7);
  });

  it("sakat mı: bitiş henüz gelmediyse", () => {
    expect(isInjured(null, at)).toBe(false);
    expect(isInjured(new Date(at.getTime() + 1), at)).toBe(true);
    expect(isInjured(at, at)).toBe(false);
  });
});

describe("sakatlık maç saatine göre", () => {
  const kickoff = new Date("2027-01-10T18:00:00Z");
  const p = (id: string, injuredUntil: Date | null): SquadCandidate => ({
    id,
    squad: "first",
    currentAbility: 60,
    injuredMatches: 0,
    suspendedMatches: 0,
    injuredUntil,
  });

  it("bitişi maçtan sonra olan oynamaz; maçtan önce bitmişse oynar", () => {
    const squad = [
      p("healed", new Date(kickoff.getTime() - 1)),
      p("injured", new Date(kickoff.getTime() + 1)),
      ...Array.from({ length: 11 }, (_, i) => p(`f${i}`, null)),
    ];
    const ids = matchSquad(squad, kickoff).map((x) => x.id);
    expect(ids).toContain("healed");
    expect(ids).not.toContain("injured");
    expect(injuredAt(squad[1]!, kickoff)).toBe(true);
    expect(injuredAt(squad[0]!, kickoff)).toBe(false);
  });
});
