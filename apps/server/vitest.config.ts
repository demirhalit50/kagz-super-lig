import { defineConfig } from "vitest/config";

// Testlerin çoğu gerçek veritabanına karşı koşar (sezon başlatma, maç günü, sezon sonu).
// CI makinesi yerelden 2–3 kat yavaş; varsayılan 5 sn sınırı orada rastgele kırılıyordu.
export default defineConfig({
  test: {
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
