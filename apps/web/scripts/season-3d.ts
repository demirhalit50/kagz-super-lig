/**
 * Sezon analizinin 3D bölümü: aynı anı üç yerden karşılaştırır. Motorun hesabı (karar ve topun
 * yeri), maçın kaydı (konum ve olaylar) ve 3D'nin çizdiği yerler (`goal3d/play-track.ts` ›
 * `playFrame`). Hiçbirini değiştirmez.
 *
 *   pnpm --filter @kagz/engine exec tsx --tsconfig ../../apps/web/tsconfig.json \
 *     ../../apps/web/scripts/season-3d.ts <sezon.jsonl> [--out rapor-3d.md] [--examples 5]
 *
 * Döküm: `packages/engine/src/cli/season-export.sql`. Ölçülen, oyuncunun ve topun YERİDİR; vücut
 * hareketi (bacak, duruş) ve sahnenin son düzeltmeleri (`stride.ts`, `apart.ts`) kapsam dışıdır.
 */
import { createReadStream, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { parseArgs } from "node:util";
import type { MatchEvent, PositionFrame, Side } from "@kagz/shared";
import { loadEngine } from "../../../packages/engine/src/cli/engine-version";
import { mismatches, type MatchRow } from "../../../packages/engine/src/cli/season-core";
import { BAND_EDGES } from "../../../packages/engine/src/zones";
import { describePlay, playFrame } from "../src/features/goal3d/play-track";
import { interpolateFrame, lineupsAt } from "../src/features/match/replay";

const { values, positionals } = parseArgs({
  options: { out: { type: "string" }, examples: { type: "string", default: "5" } },
  allowPositionals: true,
});
const file = positionals[0];
if (!file) {
  console.error("Kullanım: season-3d.ts <sezon.jsonl> [--out rapor-3d.md]");
  process.exit(2);
}
const keep = Number(values.examples);
const STEP = 0.25;

interface Check {
  title: string;
  base: string;
  total: number;
  count: number;
  examples: { score: number; text: string }[];
}
const checks = new Map<string, Check>();
function check(key: string, title: string, base: string) {
  const c = checks.get(key) ?? { title, base, total: 0, count: 0, examples: [] };
  checks.set(key, c);
  return (bad: boolean, score: number, text: () => string) => {
    c.total++;
    if (!bad) return;
    c.count++;
    if (c.examples.length < keep || score > c.examples.at(-1)!.score) {
      c.examples.push({ score, text: text() });
      c.examples.sort((a, b) => b.score - a.score);
      c.examples.length = Math.min(keep, c.examples.length);
    }
  };
}
const TOUCH: Partial<Record<MatchEvent["type"], string>> = {
  pass: "pas",
  longBall: "uzun top",
  cross: "orta",
  shot: "şut",
  dribble: "çalım",
  tackle: "top kapma",
  interception: "araya girme",
  save: "kurtarış",
};
const dist = (a: readonly number[], b: readonly number[]) =>
  Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!) / 10;
const at = (f: PositionFrame, side: Side, slot: number) =>
  [f[side][slot * 2]!, f[side][slot * 2 + 1]!] as const;
const tr = (v: number, d = 1) => v.toFixed(d).replace(".", ",");
const clock = (t: number, events: readonly MatchEvent[]) => {
  const half = events.find((e) => e.type === "halfTime")?.t ?? Infinity;
  const s = t >= half ? 2700 + t - half : t;
  return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
};
/** Uzaklıkların dağılımı (ortalama, yüzdelik). */
const spread = new Map<string, number[]>();
const note = (key: string, v: number) => {
  const list = spread.get(key) ?? [];
  list.push(v);
  spread.set(key, list);
};

let matches = 0;
const skipped: string[] = [];
for await (const text of createInterface({ input: createReadStream(file, "utf8") })) {
  if (!text.startsWith("{")) continue;
  const m = JSON.parse(text) as MatchRow | { kind: "meta" | "player" };
  if (m.kind !== "match") continue;
  const name = `${m.input.home.meta?.name ?? "Ev"} ${m.score.home}-${m.score.away} ${m.input.away.meta?.name ?? "Deplasman"}`;
  const frames = m.positions;
  if (!m.events || frames.length < 3) {
    skipped.push(`${name}: konum ya da olay kaydı yok`);
    continue;
  }
  matches++;
  const nearestFrame = (t: number) =>
    frames[Math.min(frames.length - 1, Math.max(0, Math.round(t / 0.5)))]!;
  const events: MatchEvent[] = m.events.map((e, seq) => ({
    seq,
    t: e[0],
    minute: e[6],
    type: e[1],
    side: e[2],
    playerId: e[3],
    targetPlayerId: e[4],
    zone: null,
    xg: e[5],
    ...(e[7] ? { shotKind: e[7] } : {}),
    ...(e[8] ? { woodwork: e[8] } : {}),
    ...(e[9] === null ? {} : { difficulty: e[9] }),
    snapshot: nearestFrame(e[0]),
  }));
  describePlay(frames, events, m.lineups, true);
  const last = (frames.length - 1) * 0.5;
  const shown = (t: number) => playFrame(frames, Math.min(last, Math.max(0, t)))!;
  const recorded = (t: number) => interpolateFrame(frames, Math.min(last, Math.max(0, t)))!;
  const place = (t: number) => `${name}, ${clock(t, events)}`;

  // Oyunun durduğu anlar (devre arası, gol sonrası, sahneler): sıçrama sayılmaz.
  const dead = events
    .map((e, k) => ({ e, next: events[k + 1] }))
    .filter(({ e }) =>
      [
        "goal",
        "halfTime",
        "fullTime",
        "kickoff",
        "corner",
        "freeKick",
        "penalty",
        "goalKick",
        "throwIn",
        "foul",
        "offside",
        "injury",
        "substitution",
        "yellowCard",
        "redCard",
        "miss",
      ].includes(e.type),
    )
    .map(({ e, next }) => [e.t - 1, (next?.t ?? e.t) + 1] as const);
  let d = 0;
  const stopped = (t: number) => {
    while (d < dead.length && dead[d]![1] < t) d++;
    for (let k = d; k < dead.length && dead[k]![0] <= t; k++) if (dead[k]![1] >= t) return true;
    return false;
  };

  // 1. Çizim ile kayıt arasındaki fark ve sıçramalar.
  const ballGap = check(
    "ballGap",
    "3D'deki top kayıttaki toptan 5 metreden uzakta",
    "oyun sürerken saniyede 4 an",
  );
  const bodyGap = check(
    "bodyGap",
    "3D'deki oyuncu kayıttaki yerinden 5 metreden uzakta",
    "oyun sürerken saniyede 4 an × 22 oyuncu",
  );
  const ballJump = check(
    "ballJump",
    "3D'de top bir anda yer değiştiriyor (45 m/sn'den hızlı)",
    "oyun sürerken saniyede 4 an",
  );
  const run = check(
    "run",
    "3D'de oyuncu 11 m/sn'den hızlı kayıyor (ekranda ayrıca yumuşatılır)",
    "oyun sürerken saniyede 4 an × 22 oyuncu",
  );
  const runRecorded = check(
    "runRecorded",
    "Kayıtta oyuncu 11 m/sn'den hızlı",
    "oyun sürerken saniyede 4 an × 22 oyuncu",
  );
  // Değişiklikte giren ve çıkan yer değiştirir (3D'de ayrı sahnesi vardır): sıçrama sayılmaz.
  const swaps = events.flatMap((e, k) => {
    if (e.type !== "substitution" || !e.side) return [];
    const out = lineupsAt(m.lineups, events, k)?.[e.side].find(
      (p) => p.playerId === e.targetPlayerId,
    );
    return out ? [{ side: e.side, slot: out.slot, t: e.t }] : [];
  });
  const swapping = (side: Side, slot: number, t: number) =>
    swaps.some((x) => x.side === side && x.slot === slot && t > x.t - 2 && t < x.t + 60);
  let prev: ReturnType<typeof playFrame> = null;
  let prevRecorded: PositionFrame | null = null;
  for (let t = 0; t <= last; t += STEP) {
    if (stopped(t)) {
      prev = null;
      prevRecorded = null;
      continue;
    }
    const f = shown(t);
    const r = recorded(t);
    if (!f.hidden) {
      const gap = dist(f.ball, r.ball);
      note("top", gap);
      ballGap(gap > 5, gap, () => `${place(t)}: ${tr(gap)} m`);
      if (prev && !prev.hidden) {
        const v = dist(f.ball, prev.ball) / STEP;
        ballJump(v > 45, v, () => `${place(t)}: ${tr(v * STEP)} m, çeyrek saniyede`);
      }
    }
    for (const side of ["home", "away"] as const)
      for (let k = 0; k < 11; k++) {
        const p = at(f, side, k);
        const q = at(r, side, k);
        if (q[0] <= 1 || q[0] >= 1049 || q[1] <= 4 || q[1] >= 676 || swapping(side, k, t)) continue;
        const gap = dist(p, q);
        note("oyuncu", gap);
        bodyGap(gap > 5, gap, () => `${place(t)}: ${tr(gap)} m`);
        if (prev) {
          const v = dist(p, at(prev, side, k)) / STEP;
          run(
            v > 11,
            v,
            () => `${place(t)}, ${side === "home" ? "ev" : "dep"} ${k}: ${tr(v)} m/sn`,
          );
        }
        if (prevRecorded) {
          const v = dist(q, at(prevRecorded, side, k)) / STEP;
          runRecorded(
            v > 11,
            v,
            () => `${place(t)}, ${side === "home" ? "ev" : "dep"} ${k}: ${tr(v)} m/sn`,
          );
        }
      }
    prev = f;
    prevRecorded = r;
  }

  // 2. Topa dokunan oyuncu gerçekten topun yanında mı.
  events.forEach((e, k) => {
    const word = TOUCH[e.type];
    const now = word && e.side && lineupsAt(m.lineups, events, k);
    const slot = now ? now[e.side!].find((p) => p.playerId === e.playerId)?.slot : undefined;
    if (!word || !e.side || slot === undefined) return;
    let drawn = Infinity;
    let stored = Infinity;
    // Olay yarım saniyelik kayda yuvarlanır: temas olayın biraz öncesinde ya da sonrasında olabilir.
    // Orta, kayda top yerine varınca yazılır: vuruş uçuş kadar öncedir.
    const before = e.type === "cross" ? 4 : 1;
    for (let t = e.t - before; t <= e.t + 1; t += 0.1) {
      const f = shown(t);
      if (!f.hidden) drawn = Math.min(drawn, dist(at(f, e.side, slot), f.ball));
      const r = recorded(t);
      stored = Math.min(stored, dist(at(r, e.side, slot), r.ball));
    }
    const base = `o olaylar (${before} sn öncesinden 1 sn sonrasına)`;
    check(
      `touch3d:${e.type}`,
      `3D: ${word} yapan oyuncu topa 2,5 metreden fazla yaklaşmıyor`,
      base,
    )(drawn > 2.5, drawn, () => `${place(e.t)}: en yakın ${tr(drawn)} m (kayıtta ${tr(stored)} m)`);
    check(
      `touchRec:${e.type}`,
      `Kayıt: ${word} yapan oyuncu topa 2,5 metreden fazla yaklaşmıyor`,
      base,
    )(stored > 2.5, stored, () => `${place(e.t)}: en yakın ${tr(stored)} m (3D'de ${tr(drawn)} m)`);
  });

  // 3. Şutun sonucu görüntüyle aynı mı: gol çizgiyi geçmeli, ötekiler geçmemeli.
  events.forEach((e, k) => {
    if (e.type !== "shot" || !e.side) return;
    const outcome = events
      .slice(k + 1, k + 4)
      .find((x) => ["goal", "save", "miss", "block", "keeperError"].includes(x.type));
    if (!outcome) return;
    const goal = outcome.type === "goal" || outcome.type === "keeperError";
    const until = events.find((x) => x.seq > outcome.seq && x.type !== "goal")?.t ?? outcome.t + 2;
    const crossed = (get: (t: number) => PositionFrame) => {
      for (let t = e.t; t <= Math.min(outcome.t + 2, Math.max(until, outcome.t + 0.5)); t += 0.1) {
        const [x, y] = get(t).ball;
        const deep = e.side === "home" ? x - 1050 : -x;
        if (deep >= -2 && Math.abs(y - 340) <= 37) return true;
      }
      return false;
    };
    if (goal)
      check("goalIn", "3D: gol olan şutta top kale çizgisine ulaşmıyor", "goller")(
        !crossed(shown),
        e.xg ?? 0,
        () => place(outcome.t),
      );
    else if (outcome.type === "miss" && !outcome.woodwork)
      check("missIn", "3D: auta giden şutta top kalenin içinden geçiyor", "auta giden şutlar")(
        crossed(shown),
        e.xg ?? 0,
        () => place(outcome.t),
      );
  });

  // 4. Motorun karar anı: motorun topu, kayıttaki top ve 3D'deki top.
  const engine = m.engineVersion ? await loadEngine(m.engineVersion) : null;
  if (!engine) {
    skipped.push(`${name}: motor sürümü ${m.engineVersion ?? "?"} karar kaydını desteklemiyor`);
    continue;
  }
  const { result, decisions } = engine.recordDecisions(() =>
    engine.simulateMatch(
      m.input.home,
      m.input.away,
      m.seed,
      { ...m.input.config, recordFrames: true },
      m.liveOrders,
    ),
  );
  const wrong = mismatches(m, result);
  if (wrong.length > 0) {
    skipped.push(`${name}: motorun hesabı kayıtla uyuşmuyor (${wrong.join(", ")})`);
    continue;
  }
  for (const x of decisions) {
    if (dead.some(([a, b]) => x.t >= a && x.t <= b)) continue;
    // Motor kararı sahanın bir bölgesi için verir (5 bant, 3 koridor). Ekrandaki top o bölgenin
    // sınırından ne kadar uzakta: karar başka bir yer için verilmiş gibi mi görünüyor.
    const f = shown(x.t);
    const r = recorded(x.t);
    const outside = (ball: readonly number[]) => {
      const along = (x.side === "home" ? ball[0]! : 1050 - ball[0]!) / 10;
      const across = (x.side === "home" ? ball[1]! : 680 - ball[1]!) / 10;
      const off = (v: number, lo: number, hi: number) => Math.max(0, lo - v, v - hi);
      return Math.hypot(
        off(along, BAND_EDGES[x.zone.band]! * 105, BAND_EDGES[x.zone.band + 1]! * 105),
        off(across, (x.zone.lane * 68) / 3, ((x.zone.lane + 1) * 68) / 3),
      );
    };
    const text = () =>
      `${place(x.t)}, ${TOUCH[x.action] ?? x.action}: 3D'de ${tr(outside(f.ball))} m, kayıtta ${tr(outside(r.ball))} m dışarıda`;
    const base = "oyun sürerken alınan kararlar";
    note("motorun bölgesi – kayıt topu", outside(r.ball));
    note("motorun bölgesi – 3D topu", outside(f.ball));
    check("zoneRec", "Kayıt: top, motorun karar verdiği bölgenin 10 metreden fazla dışında", base)(
      outside(r.ball) > 10,
      outside(r.ball),
      text,
    );
    check("zone3d", "3D: top, motorun karar verdiği bölgenin 10 metreden fazla dışında", base)(
      outside(f.ball) > 10,
      outside(f.ball),
      text,
    );
    const taker = at(f, x.side, x.slot);
    check("holder", "3D: motorun topu verdiği oyuncu karar anında toptan 5 metreden uzakta", base)(
      !f.hidden && dist(taker, f.ball) > 5,
      dist(taker, f.ball),
      () => `${place(x.t)}, ${TOUCH[x.action] ?? x.action}: ${tr(dist(taker, f.ball))} m`,
    );
  }
}

const out = [`# Motor – kayıt – 3D karşılaştırması (${matches} maç)`, ""];
if (skipped.length > 0) out.push("**Eksik kalanlar:**", ...skipped.map((s) => `- ${s}`), "");
out.push("| Uzaklık (m) | Ortalama | %95'i bundan az | En çok |", "| --- | --- | --- | --- |");
for (const [key, list] of spread) {
  list.sort((a, b) => a - b);
  out.push(
    `| ${key} | ${tr(list.reduce((a, b) => a + b, 0) / list.length, 2)} | ${tr(list[Math.floor(list.length * 0.95)]!)} | ${tr(list.at(-1)!)} |`,
  );
}
out.push("", "| Denetim | Maç başına | Pay | Neyin içinden |", "| --- | --- | --- | --- |");
for (const c of checks.values())
  out.push(
    `| ${c.title} | ${tr(c.count / matches)} | %${tr((100 * c.count) / Math.max(1, c.total), 2)} | ${c.base} (${c.total}) |`,
  );
out.push("", "## Örnekler", "");
for (const c of checks.values()) {
  if (c.examples.length === 0) continue;
  out.push(`- ${c.title}`, ...c.examples.map((e) => `  - ${e.text}`));
}
const report = `${out.join("\n")}\n`;
if (values.out) {
  writeFileSync(values.out, report);
  console.log(`${matches} maç karşılaştırıldı, rapor: ${values.out}`);
} else console.log(report);
