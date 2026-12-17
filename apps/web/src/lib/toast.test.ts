import { renderHook } from "@testing-library/react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dismissToast, resetToasts, successMessage, toast, TOAST_MS, useToasts } from "./toast";

describe("bildirim şeridi deposu", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetToasts();
  });
  afterEach(() => {
    resetToasts();
    vi.useRealTimers();
  });

  it("mesaj eklenir, süresi dolunca kalkar", () => {
    const { result } = renderHook(() => useToasts());
    act(() => void toast("Teklifin verildi"));
    expect(result.current.map((t) => t.message)).toEqual(["Teklifin verildi"]);
    expect(result.current[0]!.tone).toBe("success");
    act(() => vi.advanceTimersByTime(TOAST_MS.success));
    expect(result.current).toEqual([]);
  });

  it("aynı mesaj üst üste gelince tek satır kalır", () => {
    const { result } = renderHook(() => useToasts());
    act(() => {
      toast("Kaydedildi");
      toast("Kaydedildi");
    });
    expect(result.current).toHaveLength(1);
  });

  it("en çok üç satır görünür; eskisi düşer", () => {
    const { result } = renderHook(() => useToasts());
    act(() => {
      for (const m of ["bir", "iki", "üç", "dört"]) toast(m);
    });
    expect(result.current.map((t) => t.message)).toEqual(["iki", "üç", "dört"]);
  });

  it("hata daha uzun kalır ve elle kapatılabilir", () => {
    const { result } = renderHook(() => useToasts());
    let id = 0;
    act(() => {
      id = toast("Olmadı", "error");
    });
    act(() => vi.advanceTimersByTime(TOAST_MS.success));
    expect(result.current).toHaveLength(1);
    act(() => dismissToast(id));
    expect(result.current).toEqual([]);
  });
});

describe("işlem mesajı (meta.success)", () => {
  it("yazı ya da fonksiyon olabilir; yoksa mesaj çıkmaz", () => {
    expect(successMessage(undefined, null, null)).toBeNull();
    expect(successMessage({}, null, null)).toBeNull();
    expect(successMessage({ success: "Tamam" }, null, null)).toBe("Tamam");
    const byAction = { success: (_d: unknown, v: unknown) => (v === "accept" ? "Kabul" : null) };
    expect(successMessage(byAction, null, "accept")).toBe("Kabul");
    expect(successMessage(byAction, null, "reject")).toBeNull();
  });
});
