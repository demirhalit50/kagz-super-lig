import { describe, expect, it } from "vitest";
import {
  AcceptInviteBodySchema,
  CreateGroupInviteBodySchema,
  CreateInviteBodySchema,
  InviteTokenSchema,
  JoinGroupInviteBodySchema,
} from "./invite";

describe("davet sözleşmesi", () => {
  it("kod yalnızca URL'de güvenli karakterlerden oluşur", () => {
    expect(InviteTokenSchema.safeParse("abcDEF0123456789_-xy").success).toBe(true);
    expect(InviteTokenSchema.safeParse("kisa").success).toBe(false);
    expect(InviteTokenSchema.safeParse("abc/def0123456789abc").success).toBe(false);
  });

  it("e-postayı küçük harfe çevirir, adı kırpar", () => {
    const parsed = CreateInviteBodySchema.parse({ email: " Ali@Ornek.COM ", displayName: " Ali " });
    expect(parsed).toEqual({ email: "ali@ornek.com", displayName: "Ali" });
  });

  it("şifre en az 8 karakterdir ve fazladan alan kabul edilmez", () => {
    expect(AcceptInviteBodySchema.safeParse({ password: "1234567" }).success).toBe(false);
    expect(AcceptInviteBodySchema.safeParse({ password: "12345678" }).success).toBe(true);
    expect(AcceptInviteBodySchema.safeParse({ password: "12345678", role: "admin" }).success).toBe(
      false,
    );
  });

  it("yönetici daveti tek kişilik davette olur, grup bağlantısında olmaz", () => {
    expect(CreateInviteBodySchema.safeParse({ email: "a@b.co", role: "admin" }).success).toBe(true);
    expect(CreateGroupInviteBodySchema.safeParse({ role: "admin" }).success).toBe(false);
    expect(CreateGroupInviteBodySchema.safeParse({ role: "guest" }).success).toBe(true);
  });

  it("gruba katılmada e-posta küçülür, ad ve şifre zorunludur", () => {
    expect(
      JoinGroupInviteBodySchema.parse({
        email: " Ali@Ornek.COM ",
        displayName: " Ali ",
        password: "12345678",
      }),
    ).toEqual({ email: "ali@ornek.com", displayName: "Ali", password: "12345678" });
    expect(
      JoinGroupInviteBodySchema.safeParse({
        email: "a@b.co",
        displayName: "A",
        password: "12345678",
      }).success,
    ).toBe(false);
  });
});
