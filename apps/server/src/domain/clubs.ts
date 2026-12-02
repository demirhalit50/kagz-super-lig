/**
 * Kulüp adı ve kısaltması ligde tekildir: büyük/küçük harf ayrımı olmadan, Türkçe harf kurallarıyla
 * ("ISPARTA" = "ısparta"). `exceptId`: düzenlenen kulübün kendisi sayılmaz.
 */
export function clubNameTaken(
  existing: readonly { id: string; name: string; shortName: string }[],
  wanted: { name?: string | undefined; shortName?: string | undefined },
  exceptId?: string,
): boolean {
  const same = (a: string, b: string) => a.toLocaleLowerCase("tr") === b.toLocaleLowerCase("tr");
  return existing.some(
    (c) =>
      c.id !== exceptId &&
      ((wanted.name !== undefined && same(c.name, wanted.name)) ||
        (wanted.shortName !== undefined && same(c.shortName, wanted.shortName))),
  );
}

/** Kulüp oluşturma (bot ya da menajerin kurduğu) eşzamanlı isteklerde sıraya girsin. */
export const CLUBS_LOCK = 7_210_002;
