import type { Formation } from "@kagz/shared";
import { eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { clubs } from "../db/schema";
import { botFormation } from "../domain/bot-formation";
import { getSetting } from "../settings/service";

/**
 * Kayıtlı taktiği olmayan kulübün otomatik diziliminde oynayacağı formasyon. Menajeri olmayan
 * kulüp (bot) kendi sabit formasyonunu oynar (`botFormation`); menajerli kulübün otomatik dizilimi
 * varsayılanla (4-4-2) kurulur, bu yüzden undefined döner.
 */
export async function autoFormationOf(db: Db, clubId: string): Promise<Formation | undefined> {
  const [club] = await db
    .select({ isBot: clubs.isBot, ownerUserId: clubs.ownerUserId })
    .from(clubs)
    .where(eq(clubs.id, clubId));
  const managed = club !== undefined && !club.isBot && club.ownerUserId !== null;
  if (!club || managed) return undefined;
  return botFormation(clubId, await getSetting(db, "bot.formations"));
}
