// İlk atlasın seçilen hücreleri (sıfır tabanlı). İkinci atlas kalabalık kadrolar için.
const preferred = [0, 2, 4, 5, 6, 8, 10, 11, 12, 14, 16, 17, 18, 19];
const extra = [1, 3, 7, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24];
const pool = [...preferred, ...extra.map((i) => i + 25)];

function rank(id: string) {
  let value = 2166136261;
  for (const char of id) value = Math.imul(value ^ char.charCodeAt(0), 16777619);
  return value >>> 0;
}

// Taktik, mevkiler, ilk 11 ve yedek sıralaması yüzleri değiştirmez.
export function portraitSlots(players: readonly { id: string }[]) {
  const ids = [...new Set(players.map((player) => player.id))].sort();
  ids.sort((a, b) => rank(a) - rank(b));
  const free = new Set(pool);
  const slots = new Map<string, number>();
  for (const id of ids) {
    if (!free.size) {
      for (const slot of pool) free.add(slot);
    }
    const choices = [...free].filter((i) => i < 25);
    const slotsLeft = choices.length ? choices : [...free];
    const slot = slotsLeft.reduce((a, b) => (rank(id + "/" + a) > rank(id + "/" + b) ? a : b));
    slots.set(id, slot);
    free.delete(slot);
  }
  return slots;
}

// Mevcut ligdeki bütün oyuncular Türk. İleride oyuncu kaydından okunabilir.
export const nationality = "Türk";
