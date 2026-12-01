import { Rng, autoPickTactic } from "@kagz/engine";
import {
  ATTACK_SIDES,
  DEFAULT_INSTRUCTIONS,
  FINAL_THIRD,
  FORMATIONS,
  ON_LOSS,
  OPPONENT_ANALYSIS_MATCHES,
  type OpponentAnalysis,
  type TeamInstructions,
} from "@kagz/shared";
import { fixturesWithScores, playersByClub } from "./data";

/**
 * Mock rakip analizi: rakibin son oynanmış maçları. Mock'ta diğer kulüplerin kayıtlı taktiği
 * olmadığından her maçın talimatları fikstür kimliğinden türetilir (gerçek sunucuda maç
 * girdisindeki taktik). Aynı fikstür hep aynı sonucu verir.
 */
export function opponentAnalysis(opponentClubId: string): OpponentAnalysis {
  const played = fixturesWithScores()
    .filter(
      (f) =>
        f.status === "played" &&
        (f.homeClubId === opponentClubId || f.awayClubId === opponentClubId),
    )
    .sort((a, b) => Date.parse(b.scheduledAt) - Date.parse(a.scheduledAt))
    .slice(0, OPPONENT_ANALYSIS_MATCHES);
  const players = playersByClub.get(opponentClubId) ?? [];
  // Kulübün "tarzı": maçtan maça çok değişmesin diye kulübe bağlı bir taban.
  const style = new Rng(`style-${opponentClubId}`);
  const base = {
    formation: FORMATIONS[style.int(0, FORMATIONS.length - 1)]!,
    pressing: style.int(1, 5),
    defensiveLine: style.int(1, 5),
  };
  return {
    opponentClubId,
    matches: played.map((f) => {
      const rng = new Rng(`analysis-${f.id}`);
      const home = f.homeClubId === opponentClubId;
      const formation =
        rng.int(0, 3) === 0 ? FORMATIONS[rng.int(0, FORMATIONS.length - 1)]! : base.formation;
      const instructions: TeamInstructions = {
        ...DEFAULT_INSTRUCTIONS,
        mentality: rng.int(2, 4),
        pressing: base.pressing,
        defensiveLine: base.defensiveLine,
        tempo: rng.int(2, 4),
        width: rng.int(1, 5),
        ...(rng.int(0, 1) ? { onLoss: ON_LOSS[rng.int(1, 2)]! } : {}),
        ...(rng.int(0, 1) ? { finalThird: FINAL_THIRD[rng.int(1, 3)]! } : {}),
        ...(rng.int(0, 2) === 0 ? { attackSide: ATTACK_SIDES[rng.int(1, 3)]! } : {}),
        ...(base.defensiveLine >= 4 ? { offsideTrap: true } : {}),
      };
      // Formasyon kadroyla geçerli olsun diye motorun dizilim seçicisinden geçer.
      const tactic = players.length >= 11 ? autoPickTactic(players, formation) : null;
      return {
        fixtureId: f.id,
        playedAt: f.scheduledAt,
        againstClubId: home ? f.awayClubId : f.homeClubId,
        home,
        score: {
          for: home ? f.score!.home : f.score!.away,
          against: home ? f.score!.away : f.score!.home,
        },
        formation: tactic?.formation ?? formation,
        instructions,
      };
    }),
  };
}
