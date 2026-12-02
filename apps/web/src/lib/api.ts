import { createApiClient } from "@kagz/shared";
import { API_MODE } from "./api-mode";
import { guardApiClient } from "./features";

export { API_MODE };

/**
 * Tek API istemcisi. Her zaman `/api`'ye gider:
 * - mock modunda MSW bu istekleri yakalar,
 * - real modunda Vite proxy'si sunucuya iletir (çerezler aynı kökenden gider). Sunucusu henüz
 *   hazır olmayan özelliklerin uçları istek atmadan "Yakında" döner (`lib/features.ts`).
 */
export const api = guardApiClient(createApiClient({ baseUrl: "/api" }));
