import { createApiClient } from "@kagz/shared";

/**
 * Tek API istemcisi. Her zaman `/api`'ye gider:
 * - mock modunda MSW bu istekleri yakalar,
 * - real modunda Vite proxy'si sunucuya iletir (çerezler aynı kökenden gider).
 */
export const api = createApiClient({ baseUrl: "/api" });

export const API_MODE = import.meta.env.VITE_API_MODE === "real" ? "real" : "mock";
