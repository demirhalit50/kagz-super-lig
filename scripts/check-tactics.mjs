// node scripts/check-tactics.mjs pre4{0,1,2}.log
// Bir satır = [maç no, tohum, ev, konuk]. Taktikler aynı tohumla yer değiştirir.
// Bu eşikler test için uyarı üretir. Simülasyon parametresi değildir.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
// Varsayılan 40 tohumlu kontrolü koru. Küçük grupları açıkça seç.
const args = process.argv.slice(2);
const seeds = args[0]?.startsWith("--seeds=") ? Number(args.shift().split("=")[1]) : 40;
assert(Number.isSafeInteger(seeds) && seeds > 0);
const profiles = ["Dengeli", "Pres", "Kısa pas", "Uzun kontra", "Kanat", "Pres ve tuzak"];
const matches = new Set(),
  pairs = new Map(),
  results = new Map();
for (const file of args) {
  for (const line of readFileSync(file, "utf8").trim().split("\n")) {
    const [id, j, h, a] = JSON.parse(line);
    assert(!matches.has(id) && h.k !== a.k && profiles[h.k] && profiles[a.k]);
    matches.add(id);
    const key = [Math.min(h.k, a.k), Math.max(h.k, a.k), j].join("/");
    const mask = h.k < a.k ? 1 : 2;
    assert(!((pairs.get(key) ?? 0) & mask));
    pairs.set(key, (pairs.get(key) ?? 0) | mask);
    for (const [x, y] of [
      [h, a],
      [a, h],
    ]) {
      assert([x.g, x.xg, x.off].every((n) => Number.isFinite(n) && n >= 0));
      const k = x.k + "/" + y.k;
      const r = results.get(k) ?? { team: x.k, opponent: y.k, n: 0, points: 0, xgd: 0, off: 0 };
      r.n++;
      r.points += x.g === y.g ? 1 : x.g > y.g ? 3 : 0;
      r.xgd += x.xg - y.xg;
      r.off += x.off;
      results.set(k, r);
    }
  }
}
assert(
  matches.size === 30 * seeds && results.size === 30 && [...pairs.values()].every((v) => v === 3),
  "Eksik veya eşleşmemiş veri",
);
const flags = [],
  strong = profiles.map(() => 0);
for (const r of results.values()) {
  assert.equal(r.n, 2 * seeds);
  for (const k of ["points", "xgd", "off"]) r[k] /= r.n;
  if (r.points >= 1.8 && r.xgd >= 0.3) strong[r.team]++;
  if (r.off >= 10) flags.push([profiles[r.team], profiles[r.opponent], "ofsayt", r.off]);
  if (Math.abs(r.xgd) >= 0.75 && r.xgd > 0)
    flags.push([profiles[r.team], profiles[r.opponent], "xG farkı", r.xgd]);
}
strong.forEach((v, i) => {
  if (v >= 4) flags.push([profiles[i], "yaygın üstünlük", v]);
});
console.log(JSON.stringify({ profiles, flags, results: [...results.values()] }));
if (flags.length) process.exitCode = 2;
