import { expect, test, type Page } from "@playwright/test";
import { call, createInvite, type ClubLite } from "./api";
import { seed } from "./env";

const PASSWORD = "e2e-sifre-123";

/** Davet bağlantısında şifre belirlenir (oturum açılır). */
async function acceptInvite(page: Page, token: string) {
  await page.goto(`/invite/${token}`);
  await page.getByLabel("Şifre", { exact: true }).fill(PASSWORD);
  await page.getByLabel("Şifre tekrar").fill(PASSWORD);
  await page.getByRole("button", { name: /Şifremi kaydet/ }).click();
  await expect(page).not.toHaveURL(/\/invite\//);
  // İlk girişte "Nasıl oynanır" turu açılır.
  await page.getByRole("button", { name: "Atla" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

test("davetle kayıt → kulübüyle giriş → taktik kaydet → maç oynanır → maç raporu", async ({
  page,
  request,
}) => {
  const clubs = await call<ClubLite[]>(request, "GET", "/clubs");
  const club = clubs.find((c) => c.shortName === "AKD")!;
  const token = await createInvite(request, {
    email: "can@kagz.local",
    displayName: "Can",
    clubId: club.id,
  });

  // Davet: şifre belirlenir, ana sayfaya düşer.
  await acceptInvite(page, token);
  await expect(page).toHaveURL(/\/$/);

  // Çıkış (telefonda Hesabım sayfasında) ve yeni şifreyle giriş.
  await page.getByRole("link", { name: "Hesabım" }).first().click();
  await page.getByRole("button", { name: "Çıkış yap" }).first().click();
  await expect(page).toHaveURL(/\/login/);
  await page.getByLabel("E-posta").fill("can@kagz.local");
  await page.getByLabel("Şifre", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: /Giriş/ }).click();
  await expect(page).not.toHaveURL(/\/login/);
  await page.goto("/club");
  await expect(page.getByRole("heading", { name: club.name })).toBeVisible();

  // Taktik: başka bir formasyon seçilip kaydedilir; yeniden yüklemede kalır.
  await page.goto("/tactic");
  const formation = page.getByRole("radiogroup", { name: "Formasyon" });
  const choice = formation.locator('[role="radio"][aria-checked="false"]').first();
  // Çipte formasyonun altında benimseme oranı da yazar ("4-3-3%100").
  const chosen = (await choice.textContent())!.trim().replace(/%\d+$/, "");
  await choice.click();
  await page.getByRole("button", { name: "Kaydet" }).click();
  await expect(page.getByText("Taktik kayıtlı.")).toBeVisible();
  await page.reload();
  await expect(formation.getByRole("radio", { name: chosen })).toHaveAttribute(
    "aria-checked",
    "true",
  );

  // İlk hafta oynatılır.
  seed("--play 1");
  const fixtures = await call<{ id: string; status: string }[]>(
    request,
    "GET",
    `/fixtures?round=1&clubId=${club.id}`,
  );
  const fixture = fixtures[0]!;
  expect(fixture.status).toBe("played");

  // Maç raporu ve doğrulama.
  await page.goto(`/matches/${fixture.id}?view=report`);
  await expect(page.getByRole("heading", { name: "Maç raporu" })).toBeVisible();
  await page.getByRole("button", { name: "Maçı doğrula" }).click();
  await expect(page.getByText("Maç doğrulandı.")).toBeVisible({ timeout: 30_000 });
});

test("kulüpsüz davet → kulüp kurma → kendi kulübü", async ({ page, request }) => {
  const token = await createInvite(request, { email: "ece@kagz.local", displayName: "Ece" });
  await acceptInvite(page, token);
  await expect(page).toHaveURL(/\/create-club$/);

  await page.getByLabel("Kulüp adı").fill("Anadolu Aslanları");
  await page.getByLabel("Kısaltma").fill("ana");
  await page.getByLabel("Stadyum adı").fill("Aslan Arena");
  await page.getByRole("button", { name: "Ana renk: #C62828" }).click();
  await page.getByRole("radio", { name: /Çapraz şerit/ }).click();
  await page.getByRole("button", { name: /Kulübü kur/ }).click();

  await expect(page).toHaveURL(/\/club$/);
  await expect(page.getByRole("heading", { name: "Anadolu Aslanları" })).toBeVisible();
});

test("hazır olmayan özellik Yakında gösterir", async ({ page, request }) => {
  const token = await createInvite(request, {
    email: "deniz@kagz.local",
    displayName: "Deniz",
  });
  await acceptInvite(page, token);
  await page.goto("/museum");
  await expect(page.getByText("Kulüp müzesi: yakında")).toBeVisible();
});
