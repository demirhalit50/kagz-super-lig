import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Denge, adalet ve ölçüm testleri binlerce maç oynatır. CI'da en uzunları vitest 2 ile ~118 sn
    // sürüyordu (sınır 120 sn); vitest 4 ile ~%25 yavaş koştukları için sınır 300 sn.
    testTimeout: 300_000,
  },
});
