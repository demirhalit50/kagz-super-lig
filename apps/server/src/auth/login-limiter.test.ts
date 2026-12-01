import { describe, expect, it } from "vitest";
import { LoginLimiter } from "./login-limiter";

const limits = { perEmail: 3, perIp: 5, windowMs: 60_000 };

describe("hatalı giriş sınırı", () => {
  it("e-posta başına sınır, pencere kayınca açılır", () => {
    let t = 0;
    const l = new LoginLimiter(limits, () => t);
    for (let i = 0; i < 3; i++) {
      expect(l.check("a@x", "1").allowed).toBe(true);
      l.fail("a@x", "1");
      t += 1000;
    }
    const gate = l.check("a@x", "1");
    expect(gate).toMatchObject({ allowed: false });
    // İlk hatanın pencereden çıkmasına kalan süre.
    expect(gate.allowed ? 0 : gate.retryAfterMs).toBe(60_000 - 3000);
    t = 60_001;
    expect(l.check("a@x", "1").allowed).toBe(true);
  });

  it("IP başına sınır farklı e-postaları da kapsar; başarı yalnızca e-postayı sıfırlar", () => {
    const l = new LoginLimiter(limits, () => 0);
    for (let i = 0; i < 5; i++) l.fail(`u${i}@x`, "9");
    expect(l.check("yeni@x", "9").allowed).toBe(false);
    expect(l.check("yeni@x", "8").allowed).toBe(true);
    l.fail("b@x", "7");
    l.fail("b@x", "7");
    l.succeed("b@x");
    l.fail("b@x", "7");
    expect(l.check("b@x", "6").allowed).toBe(true);
  });
});
