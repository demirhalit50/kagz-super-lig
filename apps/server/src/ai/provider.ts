import type { AiProvider } from "@kagz/shared";

/**
 * Dil modeli sağlayıcılarının ortak arayüzü (GAME_DESIGN › Yapay zeka spiker). Spiker kodu yalnızca
 * bunu bilir; hangi sağlayıcının ve modelin yazacağı ayardan gelir. Yeni bir sağlayıcı eklemek
 * için bu arayüzü uygulayan bir istemci yazılır ve `aiClientsFromConfig`'e eklenir.
 */
export interface AiRequest {
  /** Sağlayıcının model kimliği (OpenRouter'da ör. `anthropic/claude-haiku-5.5`). */
  model: string;
  /** Sistem istemi: spikerin karakteri ve yazım kuralları. */
  system: string;
  /** Kullanıcı istemi: üzerinde çalışılacak veri (ör. maçın olay listesi). */
  prompt: string;
  /** Yanıtın üst sınırı (belirteç): tek isteğin ücretini sınırlar. */
  maxOutputTokens: number;
  temperature?: number;
  /** Yanıt tek bir JSON nesnesi olmalı (sağlayıcı destekliyorsa zorlanır). */
  json?: boolean;
}

export interface AiCompletion {
  text: string;
  /** Yanıtı üreten model (sağlayıcının bildirdiği; yönlendirme yüzünden istenenden farklı olabilir). */
  model: string;
  inputTokens: number;
  outputTokens: number;
  /** Sağlayıcının bildirdiği ücret (ABD doları); bildirmediyse null. */
  costUsd: number | null;
  /**
   * Yanıt belirteç sınırına (`maxOutputTokens`) takılıp yarıda kesildiyse true. Akıl yürüten
   * modellerde sınırın tamamı düşünmeye gidebilir: o zaman `text` boştur (ücreti yine yazılır).
   */
  truncated?: boolean;
}

/** Sağlayıcı hatası. `message` kısa ve gösterilebilir olmalıdır; anahtar içermez. */
export class AiProviderError extends Error {
  constructor(
    message: string,
    /** HTTP durum kodu (ağ hatası ya da zaman aşımında yok). */
    readonly status?: number,
  ) {
    super(message);
    this.name = "AiProviderError";
  }
}

export interface AiClient {
  readonly provider: AiProvider;
  /** Başarısızlıkta `AiProviderError` fırlatır. */
  complete(request: AiRequest): Promise<AiCompletion>;
}

/** Anahtarı tanımlı sağlayıcıların istemcileri; anahtarı olmayan sağlayıcı listede yoktur. */
export type AiClients = Partial<Record<AiProvider, AiClient>>;
