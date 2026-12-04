import { describe, expect, it } from "vitest";
import { escapeHtml, mailerFromConfig } from "./mailer";

const full = {
  SMTP_HOST: "smtp.example.com",
  SMTP_PORT: 465,
  SMTP_USER: "lig@example.com",
  SMTP_PASS: "uygulama-sifresi",
  MAIL_FROM: "KAGZ Süper Lig <lig@example.com>",
};

describe("e-posta göndericisi", () => {
  it("SMTP bilgilerinden biri eksikse e-posta kapalıdır", () => {
    expect(mailerFromConfig(full)).not.toBeNull();
    for (const key of ["SMTP_HOST", "SMTP_USER", "SMTP_PASS", "MAIL_FROM"] as const) {
      expect(mailerFromConfig({ ...full, [key]: undefined })).toBeNull();
    }
  });

  it("HTML'e yazılan metin kaçırılır", () => {
    expect(escapeHtml(`<a href="x">Ali & 'Veli'</a>`)).toBe(
      "&lt;a href=&quot;x&quot;&gt;Ali &amp; &#39;Veli&#39;&lt;/a&gt;",
    );
  });
});
