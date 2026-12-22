import { createHash } from "node:crypto";
import { vi } from "vitest";

/**
 * Testlerde maç tohumları sabittir: her test dosyası her koşuda aynı sırayla aynı tohumları üretir
 * (`kagz-test-seed:0`, `:1`, … özetleri). Gerçek kod rastgele tohum üretir (`randomBytes`); testte
 * rastgele kalırsa sonucu maça bağlı bir test ara sıra, yeniden üretilemeyen bir biçimde kırılır
 * (ör. ödül adaylarının hepsi aynı kulüpten çıkınca). Günlük form tohumla birlikte oyuncu id'sine de
 * bağlıdır; test liginin oyuncu id'leri de bu yüzden sabittir (`league.ts` › `testPlayerId`).
 * Rastgele tohumlarla uçtan uca deneme tam sezon provasının işidir (`src/rehearsal`, bu dosyayı
 * yüklemez).
 *
 * Tohumun kendisini sınayan test (`domain/domain.test.ts`) `vi.unmock` ile gerçeğini kullanır.
 */
vi.mock("../domain/commit-reveal", async (importOriginal) => {
  const original = await importOriginal<typeof import("../domain/commit-reveal")>();
  let n = 0;
  return {
    ...original,
    generateMatchSeed: () => createHash("sha256").update(`kagz-test-seed:${n++}`).digest("hex"),
  };
});

/**
 * Aday listesi (antrenör, analist, avcı) tohumları da aynı nedenle sabittir (`kagz-test-shortlist:0`,
 * `:1`, …): adayların seviyesini ortalamayla karşılaştıran testler rastgele tohumla ara sıra
 * eşiğin altında kalıyordu.
 */
vi.mock("../league/shortlist", async (importOriginal) => {
  const original = await importOriginal<typeof import("../league/shortlist")>();
  let n = 0;
  return { ...original, shortlistSeed: () => `kagz-test-shortlist:${n++}` };
});
