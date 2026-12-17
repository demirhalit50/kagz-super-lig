import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { celebrate, dismissCelebration } from "@/lib/celebrate";
import { CelebrationLayer } from "./celebration";

afterEach(() => {
  act(() => dismissCelebration());
  cleanup();
});

describe("kutlama katmanı", () => {
  it("başlığı ve açıklamayı gösterir; karta dokununca kapanır", () => {
    render(<CelebrationLayer />);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    act(() => void celebrate({ title: "Transfer tamam!", subtitle: "Ali Veli artık kadronda." }));
    expect(screen.getByRole("status")).toHaveTextContent("Transfer tamam!");
    expect(screen.getByRole("status")).toHaveTextContent("Ali Veli artık kadronda.");
    fireEvent.click(screen.getByRole("button"));
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("konfeti süs olarak işaretlidir ve dokunmaları engellemez", () => {
    const { container } = render(<CelebrationLayer />);
    act(() => void celebrate({ title: "Oyuncun gelişti!", size: "small" }));
    const layer = container.firstElementChild!;
    expect(layer).toHaveClass("pointer-events-none");
    const confetti = layer.querySelector("[aria-hidden='true']")!;
    expect(confetti.querySelectorAll(".confetti").length).toBeGreaterThan(0);
  });
});
