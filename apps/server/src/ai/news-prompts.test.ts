import { describe, expect, it } from "vitest";
import { formatEuro, headlinePrompt, parseNews, rumorPrompt } from "./news-prompts";

const persona = { name: "Spiker Rıza", style: "Trol." };

describe("haber istemleri", () => {
  it("haftanın manşeti: sonuçlar, maçın oyuncusu ve puan durumu", () => {
    const p = headlinePrompt(persona, {
      season: 2,
      round: 7,
      results: [
        {
          home: "Kartal",
          away: "Martı",
          score: { home: 3, away: 1 },
          playerOfTheMatch: "Ali Can",
        },
        { home: "Doğan", away: "Atmaca", score: { home: 0, away: 0 }, playerOfTheMatch: null },
      ],
      table: [
        { club: "Kartal", played: 7, points: 16, goalDifference: 8 },
        { club: "Atmaca", played: 7, points: 9, goalDifference: 0 },
        { club: "Martı", played: 7, points: 4, goalDifference: -6 },
      ],
    });
    expect(p.system).toContain('"Spiker Rıza"');
    expect(p.system).toContain('{"title":"...","body":"..."}');
    expect(p.prompt).toContain("2. sezon, 7. hafta sonuçları:");
    expect(p.prompt).toContain("- Kartal 3-1 Martı (maçın oyuncusu: Ali Can)");
    expect(p.prompt).toContain("- Doğan 0-0 Atmaca\n");
    expect(p.prompt).toContain("1. Kartal: 16 puan, 7 maç, averaj +8");
    expect(p.prompt).toContain("2. Atmaca: 9 puan, 7 maç, averaj 0");
    expect(p.prompt).toContain("3. Martı: 4 puan, 7 maç, averaj -6");
  });

  it("dedikodu: herkese açık bilgi; teklif verenin kimliği hakkında açık yasak", () => {
    const p = rumorPrompt(persona, [
      {
        player: "Burak Yılmaz",
        position: "ST",
        age: 24,
        seller: "Kartal",
        basePrice: 2_500_000,
        highestBid: 3_250_000,
        bidCount: 4,
      },
      {
        player: "Can Er",
        position: "GK",
        age: 31,
        seller: null,
        basePrice: 400_000,
        highestBid: null,
        bidCount: 0,
      },
    ]);
    expect(p.prompt).toContain(
      "- Burak Yılmaz (santrfor, 24 yaş), satan kulüp: Kartal; taban fiyat 2,5 milyon €, 4 teklif, en yüksek teklif 3,3 milyon €",
    );
    expect(p.prompt).toContain(
      "- Can Er (kaleci, 31 yaş), lig havuzundan; taban fiyat 400 bin €, 0 teklif",
    );
    expect(p.system).toContain("Teklif verenlerin kim olduğu GİZLİDİR");
  });

  it("para biçimi", () => {
    expect(formatEuro(1_200_000)).toBe("1,2 milyon €");
    expect(formatEuro(3_000_000)).toBe("3 milyon €");
    expect(formatEuro(850_000)).toBe("850 bin €");
  });
});

describe("haber yanıtının ayrıştırılması", () => {
  it("başlık ve paragraflar temizlenir; kod bloğu yok sayılır", () => {
    const text =
      'Tamam:\n```json\n{"title":"  Kartal   uçtu ","body":"İlk paragraf\\n  devam.\\n\\n\\nİkinci   paragraf."}\n```';
    expect(parseNews(text)).toEqual({
      title: "Kartal uçtu",
      body: "İlk paragraf devam.\n\nİkinci paragraf.",
    });
  });

  it("uzun alanlar kısaltılır", () => {
    const out = parseNews(JSON.stringify({ title: "a".repeat(300), body: "b".repeat(5000) }));
    expect(out!.title).toHaveLength(120);
    expect(out!.body).toHaveLength(2000);
  });

  it("eksik ya da bozuk yanıt null", () => {
    expect(parseNews("Yazamam.")).toBeNull();
    expect(parseNews('{"title":"Başlık"}')).toBeNull();
    expect(parseNews('{"title":"","body":"Gövde"}')).toBeNull();
    expect(parseNews('{"title":"Başlık","body":"   "}')).toBeNull();
    expect(parseNews('{"title":"Başlık","body":"yarım')).toBeNull();
  });
});
