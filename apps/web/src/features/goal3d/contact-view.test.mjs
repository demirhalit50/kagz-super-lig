import { it } from "vitest";
import { existsSync } from "node:fs";
import { execFileSync } from "node:child_process";

it.skipIf(!existsSync("/usr/bin/google-chrome"))(
  "Krampon yakın plan",
  () => {
    execFileSync(process.execPath, ["contact-check.mjs"], { stdio: "inherit", timeout: 560000 });
    execFileSync(process.execPath, ["keeper-review.mjs"], { stdio: "inherit", timeout: 490000 });
  },
  575000,
);
