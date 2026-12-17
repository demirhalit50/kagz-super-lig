import type { MatchEvent } from "@kagz/shared";

/**
 * Olaydan kısa Türkçe anlatım metni (kural tabanlı). Canlıda ve yapay zeka satırı olmayan olaylarda kullanılır.
 * Rutin olaylar (pas, dribling) akışa yazılmaz; null döner. `prev` bir önceki olaydır: kendi
 * kalesine golde `ownGoal`un ardından gelen `goal` olayı ayrı anlatılır.
 */
export function describeEvent(
  e: MatchEvent,
  name: (playerId: string | null) => string,
  team: (side: MatchEvent["side"]) => string,
  prev?: MatchEvent | null,
): string | null {
  const p = name(e.playerId);
  const target = name(e.targetPlayerId);
  switch (e.type) {
    case "kickoff":
      if (e.t < 1) return `Maç başladı! ${team(e.side)} santrayı yaptı.`;
      // Devre arasından sonraki santra (aynı saniyede gelir): takımlar yer değiştirdi.
      if (prev?.type === "halfTime") return `İkinci yarı başladı! ${team(e.side)} santrayı yaptı.`;
      return null;
    case "addedTime":
      // Eklenen süre duyurusu (GAME_DESIGN › Uzatma dakikaları).
      return e.added
        ? `${e.minute <= 45 ? "İlk yarının" : "Maçın"} sonuna ${e.added} dakika eklendi.`
        : null;
    case "halfTime":
      return "İlk yarı sona erdi.";
    case "fullTime":
      return "Maç sona erdi.";
    case "goal":
      return prev?.type === "ownGoal"
        ? `GOL! Kendi kalesine gol, skor ${team(e.side)} lehine değişti.`
        : `GOOOL! ${p} topu ağlara gönderdi! (${team(e.side)})`;
    case "substitution":
      return `Oyuncu değişikliği (${team(e.side)}): ${p} oyuna girdi, ${target} çıktı.`;
    case "tacticChange":
      return `${team(e.side)} oyun planını değiştirdi.`;
    case "yellowCard":
      return `${p} sarı kart gördü.`;
    case "redCard":
      return `KIRMIZI KART! ${p} oyundan atıldı, ${team(e.side)} eksik kaldı.`;
    case "brawl":
      return `KAVGA! ${p} ile ${target} birbirine girdi, iki takımın oyuncuları olay yerinde itişiyor!`;
    case "injury":
      return `${p} sakatlandı, yerde tedavi görüyor.`;
    case "penalty":
      return `PENALTI! ${team(e.side)} penaltı kazandı, topun başında ${p}.`;
    case "ownGoal":
      return `Talihsiz an! ${p} topu kendi ağlarına gönderdi.`;
    case "keeperError":
      return `Kaleci ${p} büyük bir hata yaptı!`;
    case "shot":
      return `${p} şutunu çekiyor… (xG ${(e.xg ?? 0).toFixed(2)})`;
    case "save":
      return `Kaleci ${p} gole izin vermiyor, güzel kurtarış.`;
    case "miss":
      // Direkten dönen şut (GAME_DESIGN › Direk).
      if (e.woodwork === "bar") return `ÜST DİREK! ${p} vurdu, top üst direkten dönüp auta çıktı.`;
      if (e.woodwork === "post") return `DİREK! ${p} vurdu, top direkten dönüp auta çıktı.`;
      return `${p} hedefi bulamadı, top auta gitti.`;
    case "block":
      return `${p} şutu bloke etti.`;
    case "corner":
      return `${team(e.side)} korner kazandı.`;
    case "foul":
      return `${p}, ${target} oyuncusuna faul yaptı.`;
    case "offside":
      return `Ofsayt! Bayrak kalktı, ${p} ofsaytta yakalandı.`;
    case "freeKick":
      return `${team(e.side)} serbest vuruş kullanacak.`;
    case "cross":
      return e.targetPlayerId ? `${p} ortaladı, ${target} topa yükseliyor!` : null;
    case "longThrow":
      return e.targetPlayerId
        ? `Uzun taç! ${p} topu ceza sahasına fırlattı, ${target} yükseliyor!`
        : `Uzun taç! ${p} topu ceza sahasına fırlattı, savunma uzaklaştırıyor.`;
    default:
      return null;
  }
}
