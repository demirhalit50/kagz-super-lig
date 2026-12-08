import { describe, expect, it } from "vitest";
import {
  elevenAverage,
  playingTimeMessage,
  playingTimeWindow,
  wantsPlayingTime,
  type ClubLeagueMatch,
  type PlayingTimeCandidate,
  type PlayingTimeRules,
} from "./playing-time";

const RULES: PlayingTimeRules = { matches: 4, mediaDarlingMatches: 3, minMinutes: 45 };

const player = (over: Partial<PlayingTimeCandidate> = {}): PlayingTimeCandidate => ({
  id: "p",
  currentAbility: 80,
  personality: "standard",
  unavailable: false,
  ...over,
});

/** Kulübün maçları, yeniden eskiye: her biri oyuncunun dakikası (null: maç kadrosunda değildi). */
const recent = (...minutes: (number | null)[]): Pick<ClubLeagueMatch, "squad" | "minutes">[] =>
  minutes.map((m) => {
    const played: Record<string, number> = { x: 90 };
    if (m) played.p = m;
    return { squad: new Set(m === null ? ["x"] : ["x", "p"]), minutes: played };
  });

describe("süre isteyen oyuncu kuralı", () => {
  it("son 4 lig maçında toplam 45 dakikadan az oynayan, ilk 11 ortalamasından iyi oyuncu ister", () => {
    expect(wantsPlayingTime(player(), recent(0, 0, 0, 0), 75, RULES)).toBe(true);
    expect(wantsPlayingTime(player(), recent(10, 14, 0, 20), 75, RULES)).toBe(true);
    // Toplam 45: az değil.
    expect(wantsPlayingTime(player(), recent(15, 10, 0, 20), 75, RULES)).toBe(false);
    expect(wantsPlayingTime(player(), recent(0, 90, 0, 0), 75, RULES)).toBe(false);
    // Yalnızca son 4 maça bakılır.
    expect(wantsPlayingTime(player(), recent(0, 0, 0, 0, 90), 75, RULES)).toBe(true);
  });

  it("MY'si ilk 11 ortalamasının üstünde olmalı (eşit yetmez)", () => {
    const zeros = recent(0, 0, 0, 0);
    expect(wantsPlayingTime(player({ currentAbility: 75 }), zeros, 75, RULES)).toBe(false);
    expect(wantsPlayingTime(player({ currentAbility: 74 }), zeros, 75, RULES)).toBe(false);
    expect(wantsPlayingTime(player({ currentAbility: 76 }), zeros, 75.5, RULES)).toBe(true);
    // İlk 11 kaydı yoksa kimse istemez.
    expect(wantsPlayingTime(player(), zeros, null, RULES)).toBe(false);
  });

  it("sakat ya da cezalı oyuncu istemez", () => {
    expect(wantsPlayingTime(player({ unavailable: true }), recent(0, 0, 0, 0), 75, RULES)).toBe(
      false,
    );
  });

  it("kulüp yeterince lig maçı oynamadıysa kimse istemez", () => {
    expect(wantsPlayingTime(player(), recent(0, 0, 0), 75, RULES)).toBe(false);
    expect(wantsPlayingTime(player(), [], 75, RULES)).toBe(false);
  });

  it("oynayamadığı maç (kadroda değildi: yeni geldi, sakattı, cezalıydı) için istemez", () => {
    expect(wantsPlayingTime(player(), recent(0, 0, 0, null), 75, RULES)).toBe(false);
    expect(wantsPlayingTime(player(), recent(0, null, 0, 0), 75, RULES)).toBe(false);
    // Pencerenin dışındaki maçta kadroda olmaması engel değil.
    expect(wantsPlayingTime(player(), recent(0, 0, 0, 0, null), 75, RULES)).toBe(true);
  });

  it("medya düşkünü oyuncuda 3 maç yeter", () => {
    const media = player({ personality: "mediaDarling" });
    expect(playingTimeWindow("mediaDarling", RULES)).toBe(3);
    expect(playingTimeWindow("lazy", RULES)).toBe(4);
    expect(wantsPlayingTime(media, recent(0, 0, 0), 75, RULES)).toBe(true);
    expect(wantsPlayingTime(player(), recent(0, 0, 0), 75, RULES)).toBe(false);
    // Dördüncü (eski) maçta oynamış olması medya düşkününü durdurmaz.
    expect(wantsPlayingTime(media, recent(0, 0, 0, 90), 75, RULES)).toBe(true);
    expect(wantsPlayingTime(media, recent(0, 0, 45, 0), 75, RULES)).toBe(false);
  });

  it("ilk 11 ortalaması: düz ortalama; oyuncu yoksa null", () => {
    expect(elevenAverage([70, 80, 75])).toBe(75);
    expect(elevenAverage([])).toBeNull();
  });

  it("mesaj: tek oyuncuda adıyla, birden çok oyuncuda sayıyla; kural sayısı metinde", () => {
    expect(playingTimeMessage(["Ali Yılmaz"], 45)).toMatchObject({
      title: "Ali Yılmaz süre istiyor",
    });
    const many = playingTimeMessage(["Ali Yılmaz", "Veli Kaya", "Can Demir"], 45);
    expect(many.title).toBe("3 oyuncun süre istiyor");
    expect(many.body).toContain("Ali Yılmaz, Veli Kaya ve Can Demir son lig maçlarında");
    expect(many.body).toContain("en az 45 dakika");
  });
});
