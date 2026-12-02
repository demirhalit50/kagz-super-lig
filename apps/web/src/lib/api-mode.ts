export type ApiMode = "mock" | "real";

/** `VITE_API_MODE=real` ise gerçek sunucu, değilse MSW sahte API'si. */
export const API_MODE: ApiMode = import.meta.env.VITE_API_MODE === "real" ? "real" : "mock";
