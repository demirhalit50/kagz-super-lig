import { describe, expect, it } from "vitest";
import { clipText } from "./text";

describe("clipText", () => {
  it("sınıra sığan metne dokunmaz", () => {
    expect(clipText("Kısa bir cümle.", 40)).toBe("Kısa bir cümle.");
    expect(clipText("tam", 3)).toBe("tam");
  });

  it("sınırı aşan metni son tam cümlede bitirir", () => {
    const text =
      "İlk cümle burada biter. İkinci cümle de tamam! Üçüncü cümle sınırı aşıyor ve kesilirdi.";
    const out = clipText(text, 60);
    expect(out).toBe("İlk cümle burada biter. İkinci cümle de tamam!");
    expect(out.length).toBeLessThanOrEqual(60);
  });

  it("paragraf sonu da cümle sonudur", () => {
    const text = "Birinci paragraf bitti.\n\nİkinci paragraf uzun uzun devam ediyor ve sığmıyor";
    expect(clipText(text, 40)).toBe("Birinci paragraf bitti.");
  });

  it("sıra sayısındaki nokta cümle sonu değildir", () => {
    const text = "Maç çok çekişmeli geçti ve gol 45. dakikada geldi, tribünler coştu sonra";
    const out = clipText(text, 50);
    expect(out.endsWith("45.")).toBe(false);
    expect(out.endsWith("…")).toBe(true);
  });

  it("uygun cümle sonu yoksa sözcük sınırında keser ve üç nokta koyar", () => {
    const out = clipText("Bu paylaşımda hiç nokta yok ama sözcükler var ve sınır aşılıyor", 30);
    expect(out).toBe("Bu paylaşımda hiç nokta yok…");
    expect(out.length).toBeLessThanOrEqual(30);
  });

  it("erken biten kısa bir cümle için metnin çoğunu atmaz", () => {
    const text = "Gol! Sonrası uzun tek bir cümle olarak devam ediyor ve sınırı epeyce aşıyor";
    const out = clipText(text, 60);
    expect(out.startsWith("Gol! Sonrası uzun tek bir cümle")).toBe(true);
    expect(out.endsWith("…")).toBe(true);
    expect(out.length).toBeLessThanOrEqual(60);
  });

  it("boşluksuz uzun metni sınırda keser", () => {
    const out = clipText("a".repeat(100), 20);
    expect(out).toBe(`${"a".repeat(19)}…`);
  });
});
