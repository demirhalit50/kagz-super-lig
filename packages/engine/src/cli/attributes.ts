/**
 * MY ağırlıklarının ölçümü (GAME_DESIGN › Taktik ve maç motoru › MY ağırlıkları): her mevki × özellik için
 * özelliğin maça etkisi ve tablodaki ağırlıkla karşılaştırması.
 *
 *   pnpm --filter @kagz/engine attributes [--matches 1000] [--only CB] [--part 1/3] [--delta 4] [--json]
 *   pnpm --filter @kagz/engine attributes --from a.jsonl --from b.jsonl
 *
 * Yöntem: iki takımın o mevkideki oyuncularının tek bir özelliği ters yönde oynatılır (A −delta /
 * B +delta ile A +delta / B −delta) ve aynı tohumlarla iki maç oynanır. Etki, iki takım arasındaki
 * göreli 10 puanlık fark başına xG farkıdır; kalecide gol farkı (kurtarış xG'ye yansımaz) ve iki
 * kat maç. 1–20 sınırına takılan oyuncular için gerçekten uygulanan kayma ölçülür. Mevki grupları
 * ikişer oyuncudur: 4-4-2'de stoperler, bekler, merkez orta sahalar, kanat orta sahalar, forvetler;
 * 4-2-2-2'de ön liberolar ve ofansif orta sahalar; 4-3-3'te kanat forvetler.
 *
 * `--json` her durum için bir JSON satırı yazar (ölçümü `--part` ile çekirdeklere bölüp dosyalara
 * kaydetmek için); `--from` kayıtlı satırları okuyup tabloyu basar. Çıktı her özelliğin mevkinin
 * toplam etkisindeki payını ve tablodaki (`POSITION_WEIGHTS`) payını yan yana gösterir; en altta
 * tablonun ölçüme benzerliği (kosinüs; 1 = birebir orantılı) yazar. Tablo ölçümün kopyası değildir:
 * payın %70'i ölçümden, %30'u mevkinin tasarımdaki kimliğinden gelir ve etkisi gürültüden
 * ayrışmayan (z < 2) özellik tabloya girmez (GAME_DESIGN › MY ağırlıkları). 1000 maçta gürültü
 * 10 puan başına yaklaşık ±0,015 xG'dir. Tam ölçüm (140 durum) tek çekirdekte iki saate yakın sürer.
 */
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import type { AttributeKey, Attributes, Formation, Position } from "@kagz/shared";
import { POSITION_WEIGHTS, computeCurrentAbility } from "../ability";
import { FORMATION_SLOTS } from "../formations";
import { ATTRIBUTE_GROUPS } from "../generator";
import { autoPickTactic } from "../lineup";
import { simulateMatch } from "../simulate";
import { makeStartingTeams } from "../test-helpers";
import type { EngineTeam } from "../types";

const { values } = parseArgs({
  options: {
    matches: { type: "string", default: "1000" },
    only: { type: "string", default: "" },
    part: { type: "string", default: "1/1" },
    delta: { type: "string", default: "4" },
    seed: { type: "string", default: "my-weights" },
    json: { type: "boolean", default: false },
    from: { type: "string", multiple: true, default: [] },
  },
});

interface Row {
  group: string;
  key: AttributeKey;
  n: number;
  /** İki takım arasında uygulanan göreli kayma (puan). */
  swing: number;
  xgd: number;
  seXgd: number;
  gd: number;
  seGd: number;
}

interface PositionGroup {
  label: string;
  positions: Position[];
  formation: Formation;
}

const GROUPS: PositionGroup[] = [
  { label: "GK", positions: ["GK"], formation: "4-4-2" },
  { label: "CB", positions: ["CB"], formation: "4-4-2" },
  { label: "LB+RB", positions: ["LB", "RB"], formation: "4-4-2" },
  { label: "DM", positions: ["DM"], formation: "4-2-2-2" },
  { label: "CM", positions: ["CM"], formation: "4-4-2" },
  { label: "AM", positions: ["AM"], formation: "4-2-2-2" },
  { label: "LM+RM", positions: ["LM", "RM"], formation: "4-4-2" },
  { label: "LW+RW", positions: ["LW", "RW"], formation: "4-3-3" },
  { label: "ST", positions: ["ST"], formation: "4-4-2" },
];

const OUTFIELD_KEYS: AttributeKey[] = [
  ...ATTRIBUTE_GROUPS.technical,
  ...ATTRIBUTE_GROUPS.mental,
  ...ATTRIBUTE_GROUPS.physical,
];
/** Kalecide: kalecilik özellikleri ve motorun kaleci için okuyabileceği saha özellikleri. */
const KEEPER_KEYS: AttributeKey[] = [
  ...ATTRIBUTE_GROUPS.goalkeeping,
  "agility",
  "decisions",
  "composure",
  "passing",
];

const groupOf = (key: AttributeKey): keyof Attributes =>
  (Object.keys(ATTRIBUTE_GROUPS) as (keyof Attributes)[]).find((g) =>
    (ATTRIBUTE_GROUPS[g] as readonly string[]).includes(key),
  )!;

const slotPosition = (team: EngineTeam, playerId: string): Position | null => {
  const entry = team.tactic.lineup.find((l) => l.playerId === playerId);
  return entry ? FORMATION_SLOTS[team.tactic.formation][entry.slot]!.position : null;
};

/** Takım aynı kadroyla başka formasyonda dizilir. */
const reformed = (team: EngineTeam, formation: Formation): EngineTeam => ({
  ...team,
  tactic: autoPickTactic(
    team.players.map((p) => ({
      id: p.id,
      position: p.position,
      currentAbility: computeCurrentAbility(p.attributes, p.position),
      attributes: p.attributes,
    })),
    formation,
    team.tactic.instructions,
  ),
});

/** Gruptaki ilk 11 oyuncularının özelliğini kaydırır; uygulanan ortalama kaymayı da döner. */
function bump(
  team: EngineTeam,
  positions: Position[],
  key: AttributeKey,
  delta: number,
): { team: EngineTeam; applied: number } {
  const group = groupOf(key);
  let sum = 0;
  let count = 0;
  const players = team.players.map((p) => {
    const position = slotPosition(team, p.id);
    if (!position || !positions.includes(position)) return p;
    const attributes = structuredClone(p.attributes) as unknown as Record<
      string,
      Record<string, number>
    >;
    const before = attributes[group]![key]!;
    const after = Math.max(1, Math.min(20, before + delta));
    attributes[group]![key] = after;
    sum += after - before;
    count++;
    return { ...p, attributes: attributes as unknown as Attributes };
  });
  return { team: { ...team, players }, applied: count ? sum / count : 0 };
}

function measure(group: PositionGroup, key: AttributeKey, n: number, delta: number): Row {
  const base = makeStartingTeams(values.seed, 6);
  const teams = group.formation === "4-4-2" ? base : base.map((t) => reformed(t, group.formation));
  const acc = { x: 0, x2: 0, g: 0, g2: 0, swing: 0 };
  for (let i = 0; i < n; i++) {
    const ai = i % 6;
    const bi = (ai + 1 + (Math.floor(i / 6) % 5)) % 6;
    const aHome = Math.floor(i / 30) % 2 === 0;
    const a = teams[ai]!;
    const b = teams[bi]!;
    const low = {
      a: bump(a, group.positions, key, -delta),
      b: bump(b, group.positions, key, delta),
    };
    const high = {
      a: bump(a, group.positions, key, delta),
      b: bump(b, group.positions, key, -delta),
    };
    const play = (c: typeof low) => {
      const r = aHome
        ? simulateMatch(c.a.team, c.b.team, `w:${i}`, { recordFrames: false, substitutions: true })
        : simulateMatch(c.b.team, c.a.team, `w:${i}`, { recordFrames: false, substitutions: true });
      const me = aHome ? "home" : "away";
      const op = aHome ? "away" : "home";
      return { xgd: r.stats.xg[me] - r.stats.xg[op], gd: r.score[me] - r.score[op] };
    };
    const l = play(low);
    const h = play(high);
    const dx = h.xgd - l.xgd;
    const dg = h.gd - l.gd;
    acc.x += dx;
    acc.x2 += dx * dx;
    acc.g += dg;
    acc.g2 += dg * dg;
    acc.swing += high.a.applied - low.a.applied + (low.b.applied - high.b.applied);
  }
  const stat = (s: number, s2: number) => ({
    mean: s / n,
    se: Math.sqrt(Math.max(0, s2 / n - (s / n) ** 2) / n),
  });
  const x = stat(acc.x, acc.x2);
  const g = stat(acc.g, acc.g2);
  return {
    group: group.label,
    key,
    n,
    swing: acc.swing / n,
    xgd: x.mean,
    seXgd: x.se,
    gd: g.mean,
    seGd: g.se,
  };
}

/** Bir mevki grubunun satırlarından etki tablosu; tablonun ölçüme benzerliğini (kosinüs) döner. */
function summarize(label: string, rows: Row[]): number {
  const keeper = label === "GK";
  const items = rows
    .map((r) => {
      const mean = keeper ? r.gd : r.xgd;
      const se = keeper ? r.seGd : r.seXgd;
      return { key: r.key, effect: (mean / r.swing) * 10, se: (se / r.swing) * 10, z: mean / se };
    })
    .sort((a, b) => b.effect - a.effect);
  const total = items.reduce((s, i) => s + Math.max(0, i.effect), 0);
  const current = POSITION_WEIGHTS[label.split("+")[0] as Position];
  const currentTotal = Object.values(current).reduce((s, w) => s + w, 0);
  console.log(
    `\n${label}: 10 puanlık fark başına ${keeper ? "gol" : "xG"} farkı (toplam ${total.toFixed(3)})`,
  );
  let dot = 0;
  let effectNorm = 0;
  for (const i of items) {
    const effect = Math.max(0, i.effect);
    const weight = current[i.key] ?? 0;
    dot += effect * weight;
    effectNorm += effect * effect;
    console.log(
      `  ${i.key.padEnd(14)} ${i.effect >= 0 ? "+" : ""}${i.effect.toFixed(3)} ±${i.se.toFixed(3)}` +
        ` (z ${i.z.toFixed(1).padStart(4)})  pay %${((100 * effect) / total).toFixed(0).padStart(2)}` +
        `  tabloda %${((100 * weight) / currentTotal).toFixed(0).padStart(2)} (${weight})`,
    );
  }
  const weightNorm = Object.values(current).reduce((s, w) => s + w * w, 0);
  const cosine = dot / Math.sqrt(Math.max(1e-12, effectNorm * weightNorm));
  console.log(`  tablonun ölçüme benzerliği: ${cosine.toFixed(2)}`);
  return cosine;
}

function report(rows: Row[]): void {
  const scores: number[] = [];
  for (const group of GROUPS) {
    const own = rows.filter((r) => r.group === group.label);
    if (own.length > 0) scores.push(summarize(group.label, own));
  }
  if (scores.length > 1) {
    const mean = scores.reduce((s, v) => s + v, 0) / scores.length;
    console.log(`\nOrtalama benzerlik: ${mean.toFixed(3)}`);
  }
}

const fromFiles = values.from;
if (fromFiles.length > 0) {
  const rows = fromFiles.flatMap((file) =>
    readFileSync(file, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line) as Row),
  );
  report(rows);
} else {
  const n = Number(values.matches);
  const delta = Number(values.delta);
  const [part, parts] = values.part.split("/").map(Number) as [number, number];
  const only = values.only.toLowerCase();
  const todo = GROUPS.flatMap((group) =>
    (group.label === "GK" ? KEEPER_KEYS : OUTFIELD_KEYS).map((key) => ({ group, key })),
  )
    .filter((v) => !only || `${v.group.label} ${v.key}`.toLowerCase().includes(only))
    .filter((_, i) => i % parts === part - 1);
  const rows: Row[] = [];
  for (const v of todo) {
    const row = measure(v.group, v.key, v.group.label === "GK" ? n * 2 : n, delta);
    rows.push(row);
    if (values.json) console.log(JSON.stringify(row));
  }
  if (!values.json) report(rows);
}
