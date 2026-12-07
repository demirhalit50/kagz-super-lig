import { describe, expect, it } from "vitest";
import { OPENROUTER_URL, openRouterClient } from "./openrouter";
import { AiProviderError, type AiRequest } from "./provider";

const KEY = "sk-or-test-0123456789";
const REQUEST: AiRequest = {
  model: "anthropic/claude-haiku-5.5",
  system: "Sen bir spikersin.",
  prompt: "Maçı anlat.",
  maxOutputTokens: 500,
};

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers });
const OK = {
  model: "anthropic/claude-haiku-5.5",
  choices: [{ message: { role: "assistant", content: "Gol!" } }],
  usage: { prompt_tokens: 120, completion_tokens: 30, total_tokens: 150, cost: 0.000027 },
};

/** Sırayla verilen yanıtları dönen sahte `fetch`; çağrıları saklar. */
function fakeFetch(...replies: (Response | Error)[]) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fn = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    const next = replies.shift();
    if (!next) throw new Error("beklenmeyen istek");
    if (next instanceof Error) throw next;
    return next;
  }) as typeof fetch;
  return { fn, calls };
}
const client = (f: typeof fetch, waits: number[] = []) =>
  openRouterClient(KEY, { fetch: f, sleep: async (ms) => void waits.push(ms) });

describe("OpenRouter istemcisi", () => {
  it("isteği sohbet tamamlama ucuna gönderir; metni, belirteçleri ve ücreti okur", async () => {
    const { fn, calls } = fakeFetch(json(200, OK));
    const out = await client(fn).complete({ ...REQUEST, temperature: 0.9, json: true });

    expect(out).toEqual({
      text: "Gol!",
      model: "anthropic/claude-haiku-5.5",
      inputTokens: 120,
      outputTokens: 30,
      costUsd: 0.000027,
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(OPENROUTER_URL);
    expect(calls[0]!.init.method).toBe("POST");
    expect((calls[0]!.init.headers as Record<string, string>).authorization).toBe(`Bearer ${KEY}`);
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({
      model: "anthropic/claude-haiku-5.5",
      messages: [
        { role: "system", content: "Sen bir spikersin." },
        { role: "user", content: "Maçı anlat." },
      ],
      max_completion_tokens: 500,
      temperature: 0.9,
      response_format: { type: "json_object" },
    });
  });

  it("anahtar yalnızca Authorization başlığında gider, gövdede yoktur", async () => {
    const { fn, calls } = fakeFetch(json(200, OK));
    await client(fn).complete(REQUEST);
    expect(String(calls[0]!.init.body)).not.toContain(KEY);
  });

  it("ücret bildirilmediyse null döner (çağıran tahmini fiyatla yazar)", async () => {
    const { fn } = fakeFetch(
      json(200, { ...OK, usage: { prompt_tokens: 10, completion_tokens: 5 } }),
    );
    expect((await client(fn).complete(REQUEST)).costUsd).toBeNull();
  });

  it("kalıcı hatada yeniden denemez; ileti kısa ve anahtarsızdır", async () => {
    const { fn, calls } = fakeFetch(
      json(401, { error: { code: 401, message: `Invalid key ${KEY} ${"x".repeat(500)}` } }),
    );
    const err = await client(fn)
      .complete(REQUEST)
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AiProviderError);
    const e = err as AiProviderError;
    expect(e.status).toBe(401);
    expect(e.message).toContain("OpenRouter 401");
    expect(e.message).not.toContain(KEY);
    expect(e.message.length).toBeLessThanOrEqual(200);
    expect(calls).toHaveLength(1);
  });

  it("kredi bittiyse (402) yeniden denemez", async () => {
    const { fn, calls } = fakeFetch(
      json(402, { error: { code: 402, message: "Insufficient credits" } }),
    );
    await expect(client(fn).complete(REQUEST)).rejects.toThrow(
      "OpenRouter 402: Insufficient credits",
    );
    expect(calls).toHaveLength(1);
  });

  it("geçici hatada (429) Retry-After kadar bekleyip bir kez daha dener", async () => {
    const waits: number[] = [];
    const { fn, calls } = fakeFetch(
      json(429, { error: { code: 429, message: "Rate limited" } }, { "retry-after": "7" }),
      json(200, OK),
    );
    expect((await client(fn, waits).complete(REQUEST)).text).toBe("Gol!");
    expect(calls).toHaveLength(2);
    expect(waits).toEqual([7000]);
  });

  it("bekleme süresi sınırlıdır ve ikinci hata dışarı çıkar", async () => {
    const waits: number[] = [];
    const { fn, calls } = fakeFetch(
      json(503, { error: { message: "Overloaded" } }, { "retry-after": "600" }),
      json(503, { error: { message: "Overloaded" } }),
    );
    await expect(client(fn, waits).complete(REQUEST)).rejects.toThrow("OpenRouter 503: Overloaded");
    expect(calls).toHaveLength(2);
    expect(waits).toEqual([15_000]);
  });

  it("ağ hatasında bir kez daha dener", async () => {
    const { fn, calls } = fakeFetch(new TypeError("fetch failed"), json(200, OK));
    expect((await client(fn).complete(REQUEST)).text).toBe("Gol!");
    expect(calls).toHaveLength(2);

    const again = fakeFetch(new TypeError("fetch failed"), new TypeError("fetch failed"));
    await expect(client(again.fn).complete(REQUEST)).rejects.toThrow("OpenRouter'a ulaşılamadı");
  });

  it("200 yanıtının içindeki hata da hatadır (üretim sırasında kesilme)", async () => {
    const top = fakeFetch(json(200, { error: { code: 400, message: "Model not found" } }));
    await expect(client(top.fn).complete(REQUEST)).rejects.toThrow(
      "OpenRouter 200: Model not found",
    );

    const choice = fakeFetch(
      json(200, { choices: [{ message: { content: "Yarım" }, error: { message: "Cut off" } }] }),
    );
    await expect(client(choice.fn).complete(REQUEST)).rejects.toThrow("Cut off");
  });

  it("belirteç sınırında kesilen yanıt hata değildir: `truncated` olarak bildirilir", async () => {
    const cut = fakeFetch(
      json(200, {
        ...OK,
        choices: [
          { message: { content: '{"lines":[{"seq":1,"text":"Yarım' }, finish_reason: "length" },
        ],
      }),
    );
    expect(await client(cut.fn).complete(REQUEST)).toMatchObject({
      text: '{"lines":[{"seq":1,"text":"Yarım',
      truncated: true,
      outputTokens: 30,
      costUsd: 0.000027,
    });

    // Akıl yürüten modelde sınırın tamamı düşünmeye gidebilir: metin boş, ücret yine bildirilir.
    const thought = fakeFetch(
      json(200, { ...OK, choices: [{ message: { content: null }, finish_reason: "length" }] }),
    );
    expect(await client(thought.fn).complete(REQUEST)).toMatchObject({
      text: "",
      truncated: true,
      costUsd: 0.000027,
    });

    const done = fakeFetch(
      json(200, { ...OK, choices: [{ message: { content: "Gol!" }, finish_reason: "stop" }] }),
    );
    expect((await client(done.fn).complete(REQUEST)).truncated).toBeUndefined();
  });

  it("boş ya da bozuk yanıt hatadır", async () => {
    const empty = fakeFetch(json(200, { choices: [{ message: { content: "" } }] }));
    await expect(client(empty.fn).complete(REQUEST)).rejects.toThrow("boş yanıt");

    const broken = fakeFetch(new Response("<html>", { status: 200 }));
    await expect(client(broken.fn).complete(REQUEST)).rejects.toThrow("boş yanıt");
  });
});
