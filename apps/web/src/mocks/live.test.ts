import {
  LIVE_LOOKAHEAD_MATCH_SECONDS,
  LiveMessageSchema,
  liveMatchTime,
  liveStreamPath,
  type LiveMessage,
} from "@kagz/shared";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { fixtures, LIVE_FIXTURE_ID, MOCK_PASSWORD, mockUser } from "./data";
import { handlers, resetMockSession } from "./handlers";
import { istanbulDate } from "./live";

const realFetch = globalThis.fetch;
const server = setupServer(...handlers);

beforeAll(() => {
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
    realFetch(typeof input === "string" ? new URL(input, location.origin) : input, init),
  );
  server.listen({ onUnhandledRequest: "error" });
});
afterEach(() => server.resetHandlers());
afterAll(() => {
  resetMockSession();
  server.close();
  vi.unstubAllGlobals();
});
beforeEach(async () => {
  resetMockSession();
  await api.login({ body: { email: mockUser.email, password: MOCK_PASSWORD } });
});

const live = fixtures.find((f) => f.id === LIVE_FIXTURE_ID)!;
const speed = (action: "request" | "accept" | "decline" | "reset", id = LIVE_FIXTURE_ID) =>
  api.liveSpeed({ params: { fixtureId: id }, body: { action } });

/** Akıştan ilk `n` mesajı okur, sonra bağlantıyı kapatır. */
async function readMessages(n: number): Promise<LiveMessage[]> {
  const res = await fetch(`/api${liveStreamPath(LIVE_FIXTURE_ID)}`);
  expect(res.headers.get("content-type")).toContain("text/event-stream");
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let buf = "";
  const out: LiveMessage[] = [];
  while (out.length < n) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 2);
      out.push(LiveMessageSchema.parse(JSON.parse(line.replace(/^data: /, ""))));
    }
  }
  void reader.cancel().catch(() => {});
  resetMockSession(); // açık akışı kapatır
  return out;
}

describe("mock canlı oda", () => {
  it("kendi kulübünün bir maçı canlı; canlıyken sonuç ve tekrar kapalı", async () => {
    expect([live.homeClubId, live.awayClubId]).toContain(mockUser.clubId);
    const detail = await api.getMatch({ params: { fixtureId: live.id } });
    expect(detail.fixture.status).toBe("live");
    expect(detail.events).toEqual([]);
    expect(detail.seed).toBeNull();
    await expect(api.getMatchReplay({ params: { fixtureId: live.id } })).rejects.toMatchObject({
      status: 409,
    });
  });

  it("2x isteği, kendi isteğini onaylayamama, 1x'e dönüş", async () => {
    const side = live.homeClubId === mockUser.clubId ? "home" : "away";
    const asked = await speed("request");
    expect(asked.role).toBe(side);
    expect(asked.speedRequest?.by).toBe(side);
    expect(asked.speed).toBe(1);
    await expect(speed("request")).rejects.toMatchObject({ status: 409 });
    await expect(speed("accept")).rejects.toMatchObject({ status: 409 });
    const reset = await speed("reset");
    expect(reset.speedRequest).toBeNull();
    expect(reset.speed).toBe(1);
  });

  it("seyirci hız seçemez; canlı olmayan maçta hız seçilemez", async () => {
    const mine = (f: (typeof fixtures)[number]) =>
      f.homeClubId === mockUser.clubId || f.awayClubId === mockUser.clubId;
    const others = fixtures.find((f) => f.status === "scheduled" && !mine(f))!;
    await expect(speed("request", others.id)).rejects.toMatchObject({ status: 403 });
    const later = fixtures.find((f) => f.status === "scheduled" && mine(f))!;
    await expect(speed("request", later.id)).rejects.toMatchObject({ status: 409 });
  });

  it("akış önce durumu, sonra yalnızca saatin biraz ilerisine kadar olayları gönderir", async () => {
    const msgs = await readMessages(3);
    const first = msgs[0];
    expect(first?.type).toBe("state");
    if (first?.type !== "state") return;
    expect(first.state.phase).toBe("live");
    const events = msgs.flatMap((m) => (m.type === "events" ? m.events : []));
    expect(events.length).toBeGreaterThan(0);
    const now = liveMatchTime(
      first.state.clock,
      Date.parse(first.state.serverNow) - Date.parse(first.state.clock.startedAt),
      events.filter((e) => e.type === "goal").map((e) => e.t),
    );
    // Sonuç sızmaz: hiçbir olay saat + lookahead'den ileride değil.
    const horizon = now.matchSeconds + LIVE_LOOKAHEAD_MATCH_SECONDS + 5;
    expect(Math.max(...events.map((e) => e.t))).toBeLessThanOrEqual(horizon);
    expect(events.at(-1)!.type).not.toBe("fullTime");
  });
});

describe("mock maç günü hızı", () => {
  const liveDay = istanbulDate(live.scheduledAt);

  it("liste bitmemiş günleri ve hızları verir; hatalar sunucuyla aynı", async () => {
    const { speeds, days } = await api.adminGetMatchdaySpeeds();
    expect(speeds).toEqual([1, 2, 3, 5, 15, 30, 60]);
    const today = days.find((d) => d.day === liveDay)!;
    expect(today).toMatchObject({ speed: 1, live: 1 });
    await expect(
      api.adminSetMatchdaySpeed({ params: { day: "2000-01-01" }, body: { speed: 2 } }),
    ).rejects.toMatchObject({ status: 404 });
    const done = fixtures.find((f) => f.status === "played")!;
    const doneDay = istanbulDate(done.scheduledAt);
    if (fixtures.every((f) => istanbulDate(f.scheduledAt) !== doneDay || f.status === "played")) {
      await expect(
        api.adminSetMatchdaySpeed({ params: { day: doneDay }, body: { speed: 2 } }),
      ).rejects.toMatchObject({ status: 409, code: "matchday_finished" });
    }
  });

  it("maç sırasında 60x: canlı maç hemen geçer, menajer hız isteyemez, akış ileriyi gönderir", async () => {
    const set = await api.adminSetMatchdaySpeed({ params: { day: liveDay }, body: { speed: 60 } });
    expect(set.speed).toBe(60);
    await expect(speed("request")).rejects.toMatchObject({ status: 409, code: "speed_locked" });
    const [first] = await readMessages(1);
    if (first?.type !== "state") throw new Error("ilk mesaj durum olmalı");
    expect(first.state).toMatchObject({ speed: 60, adminSpeed: 60 });
    expect(first.state.clock.speedChanges.at(-1)?.speed).toBe(60);
  });
});
