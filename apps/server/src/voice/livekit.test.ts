import { describe, expect, it } from "vitest";
import { liveKitFromConfig } from "./livekit";

const decode = (jwt: string) =>
  JSON.parse(Buffer.from(jwt.split(".")[1]!, "base64url").toString("utf8")) as Record<
    string,
    unknown
  >;

describe("LiveKit token'ı", () => {
  const backend = liveKitFromConfig({
    LIVEKIT_URL: "wss://ses.example",
    LIVEKIT_API_KEY: "APIanahtar",
    LIVEKIT_API_SECRET: "gizli-anahtar-en-az-32-karakter-uzunlukta",
  })!;

  it("odaya giriş izni; dinleyici yayın yapamaz; süre sınırlı; gizli anahtar içinde yok", async () => {
    const jwt = await backend.token({
      roomId: "match-1",
      identity: "kullanici-1",
      name: "Halit",
      canSpeak: false,
      ttlSeconds: 600,
    });
    const claims = decode(jwt);
    expect(claims).toMatchObject({
      iss: "APIanahtar",
      sub: "kullanici-1",
      name: "Halit",
      video: {
        room: "match-1",
        roomJoin: true,
        canSubscribe: true,
        canPublish: false,
        canPublishData: false,
      },
    });
    expect((claims.exp as number) - (claims.nbf as number)).toBe(600);
    expect(jwt).not.toContain("gizli-anahtar");
  });

  it("konuşabilen katılımcı yayın yapar", async () => {
    const jwt = await backend.token({
      roomId: "league",
      identity: "kullanici-2",
      name: "Hamıbıra",
      canSpeak: true,
      ttlSeconds: 60,
    });
    expect(decode(jwt)).toMatchObject({ video: { room: "league", canPublish: true } });
  });
});
