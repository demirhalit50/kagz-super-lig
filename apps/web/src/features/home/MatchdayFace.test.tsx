import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, act } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { MemoryRouter } from "react-router";
import { clubs, fixtures, playersByClub } from "@/mocks/data";
import { SquadPortrait } from "@/features/squad/SquadPortrait";
import { MatchdayFace } from "./MatchdayFace";

afterEach(cleanup);
const f = { ...fixtures[0]!, status: "live" as const, score: { home: 7, away: 8 } };
const id = f.id;
const byId = new Map(clubs.map((c) => [c.id, c]));
function setup() {
  const qc = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  });
  qc.setQueryData(["trolls-active"], []);
  function update(home: number, away: number, fixtureId = id) {
    qc.setQueryData(["live-round", id], {
      matches: [
        { ...f, fixtureId, phase: "live", clock: { minute: 45, added: 2 }, score: { home, away } },
      ],
    });
  }
  function view() {
    return render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <MatchdayFace fixture={f} clubs={byId} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
  }
  return { update, view };
}
it("yalnızca izlenen maçın açılmış skorunu ve uzatma dakikasını gösterir", async () => {
  const { update, view } = setup();
  update(3, 3, "other");
  view();
  expect(screen.getByText("Skor bekleniyor")).toBeVisible();
  expect(screen.queryByText("7 – 8")).toBeNull();
  act(() => update(1, 1));
  expect(await screen.findByText("1 – 1")).toBeVisible();
  expect(screen.getByText("45+2'")).toBeVisible();
  expect(screen.getByRole("link")).toHaveAttribute("href", "/matches/" + id);
});
it("ilk skor, düzeltme ve toplu güncellemede parlama yok, tek golü doğru tarafta gösterir", async () => {
  const { update, view } = setup();
  update(1, 1);
  const { container } = view();
  const light = () => container.querySelector(".fixture-goal");
  expect(light()).toBeNull();
  act(() => update(2, 1));
  await screen.findByText("2 – 1");
  expect(light()).toHaveClass("fixture-goal-home");
  act(() => update(2, 2));
  await screen.findByText("2 – 2");
  expect(light()).toHaveClass("fixture-goal-away");
  act(() => update(2, 1));
  await screen.findByText("2 – 1");
  expect(light()).toBeNull();
  act(() => update(4, 1));
  await screen.findByText("4 – 1");
  expect(light()).toBeNull();
});
it("yıldız işareti yalnızca en yüksek MY bandında görünür", () => {
  const player = playersByClub.get(clubs[0]!.id)![0]!;
  const portrait = (currentAbility: number) => (
    <SquadPortrait player={{ ...player, currentAbility }} />
  );
  const { rerender } = render(portrait(79));
  expect(screen.queryByLabelText("Yıldız oyuncu")).toBeNull();
  rerender(portrait(80));
  expect(screen.getByLabelText("Yıldız oyuncu")).toBeVisible();
});
