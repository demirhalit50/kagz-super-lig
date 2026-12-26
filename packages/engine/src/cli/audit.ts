/**
 * Şüpheli an avcısı: motorun mantıksız görünen kararlarını sayar ve gerçek futbolla kıyaslar.
 *
 *   pnpm --filter @kagz/engine audit --matches 2000 [--seed denetim] [--teams 12] [--examples 5] [--json]
 *
 * Her adımın kararı (`decision-log.ts`) maçın konum kaydıyla (saniyede 2 örnek) birleştirilir:
 * top ve oyuncuların yeri karar anına en yakın konum örneğinden (izleyicinin gördüğü) okunur.
 * Motorun kendi top kaydı ayrıca tutulur: ikisi arasındaki fark "görüntü kayması" olarak sayılır.
 * Ölçüm maçı değiştirmez. "Gerçek" sütunu kamuya açık maç verisi özetlerinden (Opta / StatsBomb
 * benzeri) kaba tahmindir; tam eşleşme değil, büyüklük sırası kıyası içindir.
 */
import { parseArgs } from "node:util";
import { recordDecisions } from "../decision-log";
import { simulateMatch } from "../simulate";
import { makeBalancedTeams } from "../test-helpers";
import { audit, auditSummary, CLEAN, fmt, setExampleCount } from "./audit-core";

const { values } = parseArgs({
  options: {
    matches: { type: "string", default: "500" },
    teams: { type: "string", default: "12" },
    seed: { type: "string", default: "denetim" },
    examples: { type: "string", default: "5" },
    json: { type: "boolean", default: false },
  },
  allowPositionals: true,
});

const matchCount = Number(values.matches);
const teamCount = Number(values.teams);
const exampleCount = Number(values.examples);
if (!Number.isInteger(matchCount) || matchCount < 1)
  throw new Error("--matches pozitif tamsayı olmalı");
if (!Number.isInteger(teamCount) || teamCount < 2) throw new Error("--teams en az 2 olmalı");

setExampleCount(exampleCount);

// --- Çalıştır ---

const teams = makeBalancedTeams(values.seed!, teamCount);
for (let i = 0; i < matchCount; i++) {
  const h = i % teamCount;
  const a = (h + 1 + (Math.floor(i / teamCount) % (teamCount - 1))) % teamCount;
  const seed = `${values.seed}:${i}`;
  const { result, decisions } = recordDecisions(() => simulateMatch(teams[h]!, teams[a]!, seed));
  audit(seed, result, decisions);
}

const { matches: n, rows, karne } = auditSummary();

if (values.json) {
  console.log(JSON.stringify({ matches: n, karne, categories: rows }, null, 2));
} else {
  console.log(`Şüpheli an avcısı — ${n} maç, seed "${values.seed}"\n`);
  console.log(
    "Kategori                                                     maç başı    yüzde   gerçek            oran",
  );
  for (const r of rows) {
    const unit = r.realUnit;
    console.log(
      `${r.title.slice(0, 60).padEnd(60)} ${r.perMatch.toFixed(2).padStart(8)} ${r.share.toFixed(1).padStart(7)}%   ${(unit === "pct" ? `~%${r.realValue}` : `~${r.realValue}/maç`).padEnd(14)} ${r.realValue > 0 ? `×${r.ratio.toFixed(1)}` : "—"}`,
    );
  }
  console.log(
    `\nKarar kategorileri yalnızca ekrandaki top motorun topuyla örtüşürken (≤${CLEAN} m) sayıldı: kararların %${karne.cleanShare.toFixed(0)}'i.`,
  );
  console.log("\nKarne (iki takım, maç başına) — gerçek lig ortalaması parantezde");
  console.log(
    `  gol ${karne.goals.toFixed(2)} (~2,7) · şut ${karne.shots.toFixed(1)} (~25) · isabetli ${karne.onTarget.toFixed(1)} (~8,5) · ceza sahası şut payı %${karne.boxShotShare.toFixed(0)} (~%62)`,
  );
  console.log(
    `  pas ${karne.passes.toFixed(0)} (~850–950) · isabet %${karne.passAccuracy.toFixed(0)} (~%80–83) · orta ${karne.crosses.toFixed(1)} (~35) · çalım ${karne.dribbles.toFixed(1)} (~35) · ceza sahasına pasla giriş ${karne.boxEntries.toFixed(1)}`,
  );
  console.log(
    `  rakip yarıda geri pas payı %${karne.oppHalfBackShare.toFixed(0)} (~%20–25) · net pozisyonda (kalite 2) şut %${karne.clearChanceShotShare.toFixed(0)}`,
  );
  console.log(
    `  motorun ceza sahası bölgesinde (bant 4 orta) karar: ${karne.box.decisionsPerMatch.toFixed(1)}/maç; ` +
      Object.entries(karne.box.actions)
        .map(([k, v]) => `${k} %${v.toFixed(0)}`)
        .join(", ") +
      `; pasların %${karne.box.passOutShare.toFixed(0)}'i ceza sahası dışına`,
  );
  for (const r of rows) {
    console.log(`\n■ ${r.title}\n  payda: ${r.base} (${r.denominator}); gerçek: ${r.real}`);
    for (const e of r.examples) {
      console.log(
        `  - seed ${e.seed}, ${e.minute}. dk, ${e.side} #${e.slot}, top ${fmt(e.ball)}${e.to ? ` → ${fmt(e.to)}` : ""}: ${e.note}`,
      );
    }
  }
}
