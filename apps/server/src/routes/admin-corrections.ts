import { computeCurrentAbility } from "@kagz/engine";
import { contract, type AttributeKey, type Attributes } from "@kagz/shared";
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../app";
import { writeAudit } from "../audit/audit";
import type { Db } from "../db/client";
import { auctionLots, auctions, clubs, players, tactics, users } from "../db/schema";
import { clubNameTaken } from "../domain/clubs";
import { isOnLoan } from "../domain/player-loans";
import { rowToPublic } from "../domain/players";
import { HttpError, notFound } from "../http/errors";
import { registerRoute } from "../http/route";
import { seasonState, summaryOf } from "../league/contracts";
import { addTransaction } from "../league/finance";
import { closeLoanOf } from "../league/player-loans";
import { viewerPotentialView } from "../league/scouting";
import { dropFromTactic } from "../league/squad-tactic";
import { clubColumns, toClub } from "./clubs";

type Flat = Record<string, unknown>;

/** Özellikleri `passing: 14` gibi düz anahtarlara açar (özellik adları gruplar arasında tekildir). */
const flatAttributes = (a: Attributes): Flat => Object.assign({}, ...Object.values(a)) as Flat;

const noChanges = () => new HttpError(400, "no_changes", "Hiçbir alan değişmedi");

/**
 * Süper admin düzeltme uçları (sözleşme: shared `admin.ts`). Yalnızca AÇIK veriler değişir; her
 * değişiklik önceki ve sonraki değerle, aynı transaction içinde herkese açık işlem kaydına yazılır
 * (Değişmez kural 5). Kayıtta yalnızca değişen alanlar bulunur.
 */
export function adminCorrectionRoutes(app: FastifyInstance, { db }: AppDeps) {
  registerRoute(app, contract.adminUpdatePlayer, async ({ params, body, user }) => {
    const { changes, reason } = body;
    const view = await viewerPotentialView(db, user?.clubId);
    return db.transaction(async (transaction) => {
      const tx = transaction as unknown as Db;
      await tx.execute(sql`select id from players where id = ${params.playerId} for update`);
      const [row] = await tx.select().from(players).where(eq(players.id, params.playerId));
      if (!row) throw notFound("Oyuncu");
      if (row.retiredSeason !== null) {
        throw new HttpError(409, "player_retired", "Emekli olmuş oyuncunun verisi düzeltilemez");
      }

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
      // Kiralık oyuncu başka kulübe taşınırsa (ya da kulüpsüz kalırsa) kiralaması kapanır: sezon
      // sonunda sahibine dönmez (GAME_DESIGN › Kiralık oyuncu; league/player-loans.ts).
      const loanEnds = isOnLoan(row) && clubId !== undefined && clubId !== row.clubId;
      if (loanEnds) {
        before.loanFrom = await clubName(row.loanFromClubId);
        after.loanFrom = null;
      }
      // Admin tam puanı (1–20) yazar. Değişen özelliğin ara puanı sıfırlanır: ekranda admin'in
      // yazdığı değer aynen görünsün (GAME_DESIGN › Oyuncu modeli › Ara puanlar). Ham ilerleme
      // gizlidir, kayda yazılmaz.
      const attributeProgress = { ...row.attributeProgress };
      if (attributes) {
        const old = flatAttributes(row.attributes);
        for (const [key, value] of Object.entries(flatAttributes(attributes))) {
          if (old[key] === value) continue;
          before[key] = old[key];
          after[key] = value;
          attributeProgress[key as AttributeKey] = 0;
        }
      }
      if (Object.keys(after).length === 0) throw noChanges();

      const next = {
        ...row,
        ...plain,
        ...(clubId !== undefined ? { clubId } : {}),
        ...(attributes ? { attributes, attributeProgress } : {}),
        ...(loanEnds ? { loanFromClubId: null, loanUntilSeason: null } : {}),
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
          attributeProgress: next.attributeProgress,
          currentAbility: next.currentAbility,
          potential: next.potential,
          updatedAt: new Date(),
        })
        .where(eq(players.id, row.id));
      if (row.clubId !== null && next.clubId !== row.clubId) {
        await dropFromTactic(tx, row.clubId, row.id);
      }
      if (loanEnds) await closeLoanOf(tx, row.id, new Date());
      await writeAudit(tx, {
        actor: user,
        action: "player.update",
        target: row.id,
        before,
        after: { ...after, player: `${next.firstName} ${next.lastName}`, reason },
      });
      return rowToPublic(next, view);
    });
  });

  /**
   * Bütçe düzeltmesi (kullanıcı isteği, 2026-12-21; GAME_DESIGN › Admin paneli): gerekçeyle para
   * eklenir ya da düşülür. Kulübün bütçe hareketlerine `adminAdjustment` olarak, herkese açık işlem
   * kaydına önceki ve sonraki bütçeyle `club.budget` olarak yazılır. Bütçe eksiye düşebilir.
   */
  registerRoute(app, contract.adminAdjustClubBudget, async ({ params, body, user }) => {
    return db.transaction(async (transaction) => {
      const tx = transaction as unknown as Db;
      await tx.execute(sql`select id from clubs where id = ${params.clubId} for update`);
      const [club] = await tx
        .select({
          id: clubs.id,
          name: clubs.name,
          budget: clubs.budget,
          deletedAt: clubs.deletedAt,
        })
        .from(clubs)
        .where(eq(clubs.id, params.clubId));
      if (!club || club.deletedAt !== null) throw notFound("Kulüp");
      const state = await seasonState(tx);
      await addTransaction(tx, {
        clubId: club.id,
        amount: body.amount,
        kind: "adminAdjustment",
        description: `Admin düzeltmesi: ${body.reason}`,
        season: state.season,
      });
      await writeAudit(tx, {
        actor: user,
        action: "club.budget",
        target: club.id,
        before: { budget: club.budget },
        after: {
          budget: club.budget + body.amount,
          amount: body.amount,
          club: club.name,
          reason: body.reason,
        },
      });
      return summaryOf(tx, club.id);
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

      // Ad, ligdeki (çöp kutusunda olmayan) kulüpler arasında tekildir.
      const taken = clubNameTaken(
        all.filter((c) => c.deletedAt === null),
        changes,
        row.id,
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
      return toClub(club!);
    });
  });

  /**
   * Kulübü bota devret (GAME_DESIGN › Ayrılan menajer). Kadro, bütçe, tesisler, antrenör ve fikstür
   * olduğu gibi kalır; yalnızca menajerin seçimleri temizlenir. Bot kuralları (`isBot`) bundan sonra
   * geçerlidir: sözleşmeler kendiliğinden uzar, emeklilerin yerine oyuncu gelir, taktik ve PAF
   * kadrosunu sunucu seçer.
   */
  registerRoute(app, contract.adminReleaseClub, async ({ params, body, user }) =>
    db.transaction(async (transaction) => {
      const tx = transaction as unknown as Db;
      await tx.execute(sql`select id from clubs where id = ${params.clubId} for update`);
      const [row] = await tx
        .select({
          id: clubs.id,
          ownerUserId: clubs.ownerUserId,
          isBot: clubs.isBot,
          owner: users.displayName,
        })
        .from(clubs)
        .leftJoin(users, eq(users.id, clubs.ownerUserId))
        .where(eq(clubs.id, params.clubId));
      if (!row) throw notFound("Kulüp");
      if (row.ownerUserId === null) {
        throw new HttpError(409, "club_not_managed", "Kulübün menajeri yok");
      }
      // Açık dönemde menajerin verdiği teklifler ve havuzdaki oyuncuları sürüyor: dönem bitince.
      const [open] = await tx
        .select({ id: auctions.id })
        .from(auctions)
        .where(eq(auctions.status, "open"))
        .limit(1);
      if (open) {
        throw new HttpError(
          409,
          "transfer_window_open",
          "Transfer dönemi açıkken kulüp devredilemez; dönem kapanınca yeniden dene",
        );
      }

      // Menajerin sıradaki döneme koyduğu oyuncular geri çekilir (bot oyuncu satmaz).
      const withdrawn = await tx
        .delete(auctionLots)
        .where(
          and(
            eq(auctionLots.sellerClubId, row.id),
            eq(auctionLots.origin, "listed"),
            eq(auctionLots.status, "open"),
            inArray(
              auctionLots.auctionId,
              tx.select({ id: auctions.id }).from(auctions).where(eq(auctions.status, "scheduled")),
            ),
          ),
        )
        .returning({ id: auctionLots.id });
      await tx.delete(tactics).where(eq(tactics.clubId, row.id));
      await tx
        .update(clubs)
        .set({ ownerUserId: null, isBot: true, youthLineup: null })
        .where(eq(clubs.id, row.id));
      await writeAudit(tx, {
        actor: user,
        action: "club.release",
        target: row.id,
        before: { owner: row.owner, isBot: row.isBot },
        after: {
          owner: null,
          isBot: true,
          withdrawnListings: withdrawn.length,
          reason: body.reason,
        },
      });
      const [club] = await tx
        .select(clubColumns)
        .from(clubs)
        .leftJoin(users, eq(users.id, clubs.ownerUserId))
        .where(eq(clubs.id, row.id));
      return toClub(club!);
    }),
  );
}
