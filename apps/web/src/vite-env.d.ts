/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** "mock": MSW sahte API, "real": gerçek sunucu (Vite /api proxy'si üzerinden). */
  readonly VITE_API_MODE?: "mock" | "real";
  readonly VITE_API_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
