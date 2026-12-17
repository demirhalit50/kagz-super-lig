import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { HowItWorks } from "./HowItWorks";

describe("Nasıl çalışır satırı", () => {
  afterEach(cleanup);

  it("kapalı gelir; başlık dokunulacak satırdır, açıklama içindedir", () => {
    render(
      <HowItWorks>
        <p>Değişiklik ertesi sabah geçerli olur.</p>
      </HowItWorks>,
    );
    const summary = screen.getByText("Nasıl çalışır?").closest("summary")!;
    const details = summary.closest("details")!;
    expect(details.open).toBe(false);
    expect(summary.className).toContain("min-h-11");
    expect(details).toContainElement(screen.getByText("Değişiklik ertesi sabah geçerli olur."));
  });

  it("başlık değiştirilebilir", () => {
    render(
      <HowItWorks title="Dolgu rozetli gençler ne demek?">
        <p>Kadroyu tamamlar.</p>
      </HowItWorks>,
    );
    expect(screen.getByText("Dolgu rozetli gençler ne demek?")).toBeInTheDocument();
    expect(screen.queryByText("Nasıl çalışır?")).toBeNull();
  });
});
