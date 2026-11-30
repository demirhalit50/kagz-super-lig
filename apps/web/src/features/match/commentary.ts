import type { MatchEvent } from "@kagz/shared";

/**
 * Olaydan kısa Türkçe anlatım metni. Faz 6'da yapay zeka spikerle değişecek.
 * Rutin olaylar (pas, dribling) akışa yazılmaz; null döner.
 */
export function describeEvent(
  e: MatchEvent,
  name: (playerId: string | null) => string,
  team: (side: MatchEvent["side"]) => string,
): string | null {
  const p = name(e.playerId);
  const target = name(e.targetPlayerId);
  switch (e.type) {
    case "kickoff":
      return e.t < 1 ? `Maç başladı! ${team(e.side)} santrayı yaptı.` : null;
    case "halfTime":
      return "İlk yarı sona erdi.";
    case "fullTime":
      return "Maç sona erdi.";
    case "goal":
      return `GOOOL! ${p} topu ağlara gönderdi! (${team(e.side)})`;
    case "shot":
      return `${p} şutunu çekiyor… (xG ${(e.xg ?? 0).toFixed(2)})`;
    case "save":
      return `Kaleci ${p} gole izin vermiyor, güzel kurtarış.`;
    case "miss":
      return `${p} hedefi bulamadı, top auta gitti.`;
    case "block":
      return `${p} şutu bloke etti.`;
    case "corner":
      return `${team(e.side)} korner kazandı.`;
    case "foul":
      return `${p}, ${target} oyuncusuna faul yaptı.`;
    case "freeKick":
      return `${team(e.side)} serbest vuruş kullanacak.`;
    case "cross":
      return e.targetPlayerId ? `${p} ortaladı, ${target} topa yükseliyor!` : null;
    default:
      return null;
  }
}
