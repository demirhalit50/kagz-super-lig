import {
  AnalystMatchReportSchema,
  AnalystOpponentReportSchema,
  AnalystPublicSchema,
  analystProfile,
  analystReportLevel,
  PlanReviewSchema,
} from "@kagz/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { MOCK_PASSWORD, fixtures, mockUser } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { AnalystPage } from "@/pages/AnalystPage";
import { flankSummary } from "./AnalystReports";
import { PlanReviewCard, PlanReviewSection } from "./PlanReview";

const realFetch = globalThis.fetch;
const server = setupServer(...handlers);
beforeAll(() => {
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
    realFetch(typeof input === "string" ? new URL(input, location.origin) : input, init),
  );
  server.listen({ onUnhandledRequest: "error" });
});
afterEach(() => {
  cleanup();
  server.resetHandlers();
});
afterAll(() => {
  server.close();
  vi.unstubAllGlobals();
});
beforeEach(async () => {
  resetMockSession();
  await api.login({ body: { email: mockUser.email, password: MOCK_PASSWORD } });
});

const ownId = mockUser.clubId!;

describe("analist (mock)", () => {
  it("analistler herkese açık; maaş yok", async () => {
    const list = await api.listAnalysts();
    expect(list.length).toBeGreaterThan(1);
    for (const a of list) expect(AnalystPublicSchema.safeParse(a).success).toBe(true);
  });

  it("1 güçlü ve 1 zayıf yön; rapor seviyesi özelliğe göre", () => {
    expect(analystProfile({ matchReading: 15, opponentScouting: 9, observation: 4 })).toEqual({
      strength: "matchReading",
      weakness: "observation",
    });
    expect([1, 8, 15, 20].map(analystReportLevel)).toEqual([1, 2, 3, 3]);
  });

  it("başka kulübün sözleşmesi ve raporu 403", async () => {
    const other = (await api.listAnalysts()).find((a) => a.clubId !== ownId)!.clubId!;
    await expect(api.getClubAnalyst({ params: { clubId: other } })).rejects.toMatchObject({
      status: 403,
    });
    await expect(api.getAnalystOpponentReport({ params: { clubId: other } })).rejects.toMatchObject(
      { status: 403 },
    );
  });

  it("maç sonu raporu şemaya uyar; seviyenin altı boş", async () => {
    const f = fixtures.find(
      (x) => x.status === "played" && (x.homeClubId === ownId || x.awayClubId === ownId),
    )!;
    const r = await api.getAnalystMatchReport({ params: { clubId: ownId, fixtureId: f.id } });
    expect(r).not.toBeNull();
    expect(AnalystMatchReportSchema.safeParse(r).success).toBe(true);
    if (r!.level < 3) expect(r!.suggestion).toBeNull();
    if (r!.level < 2) expect(r!.goalsAgainst).toBeNull();
  });

  const renderPlan = (ui: ReactNode) =>
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <MemoryRouter>{ui}</MemoryRouter>
      </QueryClientProvider>,
    );

  it("plan kartı: maçın sayıları, dönemler ve analistsiz bağlantı", async () => {
    const f = fixtures.find(
      (x) => x.status === "played" && (x.homeClubId === ownId || x.awayClubId === ownId),
    )!;
    const r = await api.getPlanReview({ params: { clubId: ownId, fixtureId: f.id } });
    const plan = PlanReviewSchema.parse(r);
    expect(plan.rows.length).toBeGreaterThan(0);
    const phases = [
      { minutes: "1'–60'", setting: "Orta", good: 5, bad: 1 },
      { minutes: "61'–90'", setting: "Yoğun", good: 9, bad: 2 },
    ];
    renderPlan(
      <PlanReviewCard review={{ ...plan, rows: [{ ...plan.rows[0]!, phases }], hiddenRows: 3 }} />,
    );
    expect(screen.getByText(plan.rows[0]!.text)).toBeInTheDocument();
    expect(screen.getByText("61'–90'")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /3 ayarı daha gör/ })).toHaveAttribute(
      "href",
      "/analyst",
    );
  });

  it("plan kartı: kayıt yoksa (eski maç) hiçbir şey görünmez", async () => {
    let asked = false;
    server.use(
      http.get("*/api/clubs/:clubId/plan-review/:fixtureId", () => {
        asked = true;
        return HttpResponse.json(null);
      }),
    );
    const { container } = renderPlan(<PlanReviewSection clubId={ownId} fixtureId="eski" />);
    await waitFor(() => expect(asked).toBe(true));
    expect(container).toBeEmptyDOMElement();
  });

  it("rakip raporu: görünen + gizli bilgi toplamı sabit", async () => {
    const r = await api.getAnalystOpponentReport({ params: { clubId: ownId } });
    expect(r).not.toBeNull();
    expect(AnalystOpponentReportSchema.safeParse(r).success).toBe(true);
    const shown = Object.keys(r!.revealed.instructions).length + r!.revealed.roles.length;
    expect(shown + r!.revealed.hiddenLeft).toBe(16);
  });

  it("kanat özeti", () => {
    expect(flankSummary([])).toBe("yok");
    expect(flankSummary(["left", "center", "left"])).toBe("sol kanat ×2, merkez");
  });

  it("sayfa: kendi analistin, kovma onayı ve aday listesi", async () => {
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <MemoryRouter>
          <AnalystPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByRole("list", { name: "Analist özellikleri" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Analisti kov" }));
    expect(screen.getByRole("alertdialog", { name: "Analisti kovma onayı" })).toBeInTheDocument();
    const list = await screen.findByRole("list", { name: "Analist adayları" });
    expect(within(list).getAllByRole("button", { name: "Anlaş" }).length).toBeGreaterThan(0);
    expect(await screen.findByRole("list", { name: "Kulüplerin analistleri" })).toBeInTheDocument();
  });
});
