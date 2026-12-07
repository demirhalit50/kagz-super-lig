import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import guideMarkdown from "@/content/kullanim-kilavuzu.md?raw";
import { parseInline, parseMarkdown, slugify, splitSections } from "./guide-markdown";
import { GUIDE_FILE_NAME, UserGuide } from "./UserGuide";

afterEach(cleanup);

describe("kılavuz çözümleyici", () => {
  it("başlık, liste (iç içe), tablo, alıntı ve paragrafı ayırır", () => {
    const blocks = parseMarkdown(
      [
        "## Bölüm",
        "",
        "> not satırı",
        "",
        "- bir",
        "  - iç",
        "- iki",
        "",
        "| A | B |",
        "| - | - |",
        "| 1 | 2 |",
        "",
        "düz yazı",
        "devamı",
      ].join("\n"),
    );
    expect(blocks.map((b) => b.kind)).toEqual(["heading", "quote", "list", "table", "paragraph"]);
    const list = blocks[2];
    expect(list?.kind === "list" && list.items.map((i) => i.text)).toEqual(["bir", "iki"]);
    expect(list?.kind === "list" && list.items[0]!.children[0]?.kind).toBe("list");
    expect(blocks[3]).toEqual({ kind: "table", head: ["A", "B"], rows: [["1", "2"]] });
    expect(blocks[4]).toEqual({ kind: "paragraph", text: "düz yazı devamı" });
  });

  it("satır içi kalın, eğik ve kod; kelime içindeki alt çizgi eğik sayılmaz", () => {
    expect(parseInline("a **b** _c_ `d` e_f_g")).toEqual([
      { kind: "text", text: "a " },
      { kind: "bold", text: "b" },
      { kind: "text", text: " " },
      { kind: "italic", text: "c" },
      { kind: "text", text: " " },
      { kind: "code", text: "d" },
      { kind: "text", text: " e_f_g" },
    ]);
  });

  it("kılavuzun bütün bölümleri çıkar ve bağlantı kimlikleri tekildir", () => {
    const { intro, sections } = splitSections(parseMarkdown(guideMarkdown));
    expect(intro.length).toBeGreaterThan(0);
    expect(sections.length).toBeGreaterThanOrEqual(20);
    expect(new Set(sections.map((s) => s.id)).size).toBe(sections.length);
    expect(slugify("6. Taktik (menü: **Taktik**)")).toBe("6-taktik-menu-taktik");
  });
});

describe("kullanım kılavuzu ekranı", () => {
  it("arama eşleşen bölümleri süzer ve açar", () => {
    render(<UserGuide />);
    expect(screen.getByRole("heading", { name: "Kullanım kılavuzu" })).toBeTruthy();
    const all = document.querySelectorAll("details").length;
    fireEvent.change(screen.getByLabelText("Kılavuzda ara"), { target: { value: "sakatlık" } });
    const open = [...document.querySelectorAll("details")];
    expect(open.length).toBeGreaterThan(0);
    expect(open.length).toBeLessThan(all);
    expect(open.every((d) => d.open)).toBe(true);
    fireEvent.change(screen.getByLabelText("Kılavuzda ara"), { target: { value: "zzqqxx" } });
    expect(screen.getByText(/için bir şey bulunamadı/)).toBeTruthy();
  });

  it("kılavuz .md dosyası olarak indirilir", () => {
    const createObjectURL = vi.fn(() => "blob:kilavuz");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL, revokeObjectURL }));
    const clicked: string[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicked.push(this.download);
    });
    render(<UserGuide />);
    fireEvent.click(screen.getByRole("button", { name: /Kılavuzu indir/ }));
    expect(clicked).toEqual([GUIDE_FILE_NAME]);
    expect(createObjectURL).toHaveBeenCalledOnce();
    click.mockRestore();
    vi.unstubAllGlobals();
  });
});
