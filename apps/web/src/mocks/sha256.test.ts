import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import { sha256Hex } from "./sha256";
it("sha256", () => {
  for (const s of ["", "abc", "mock-seed-fx-1", "ş".repeat(100), "x".repeat(1000)])
    expect(sha256Hex(s)).toBe(createHash("sha256").update(s).digest("hex"));
});
