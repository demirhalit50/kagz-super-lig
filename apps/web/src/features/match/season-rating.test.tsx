import type { FixtureStatus } from "@kagz/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, renderHook, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";
import { PlayerCard } from "@/features/squad/PlayerCard";
import { SquadTable } from "@/features/squad/SquadTable";
import { fixtures, matchDetail, mockUser, playersByClub } from "@/mocks/data";
import { useFullTime } from "./full-time";
import { MatchReport } from "./MatchReport";
import { SeasonRatingLine } from "./RatingBadge";

afterEach(cleanup);

const squad = () => playersByClub.get(mockUser.clubId!)!;

describe("sezon puan ortalaması", () => {
  it("kadro tablosunda Puan sütunu; puanı olmayan oyuncuda tire", () => {
    const rated = squad().find((p) => p.seasonRating)!;
    const unrated = squad().find((p) => !p.seasonRating)!;
    render(
      <MemoryRouter>
        <SquadTable players={[rated, unrated]} />
      </MemoryRouter>,
    );
    expect(screen.getByRole("columnheader", { name: "Puan" })).toBeInTheDocument();
    const { average, matches } = rated.seasonRating!;
    expect(
      screen.getByLabelText(`Sezon puanı ${average.toFixed(1)}, ${matches} maç`),
    ).toHaveTextContent(average.toFixed(1));
    expect(screen.getByLabelText("Bu sezon puan yok")).toBeInTheDocument();
  });

  it("mobil kart ve profil satırı", () => {
    const rated = squad().find((p) => p.seasonRating)!;
    const { average, matches } = rated.seasonRating!;
    render(
      <MemoryRouter>
        <PlayerCard player={rated} />
        <SeasonRatingLine rating={rated.seasonRating} />
      </MemoryRouter>,
    );
    expect(
      screen.getAllByLabelText(`Sezon puanı ${average.toFixed(1)}, ${matches} maç`),
    ).toHaveLength(2);
    expect(screen.getByText(/Bu sezon puan ortalaması/)).toBeInTheDocument();
    expect(screen.getByText(`${matches} maç`)).toBeInTheDocument();
  });

  it("puanı yoksa profil satırı çıkmaz", () => {
    const { container } = render(<SeasonRatingLine rating={undefined} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("canlı maç sonu", () => {
  it("yalnızca bu sayfada canlı görülen maç oynanınca maç sonu sayılır", () => {
    const { result, rerender } = renderHook(
      ({ id, status }: { id: string; status: FixtureStatus | undefined }) =>
        useFullTime(id, status),
      { initialProps: { id: "f1", status: "played" as FixtureStatus | undefined } },
    );
    // Sonradan açılan oynanmış maç: maç sonu değil.
    expect(result.current).toBe(false);
    rerender({ id: "f2", status: "live" });
    expect(result.current).toBe(false);
    rerender({ id: "f2", status: undefined });
    expect(result.current).toBe(false);
    rerender({ id: "f2", status: "played" });
    expect(result.current).toBe(true);
    // Başka maça geçince sıfırlanır.
    rerender({ id: "f3", status: "played" });
    expect(result.current).toBe(false);
  });

  it("maç sonunda puanlar ve maçın oyuncusu skorun hemen altında", () => {
    const match = matchDetail(fixtures.find((f) => f.status === "played")!);
    const order = (ratingsFirst: boolean) => {
      render(
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter>
            <MatchReport match={match} homeName="Ev" awayName="Dep" ratingsFirst={ratingsFirst} />
          </MemoryRouter>
        </QueryClientProvider>,
      );
      const motm = screen.getByText("Maçın oyuncusu");
      const after = (el: HTMLElement) =>
        !!(motm.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING);
      // Puanlar her zaman istatistiklerden önce (kullanıcı isteği, 2026-12-17); maç sonunda
      // önemli anlardan da önce, skorun hemen altında.
      expect(after(screen.getByText("İsabetli şut"))).toBe(true);
      const before = after(screen.getByRole("heading", { name: "Önemli anlar" }));
      cleanup();
      return before;
    };
    expect(order(true)).toBe(true);
    expect(order(false)).toBe(false);
  });
});
