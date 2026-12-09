import { eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { settings } from "../db/schema";
import { SETTINGS, type SettingKey, type SettingValue } from "./defaults";

/**
 * Ayar okuyucu: önce `settings` tablosu, yoksa (ya da geçersizse) koddaki varsayılan.
 */
export async function getSetting<K extends SettingKey>(db: Db, key: K): Promise<SettingValue<K>> {
  const rows = await db.select().from(settings).where(eq(settings.key, key)).limit(1);
  const def = SETTINGS[key];
  if (rows[0]) {
    const parsed = def.schema.safeParse(rows[0].value);
    if (parsed.success) return parsed.data as SettingValue<K>;
  }
  return def.default as SettingValue<K>;
}

export async function getAllSettings(db: Db) {
  const rows = await db.select().from(settings);
  const stored = new Map(rows.map((r) => [r.key, r.value]));
  return (Object.keys(SETTINGS) as SettingKey[]).map((key) => {
    const has = stored.has(key) && SETTINGS[key].schema.safeParse(stored.get(key)).success;
    return {
      key,
      value: has ? stored.get(key) : SETTINGS[key].default,
      isDefault: !has,
      defaultValue: SETTINGS[key].default,
      description: SETTINGS[key].description,
    };
  });
}
