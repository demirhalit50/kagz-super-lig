import { AiProviderError, type AiClient, type AiCompletion, type AiRequest } from "../ai/provider";

/**
 * Testler için sahte dil modeli istemcisi: ağa çıkmaz, gelen istekleri saklar. `reply` yanıtı
 * (ya da fırlatılacak hatayı) belirler; verilmezse sabit bir metin ve küçük bir ücret döner.
 */
export interface FakeAiClient extends AiClient {
  requests: AiRequest[];
  reply: (request: AiRequest) => Partial<AiCompletion> | AiProviderError;
}

export function fakeAiClient(reply: FakeAiClient["reply"] = () => ({})): FakeAiClient {
  const client: FakeAiClient = {
    provider: "openrouter",
    requests: [],
    reply,
    async complete(request) {
      client.requests.push(request);
      const out = client.reply(request);
      if (out instanceof AiProviderError) throw out;
      return {
        text: "Sahte spiker metni",
        model: request.model,
        inputTokens: 1000,
        outputTokens: 200,
        costUsd: 0.0002,
        ...out,
      };
    },
  };
  return client;
}
