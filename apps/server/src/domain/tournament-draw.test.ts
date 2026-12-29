import { tournamentFills, tournamentRounds } from "@kagz/shared";
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { drawTournament, pairRound, tournamentDrawSeed } from "./tournament-draw";

const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");
const startsAt = new Date("2030-01-01T18:00:00.000Z");
const club = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const never = (n: number) => ({ clubId: club(n), lastPlayedAt: null });
const range = (count: number, from = 1) => Array.from({ length: count }, (_, i) => from + i);

/** Belgedeki tarifin bağımsız hesabı (shared `tournament.ts`). */
const orderBy = (ids: string[], drawSeed: string, part: "select" | "bracket") => {
  const key = (id: string) => sha256(`${drawSeed}:${part}:${id}`);
  return [...ids].sort((a, b) => (key(a) < key(b) ? -1 : 1));
};

describe("Salı Turnuvası kurası", () => {
  it("kura tohumu belgedeki formüldür ve katılanların sırasından bağımsızdır", () => {
    const ids = [club(3), club(1), club(2)];
    const expected = sha256(
      `kagz-tournament-draw:v1|2030-01-01T18:00:00.000Z|${club(1)},${club(2)},${club(3)}|tohum`,
    );
    expect(tournamentDrawSeed(startsAt, ids, "tohum")).toBe(expected);
    expect(tournamentDrawSeed(startsAt, [...ids].reverse(), "tohum")).toBe(expected);
    expect(tournamentDrawSeed(startsAt, ids, "baska")).not.toBe(expected);
  });

  it("3'ten az kulüple turnuva yok; 3–8 kulüple hepsi oynar, fazlası dışarıda kalır", () => {
    const draw = (count: number) =>
      drawTournament({ startsAt, seed: "tohum", entrants: range(count).map(never) });
    expect(draw(2)).toBeNull();
    for (const [count, size] of [
      [3, 4],
      [4, 4],
      [5, 8],
      [6, 8],
      [7, 8],
    ] as const) {
      expect(draw(count)).toMatchObject({ size, left: [] });
      expect(draw(count)!.order).toHaveLength(count);
    }
    expect(draw(8)).toMatchObject({ size: 8, left: [] });
    expect(draw(11)!.size).toBe(8);
    expect(draw(11)!.left).toHaveLength(3);
  });

  it("eşleşme sırası kura tohumundan yeniden hesaplanır", () => {
    const entrants = range(8).map(never);
    const ids = entrants.map((e) => e.clubId);
    const draw = drawTournament({ startsAt, seed: "tohum", entrants })!;
    expect(draw.drawSeed).toBe(tournamentDrawSeed(startsAt, ids, "tohum"));
    expect(draw.order).toEqual(orderBy(ids, draw.drawSeed, "bracket"));
    expect([...draw.order].sort()).toEqual([...ids].sort());
    // Aynı girdi aynı kura; başka tohum başka kura.
    expect(drawTournament({ startsAt, seed: "tohum", entrants })).toEqual(draw);
    expect(drawTournament({ startsAt, seed: "baska", entrants })!.order).not.toEqual(draw.order);
  });

  it("yer yetmezse en uzun süredir oynamayanlar girer; eşitlikte seçim sırası belirler", () => {
    const day = (n: number) => new Date(startsAt.getTime() - n * 86_400_000);
    const entrants = [
      // Geçen hafta oynayan üç kulüp.
      ...range(3).map((n) => ({ clubId: club(n), lastPlayedAt: day(7) })),
      // Üç hafta önce oynayan bir kulüp ve hiç oynamamış altı kulüp.
      { clubId: club(4), lastPlayedAt: day(21) },
      ...range(6, 5).map(never),
    ];
    const draw = drawTournament({ startsAt, seed: "tohum", entrants })!;
    expect(draw.size).toBe(8);
    // Hiç oynamayanlar ve en eski oynayan kesin girer.
    for (const n of range(7, 4)) expect(draw.order).toContain(club(n));
    // Geçen hafta oynayan üç kulüpten biri girer: seçim sırasında en öndeki.
    const lastWeek = range(3).map(club);
    const ids = entrants.map((e) => e.clubId);
    const ranked = orderBy(ids, draw.drawSeed, "select").filter((id) => lastWeek.includes(id));
    expect(draw.order).toContain(ranked[0]);
    expect(draw.left).toEqual(ranked.slice(1));
    expect(draw.order).toEqual(
      orderBy(
        ids.filter((id) => !draw.left.includes(id)),
        draw.drawSeed,
        "bracket",
      ),
    );
  });
});

describe("Salı Turnuvası turları: tek kalan", () => {
  const bot = (n: number) => `bbbbbbbb-0000-4000-8000-${String(n).padStart(12, "0")}`;
  type Tie = { homeClubId: string; awayClubId: string; winnerClubId: string };
  /** Turnuvayı baştan sona oynatır; galibi `home` seçer. */
  const play = (
    count: number,
    bots: string[],
    seed: string,
    home: (round: number, slot: number) => boolean,
  ) => {
    const draw = drawTournament({ startsAt, seed, entrants: range(count).map(never) })!;
    const played: Tie[][] = [];
    const rounds = [];
    for (let r = 0; r < tournamentRounds(draw.size).length; r++) {
      const next = pairRound({
        drawSeed: draw.drawSeed,
        participants: draw.order,
        played,
        bots,
      });
      rounds.push(next);
      played.push(
        next.pairs.map(([h, a], slot) => ({
          homeClubId: h,
          awayClubId: a,
          winnerClubId: home(r, slot) ? h : a,
        })),
      );
    }
    return { draw, rounds, played, fills: tournamentFills(draw.order, played) };
  };

  it("3–8 kulüp, 0–3 bot: herkes ilk turda oynar ya da bay geçer, tek şampiyon çıkar", () => {
    for (let count = 3; count <= 8; count++) {
      for (let bots = 0; bots <= 3; bots++) {
        // Bir turda en çok 4 maç, en çok 3 tur: galiplerin bütün dağılımlarından örnekler.
        for (let mask = 0; mask < 128; mask += 5) {
          const t = play(
            count,
            range(bots).map(bot),
            `tohum-${mask}`,
            (r, slot) => ((mask >> ((r * 4 + slot) % 7)) & 1) === 1,
          );
          const first = t.rounds[0]!;
          const inFirst = [...first.pairs.flat(), ...(first.bye ? [first.bye] : [])];
          for (const id of t.draw.order) expect(inFirst.filter((x) => x === id)).toHaveLength(1);
          // Finalde tek maç, bay yok; geriye tek kulüp kalır.
          expect(t.rounds.at(-1)).toMatchObject({ bye: null, bot: null });
          expect(t.rounds.at(-1)!.pairs).toHaveLength(1);
          expect(t.fills.at(-1)!.advancing).toHaveLength(1);
          // Aynı kulüp iki kez tek kalmaz; tek kalan bot olmaz; bot turnuvaya bir kez girer.
          const odds = t.fills.flatMap((f) => f.oddClubId ?? []);
          expect(new Set(odds).size).toBe(odds.length);
          for (const id of odds) expect(t.draw.order).toContain(id);
          const guests = t.fills.flatMap((f) => f.botClubId ?? []);
          expect(new Set(guests).size).toBe(guests.length);
          // Eşleşmelerden okunan tek kalanlar kuranınkiyle aynıdır.
          t.rounds.forEach((r, i) => {
            expect(t.fills[i]).toMatchObject({ botClubId: r.bot, byeClubId: r.bye });
            // Bot varken bay geçilmez.
            if (r.bye) expect(bots).toBe(guests.length);
          });
        }
      }
    }
  });

  it("çift sayıda kulüpte bot ve bay yok: tablo eskisi gibi sabit", () => {
    for (const count of [4, 8]) {
      const t = play(count, [bot(1), bot(2)], "tohum", () => true);
      expect(t.fills.every((f) => f.oddClubId === null)).toBe(true);
      const o = t.draw.order;
      expect(t.rounds[0]!.pairs[0]).toEqual([o[0], o[1]]);
      expect(t.rounds[1]!.pairs[0]).toEqual([o[0], o[2]]);
    }
  });

  it("tek kalan ve bot kura tohumundan yeniden hesaplanır", () => {
    const first = (ids: string[], seed: string) => {
      const key = (id: string) => sha256(`${seed}:${id}`);
      return [...ids].sort((a, b) => (key(a) < key(b) ? -1 : 1))[0];
    };
    const bots = range(3).map(bot);
    // 6 kulüp: ilk turda üç maç, yarı finale üç kulüp kalır; biri botla oynar.
    const six = play(6, bots, "tohum", () => true);
    expect(six.rounds[0]).toMatchObject({ bot: null, bye: null });
    const winners = six.fills[0]!.advancing;
    const odd = first(winners, `${six.draw.drawSeed}:odd:1`);
    const guest = first(bots, `${six.draw.drawSeed}:bot`);
    expect(six.rounds[1]!.pairs).toEqual([winners.filter((id) => id !== odd), [odd, guest]]);
    // 5 kulüp, bot yok: sıranın sonuncusu bay geçer, yarı finalde bir daha tek kalmaz.
    const five = play(5, [], "tohum", () => true);
    expect(five.rounds[0]!.bye).toBe(five.draw.order[4]);
    expect(five.rounds[0]!.pairs).toHaveLength(2);
    const candidates = five.fills[0]!.advancing.slice(0, 2);
    expect(five.rounds[1]!.bye).toBe(first(candidates, `${five.draw.drawSeed}:odd:1`));
  });

  it("tek bot çeyrek finalde oynadıysa yarı finalde geri gelmez: tek kalan bay geçer", () => {
    // Bot (son maçın deplasmanı) elenir.
    const t = play(5, [bot(1)], "tohum", () => true);
    expect(t.rounds[0]).toMatchObject({ bot: bot(1), bye: null });
    expect(t.rounds[0]!.pairs.at(-1)).toEqual([t.draw.order[4], bot(1)]);
    expect(t.rounds[1]!.bot).toBeNull();
    expect(t.rounds[1]!.bye).not.toBeNull();
  });
});
