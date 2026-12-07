import { defineConfig } from "vitest/config";

// Testlerin çoğu gerçek veritabanına karşı koşar (sezon başlatma, maç günü, sezon sonu).
// CI makinesi yerelden 2–3 kat yavaş; varsayılan 5 sn sınırı orada rastgele kırılıyordu.
export default defineConfig({
  test: {
    // Maç tohumları testlerde sabit (bkz. src/test/setup.ts).
    setupFiles: ["src/test/setup.ts"],
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
