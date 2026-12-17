import { createHash } from "node:crypto";
import type { Formation } from "@kagz/shared";

/**
 * Bot formasyonu (GAME_DESIGN › Bot takımlar › Formasyon; kullanıcı kararı, 2026-12-17): menajeri
 * olmayan kulübün otomatik diziliminin formasyonu, `bot.formations` havuzundan kulübün kimliğiyle
 * çekilir. Kura `sha256("kagz-bot-formation:v1:" + kulüp kimliği)` özetinin ilk 8 onaltılık hanesinin
 * havuz uzunluğuna bölümünden kalandır: kulüp kimliği herkese açık olduğu için herkes doğrulayabilir,
 * kimse seçemez ve havuz değişmedikçe hiç değişmez.
 */
export function botFormation(clubId: string, pool: readonly Formation[]): Formation {
  const first = pool[0];
  if (first === undefined) throw new Error("Bot formasyon havuzu boş");
  const digest = createHash("sha256")
    .update(`kagz-bot-formation:v1:${clubId}`, "utf8")
    .digest("hex");
  return pool[Number.parseInt(digest.slice(0, 8), 16) % pool.length] ?? first;
}
