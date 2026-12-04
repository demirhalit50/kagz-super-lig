import { act, render, screen } from "@testing-library/react";
import { MemoryRouter, useNavigate } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { ChangeHighlight } from "@/components/ui/change-highlight";
import { PageTransition } from "./PageTransition";

describe("değişen değer vurgusu", () => {
  it("ilk görünüşte vurgu yok; değer değişince vurgu ve öğe yenilenir", () => {
    const { rerender } = render(<ChangeHighlight value={0}>0</ChangeHighlight>);
    const first = screen.getByText("0");
    expect(first).not.toHaveClass("value-pop");

    rerender(<ChangeHighlight value={1}>1</ChangeHighlight>);
    const second = screen.getByText("1");
    expect(second).toHaveClass("value-pop");

    // Aynı değerle yeniden çizim vurguyu baştan başlatmaz (öğe aynı kalır).
    rerender(<ChangeHighlight value={1}>1</ChangeHighlight>);
    expect(screen.getByText("1")).toBe(second);

    rerender(
      <ChangeHighlight value={2} effect="flash">
        2
      </ChangeHighlight>,
    );
    expect(screen.getByText("2")).toHaveClass("value-flash");
  });
});

describe("sayfa geçişi", () => {
  let go: (to: string | number) => void = () => {};
  function Nav() {
    const navigate = useNavigate();
    go = (to) => (typeof to === "number" ? navigate(to) : navigate(to));
    return null;
  }

  it("yeni sayfada başa kaydırır ve saydamdan belirir; geri gelince kaydırmaz", () => {
    const scrollTo = vi.spyOn(window, "scrollTo");
    const animate = vi.fn();
    Object.defineProperty(HTMLElement.prototype, "animate", { value: animate, configurable: true });
    try {
      render(
        <MemoryRouter initialEntries={["/"]}>
          <Nav />
          <PageTransition>
            <p>içerik</p>
          </PageTransition>
        </MemoryRouter>,
      );
      expect(scrollTo).not.toHaveBeenCalled();
      expect(animate).not.toHaveBeenCalled();

      act(() => go("/club"));
      expect(scrollTo).toHaveBeenCalledTimes(1);
      expect(animate).toHaveBeenCalledTimes(1);
      expect(animate.mock.calls[0]?.[0]).toEqual([{ opacity: 0 }, { opacity: 1 }]);

      act(() => go(-1));
      expect(scrollTo).toHaveBeenCalledTimes(1);
      expect(animate).toHaveBeenCalledTimes(2);

      // Maç ekranının kendi sahnesi var: geçiş oynamaz.
      act(() => go("/matches/fx1"));
      expect(scrollTo).toHaveBeenCalledTimes(2);
      expect(animate).toHaveBeenCalledTimes(2);
    } finally {
      scrollTo.mockRestore();
      delete (HTMLElement.prototype as { animate?: unknown }).animate;
    }
  });
});
