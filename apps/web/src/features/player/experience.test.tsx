import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, it, expect, vi } from "vitest";
import { clubs, fixtures, playersByClub } from "@/mocks/data";
import { LastResult } from "@/features/home/LastResult";
import { Countdown } from "@/features/home/HomeHub";
import { RecentRatings, recentGames } from "./RecentRatings";
import { AttributeRadar } from "./AttributeRadar";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
const club = clubs[0]!;
const player = playersByClub.get(club.id)!.find((p) => p.position === "ST")!;
const matches = Array.from({ length: 7 }, (_, i) => ({
  ...fixtures[0]!,
  id: "m" + i,
  homeClubId: clubs[1]!.id,
  awayClubId: club.id,
  status: "played" as const,
  scheduledAt: new Date(i * 86400000).toISOString(),
  score: { home: 1, away: 2 },
}));
const latest = matches[6]!;
function cache() {
  const qc = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  });
  qc.setQueryData(["fixtures", { clubId: club.id }], matches);
  for (const f of matches) {
    qc.setQueryData(["match", f.id], {
      fixture: f,
      ratings: { home: [], away: f.id === "m2" ? [] : [{ playerId: player.id, rating: 7.9 }] },
      events: [],
      lineups: { home: [], away: [{ playerId: player.id, name: "Alper Oral" }] },
      playerOfTheMatchId: player.id,
    });
  }
  return qc;
}
it("oynanmamış, hükmen ya da ilgisiz maçları almaz, son beşini tarihe göre dizer", () => {
  expect(
    recentGames(
      [...matches].reverse().concat([
        { ...latest, id: "no", forfeit: true },
        { ...latest, id: "other", awayClubId: "another" },
      ]),
      club.id,
    ).map((f) => f.id),
  ).toEqual(["m2", "m3", "m4", "m5", "m6"]);
  expect(recentGames([{ ...latest, status: "live" }], club.id)).toHaveLength(0);
});
it("grafik açılınca deplasman puanları görünür, puansız maç sıfır sayılmaz", () => {
  render(
    <QueryClientProvider client={cache()}>
      <MemoryRouter>
        <RecentRatings clubId={club.id} playerId={player.id} clubs={clubs} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  expect(screen.queryByRole("link")).toBeNull();
  fireEvent.click(screen.getByRole("button"));
  expect(screen.getAllByRole("link", { name: /7\.9/ })).toHaveLength(4);
  expect(screen.getByRole("link", { name: /Puan yok/ })).toHaveAttribute("href", "/matches/m2");
});
it("özet yalnızca seçilen kulübün biten son maçını açar", () => {
  render(
    <QueryClientProvider client={cache()}>
      <MemoryRouter>
        <LastResult
          fixtures={[
            ...matches,
            { ...latest, status: "live", id: "now", scheduledAt: new Date().toISOString() },
          ]}
          clubId={club.id}
          clubs={new Map(clubs.map((c) => [c.id, c]))}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  expect(screen.queryByText(/Alper Oral/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /Son maç/ }));
  expect(screen.getByText(/Alper Oral/)).toBeVisible();
  expect(screen.getByRole("link")).toHaveAttribute("href", "/matches/m6");
});
it("son saat görünümü saniyesinde devreye girer", () => {
  vi.useFakeTimers();
  const { container } = render(<Countdown at={new Date(Date.now() + 3601000).toISOString()} />);
  expect(container.querySelector(".kickoff-hour")).toBeNull();
  act(() => vi.advanceTimersByTime(1000));
  expect(container.querySelector(".kickoff-hour")).toBeVisible();
});
it("forvetin mevki radarından genel görünüme geçilir", () => {
  render(<AttributeRadar player={player} positional />);
  expect(screen.getByRole("img")).toHaveAccessibleName(/Mevki özellikleri.*Kafa.*Şut/);
  fireEvent.click(screen.getByRole("button", { name: "Genel" }));
  expect(screen.getByRole("img")).toHaveAccessibleName(/Özellik altıgeni.*Hız/);
});
