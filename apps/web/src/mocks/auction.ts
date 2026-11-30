/**
 * Mock transfer açık artırması. Kurallar shared `auction.ts`'teki gibi: bloke, %5 artış, son 10
 * dakika uzatması, kadro (25) ve maaş tavanı. Taban fiyat, maaş ve bütçe sayıları yalnızca mock
 * içindir; gerçek değerler sunucudaki `settings`'ten gelir.
 */
import { Rng, generatePlayer } from "@kagz/engine";
import {
  POSITIONS,
  minNextBid,
  type Auction,
  type AuctionFinance,
  type AuctionState,
  type Lot,
  type PlayerPublic,
} from "@kagz/shared";
import { clubs, playersByClub } from "./data";

const HOUR = 3_600_000;
const EXTENSION_MS = 10 * 60_000;
const SQUAD_MAX = 25;
const BUDGET = 20_000_000;

const round = (v: number, to: number) => Math.max(to, Math.round(v / to) * to);

/** Mock taban fiyat: MY ile üstel artar, yaşla düşer. */
export function mockBasePrice(ca: number, age: number): number {
  const ageFactor = age <= 21 ? 1.3 : age <= 27 ? 1 : age <= 30 ? 0.8 : 0.5;
  return round(250_000 * 1.06 ** (ca - 50) * ageFactor, 10_000);
}
const salaryOf = (ca: number, age: number) => round(mockBasePrice(ca, age) * 0.18, 1_000);
const contractOf = (age: number) => (age <= 23 ? 3 : age <= 29 ? 2 : 1);

interface LotState {
  base: Omit<
    Lot,
    "highestBid" | "bidCount" | "minNextBid" | "endsAt" | "status" | "leading" | "winnerClubId"
  >;
  highest: number | null;
  leaderClubId: string | null;
  bidCount: number;
  endsAt: number;
}

let auction: Auction;
let lots: LotState[] = [];
const pendingRivals = new Set<ReturnType<typeof setTimeout>>();

function buildPool(): LotState[] {
  const rng = new Rng("kagz-mock-auction-1");
  return Array.from({ length: 30 }, (_, i) => {
    const g = generatePlayer(rng, { position: POSITIONS[i % POSITIONS.length]! });
    const below = 3 + ((i * 5) % 10);
    const min = Math.max(g.currentAbility, g.potential - below);
    const player: PlayerPublic = {
      id: `pool-p${i + 1}`,
      clubId: null,
      firstName: g.firstName,
      lastName: g.lastName,
      age: g.age,
      position: g.position,
      shirtNumber: null,
      attributes: g.attributes,
      currentAbility: g.currentAbility,
      personality: g.personality,
      potentialRange: { min, max: Math.min(100, min + 14) },
    };
    const basePrice = mockBasePrice(g.currentAbility, g.age);
    // Her üç oyuncudan birine rakip kulüp önceden teklif vermiş olsun.
    const rival = i % 3 === 0;
    return {
      base: {
        id: `lot-${i + 1}`,
        player,
        salary: salaryOf(g.currentAbility, g.age),
        contractSeasons: contractOf(g.age),
        basePrice,
        sellerClubId: null,
      },
      highest: rival ? round(basePrice * 1.2, 10_000) : null,
      leaderClubId: rival ? `club-${2 + (i % 5)}` : null,
      bidCount: rival ? 2 : 0,
      endsAt: Date.parse(auction.endsAt),
    };
  });
}

export function resetAuction(now = Date.now()) {
  for (const t of pendingRivals) clearTimeout(t);
  pendingRivals.clear();
  auction = {
    id: "auc-1",
    season: 1,
    kind: "summer",
    startsAt: new Date(now - 6 * HOUR).toISOString(),
    endsAt: new Date(now + 42 * HOUR).toISOString(),
    status: "open",
  };
  lots = buildPool();
}
resetAuction();

const lotStatus = (l: LotState, now: number): Lot["status"] =>
  now < l.endsAt ? "open" : l.leaderClubId ? "sold" : "unsold";

function viewLot(l: LotState, clubId: string | null, now: number): Lot {
  const status = lotStatus(l, now);
  return {
    ...l.base,
    highestBid: l.highest,
    bidCount: l.bidCount,
    minNextBid: minNextBid(l.base.basePrice, l.highest),
    endsAt: new Date(l.endsAt).toISOString(),
    status,
    leading: !!clubId && l.leaderClubId === clubId,
    winnerClubId: status === "sold" ? l.leaderClubId : null,
  };
}

const squadSalary = (clubId: string) =>
  (playersByClub.get(clubId) ?? []).reduce((s, p) => s + salaryOf(p.currentAbility, p.age), 0);

export function financeOf(clubId: string, now = Date.now()): AuctionFinance {
  const mine = lots.filter((l) => l.leaderClubId === clubId && lotStatus(l, now) === "open");
  const blocked = mine.reduce((s, l) => s + l.highest!, 0);
  const wageTotal = squadSalary(clubId);
  return {
    clubId,
    budget: BUDGET,
    blocked,
    available: BUDGET - blocked,
    squadCount: playersByClub.get(clubId)?.length ?? 0,
    leadingCount: mine.length,
    squadMax: SQUAD_MAX,
    wageTotal,
    leadingWages: mine.reduce((s, l) => s + l.base.salary, 0),
    // Mock tavan: mevcut maaşın biraz üstü; birkaç pahalı oyuncuda dolar.
    wageCap: round(wageTotal + 2_500_000, 100_000),
  };
}

export function auctionState(clubId: string | null, now = Date.now()): AuctionState {
  const status = now >= Math.max(...lots.map((l) => l.endsAt)) ? "closed" : auction.status;
  return {
    auction: { ...auction, status },
    lots: lots.map((l) => viewLot(l, clubId, now)),
    finance: clubId ? financeOf(clubId, now) : null,
    serverTime: new Date(now).toISOString(),
  };
}

export type BidOutcome =
  | { ok: true; lot: Lot; finance: AuctionFinance }
  | { ok: false; status: 404 | 409; code: string; message: string; details?: unknown };

const fail = (code: string, message: string, details?: unknown): BidOutcome => ({
  ok: false,
  status: 409,
  code,
  message,
  ...(details ? { details } : {}),
});

export function placeBid(
  clubId: string,
  lotId: string,
  amount: number,
  now = Date.now(),
): BidOutcome {
  const l = lots.find((x) => x.base.id === lotId);
  if (!l) return { ok: false, status: 404, code: "not_found", message: "Oyuncu havuzda yok" };
  if (lotStatus(l, now) !== "open") return fail("auction_closed", "Bu oyuncunun süresi doldu");
  if (l.base.sellerClubId === clubId) return fail("own_player", "Kendi oyuncuna teklif veremezsin");
  if (l.leaderClubId === clubId) return fail("already_leading", "En yüksek teklif zaten senin");
  const min = minNextBid(l.base.basePrice, l.highest);
  if (amount < min) return fail("bid_too_low", "Teklif çok düşük", { minNextBid: min });
  const f = financeOf(clubId, now);
  if (amount > f.available) return fail("insufficient_funds", "Kullanılabilir bütçe yetmiyor");
  if (f.squadCount + f.leadingCount + 1 > f.squadMax) return fail("squad_full", "Kadro dolu");
  if (f.wageTotal + f.leadingWages + l.base.salary > f.wageCap) {
    return fail("wage_cap_exceeded", "Maaş tavanı aşılıyor");
  }
  l.highest = amount;
  l.leaderClubId = clubId;
  l.bidCount += 1;
  if (l.endsAt - now < EXTENSION_MS) l.endsAt = now + EXTENSION_MS;
  return { ok: true, lot: viewLot(l, clubId, now), finance: financeOf(clubId, now) };
}

/** Rakip kulüp teklifi (mock): önde olan kulübü en düşük artışla geçer. */
export function rivalBid(lotId: string, now = Date.now()) {
  const l = lots.find((x) => x.base.id === lotId);
  if (!l || lotStatus(l, now) !== "open") return;
  const rival = clubs.find((c) => c.isBot && c.id !== l.leaderClubId)!;
  l.highest = minNextBid(l.base.basePrice, l.highest);
  l.leaderClubId = rival.id;
  l.bidCount += 1;
  if (l.endsAt - now < EXTENSION_MS) l.endsAt = now + EXTENSION_MS;
}

/**
 * Tarayıcıda "teklifin geçildi" görülebilsin diye: tek numaralı oyunculara verilen teklif
 * 15 saniye sonra bir bot kulüp tarafından geçilir. Testlerde çalışmaz.
 */
export function scheduleRival(lotId: string) {
  if (import.meta.env.MODE === "test") return;
  if (Number(lotId.split("-")[1]) % 2 === 0) return;
  const t = setTimeout(() => {
    pendingRivals.delete(t);
    rivalBid(lotId);
  }, 15_000);
  pendingRivals.add(t);
}

/** Testler için: bir oyuncunun bitişini ayarla (uzatmayı denemek için). */
export function setLotEndsAt(lotId: string, at: number) {
  const l = lots.find((x) => x.base.id === lotId);
  if (l) l.endsAt = at;
}
