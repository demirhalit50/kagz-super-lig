import {
  LOAN_PLAN_LABELS,
  loanInstallment,
  loanTotalDue,
  validLoanAmount,
  type LOAN_ERROR_CODES,
  type Loan,
  type LoanState,
  type LoanTerms,
  type RepayLoanBody,
  type TakeLoanBody,
} from "@kagz/shared";
import { and, eq, max, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { clubs, fixtures, loanMatches, loans, news, pointDeductions } from "../db/schema";
import { HttpError } from "../http/errors";
import { getSetting } from "../settings/service";
import { SYSTEM_NEWS_AUTHOR } from "./big-moments";
import { isExhibition, leagueOnly } from "./competition";
import { seasonState } from "./contracts";
import { addTransaction, blockedOf } from "./finance";

/**
 * Kredi (GAME_DESIGN › Stadyum ve ekonomi › Kredi; kullanıcı isteği, 2026-12-07).
 *
 * - Menajerli kulüp aynı anda tek kredi çeker; para hemen bütçeye girer (`loan`).
 * - Kulübün her lig ve kupa maçından sonra (dostluk sayılmaz) `settleLoansAfterFixture`: taksitli
 *   planda taksit kesilir (yetmezse gecikmiş taksit), vade dolduysa kalan borç çekilir; yine borç
 *   kalırsa puan cezası, transfer yasağı ve ek süre.
 * - Ödemeler kullanılabilir bütçeden (bütçe − açık artırma blokesi) yapılır; bütçe eksiye inmez.
 */

type LoanRow = typeof loans.$inferSelect;

const loanError = (code: (typeof LOAN_ERROR_CODES)[number], message: string) =>
  new HttpError(409, code, message);

export async function loanTerms(db: Db): Promise<LoanTerms> {
  return {
    maxAmount: await getSetting(db, "loan.maxAmount"),
    step: await getSetting(db, "loan.step"),
    interestRate: await getSetting(db, "loan.interestRate"),
    termMatches: await getSetting(db, "loan.termMatches"),
    graceMatches: await getSetting(db, "loan.graceMatches"),
    penaltyPoints: await getSetting(db, "loan.penaltyPoints"),
  };
}

/** Transfer yasağı: gecikmiş taksit ya da vadesi geçmiş (cezalı) borç varken. */
const banned = (l: Pick<LoanRow, "status" | "remaining" | "overdue" | "penalties">) =>
  l.status === "active" && l.remaining > 0 && (l.overdue > 0 || l.penalties > 0);

function toLoan(l: LoanRow): Loan {
  return {
    id: l.id,
    plan: l.plan,
    principal: l.principal,
    totalDue: l.totalDue,
    remaining: l.remaining,
    overdue: l.overdue,
    installment: l.installment,
    matchesPlayed: l.matchesPlayed,
    dueAfterMatches: l.dueAfterMatches,
    penalties: l.penalties,
    transferBan: banned(l),
    takenAt: l.takenAt.toISOString(),
  };
}

async function activeLoan(db: Db, clubId: string, lock = false): Promise<LoanRow | undefined> {
  const q = db
    .select()
    .from(loans)
    .where(and(eq(loans.clubId, clubId), eq(loans.status, "active")));
  const [row] = lock ? await q.for("update") : await q;
  return row;
}

/** Kullanılabilir bütçe: bütçe − açık artırmada önde olunan teklifler (eksi değil). */
async function availableOf(db: Db, clubId: string): Promise<number> {
  const [club] = await db.select({ budget: clubs.budget }).from(clubs).where(eq(clubs.id, clubId));
  return Math.max(0, (club?.budget ?? 0) - (await blockedOf(db, clubId)));
}

export async function loanState(db: Db, clubId: string): Promise<LoanState> {
  const loan = await activeLoan(db, clubId);
  return {
    loan: loan ? toLoan(loan) : null,
    terms: await loanTerms(db),
    available: await availableOf(db, clubId),
  };
}

/** Kulüp kredi borcu yüzünden transfer yasaklı mı (açık artırma ve takas denetimleri). */
export async function transferBanned(db: Db, clubId: string): Promise<boolean> {
  const loan = await activeLoan(db, clubId);
  return loan ? banned(loan) : false;
}

const lockClub = (tx: Db, clubId: string) =>
  tx.execute(sql`select id from clubs where id = ${clubId} for update`);

/** Kredi çek. Çağıran kulübün sahibi olduğunu denetlemiştir. */
export async function takeLoan(
  db: Db,
  clubId: string,
  body: TakeLoanBody,
  now: Date,
): Promise<LoanState> {
  return db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    await lockClub(tx, clubId);
    const [club] = await tx.select({ isBot: clubs.isBot }).from(clubs).where(eq(clubs.id, clubId));
    if (!club) throw new HttpError(404, "not_found", "Kulüp bulunamadı");
    if (club.isBot) throw new HttpError(403, "forbidden", "Bot kulüp kredi çekemez");
    if (await activeLoan(tx, clubId, true)) {
      throw loanError("loan_active", "Süren bir kredin var");
    }
    const terms = await loanTerms(tx);
    if (!validLoanAmount(body.amount, terms)) {
      throw loanError("invalid_amount", "Tutar adım ya da sınırların dışında");
    }
    const totalDue = loanTotalDue(body.amount, terms.interestRate);
    const { season } = await seasonState(tx);
    await tx.insert(loans).values({
      clubId,
      season,
      plan: body.plan,
      principal: body.amount,
      totalDue,
      remaining: totalDue,
      installment: body.plan === "installments" ? loanInstallment(totalDue, terms.termMatches) : 0,
      termMatches: terms.termMatches,
      dueAfterMatches: terms.termMatches,
      graceMatches: terms.graceMatches,
      penaltyPoints: terms.penaltyPoints,
      takenAt: now,
    });
    await addTransaction(tx, {
      clubId,
      amount: body.amount,
      kind: "loan",
      description: `Kredi çekildi: ${LOAN_PLAN_LABELS[body.plan].toLocaleLowerCase("tr")}`,
      season,
      reference: "loan",
      at: now,
    });
    return loanState(tx, clubId);
  });
}

/** Erken ödeme (bir kısmı ya da tamamı). Taksitli planda önce gecikmiş taksit kapanır. */
export async function repayLoan(
  db: Db,
  clubId: string,
  body: RepayLoanBody,
  now: Date,
): Promise<LoanState> {
  return db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    await lockClub(tx, clubId);
    const loan = await activeLoan(tx, clubId, true);
    if (!loan) throw loanError("no_loan", "Ödenecek kredi yok");
    if (body.amount > loan.remaining) {
      throw loanError("invalid_amount", "Kalan borçtan fazla ödenemez");
    }
    if (body.amount > (await availableOf(tx, clubId))) {
      throw loanError("insufficient_funds", "Kullanılabilir bütçe yetmiyor");
    }
    const { season } = await seasonState(tx);
    await addTransaction(tx, {
      clubId,
      amount: -body.amount,
      kind: "loanRepayment",
      description: body.amount === loan.remaining ? "Kredi kapatıldı" : "Kredi erken ödemesi",
      season,
      reference: `loan:${loan.id}`,
      at: now,
    });
    await saveLoan(tx, loan, {
      remaining: loan.remaining - body.amount,
      overdue: Math.max(0, loan.overdue - body.amount),
      now,
    });
    return loanState(tx, clubId);
  });
}

async function saveLoan(
  tx: Db,
  loan: LoanRow,
  next: Partial<Pick<LoanRow, "matchesPlayed" | "dueAfterMatches" | "penalties">> & {
    remaining: number;
    overdue: number;
    now: Date;
  },
): Promise<void> {
  const { now, ...fields } = next;
  const repaid = fields.remaining <= 0;
  await tx
    .update(loans)
    .set({
      ...fields,
      remaining: Math.max(0, fields.remaining),
      overdue: repaid ? 0 : fields.overdue,
      ...(repaid ? { status: "repaid" as const, repaidAt: now } : {}),
    })
    .where(eq(loans.id, loan.id));
}

/** Sezonun son oynanmış lig haftası (kupa maçında düşen cezanın tablodaki yeri). */
async function lastLeagueRound(tx: Db, season: number): Promise<number> {
  const [row] = await tx
    .select({ round: max(fixtures.round) })
    .from(fixtures)
    .where(and(eq(fixtures.season, season), eq(fixtures.status, "played"), leagueOnly()));
  return row?.round ?? 0;
}

type SettledFixture = Pick<
  typeof fixtures.$inferSelect,
  "id" | "season" | "round" | "competition" | "homeClubId" | "awayClubId" | "scheduledAt"
>;

/**
 * Maçtan sonra iki kulübün kredisi (lig ve kupa; dostluk ve turnuva sayılmaz). Kredi maçın saatinden sonra
 * çekildiyse sayılmaz; aynı maç bir krediye bir kez sayılır (`loan_matches`).
 */
export async function settleLoansAfterFixture(
  tx: Db,
  fixture: SettledFixture,
  at: Date,
): Promise<void> {
  if (isExhibition(fixture.competition)) return;
  for (const clubId of [fixture.homeClubId, fixture.awayClubId]) {
    const loan = await activeLoan(tx, clubId, true);
    if (!loan || loan.takenAt > fixture.scheduledAt) continue;
    const counted = await tx
      .insert(loanMatches)
      .values({ loanId: loan.id, fixtureId: fixture.id, createdAt: at })
      .onConflictDoNothing()
      .returning({ loanId: loanMatches.loanId });
    if (counted.length === 0) continue;
    await settleOne(tx, loan, fixture, at);
  }
}

async function settleOne(tx: Db, loan: LoanRow, fixture: SettledFixture, at: Date) {
  const matchesPlayed = loan.matchesPlayed + 1;
  let { remaining, overdue, dueAfterMatches, penalties } = loan;
  const collect = async (wanted: number, description: string): Promise<number> => {
    const pay = Math.min(wanted, await availableOf(tx, loan.clubId));
    if (pay > 0) {
      await addTransaction(tx, {
        clubId: loan.clubId,
        amount: -pay,
        kind: "loanRepayment",
        description,
        season: fixture.season,
        reference: `loan:${loan.id}:${fixture.id}`,
        at,
      });
    }
    return pay;
  };

  // Taksitli: asıl vade boyunca her maç bir taksit (önce gecikmiş olan).
  if (loan.plan === "installments" && remaining > 0 && matchesPlayed <= loan.termMatches) {
    const due = Math.min(remaining, overdue + loan.installment);
    const paid = await collect(due, `Kredi taksiti (${matchesPlayed}/${loan.termMatches})`);
    remaining -= paid;
    overdue = due - paid;
  }

  // Vade (ya da ek süre) doldu: kalan borç çekilir; yine kalırsa ceza.
  if (matchesPlayed >= dueAfterMatches && remaining > 0) {
    const paid = await collect(remaining, "Kredi vadesi doldu: kalan borç");
    remaining -= paid;
    overdue = loan.plan === "installments" ? remaining : 0;
    if (remaining > 0) {
      penalties += 1;
      dueAfterMatches = matchesPlayed + loan.graceMatches;
      await penalize(tx, loan, fixture, at);
    }
  }

  await saveLoan(tx, loan, {
    remaining,
    overdue,
    matchesPlayed,
    dueAfterMatches,
    penalties,
    now: at,
  });
}

/** Puan cezası ve haber (GAME_DESIGN › Kredi › Ödenmezse). */
async function penalize(tx: Db, loan: LoanRow, fixture: SettledFixture, at: Date) {
  const round =
    fixture.competition === "league" ? fixture.round : await lastLeagueRound(tx, fixture.season);
  await tx.insert(pointDeductions).values({
    season: fixture.season,
    clubId: loan.clubId,
    points: loan.penaltyPoints,
    round,
    reason: "Kredi borcu vadesinde ödenmedi",
    loanId: loan.id,
    createdAt: at,
  });
  const [club] = await tx.select({ name: clubs.name }).from(clubs).where(eq(clubs.id, loan.clubId));
  const name = club?.name ?? "Kulüp";
  await tx.insert(news).values({
    kind: "headline",
    title: `Puan cezası: ${name}`,
    body:
      `${name}, ligden aldığı krediyi vadesinde ödeyemedi. Lig puanından ${loan.penaltyPoints} ` +
      `puan silindi ve borcunu bitirene kadar transfer yasağı başladı.`,
    author: SYSTEM_NEWS_AUTHOR,
    source: "system",
    clubIds: [loan.clubId],
    createdAt: at,
  });
}
