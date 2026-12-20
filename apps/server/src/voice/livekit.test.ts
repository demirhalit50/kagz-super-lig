import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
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
    expect(decode(jwt)).toMatchObject({
      video: {
        room: "league",
        canPublish: true,
        // Mikrofon ve ekran görüntüsü; kamera ve ekran sesi yok.
        canPublishSources: ["microphone", "screen_share"],
      },
    });
  });
});

describe("LiveKit yönetim çağrıları", () => {
  const config = {
    LIVEKIT_API_KEY: "APIanahtar",
    LIVEKIT_API_SECRET: "gizli-anahtar-en-az-32-karakter-uzunlukta",
  };
  /** Sahte LiveKit yönetim API'si (Twirp, JSON): açık odaları listeler, odayı siler. */
  const open = new Set(["match-1", "league"]);
  const calls: { path: string; body: unknown; grant: unknown }[] = [];
  let server: Server;
  let backend: NonNullable<ReturnType<typeof liveKitFromConfig>>;

  beforeAll(async () => {
    server = createServer((req, res) => {
      let raw = "";
      req.on("data", (chunk: Buffer) => (raw += chunk.toString("utf8")));
      req.on("end", () => {
        const body = JSON.parse(raw || "{}") as { room?: string };
        const jwt = (req.headers.authorization ?? "").replace(/^Bearer /, "");
        calls.push({ path: req.url ?? "", body, grant: decode(jwt).video });
        const send = (status: number, payload: unknown) => {
          res.writeHead(status, { "content-type": "application/json" });
          res.end(JSON.stringify(payload));
        };
        if (req.url === "/twirp/livekit.RoomService/ListRooms") {
          return send(200, { rooms: [...open].map((name) => ({ name, sid: `RM_${name}` })) });
        }
        if (req.url === "/twirp/livekit.RoomService/UpdateParticipant") {
          if (body.room !== "league") return send(404, { code: "not_found", msg: "yok" });
          return send(200, {
            identity: "kullanici-3",
            tracks: [
              { sid: "TR_mic", source: "MICROPHONE" },
              { sid: "TR_ekran", source: "SCREEN_SHARE" },
            ],
          });
        }
        if (req.url === "/twirp/livekit.RoomService/MutePublishedTrack") {
          return send(200, { track: { sid: "TR_ekran", muted: true } });
        }
        if (req.url === "/twirp/livekit.RoomService/DeleteRoom") {
          if (body.room && open.delete(body.room)) return send(200, {});
          return send(404, { code: "not_found", msg: "requested room does not exist" });
        }
        return send(404, { code: "bad_route", msg: "yok" });
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    // İstemci adresi ws://; yönetim çağrıları aynı sunucuya http:// ile gider.
    backend = liveKitFromConfig({ ...config, LIVEKIT_URL: `ws://127.0.0.1:${port}` })!;
  });

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it("açık odaları listeler; odayı siler; olmayan odayı silmek hata vermez", async () => {
    expect(await backend.activeRooms()).toEqual(["match-1", "league"]);
    expect(calls.at(-1)).toMatchObject({
      path: "/twirp/livekit.RoomService/ListRooms",
      grant: { roomList: true },
    });

    await backend.close("match-1");
    expect(calls.at(-1)).toMatchObject({
      path: "/twirp/livekit.RoomService/DeleteRoom",
      body: { room: "match-1" },
      grant: { roomCreate: true },
    });
    expect(await backend.activeRooms()).toEqual(["league"]);

    await expect(backend.close("match-1")).resolves.toBeUndefined();
  });

  it("paylaşımı durdurur: izin yalnızca mikrofona iner, ekran görüntüsü susturulur", async () => {
    calls.length = 0;
    await backend.stopShare("league", "kullanici-3");
    expect(calls.map((c) => c.path)).toEqual([
      "/twirp/livekit.RoomService/UpdateParticipant",
      "/twirp/livekit.RoomService/MutePublishedTrack",
    ]);
    expect(calls[0]).toMatchObject({
      body: {
        room: "league",
        identity: "kullanici-3",
        permission: { canPublish: true, canSubscribe: true, canPublishSources: ["MICROPHONE"] },
      },
      grant: { roomAdmin: true, room: "league" },
    });
    expect(calls[1]).toMatchObject({
      body: { room: "league", identity: "kullanici-3", trackSid: "TR_ekran", muted: true },
    });
    // Kişi ya da oda yoksa hata fırlatmaz.
    await expect(backend.stopShare("match-1", "kimse")).resolves.toBeUndefined();
  });

  it("ses sunucusuna ulaşılamazsa hata fırlatmaz: açık oda yok sayılır, silme sessizce geçer", async () => {
    // Kimsenin dinlemediği yerel bir adres: bağlantı hemen reddedilir.
    const unreachable = liveKitFromConfig({ ...config, LIVEKIT_URL: "ws://127.0.0.1:1" })!;
    expect(await unreachable.activeRooms()).toEqual([]);
    await expect(unreachable.close("match-1")).resolves.toBeUndefined();
  });
});
