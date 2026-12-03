import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { JoinPage } from "@/features/auth/JoinPage";
import { api } from "@/lib/api";
import { setMockPreSeason } from "@/mocks/club-trash";
import { clubs, MOCK_PASSWORD, mockUser } from "@/mocks/data";
import { handlers, MOCK_TOTP_CODE, resetMockSession } from "@/mocks/handlers";
import { AdminPage } from "@/pages/AdminPage";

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
  resetMockSession();
  server.close();
  vi.unstubAllGlobals();
});

async function loginAdmin() {
  await api.login({ body: { email: mockUser.email, password: MOCK_PASSWORD } });
  await api.adminTotpVerify({ body: { code: MOCK_TOTP_CODE } });
}
beforeEach(async () => {
  resetMockSession();
  await loginAdmin();
});

const lastAudit = async () => (await api.getAuditLog({ query: { limit: 1 } })).entries[0]!;
const reason = "test gerekçesi";

function renderAt(path: string, element: React.ReactNode, route: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path={route} element={element} />
          <Route path="/create-club" element={<p>Kulüp kurma</p>} />
          <Route path="/" element={<p>Ana sayfa</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("grup davet bağlantısı (mock)", () => {
  it("açan herkes üye olur; kayıtlı e-posta 409; iptal edilince 404", async () => {
    const g = await api.adminCreateGroupInvite({ body: { role: "player" } });
    expect(Date.parse(g.expiresAt) - Date.parse(g.createdAt)).toBe(12 * 3600 * 1000);
    expect(await lastAudit()).toMatchObject({ action: "group_invite.create", target: g.id });
    expect(await api.getGroupInvite({ params: { token: g.token } })).toEqual({
      role: "player",
      expiresAt: g.expiresAt,
    });

    const { user } = await api.joinGroupInvite({
      params: { token: g.token },
      body: { email: "Ali@Ornek.com", displayName: "Ali", password: "12345678" },
    });
    expect(user).toMatchObject({ email: "ali@ornek.com", role: "player", clubId: null });
    const joinAudit = await lastAudit();
    expect(joinAudit).toMatchObject({ action: "group_invite.join", target: "Ali" });
    expect(JSON.stringify(joinAudit)).not.toContain("ornek.com");

    await expect(
      api.joinGroupInvite({
        params: { token: g.token },
        body: { email: "ali@ornek.com", displayName: "Ali 2", password: "12345678" },
      }),
    ).rejects.toMatchObject({ status: 409, code: "email_taken" });
    // İkinci kişi de aynı bağlantıyla katılır.
    await api.joinGroupInvite({
      params: { token: g.token },
      body: { email: "veli@ornek.com", displayName: "Veli", password: "12345678" },
    });

    await loginAdmin();
    expect(await api.adminListGroupInvites()).toEqual([
      expect.objectContaining({ id: g.id, joinedCount: 2, revoked: false }),
    ]);
    await api.adminRevokeGroupInvite({ params: { inviteId: g.id } });
    expect(await api.adminListGroupInvites()).toEqual([]);
    await expect(api.getGroupInvite({ params: { token: g.token } })).rejects.toMatchObject({
      status: 404,
    });
  });

  it("misafir bağlantısı misafir hesabı açar", async () => {
    const g = await api.adminCreateGroupInvite({ body: { role: "guest" } });
    const { user } = await api.joinGroupInvite({
      params: { token: g.token },
      body: { email: "misafir2@ornek.com", displayName: "Misafir", password: "12345678" },
    });
    expect(user.role).toBe("guest");
  });

  it("katılma sayfası: menajer hesabını açınca kulüp kurmaya gider", async () => {
    const g = await api.adminCreateGroupInvite({ body: { role: "player" } });
    renderAt(`/join/${g.token}`, <JoinPage />, "/join/:token");
    expect(await screen.findByText(/menajer/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("E-posta"), { target: { value: "can@ornek.com" } });
    fireEvent.change(screen.getByLabelText("Adın"), { target: { value: "Can" } });
    fireEvent.change(screen.getByLabelText("Şifre"), { target: { value: "12345678" } });
    fireEvent.change(screen.getByLabelText("Şifre tekrar"), { target: { value: "12345678" } });
    fireEvent.click(screen.getByRole("button", { name: /Hesabımı aç/ }));
    expect(await screen.findByText("Kulüp kurma")).toBeInTheDocument();
  });

  it("katılma sayfası: iptal edilmiş bağlantı açıklama gösterir", async () => {
    renderAt("/join/olmayan-baglanti-000000", <JoinPage />, "/join/:token");
    expect(await screen.findByRole("alert")).toHaveTextContent("geçersiz ya da iptal");
  });

  it("admin panelinde grup bağlantısı oluşturulur ve listede görünür", async () => {
    renderAt("/admin?tab=invite", <AdminPage />, "/admin");
    fireEvent.click(await screen.findByRole("button", { name: /Grup bağlantısı oluştur/ }));
    const input = await screen.findByLabelText("Grup bağlantısı");
    expect((input as HTMLInputElement).value).toMatch(/\/join\/[A-Za-z0-9]+$/);
    expect(await screen.findByText(/0 kişi katıldı/)).toBeInTheDocument();
  });
});

describe("yönetici daveti (mock)", () => {
  it("yönetici bağlantısıyla açılan hesap admin olur; kayıtlı menajerin rolü yükselir", async () => {
    const created = await api.adminCreateInvite({
      body: { email: "hamibira@ornek.com", displayName: "Hamıbıra", role: "admin" },
    });
    expect(created.role).toBe("admin");
    expect(await lastAudit()).toMatchObject({ action: "invite.create", after: { role: "admin" } });
    const { user } = await api.acceptInvite({
      params: { token: created.token },
      body: { password: "12345678" },
    });
    expect(user.role).toBe("admin");

    // Kayıtlı bir menajer: önce grup bağlantısıyla katılır, sonra yönetici yapılır.
    await loginAdmin();
    const g = await api.adminCreateGroupInvite({ body: { role: "player" } });
    await api.joinGroupInvite({
      params: { token: g.token },
      body: { email: "mehmet@ornek.com", displayName: "Mehmet", password: "12345678" },
    });
    await loginAdmin();
    const promote = await api.adminCreateInvite({
      body: { email: "mehmet@ornek.com", role: "admin" },
    });
    expect(promote.kind).toBe("reset");
    const r = await api.acceptInvite({
      params: { token: promote.token },
      body: { password: "87654321" },
    });
    expect(r.user.role).toBe("admin");
    expect(await lastAudit()).toMatchObject({
      action: "user.role",
      before: { role: "player" },
      after: { role: "admin" },
    });
  });
});

describe("takım silme ve çöp kutusu (mock)", () => {
  const bot = () => clubs.find((c) => c.isBot && !c.ownerName)!;

  it("sezon sürerken silinmez; sezon öncesi silinir, çöpte görünür ve geri alınır", async () => {
    const target = bot();
    await expect(
      api.adminDeleteClub({ params: { clubId: target.id }, body: { reason } }),
    ).rejects.toMatchObject({ status: 409, code: "season_started" });

    setMockPreSeason(true);
    const owned = clubs.find((c) => c.ownerName)!;
    await expect(
      api.adminDeleteClub({ params: { clubId: owned.id }, body: { reason } }),
    ).rejects.toMatchObject({ status: 409, code: "club_not_bot" });

    const trashed = await api.adminDeleteClub({ params: { clubId: target.id }, body: { reason } });
    expect(trashed).toMatchObject({ club: { id: target.id }, reason });
    expect(trashed.playerCount).toBeGreaterThan(0);
    expect(await lastAudit()).toMatchObject({ action: "club.delete", target: target.id });
    expect((await api.listClubs()).some((c) => c.id === target.id)).toBe(false);
    expect((await api.adminListTrashedClubs()).map((t) => t.club.id)).toEqual([target.id]);

    const restored = await api.adminRestoreClub({
      params: { clubId: target.id },
      body: { reason },
    });
    expect(restored.id).toBe(target.id);
    expect(await lastAudit()).toMatchObject({ action: "club.restore", target: target.id });
    expect((await api.listClubs()).some((c) => c.id === target.id)).toBe(true);
    expect(await api.adminListTrashedClubs()).toEqual([]);
  });

  it("bekleyen daveti olan kulüp silinmez", async () => {
    setMockPreSeason(true);
    const target = bot();
    await api.adminCreateInvite({
      body: { email: "biri@ornek.com", displayName: "Biri", clubId: target.id },
    });
    await expect(
      api.adminDeleteClub({ params: { clubId: target.id }, body: { reason } }),
    ).rejects.toMatchObject({ status: 409, code: "club_reserved" });
  });

  it("admin panelinde bot takım silinir ve çöp kutusundan geri alınır", async () => {
    setMockPreSeason(true);
    const target = bot();
    renderAt("/admin", <AdminPage />, "/admin");
    fireEvent.click(await screen.findByRole("button", { name: `${target.name} takımını sil` }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(dialog.querySelector("textarea")!, { target: { value: reason } });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Çöp kutusuna taşı" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    const list = await screen.findByRole("list", { name: "Silinen takımlar" });
    await waitFor(() => expect(list).toHaveTextContent(target.name));

    fireEvent.click(screen.getByRole("button", { name: /Geri al/ }));
    const restore = await screen.findByRole("dialog");
    fireEvent.change(restore.querySelector("textarea")!, { target: { value: reason } });
    fireEvent.click(within(restore).getByRole("button", { name: "Geri al" }));
    expect(await screen.findByText("Silinen takım yok.")).toBeInTheDocument();
  });
});

describe("duyurular (mock)", () => {
  it("duyuru haberlerde Duyuru olarak çıkar ve kayda düşer", async () => {
    const item = await api.adminCreateAnnouncement({
      body: {
        title: "Güncelleme: grup bağlantısı",
        body: "Artık tek bağlantıyla katılabilirsiniz.",
      },
    });
    expect(item).toMatchObject({ kind: "announcement", author: "Lig yönetimi" });
    expect(await lastAudit()).toMatchObject({
      action: "news.announce",
      after: { title: "Güncelleme: grup bağlantısı" },
    });
    const page = await api.listNews({ query: { kind: "announcement" } });
    expect(page.items.map((n) => n.id)).toContain(item.id);
  });

  it("admin panelindeki duyuru formu yayımlar", async () => {
    renderAt("/admin?tab=news", <AdminPage />, "/admin");
    fireEvent.change(await screen.findByLabelText("Başlık"), {
      target: { value: "Bakım bitti" },
    });
    fireEvent.change(screen.getByLabelText("Metin"), { target: { value: "Her şey yolunda." } });
    fireEvent.click(screen.getByRole("button", { name: /Duyuruyu yayımla/ }));
    expect(await screen.findByRole("status")).toHaveTextContent("Bakım bitti");
  });
});
