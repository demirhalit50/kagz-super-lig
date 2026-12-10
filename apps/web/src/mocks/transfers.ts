/**
 * Mock oyuncu değer sıralaması ve son transferler (GAME_DESIGN › Son transferler ve oyuncu değer
 * sıralaması). Değer mock taban fiyatıdır (`mockBasePrice`); sıralama ve bedel dağıtımı sunucuyla
 * aynı shared fonksiyonlarla (`rankPlayerValues`, `dealFee`). Transfer geçmişi örnek veridir
 * (kadrolardan türetilir); mock'ta kabul edilen takaslar da listeye girer.
 */
import {
  PLAYER_VALUES_PAGE_DEFAULT,
  TRANSFERS_PAGE_DEFAULT,
  dealFee,
  rankPlayerValues,
  type PlayerPublic,
  type PlayerValue,
  type PlayerValuesPage,
  type PlayerValuesQuery,
  type Transfer,
  type TransfersPage,
  type TransfersQuery,
} from "@kagz/shared";
import { clubs, leagueClubIds, playersByClub } from "./data";
import { currentSeason, mockBasePrice, round } from "./economy";
import { acceptedTrades } from "./trades";
import { youthSquad } from "./youth";

const HOUR = 3_600_000;
const fullName = (p: PlayerPublic) => `${p.firstName} ${p.lastName}`;
const valueOf = (p: PlayerPublic) => mockBasePrice(p.currentAbility, p.age);
const clubName = (id: string) => clubs.find((c) => c.id === id)?.name ?? "?";

export function playerValues(query: PlayerValuesQuery = {}): PlayerValuesPage {
  const row = (p: PlayerPublic, clubId: string, squad: PlayerValue["squad"]) => ({
    playerId: p.id,
    name: fullName(p),
    position: p.position,
    age: p.age,
    clubId,
    squad,
    currentAbility: p.currentAbility,
    value: valueOf(p),
  });
  const ranked = rankPlayerValues(
    leagueClubIds().flatMap((clubId) => [
      ...(playersByClub.get(clubId) ?? []).map((p) => row(p, clubId, "first")),
      ...youthSquad(clubId, false).players.map((y) => row(y.player, clubId, "paf")),
    ]),
  ).filter(
    (p) =>
      (query.position === undefined || p.position === query.position) &&
      (query.clubId === undefined || p.clubId === query.clubId),
  );
  const offset = query.offset ?? 0;
  const limit = query.limit ?? PLAYER_VALUES_PAGE_DEFAULT;
  return { players: ranked.slice(offset, offset + limit), total: ranked.length };
}

const playerOf = (p: PlayerPublic): Transfer["player"] => ({
  playerId: p.id,
  name: fullName(p),
  position: p.position,
  age: p.age,
});

/** Örnek geçmiş: ilk çağrıda kadrolardan bir kez kurulur (anlar o ana göre sabit kalır). */
let seeded: Transfer[] | null = null;
export function resetTransfers() {
  seeded = null;
}

function seedHistory(now: number): Transfer[] {
  const ids = leagueClubIds();
  if (ids.length < 2) return [];
  const season = currentSeason();
  const out: Transfer[] = [];
  let hoursAgo = 3;
  for (let i = 0; i < 36; i++) {
    const toId = ids[i % ids.length]!;
    const fromId = ids[(i + 1 + (i % 3)) % ids.length]!;
    const squad = playersByClub.get(toId) ?? [];
    const player = squad[(i * 7 + 3) % Math.max(1, squad.length)];
    if (!player || fromId === toId) continue;
    hoursAgo += 7 + (i % 5) * 9;
    const base = {
      at: new Date(now - hoursAgo * HOUR).toISOString(),
      season,
      player: playerOf(player),
      toClubId: toId,
      toClubName: clubName(toId),
      valueThen: valueOf(player),
    };
    const fromClub = {
      source: "club" as const,
      fromClubId: fromId,
      fromClubName: clubName(fromId),
    };
    const noClub = { fromClubId: null, fromClubName: null };
    const id = `seed-${i + 1}`;
    const bid = round(base.valueThen * (1 + (i % 4) * 0.15), 10_000);
    switch (i % 6) {
      case 0: // Lig havuzundan açık artırmayla.
        out.push({
          ...base,
          ...noClub,
          id,
          dealId: id,
          kind: "auction",
          source: "league",
          fee: bid,
          dealMoney: null,
        });
        break;
      case 1: // Doğrudan satış: parayı alan kulüp öder.
        out.push({
          ...base,
          ...fromClub,
          id,
          dealId: id,
          kind: "sale",
          ...dealFee({ playerCount: 1, money: bid, payerClubId: toId, toClubId: toId }),
        });
        break;
      case 2: // Kulübün havuza koyduğu oyuncu.
        out.push({
          ...base,
          ...fromClub,
          id,
          dealId: id,
          kind: "auction",
          fee: bid,
          dealMoney: null,
        });
        break;
      case 3: {
        // Takas: karşılığında bir oyuncu gitti; değer farkı parayla kapatıldı (her ikincisinde).
        const others = playersByClub.get(fromId) ?? [];
        const other = others[(i * 5 + 11) % Math.max(1, others.length)];
        if (!other) break;
        const gap = round(Math.abs(base.valueThen - valueOf(other)), 10_000);
        const money = i % 12 === 3 ? gap : 0;
        const payerClubId = money > 0 ? (base.valueThen >= valueOf(other) ? toId : fromId) : null;
        const fee = (to: string) => dealFee({ playerCount: 2, money, payerClubId, toClubId: to });
        out.push({ ...base, ...fromClub, id: `${id}:a`, dealId: id, kind: "trade", ...fee(toId) });
        out.push({
          ...base,
          id: `${id}:b`,
          dealId: id,
          kind: "trade",
          player: playerOf(other),
          source: "club",
          fromClubId: toId,
          fromClubName: clubName(toId),
          toClubId: fromId,
          toClubName: clubName(fromId),
          valueThen: valueOf(other),
          ...fee(fromId),
        });
        break;
      }
      case 4: // Serbest oyuncu.
        out.push({
          ...base,
          ...noClub,
          id,
          dealId: id,
          kind: "auction",
          source: "free",
          fee: bid,
          dealMoney: null,
        });
        break;
      default: // Kiralık: para yok.
        out.push({
          ...base,
          ...fromClub,
          id,
          dealId: id,
          kind: "loan",
          ...dealFee({ playerCount: 1, money: 0, payerClubId: null, toClubId: toId }),
        });
    }
  }
  return out;
}

/** Mock'ta kabul edilen takaslar, sunucudaki gibi oyuncu başına bir satır. */
function liveTrades(): Transfer[] {
  const season = currentSeason();
  return acceptedTrades().flatMap((t) => {
    const givers = new Set(t.players.map((p) => p.fromClubId)).size;
    const payerClubId = t.money
      ? t.money.payer === "proposer"
        ? t.proposerClubId
        : t.receiverClubId
      : null;
    return t.players.map((p): Transfer => {
      const toClubId = p.fromClubId === t.proposerClubId ? t.receiverClubId : t.proposerClubId;
      return {
        id: `trade:${t.id}:${p.player.id}`,
        dealId: `trade:${t.id}`,
        kind: t.kind === "loan" ? "loan" : givers > 1 ? "trade" : "sale",
        at: new Date(t.respondedAt).toISOString(),
        season,
        player: playerOf(p.player),
        source: "club",
        fromClubId: p.fromClubId,
        fromClubName: clubName(p.fromClubId),
        toClubId,
        toClubName: clubName(toClubId),
        ...dealFee({
          playerCount: t.players.length,
          money: t.money?.amount ?? 0,
          payerClubId,
          toClubId,
        }),
        valueThen: p.basePrice,
      };
    });
  });
}

export function recentTransfers(query: TransfersQuery = {}, now = Date.now()): TransfersPage {
  seeded ??= seedHistory(now);
  const all = [...liveTrades(), ...seeded]
    .filter(
      (t) =>
        query.clubId === undefined || t.toClubId === query.clubId || t.fromClubId === query.clubId,
    )
    .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const offset = query.offset ?? 0;
  const limit = query.limit ?? TRANSFERS_PAGE_DEFAULT;
  return { transfers: all.slice(offset, offset + limit), total: all.length };
}
