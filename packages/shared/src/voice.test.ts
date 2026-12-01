import { describe, expect, it } from "vitest";
import { matchVoiceRoomId, VoiceTokenSchema, AdminVoiceKickBodySchema } from "./voice";

describe("sesli oda sözleşmesi", () => {
  it("maç odası kimliği", () => {
    expect(matchVoiceRoomId("fx-3")).toBe("match-fx-3");
  });
  it("token yanıtı LiveKit anahtarını taşıyamaz", () => {
    const ok = {
      roomId: "league",
      url: "wss://ses.example",
      token: "jwt",
      identity: "user-1",
      canSpeak: true,
      expiresAt: "2026-12-01T12:00:00.000Z",
    };
    expect(VoiceTokenSchema.safeParse(ok).success).toBe(true);
    expect(VoiceTokenSchema.safeParse({ ...ok, apiSecret: "x" }).success).toBe(false);
    expect(VoiceTokenSchema.safeParse({ ...ok, apiKey: "x" }).success).toBe(false);
  });
  it("çıkarma gerekçe ister", () => {
    expect(AdminVoiceKickBodySchema.safeParse({ userId: "u2", reason: "küfür etti" }).success).toBe(
      true,
    );
    expect(AdminVoiceKickBodySchema.safeParse({ userId: "u2", reason: "" }).success).toBe(false);
  });
});
