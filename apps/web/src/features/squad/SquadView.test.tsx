import { PlayerPublicSchema } from "@kagz/shared";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { playersByClub } from "@/mocks/data";
import { SquadView } from "./SquadView";

describe("SquadView", () => {
  const players = playersByClub.get("club-1")!;

  it("mock oyuncular shared şemasına uyar", () => {
    expect(players).toHaveLength(20);
    for (const p of players) PlayerPublicSchema.parse(p);
  });

  it("mobil kart listesi ve masaüstü tablosunu oluşturur", () => {
    render(<SquadView players={players} />);
    const cards = screen.getByTestId("squad-cards");
    expect(within(cards).getAllByRole("article")).toHaveLength(20);
    const table = screen.getByTestId("squad-table");
    // Başlık + 20 satır
    expect(within(table).getAllByRole("row")).toHaveLength(21);
  });

  it("potansiyeli yalnızca aralık olarak gösterir", () => {
    const p = players[0]!;
    render(<SquadView players={[p]} />);
    expect(
      screen.getAllByText(`${p.potentialRange.min}–${p.potentialRange.max}`).length,
    ).toBeGreaterThan(0);
  });

  it("boş kadroda bilgi verir", () => {
    render(<SquadView players={[]} />);
    expect(screen.getByText("Kadroda oyuncu yok.")).toBeInTheDocument();
  });
});
