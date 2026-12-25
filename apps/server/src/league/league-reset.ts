import { randomBytes } from "node:crypto";
import { balancedSquadsOfAverage } from "@kagz/engine";
import type { ResetLeagueResponse, User } from "@kagz/shared";
import { eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { writeAudit } from "../audit/audit";
import type { Db } from "../db/client";
import {
  aiNews,
  feedPosts,
  attributeTraining,
  attributeTrainingResults,
  auctions,
  awardCandidates,
  awardSeasons,
  awardVotes,
  bigMoments,
  budgetTransactions,
  clubs,
  clubSponsors,
  coaches,
  cupRounds,
  cupTies,
  developmentDays,
  developmentRuns,
  facilities,
  youthProspects,
  fixtures,
  loanMatches,
  loans,
  news,
  players,
  pointDeductions,
  pressQuestions,
  rivalryEntries,
  scouts,
  analysts,
  seasonDivisions,
  seasons,
  staffCandidates,
  staffShortlists,
  tactics,
  tournaments,
  users,
} from "../db/schema";
import {
  bettingSettledFixtures,
  clubDefenses,
  coupons,
  goalOfWeekResults,
  goalOfWeekVotes,
  liveBets,
  trolls,
  walletTransactions,
} from "../db/schema-social";
import { CLUBS_LOCK } from "../domain/clubs";
import { squadRows } from "../domain/players";
import { HttpError } from "../http/errors";
import { getSetting } from "../settings/service";
import { ensureStart } from "../social/betting";
import { AUCTION_LOCK, ensureContracts } from "./auction";
import { DEVELOPMENT_LOCK } from "./development";
import { setFavorite } from "./favorites";
import { ensureOpeningBudgets } from "./finance";
import { beginInterim } from "./interim";
import { SEASON_END_LOCK } from "./season-end";
import { SEASON_LOCK, squadRules } from "./service";

type Actor = Pick<User, "id" | "email"> | null;

/**
 * Ligi sıfırla (GAME_DESIGN › Ligi sıfırla; sözleşme shared `admin.ts` › `ResetLeagueBodySchema`).
 * Tek transaction: ya hepsi olur ya hiçbiri.
 *
 * - **Kalır:** hesaplar, şifreler, roller, 2FA, oturumlar; menajerin kulübü ve kimliği (ad,
 *   kısaltma, renkler, forma, stadyum adı, arma, maskot, slogan); kara market sahiplikleri ve takılı
 *   eşyalar; ayarlar; bekleyen davetler; işlem kaydı (`audit_log` asla silinmez). Admin'in maç günü
 *   hızları, ses odası çıkarmaları ve spiker harcama kaydı da kalır (oyun verisi değil).
 * - **Silinir:** sezonlar, maçlar, tablolar, kupa, play-off, ödüller, derbi gerginliği, haftanın golü,
 *   haberler; bütün oyuncular (A ve PAF), antrenörler (serbestler ve aday listeleri dahil),
 *   gençlik avcıları; taktikler; transfer
 *   dönemleri; bütçe hareketleri; sponsor anlaşmaları; kuponlar, canlı bahisler, troller ve savunmalar; bot kulüpler
 *   (çöp kutusundakiler dahil).
 * - **Başa döner:** tesisler başlangıç seviyesine; bütçe açılış bütçesine (`economy.openingBudget`,
 *   sıfırlama anında bütçe hareketi olarak yatar; 1. sezon başlarken ikinci kez yatmaz); arma ve
 *   maskot hakkı açılır, PAF kurulumu ve antrenman odakları sıfırlanır; jeton cüzdanları
 *   `betting.startBalance`'a döner.
 * - **Yeni kadro:** her menajerin kulübüne yeni A takım (GAME_DESIGN › Başlangıç A takımı: kadro MY
 *   ortalaması `generator.squadAverage`, kimse `generator.squadMinAbility` altında değil; ilk 11
 *   güçleri eşit). PAF kadrosu ilk sezon başlarken kurulur.
 *
 * - **Ara dönem:** 1. sezon başlatılana kadar kimlik serbest, 1. sezonun yaz transfer dönemi açık
 *   (`league/interim.ts`).
 *
 * Sonra admin 1. sezonu `startSeason` ile başlatır (fikstür boş, sezon numarası 1'den başlar).
 * Canlı maç varsa 409 `match_live`. İşlem kaydı `league.reset`.
 */
export async function resetLeague(
  db: Db,
  reason: string,
  actor: Actor,
  now: Date,
): Promise<ResetLeagueResponse> {
  return db.transaction(async (transaction) => {
    const tx = transaction as unknown as Db;
    // Sezon başlatma ve kontrolleri, kulüp kurma ve çöp kutusu, transfer dönemi açma/kapama,
    // günlük gelişim ve sezon sonu işleri araya giremez (hepsi aynı sırayla kilitlenir).
    for (const lock of [SEASON_LOCK, CLUBS_LOCK, AUCTION_LOCK, DEVELOPMENT_LOCK, SEASON_END_LOCK]) {
      await tx.execute(sql`select pg_advisory_xact_lock(${lock})`);
    }
    // Maç günü işi kilitlediği maçı canlıya alamasın: bütün maçlar işlem boyunca kilitli.
    await tx.execute(sql`select id from fixtures for update`);
    const [live] = await tx
      .select({ id: fixtures.id })
      .from(fixtures)
      .where(eq(fixtures.status, "live"))
      .limit(1);
    if (live) throw new HttpError(409, "match_live", "Canlı maç bitmeden lig sıfırlanamaz");

    const kept = await tx
      .select({ id: clubs.id })
      .from(clubs)
      .where(isNotNull(clubs.ownerUserId))
      .for("update");
    const keptIds = kept.map((c) => c.id);
    const bots = await tx
      .select({ id: clubs.id })
      .from(clubs)
      .where(isNull(clubs.ownerUserId))
      .for("update");
    const botIds = bots.map((c) => c.id);

    // Jeton: cüzdanı olan herkes başlangıç bakiyesine döner (sahiplikler kalır).
    const walletOwners = await tx
      .selectDistinct({ userId: walletTransactions.userId })
      .from(walletTransactions);
    await tx.delete(liveBets);
    await tx.delete(coupons);
    await tx.delete(bettingSettledFixtures);
    await tx.delete(walletTransactions);
    await tx.delete(goalOfWeekVotes);
    await tx.delete(goalOfWeekResults);
    await tx.delete(trolls);
    await tx.delete(clubDefenses);

    // Transfer dönemleri (oyuncu, antrenör ve avcı lotları, teklifleri ve takas teklifleri birlikte
    // gider).
    await tx.delete(auctions);
    // Maçlar (maç kaydı, girdi, olaylar, PAF maçları, anlatım ve maça bağlı satırlar birlikte).
    await tx.delete(fixtures);
    await tx.delete(cupTies);
    await tx.delete(cupRounds);
    // Salı Turnuvası (kayıtlar ve eşleşmeler birlikte gider).
    await tx.delete(tournaments);
    await tx.delete(seasonDivisions);
    await tx.delete(seasons);
    await tx.delete(awardVotes);
    await tx.delete(awardCandidates);
    await tx.delete(awardSeasons);
    await tx.delete(rivalryEntries);
    await tx.delete(pressQuestions);
    await tx.delete(bigMoments);
    await tx.delete(aiNews);
    await tx.delete(news);
    await tx.delete(feedPosts);
    await tx.delete(developmentRuns);
    await tx.delete(developmentDays);
    await tx.delete(attributeTraining);
    await tx.delete(attributeTrainingResults);
    await tx.delete(clubSponsors);

    // Kadro ve personel (oyuncu geçmişi oyuncuyla birlikte gider); aday listeleri de.
    await tx.delete(staffCandidates);
    await tx.delete(staffShortlists);
    await tx.delete(players);
    await tx.delete(coaches);
    await tx.delete(scouts);
    await tx.delete(analysts);
    await tx.delete(tactics);
    // Krediler ve puan cezaları (GAME_DESIGN › Kredi).
    await tx.delete(pointDeductions);
    await tx.delete(loanMatches);
    await tx.delete(loans);
    await tx.delete(budgetTransactions);

    if (botIds.length > 0) {
      // Favorisi silinecek bot kulüp olan misafirin favorisi boşalır (geçmişe de yazılır).
      const fans = await tx
        .select({ id: users.id })
        .from(users)
        .where(inArray(users.favoriteClubId, botIds));
      for (const fan of fans) await setFavorite(tx, fan.id, null, now);
      await tx.delete(clubs).where(inArray(clubs.id, botIds));
    }

    if (keptIds.length > 0) {
      await tx
        .update(clubs)
        .set({
          budget: 0,
          crestChangedSeason: null,
          crestFreeNext: true,
          mascotChangedSeason: null,
          mascotFreeNext: true,
          kitsChangedSeason: null,
          kitsFreeNext: true,
          youthLineup: null,
          youthSeededSeason: null,
          youthIntakeSeason: null,
          youthWeek: null,
          youthWeekAt: null,
          trainingFocus: "balanced",
          trainingUpdatedAt: null,
          youthTrainingFocus: "balanced",
          youthTrainingUpdatedAt: null,
        })
        .where(inArray(clubs.id, keptIds));
      await tx.delete(youthProspects).where(inArray(youthProspects.clubId, keptIds));
      await tx.delete(facilities).where(inArray(facilities.clubId, keptIds));
      await tx.insert(facilities).values(
        keptIds.flatMap((clubId) => [
          { clubId, type: "stadium" as const, level: 1, updatedAt: now },
          { clubId, type: "academy" as const, level: 1, updatedAt: now },
        ]),
      );

      // Herkese aynı güçte yeni A takım (başlangıç A takımı kuralı; gizli değerleriyle).
      const rules = await squadRules(tx);
      const squads = balancedSquadsOfAverage(
        randomBytes(16).toString("hex"),
        keptIds.length,
        rules.average,
        rules.generator,
        { minAbility: rules.minAbility },
      );
      for (const [i, clubId] of keptIds.entries()) {
        await tx.insert(players).values(squadRows(clubId, squads[i]!));
      }
      // Sözleşmeler hemen yazılır: ara dönemde de herkesin sözleşmesi görünür (yoksa hepsi
      // "bitiyor" görünürdü). Sezon başlatılınca `ensureContracts` yalnızca eksikleri yazar.
      await ensureContracts(tx, 1);
      // Açılış bütçesi şimdi yatar; sezon başlatılırken almış kulübe yeniden yazılmaz.
      await ensureOpeningBudgets(tx, 1, now);
    }

    const startBalance = await getSetting(tx, "betting.startBalance");
    for (const { userId } of walletOwners) await ensureStart(tx, userId, startBalance, now);

    // Ara dönem: kimlik serbest, 1. sezonun yaz transfer dönemi şimdi açılır (`league/interim.ts`).
    await beginInterim(tx, now);

    const result = { clubs: keptIds.length, deletedBots: botIds.length };
    await writeAudit(tx, {
      actor,
      action: "league.reset",
      after: { ...result, reason },
    });
    return result;
  });
}
