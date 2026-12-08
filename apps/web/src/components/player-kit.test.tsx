import { defaultClubKits } from "@kagz/shared";
import { fireEvent, render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PlayerKit } from "./Kit";

const kit = defaultClubKits({
  primaryColor: "#1e3a8a",
  secondaryColor: "#facc15",
  kitPattern: "plain",
}).home;

describe("sahadaki oyuncu forması", () => {
  it("görsel yoksa şablon çizilir, göğüste numara", () => {
    const { container } = render(<PlayerKit kit={kit} number={7} />);
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("path")).not.toBeNull();
    expect(container.textContent).toBe("7");
  });

  it("ön yüz görseli varsa o görünür, numara üstüne basılır; arka yüz kullanılmaz", () => {
    const { container } = render(
      <PlayerKit kit={{ ...kit, imageUrl: "/front.png", backImageUrl: "/back.png" }} number={10} />,
    );
    const img = container.querySelector("img")!;
    expect(img).toHaveAttribute("src", "/front.png");
    expect(img).toHaveAttribute("alt", "");
    expect(img).toHaveAttribute("draggable", "false");
    expect(container.querySelector("text")).toHaveAttribute("fill", kit.numberColor);
    expect(container.textContent).toBe("10");
    // Şablon gövdesi çizilmez.
    expect(container.querySelector("path")).toBeNull();
  });

  it("yalnızca arka yüz yüklendiyse şablon çizilir", () => {
    const { container } = render(<PlayerKit kit={{ ...kit, backImageUrl: "/back.png" }} />);
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("path")).not.toBeNull();
  });

  it("görsel açılamazsa şablona döner", () => {
    const { container } = render(<PlayerKit kit={{ ...kit, imageUrl: "/gone.png" }} number={4} />);
    fireEvent.error(container.querySelector("img")!);
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("path")).not.toBeNull();
    expect(container.textContent).toBe("4");
  });
});
