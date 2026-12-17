import type { z } from "zod";
import { ApiErrorSchema } from "./common";
import { contract, type Contract, type Endpoint } from "./contract";

/** Boş şema: `{}` ya da zod 4'ün boş katı nesnesi (`Record<string, never>`). */
type IsEmpty<T> = [keyof T] extends [never] ? true : T extends Record<string, never> ? true : false;

/** Bir uç için istek argümanları: yalnızca dolu olan parçalar zorunludur. */
export type RequestArgs<E extends Endpoint> = (IsEmpty<z.input<E["params"]>> extends true
  ? { params?: undefined }
  : { params: z.input<E["params"]> }) &
  (IsEmpty<z.input<E["query"]>> extends true
    ? { query?: undefined }
    : { query?: z.input<E["query"]> }) &
  (IsEmpty<z.input<E["body"]>> extends true ? { body?: undefined } : { body: z.input<E["body"]> });

type ArgsTuple<E extends Endpoint> =
  IsEmpty<z.input<E["params"]>> extends true
    ? IsEmpty<z.input<E["body"]>> extends true
      ? [args?: RequestArgs<E>]
      : [args: RequestArgs<E>]
    : [args: RequestArgs<E>];

export type ApiClient = {
  [K in keyof Contract]: (
    ...args: ArgsTuple<Contract[K]>
  ) => Promise<z.output<Contract[K]["response"]>>;
};

export class ApiRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiRequestError";
  }
}

/** `/clubs/:clubId` + { clubId: "x" } → `/clubs/x` */
export function buildPath(path: string, params: Record<string, unknown> = {}): string {
  return path.replace(/:([A-Za-z0-9_]+)/g, (_, key: string) => {
    const value = params[key];
    if (value === undefined || value === null) throw new Error(`Eksik yol parametresi: ${key}`);
    return encodeURIComponent(String(value));
  });
}

export interface ApiClientOptions {
  /** Ör. "/api" ya da "http://localhost:3000/api" */
  baseUrl: string;
  fetch?: typeof fetch;
  /** Yanıtları şemayla doğrula (varsayılan: true). */
  validateResponses?: boolean;
}

/** Sözleşmeden tip güvenli bir fetch istemcisi üretir. Çerezler her istekte gönderilir. */
export function createApiClient(options: ApiClientOptions): ApiClient {
  const doFetch = options.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const validate = options.validateResponses ?? true;
  const base = options.baseUrl.replace(/\/$/, "");

  const call = async (
    ep: Endpoint,
    args: { params?: object; query?: object; body?: unknown } = {},
  ) => {
    let url = base + buildPath(ep.path, args.params as Record<string, unknown>);
    if (args.query) {
      const qs = new URLSearchParams();
      for (const [k, v] of Object.entries(args.query)) {
        if (v !== undefined && v !== null) qs.set(k, String(v));
      }
      const s = qs.toString();
      if (s) url += `?${s}`;
    }
    const hasBody = ep.method !== "GET" && args.body !== undefined;
    const res = await doFetch(url, {
      method: ep.method,
      credentials: "include",
      headers: hasBody ? { "content-type": "application/json" } : undefined,
      body: hasBody ? JSON.stringify(args.body) : undefined,
    });
    const text = await res.text();
    const json: unknown = text ? JSON.parse(text) : undefined;
    if (!res.ok) {
      const parsed = ApiErrorSchema.safeParse(json);
      if (parsed.success) {
        const e = parsed.data.error;
        throw new ApiRequestError(res.status, e.code, e.message, e.details);
      }
      throw new ApiRequestError(res.status, "http_error", `HTTP ${res.status}`);
    }
    return validate ? ep.response.parse(json) : json;
  };

  const client = {} as Record<string, unknown>;
  for (const [name, ep] of Object.entries(contract)) {
    client[name] = (args?: { params?: object; query?: object; body?: unknown }) =>
      call(ep as Endpoint, args);
  }
  return client as ApiClient;
}
