import { z } from "zod";
import { AiProviderError, type AiClient, type AiCompletion, type AiRequest } from "./provider";

/**
 * OpenRouter istemcisi (Hamıbıra kararı, 2026-12-02: tek sağlayıcı). OpenAI uyumlu "chat
 * completions" ucunu kullanır; tek anahtarla Claude, GPT ve diğer modeller yazabilir.
 *
 * - Ücret yanıttaki `usage.cost` alanından okunur (OpenRouter kredisi = ABD doları).
 * - Hata gövdesi `{ error: { code, message } }` biçimindedir; üretim sırasındaki hata 200
 *   yanıtının içinde de gelebilir (üst düzeyde ya da `choices[0].error`).
 * - Anahtar yalnızca `Authorization` başlığında gider; hata iletilerinden ayıklanır.
 * - Belirteç sınırına takılan yanıt `finish_reason: "length"` ile gelir (metin yarıda kesilmiştir;
 *   akıl yürüten modelde sınır düşünmeye gittiyse metin boştur). Hata değildir: `truncated` olarak
 *   bildirilir, çağıran daha geniş sınırla yeniden dener.
 */
export const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
/** Tek isteğin en uzun süresi. Toplu üretim bir maçı beklemeden diğerine geçebilsin. */
export const OPENROUTER_TIMEOUT_MS = 90_000;
/** Geçici hatada (429, 5xx, ağ) bir kez daha denenir. */
const RETRY_STATUSES = new Set([408, 429, 500, 502, 503, 504]);
const RETRY_DELAY_MS = 2_000;
const RETRY_DELAY_MAX_MS = 15_000;
const ERROR_MAX = 200;

const ErrorSchema = z.object({ message: z.string().optional(), code: z.unknown().optional() });
const ResponseSchema = z.object({
  model: z.string().optional(),
  error: ErrorSchema.optional(),
  choices: z
    .array(
      z.object({
        message: z.object({ content: z.string().nullable().optional() }).optional(),
        finish_reason: z.string().nullable().optional(),
        error: ErrorSchema.optional(),
      }),
    )
    .optional(),
  usage: z
    .object({
      prompt_tokens: z.number().optional(),
      completion_tokens: z.number().optional(),
      cost: z.number().nullable().optional(),
    })
    .optional(),
});

export interface OpenRouterOptions {
  /** Testlerde sahte `fetch` verilir. */
  fetch?: typeof fetch;
  timeoutMs?: number;
  /** Yeniden denemeden önceki bekleme (testlerde anında döner). */
  sleep?: (ms: number) => Promise<void>;
}

class Retryable extends AiProviderError {
  constructor(
    message: string,
    status: number | undefined,
    readonly waitMs: number,
  ) {
    super(message, status);
  }
}

export function openRouterClient(apiKey: string, options: OpenRouterOptions = {}): AiClient {
  const doFetch = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? OPENROUTER_TIMEOUT_MS;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  /** Sağlayıcının iletisi kısaltılır; içinde anahtar geçiyorsa ayıklanır. */
  const clean = (text: string) => text.split(apiKey).join("***").slice(0, ERROR_MAX);

  async function attempt(request: AiRequest): Promise<AiCompletion> {
    let res: Response;
    try {
      res = await doFetch(OPENROUTER_URL, {
        method: "POST",
        headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
        body: JSON.stringify({
          model: request.model,
          messages: [
            { role: "system", content: request.system },
            { role: "user", content: request.prompt },
          ],
          max_completion_tokens: request.maxOutputTokens,
          ...(request.temperature === undefined ? {} : { temperature: request.temperature }),
          ...(request.json ? { response_format: { type: "json_object" } } : {}),
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      const timedOut = err instanceof Error && err.name === "TimeoutError";
      throw new Retryable(
        timedOut ? "OpenRouter zaman aşımı" : "OpenRouter'a ulaşılamadı",
        undefined,
        RETRY_DELAY_MS,
      );
    }

    const raw: unknown = await res.json().catch(() => null);
    const parsed = ResponseSchema.safeParse(raw);
    const body = parsed.success ? parsed.data : {};
    const error = body.error ?? body.choices?.[0]?.error;
    if (!res.ok || error) {
      const message = clean(`OpenRouter ${res.status}: ${error?.message ?? "hata"}`);
      if (RETRY_STATUSES.has(res.status)) {
        const retryAfter = Number(res.headers.get("retry-after"));
        const waitMs = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 0;
        throw new Retryable(
          message,
          res.status,
          Math.min(Math.max(waitMs, RETRY_DELAY_MS), RETRY_DELAY_MAX_MS),
        );
      }
      throw new AiProviderError(message, res.status);
    }

    const choice = body.choices?.[0];
    const text = choice?.message?.content ?? "";
    const truncated = choice?.finish_reason === "length";
    if (!text && !truncated) throw new AiProviderError("OpenRouter boş yanıt döndü", res.status);
    return {
      text,
      model: body.model ?? request.model,
      inputTokens: Math.max(0, Math.round(body.usage?.prompt_tokens ?? 0)),
      outputTokens: Math.max(0, Math.round(body.usage?.completion_tokens ?? 0)),
      costUsd: typeof body.usage?.cost === "number" ? Math.max(0, body.usage.cost) : null,
      ...(truncated ? { truncated: true } : {}),
    };
  }

  return {
    provider: "openrouter",
    async complete(request) {
      try {
        return await attempt(request);
      } catch (err) {
        if (!(err instanceof Retryable)) throw err;
        await sleep(err.waitMs);
        return attempt(request);
      }
    },
  };
}
