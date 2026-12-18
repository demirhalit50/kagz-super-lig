import { MatchBroadcastPreview } from "./MatchBroadcastPreview";
import { QueryClientProvider, QueryClient } from "@tanstack/react-query";
import { ReturnToMatch } from "@/features/match/ReturnToMatch";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Link } from "react-router";
import { describe, it, expect, afterEach } from "vitest";
import { fixtures, matchDetail } from "@/mocks/data";
import { priorRound } from "@/features/league/weekly-movement";
import { MatchResultCard } from "@/features/match/MatchResultCard";
import { kickoffDelay } from "@/hooks/queries";
import { PinnedLinks } from "./PinnedLinks";

afterEach(cleanup);
const sample = fixtures.find((f) => f.status === "played")!;
const links = ["Antrenman", "Haberler", "Finans", "Müze"].map((label) => ({
  label,
  to: "/" + label,
  icon: null,
}));
function renderLinks(userId: string) {
  return render(
    <MemoryRouter>
      <PinnedLinks links={links} userId={userId} />
    </MemoryRouter>,
  );
}
describe("Maç günü", () => {
  it("canlı kartı yeniler ve tamamlanan haftada yoklamayı bırakır", () => {
    const kickoff = Date.parse(sample.scheduledAt);
    expect(kickoffDelay([sample], kickoff)).toBe(false);
    expect(kickoffDelay([{ ...sample, status: "live" }], kickoff)).toBe(30000);
    expect(kickoffDelay([{ ...sample, status: "locked" }], kickoff - 2000)).toBe(3000);
  });
  it("üç sabitleme sınırı, kalıcılık ve kullanıcı ayrımı", () => {
    const first = renderLinks("one");
    fireEvent.click(screen.getByText("Kısayol sabitle"));
    for (const link of links.slice(0, 3)) fireEvent.click(screen.getByText(link.label));
    expect(screen.getByText("Müze")).toBeDisabled();
    fireEvent.click(screen.getByText("Kaydet"));
    first.unmount();
    const other = renderLinks("two");
    expect(screen.queryByRole("link")).toBeNull();
    other.unmount();
    renderLinks("one");
    expect(screen.getAllByRole("link")).toHaveLength(3);
    fireEvent.click(screen.getByText("Sabitleri düzenle"));
    fireEvent.click(screen.getByText("Haberler"));
    fireEvent.click(screen.getByText("Müze"));
    fireEvent.click(screen.getByText("Kaydet"));
    expect(screen.getByRole("link", { name: "Müze" })).toBeVisible();
  });
  it("yalnızca seçili lig ve sezonda sonucu olan haftaları karşılaştırır", () => {
    const table = { season: 1, division: "super" as const, rows: [] };
    const league = {
      ...sample,
      score: { home: 2, away: 1 },
      competition: "league" as const,
      division: "super" as const,
      season: 1,
      round: 1,
    };
    expect(priorRound(table, [league])).toBe(0);
    expect(
      priorRound(table, [
        league,
        { ...league, round: 3 },
        { ...league, round: 4, status: "live" },
        { ...league, round: 6, division: "first" },
        { ...league, round: 7, competition: "cup" },
        { ...league, round: 9, season: 2 },
      ]),
    ).toBe(2);
  });
  it("bitmemiş maçı paylaşmaz, sonuçta iki takım ve gerçek skoru gösterir", () => {
    const match = matchDetail(sample);
    const props = { homeName: "Ev", awayName: "Konuk" };
    const view = render(
      <MatchResultCard
        {...props}
        match={{ ...match, fixture: { ...match.fixture, status: "live" } }}
      />,
    );
    expect(screen.queryByRole("button")).toBeNull();
    view.rerender(<MatchResultCard {...props} match={match} />);
    fireEvent.click(screen.getByText("Sonuç görseli"));
    const dialog = within(screen.getByRole("dialog"));
    const score = match.fixture.score!;
    expect(dialog.getByRole("img")).toHaveAccessibleName(
      "Ev " + score.home + " – " + score.away + " Konuk",
    );
    expect(dialog.getByRole("button", { name: "İndir" })).toBeEnabled();
    fireEvent.click(dialog.getByRole("button", { name: "Kapat" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

it("izlenen maçtan ayrılınca skorla geri bağlanır, maç bitince şerit kalkar", async () => {
  const qc = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  });
  const fixture = { ...sample, status: "live" };
  const path = "/matches/" + sample.id;
  const roundKey = ["live-round", sample.id];
  const live = {
    fixtureId: sample.id,
    phase: "live",
    clock: { minute: 68 },
    score: { home: 2, away: 1 },
  };
  qc.setQueryData(["clubs"], []);
  qc.setQueryData(["match", sample.id], { fixture });
  qc.setQueryData(roundKey, { matches: [live] });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <ReturnToMatch />
        <Link to="/fixtures">Fikstür</Link>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  expect(screen.queryByText("Maça dön")).not.toBeInTheDocument();
  fireEvent.click(screen.getByText("Fikstür"));
  const link = await screen.findByRole("link", { name: /Maça dön/ });
  expect(link).toHaveAttribute("href", path);
  expect(link).toHaveTextContent("2 – 1");
  expect(link).toHaveTextContent("68'");
  qc.setQueryData(roundKey, { matches: [{ ...live, phase: "finished" }] });
  await waitFor(() => expect(screen.queryByText("Maça dön")).not.toBeInTheDocument());
  qc.clear();
});

it("3D karşılaştırması yalnızca istenince iki örnek kareyi açar ve kapanır", () => {
  render(<MatchBroadcastPreview />);
  const toggle = screen.getByRole("button", { name: /Farkı gör/ });
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  expect(screen.queryByRole("img")).toBeNull();
  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute("aria-expanded", "true");
  expect(screen.getAllByRole("img")).toHaveLength(2);
  expect(screen.getByText("Önce")).toBeVisible();
  expect(screen.getByText("Şimdi")).toBeVisible();
  expect(screen.getByText(/maç 2D açılır/)).toBeVisible();
  fireEvent.click(toggle);
  expect(screen.queryByRole("img")).toBeNull();
});
