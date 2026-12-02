import { ApiRequestError } from "@kagz/shared";
import { describe, expect, it } from "vitest";
import { shouldRetryQuery } from "./query-retry";

const apiError = (status: number) => new ApiRequestError(status, "x", "x");

describe("shouldRetryQuery", () => {
  it("4xx hatalarını tekrar denemez", () => {
    expect(shouldRetryQuery(0, apiError(404))).toBe(false);
    expect(shouldRetryQuery(0, apiError(403))).toBe(false);
  });
  it("ağ ve 5xx hatalarını bir kez tekrar dener", () => {
    expect(shouldRetryQuery(0, apiError(503))).toBe(true);
    expect(shouldRetryQuery(0, new TypeError("Failed to fetch"))).toBe(true);
    expect(shouldRetryQuery(1, apiError(503))).toBe(false);
  });
});
