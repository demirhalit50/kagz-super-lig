import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { setupServer } from "msw/node";
import { MemoryRouter } from "react-router";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { clubKits, type Club } from "@kagz/shared";
import { api } from "@/lib/api";
import { clubs, MOCK_PASSWORD, mockUser } from "@/mocks/data";
import { handlers, resetMockSession } from "@/mocks/handlers";
import { nextMatchKitKind, TacticPage } from "@/pages/TacticPage";
import { analysisSummary } from "./OpponentAnalysisCard";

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

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <TacticPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return qc;
}

describe("taktik ekranı", () => {
  it("yerine kim: ilk 11'den biri seçilince adaylar önce kıyaslanır, onayla girer", async () => {
    renderPage();
    await screen.findByText(/Henüz kayıtlı taktiğin yok/);
    const slot = () => screen.getAllByRole("button", { name: /yuvası:/ })[6]!;
    fireEvent.click(slot());

    const list = screen.getByRole("region", { name: "Yerine kim?" });
    const first = within(list).getAllByRole("button")[0]!;
    const name = first.getAttribute("aria-label")!.split(" (")[0]!;
    fireEvent.click(first);
    fireEvent.click(screen.getByRole("button", { name: "Yer değiştir" }));

    expect(slot().getAttribute("aria-label")).toContain(name);
    expect(screen.queryByRole("region", { name: "Yerine kim?" })).not.toBeInTheDocument();
    expect(screen.getByText("Kaydedilmemiş değişiklik var.")).toBeInTheDocument();

    // Yedekten biri seçilince "Kimin yerine?" listesi açılır.
    const bench = screen.getByRole("region", { name: "Yedekler" });
    fireEvent.click(within(bench).getAllByRole("button")[1]!);
    expect(screen.getByRole("region", { name: "Kimin yerine?" })).toBeInTheDocument();
  });

  it("düzen: saha sekmelerle formasyonun hemen altında; yedek şeritleri sahadan sonra, özet ve notlar en altta", async () => {
    renderPage();
    const note = await screen.findByText(/Henüz kayıtlı taktiğin yok/);
    const pitch = screen.getByRole("group", { name: /^İlk 11/ });
    const before = (a: Element, b: Element) =>
      !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

    // Sahadan önce yalnızca başlık (rakip düğmesiyle), sekmeler ve formasyon satırı var.
    expect(before(screen.getByRole("tablist", { name: "Taktik bölümleri" }), pitch)).toBe(true);
    expect(before(screen.getByRole("radiogroup", { name: "Formasyon" }), pitch)).toBe(true);
    expect(before(await screen.findByRole("button", { name: /^Sıradaki rakip: / }), pitch)).toBe(
      true,
    );
    // Taktik tahtası (2026-12-20): sahanın hemen altında ipucu, sonra yedek kulübesi ve kadro
    // dışı şeritleri; özet, forma ve notlar en altta.
    const bench = screen.getByRole("region", { name: "Yedekler" });
    const reserves = screen.getByRole("region", { name: "Kadro dışı" });
    const hint = screen.getByText(/^Karşılaştırmak için iki oyuncu seç/);
    expect(before(pitch, hint)).toBe(true);
    expect(before(hint, bench)).toBe(true);
    expect(before(bench, reserves)).toBe(true);
    for (const el of [
      screen.getByRole("radiogroup", { name: "Sahada gösterilen forma" }),
      screen.getByRole("region", { name: "Taktik uyumu" }),
      note,
    ]) {
      expect(before(reserves, el)).toBe(true);
    }
    // Öteki sekmelerde not sekmenin başında durur.
    fireEvent.click(screen.getByRole("tab", { name: "Roller" }));
    expect(screen.getByText(/Henüz kayıtlı taktiğin yok/)).toBeInTheDocument();
  });

  it("yedekten sahaya giren oyuncu için not çıkar: kim girdi, kim çıktı, güç farkı; Geri al eski hale döner", async () => {
    renderPage();
    await screen.findByText(/Henüz kayıtlı taktiğin yok/);
    const slot = () => screen.getAllByRole("button", { name: /yuvası:/ })[6]!;
    // Yuvadaki oyuncunun adı (form ve kondisyon sonradan yüklenip etikete eklenir).
    const who = () => slot().getAttribute("aria-label")!.split(", güç")[0];
    const before = who();
    const bench = screen.getByRole("region", { name: "Yedekler" });
    fireEvent.click(within(bench).getAllByRole("button")[0]!);
    fireEvent.click(slot());
    expect(who()).toBe(before);
    fireEvent.click(screen.getByRole("button", { name: "Yer değiştir" }));

    const note = screen.getByRole("status", { name: "Oyuncu değişikliği" });
    expect(note).toHaveTextContent(/girdi, .+ çıktı/);
    expect(who()).not.toBe(before);
    fireEvent.click(within(note).getByRole("button", { name: "Geri al" }));
    expect(who()).toBe(before);
    expect(screen.queryByText(/girdi, .+ çıktı/)).not.toBeInTheDocument();
  });

  it("iki saha oyuncusunun altıgenini kadroyu değiştirmeden karşılaştırır", async () => {
    renderPage();
    await screen.findByText(/Henüz kayıtlı taktiğin yok/);
    fireEvent.click(screen.getByRole("button", { name: /Kaydet/ }));
    await screen.findByText("Taktik kayıtlı.");
    const slots = screen.getAllByRole("button", { name: /yuvası:/ });
    const radar = () => screen.getByRole("img", { name: /^Özellik altıgeni/ });
    fireEvent.click(slots[2]!);
    expect(radar().getAttribute("aria-label")).toContain("Hız");
    expect(radar().querySelectorAll("circle")).toHaveLength(6);
    fireEvent.click(slots[3]!);
    expect(radar().getAttribute("aria-label")).toContain("Karşılaştırılan");
    expect(radar().querySelector("polygon[stroke-dasharray]")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Başka seç" }));
    expect(radar().getAttribute("aria-label")).not.toContain("Karşılaştırılan");
    fireEvent.click(slots[4]!);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("region", { name: "Oyuncu karşılaştırması" })).toBeNull();
    expect(screen.queryByText("Kaydedilmemiş değişiklik var.")).toBeNull();
    expect(screen.getByRole("button", { name: /Kaydet/ })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: /^KL yuvası:/ }));
    expect(radar().getAttribute("aria-label")).toContain("Refleks");
  });

  it("yedek seçilince sahadaki her yuvada güç farkı görünür", async () => {
    renderPage();
    await screen.findByText(/Henüz kayıtlı taktiğin yok/);
    const bench = screen.getByRole("region", { name: "Yedekler" });
    fireEvent.click(within(bench).getAllByRole("button")[0]!);
    const pitch = screen.getByRole("group", { name: /^İlk 11/ });
    expect(within(pitch).getAllByText(/^([+−]\d+|±0)$/).length).toBeGreaterThan(0);
  });

  it("kaydet çubuğu yalnızca gerekince sabitlenir: değişiklik varken ve kayıttan hemen sonra", async () => {
    renderPage();
    await screen.findByText(/Henüz kayıtlı taktiğin yok/);
    const bar = () => screen.getByRole("button", { name: /Kaydet/ }).parentElement!;
    expect(bar()).toHaveAttribute("data-pinned", "true");

    fireEvent.click(screen.getByRole("button", { name: /Kaydet/ }));
    await screen.findByText("Taktik kayıtlı.");
    // Onay kısa süre ekranda kalır, sonra çubuk sayfanın sonuna çekilir (sahayı örtmez).
    expect(bar()).toHaveAttribute("data-pinned", "true");
    await waitFor(() => expect(bar()).not.toHaveAttribute("data-pinned"), { timeout: 4000 });

    fireEvent.click(screen.getByRole("radio", { name: /^3-5-2,/ }));
    expect(bar()).toHaveAttribute("data-pinned", "true");
  });

  it("sahadaki forma sıradaki maçınkiyle açılır, diğeri seçilebilir", async () => {
    renderPage();
    await screen.findByText(/Henüz kayıtlı taktiğin yok/);
    const group = screen.getByRole("radiogroup", { name: "Sahada gösterilen forma" });
    const next = within(group).getByRole("radio", { name: /\(sıradaki maçta\)/ });
    expect(next).toHaveAttribute("aria-checked", "true");
    const other = within(group)
      .getAllByRole("radio")
      .find((r) => r !== next)!;
    fireEvent.click(other);
    expect(other).toHaveAttribute("aria-checked", "true");
    expect(next).toHaveAttribute("aria-checked", "false");
  });

  it("forma görseli yüklendiyse ilk 11'deki oyuncular o formayla çizilir", async () => {
    const me = clubs.find((c) => c.id === "club-1")!;
    const kits = clubKits(me);
    me.kits = { ...kits, home: { ...kits.home, imageUrl: "/home.png" } };
    renderPage();
    await screen.findByText(/Henüz kayıtlı taktiğin yok/);
    const group = screen.getByRole("radiogroup", { name: "Sahada gösterilen forma" });
    fireEvent.click(within(group).getByRole("radio", { name: /^İç saha forması/ }));
    const pitch = screen.getByRole("group", { name: /^İlk 11/ });
    const toggle = screen.getByRole("group", { name: "Saha görünümü" });
    const faces = () => pitch.querySelectorAll('img[src*="league-faces-v2-"]');
    expect(faces()).toHaveLength(11);
    fireEvent.click(within(toggle).getByRole("button", { name: "Formalar" }));
    expect(faces()).toHaveLength(0);
    expect(pitch.querySelectorAll('img[src="/home.png"]')).toHaveLength(11);
    // Seçicide de görsel; deplasman formasının görseli yok: şablon.
    expect(within(group).getAllByRole("radio")[0]!.querySelector("img")).not.toBeNull();
    fireEvent.click(within(group).getByRole("radio", { name: /^Deplasman forması/ }));
    expect(pitch.querySelector("img")).toBeNull();
    fireEvent.click(within(toggle).getByRole("button", { name: "Yüzler" }));
    expect(faces()).toHaveLength(11);
  });

  it("kayıt yokken öneriyle açılır; dokununca bilgi ve adaylar, ikinci dokunuşta kıyaslar; kaydeder", async () => {
    renderPage();
    expect(await screen.findByText(/Henüz kayıtlı taktiğin yok/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Kaydet/ })).toBeEnabled();

    const reserves = screen.getByRole("region", { name: "Kadro dışı" });
    const reserve = within(reserves).getAllByRole("button")[0]!;
    const reserveText = reserve.textContent!;
    const slot = screen.getAllByRole("button", { name: /yuvası:/ })[6]!;
    const before = slot.getAttribute("aria-label");

    fireEvent.click(slot);
    expect(slot).toHaveAttribute("aria-pressed", "true");
    // Tek dokunuş: oyuncunun bilgisi (özellikler kapalı başlar) ve yerine girebilecekler.
    expect(screen.getByRole("region", { name: /özellikleri$/ })).toBeInTheDocument();
    expect(screen.getByText("Özellikler")).toBeInTheDocument();
    fireEvent.click(reserve);
    expect(screen.getByRole("region", { name: "Oyuncu karşılaştırması" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Yer değiştir" }));
    expect(screen.getByRole("status", { name: "Oyuncu değişikliği" })).toHaveTextContent("girdi");
    const after = screen.getAllByRole("button", { name: /yuvası:/ })[6]!;
    expect(after.getAttribute("aria-label")).not.toBe(before);
    expect(after).toHaveAttribute("aria-pressed", "false");
    expect(within(reserves).queryByText(reserveText)).not.toBeInTheDocument();
    expect(screen.getByText("Kaydedilmemiş değişiklik var.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Kaydet/ }));
    expect(await screen.findByText("Taktik kayıtlı.")).toBeInTheDocument();
    const saved = await api.getTactic({ params: { clubId: "club-1" } });
    expect(saved.tactic?.tactic.lineup).toHaveLength(11);
  });

  it("formasyon değişince kaydedilmemiş değişiklik uyarısı çıkar", async () => {
    renderPage();
    await screen.findByText(/Henüz kayıtlı taktiğin yok/);
    fireEvent.click(screen.getByRole("button", { name: /Kaydet/ }));
    await screen.findByText("Taktik kayıtlı.");

    fireEvent.click(screen.getByRole("radio", { name: /^3-5-2,/ }));
    expect(screen.getByRole("radio", { name: /^3-5-2,/ })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByText("Kaydedilmemiş değişiklik var.")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: /Kaydet/ })).toBeEnabled());
  });

  it("benimseme oranı: çipte her formasyonun yüzdesi, seçilende verim kaybı ve kalan maç", async () => {
    renderPage();
    await screen.findByText(/Henüz kayıtlı taktiğin yok/);
    // Mock: takım çoğunlukla 4-4-2 oynamış, son iki maçta 4-3-3; yeni formasyona 3 maçta alışır.
    expect(screen.getByRole("radio", { name: "4-4-2, benimseme %100" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "3-5-2, benimseme %0" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("radio", { name: "4-3-3, benimseme %67" }));
    const meter = () => screen.getByRole("meter", { name: /benimseme oranı/ });
    expect(meter()).toHaveAccessibleName("Takımın 4-3-3 benimseme oranı");
    expect(meter()).toHaveAttribute("aria-valuenow", "67");
    expect(screen.getByText(/verim %2 düşer; bu formasyonla 1 maç daha/)).toBeInTheDocument();
    expect(screen.getByText(/3 maçta alışılır/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("radio", { name: /^3-5-2,/ }));
    expect(meter()).toHaveAttribute("aria-valuenow", "0");
    expect(screen.getByText(/verim %6 düşer; bu formasyonla 3 maç daha/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("radio", { name: /^4-4-2,/ }));
    expect(meter()).toHaveAttribute("aria-valuenow", "100");
    expect(screen.getByText(/alışkın; verim kaybı yok/)).toBeInTheDocument();
  });

  it("rol, talimat ve senaryo değiştirip kaydeder", async () => {
    renderPage();
    await screen.findByText(/Henüz kayıtlı taktiğin yok/);

    fireEvent.click(screen.getByRole("tab", { name: "Roller" }));
    const gk = screen.getAllByRole("radiogroup", { name: /: rol$/ })[0]!;
    fireEvent.click(within(gk).getByRole("radio", { name: "Libero kaleci" }));
    expect(within(gk).getByRole("radio", { name: "Libero kaleci" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(screen.getByText(/savunmanın arkasını süpürür/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: "Talimatlar" }));
    fireEvent.click(screen.getByRole("radio", { name: "Pres yoğunluğu: 5 (Çok yoğun)" }));
    fireEvent.click(screen.getByRole("switch", { name: "Geride kalırsak senaryosu" }));
    const losing = screen.getByRole("region", { name: "Geride kalırsak" });
    fireEvent.click(within(losing).getByRole("radio", { name: "Oyun anlayışı: 5 (Hücumcu)" }));

    fireEvent.click(screen.getByRole("button", { name: /Kaydet/ }));
    await screen.findByText("Taktik kayıtlı.");
    const saved = (await api.getTactic({ params: { clubId: "club-1" } })).tactic!.tactic;
    expect(saved.lineup.find((s) => s.slot === 0)!.role).toBe("sweeperKeeper");
    expect(saved.instructions.pressing).toBe(5);
    expect(saved.scenarios?.losing).toMatchObject({ mentality: 5, pressing: 5 });
    expect(saved.scenarios?.winning).toBeUndefined();
  });

  it("talimatlar Temel görünümle açılır; Gelişmiş ayrıntılı talimatları gösterir", async () => {
    renderPage();
    await screen.findByText(/Henüz kayıtlı taktiğin yok/);
    fireEvent.click(screen.getByRole("tab", { name: "Talimatlar" }));
    expect(screen.getByRole("radio", { name: "Temel" })).toHaveAttribute("aria-checked", "true");
    expect(screen.queryByRole("region", { name: "Ayrıntılı talimatlar" })).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Takım talimatları" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("radio", { name: "Gelişmiş" }));
    const options = screen.getByRole("region", { name: "Ayrıntılı talimatlar" });
    fireEvent.click(within(options).getByRole("radio", { name: "Sertlik: Sert" }));

    // Temel'e dönünce ayar gizlenir ama geçerli olduğu yazılır; sekme değişince görünüm korunur.
    fireEvent.click(screen.getByRole("radio", { name: "Temel" }));
    expect(screen.getByText(/seçtiğin 1 ayar maçta geçerli/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Dizilim" }));
    fireEvent.click(screen.getByRole("tab", { name: "Talimatlar" }));
    expect(screen.getByRole("radio", { name: "Temel" })).toHaveAttribute("aria-checked", "true");
    fireEvent.click(screen.getByRole("button", { name: "Göster" }));
    expect(screen.getByRole("region", { name: "Ayrıntılı talimatlar" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Kaydet/ }));
    await screen.findByText("Taktik kayıtlı.");
    const saved = (await api.getTactic({ params: { clubId: "club-1" } })).tactic!.tactic;
    expect(saved.instructions).toMatchObject({ aggression: "hard" });
  });

  it("ayrıntılı talimatlar ve yakın markaj kaydedilir; varsayılan alan yazılmaz", async () => {
    renderPage();
    await screen.findByText(/Henüz kayıtlı taktiğin yok/);
    fireEvent.click(screen.getByRole("tab", { name: "Talimatlar" }));
    fireEvent.click(screen.getByRole("radio", { name: "Gelişmiş" }));

    const options = screen.getByRole("region", { name: "Ayrıntılı talimatlar" });
    expect(within(options).getByRole("radio", { name: "Markaj: Alan" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    fireEvent.click(within(options).getByRole("radio", { name: "Top kazanınca: Hemen ileri" }));
    fireEvent.click(within(options).getByRole("radio", { name: "Ofsayt tuzağı: Açık" }));
    fireEvent.click(within(options).getByRole("radio", { name: "Sertlik: Sert" }));
    fireEvent.click(within(options).getByRole("radio", { name: "Sertlik: Normal" }));
    expect(screen.getByText(/Hücumcu ve yüksek hat oynayan rakibe karşı kontra/)).toBeTruthy();

    const picker = await screen.findByRole("combobox", { name: "Yakın markaj" });
    await waitFor(() => expect(picker.querySelectorAll("option").length).toBe(12));
    const target = picker.querySelectorAll("option")[3]!.getAttribute("value")!;
    fireEvent.change(picker, { target: { value: target } });

    fireEvent.click(screen.getByRole("switch", { name: "Öne geçersek senaryosu" }));
    const winning = screen.getByRole("region", { name: "Öne geçersek" });
    fireEvent.click(within(winning).getByRole("radio", { name: "Top kazanınca: Topu tut" }));

    fireEvent.click(screen.getByRole("button", { name: /Kaydet/ }));
    await screen.findByText("Taktik kayıtlı.");
    const saved = (await api.getTactic({ params: { clubId: "club-1" } })).tactic!.tactic;
    expect(saved.instructions).toMatchObject({ transition: "direct", offsideTrap: true });
    expect(saved.instructions).not.toHaveProperty("aggression");
    expect(saved.tightMarking).toBe(target);
    expect(saved.scenarios?.winning).toMatchObject({ transition: "hold", offsideTrap: true });
  });

  it("paket 1: top kaybedince ve son bölge kaydedilir", async () => {
    renderPage();
    await screen.findByText(/Henüz kayıtlı taktiğin yok/);
    fireEvent.click(screen.getByRole("tab", { name: "Talimatlar" }));
    fireEvent.click(screen.getByRole("radio", { name: "Gelişmiş" }));
    const options = screen.getByRole("region", { name: "Ayrıntılı talimatlar" });
    fireEvent.click(within(options).getByRole("radio", { name: "Top kaybedince: Hemen bas" }));
    fireEvent.click(within(options).getByRole("radio", { name: "Son bölge: Araya pas" }));
    fireEvent.click(screen.getByRole("button", { name: /Kaydet/ }));
    await screen.findByText("Taktik kayıtlı.");
    const saved = (await api.getTactic({ params: { clubId: "club-1" } })).tactic!.tactic;
    expect(saved.instructions).toMatchObject({ onLoss: "press", finalThird: "throughBall" });
  });

  it("Kondisyon sekmesi: bütün kadro yüzdeyle, en yorgundan başlayarak", async () => {
    renderPage();
    await screen.findByText(/Henüz kayıtlı taktiğin yok/);
    fireEvent.click(screen.getByRole("tab", { name: "Kondisyon" }));
    const section = await screen.findByRole("region", { name: "Kondisyon" });
    const rows = within(section).getAllByRole("listitem");
    const values = rows.map((r) =>
      Number(/kondisyon %(\d+)/.exec(r.getAttribute("aria-label")!)![1]),
    );
    expect(values.length).toBeGreaterThan(11);
    expect([...values].sort((a, b) => a - b)).toEqual(values);
    expect(within(section).getAllByText("İlk 11")).toHaveLength(11);
    expect(within(section).getByText(/İlk 11'in kondisyon ortalaması/)).toBeInTheDocument();
  });

  it("rakip analizi Rakip sekmesinde: sıradaki rakibin son maçları ve özet", async () => {
    renderPage();
    await screen.findByText(/Henüz kayıtlı taktiğin yok/);
    expect(screen.queryByRole("region", { name: "Rakip analizi" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Rakip" }));
    const card = await screen.findByRole("region", { name: "Rakip analizi" });
    expect(within(card).getByText(/son \d maç/)).toBeInTheDocument();
    const analysis = await api.getOpponentAnalysis({ params: { clubId: "club-1" } });
    expect(analysis!.matches.length).toBeGreaterThan(0);
    expect(analysis!.matches.length).toBeLessThanOrEqual(3);
    expect(within(card).getByText(/Son \d maçta \d kez/)).toBeInTheDocument();
    await expect(api.getOpponentAnalysis({ params: { clubId: "club-2" } })).rejects.toMatchObject({
      status: 403,
    });
  });
});

describe("rakip analizi özeti", () => {
  it("en sık formasyonu ve her maçta aynı kalan talimatları bulur", () => {
    const m = (formation: "4-4-2" | "4-3-3", pressing: number) => ({
      fixtureId: `f-${formation}-${pressing}`,
      playedAt: "2026-12-01T18:00:00.000Z",
      againstClubId: "club-3",
      home: true,
      score: { for: 1, against: 0 },
      formation,
      instructions: {
        mentality: 3,
        pressing,
        defensiveLine: 5,
        tempo: 3,
        width: 3,
        passingStyle: 3,
        offsideTrap: true,
      },
    });
    const s = analysisSummary({
      opponentClubId: "club-2",
      matches: [m("4-3-3", 5), m("4-3-3", 3), m("4-4-2", 5)],
    })!;
    expect(s).toMatchObject({ formation: "4-3-3", formationCount: 2 });
    expect(s.constant).toEqual(["Savunma hattı: 5/5 (yüksek)", "Ofsayt tuzağı: Açık"]);
  });
});

describe("sıradaki maçın forması", () => {
  const withHomeBase = (c: Club, base: string): Club => {
    const kits = clubKits(c);
    return { ...c, kits: { ...kits, home: { ...kits.home, base } } };
  };
  const me = withHomeBase(clubs[0]!, "#1D4ED8");
  const away = (opponentClubId: string) => ({
    fixture: { homeClubId: opponentClubId },
    opponentClubId,
  });

  it("maç yoksa ya da iç sahadaysak iç saha", () => {
    expect(nextMatchKitKind(me.id, me, null, clubs)).toBe("home");
    expect(
      nextMatchKitKind(me.id, me, { ...away("x"), fixture: { homeClubId: me.id } }, clubs),
    ).toBe("home");
  });

  it("deplasmanda zeminler çok yakınsa deplasman forması, uzaksa iç saha", () => {
    const same = withHomeBase(clubs[1]!, "#1E40AF");
    const far = withHomeBase(clubs[1]!, "#FACC15");
    expect(nextMatchKitKind(me.id, me, away(same.id), [me, same])).toBe("away");
    expect(nextMatchKitKind(me.id, me, away(far.id), [me, far])).toBe("home");
  });
});
