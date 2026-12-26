/**
 * Sezon analizi: oynanmış gerçek maçları kendi motor sürümüyle yeniden oynatır, kararları ve oyuncu
 * hareketlerini ölçer, planlanan kuralların maçta görünüp görünmediğini raporlar.
 *
 *   psql -qAtX -v since=2026-12-25 < packages/engine/src/cli/season-export.sql > sezon.jsonl
 *   pnpm --filter @kagz/engine season <sezon.jsonl> [--out rapor.md] [--examples 3]
 *
 * Maçları değiştirmez, veritabanına yazmaz. Döküm gizli değer içerir; rapor potansiyeli ve gelişim
 * katsayısını oyuncu bazında YAZMAZ (yalnızca toplu sonuç).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import type { AttributeKey, Side } from "@kagz/shared";
import { attr, computeCurrentAbility } from "../ability";
import { FORMATION_SLOTS } from "../formations";
import { audit, auditSummary, fmt, setExampleCount } from "./audit-core";
import { loadEngine } from "./engine-version";
import {
  growth,
  mean,
  other,
  playerMatches,
  relation,
  sd,
  SIDES,
  sum,
  wholeAbility,
  type MatchRow,
  type PlayerMatch,
  type PlayerRow,
  type Point,
  type Relation,
} from "./season-core";

const { values, positionals } = parseArgs({
  options: { out: { type: "string" }, examples: { type: "string", default: "3" } },
  allowPositionals: true,
});
const file = positionals[0];
if (!file) {
  console.error("Kullanım: pnpm --filter @kagz/engine season <sezon.jsonl> [--out rapor.md]");
  process.exit(2);
}
setExampleCount(Number(values.examples));

interface MetaRow {
  kind: "meta";
  since: string;
  exportedAt: string;
  fixtures: { competition: string; status: string; forfeit: boolean; count: number }[] | null;
}
const rows = readFileSync(file, "utf8")
  .split("\n")
  .filter((l) => l.startsWith("{"))
  .map((l) => JSON.parse(l) as MetaRow | MatchRow | PlayerRow);
const meta = rows.find((r) => r.kind === "meta");
const matches = rows.filter((r) => r.kind === "match");
const squad = rows.filter((r) => r.kind === "player");
if (!meta || matches.length === 0) {
  console.error("Dökümde maç yok.");
  process.exit(2);
}

// --- Yazım yardımcıları ---

const out: string[] = [];
const tr = (v: number, d = 1) => v.toFixed(d).replace(".", ",").replace(/^-/, "−");
const signed = (v: number, d = 1) => (v > 0 ? "+" : "") + tr(v, d);
const table = (head: string[], body: (string | number)[][]) => {
  out.push(`| ${head.join(" | ")} |`, `| ${head.map(() => "---").join(" | ")} |`);
  for (const r of body) out.push(`| ${r.join(" | ")} |`);
  out.push("");
};
const h = (title: string, note?: string) => {
  out.push(`## ${title}`, "");
  if (note) out.push(note, "");
};
const VERDICT = {
  clear: "✅ beklenen yönde",
  reverse: "❌ TERS yönde",
  unclear: "❔ belirsiz",
  few: "… veri az",
} as const;
const COMPETITION: Record<string, string> = {
  league: "Lig",
  cup: "Kupa",
  playoff: "Play-off",
  friendly: "Dostluk",
  tournament: "Salı Turnuvası",
};
const teamName = (m: MatchRow, s: Side) =>
  m.input[s].meta?.name ?? (s === "home" ? "Ev" : "Deplasman");
const label = (m: MatchRow) =>
  `${COMPETITION[m.competition] ?? m.competition} ${m.round}: ${teamName(m, "home")} ${m.score.home}-${m.score.away} ${teamName(m, "away")}`;

// --- Yeniden oynatma ---

const played: PlayerMatch[] = [];
const replayed = new Set<string>();
const problems: string[] = [];
const same = (a: unknown, b: unknown) => {
  const flat = (v: unknown): string =>
    v && typeof v === "object"
      ? `{${Object.entries(v)
          .sort(([x], [y]) => (x < y ? -1 : 1))
          .map(([k, x]) => `${k}:${flat(x)}`)
          .join()}}`
      : String(v);
  return flat(a) === flat(b);
};

for (const m of matches) {
  if (!m.ratings) problems.push(`${label(m)}: oyuncu puanları kayıtta yok`);
  if (!m.events?.length) problems.push(`${label(m)}: olay kaydı yok`);
  if (!m.frames) problems.push(`${label(m)}: konum kaydı yok`);
  const engine = m.engineVersion ? await loadEngine(m.engineVersion) : null;
  if (!engine) {
    problems.push(
      `${label(m)}: motor sürümü ${m.engineVersion ?? "?"} karar kaydını desteklemiyor ya da bulunamadı; yalnızca sonuçları sayıldı`,
    );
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
  const events = m.events ?? [];
  const sameEvents =
    result.events.length === events.length &&
    result.events.every(
      (e, i) =>
        e.type === events[i]![1] && e.side === events[i]![2] && e.playerId === events[i]![3],
    );
  if (!result.tactics) {
    problems.push(`${label(m)}: motor sürümü ${m.engineVersion} taktik geçmişi vermiyor`);
    continue;
  }
  if (!same(result.score, m.score) || !same(result.stats, m.stats) || !sameEvents) {
    problems.push(
      `${label(m)}: yeniden oynatma kayıtla uyuşmuyor (${result.score.home}-${result.score.away}); karar ve hareket analizine alınmadı`,
    );
    continue;
  }
  replayed.add(m.id);
  audit(label(m), result, decisions);
  played.push(...playerMatches(m, result, result.frames, decisions));
}

// --- 1. Kapsam ---

const n = matches.length;
out.push(`# Sezon analizi (${meta.since} ve sonrası)`, "");
h("1. Kapsam");
const versions = new Map<string, number>();
for (const m of matches)
  versions.set(m.engineVersion ?? "?", (versions.get(m.engineVersion ?? "?") ?? 0) + 1);
out.push(
  `- Maç: **${n}** (${[...new Set(matches.map((m) => m.competition))]
    .map((c) => `${COMPETITION[c] ?? c} ${matches.filter((m) => m.competition === c).length}`)
    .join(", ")})`,
  `- Kendi sürümüyle birebir yeniden oynatılan: **${replayed.size}/${n}**`,
  `- Motor sürümleri: ${[...versions].map(([v, c]) => `${v} (${c} maç)`).join(", ")}`,
  `- Gelişimi izlenen oyuncu: ${squad.length}`,
  "",
);
const skipped = (meta.fixtures ?? []).filter((f) => f.status !== "played" || f.forfeit);
if (skipped.length > 0)
  out.push(
    `Analize girmeyenler: ${skipped.map((f) => `${COMPETITION[f.competition] ?? f.competition} ${f.count} (${f.forfeit ? "hükmen" : f.status})`).join(", ")}`,
    "",
  );
out.push(
  problems.length > 0 ? "**Kayıt sorunları:**" : "Kayıtlarda eksik yok.",
  ...problems.map((p) => `- ${p}`),
  "",
  "“Beklenen yönde / ters” yalnızca fark rastlantıyla açıklanamayacak kadar büyükse yazılır (kabaca %95). " +
    "Çok sayıda ölçüm yapıldığı için tek bir işaret kanıt değildir; `sim` ile doğrulanmalıdır.",
  "",
);

// --- 2. Gerçek futbolla kıyas ---

h(
  "2. Maçlar gerçek futbola benziyor mu",
  "Maç başına, iki takım toplamı; 90 dakikaya oranlanmıştır. “Gerçek” sütunu kaba tahmindir.",
);
const count = (m: MatchRow, type: string) => (m.events ?? []).filter((e) => e[1] === type).length;
/** Uzatmalı maçlar 90 dakikaya oranlanır. */
const norm = (m: MatchRow) => {
  const end = Math.max(5400, ...(m.events ?? []).map((e) => e[0]));
  return end > 6900 ? 0.75 : 1;
};
const both = (p: { home: number; away: number } | undefined) => (p ? p.home + p.away : 0);
const metrics: [string, (m: MatchRow) => number, number][] = [
  ["Gol", (m) => both(m.score), 2.7],
  ["Beklenen gol (xG)", (m) => both(m.stats.xg), 2.7],
  ["Şut", (m) => both(m.stats.shots), 25],
  ["İsabetli şut", (m) => both(m.stats.shotsOnTarget), 8.5],
  ["Korner", (m) => both(m.stats.corners), 10],
  ["Faul", (m) => both(m.stats.fouls), 22],
  ["Ofsayt", (m) => both(m.stats.offsides), 3.5],
  ["Sarı kart", (m) => count(m, "yellowCard"), 4],
  ["Kırmızı kart", (m) => count(m, "redCard"), 0.2],
  ["Penaltı", (m) => count(m, "penalty"), 0.27],
  ["Sakatlık", (m) => count(m, "injury"), 0.4],
  ["Çalım (başarılı)", (m) => count(m, "dribble"), 18],
  ["Orta", (m) => count(m, "cross"), 30],
];
table(
  ["Ölçü", "Bizde", "Gerçek (yaklaşık)", "Sonuç"],
  metrics.map(([name, get, real]) => {
    const v = matches.map((m) => get(m) * norm(m));
    const avg = mean(v);
    // Nadir olayda gözlenen sapma sıfıra yakın çıkabilir: Poisson sapması alt sınırdır.
    const error = (2 * Math.max(sd(v), Math.sqrt(real))) / Math.sqrt(n);
    const far = Math.abs(avg - real) > error && Math.abs(avg / real - 1) > 0.25;
    return [
      name,
      tr(avg, 2),
      tr(real, 2),
      far ? `⚠️ ${avg > real ? "yüksek" : "düşük"} (×${tr(avg / real, 1)})` : "✅ makul",
    ];
  }),
);
const official = matches.filter((m) => m.competition === "league");
if (official.length > 0) {
  const pctOf = (f: (m: MatchRow) => boolean) =>
    `%${tr((100 * official.filter(f).length) / official.length, 0)}`;
  out.push(
    `Lig sonuçları: ev sahibi ${pctOf((m) => m.score.home > m.score.away)} · beraberlik ${pctOf((m) => m.score.home === m.score.away)} · deplasman ${pctOf((m) => m.score.home < m.score.away)} (gerçekte ~%45 / %26 / %29).`,
    "",
  );
}

// --- 3. Haftalara göre ---

h("3. Haftadan haftaya", "Motor sürümü değişince oyunun değişip değişmediği burada görünür.");
const weeks = new Map<string, MatchRow[]>();
for (const m of matches) {
  const key = `${COMPETITION[m.competition] ?? m.competition} ${m.round} · ${m.engineVersion ?? "?"}`;
  weeks.set(key, [...(weeks.get(key) ?? []), m]);
}
table(
  ["Hafta · motor", "Maç", "Gol", "xG", "Şut", "Faul", "Sarı"],
  [...weeks].map(([key, list]) => [
    key,
    list.length,
    ...[
      (m: MatchRow) => both(m.score),
      (m: MatchRow) => both(m.stats.xg),
      (m: MatchRow) => both(m.stats.shots),
      (m: MatchRow) => both(m.stats.fouls),
      (m: MatchRow) => count(m, "yellowCard"),
    ].map((f) => tr(mean(list.map(f)))),
  ]),
);

// --- 4. Güç ---

/** Takımın ilk 11 gücü (yuvadaki MY ortalaması). */
const strength = (m: MatchRow, s: Side) => {
  const slots = FORMATION_SLOTS[m.input[s].tactic.formation];
  return mean(
    m.input[s].tactic.lineup.flatMap((l) => {
      const p = m.input[s].players.find((x) => x.id === l.playerId);
      return p ? [computeCurrentAbility(p.attributes, slots[l.slot]!.position)] : [];
    }),
  );
};
const relationRow = (name: string, r: Relation, digits = 2, scale = 1, unit = "") => [
  name,
  r.n,
  `${tr(r.low * scale, digits)}${unit}`,
  `${tr(r.high * scale, digits)}${unit}`,
  tr(r.r, 2),
  VERDICT[r.verdict],
];
const RELATION_HEAD = ["Ne → neyi etkiliyor", "Gözlem", "En düşük ⅓", "En yüksek ⅓", "r", "Sonuç"];

h("4. Güçlü olan kazanıyor mu", "Bir gözlem bir maç (ev sahibi − deplasman).");
const gap = (m: MatchRow) => strength(m, "home") - strength(m, "away");
table(RELATION_HEAD, [
  relationRow(
    "Kadro gücü farkı → gol farkı",
    relation(matches.map((m) => ({ x: gap(m), y: m.score.home - m.score.away }))),
  ),
  relationRow(
    "Kadro gücü farkı → xG farkı",
    relation(matches.map((m) => ({ x: gap(m), y: m.stats.xg.home - m.stats.xg.away }))),
  ),
  relationRow(
    "xG farkı → gol farkı",
    relation(
      matches.map((m) => ({
        x: m.stats.xg.home - m.stats.xg.away,
        y: m.score.home - m.score.away,
      })),
    ),
  ),
]);

// --- 5. Oyuncu gücü ve özellikleri ---

h(
  "5. Oyuncunun gücü ve özellikleri sahaya yansıyor mu",
  "Bir gözlem bir oyuncunun bir maçı (en az 20 dakika). Her oyuncu kendi mevkisindekilerle karşılaştırılır.",
);
const LINE: Record<string, string> = {
  GK: "Kaleci",
  CB: "Stoper",
  LB: "Bek",
  RB: "Bek",
  DM: "Orta saha",
  CM: "Orta saha",
  AM: "Ofansif orta saha",
  LM: "Kanat",
  RM: "Kanat",
  LW: "Kanat",
  RW: "Kanat",
  ST: "Forvet",
};
const active = played.filter((p) => p.minutes >= 20);
const field = active.filter((p) => p.slot !== "GK");
const keepers = active.filter((p) => p.slot === "GK");
const points = (
  list: PlayerMatch[],
  x: (p: PlayerMatch) => number,
  y: (p: PlayerMatch) => number | null,
  w: (p: PlayerMatch) => number = () => 1,
): Point[] =>
  list.flatMap((p) => {
    const v = y(p);
    return v === null || w(p) <= 0 ? [] : [{ x: x(p), y: v, w: w(p), group: LINE[p.slot] }];
  });
const share = (action: string) => ({
  y: (p: PlayerMatch) => (p.ok[action] ?? 0) / (p.actions[action] ?? 1),
  w: (p: PlayerMatch) => p.actions[action] ?? 0,
});
const a = (key: AttributeKey) => (p: PlayerMatch) => attr(p.attributes, key);
const per90 = (get: (p: PlayerMatch) => number) => (p: PlayerMatch) => (get(p) * 90) / p.minutes;
const pass = share("pass");
const dribble = share("dribble");
const cross = share("cross");
const long = share("longBall");
table(RELATION_HEAD, [
  relationRow(
    "Oyuncu gücü → maç puanı",
    relation(
      points(
        active,
        (p) => p.ability,
        (p) => p.rating,
      ),
    ),
  ),
  relationRow(
    "Pas → kısa pas isabeti",
    relation(points(field, a("passing"), pass.y, pass.w)),
    0,
    100,
    "%",
  ),
  relationRow(
    "Vizyon → uzun top isabeti",
    relation(points(field, a("vision"), long.y, long.w)),
    0,
    100,
    "%",
  ),
  relationRow(
    "Top sürme → çalım başarısı",
    relation(points(field, a("dribbling"), dribble.y, dribble.w)),
    0,
    100,
    "%",
  ),
  relationRow(
    "Orta → orta isabeti",
    relation(points(field, a("crossing"), cross.y, cross.w)),
    0,
    100,
    "%",
  ),
  relationRow(
    "Şut → şut başına gol (xG'ye göre)",
    relation(
      points(
        field,
        a("shooting"),
        (p) => (p.goals - p.xg) / Math.max(1, p.shots),
        (p) => p.shots,
      ),
    ),
  ),
  relationRow(
    "Pozisyon alma → 90 dk'da top kazanma",
    relation(
      points(
        field,
        a("positioning"),
        per90((p) => p.defensive),
      ),
    ),
    1,
  ),
  relationRow(
    "Top kapma → 90 dk'da top kazanma",
    relation(
      points(
        field,
        a("tackling"),
        per90((p) => p.defensive),
      ),
    ),
    1,
  ),
  relationRow(
    "Çalışkanlık → 90 dk'da koşu (km)",
    relation(
      points(
        field,
        a("workRate"),
        per90((p) => p.km),
      ),
    ),
    1,
  ),
  relationRow(
    "Refleks → kurtarış oranı",
    relation(
      points(
        keepers,
        a("reflexes"),
        (p) => p.saves / Math.max(1, p.faced),
        (p) => p.faced,
      ),
    ),
    0,
    100,
    "%",
  ),
  relationRow(
    "Maça giriş kondisyonu → maç puanı",
    relation(
      points(
        active,
        (p) => p.condition,
        (p) => p.rating,
      ),
    ),
  ),
  relationRow(
    "Günün formu → maç puanı",
    relation(
      points(
        active,
        (p) => p.form,
        (p) => p.rating,
      ),
    ),
  ),
  relationRow(
    "Moral → maç puanı",
    relation(
      points(
        active,
        (p) => p.morale,
        (p) => p.rating,
      ),
    ),
  ),
  relationRow(
    "Mevki dışı oynama (ceza) → maç puanı (düşmesi beklenir)",
    relation(
      points(
        active,
        (p) => -p.penalty,
        (p) => p.rating,
      ),
    ),
  ),
]);

// --- 6. Mevki ---

h(
  "6. Oyuncular mevkisine göre oynuyor mu",
  "İlerilik: kendi kale çizgisinden ortalama uzaklık (saha 105 m). Yan: 0 sol çizgi, 68 sağ çizgi.",
);
const ORDER = ["GK", "CB", "LB", "RB", "DM", "CM", "LM", "RM", "AM", "LW", "RW", "ST"];
const TR_POS: Record<string, string> = {
  GK: "Kaleci",
  CB: "Stoper",
  LB: "Sol bek",
  RB: "Sağ bek",
  DM: "Ön libero",
  CM: "Merkez orta saha",
  LM: "Sol orta saha",
  RM: "Sağ orta saha",
  AM: "Ofansif orta saha",
  LW: "Sol kanat",
  RW: "Sağ kanat",
  ST: "Forvet",
};
const full = played.filter((p) => p.minutes >= 45);
const bySlot = ORDER.map((slot) => ({ slot, list: full.filter((p) => p.slot === slot) })).filter(
  (g) => g.list.length > 0,
);
const actionShare = (list: PlayerMatch[], key: string) => {
  const all = sum(list.map((p) => sum(Object.values(p.actions))));
  return all > 0 ? `${tr((100 * sum(list.map((p) => p.actions[key] ?? 0))) / all, 0)}%` : "–";
};
table(
  [
    "Mevki",
    "Kayıt",
    "İlerilik",
    "Yan",
    "Koşu (km/90)",
    "Pas",
    "Uzun top",
    "Çalım",
    "Orta",
    "Şut",
    "Top kazanma/90",
    "Puan",
  ],
  bySlot.map(({ slot, list }) => [
    TR_POS[slot] ?? slot,
    list.length,
    `${tr(mean(list.map((p) => p.x)), 0)} m`,
    `${tr(mean(list.map((p) => p.y)), 0)} m`,
    tr(mean(list.map(per90((p) => p.km)))),
    ...["pass", "longBall", "dribble", "cross", "shot"].map((k) => actionShare(list, k)),
    tr(mean(list.map(per90((p) => p.defensive)))),
    tr(mean(list.flatMap((p) => p.rating ?? [])), 2),
  ]),
);
const slotMean = new Map(bySlot.map((g) => [g.slot, g.list]));
const strays = full
  .map((p) => {
    const list = slotMean.get(p.slot)!;
    const dx = p.x - mean(list.map((q) => q.x));
    const dy = p.y - mean(list.map((q) => q.y));
    const wide = ["LB", "LM", "LW"].includes(p.slot)
      ? p.y > 34
      : ["RB", "RM", "RW"].includes(p.slot)
        ? p.y < 34
        : false;
    return { p, dx, dy, wide, size: list.length };
  })
  .filter((s) => s.size >= 5 && (Math.abs(s.dx) > 12 || s.wide));
const byId = new Map(matches.map((m) => [m.id, m]));
out.push(
  strays.length > 0
    ? "**Yerinden uzakta oynayanlar** (mevkisinin ortalamasından 12 m'den fazla ileride / geride ya da ters kanatta):"
    : "Mevkisinden uzakta oynayan oyuncu yok.",
  ...strays
    .slice(0, 30)
    .map(
      (s) =>
        `- ${s.p.name} (${TR_POS[s.p.slot]}), ${label(byId.get(s.p.match)!)}: ${signed(s.dx, 0)} m${s.wide ? ", ters kanatta" : ""}`,
    ),
  "",
);
const jumps = sum(played.map((p) => p.jumps));
out.push(
  `Sıçrama (yarım saniyede 6 metreden fazla yer değiştirme): maç başına ${tr(jumps / Math.max(1, replayed.size))}; duran topta yerleşme de bunun içindedir.`,
  "",
);

const roles = new Map<string, PlayerMatch[]>();
for (const p of full.filter((q) => q.slot !== "GK")) {
  const key = `${TR_POS[p.slot]} · ${p.role}`;
  roles.set(key, [...(roles.get(key) ?? []), p]);
}
out.push("**Rollere göre** (en az 5 kayıt):", "");
table(
  ["Mevki · rol", "Kayıt", "İlerilik", "Pas", "Uzun top", "Çalım", "Orta", "Şut", "Puan"],
  [...roles]
    .filter(([, l]) => l.length >= 5)
    .sort(([x], [y]) => x.localeCompare(y, "tr"))
    .map(([key, list]) => [
      key,
      list.length,
      `${tr(mean(list.map((p) => p.x)), 0)} m`,
      ...["pass", "longBall", "dribble", "cross", "shot"].map((k) => actionShare(list, k)),
      tr(mean(list.flatMap((p) => p.rating ?? [])), 2),
    ]),
);

// --- 7. Kararlar ---

const { rows: suspicious, karne } = auditSummary();
h(
  "7. Mantıksız görünen kararlar",
  `${replayed.size} maçta ${tr(karne.decisionsPerMatch, 0)} karar/maç incelendi. Kısa pas isabeti %${tr(karne.passAccuracy, 0)} (gerçekte ~%80–83).`,
);
if (replayed.size > 0) {
  table(
    ["Durum", "Maç başına", "Yüzde", "Gerçek (yaklaşık)", "Kat"],
    suspicious.map((r) => [
      r.title,
      tr(r.perMatch, 2),
      `%${tr(r.share)}`,
      r.real,
      r.realValue > 0 ? `×${tr(r.ratio)}${r.ratio > 1.5 ? " ⚠️" : ""}` : r.count > 0 ? "⚠️" : "✅",
    ]),
  );
  out.push("**Örnekler** (maç ekranında bu dakikaya gidip bakılabilir):", "");
  for (const r of suspicious.filter((x) => x.examples.length > 0)) {
    out.push(`- ${r.title}`);
    for (const e of r.examples)
      out.push(
        `  - ${e.seed}, ${e.minute}. dk, ${e.side === "home" ? "ev sahibi" : "deplasman"}, top ${fmt(e.ball)}${e.to ? ` → ${fmt(e.to)}` : ""}: ${e.note}`,
      );
  }
  out.push("");
}

// --- 8. Taktik ---

h(
  "8. Taktikler",
  "Maça başlanan taktik. “Güçten arındırılmış xG farkı”: kadro gücü farkının açıkladığı kısım çıkarılınca kalan; hep yüksek kalan taktik diğerlerini eziyor olabilir.",
);
const gaps = matches.map(gap);
const xgd = matches.map((m) => m.stats.xg.home - m.stats.xg.away);
const slope = (() => {
  const mx = mean(gaps);
  const my = mean(xgd);
  const sxx = sum(gaps.map((x) => (x - mx) ** 2));
  return n >= 20 && sxx > 0 ? sum(gaps.map((x, i) => (x - mx) * (xgd[i]! - my))) / sxx : 0;
})();
if (n < 20)
  out.push("Maç sayısı 20'nin altında: güç farkı henüz çıkarılmadı, ham xG farkı yazıldı.", "");
const teams = matches.flatMap((m, i) =>
  SIDES.map((s) => {
    const sign = s === "home" ? 1 : -1;
    return {
      tactic: m.input[s].tactic,
      gf: m.score[s],
      ga: m.score[other(s)],
      // Ev sahibi avantajı da çıkarılır (yeterli maç varsa).
      adj: sign * (xgd[i]! - slope * gaps[i]! - (n >= 20 ? mean(xgd) - slope * mean(gaps) : 0)),
    };
  }),
);
const tacticRow = (key: string, list: typeof teams) => {
  const v = list.map((t) => t.adj);
  const error = (2 * sd(v)) / Math.sqrt(v.length);
  return [
    key,
    list.length,
    `${list.filter((t) => t.gf > t.ga).length}-${list.filter((t) => t.gf === t.ga).length}-${list.filter((t) => t.gf < t.ga).length}`,
    tr(mean(list.map((t) => t.gf)), 2),
    tr(mean(list.map((t) => t.ga)), 2),
    signed(mean(v), 2),
    list.length < 10 ? VERDICT.few : Math.abs(mean(v)) > error ? "⚠️ belirgin" : "dengeli",
  ];
};
const TACTIC_HEAD = ["Taktik", "Kullanım", "G-B-M", "Attığı", "Yediği", "xG farkı", "Sonuç"];
const formations = [...new Set(teams.map((t) => t.tactic.formation))].sort();
table(
  TACTIC_HEAD,
  formations.map((f) =>
    tacticRow(
      f,
      teams.filter((t) => t.tactic.formation === f),
    ),
  ),
);
const SCALES = [
  ["mentality", "Oyun anlayışı", "defansif", "hücumcu"],
  ["pressing", "Pres", "düşük", "yoğun"],
  ["defensiveLine", "Savunma hattı", "derin", "yüksek"],
  ["tempo", "Tempo", "yavaş", "hızlı"],
  ["width", "Genişlik", "dar", "geniş"],
  ["passingStyle", "Pas stili", "kısa", "uzun"],
] as const;
table(
  TACTIC_HEAD,
  SCALES.flatMap(([key, name, low, high]) =>
    (
      [
        [`${name}: ${low} (1–2)`, (v: number) => v <= 2],
        [`${name}: orta (3)`, (v: number) => v === 3],
        [`${name}: ${high} (4–5)`, (v: number) => v >= 4],
      ] as const
    )
      .map(
        ([title, test]) => [title, teams.filter((t) => test(t.tactic.instructions[key]))] as const,
      )
      .filter(([, list]) => list.length > 0)
      .map(([title, list]) => tacticRow(title, list)),
  ),
);

// --- 9. Gelişim ---

const minutes = new Map<string, number>();
for (const p of played) minutes.set(p.id, (minutes.get(p.id) ?? 0) + p.minutes);
const grown = squad.map(growth);
const days = [...new Set(squad.map((p) => p.to.day))].filter(Boolean).sort();
h(
  "9. Oyuncu gelişimi",
  `Dönemin başından ${days.at(-1) ?? "son kayda"} kadar. Artış, bütün özelliklerdeki toplam değişimdir (oyundaki 100'lük ölçekte puan). Potansiyel yalnızca toplu sonuçta kullanılır.`,
);
const growthRow = (name: string, list: typeof grown) => [
  name,
  list.length,
  signed(5 * mean(list.map((g) => g.gain)), 1),
  `%${tr((100 * list.filter((g) => g.gain > 0.01).length) / Math.max(1, list.length), 0)}`,
];
const groupsOf: [string, (g: (typeof grown)[number]) => boolean][] = [
  ["20 yaş ve altı", (g) => g.player.age <= 20],
  ["21–24 yaş", (g) => g.player.age >= 21 && g.player.age <= 24],
  ["25–28 yaş", (g) => g.player.age >= 25 && g.player.age <= 28],
  ["29 yaş ve üstü", (g) => g.player.age >= 29],
  [
    "A takım, 24 yaş ve altı, oynadı",
    (g) => g.player.squad === "first" && g.player.age <= 24 && (minutes.get(g.player.id) ?? 0) > 0,
  ],
  [
    "A takım, 24 yaş ve altı, oynamadı",
    (g) => g.player.squad === "first" && g.player.age <= 24 && !minutes.get(g.player.id),
  ],
  ["PAF", (g) => g.player.squad === "paf"],
];
table(
  ["Grup", "Oyuncu", "Ortalama artış", "Artış görülen"],
  groupsOf
    .map(([name, test]) => growthRow(name, grown.filter(test)))
    .filter((r) => Number(r[1]) > 0),
);
const normal = grown.filter((g) => Object.keys(g.player.trained).length === 0);
table(RELATION_HEAD, [
  relationRow(
    "Kuralın beklediği gelişim (yaş, potansiyel payı) → gerçek artış",
    relation(normal.map((g) => ({ x: g.expected, y: 5 * g.gain, group: g.player.squad }))),
    1,
  ),
]);
// Tek ara puan (0,2) günlük rastgele sapmadan (ε) gelebilir; ondan fazlası sayılır.
const old = grown.filter(
  (g) =>
    g.player.age >= 29 &&
    g.gain > 0.21 &&
    Object.keys(g.player.trained).length === 0 &&
    g.player.bigMoments === 0,
);
const above = grown.filter(
  (g) => wholeAbility(g.player.to.attributes, g.player.position) > g.player.potential,
);
const drops = grown.filter((g) => g.drops.length > 0);
const leaps = grown.filter((g) => g.jumps.length > 0);
const names = (
  list: typeof grown,
  get: (g: (typeof grown)[number]) => { key: string; by: number }[],
) =>
  list
    .slice(0, 15)
    .map(
      (g) =>
        `${g.player.name} (${g.player.age}: ${get(g)
          .map((d) => `${d.key} ${signed(5 * d.by, 0)}`)
          .join(", ")})`,
    )
    .join("; ");
out.push(
  "**Denetimler:**",
  `- Potansiyelini aşan oyuncu: ${above.length}${above.length > 0 ? " ⚠️" : " ✅"}`,
  `- 29 yaş ve üstünde antrenmansız gelişen: ${old.length}${
    old.length > 0
      ? ` ⚠️ (${old
          .slice(0, 15)
          .map((g) => g.player.name)
          .join(", ")})`
      : " ✅"
  }`,
  `- Özelliği düşen: ${drops.length}${drops.length > 0 ? ` (${names(drops, (g) => g.drops)})` : " ✅"}`,
  `- Bir özelliği nedensiz 5 puandan fazla sıçrayan: ${leaps.length}${leaps.length > 0 ? ` ⚠️ (${names(leaps, (g) => g.jumps)})` : " ✅"}`,
  "",
);

// --- 10. Bakılacak maçlar ---

h("10. Tek tek bakılacak maçlar");
const odd: string[] = [];
for (const m of matches) {
  const goals = m.score.home - m.score.away;
  const xg = m.stats.xg.home - m.stats.xg.away;
  const reasons: string[] = [];
  if (goals * xg < 0 && Math.abs(xg) >= 0.7)
    reasons.push(
      `kaybeden daha çok pozisyona girdi (xG ${tr(m.stats.xg.home)}–${tr(m.stats.xg.away)})`,
    );
  for (const s of SIDES)
    if (Math.abs(m.score[s] - m.stats.xg[s]) >= 2.5)
      reasons.push(`${teamName(m, s)} xG'si ${tr(m.stats.xg[s])}, golü ${m.score[s]}`);
  if (Math.max(m.stats.possession.home, m.stats.possession.away) >= 70)
    reasons.push(
      `topla oynama ${tr(m.stats.possession.home, 0)}–${tr(m.stats.possession.away, 0)}`,
    );
  if (Math.abs(gap(m)) >= 6 && goals * gap(m) < 0)
    reasons.push(`güçsüz takım kazandı (güç farkı ${tr(Math.abs(gap(m)))})`);
  if (reasons.length > 0) odd.push(`- ${label(m)}: ${reasons.join("; ")}`);
}
out.push(...(odd.length > 0 ? odd : ["Dikkat çeken maç yok."]), "");
const rated = active.filter((p) => p.rating !== null).sort((x, y) => x.rating! - y.rating!);
const line = (p: PlayerMatch) =>
  `- ${p.name} (${TR_POS[p.slot]}, güç ${p.ability}) **${tr(p.rating!)}** · ${label(byId.get(p.match)!)}`;
if (rated.length > 0)
  out.push(
    "**En düşük puanlar**",
    "",
    ...rated.slice(0, 5).map(line),
    "",
    "**En yüksek puanlar**",
    "",
    ...rated.slice(-5).reverse().map(line),
    "",
  );

const report = `${out.join("\n").trimEnd()}\n`;
if (values.out) {
  writeFileSync(values.out, report);
  console.log(`${n} maç incelendi, rapor: ${values.out}`);
} else console.log(report);
