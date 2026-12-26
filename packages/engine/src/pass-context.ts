import type { PendingEvent } from "./context";
import { attackSpot, defendSpot, type TeamState } from "./team";
import { outputZone, type Zone } from "./zones";

// İlk verkaç zincir tekrarı sayılmaz. Aynı bölgede A→B→A'dan sonra yine B'yi aramak
// tekrar sayılır. Düdük, oyuncu değişikliği ve devre sınırı zinciri keser.
export function repeatLink(events: readonly PendingEvent[], from: Zone, to: Zone) {
  const a = events.at(-2),
    b = events.at(-1);
  return !!(
    a?.type === "pass" &&
    b?.type === "pass" &&
    a.side &&
    a.side === b.side &&
    a.period === b.period &&
    a.playerId &&
    b.playerId &&
    a.playerId === b.targetPlayerId &&
    b.playerId === a.targetPlayerId &&
    b.t - a.t <= 6 &&
    a.zone === b.zone &&
    b.zone === outputZone(b.side, from) &&
    from.band === to.band &&
    from.lane === to.lane
  );
}

// Geçişte topun önünde, aynı 36 m genişlikteki kanalda kaç oyuncu var?
// Gerideki stoperi ve kırmızı kart göreni hücumdaki fazlalığa sayma.
export function breakAdvantage(A: TeamState, D: TeamState, x: number, y: number, holder: number) {
  let support = 1,
    cover = 0;
  for (let j = 1; j < 11; j++) {
    if (j !== holder && A.sentOffAt[j] === Infinity) {
      const [u, v] = attackSpot(A, j, x);
      if (u > x && Math.abs(v - y) * 68 < 18) support++;
    }
    if (D.sentOffAt[j] === Infinity) {
      const [u, v] = defendSpot(D, j, 1 - x, 1 - y);
      if (1 - u > x && Math.abs(1 - v - y) * 68 < 18) cover++;
    }
  }
  return support >= 2 && support > cover;
}
