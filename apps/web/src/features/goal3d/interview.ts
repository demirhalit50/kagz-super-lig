import { computeRatings, findAssists } from "@kagz/engine/ratings";
import type { MatchEvent, MatchLineups, Side } from "@kagz/shared";
import { FINALE_SECONDS } from "./finale";
export const TALK_LENGTH = 36;
export function interviewFor(events: readonly MatchEvent[], lineups: MatchLineups | null) {
  const end = events.find((e) => e.type === "fullTime");
  if (!lineups || !end) return;
  const score = { home: 0, away: 0 };
  for (const e of events) if (e.type === "goal" && e.side) score[e.side]++;
  const { ratings, playerOfTheMatchId: id } = computeRatings(events, lineups, score);
  if (!id) return;
  const side: Side = ratings.home.some((p) => p.playerId === id) ? "home" : "away";
  const player = [...lineups[side], ...(lineups.bench?.[side] ?? [])].find(
    (p) => p.playerId === id,
  );
  const rating = ratings[side].find((p) => p.playerId === id)?.rating;
  if (!player || rating === undefined) return;
  const goals = events.filter(
    (e, i) =>
      e.type === "goal" &&
      e.playerId === id &&
      e.side === side &&
      events[i - 1]?.type !== "ownGoal",
  );
  const assists = [...findAssists(events).values()].filter((a) => a === id).length;
  const saves = events.filter((e) => e.type === "save" && e.playerId === id).length;
  const margin = score[side] - score[side === "home" ? "away" : "home"];
  const goal = goals[0];
  let question = "Bugün sahada en çok neye dikkat ettiniz?";
  let answer = "Topu kaybettiğimizde birbirimize yakın kalmaya çalıştık.";
  if (goals.length === 1 && assists === 1) {
    question = "Bir gol, bir de asist. Hangisi daha keyifliydi?";
    answer = "Asist derim. O koşuyu görünce pası vermek çok güzeldi.";
  } else if (goals.length > 1) {
    question = "Bugün " + goals.length + " gol attınız. Nasıl bu kadar rahat bitirdiniz?";
    answer = "Arkadaşlarım beni iyi buldu. Son dokunuşta acele etmedim.";
  } else if (goal) {
    question = goal.minute + ". dakikadaki golü nasıl anlatırsınız?";
    answer = "Top gelmeden kaleye baktım. Sonra boşluğu görünce vurdum.";
  } else if (assists) {
    question = "Gol pasında ne gördünüz?";
    answer = "Arkadaşım hareketlenince topu önüne bırakmak istedim.";
  } else if (saves) {
    question = saves + " kurtarış yaptınız. Nasıl odaklandınız?";
    answer = "Her şutu ayrı düşündüm. Önce açıyı kapatmaya çalıştım.";
  }
  const closing =
    margin > 0
      ? "Galibiyeti tribündeki taraftarlarımıza armağan ediyoruz."
      : margin < 0
        ? "Ödül güzel ama bugün kazanmayı daha çok isterdim."
        : "Beraberlikle yetindik. Bir gol daha bulabilirdik.";
  return {
    id,
    side,
    name: player.name,
    number: player.shirtNumber ?? undefined,
    position: player.position,
    rating,
    score,
    goals: goals.length,
    assists,
    saves,
    start: end.t + FINALE_SECONDS,
    question,
    answer,
    closing,
  };
}
export type Interview = NonNullable<ReturnType<typeof interviewFor>>;
