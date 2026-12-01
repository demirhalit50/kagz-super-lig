/**
 * Maç doğrulama (commit-reveal). Oynanmış bir maçın doğrulama paketini indir ve yeniden oynat:
 *
 *   curl -s https://<lig adresi>/api/matches/<fixtureId>/verification > mac.json
 *   pnpm --filter @kagz/engine verify mac.json
 *
 * Kontroller:
 * 1. sha256(seed) = maçtan önce yayımlanan `seedHash`
 * 2. sha256(seed + girdi) = kilit anında yayımlanan `inputHash`
 * 3. Aynı seed ve girdiyle yeniden oynatılan maç açıklanan skor ve istatistikleri verir
 *
 * `seedHash` ve `inputHash`'i maçtan ÖNCE fikstür listesinden not ettiysen, dosyadakilerle aynı
 * olduklarına da bak: sonradan değiştirilemeyeceklerinin kanıtı budur.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { MatchVerificationSchema, matchInputPreimage } from "@kagz/shared";
import { ENGINE_VERSION } from "../types";
import { replayVerification } from "../verify";

const file = process.argv[2];
if (!file) {
  console.error("Kullanım: pnpm --filter @kagz/engine verify <doğrulama paketi.json>");
  process.exit(2);
}

const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");
const parsed = MatchVerificationSchema.safeParse(JSON.parse(readFileSync(file, "utf8")));
if (!parsed.success) {
  console.error("Dosya bir doğrulama paketi değil:", parsed.error.issues[0]?.message);
  process.exit(2);
}
const v = parsed.data;
const line = (ok: boolean | null, text: string) =>
  console.log(`${ok === null ? "–" : ok ? "✓" : "✗"} ${text}`);

console.log(
  `\nMaç ${v.fixtureId}: ${v.input.home.meta?.name ?? "Ev"} – ${v.input.away.meta?.name ?? "Deplasman"}\n`,
);

const seedOk = sha256(v.seed) === v.seedHash;
line(seedOk, "Seed, maçtan önce yayımlanan özetle (seedHash) uyuşuyor");

const inputOk =
  v.inputHash === null ? null : sha256(matchInputPreimage(v.seed, v.input)) === v.inputHash;
line(
  inputOk,
  inputOk === null
    ? "Girdi özeti yok (maç, girdi taahhüdünden önce oynanmış)"
    : "Girdi (kadrolar, taktikler, ayarlar), kilit anında yayımlanan özetle (inputHash) uyuşuyor",
);

const replay = replayVerification(v);
line(
  replay.ok,
  replay.ok
    ? `Yeniden oynatılan maç aynı sonucu verdi: ${replay.score.home}-${replay.score.away}`
    : "Yeniden oynatılan maç açıklanan sonuçla uyuşmuyor",
);
for (const d of replay.differences) console.log(`    ${d}`);
if (!replay.sameEngineVersion) {
  console.log(
    `\nUyarı: maç motor ${v.engineVersion ?? "?"} ile oynanmış, bu kopya ${ENGINE_VERSION}. Sonuç yalnızca aynı sürümle birebir çıkar.`,
  );
}

const ok = seedOk && inputOk !== false && replay.ok;
console.log(ok ? "\nDoğrulandı.\n" : "\nDOĞRULANAMADI.\n");
process.exit(ok ? 0 : 1);
