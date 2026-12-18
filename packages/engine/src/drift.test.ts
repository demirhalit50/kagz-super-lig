import type { PositionFrame, Side } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { recordDecisions, type DecisionRecord } from "./decision-log";
import { simulateMatch } from "./simulate";
import { makeBalancedTeams } from "./test-helpers";

/**
 * Görüntü kayması: ekranda görünen top (konum kaydı) motorun kararını verdiği topla aynı yerde mi.
 *
 * Motor her kararı kendi top kaydındaki noktaya göre verir; ekran aynı kayıttan oyuncuları koşturup
 * topu onlara taşır. Top, kararı veren oyuncuya yetişmeden karar verilirse izleyici topu başka yerde
 * görür ("orta sahadan şut", "boştaki adama pas yok"). Ölçüm `cli/audit.ts`'teki "drift" maddesiyle
 * aynıdır; sınırlar ölçülen değerlerin (motor 0.50.0) biraz üstündedir.
 */

/** Sonrasında top yerine taşınır: kayma sayılmaz (`cli/audit.ts` ile aynı liste). */
const DEAD = new Set<string>([
  "goal",
  "goalKick",
  "corner",
  "throwIn",
  "freeKick",
  "kickoff",
  "offside",
  "penalty",
  "halfTime",
  "foul",
  "injury",
  "substitution",
  "yellowCard",
  "redCard",
  "save",
  "miss",
]);

const MATCHES = 8;
const teams = makeBalancedTeams("kayma", 4);

/** `t` anına en yakın karenin sırası. */
function indexAt(frames: PositionFrame[], t: number): number {
  let lo = 0;
  let hi = frames.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (frames[mid]!.t < t) lo = mid + 1;
    else hi = mid;
  }
  const before = frames[lo - 1];
  return before && Math.abs(before.t - t) < Math.abs(frames[lo]!.t - t) ? lo - 1 : lo;
}
const metres = (p: readonly number[]): [number, number] => [p[0]! / 10, p[1]! / 10];
const dist = (a: readonly number[], b: readonly number[]) =>
  Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!);
const player = (f: PositionFrame, side: Side, slot: number): [number, number] =>
  metres([f[side][2 * slot]!, f[side][2 * slot + 1]!]);

interface Sample {
  /** Ekrandaki topun motorun topuna uzaklığı (m). */
  gap: number;
  /** Önceki adım: aksiyon ve top rakibe pas arasıyla mı geçti. */
  cut: boolean;
  /** Pas arasında: topun kesen oyuncuya en yakın geçişi (m). */
  reach: number;
  /** Pas arasında: vuruş anında topun gittiği yönde (15°) bir arkadaş var mı (vuruş bulunamadıysa null). */
  aimed: boolean | null;
  /**
   * Pas arasında: vuruş anında kesen oyuncu, takımının saha oyuncuları içinde topun kesileceği yere
   * en yakın duran mı (vuruş bulunamadıysa null).
   */
  nearest: boolean | null;
}

/** Pasın vuruş karesi: top yarım saniyede 4,5 m'den çok gider (ayaktaki top gitmez); yoksa −1. */
function kickFrame(frames: PositionFrame[], pass: DecisionRecord): number {
  let k = indexAt(frames, pass.t) + 1;
  const ball = (i: number) => metres(frames[i]!.ball);
  while (k < frames.length && frames[k]!.t < pass.t + 6 && dist(ball(k), ball(k - 1)) <= 4.5) k++;
  return k >= frames.length - 1 || frames[k]!.t >= pass.t + 6 ? -1 : k;
}

/** Kesilen pas, pasörün bir arkadaşına dönük mü: vuruş karesinde topun yönüne bakılır. */
function aimedAtMate(frames: PositionFrame[], pass: DecisionRecord): boolean | null {
  const k = kickFrame(frames, pass);
  if (k < 0) return null;
  const from = metres(frames[k - 1]!.ball);
  const to = metres(frames[k]!.ball);
  const dir = Math.atan2(to[1] - from[1], to[0] - from[0]);
  for (let slot = 1; slot < 11; slot++) {
    const p = player(frames[k - 1]!, pass.side, slot);
    if (slot === pass.slot || dist(p, from) < 3) continue;
    const a = Math.atan2(p[1] - from[1], p[0] - from[0]) - dir;
    if (Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) < (15 * Math.PI) / 180) return true;
  }
  return false;
}

/**
 * Kesen oyuncu (`cut` kararını veren), pasın vuruş karesinde takımının saha oyuncuları içinde topun
 * kesileceği yere (motorun noktası) en yakın duran mı.
 */
function cutByNearest(
  frames: PositionFrame[],
  pass: DecisionRecord,
  cut: DecisionRecord,
): boolean | null {
  const k = kickFrame(frames, pass);
  if (k < 0 || cut.slot === 0) return null;
  const at = metres(cut.ball);
  const own = dist(player(frames[k - 1]!, cut.side, cut.slot), at);
  for (let slot = 1; slot < 11; slot++) {
    if (slot !== cut.slot && dist(player(frames[k - 1]!, cut.side, slot), at) < own) return false;
  }
  return true;
}

function measure(): Sample[] {
  const out: Sample[] = [];
  for (let i = 0; i < MATCHES; i++) {
    const home = teams[i % 4]!;
    const away = teams[(i + 1 + (i % 3)) % 4]!;
    const { result, decisions } = recordDecisions(() =>
      simulateMatch(home, away === home ? teams[(i + 2) % 4]! : away, `kayma:${i}`),
    );
    const frames = result.frames;
    let prev: DecisionRecord | null = null;
    let prevDead = true;
    for (const d of decisions) {
      const wasDead = prevDead;
      const p = prev;
      prevDead = d.after.events.some((e) => DEAD.has(e));
      prev = d;
      if (wasDead || !p) continue;
      const f = frames[indexAt(frames, d.t)]!;
      const cut = p.side !== d.side && p.after.events.includes("interception");
      let reach = 0;
      if (cut) {
        reach = Infinity;
        const end = indexAt(frames, d.after.t + 0.5);
        for (let k = indexAt(frames, p.t); k <= end; k++) {
          const g = frames[k]!;
          reach = Math.min(reach, dist(metres(g.ball), player(g, d.side, d.slot)));
        }
      }
      out.push({
        gap: dist(metres(f.ball), metres(d.ball)),
        cut,
        reach,
        aimed: cut ? aimedAtMate(frames, p) : null,
        nearest: cut ? cutByNearest(frames, p, d) : null,
      });
    }
  }
  return out;
}

describe("görüntü kayması: ekrandaki top motorun topuyla aynı yerde", () => {
  const samples = measure();
  const share = (rows: Sample[], test: (s: Sample) => boolean) =>
    rows.filter(test).length / rows.length;

  it("açık oyundaki kararların çok azında top 15 m'den uzakta (0.46.0'da %24)", () => {
    expect(samples.length).toBeGreaterThan(4000);
    // Ölçülen %4,0 (0.48.1'de %6,0: topu kesen henüz en yakınlardan seçilmiyordu).
    expect(share(samples, (s) => s.gap > 15)).toBeLessThan(0.065);
  });

  it("pas arasından sonra da top kesen oyuncunun yanında (0.46.0'da %60–85 uzaktaydı)", () => {
    const cuts = samples.filter((s) => s.cut);
    expect(cuts.length).toBeGreaterThan(400);
    // Ölçülen %2,5 (0.48.1'de %10,8).
    expect(share(cuts, (s) => s.gap > 15)).toBeLessThan(0.06);
  });

  it("kesilen top kesene gerçekten gelir: 3 m'ye hiç yaklaşmadan oynanan top nadir", () => {
    const cuts = samples.filter((s) => s.cut);
    expect(share(cuts, (s) => s.reach > 3)).toBeLessThan(0.07);
    expect(share(cuts, (s) => s.reach > 8)).toBeLessThan(0.015);
  });

  it("kesilen pasların çoğu yine bir arkadaşa dönük (isteyen arkadaş pas yoluna girer)", () => {
    const seen = samples.filter((s) => s.aimed !== null);
    expect(seen.length).toBeGreaterThan(400);
    // Ölçülen ~%67 (30 maçta %68; 0.46.0'da ~%79; isteyen arkadaş olmadan ~%60).
    expect(share(seen, (s) => s.aimed === true)).toBeGreaterThan(0.61);
  });

  it("pası, vuruş anında topun kesileceği yere en yakın duran savunmacı keser", () => {
    const seen = samples.filter((s) => s.nearest !== null);
    expect(seen.length).toBeGreaterThan(400);
    // Ölçülen %87 (0.48.1'de yarısı: kesen kurayla seçiliyor, 15–25 m öteden koşuyordu).
    expect(share(seen, (s) => s.nearest === true)).toBeGreaterThan(0.78);
  });
});
