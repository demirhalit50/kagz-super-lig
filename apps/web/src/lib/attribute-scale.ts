/**
 * Görünen özellikler (oyuncu ve hoca özellikleri, avcının yeteneği) oyunda 1–20'dir; arayüzde 100
 * üzerinden gösterilir: değer ×5 (Hamıbıra kararı, 2026-12-04; GAME_DESIGN › Oyuncu modeli).
 * Motor, sunucu ve hesaplar (renk eşikleri, altıgenin çizimi) ham değerle çalışır; yalnızca ekrana
 * yazılan sayı çevrilir. Oyuncu özellikleri ara puanlıdır (GAME_DESIGN › Ara puanlar): sunucu
 * değeri 0,2 adımlı gönderir (14,4), ekranda birer birer artar (72). Hoca ve avcı özellikleri tam
 * puandır (5'in katı görünür); ortalamalar (altıgen, hoca ortalaması) ara değer alabilir.
 */
export const ATTRIBUTE_DISPLAY_FACTOR = 5;
export const ATTRIBUTE_DISPLAY_MAX = 20 * ATTRIBUTE_DISPLAY_FACTOR;

/** 1–20 değerin ekrandaki karşılığı (tam sayıya yuvarlanır). */
export const displayAttribute = (raw: number) => Math.round(raw * ATTRIBUTE_DISPLAY_FACTOR);
