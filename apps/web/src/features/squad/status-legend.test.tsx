import type { PlayerCondition } from "@kagz/shared";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { PlayerStatus } from "./PlayerStatus";
import { StatusLegend } from "./StatusLegend";

afterEach(cleanup);

const status: PlayerCondition = {
  playerId: "p1",
  form: -1,
  condition: 78,
  morale: { level: 1, effect: 0.25, reasons: [] },
} as PlayerCondition;

describe("form, moral ve kondisyon açıklaması", () => {
  it("simgelerin anlamı ve formun etkisi yazılıdır (dokunmadan önce de DOM'da)", () => {
    render(<StatusLegend />);
    expect(screen.getByText("Form, moral ve kondisyon simgeleri")).toBeInTheDocument();
    const forms = within(screen.getByRole("list", { name: "Form simgeleri", hidden: true }));
    expect(forms.getAllByRole("listitem", { hidden: true })).toHaveLength(5);
    expect(forms.getByText("Çok iyi")).toBeInTheDocument();
    expect(forms.getByText("(−0,5)")).toBeInTheDocument();
    const morale = within(screen.getByRole("list", { name: "Moral simgeleri", hidden: true }));
    expect(morale.getByText("Çok düşük")).toBeInTheDocument();
    expect(screen.getByText(/%85 altı sarı görünür/)).toBeInTheDocument();
  });

  it("kadro kartında simgelerin önünde adı yazar; ekran okuyucu adı bir kez duyar", () => {
    const { container } = render(<PlayerStatus status={status} labels />);
    for (const name of ["Form", "Moral", "Kond."]) {
      expect(screen.getByText(name)).toHaveAttribute("aria-hidden", "true");
    }
    expect(screen.getByLabelText("Form: Kötü")).toHaveTextContent("▼");
    expect(screen.getByLabelText("Moral: Yüksek")).toBeInTheDocument();
    expect(screen.getByLabelText("Kondisyon %78")).toBeInTheDocument();
    expect(container).toHaveTextContent("%78");
  });

  it("etiketsiz hâli (dar satırlar) yalnızca simgeleri gösterir", () => {
    render(<PlayerStatus status={status} />);
    expect(screen.queryByText("Form")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Form: Kötü")).toBeInTheDocument();
  });
});
