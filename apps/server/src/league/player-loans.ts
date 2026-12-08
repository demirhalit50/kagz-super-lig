import type { ActiveLoan } from "@kagz/shared";
import { and, asc, eq, gte, isNull, lte, or, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { clubs, playerLoans, players, playingTimeRequests, seasons } from "../db/schema";
import type { LoanRules } from "../domain/player-loans";
import { rowToPublic } from "../domain/players";
import type { PotentialView } from "../domain/potential";
import { dropFromLineup } from "../domain/youth";
import { queueClubEmails } from "../mail/notifications";
import { getSetting } from "../settings/service";
import { freeShirtNumber } from "./auction";
import { seasonState } from "./contracts";
import { dropFromTactic } from "./squad-tactic";

/**
 * Kiralık oyuncu (GAME_DESIGN › Kiralık oyuncu; shared `trade.ts` › Kiralama). Kulüp kredisiyle
 * (`loans.ts`) ilgisi yok. Teklif, onay ve denetimler takas akışındadır (`trades.ts`); burada
 * kiralamanın kaydı, sayımı ve sezon sonu dönüşü var.
 *
 * Kiralık oyuncu kiralayanın A takımındadır (`players.clubId`): maaşını kiralayan öder, kadro
 * sınırına ve maaş tavanına orada sayılır, orada gelişir. `players.loanFromClubId` /
 * `loanUntilSeason` işaretidir; geri dönüşte geri konacak değerler `player_loans`'tadır.
 */

type PlayerRow = typeof players.$inferSelect;
type LoanRow = typeof playerLoans.$inferSelect;

export async function loanRules(db: Db): Promise<LoanRules> {
  return {
    maxAge: await getSetting(db, "loanPlayer.maxAge"),
    maxIn: await getSetting(db, "loanPlayer.maxIn"),
    maxOut: await getSetting(db, "loanPlayer.maxOut"),
  };
}

/**
 * Şimdi yapılan kiralamanın biteceği sezon: transfer döneminin sezonu. İçinde bulunulan sezon
 * kapandıysa ya da iptal edildiyse (sezon sonu işi yeni sezon başlarken çalışır) sıradaki sezon:
 * yoksa kiralama başlamadan biterdi.
 */
export async function loanSeason(db: Db, window: { season: number } | null): Promise<number> {
  const state = await seasonState(db);
  const [row] = await db
    .select({ endedAt: seasons.endedAt, cancelledAt: seasons.cancelledAt })
    .from(seasons)
    .where(eq(seasons.season, state.season));
  const over = row != null && (row.endedAt !== null || row.cancelledAt !== null);
  return Math.max(window?.season ?? 0, over ? state.season + 1 : state.season);
}

/** Kulübün süren kiralamaları: kiraladığı (`in`) ve kiraya verdiği (`out`) oyuncu sayısı. */
export async function loanCounts(db: Db, clubId: string): Promise<{ in: number; out: number }> {
  const rows = await db
    .select({ owner: playerLoans.ownerClubId, borrower: playerLoans.borrowerClubId })
    .from(playerLoans)
    .where(
      and(
        isNull(playerLoans.returnedAt),
        or(eq(playerLoans.ownerClubId, clubId), eq(playerLoans.borrowerClubId, clubId)),
      ),
    );
  return {
    in: rows.filter((r) => r.borrower === clubId).length,
    out: rows.filter((r) => r.owner === clubId).length,
  };
}

/** Kulübün süren kiralamaları (shared `ActiveLoan`): önce kiraladıkları, sonra kiraya verdikleri. */
export async function activeLoans(
  db: Db,
  clubId: string,
  view: PotentialView,
): Promise<ActiveLoan[]> {
  const rows = await db
    .select({ loan: playerLoans, player: players })
    .from(playerLoans)
    .innerJoin(players, eq(players.id, playerLoans.playerId))
    .where(
      and(
        isNull(playerLoans.returnedAt),
        or(eq(playerLoans.ownerClubId, clubId), eq(playerLoans.borrowerClubId, clubId)),
      ),
    )
    .orderBy(asc(playerLoans.startedAt), asc(playerLoans.id));
  const view_ = (r: (typeof rows)[number]): ActiveLoan => ({
    player: rowToPublic(r.player, view),
    ownerClubId: r.loan.ownerClubId,
    borrowerClubId: r.loan.borrowerClubId,
    untilSeason: r.loan.season,
    startedAt: r.loan.startedAt.toISOString(),
  });
  return [
    ...rows.filter((r) => r.loan.borrowerClubId === clubId),
    ...rows.filter((r) => r.loan.borrowerClubId !== clubId),
  ].map(view_);
}

/**
 * Kiralamayı kaydeder ve oyuncuyu işaretler. Oyuncuyu kiralayanın A takımına taşımak (kulüp, kadro,
 * forma numarası, sahibinin kayıtlı taktiği) çağıranın işidir (`trades.ts` › `acceptTrade`).
 * `player`: taşınmadan önceki satır (geldiği kadro, sahibindeki maaş ve sözleşme oradan saklanır).
 */
export async function startLoan(
  tx: Db,
  loan: {
    player: PlayerRow;
    ownerClubId: string;
    borrowerClubId: string;
    season: number;
    /** Kiralayanın ödeyeceği maaş (`loanSalary`). */
    salary: number;
    tradeId: string | null;
    now: Date;
  },
): Promise<void> {
  const { player, ownerClubId, borrowerClubId, season, salary, tradeId, now } = loan;
  await tx.insert(playerLoans).values({
    playerId: player.id,
    ownerClubId,
    borrowerClubId,
    season,
    fromSquad: player.squad,
    ownerSalary: player.salary,
    ownerContractUntilSeason: player.contractUntilSeason,
    tradeId,
    startedAt: now,
  });
  await tx
    .update(players)
    .set({ loanFromClubId: ownerClubId, loanUntilSeason: season, salary, updatedAt: now })
    .where(eq(players.id, player.id));
  // "Süre istiyor" etiketi kulüpten ayrılınca kalkar (GAME_DESIGN › Süre isteyen oyuncu): satır
  // silinmezse oyuncu sezon sonunda döndüğünde eski etiket yeniden görünürdü.
  await tx.delete(playingTimeRequests).where(eq(playingTimeRequests.playerId, player.id));
  if (player.squad === "paf") {
    const [club] = await tx
      .select({ lineup: clubs.youthLineup })
      .from(clubs)
      .where(eq(clubs.id, ownerClubId));
    if (club?.lineup) {
      await tx
        .update(clubs)
        .set({ youthLineup: dropFromLineup(club.lineup, player.id) })
        .where(eq(clubs.id, ownerClubId));
    }
  }
}

/**
 * Kiralamayı bitirir. Oyuncu hâlâ kiralayandaysa sahibine, geldiği kadroya (A takım / PAF) ve kendi
 * maaşıyla sözleşmesine döner; forma numarası sahibinde boşsa kalır, değilse en küçük boş numara
 * (PAF'ta numara yok). Kadro sınırı dönüşte aranmaz: oyuncu zaten o kulübündür. Oyuncu artık
 * kiralayanda değilse (admin başka kulübe taşıdı, kulüpsüz bıraktı) yalnızca işaret kalkar.
 * @returns Oyuncu sahibine döndüyse true.
 */
async function endLoan(tx: Db, loan: LoanRow, player: PlayerRow, now: Date): Promise<boolean> {
  await tx.update(playerLoans).set({ returnedAt: now }).where(eq(playerLoans.id, loan.id));
  const atBorrower = player.clubId === loan.borrowerClubId && player.retiredSeason === null;
  if (!atBorrower) {
    await tx
      .update(players)
      .set({ loanFromClubId: null, loanUntilSeason: null, updatedAt: now })
      .where(eq(players.id, player.id));
    return false;
  }
  await tx
    .update(players)
    .set({
      clubId: loan.ownerClubId,
      squad: loan.fromSquad,
      shirtNumber: null,
      salary: loan.ownerSalary,
      contractUntilSeason: loan.ownerContractUntilSeason,
      loanFromClubId: null,
      loanUntilSeason: null,
      updatedAt: now,
    })
    .where(eq(players.id, player.id));
  if (loan.fromSquad === "first") {
    const [taken] = player.shirtNumber
      ? await tx
          .select({ id: players.id })
          .from(players)
          .where(
            and(eq(players.clubId, loan.ownerClubId), eq(players.shirtNumber, player.shirtNumber)),
          )
      : [];
    await tx
      .update(players)
      .set({
        shirtNumber:
          player.shirtNumber && !taken
            ? player.shirtNumber
            : await freeShirtNumber(tx, loan.ownerClubId),
      })
      .where(eq(players.id, player.id));
  }
  await dropFromTactic(tx, loan.borrowerClubId, player.id);
  return true;
}

/**
 * Sezon sonu dönüşü (`seasonEndInTx`; yaşlanma ve sözleşme işlemlerinden ÖNCE): `season` ve
 * öncesinde biten kiralamaların oyuncuları kulüplerine döner. Kulübün durumu (bot oldu, menajersiz
 * kaldı, çöp kutusunda) dönüşü engellemez: oyuncu sahibinindir. İki kulübe mesaj gider.
 * @returns Dönenler: "Ad Soyad (Kiralayan → Sahibi)".
 */
export async function returnLoanedPlayers(tx: Db, season: number, now: Date): Promise<string[]> {
  const rows = await tx
    .select({ loan: playerLoans, player: players })
    .from(playerLoans)
    .innerJoin(players, eq(players.id, playerLoans.playerId))
    .where(and(isNull(playerLoans.returnedAt), lte(playerLoans.season, season)))
    .orderBy(asc(playerLoans.startedAt), asc(playerLoans.id));
  if (rows.length === 0) return [];
  const nameOf = new Map(
    (await tx.select({ id: clubs.id, name: clubs.name }).from(clubs)).map((c) => [c.id, c.name]),
  );
  const returned: string[] = [];
  for (const { loan, player } of rows) {
    if (!(await endLoan(tx, loan, player, now))) continue;
    const name = `${player.firstName} ${player.lastName}`;
    const owner = nameOf.get(loan.ownerClubId) ?? "?";
    const borrower = nameOf.get(loan.borrowerClubId) ?? "?";
    returned.push(`${name} (${borrower} → ${owner})`);
    await queueClubEmails(tx, [
      {
        clubId: loan.ownerClubId,
        topic: "squad",
        key: `loan:${loan.id}:returned`,
        title: `Kiralık oyuncun döndü: ${name}`,
        body: `${name}, ${borrower} kulübündeki kiralık süresi bittiği için ${loan.fromSquad === "paf" ? "PAF takımına" : "kadrona"} döndü.`,
        path: "/club",
      },
      {
        clubId: loan.borrowerClubId,
        topic: "squad",
        key: `loan:${loan.id}:returned`,
        title: `Kiralık oyuncu kulübüne döndü: ${name}`,
        body: `${name} kiralık süresi bittiği için ${owner} kulübüne döndü.`,
        path: "/club",
      },
    ]);
  }
  return returned;
}

/**
 * Admin düzeltmesi oyuncuyu başka kulübe taşıdığında ya da kulüpsüz bıraktığında (çağıran oyuncunun
 * kulübünü ÖNCE değiştirir): süren kiralaması kapanır, işareti kalkar; oyuncu sahibine dönmez.
 */
export async function closeLoanOf(tx: Db, playerId: string, now: Date): Promise<boolean> {
  const [row] = await tx
    .select({ loan: playerLoans, player: players })
    .from(playerLoans)
    .innerJoin(players, eq(players.id, playerLoans.playerId))
    .where(and(eq(playerLoans.playerId, playerId), isNull(playerLoans.returnedAt)));
  if (!row) return false;
  await tx.update(playerLoans).set({ returnedAt: now }).where(eq(playerLoans.id, row.loan.id));
  await tx
    .update(players)
    .set({ loanFromClubId: null, loanUntilSeason: null, updatedAt: now })
    .where(eq(players.id, playerId));
  return true;
}

/**
 * İptal edilen sezon numarası yeniden kullanılınca (`season-reuse.ts`): süren kiralamalar yeni
 * numaralı sezonun sonuna kadar sürer; sahibindeki sözleşme bitişi de öteki sözleşmeler gibi
 * aradaki fark kadar geri kayar.
 */
export async function shiftLoanSeasons(tx: Db, target: number, latest: number): Promise<void> {
  const delta = latest - target;
  if (delta <= 0) return;
  await tx
    .update(playerLoans)
    .set({ season: target })
    .where(and(isNull(playerLoans.returnedAt), gte(playerLoans.season, target)));
  await tx
    .update(players)
    .set({ loanUntilSeason: target })
    .where(gte(players.loanUntilSeason, target));
  await tx
    .update(playerLoans)
    .set({ ownerContractUntilSeason: sql`${playerLoans.ownerContractUntilSeason} - ${delta}` })
    .where(and(isNull(playerLoans.returnedAt), gte(playerLoans.ownerContractUntilSeason, latest)));
}
