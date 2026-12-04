import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { clubs, playersByClub } from "@/mocks/data";
import { PlayerCardSvg, ShareCardButton, cardFileName } from "./PlayerShareCard";

const svgImage = vi.hoisted(() => ({
  svgToPngBlob: vi.fn(async () => new Blob(["png"], { type: "image/png" })),
  downloadBlob: vi.fn(),
  imageAsDataUrl: vi.fn(async () => "data:image/png;base64,AAAA"),
}));
vi.mock("@/lib/svg-image", () => svgImage);

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const club = clubs[0]!;
const player = playersByClub.get(club.id)!.find((p) => p.position !== "GK")!;

describe("paylaşılabilir oyuncu kartı", () => {
  it("MY, mevki, ad, kulüp ve altıgen değerleri kartta; stiller öznitelik olarak", () => {
    const { container } = render(<PlayerCardSvg player={player} club={club} />);
    const svg = screen.getByRole("img");
    expect(svg.getAttribute("aria-label")).toContain(`MY ${player.currentAbility}`);
    expect(svg.getAttribute("xmlns")).toBe("http://www.w3.org/2000/svg");
    expect(container.textContent).toContain(player.lastName.toLocaleUpperCase("tr"));
    expect(container.textContent).toContain(club.name);
    expect(container.textContent).toContain("Dribling");
    // PNG'ye çevrilirken CSS yok: kartta Tailwind sınıfı kullanılmaz.
    expect(container.querySelectorAll("svg [class]")).toHaveLength(0);
  });

  it("görsel armayı data adresiyle çizer, serbest oyuncuda kulüp yok", () => {
    const withImage = { ...club, crest: { kind: "image" as const, url: "/crest.png" } };
    const { container } = render(
      <PlayerCardSvg player={player} club={withImage} crestImage="data:image/png;base64,AAAA" />,
    );
    expect(container.querySelector("image")?.getAttribute("href")).toMatch(/^data:/);
    cleanup();
    render(<PlayerCardSvg player={player} club={null} />);
    expect(screen.getByText(/Serbest oyuncu/)).toBeInTheDocument();
  });

  it("dosya adı Türkçe harfleri sadeleştirir", () => {
    expect(cardFileName({ firstName: "Işıl", lastName: "Güçlü Öztürk" })).toBe(
      "kagz-isil-guclu-ozturk.png",
    );
  });

  it("pencere açılır, İndir PNG oluşturup indirir, Escape kapatır", async () => {
    render(<ShareCardButton player={player} club={club} />);
    fireEvent.click(screen.getByRole("button", { name: "Kart" }));
    expect(screen.getByRole("dialog", { name: "Oyuncu kartı" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "İndir" }));
    await waitFor(() => expect(svgImage.downloadBlob).toHaveBeenCalledTimes(1));
    expect(svgImage.downloadBlob.mock.calls[0]![1]).toBe(cardFileName(player));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
