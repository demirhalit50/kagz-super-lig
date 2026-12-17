import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { INTRO_DURATION_MS, INTRO_RETURN_MS, INTRO_TEXT, IntroSplash } from "./IntroSplash";

describe("açılış ekranı", () => {
  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("ilk açılışta Hemu Bira Presents yazar ve süre dolunca kapanır", () => {
    render(<IntroSplash />);
    expect(screen.getByRole("dialog", { name: INTRO_TEXT })).toHaveTextContent(INTRO_TEXT);
    act(() => vi.advanceTimersByTime(INTRO_DURATION_MS));
    // Kaybolurken dokunmaları engellemez, kısa geçişten sonra tamamen kalkar.
    expect(screen.getByRole("dialog")).toHaveClass("pointer-events-none");
    act(() => vi.advanceTimersByTime(400));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("bu cihazda daha önce görüldüyse yeni sekmede kısa kalır", () => {
    render(<IntroSplash />).unmount();
    // Yeni sekme: sekme kaydı yok, cihaz kaydı duruyor.
    sessionStorage.clear();
    const second = render(<IntroSplash />);
    expect(screen.getByRole("dialog", { name: INTRO_TEXT })).not.toHaveClass("pointer-events-none");
    act(() => vi.advanceTimersByTime(INTRO_RETURN_MS));
    expect(screen.getByRole("dialog")).toHaveClass("pointer-events-none");
    second.unmount();
  });

  it("ilk açılışta kısa süre dolunca hâlâ görünür", () => {
    const view = render(<IntroSplash />);
    act(() => vi.advanceTimersByTime(INTRO_RETURN_MS));
    expect(screen.getByRole("dialog")).not.toHaveClass("pointer-events-none");
    view.unmount();
  });

  it("dokununca hemen geçilir", () => {
    render(<IntroSplash />);
    fireEvent.click(screen.getByRole("dialog"));
    expect(screen.getByRole("dialog")).toHaveClass("pointer-events-none");
    act(() => vi.advanceTimersByTime(400));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("aynı sekmede ikinci kez gösterilmez", () => {
    const first = render(<IntroSplash />);
    first.unmount();
    render(<IntroSplash />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
