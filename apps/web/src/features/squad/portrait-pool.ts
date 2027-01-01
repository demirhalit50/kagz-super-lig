export const capacity = 24 * 36;

export function fallbackSlot(id: string) {
  let value = 2166136261;
  for (const char of id) value = Math.imul(value ^ char.charCodeAt(0), 16777619);
  return (value >>> 0) % capacity;
}

// Eski sunucuda yalnızca kadro içi çakışmaları çöz. null, havuzun dolduğunu belirtir.
export function portraitSlots(players: readonly { id: string; portraitSlot?: number | null }[]) {
  const slots = new Map<string, number>();
  for (const { id, portraitSlot } of players) {
    if (portraitSlot !== undefined) slots.set(id, portraitSlot ?? -1);
  }
  const used = new Set(slots.values());
  for (const id of players.map((p) => p.id).sort()) {
    if (slots.has(id)) continue;
    const start = fallbackSlot(id);
    for (let i = 0; i < capacity; i++) {
      const slot = (start + i) % capacity;
      if (used.has(slot)) continue;
      slots.set(id, slot);
      used.add(slot);
      break;
    }
    if (!slots.has(id)) slots.set(id, -1);
  }
  return slots;
}

export const nationality = "Türk";
