import {
  FeedHighlightSchema,
  InboxSchema,
  feedPostPath,
  type InboxMessage,
  type PushPayload,
} from "@kagz/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import { feedComments, feedPosts, inboxMessages, pushLog, settings } from "../db/schema";
import { runPushJobs } from "../push/notify";
import type { PushSender } from "../push/sender";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addAdmin, login, seedTestLeague, testConfig, type TestClub } from "../test/league";

/** Sosyal akışta yorum bildirimi ve ana sayfa kartı (GAME_DESIGN › Sosyal akış). */
describe.runIf(HAS_TEST_DB)("yorum bildirimi (gerçek veritabanı)", () => {
  let db: Db;
  let close: () => Promise<void>;
  let app: FastifyInstance;
  let clubsOf: TestClub[];
  const cookies: string[] = [];
  let admin: string;
  let clock = new Date();
  const sent: PushPayload[] = [];
  const sender: PushSender = {
    publicKey: "BTestPublicKey",
    async send(_device, payload) {
      sent.push(payload);
      return "ok";
    },
  };

  const api = (
    method: "GET" | "POST" | "PUT" | "DELETE",
    url: string,
    cookie: string,
    payload?: object,
  ) =>
    app.inject({ method, url: `/api${url}`, headers: { cookie }, ...(payload ? { payload } : {}) });
  const addPost = async (over: Partial<typeof feedPosts.$inferInsert> = {}) => {
    const [row] = await db
      .insert(feedPosts)
      .values({ kind: "match", accountKey: "abi", text: "Paylaşım", createdAt: clock, ...over })
      .returning();
    return row!.id;
  };
  const later = (minutes: number) => {
    clock = new Date(clock.getTime() + minutes * 60_000);
  };
  const write = async (postId: string, who: number, text: string) => {
    later(1);
    const res = await api("POST", `/feed/${postId}/comments`, cookies[who]!, { text });
    expect(res.statusCode).toBe(200);
    return (res.json() as { id: string }).id;
  };
  const inbox = async (who: number): Promise<InboxMessage[]> =>
    InboxSchema.parse((await api("GET", "/me/inbox", cookies[who]!)).json()).messages.filter(
      (m) => m.topic === "feedComment",
    );
  const highlight = async (who: number) =>
    FeedHighlightSchema.parse((await api("GET", "/feed/highlight", cookies[who]!)).json());

  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    clubsOf = await seedTestLeague(db, 4);
    app = await buildApp({ db, config: testConfig, push: sender, now: () => clock });
    for (const c of clubsOf) cookies.push(await login(app, c.email));
    admin = await login(app, await addAdmin(db));
    await db.insert(settings).values({ key: "push.quietHours", value: { start: 0, end: 0 } });
  });
  afterAll(async () => {
    await app?.close();
    await close?.();
  });
  beforeEach(async () => {
    await db.delete(feedPosts);
    await db.delete(inboxMessages);
    await db.delete(pushLog);
    sent.length = 0;
    later(24 * 60);
  });

  it("ilgili kulübün menajerine ve daha önce yazana gider; kendine ve ilgisize gitmez", async () => {
    const post = await addPost({ clubIds: [clubsOf[0]!.id] });
    await write(post, 0, "Kendi paylaşımım");
    expect(await inbox(0)).toEqual([]);
    await write(post, 1, "Ne maçtı");
    expect(await inbox(0)).toMatchObject([
      { body: "“Ne maçtı”", path: feedPostPath(post), read: false },
    ]);
    expect((await inbox(0))[0]!.title).toMatch(/^Kulübünle ilgili paylaşıma .+ yazdı$/);
    expect(await inbox(1)).toEqual([]);
    await write(post, 2, "Katılıyorum");
    expect((await inbox(1))[0]!.title).toMatch(/^Yorum yazdığın paylaşıma .+ yazdı$/);
    expect(await inbox(3)).toEqual([]);
  });

  it("çok kulüplü paylaşımda yalnızca taraftar hesabının kulübüne gider", async () => {
    const post = await addPost({
      kind: "table",
      accountKey: `fan:${clubsOf[1]!.id}`,
      clubIds: clubsOf.map((c) => c.id),
    });
    await write(post, 0, "Tablo güzel");
    expect(await inbox(1)).toHaveLength(1);
    expect(await inbox(2)).toEqual([]);
  });

  it("yakın yorumlar tek mesaj ve tek bildirimde toplanır; süre geçince yeniden bildirilir", async () => {
    const device = {
      endpoint: "https://fcm.googleapis.com/fcm/send/a",
      keys: { p256dh: "BPublicKeyOfTheBrowser", auth: "authsecret" },
    };
    expect((await api("POST", "/me/push/devices", cookies[0]!, device)).statusCode).toBe(200);
    const post = await addPost({ clubIds: [clubsOf[0]!.id] });
    await write(post, 1, `Uzun yorum ${"x".repeat(200)}`);
    await runPushJobs(db, sender, clock);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ path: feedPostPath(post) });
    expect([...sent[0]!.body].length).toBeLessThanOrEqual(82);
    await write(post, 2, "İkinci");
    await write(post, 3, "Üçüncü");
    await runPushJobs(db, sender, clock);
    expect(sent).toHaveLength(1);
    const together = await inbox(0);
    expect(together).toHaveLength(1);
    expect(together[0]).toMatchObject({ body: "“Üçüncü”" });
    expect(together[0]!.title).toContain("ve 2 kişi yazdı");

    later(31);
    await write(post, 1, "Geç gelen");
    await runPushJobs(db, sender, clock);
    expect(sent).toHaveLength(2);
    expect(await inbox(0)).toHaveLength(1);

    // Cevap yazınca mesaj okunmuş olur ve sayaç baştan başlar.
    await write(post, 0, "Cevabım");
    expect((await inbox(0))[0]!.read).toBe(true);
    await write(post, 2, "Sonraki");
    expect((await inbox(0))[0]).toMatchObject({ read: false, body: "“Sonraki”" });
    expect((await inbox(0))[0]!.title).not.toContain("kişi");
  });

  it("tür kapalıyken telefona gitmez, mesaj kutusunda kalır", async () => {
    const off = await api("PUT", "/me/push", cookies[0]!, { feedComment: false });
    expect(off.json()).toMatchObject({ preferences: { feedComment: false, match: true } });
    const post = await addPost({ clubIds: [clubsOf[0]!.id] });
    await write(post, 1, "Selam");
    await runPushJobs(db, sender, clock);
    expect(sent).toHaveLength(0);
    expect(await inbox(0)).toHaveLength(1);
  });

  it("silinen ve kaldırılan yorum mesajdan ve ana sayfadan çıkar; paylaşım kaldırılınca hepsi", async () => {
    const reason = { reason: "Kural dışı içerik" };
    const post = await addPost({ clubIds: [clubsOf[0]!.id] });
    const first = await write(post, 1, "Birinci");
    const second = await write(post, 2, "İkinci");
    expect((await highlight(0)).comment).toMatchObject({ id: second, text: "İkinci" });
    // Kendi yorumu "arkadaş yorumu" sayılmaz.
    expect((await highlight(2)).comment).toMatchObject({ id: first });

    expect((await api("DELETE", `/feed/comments/${second}`, cookies[2]!)).statusCode).toBe(200);
    expect(await inbox(0)).toMatchObject([{ body: "“Birinci”" }]);
    expect((await highlight(0)).comment).toMatchObject({ id: first });

    const removed = await api("POST", `/admin/feed/comments/${first}/remove`, admin, reason);
    expect(removed.statusCode).toBe(200);
    expect(await inbox(0)).toEqual([]);
    expect(await highlight(0)).toMatchObject({ post: { id: post }, comment: null });

    await write(post, 1, "Yeniden");
    expect(await inbox(0)).toHaveLength(1);
    const gone = await api("POST", `/admin/feed/posts/${post}/remove`, admin, reason);
    expect(gone.statusCode).toBe(200);
    expect(await inbox(0)).toEqual([]);
    expect(await highlight(0)).toEqual({ post: null, comment: null });
  });

  it("ana sayfa: hesap yorumu sayılmaz; eski yorum yerine son paylaşım; konuşulan eski paylaşım öne geçer", async () => {
    const old = await addPost({ text: "Eski" });
    await write(old, 1, "Konuşalım");
    later(5);
    const fresh = await addPost({ text: "Yeni" });
    await db
      .insert(feedComments)
      .values({ postId: fresh, accountKey: "caps", text: "Hesap yorumu", createdAt: clock });
    expect((await highlight(0)).post).toMatchObject({ id: old, commentCount: 1, comments: [] });
    later(8 * 24 * 60);
    expect(await highlight(0)).toEqual({ post: null, comment: null });
    const newest = await addPost({ text: "En yeni" });
    expect(await highlight(0)).toMatchObject({ post: { id: newest }, comment: null });
  });
});
