import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConfirmSheet, Sheet, SHEET_CLOSE_DISTANCE } from "./sheet";

/** jsdom'un işaretçi olayı konum taşımaz; aynı adla fare olayı gönderilir. */
function pointer(target: Element, type: string, clientY: number) {
  fireEvent(target, new MouseEvent(type, { bubbles: true, cancelable: true, clientY, button: 0 }));
}

/** Başlık şeridini aşağı sürükler. */
function dragHeader(by: number) {
  const header = screen.getByRole("heading", { name: "Deneme" }).closest("div")!.parentElement!;
  pointer(header, "pointerdown", 100);
  pointer(header, "pointermove", 100 + by);
  pointer(header, "pointerup", 100 + by);
}

describe("alttan açılan pencere", () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("aşağı yeterince çekilince kapanır; az çekilince yerine döner", () => {
    vi.useFakeTimers();
    const onClose = vi.fn();
    render(
      <Sheet title="Deneme" onClose={onClose}>
        <p>İçerik</p>
      </Sheet>,
    );
    const panel = screen.getByRole("dialog", { name: "Deneme" });

    dragHeader(SHEET_CLOSE_DISTANCE - 30);
    vi.runAllTimers();
    expect(onClose).not.toHaveBeenCalled();
    expect(panel.style.translate).toBe("0 0");

    dragHeader(SHEET_CLOSE_DISTANCE + 30);
    expect(panel.style.translate).toBe("0 100%");
    vi.runAllTimers();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("Kapat düğmesinden başlayan dokunuş sürükleme sayılmaz", () => {
    vi.useFakeTimers();
    const onClose = vi.fn();
    render(
      <Sheet title="Deneme" onClose={onClose}>
        <p>İçerik</p>
      </Sheet>,
    );
    const close = screen.getByRole("button", { name: "Kapat" });
    pointer(close, "pointerdown", 100);
    pointer(close, "pointermove", 400);
    pointer(close, "pointerup", 400);
    vi.runAllTimers();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("onay penceresi: Vazgeç kapatır, onay düğmesi işlemi çağırır", () => {
    const onClose = vi.fn();
    const onConfirm = vi.fn();
    render(
      <ConfirmSheet
        title="Silinsin mi?"
        description="Geri alınamaz."
        confirmLabel="Sil"
        danger
        onClose={onClose}
        onConfirm={onConfirm}
      />,
    );
    const dialog = screen.getByRole("dialog", { name: "Silinsin mi?" });
    expect(dialog).toHaveTextContent("Geri alınamaz.");
    fireEvent.click(screen.getByRole("button", { name: "Vazgeç" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Sil" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
