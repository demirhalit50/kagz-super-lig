import { ALL_ATTRIBUTES, GOALKEEPING_ATTRIBUTES, type PlayerPublic } from "@kagz/shared";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { playersByClub } from "@/mocks/data";
import { AttributeRadar } from "./AttributeRadar";
import { GOALKEEPER_AXES, OUTFIELD_AXES, attributeProfile } from "./attribute-profile";

afterEach(cleanup);

const squad = playersByClub.get("club-1")!;
const outfield = squad.find((p) => p.position !== "GK")!;
const keeper = squad.find((p) => p.position === "GK")!;

/** Bütün özellikleri `v` olan oyuncu (eksen değerleri kolay denetlensin). */
const flat = (base: PlayerPublic, v: number, over: Partial<Record<string, number>> = {}) => {
  const attributes = Object.fromEntries(
    Object.entries(base.attributes).map(([group, values]) => [
      group,
      Object.fromEntries(Object.keys(values).map((k) => [k, over[k] ?? v])),
    ]),
  ) as PlayerPublic["attributes"];
  return { ...base, attributes };
};

describe("özellik altıgeni", () => {
  it("saha oyuncusunda her saha özelliği tam bir eksende; kalecide kalecilik özellikleri", () => {
    const fieldKeys = OUTFIELD_AXES.flatMap((a) => a.keys);
    const expected = ALL_ATTRIBUTES.filter(
      (k) => !(GOALKEEPING_ATTRIBUTES as readonly string[]).includes(k),
    );
    expect([...fieldKeys].sort()).toEqual([...expected].sort());
    expect(OUTFIELD_AXES).toHaveLength(6);
    expect(GOALKEEPER_AXES).toHaveLength(6);
    for (const k of GOALKEEPING_ATTRIBUTES) {
      expect(GOALKEEPER_AXES.some((a) => a.keys.includes(k))).toBe(true);
    }
  });

  it("eksen değeri grubun ortalaması (ham ölçek; yuvarlama ekranda, ×5 sonrası)", () => {
    const p = flat(outfield, 10, { pace: 20, agility: 16, shooting: 3 });
    expect(attributeProfile(p)).toEqual([
      // Hız köşesi yalnızca hız özelliği: listedeki "Hız" ile aynı sayı (çeviklik Dribling'de).
      { key: "pace", label: "Hız", value: 20 },
      { key: "shooting", label: "Şut", value: 6.5 },
      { key: "passing", label: "Pas", value: 10 },
      { key: "dribbling", label: "Dribling", value: 12 },
      { key: "defending", label: "Savunma", value: 10 },
      { key: "physical", label: "Fizik", value: 10 },
    ]);
    expect(attributeProfile(flat(keeper, 12, { reflexes: 19 }))[0]).toEqual({
      key: "reflexes",
      label: "Refleks",
      value: 19,
    });
  });

  it("değerler köşelerde 100 üzerinden yazılı ve ekran okuyucuya özetlenir; karşılaştırmada ikisi de", () => {
    const { container } = render(<AttributeRadar player={flat(outfield, 14, { pace: 20 })} />);
    const img = screen.getByRole("img");
    expect(img.getAttribute("aria-label")).toContain("Hız 100");
    expect(img.getAttribute("aria-label")).toContain("Fizik 70");
    expect(screen.getByText("100")).toBeTruthy();
    for (const label of ["Hız", "Şut", "Pas", "Dribling", "Savunma", "Fizik"]) {
      expect(screen.getByText(label)).toBeTruthy();
    }
    expect(container.querySelectorAll("polygon")).toHaveLength(4 + 1);
    cleanup();

    const both = render(<AttributeRadar player={flat(outfield, 14)} compare={flat(outfield, 8)} />);
    expect(screen.getByRole("img").getAttribute("aria-label")).toContain("Karşılaştırılan: Hız 40");
    expect(both.container.querySelectorAll("polygon")).toHaveLength(4 + 2);
  });

  it("ortalama olan köşelerin içeriği grafiğin altında yazar; tek özellikli köşe (Hız) listede yok", () => {
    render(<AttributeRadar player={flat(outfield, 14)} />);
    expect(screen.getByText("Köşeler neyin ortalaması?")).toBeTruthy();
    const items = screen.getAllByRole("listitem").map((li) => li.textContent);
    expect(items).toContain("Şut: Şut + Soğukkanlılık");
    expect(items).toContain("Dribling: Dribling + Top kontrolü + Çeviklik");
    expect(items.some((t) => t?.startsWith("Hız:"))).toBe(false);
    expect(items).toHaveLength(5);
  });

  it("kalecide kaleci eksenleri", () => {
    render(<AttributeRadar player={keeper} />);
    expect(screen.getByText("Refleks")).toBeTruthy();
    expect(screen.getByText("Yer tutma")).toBeTruthy();
    expect(screen.queryByText("Dribling")).toBeNull();
  });
});
