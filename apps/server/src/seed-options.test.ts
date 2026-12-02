import { describe, expect, it } from "vitest";
import { DEV_SEED_ADMIN_PASSWORD, resolveSeed, seedSafetyError } from "./seed-options";

describe("seed tohumu", () => {
  it("verilen tohumu aynen kullanır", () => {
    expect(resolveSeed("yerel-deneme")).toBe("yerel-deneme");
  });

  it("verilmezse her seferinde farklı, rastgele bir tohum üretir", () => {
    const a = resolveSeed(undefined);
    const b = resolveSeed(undefined);
    expect(a).toMatch(/^[0-9a-f]{32}$/);
    expect(a).not.toBe(b);
  });
});

describe("seed güvenliği", () => {
  const prod = { NODE_ENV: "production", SEED_ADMIN_PASSWORD: "uzun-ve-gizli-bir-sifre" };

  it("geliştirmede her şeye izin verir", () => {
    const dev = { NODE_ENV: "development", SEED_ADMIN_PASSWORD: DEV_SEED_ADMIN_PASSWORD };
    expect(seedSafetyError(dev, "kagz-seed-v1")).toBeNull();
    expect(seedSafetyError(dev, undefined)).toBeNull();
  });

  it("üretimde rastgele tohum ve ayarlanmış şifreyle izin verir", () => {
    expect(seedSafetyError(prod, undefined)).toBeNull();
  });

  it("üretimde açıkça verilen tohumu reddeder", () => {
    expect(seedSafetyError(prod, "kagz-seed-v1")).toMatch(/--seed/);
  });

  it("üretimde geliştirme admin şifresini reddeder", () => {
    const weak = { ...prod, SEED_ADMIN_PASSWORD: DEV_SEED_ADMIN_PASSWORD };
    expect(seedSafetyError(weak, undefined)).toMatch(/SEED_ADMIN_PASSWORD/);
  });
});
