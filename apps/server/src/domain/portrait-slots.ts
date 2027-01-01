// Her dosyada 6×6 farklı portre var. Yaş yalnızca öncelik, hiçbir hücre iki kez atanmaz.
const young = [1, 9, 10, 11, 13, 14];
const prime = [3, 4, 5, 6, 7, 8, 12, 15, 16];
const veteran = [2];

function cells(sheets: number[]) {
  return sheets.flatMap((sheet) => Array.from({ length: 36 }, (_, i) => (sheet - 1) * 36 + i));
}

function hash(id: string) {
  let n = 2166136261;
  for (const c of id) n = Math.imul(n ^ c.charCodeAt(0), 16777619);
  return (n ^ (n >>> 16)) >>> 0;
}

// Girdi oluşturulma zamanı ve kimlik sıralıdır. Kulüp, forma ve mevki hesaba katılmaz.
// Sabit tercih sırası sayesinde bir oyuncunun ayrılması bütün listeyi kaydırmaz.
type PortraitPlayer = { id: string; age: number; fresh?: boolean };

export function assignPortraits(rows: readonly PortraitPlayer[]) {
  const pools = [
    cells(young),
    cells(prime),
    cells(veteran),
    cells([17, 18]),
    cells([19, 20, 21, 22, 24]),
    cells([23]),
  ];
  const result = new Map<string, number>();
  const occupied = new Set<number>();
  for (const { id, age, fresh } of rows) {
    const legacy = age <= 21 ? [0, 1, 2] : age >= 32 ? [2, 1, 0] : [1, 0, 2];
    const recent = legacy.map((n) => n + 3);
    const order = fresh ? [...recent, ...legacy] : [...legacy, ...recent];
    for (const index of order) {
      const pool = pools[index]!;
      const start = hash(id) % pool.length;
      // 37 tüm havuz boyutları ile aralarında asal. Çakışmada başka bir sayfaya geç.
      let chosen: number | undefined;
      for (let i = 0; i < pool.length; i++) {
        const slot = pool[(start + 37 * i) % pool.length]!;
        if (!occupied.has(slot)) {
          chosen = slot;
          break;
        }
      }
      if (chosen === undefined) continue;
      occupied.add(chosen);
      result.set(id, chosen);
      break;
    }
  }
  return result;
}
