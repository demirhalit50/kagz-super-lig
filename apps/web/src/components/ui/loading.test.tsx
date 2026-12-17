import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { LoadingList, type LoadingKind } from "./loading";

afterEach(cleanup);

const KINDS: LoadingKind[] = ["card", "player", "table", "fixture", "pitch", "profile"];

describe("yükleme iskeleti", () => {
  it.each(KINDS)("%s biçimi yükleniyor diye duyurulur", (kind) => {
    render(<LoadingList rows={3} kind={kind} />);
    const box = screen.getByLabelText("Yükleniyor");
    expect(box).toHaveAttribute("aria-busy", "true");
    expect(box.querySelectorAll("div").length).toBeGreaterThan(3);
  });

  it("tablo biçimi tek kartta istenen kadar satır çizer", () => {
    render(<LoadingList rows={8} kind="table" />);
    const card = screen.getByLabelText("Yükleniyor").firstElementChild!;
    expect(card.children).toHaveLength(8);
  });

  it("oyuncu biçimi kadro kartı kadar yer tutar (veri gelince sayfa zıplamaz)", () => {
    render(<LoadingList rows={2} kind="player" />);
    const rows = [...screen.getByLabelText("Yükleniyor").children];
    expect(rows).toHaveLength(2);
    for (const r of rows) expect(r).toHaveClass("min-h-20");
  });
});
