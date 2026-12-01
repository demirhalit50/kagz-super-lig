/**
 * Mock yapay zeka spiker anlatımı. Gerçekte sunucu maç günü sonunda olay listesini dil modeline
 * gönderir; burada maç olaylarından sabit seed'le seçilen SAHTE trol kalıplar kullanılır.
 */
import { Rng } from "@kagz/engine";
import type { CommentaryLine, Fixture, MatchCommentary, MatchEvent } from "@kagz/shared";
import { clubs, matchDetail } from "./data";

const AUTHOR = "Spiker Rıza";

const T: Partial<Record<MatchEvent["type"], string[]>> = {
  kickoff: [
    "Ve başlıyoruz! {team} santrayı yaptı, ben de çayımı. İkimiz de umutluyuz.",
    "Hakem düdüğü çaldı, {team} topu ileri gönderdi. Bu akşam bir şeyler olacak, hissediyorum.",
  ],
  goal: [
    "GOOOL! {p} ağları sarstı! {team} taraftarı tribünde birbirine sarılıyor, yabancılar dahil.",
    "Ve {p}! Bu topu kaleci değil, ancak fizik kuralları durdurabilirdi. {team} öne geçiyor mu, fark açıyor mu, ben bile şaşırdım!",
    "{p} vurdu, gol oldu! Sade, temiz, vergisi ödenmiş bir gol.",
  ],
  ownGoal: [
    "Olamaz! {p} topu kendi ağlarına yolladı. Annesi bu maçı izlemiyordur umarım.",
    "{p} kendi kalesine gol attı. Takım arkadaşları ona şu an çok sevgiyle(!) bakıyor.",
  ],
  penalty: [
    "PENALTI! {team} beyaz noktada, {p} topu kucakladı. Ellerim terledi, benim penaltım değil ama.",
  ],
  yellowCard: [
    "{p} sarı kartı gördü. Hakem cebinden kartı çıkarırken bile acele etmedi.",
    "Sarı kart, {p}. Bir dahakinde rakibi değil topu hedeflemeyi öneririm.",
  ],
  redCard: ["KIRMIZI! {p} erken duşa gidiyor. Sıcak su kalmışsa tabii. {team} artık on kişi."],
  injury: ["{p} yerde. Sedye geliyor; umarım bu sefer sedyeyi taşıyanlar düşmez."],
  keeperError: ["Eyvah! Kaleci {p} topu elinden kaçırdı. Eldivenlere yağ sürülmüş olabilir mi?"],
  shot: [
    "{p} şansını denedi. Top kaleyi değil, ileride bir gün kaleyi görmeyi hedefliyordu.",
    "{p} sert vurdu! Tribündeki bir taraftar topu yakaladı, kaleciden iyi tuttu.",
  ],
  substitution: [
    "{team} kenarı hareketli: {p} oyuna giriyor, {q} kulübeye. Çıkan pek mutlu görünmüyor.",
    "Değişiklik! {p} ısınmayı bitirdi, sahaya koşuyor. {q} ise doğruca suya.",
  ],
  tacticChange: [
    "{team} teknik ekibi tahtaya bir şeyler çiziyor. Plan değişti, umarım onlar da anladı.",
  ],
  halfTime: ["İlk yarı bitti. Herkes soyunma odasına, ben de börek tezgâhına."],
  fullTime: ["Ve maç bitti! Kazananlar sevinsin, kaybedenler bana yazmasın."],
};

const clubName = (id: string) => clubs.find((c) => c.id === id)?.name ?? "?";

export function matchCommentary(fixture: Fixture | undefined): MatchCommentary | null {
  if (!fixture) return null;
  if (fixture.status !== "played") {
    return { fixtureId: fixture.id, status: "pending", author: null, lines: [] };
  }
  const detail = matchDetail(fixture);
  const names = new Map<string, string>();
  for (const side of ["home", "away"] as const) {
    for (const p of detail.lineups?.[side] ?? []) names.set(p.playerId, p.name);
    for (const p of detail.lineups?.bench?.[side] ?? []) names.set(p.playerId, p.name);
  }
  const team = (s: MatchEvent["side"]) =>
    s === "home" ? clubName(fixture.homeClubId) : s === "away" ? clubName(fixture.awayClubId) : "";
  const rng = new Rng(`kagz-mock-ai-commentary-${fixture.id}`);
  const lines: CommentaryLine[] = [];
  let shots = 0;
  for (const e of detail.events) {
    if (e.type === "kickoff" && e.t >= 1) continue;
    // Şutların yalnızca bir kısmı anlatılır (rutin metin akışı boğmasın).
    if (e.type === "shot" && shots++ % 3 !== 0) continue;
    const options = T[e.type];
    if (!options) continue;
    const text = rng
      .pick(options)
      .replace("{p}", e.playerId ? (names.get(e.playerId) ?? "?") : "")
      .replace("{team}", team(e.side))
      .replace("{q}", e.targetPlayerId ? (names.get(e.targetPlayerId) ?? "?") : "");
    lines.push({ seq: e.seq, text });
  }
  return { fixtureId: fixture.id, status: "ready", author: AUTHOR, lines };
}
