import { defineConfig } from "vitest/config";

// Tam sezon provası (src/rehearsal): bir sezonu baştan sona oynatır, dakikalar sürer. `pnpm test`
// ile koşmaz; elle (`pnpm --filter @kagz/server rehearsal`) ve gecelik iş akışıyla koşar.
const MINUTE = 60_000;

export default defineConfig({
  test: {
    include: ["src/rehearsal/**/*.rehearsal.ts"],
    testTimeout: 45 * MINUTE,
    hookTimeout: 5 * MINUTE,
    // Adımlar sıralıdır (sezon başı → ilk yarı → sezon sonu → 2. sezon): biri kırılırsa sonrakiler anlamsız.
    bail: 1,
  },
});
