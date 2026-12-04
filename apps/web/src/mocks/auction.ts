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
  type CoachAuctionState,
  type CoachLot,
  type Lot,
  type PlayerPublic,
  type ScoutAuctionState,
  type ScoutLot,
} from "@kagz/shared";
import {
  checkCoachBid,
  coachBlocked,
  coachLots,
  coachLotsEnd,
  replaceCost,
  resetCoaches,
} from "./coach";
import {
  checkScoutBid,
  resetScouts,
  scoutBlocked,
  scoutLots,
  scoutLotsEnd,
  scoutReplaceCost,
} from "./scout";
import { clubs, playersByClub } from "./data";
import {
  budgetOf,
  contractOf,
  listedPlayers,
  mockBasePrice,
  round,
  salaryOf,
  salaryOfPlayer,
  seasonsLeftOf,
  SQUAD_MIN,
  squadWages,
  wageCap,
} from "./economy";

const HOUR = 3_600_000;
/** GAME_DESIGN › Dalgalı havuz: dönem 72 saat, 12 saatte bir dalga (6 dalga). */
const WAVE_HOURS = 12;
const WAVES = 6;
/** Mock havuzu: dalga başına 10 oyuncu (gerçekte her mevkiden 4: yaz 48; sayı yalnızca mock). */
const PER_WAVE = 10;
const EXTENSION_MS = 10 * 60_000;
const SQUAD_MAX = 25;

interface LotState {
  base: Omit<
    Lot,
    "highestBid" | "bidCount" | "minNextBid" | "endsAt" | "status" | "leading" | "winnerClubId"
  >;
  highest: number | null;
  leaderClubId: string | null;
  bidCount: number;
  endsAt: number;
  wave: number;
}

let auction: Auction;
/** Admin dönemi erken kapattıysa zamanı. */
let closedEarlyAt: number | null = null;
const windowStart = () => Date.parse(auction.startsAt);
const waveOpensAt = (k: number) => windowStart() + (k - 1) * WAVE_HOURS * HOUR;
const waveEndsAt = (k: number) => waveOpensAt(k) + WAVE_HOURS * HOUR;
/** Dalga çıkacak mı (erken kapanışta açılmamış dalgalar hiç çıkmaz). */
const waveReleased = (k: number) => closedEarlyAt === null || waveOpensAt(k) <= closedEarlyAt;
/** En son açılan dalga (0: dönem açılmadı). */
function currentWave(now: number): number {
  let k = 0;
  for (let i = 1; i <= WAVES; i++) if (waveOpensAt(i) <= now && waveReleased(i)) k = i;
  return k;
}
/** Bir kulübün o an gördüğü oyuncular: açılmış dalgalar + kendi koyduğu oyuncular. */
const visibleTo = (l: LotState, clubId: string | null, now: number) =>
  (l.base.sellerClubId !== null && l.base.sellerClubId === clubId) ||
  (waveReleased(l.wave) && waveOpensAt(l.wave) <= now);
let lots: LotState[] = [];
const pendingRivals = new Set<ReturnType<typeof setTimeout>>();

function buildPool(): LotState[] {
  const rng = new Rng("kagz-mock-auction-1");
  return Array.from({ length: WAVES * PER_WAVE }, (_, i) => {
    const wave = Math.floor(i / PER_WAVE) + 1;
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
      endsAt: waveEndsAt(wave),
      wave,
    };
  });
}

export function resetAuction(now = Date.now()) {
  for (const t of pendingRivals) clearTimeout(t);
  pendingRivals.clear();
  openWindow(now - 6 * HOUR);
  resetCoaches(Date.parse(auction.endsAt));
  resetScouts(Date.parse(auction.endsAt));
}

/** Dönemi `start`'ta açar (1. dalga o an); havuz yeniden kurulur. */
function openWindow(start: number) {
  closedEarlyAt = null;
  auction = {
    id: "auc-1",
    season: 1,
    kind: "summer",
    startsAt: new Date(start).toISOString(),
    endsAt: new Date(start + WAVES * WAVE_HOURS * HOUR).toISOString(),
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
    wave: l.wave,
  };
}

/** Dönemin son oyuncusunun bitişi (çıkacak dalgalar ve uzatmalar dahil). */
const windowEnd = () =>
  Math.max(windowStart(), ...lots.filter((l) => waveReleased(l.wave)).map((l) => l.endsAt));

function auctionView(now: number): Auction {
  const status = now < windowStart() ? "scheduled" : now >= windowEnd() ? "closed" : auction.status;
  const k = currentWave(now);
  const next = k < WAVES && closedEarlyAt === null ? waveOpensAt(k + 1) : null;
  return {
    ...auction,
    status,
    waves: {
      total: WAVES,
      current: k
        ? {
            number: k,
            opensAt: new Date(waveOpensAt(k)).toISOString(),
            endsAt: new Date(waveEndsAt(k)).toISOString(),
          }
        : null,
      nextOpensAt: next === null ? null : new Date(next).toISOString(),
    },
    ...(closedEarlyAt === null ? {} : { closedEarlyAt: new Date(closedEarlyAt).toISOString() }),
  };
}

export type WindowOutcome =
  { ok: true; auction: Auction } | { ok: false; code: string; message: string };

/** Admin: dönemi hemen aç (dalgalar şimdi başlar). */
export function adminOpenWindow(now = Date.now()): WindowOutcome {
  if (auctionView(now).status === "open") {
    return { ok: false, code: "auction_open", message: "Açık bir transfer dönemi var" };
  }
  openWindow(now);
  return { ok: true, auction: auctionView(now) };
}

/** Admin: açık dönemi erken kapat (yeni dalga açılmaz, açık oyuncular süresini doldurur). */
export function adminCloseWindow(now = Date.now()): WindowOutcome {
  if (auctionView(now).status !== "open" || closedEarlyAt !== null) {
    return { ok: false, code: "no_open_auction", message: "Açık transfer dönemi yok" };
  }
  closedEarlyAt = now;
  return { ok: true, auction: auctionView(now) };
}

export function financeOf(clubId: string, now = Date.now()): AuctionFinance {
  const mine = lots.filter((l) => l.leaderClubId === clubId && lotStatus(l, now) === "open");
  const blocked =
    mine.reduce((s, l) => s + l.highest!, 0) +
    coachBlocked(clubId, now) +
    scoutBlocked(clubId, now);
  const wageTotal = squadWages(clubId);
  const budget = budgetOf(clubId);
  return {
    clubId,
    budget,
    blocked,
    available: Math.max(0, budget - blocked),
    squadCount: playersByClub.get(clubId)?.length ?? 0,
    leadingCount: mine.length,
    squadMax: SQUAD_MAX,
    wageTotal,
    leadingWages: mine.reduce((s, l) => s + l.base.salary, 0),
    wageCap: wageCap(),
  };
}

export function auctionState(clubId: string | null, now = Date.now()): AuctionState {
  return {
    auction: auctionView(now),
    lots: lots.filter((l) => visibleTo(l, clubId, now)).map((l) => viewLot(l, clubId, now)),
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
  if (!visibleTo(l, clubId, now) || now < waveOpensAt(l.wave)) {
    return fail("auction_closed", "Bu oyuncunun dalgası açılmadı");
  }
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

export type ListingOutcome =
  { ok: true; lot: Lot } | { ok: false; status: 404 | 409; code: string; message: string };

const listingFail = (code: string, message: string): ListingOutcome => ({
  ok: false,
  status: 409,
  code,
  message,
});

const auctionOpen = (now: number) => auctionView(now).status === "open";

/**
 * Kendi oyuncunu havuza koy (mock). Dönem açıksa oyuncu hemen havuzda görünür ve dönem bitişine
 * kadar satışta kalır; satılmazsa kulübünde kalır.
 */
export function listPlayer(clubId: string, playerId: string, now = Date.now()): ListingOutcome {
  const squad = playersByClub.get(clubId) ?? [];
  const p = squad.find((x) => x.id === playerId);
  if (!p) return { ok: false, status: 404, code: "not_found", message: "Oyuncu kulübünde değil" };
  // Konduktan sonra açılan ilk dalgaya girer; son dalga açıldıysa (ya da dönem erken
  // kapandıysa) konamaz.
  const view = auctionView(now);
  if (view.status === "closed") return listingFail("listing_closed", "Transfer dönemi kapandı");
  const wave = view.status === "scheduled" ? 1 : currentWave(now) + 1;
  if (wave > WAVES || closedEarlyAt !== null) {
    return listingFail("listing_closed", "Son dalga açıldı; bu dönem için oyuncu konamaz");
  }
  if (listedPlayers.has(p.id)) return listingFail("already_listed", "Oyuncu zaten havuzda");
  const listedHere = squad.filter((x) => listedPlayers.has(x.id)).length;
  if (squad.length - listedHere - 1 < SQUAD_MIN) {
    return listingFail("squad_too_small", `A takımda en az ${SQUAD_MIN} oyuncu kalmalı`);
  }
  listedPlayers.add(p.id);
  const state: LotState = {
    base: {
      id: `lot-listed-${p.id}`,
      player: p,
      salary: salaryOfPlayer(p),
      contractSeasons: Math.min(3, Math.max(1, seasonsLeftOf(p))),
      basePrice: mockBasePrice(p.currentAbility, p.age),
      sellerClubId: clubId,
    },
    highest: null,
    leaderClubId: null,
    bidCount: 0,
    endsAt: waveEndsAt(wave),
    wave,
  };
  lots.push(state);
  return { ok: true, lot: viewLot(state, clubId, now) };
}

/** Havuzdan geri al: yalnızca dönem açılmadan önce. */
export function unlistPlayer(clubId: string, playerId: string, now = Date.now()): ListingOutcome {
  const i = lots.findIndex((l) => l.base.sellerClubId === clubId && l.base.player.id === playerId);
  if (i < 0 || !listedPlayers.has(playerId))
    return listingFail("not_listed", "Oyuncu havuzda değil");
  if (auctionOpen(now)) return listingFail("listing_started", "Dönem açıldı, geri alınamaz");
  const [removed] = lots.splice(i, 1);
  listedPlayers.delete(playerId);
  return { ok: true, lot: viewLot(removed!, clubId, now) };
}

/** Testler için: bir oyuncunun bitişini ayarla (uzatmayı denemek için). */
export function setLotEndsAt(lotId: string, at: number) {
  const l = lots.find((x) => x.base.id === lotId);
  if (l) l.endsAt = at;
}

/** Hoca havuzu: oyuncu açık artırmasıyla aynı dönem; bloke ortak. */
export function coachAuctionState(clubId: string | null, now = Date.now()): CoachAuctionState {
  const end = Math.max(coachLotsEnd(), ...lots.map((l) => l.endsAt));
  return {
    auction: { ...auction, status: now >= end ? "closed" : auction.status },
    lots: coachLots(clubId, now),
    finance: clubId ? financeOf(clubId, now) : null,
    replaceCost: clubId ? replaceCost(clubId) : null,
    serverTime: new Date(now).toISOString(),
  };
}

export type CoachBidOutcome =
  | { ok: true; lot: CoachLot; finance: AuctionFinance }
  | { ok: false; status: 404 | 409; code: string; message: string; details?: unknown };

/**
 * Hocaya teklif. Kazanılırsa eski hoca kovulacağı için tazminatı da kullanılabilir paradan
 * ayrılmış sayılır. Kadro ve oyuncu maaş tavanı kontrolü yoktur (TODO(design)).
 */
export function placeCoachBid(
  clubId: string,
  lotId: string,
  amount: number,
  now = Date.now(),
): CoachBidOutcome {
  const available = financeOf(clubId, now).available - (replaceCost(clubId) ?? 0);
  const r = checkCoachBid(clubId, lotId, amount, available, now);
  if (!r.ok) return r;
  const lot = r.apply();
  return { ok: true, lot, finance: financeOf(clubId, now) };
}

/** Avcı havuzu: oyuncu açık artırmasıyla aynı dönem; bloke ortak. */
export function scoutAuctionState(clubId: string | null, now = Date.now()): ScoutAuctionState {
  const end = Math.max(scoutLotsEnd(), ...lots.map((l) => l.endsAt));
  return {
    auction: { ...auction, status: now >= end ? "closed" : auction.status },
    lots: scoutLots(clubId, now),
    finance: clubId ? financeOf(clubId, now) : null,
    replaceCost: clubId ? scoutReplaceCost(clubId) : null,
    serverTime: new Date(now).toISOString(),
  };
}

export type ScoutBidOutcome =
  | { ok: true; lot: ScoutLot; finance: AuctionFinance }
  | { ok: false; status: 404 | 409; code: string; message: string; details?: unknown };

/** Avcıya teklif; kazanılırsa eski avcının tazminatı kullanılabilir paradan ayrılmış sayılır. */
export function placeScoutBid(
  clubId: string,
  lotId: string,
  amount: number,
  now = Date.now(),
): ScoutBidOutcome {
  const available = financeOf(clubId, now).available - (scoutReplaceCost(clubId) ?? 0);
  const r = checkScoutBid(clubId, lotId, amount, available, now);
  if (!r.ok) return r;
  const lot = r.apply();
  return { ok: true, lot, finance: financeOf(clubId, now) };
}
