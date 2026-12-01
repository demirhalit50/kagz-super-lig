import { computeCurrentAbility } from "@kagz/engine";
import { contract, type Attributes, type Club } from "@kagz/shared";
import { and, eq, ne, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { writeAudit } from "../audit/audit";
import type { Db } from "../db/client";
import { clubs, players, tactics, users } from "../db/schema";
import { rowToInternal, toPublicPlayer } from "../domain/players";
import { repairTactic } from "../domain/tactics";
import { HttpError, notFound } from "../http/errors";
import { registerRoute } from "../http/route";
import { getSetting } from "../settings/service";
import { clubColumns } from "./clubs";

type Flat = Record<string, unknown>;

/** Özellikleri `passing: 14` gibi düz anahtarlara açar (özellik adları gruplar arasında tekildir). */
const flatAttributes = (a: Attributes): Flat => Object.assign({}, ...Object.values(a)) as Flat;

const noChanges = () => new HttpError(400, "no_changes", "Hiçbir alan değişmedi");

/**
 * Kulüpten ayrılan oyuncuyu kulübün kayıtlı taktiğinden çıkarır: yuvası en uygun oyuncuyla dolar,
 * gerisi (formasyon, roller, talimatlar) korunur. 11 kişi kalmadıysa kayıt silinir (maçta otomatik
 * dizilim kurulur).
 */
async function dropFromTactic(tx: Db, clubId: string, playerId: string) {
  const [row] = await tx.select().from(tactics).where(eq(tactics.clubId, clubId));
  if (!row) return;
  const inTactic =
    row.tactic.lineup.some((s) => s.playerId === playerId) || row.tactic.bench.includes(playerId);
  if (!inTactic) return;
  const squad = await tx
    .select()
    .from(players)
    .where(and(eq(players.clubId, clubId), eq(players.squad, "first")));
  if (squad.length < 11) {
    await tx.delete(tactics).where(eq(tactics.clubId, clubId));
    return;
  }
  await tx
    .update(tactics)
    .set({ tactic: repairTactic(row.tactic, squad.map(rowToInternal)) })
    .where(eq(tactics.clubId, clubId));
}

/**
 * Süper admin düzeltme uçları (sözleşme: shared `admin.ts`). Yalnızca AÇIK veriler değişir; her
 * değişiklik önceki ve sonraki değerle, aynı transaction içinde herkese açık işlem kaydına yazılır
 * (Değişmez kural 5). Kayıtta yalnızca değişen alanlar bulunur.
 */
export function adminCorrectionRoutes(app: FastifyInstance, { db }: AppDeps) {
  registerRoute(app, contract.adminUpdatePlayer, async ({ params, body, user }) => {
    const { changes, reason } = body;
    const width = await getSetting(db, "potential.placeholderRangeWidth");
    return db.transaction(async (transaction) => {
      const tx = transaction as unknown as Db;
      await tx.execute(sql`select id from players where id = ${params.playerId} for update`);
      const [row] = await tx.select().from(players).where(eq(players.id, params.playerId));
      if (!row) throw notFound("Oyuncu");

      const clubName = async (id: string | null) => {
        if (id === null) return "Serbest";
        const [club] = await tx.select({ name: clubs.name }).from(clubs).where(eq(clubs.id, id));
        if (!club) throw notFound("Kulüp");
        return club.name;
      };

      const before: Flat = {};
      const after: Flat = {};
      const { attributes, clubId, ...plain } = changes;
      for (const [key, value] of Object.entries(plain)) {
        const old = row[key as keyof typeof plain];
        if (old === value) continue;
        before[key] = old;
        after[key] = value;
      }
      if (clubId !== undefined && clubId !== row.clubId) {
        // Kulüp, kayıtta herkesin okuyabileceği adıyla yazılır.
        before.club = await clubName(row.clubId);
        after.club = await clubName(clubId);
      }
      if (attributes) {
        const old = flatAttributes(row.attributes);
        for (const [key, value] of Object.entries(flatAttributes(attributes))) {
          if (old[key] === value) continue;
          before[key] = old[key];
          after[key] = value;
        }
      }
      if (Object.keys(after).length === 0) throw noChanges();

      const next = {
        ...row,
        ...plain,
        ...(clubId !== undefined ? { clubId } : {}),
        ...(attributes ? { attributes } : {}),
      };
      if (next.shirtNumber !== null && next.clubId !== null) {
        // Aynı kulüpte eşzamanlı iki düzeltme aynı numarayı alamasın.
        await tx.execute(sql`select id from clubs where id = ${next.clubId} for update`);
        const [taken] = await tx
          .select({ id: players.id })
          .from(players)
          .where(
            and(
              eq(players.clubId, next.clubId),
              eq(players.shirtNumber, next.shirtNumber),
              ne(players.id, row.id),
            ),
          )
          .limit(1);
        if (taken) {
          throw new HttpError(409, "shirt_number_taken", "Bu forma numarası kulüpte kullanılıyor");
        }
      }
      // MY, özelliklerin mevkiye göre ağırlıklı ortalamasıdır: özellik ya da mevki değişince
      // yeniden hesaplanır. Potansiyel gizli kalır ve bu uçla değişmez; tek istisna MY'nin onu
      // aşması: potansiyel MY'nin altında olamayacağı için MY'ye çekilir.
      if (attributes || plain.position !== undefined) {
        next.currentAbility = computeCurrentAbility(next.attributes, next.position);
        next.potential = Math.max(row.potential, next.currentAbility);
        if (next.currentAbility !== row.currentAbility) {
          before.currentAbility = row.currentAbility;
          after.currentAbility = next.currentAbility;
        }
      }

      await tx
        .update(players)
        .set({
          firstName: next.firstName,
          lastName: next.lastName,
          age: next.age,
          position: next.position,
          shirtNumber: next.shirtNumber,
          clubId: next.clubId,
          personality: next.personality,
          attributes: next.attributes,
          currentAbility: next.currentAbility,
          potential: next.potential,
          updatedAt: new Date(),
        })
        .where(eq(players.id, row.id));
      if (row.clubId !== null && next.clubId !== row.clubId) {
        await dropFromTactic(tx, row.clubId, row.id);
      }
      await writeAudit(tx, {
        actor: user,
        action: "player.update",
        target: row.id,
        before,
        after: { ...after, player: `${next.firstName} ${next.lastName}`, reason },
      });
      return toPublicPlayer(rowToInternal(next), width);
    });
  });

  registerRoute(app, contract.adminUpdateClub, async ({ params, body, user }) => {
    const { changes, reason } = body;
    return db.transaction(async (transaction) => {
      const tx = transaction as unknown as Db;
      // Ad denetimi ile yazma arasına başka bir düzeltme girmesin: kulüpler sırayla işlenir.
      await tx.execute(sql`select id from clubs order by id for update`);
      const all = await tx.select().from(clubs);
      const row = all.find((c) => c.id === params.clubId);
      if (!row) throw notFound("Kulüp");

      const before: Flat = {};
      const after: Flat = {};
      for (const [key, value] of Object.entries(changes)) {
        const old = row[key as keyof typeof changes];
        if (old === value) continue;
        before[key] = old;
        after[key] = value;
      }
      if (Object.keys(after).length === 0) throw noChanges();

      // Ad ve kısaltma ligde tekildir (büyük/küçük harf ayrımı olmadan, Türkçe harflerle).
      const same = (a: string, b: string) =>
        a.toLocaleLowerCase("tr") === b.toLocaleLowerCase("tr");
      const taken = all.some(
        (c) =>
          c.id !== row.id &&
          ((changes.name !== undefined && same(c.name, changes.name)) ||
            (changes.shortName !== undefined && same(c.shortName, changes.shortName))),
      );
      if (taken) {
        throw new HttpError(409, "club_name_taken", "Bu ad ya da kısaltma başka bir kulüpte");
      }

      await tx.update(clubs).set(changes).where(eq(clubs.id, row.id));
      await writeAudit(tx, {
        actor: user,
        action: "club.update",
        target: row.id,
        before,
        after: { ...after, reason },
      });
      const [club] = await tx
        .select(clubColumns)
        .from(clubs)
        .leftJoin(users, eq(users.id, clubs.ownerUserId))
        .where(eq(clubs.id, row.id));
      return club as Club;
    });
  });
}
