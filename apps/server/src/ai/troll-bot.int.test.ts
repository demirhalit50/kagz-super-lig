import { InboxSchema, type CommentatorSettings } from "@kagz/shared";
import { and, eq, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../app";
import type { Db } from "../db/client";
import { emailOutbox, inboxMessages, news, settings, users } from "../db/schema";
import { trollReplies } from "../db/schema-social";
import { runMatchday } from "../jobs/matchday";
import { COMMENTATOR_DEFAULTS, SETTINGS } from "../settings/defaults";
import { fakeAiClient } from "../test/ai";
import { HAS_TEST_DB, createTestDb } from "../test/db";
import { addFixture, login, seedTestLeague, testConfig, type TestClub } from "../test/league";
import type { AiRequest } from "./provider";
import { runTrollBot } from "./troll-bot";

const ON: CommentatorSettings = {
  ...COMMENTATOR_DEFAULTS,
  enabled: true,
  routineModel: "ucuz/model",
  featuredModel: "kaliteli/model",
};

const RULES = {
  ...SETTINGS["trollBot.rules"].default,
  chance: { loss: 1, draw: 1, win: 1, purchase: 1 },
  maxPerUserPerDay: 1,
  replyPublishChance: 1,
};

const write = (r: AiRequest) => ({
  text: JSON.stringify(
    r.system.includes("cevap verdi")
      ? { title: "Menajer fena bozuldu", body: "Ağladı, bahane üretti." }
      : { title: "Yine mi koçum?", body: "Taktiği kahveci mi kurdu?" },
  ),
});

/** Troll bot (GAME_DESIGN › Yapay zeka spiker › Troll bot). */
describe.runIf(HAS_TEST_DB)("troll bot (gerçek veritabanı)", () => {
  let db: Db;
  let close: () => Promise<void>;
  let app: FastifyInstance;
  let A: TestClub;
  let B: TestClub;
  let cookieA: string;
  const ai = fakeAiClient(write);
  const clients = { openrouter: ai };

  const set = (key: string, value: unknown) =>
    db
      .insert(settings)
      .values({ key, value })
      .onConflictDoUpdate({ target: settings.key, set: { value } });
  const call = (method: "GET" | "POST", url: string, cookie: string, payload?: object) =>
    app.inject({
      method,
      url: `/api${url}`,
      headers: { cookie },
      ...(payload ? { payload } : {}),
    });

  beforeAll(async () => {
    ({ db, close } = await createTestDb());
    [A, B] = (await seedTestLeague(db, 2)) as [TestClub, TestClub];
    app = await buildApp({ db, config: testConfig, ai: clients });
    cookieA = await login(app, A.email);
    await set("commentator", ON);
    await set("trollBot.rules", RULES);
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  it("maçtan sonra menajerlere özel mesaj; günlük sınır; e-posta yok; cevap haber olur", async () => {
    // Kapalıyken yazmaz.
    await set("trollBot.rules", { ...RULES, enabled: false });
    expect((await runTrollBot(db, clients, new Date())).stopped).toBe("Troll bot kapalı");
    await set("trollBot.rules", RULES);

    const first = await addFixture(db, A.id, B.id, -1, "scheduled", 1);
    const second = await addFixture(db, B.id, A.id, -1, "scheduled", 2);
    await db.execute(
      sql`update fixtures set scheduled_at = now() - interval '1 minute' where id in (${first}, ${second})`,
    );
    await runMatchday(db);

    const run = await runTrollBot(db, clients, new Date());
    expect(run.failed).toEqual([]);
    // İki maç × iki menajer; kişi başı günde bir mesaj: ikisi yazılır, ikisi atlanır.
    expect(run.written).toHaveLength(2);
    expect(run.skipped).toHaveLength(2);
    // Atlanan olay sonradan yazılmaz.
    expect((await runTrollBot(db, clients, new Date())).written).toEqual([]);

    const [userA] = await db.select({ id: users.id }).from(users).where(eq(users.email, A.email));
    const mine = await db
      .select()
      .from(inboxMessages)
      .where(and(eq(inboxMessages.userId, userA!.id), eq(inboxMessages.topic, "troll")));
    expect(mine).toHaveLength(1);
    expect(mine[0]!.path).toMatch(/^\/matches\//);
    // Troll mesajı e-postayla gitmez.
    expect(
      await db
        .select()
        .from(emailOutbox)
        .where(eq(emailOutbox.topic, "troll" as never)),
    ).toEqual([]);

    const inbox = InboxSchema.parse((await call("GET", "/me/inbox", cookieA)).json());
    const troll = inbox.messages.find((m) => m.topic === "troll")!;
    expect(troll).toMatchObject({ title: "Yine mi koçum?", replyable: true, reply: null });

    // Cevap: bir kez.
    const replied = await call("POST", `/me/inbox/${troll.id}/reply`, cookieA, {
      text: "  Sen önce kendine bak  ",
    });
    expect(replied.statusCode).toBe(200);
    expect(InboxSchema.parse(replied.json()).messages.find((m) => m.id === troll.id)).toMatchObject(
      { replyable: false, reply: "Sen önce kendine bak", read: true },
    );
    expect(
      (await call("POST", `/me/inbox/${troll.id}/reply`, cookieA, { text: "tekrar" })).statusCode,
    ).toBe(400);
    // Başkasının mesajına ve troll olmayan mesaja cevap yazılamaz.
    const other = await db
      .select({ id: inboxMessages.id })
      .from(inboxMessages)
      .where(eq(inboxMessages.topic, "troll"));
    const foreign = other.find((m) => String(m.id) !== troll.id)!;
    expect(
      (await call("POST", `/me/inbox/${foreign.id}/reply`, cookieA, { text: "x" })).statusCode,
    ).toBe(404);
    const [row] = await db.select().from(trollReplies);
    expect(row).toMatchObject({ clubId: A.id, publish: true });

    // Bot cevabı alıntılayan haberi yazar.
    const after = await runTrollBot(db, clients, new Date());
    expect(after.written).toEqual([`trollReply:${troll.id}`]);
    const [item] = await db.select().from(news).where(eq(news.kind, "trollReply"));
    expect(item).toMatchObject({
      title: "Menajer fena bozuldu",
      author: "Ahmet Çakamaz",
      source: "ai",
      clubIds: [A.id],
    });
    expect(item!.body).toContain("“Sen önce kendine bak”");
    expect(item!.body).toContain("Ağladı, bahane üretti.");
    const prompt = ai.requests.at(-1)!;
    expect(prompt.prompt).toContain('"""Sen önce kendine bak"""');
  });
});
