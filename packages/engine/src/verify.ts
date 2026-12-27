import type { MatchVerification, Score } from "@kagz/shared";
import { simulateMatch } from "./simulate";
import { ENGINE_VERSION } from "./types";

export interface ReplayCheck {
  /** Yeniden oynatılan maç açıklanan sonuçla (skor ve istatistikler) birebir aynı mı. */
  ok: boolean;
  /** Maç bu motor sürümüyle mi oynanmış (değilse sonuç farklı çıkabilir). */
  sameEngineVersion: boolean;
  /** Yeniden oynatmanın skoru. */
  score: Score;
  /** Uyuşmayan alanlar (boşsa `ok`). */
  differences: string[];
}

/** Anahtar sırasından bağımsız derin eşitlik (JSON değerleri için). */
function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((v, i) => sameJson(v, b[i]));
  }
  const x = a as Record<string, unknown>;
  const y = b as Record<string, unknown>;
  const keys = Object.keys(x);
  return keys.length === Object.keys(y).length && keys.every((k) => sameJson(x[k], y[k]));
}

/**
 * Doğrulanabilir maçlar (GAME_DESIGN › commit-reveal): açıklanan seed ve girdiyle maçı yeniden
 * oynatır ve sonucu açıklanan skor ve istatistiklerle karşılaştırır. Özet kontrolleri (sha256)
 * burada yapılmaz: motor Node modülü kullanmaz; bkz. `cli/verify.ts`.
 */
export function replayVerification(
  v: Pick<MatchVerification, "seed" | "input" | "score" | "stats" | "engineVersion" | "liveOrders">,
): ReplayCheck {
  // Konum örnekleri sonucu etkilemez; hız için kapalı. Canlı taktik emirleri maçın parçasıdır.
  const result = simulateMatch(
    v.input.home,
    v.input.away,
    v.seed,
    {
      ...v.input.config,
      recordFrames: false,
      legacyReceiver066: v.engineVersion === "0.66.0",
      legacyRuns067: v.engineVersion === "0.67.0",
      legacyCover068: v.engineVersion === "0.68.0",
    },
    v.liveOrders ?? [],
  );
  const differences: string[] = [];
  if (!sameJson(result.score, v.score)) {
    differences.push(
      `skor: açıklanan ${v.score.home}-${v.score.away}, yeniden oynatılan ${result.score.home}-${result.score.away}`,
    );
  }
  const expected = v.stats as Record<string, unknown>;
  const actual = result.stats as unknown as Record<string, unknown>;
  for (const key of Object.keys(expected)) {
    if (!sameJson(expected[key], actual[key])) {
      differences.push(
        `${key}: açıklanan ${JSON.stringify(expected[key])}, yeniden oynatılan ${JSON.stringify(actual[key])}`,
      );
    }
  }
  return {
    ok: differences.length === 0,
    sameEngineVersion: v.engineVersion === ENGINE_VERSION,
    score: result.score,
    differences,
  };
}
