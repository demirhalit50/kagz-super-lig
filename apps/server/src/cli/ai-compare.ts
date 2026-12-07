/**
 * Model karşılaştırması (GAME_DESIGN › Açık sorular: spiker hangi modelle yazacak?). Oynanmış bir
 * maçın anlatımını aynı istemle birkaç modele yazdırır; maliyeti, süreyi ve satırları yan yana
 * bir Markdown dosyasına (ya da ekrana) döker. Spikerin ayarlarını ve maçın anlatımını DEĞİŞTİRMEZ;
 * istekler harcamaya `comparison` olarak yazılır ve aylık sınıra uyar.
 *
 *   pnpm --filter @kagz/server ai:compare
 *   pnpm --filter @kagz/server ai:compare --models anthropic/claude-haiku-5.5,openai/gpt-6-luna
 *   pnpm --filter @kagz/server ai:compare --fixture <maç kimliği> --out karsilastirma.md
 *
 * `OPENROUTER_API_KEY` tanımlı olmalı.
 */
import { writeFileSync } from "node:fs";
import { desc, eq } from "drizzle-orm";
import { matchCommentaryPrompt } from "../ai/commentary";
import { aiClientsFromConfig, generate } from "../ai/commentator";
import { parseCommentary } from "../ai/match-commentary";
import { loadConfig } from "../config";
import { createDb } from "../db/client";
import { fixtures } from "../db/schema";

/** Fiyat araştırmasındaki adaylar (OpenRouter kimlikleri, 2026-12-02). */
const DEFAULT_MODELS = [
  "anthropic/claude-haiku-5.5",
  "openai/gpt-6-luna",
  "deepseek/deepseek-v4.1-flash",
  "qwen/qwen3.7-flash",
  "mistralai/mistral-small-2603",
  "google/gemini-3.1-flash-lite",
  // Üst sınıf, kıyas için.
  "anthropic/claude-sonnet-5.5",
];

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const config = loadConfig();
const clients = aiClientsFromConfig(config);
if (!clients.openrouter) {
  console.error("OPENROUTER_API_KEY tanımlı değil; karşılaştırma yapılamaz.");
  process.exit(1);
}
const { db, close } = createDb(config.DATABASE_URL);

try {
  const models = (arg("models") ?? DEFAULT_MODELS.join(","))
    .split(",")
    .map((m) => m.trim())
    .filter(Boolean);
  const fixtureId =
    arg("fixture") ??
    (
      await db
        .select({ id: fixtures.id })
        .from(fixtures)
        .where(eq(fixtures.status, "played"))
        .orderBy(desc(fixtures.scheduledAt))
        .limit(1)
    )[0]?.id;
  if (!fixtureId) throw new Error("Oynanmış maç yok");
  const prompt = await matchCommentaryPrompt(db, fixtureId);
  if (!prompt) throw new Error(`Maç bulunamadı ya da oynanmamış: ${fixtureId}`);

  /** İstemdeki olay satırları: seq → "dakika | olay". */
  const events = new Map(
    prompt.prompt
      .split("\n")
      .filter((l) => /^\d+ \|/.test(l))
      .map((l) => {
        const [seq, ...rest] = l.split(" | ");
        return [Number(seq), rest.slice(0, -1).join(" | ")] as const;
      }),
  );

  const results: {
    model: string;
    lines: Map<number, string>;
    summary: string;
  }[] = [];
  for (const model of models) {
    console.error(`${model} yazıyor…`);
    const out = await generate(db, clients, {
      feature: "comparison",
      tier: "routine",
      model,
      system: prompt.system,
      prompt: prompt.prompt,
      maxOutputTokens: prompt.maxOutputTokens,
      temperature: 0.9,
      json: true,
      subject: fixtureId,
      now: new Date(),
    });
    if (!out.ok) {
      results.push({ model, lines: new Map(), summary: `hata: ${out.message}` });
      if (out.reason === "budget_exhausted") break;
      continue;
    }
    const lines = parseCommentary(out.text, prompt.seqs);
    results.push({
      model,
      lines: new Map(lines.map((l) => [l.seq, l.text])),
      summary: [
        `${out.costUsd.toFixed(5)} $`,
        `${out.inputTokens} + ${out.outputTokens} belirteç`,
        `${(out.durationMs / 1000).toFixed(1)} sn`,
        `${lines.length}/${prompt.seqs.length} satır`,
        ...(out.truncated ? ["yanıt belirteç sınırında kesildi"] : []),
      ].join(" · "),
    });
  }

  const report = [
    `# Spiker model karşılaştırması`,
    "",
    prompt.prompt.split("\n")[0]!,
    "",
    "| Model | Sonuç |",
    "| --- | --- |",
    ...results.map((r) => `| \`${r.model}\` | ${r.summary} |`),
    "",
    "## Olay olay",
    "",
    ...prompt.seqs.flatMap((seq) => [
      `### ${events.get(seq) ?? seq}`,
      "",
      ...results.map((r) => `- **${r.model}**: ${r.lines.get(seq) ?? "—"}`),
      "",
    ]),
  ].join("\n");

  const out = arg("out");
  if (out) {
    writeFileSync(out, report);
    console.error(`Yazıldı: ${out}`);
  } else {
    console.log(report);
  }
} finally {
  await close();
}
