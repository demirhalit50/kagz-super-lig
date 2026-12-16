import { defineConfig } from "vitest/config";

// Denge ölçümleri (src/rehearsal/*.measure.ts): ayar değerlerini sezon boyunca karşılaştırır,
// dakikalar sürer. `pnpm test` ve gecelik prova ile koşmaz; elle: `pnpm --filter @kagz/server measure`.
const MINUTE = 60_000;

export default defineConfig({
  test: {
    include: ["src/rehearsal/**/*.measure.ts"],
    testTimeout: 60 * MINUTE,
    hookTimeout: 5 * MINUTE,
  },
});
