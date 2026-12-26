/**
 * Maçın oynandığı motor sürümü. Maç yalnızca kendi sürümüyle birebir yeniden oynatılabilir; güncel
 * sürüm farklıysa o sürümün kaynağı git geçmişinden çıkarılır (`node_modules` altındaki önbelleğe,
 * repoya girmez) ve oradan yüklenir.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as decisionLog from "../decision-log";
import * as simulation from "../simulate";
import { ENGINE_VERSION } from "../types";

export interface EngineModule {
  recordDecisions: typeof decisionLog.recordDecisions;
  simulateMatch: typeof simulation.simulateMatch;
}

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../../..");
const git = (...args: string[]) =>
  execFileSync("git", args, { cwd: ROOT, maxBuffer: 64 * 1024 * 1024 });

/** `version` sürümünü taşıyan son commit (`origin/main` geçmişinde); yoksa null. */
function commitOf(version: string): string | null {
  const line = `ENGINE_VERSION = "${version}"`;
  // En yeni değişiklik sürümü kaldıran commit'tir: onun atası sürümün son halidir.
  const log = git("log", "origin/main", "--format=%H", `-S${line}`, "--", "packages/engine/src")
    .toString()
    .split("\n")
    .filter(Boolean);
  const newest = log[0];
  if (!newest) return null;
  const at = (rev: string) => git("show", `${rev}:packages/engine/src/types.ts`).toString();
  return at(newest).includes(line) ? newest : `${newest}^`;
}

/** Sürüm bulunamazsa ya da karar kaydı olmayan eski bir sürümse null. */
export async function loadEngine(version: string): Promise<EngineModule | null> {
  if (version === ENGINE_VERSION) return { ...decisionLog, ...simulation };
  // Sürüm dosya yoluna ve git'e gider: yalnızca x.y.z kabul edilir.
  if (!/^\d+\.\d+\.\d+$/.test(version)) return null;
  // `packages/shared/node_modules` altında: eski sözleşmenin `zod`u oradan bulunur.
  const cache = join(ROOT, "packages/shared/node_modules/.cache/kagz-engine");
  const dir = join(cache, version);
  if (!existsSync(dir)) {
    const commit = commitOf(version);
    if (!commit) return null;
    const temp = `${dir}.tmp`;
    rmSync(temp, { recursive: true, force: true });
    for (const [from, to] of [
      ["packages/engine/src", "engine"],
      ["packages/shared/src", "node_modules/@kagz/shared/src"],
    ] as const) {
      const files = git("ls-tree", "-r", "--name-only", commit, `${from}/`).toString().split("\n");
      for (const file of files) {
        if (!file.endsWith(".ts") || file.endsWith(".test.ts") || file.includes("/cli/")) continue;
        const target = join(temp, to, file.slice(from.length + 1));
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, git("show", `${commit}:${file}`));
      }
    }
    writeFileSync(join(temp, "package.json"), '{"type":"module"}');
    writeFileSync(
      join(temp, "node_modules/@kagz/shared/package.json"),
      '{"name":"@kagz/shared","type":"module","exports":{".":"./src/index.ts"}}',
    );
    renameSync(temp, dir);
  }
  const load = (file: string) =>
    import(pathToFileURL(join(dir, "engine", file)).href) as Promise<Record<string, unknown>>;
  // Karar kaydı 0.45 dolaylarında eklendi: daha eski sürümde karar ve taktik geçmişi yoktur.
  if (!existsSync(join(dir, "engine/decision-log.ts"))) return null;
  const [log, sim] = await Promise.all([load("decision-log.ts"), load("simulate.ts")]);
  return { ...log, ...sim } as unknown as EngineModule;
}
