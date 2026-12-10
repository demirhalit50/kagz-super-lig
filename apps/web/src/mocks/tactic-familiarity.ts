import { FORMATIONS, type TacticFamiliarity } from "@kagz/shared";

/**
 * Mock taktik uyumu (GAME_DESIGN › Taktik uyumu; sunucudaki `tacticFamiliarity` ile aynı sayım):
 * takım son 10 maçında çoğunlukla 4-4-2 oynamış, son iki maçta 4-3-3'e geçmiş; antrenörünün
 * taktik bilgisiyle yeni formasyona 3 maçta alışır. Mock'ta maç oynanmadığı için geçmiş sabittir.
 */
const HISTORY = ["4-3-3", "4-3-3", ...Array.from({ length: 8 }, () => "4-4-2")];
const WINDOW = 10;
const NEEDED = 3;
const MAX_LOSS = 0.06;

export function mockTacticFamiliarity(): TacticFamiliarity {
  return {
    matchesNeeded: NEEDED,
    window: WINDOW,
    formations: FORMATIONS.map((formation) => {
      const played = HISTORY.filter((f) => f === formation).length;
      const missing = Math.max(0, NEEDED - played);
      return {
        formation,
        percent: Math.round((100 * (NEEDED - missing)) / NEEDED),
        loss: Math.round(((MAX_LOSS * missing) / NEEDED) * 10_000) / 10_000,
        matchesLeft: missing,
      };
    }),
  };
}
