import { FORMATION_SLOTS } from "@kagz/engine";
import { FORMATION_LAYOUTS, FORMATIONS } from "@kagz/shared";
import { describe, expect, it } from "vitest";

/**
 * Motor formasyon tablosunu kendi tutar (shared'a çalışma zamanı bağımlılığı yok). Taktik ekranı
 * shared'daki kopyayı kullanır. İkisi ayrılırsa bu test kırılır: biri değişince diğeri de değişmeli.
 * (Test mocks/ altında, çünkü web yalnızca burada motoru içe aktarabilir.)
 */
describe("formasyon tablosu motorla aynı", () => {
  it.each(FORMATIONS)("%s", (f) => {
    expect(FORMATION_LAYOUTS[f]).toEqual(FORMATION_SLOTS[f]);
  });
});
