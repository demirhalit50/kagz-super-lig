/**
 * Çift devreli lig fikstürü (daire yöntemi). Saf fonksiyon.
 * n tek ise bir "bay" eklenir (o hafta o takım oynamaz).
 * İkinci yarı, ilk yarının ev/deplasman ters çevrilmiş halidir.
 */
export interface RoundRobinPairing<T> {
  round: number;
  home: T;
  away: T;
}

export function generateDoubleRoundRobin<T>(teams: readonly T[]): RoundRobinPairing<T>[] {
  if (teams.length < 2) return [];
  const BYE = Symbol("bye");
  const list: (T | typeof BYE)[] = [...teams];
  if (list.length % 2 === 1) list.push(BYE);
  const n = list.length;
  const roundsPerHalf = n - 1;
  const half = n / 2;
  const firstHalf: RoundRobinPairing<T>[] = [];

  let rotation = list.slice();
  for (let r = 0; r < roundsPerHalf; r++) {
    for (let i = 0; i < half; i++) {
      const a = rotation[i]!;
      const b = rotation[n - 1 - i]!;
      if (a === BYE || b === BYE) continue;
      // Ev sahipliğini dengelemek için tur ve eşleşme sırasına göre değiştir.
      const swap = i === 0 ? r % 2 === 1 : i % 2 === 1;
      firstHalf.push({ round: r + 1, home: swap ? b : a, away: swap ? a : b });
    }
    // İlk eleman sabit, diğerleri saat yönünde döner.
    rotation = [rotation[0]!, rotation[n - 1]!, ...rotation.slice(1, n - 1)];
  }

  const secondHalf = firstHalf.map((p) => ({
    round: p.round + roundsPerHalf,
    home: p.away,
    away: p.home,
  }));
  return [...firstHalf, ...secondHalf];
}
