import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SETTINGS } from "./defaults";

/**
 * Otomatik denetim (kullanıcı isteği, 2026-12-09): GAME_DESIGN'da `settings` anahtarı gibi yazılan
 * her ad (`friendly.wagerMin`, `development.*`) ayarlarda gerçekten var mı. Tasarımdaki sayı ile kod
 * birbirinden kopunca CI kırmızı olur.
 */

/** Ayar anahtarı gibi görünen ama ayar olmayanlar (işlem kaydı adları ya da henüz yapılmamış işler). */
const NOT_SETTINGS = new Map<string, string>([
  ["league.reset", "işlem kaydı adı"],
  ["awards.managerOfMonthReward", "ROADMAP: Haftanın 11'i ve ayın menajeri (henüz yapılmadı)"],
]);

describe("GAME_DESIGN ↔ ayarlar", () => {
  it("tasarımdaki ayar adları ayarlarda var", () => {
    const keys = Object.keys(SETTINGS);
    const prefixes = new Set(keys.map((k) => k.split(".")[0]));
    const doc = readFileSync(new URL("../../../../docs/GAME_DESIGN.md", import.meta.url), "utf8");
    const named = new Set(
      [...doc.matchAll(/`([a-z][A-Za-z0-9]*(?:\.[A-Za-z0-9*]+)+)`/g)].map((m) => m[1]!),
    );
    const missing = [...named]
      .filter((t) => prefixes.has(t.split(".")[0]!) && !NOT_SETTINGS.has(t))
      .filter((t) => {
        const base = t.replace(/\.\*$/, "");
        return !keys.some(
          (k) => k === base || k.startsWith(`${base}.`) || base.startsWith(`${k}.`),
        );
      });
    expect(missing).toEqual([]);
  });
});
