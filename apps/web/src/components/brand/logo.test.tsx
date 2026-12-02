import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AuthLayout } from "@/features/auth/AuthLayout";
import { Emblem, LogoHorizontal } from "./Logo";

describe("logo", () => {
  it("giriş ekranı başlığı ekran okuyucuya KAGZ Süper Lig olarak okunur", () => {
    render(<AuthLayout subtitle="Giriş">form</AuthLayout>);
    expect(screen.getByRole("heading", { level: 1, name: "KAGZ Süper Lig" })).toBeInTheDocument();
  });

  it("yazıda Türkçe harfler doğru; amblem süs olarak gizli", () => {
    const { container } = render(<LogoHorizontal />);
    expect(container).toHaveTextContent("KAGZ SÜPER LİG");
    expect(container.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
  });

  it("başlık verilen amblem resim olarak okunur", () => {
    render(<Emblem title="KAGZ amblemi" />);
    expect(screen.getByRole("img", { name: "KAGZ amblemi" })).toBeInTheDocument();
  });
});
