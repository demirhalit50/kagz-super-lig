/**
 * Mock takas ve doğrudan satış (gerçekte sunucu; shared `trade.ts`). Kurallar sunucudakiyle aynı:
 * yalnızca transfer dönemi açıkken, yalnızca menajerli iki kulüp, A takımdan A takıma, adalet
 * sınırı, kabulde kadro / maaş tavanı / bütçe denetimi. Mock sadeleştirmesi: sayılar varsayılan
 * ayarlardan; karşı kulübün menajeri olarak giriş yapılamadığı için ondan gelen bir teklif
 * tohumlanır.
 *
 * Kiralama (`kind: "loan"`; GAME_DESIGN › Kiralık oyuncu) aynı akıştan geçer. Mock sadeleştirmesi:
 * yalnızca A takım oyuncuları (PAF yok), adalet sınırı yok, oyuncu sezon sonunda dönmez.
 */
import {
  TRADE_MAX_VALUE_GAP,
  tradeSideValue,
  tradeValueGapOk,
  type ActiveLoan,
  type ClubTrades,
  type PlayerPublic,
  type ProposeTradeBody,
  type Trade,
  type TradeBoard,
  type TradeBoardPlayer,
  type TradeErrorCode,
  type TradeMoney,
  type TradeRules,
  type TradeStatus,
} from "@kagz/shared";
import { financeOf, transferWindow } from "./auction";
import { clubs, MOCK_TRADE_PARTNER_ID, mockUser, playersByClub } from "./data";
import {
  addTransaction,
  freezePastWages,
  listedPlayers,
  mockBasePrice,
  salaryOfPlayer,
  seasonsLeftOf,
  SQUAD_MIN,
} from "./economy";
import { addHeadline } from "./news";

const HOUR = 3_600_000;
/** shared `TradeRules` (sunucuda `trade.*` ve `league.squad*` ayarları). */
const rules = (clubId: string): TradeRules => ({
  maxValueGap: TRADE_MAX_VALUE_GAP,
  maxOpen: 5,
  ttlHours: 24,
  squadMin: SQUAD_MIN,
  squadMax: financeOf(clubId).squadMax,
  loan: LOAN_RULES,
});

/** `settings` › `loanPlayer.*` varsayılanları. */
const LOAN_RULES = { maxAge: 23, maxIn: 2, maxOut: 2 };
/** Kiralamanın bittiği sezon (mock'ta tek sezon). */
const LOAN_UNTIL_SEASON = 1;
/** Kiralık oyuncu → kiralamanın başladığı an. */
const loanStarts = new Map<string, number>();

interface TradeState {
  id: string;
  kind: "trade" | "loan";
  windowId: string;
  proposerClubId: string;
  receiverClubId: string;
  players: { player: PlayerPublic; fromClubId: string; basePrice: number }[];
  money: TradeMoney | null;
  values: { proposer: number; receiver: number };
  status: TradeStatus;
  createdAt: number;
  expiresAt: number;
  respondedAt: number | null;
}

let trades: TradeState[] = [];
let nextId = 1;

/** Kabul edilen teklifler (son transferler mock'u için). */
export const acceptedTrades = () =>
  trades.flatMap((t) =>
    t.status === "accepted" && t.respondedAt !== null ? [{ ...t, respondedAt: t.respondedAt }] : [],
  );

export type TradeOutcome =
  | { ok: true; trade: Trade }
  | { ok: false; status: 403 | 404 | 409; code: string; message: string; details?: unknown };

const fail = (code: TradeErrorCode, message: string, details?: unknown): TradeOutcome => ({
  ok: false,
  status: 409,
  code,
  message,
  ...(details ? { details } : {}),
});
const forbidden = (message: string): TradeOutcome => ({
  ok: false,
  status: 403,
  code: "forbidden",
  message,
});

const priceOf = (p: PlayerPublic) => mockBasePrice(p.currentAbility, p.age);
const squadOf = (clubId: string) => playersByClub.get(clubId) ?? [];
const inSquad = (clubId: string, playerId: string) =>
  squadOf(clubId).some((p) => p.id === playerId);
/** Takas yapabilen kulüp: menajerli, bot değil. */
const tradingClub = (clubId: string) =>
  clubs.find((c) => c.id === clubId && !c.isBot && c.ownerName !== null) ?? null;

/** Okunurken hesaplanan durum: süresi dolan ya da oyuncusu ayrılan teklif. */
function effectiveStatus(t: TradeState, now: number): TradeStatus {
  if (t.status !== "pending") return t.status;
  const window = transferWindow(now);
  if (now >= t.expiresAt || !window.open || window.id !== t.windowId) return "expired";
  if (t.players.some((p) => !inSquad(p.fromClubId, p.player.id))) return "cancelled";
  return "pending";
}

function view(t: TradeState, now: number): Trade {
  const side = (from: string) =>
    t.players
      .filter((p) => p.fromClubId === from)
      .map(({ player, basePrice }) => {
        const current = [...playersByClub.values()].flat().find((p) => p.id === player.id);
        const p = current ?? player;
        return {
          player: p,
          basePrice,
          salary: salaryOfPlayer(p),
          contractSeasonsLeft: Math.min(5, seasonsLeftOf(p)),
        };
      });
  return {
    id: t.id,
    kind: t.kind,
    proposerClubId: t.proposerClubId,
    receiverClubId: t.receiverClubId,
    proposerPlayers: side(t.proposerClubId),
    receiverPlayers: side(t.receiverClubId),
    money: t.money,
    values: t.values,
    status: effectiveStatus(t, now),
    createdAt: new Date(t.createdAt).toISOString(),
    expiresAt: new Date(t.expiresAt).toISOString(),
    respondedAt: t.respondedAt === null ? null : new Date(t.respondedAt).toISOString(),
  };
}

const windowOf = (now: number) => {
  const w = transferWindow(now);
  return { open: w.open, endsAt: w.endsAt };
};

const openCount = (clubId: string, now: number) =>
  trades.filter((t) => t.proposerClubId === clubId && effectiveStatus(t, now) === "pending").length;

/** Kulübün süren kiralamaları (kiraladıkları ve kiraya verdikleri). */
function activeLoans(clubId: string): ActiveLoan[] {
  return [...playersByClub.values()]
    .flat()
    .filter((p) => p.loan && (p.clubId === clubId || p.loan.fromClubId === clubId))
    .map((p) => ({
      player: p,
      ownerClubId: p.loan!.fromClubId,
      borrowerClubId: p.clubId!,
      untilSeason: p.loan!.untilSeason,
      startedAt: new Date(loanStarts.get(p.id) ?? Date.now()).toISOString(),
    }));
}

const loanCount = (clubId: string, side: "in" | "out") =>
  activeLoans(clubId).filter((l) => (side === "in" ? l.borrowerClubId : l.ownerClubId) === clubId)
    .length;

/** Kiralanabilir mi: yaş, sözleşme, kendisi kiralık değil, havuzda değil. */
const loanable = (p: PlayerPublic) =>
  p.age <= LOAN_RULES.maxAge && seasonsLeftOf(p) > 1 && !p.loan && !listedPlayers.has(p.id);

export function clubTrades(clubId: string, now = Date.now()): ClubTrades {
  return {
    loans: activeLoans(clubId),
    trades: trades
      .filter((t) => t.proposerClubId === clubId || t.receiverClubId === clubId)
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 50)
      .map((t) => view(t, now)),
    window: windowOf(now),
    rules: rules(clubId),
  };
}

export type BoardOutcome =
  { ok: true; board: TradeBoard } | { ok: false; code: string; message: string };

export function tradeBoard(clubId: string, partnerClubId: string, now = Date.now()): BoardOutcome {
  if (partnerClubId === clubId || !tradingClub(partnerClubId)) {
    return { ok: false, code: "invalid_partner", message: "Bu kulüple takas yapılamaz" };
  }
  const boardPlayers = (id: string, own: boolean): TradeBoardPlayer[] =>
    squadOf(id).map((p) => ({
      player: p,
      basePrice: priceOf(p),
      salary: own ? salaryOfPlayer(p) : null,
      listed: listedPlayers.has(p.id),
      loanable: loanable(p),
    }));
  const f = financeOf(clubId, now);
  const pf = financeOf(partnerClubId, now);
  return {
    ok: true,
    board: {
      window: windowOf(now),
      rules: rules(clubId),
      own: {
        clubId,
        players: boardPlayers(clubId, true),
        available: f.available,
        squadCount: f.squadCount,
        leadingCount: f.leadingCount,
        wageTotal: f.wageTotal,
        leadingWages: f.leadingWages,
        wageCap: f.wageCap,
        openCount: openCount(clubId, now),
        loanedIn: loanCount(clubId, "in"),
        loanedOut: loanCount(clubId, "out"),
      },
      partner: {
        clubId: partnerClubId,
        players: boardPlayers(partnerClubId, false),
        budget: pf.budget,
        squadCount: pf.squadCount,
        wageTotal: pf.wageTotal,
        wageCap: pf.wageCap,
        loanedIn: loanCount(partnerClubId, "in"),
        loanedOut: loanCount(partnerClubId, "out"),
      },
    },
  };
}

/** Oyuncular kulübün A takımında mı, havuzda değil mi. */
function sidePlayers(clubId: string, ids: readonly string[]): PlayerPublic[] | TradeOutcome {
  const squad = squadOf(clubId);
  const found = ids.map((id) => squad.find((p) => p.id === id));
  if (found.some((p) => !p)) {
    return fail("player_unavailable", "Oyunculardan biri o kulübün A takımında değil");
  }
  if (ids.some((id) => listedPlayers.has(id))) {
    return fail("player_listed", "Havuza konmuş oyuncu takasa konamaz");
  }
  if (found.some((p) => p!.loan)) {
    return fail("player_on_loan", "Kiralık oynayan oyuncu teklife konamaz");
  }
  return found as PlayerPublic[];
}

/** Kulübün takastan sonraki durumu (sunucudaki `assertSide` ile aynı kurallar). */
function checkSide(
  clubId: string,
  leaving: readonly PlayerPublic[],
  arriving: readonly PlayerPublic[],
  pays: number,
  now: number,
): TradeOutcome | null {
  const f = financeOf(clubId, now);
  const r = rules(clubId);
  const listedHere = squadOf(clubId).filter((p) => listedPlayers.has(p.id)).length;
  const after = f.squadCount - leaving.length + arriving.length;
  if (
    (after + f.leadingCount > r.squadMax && arriving.length > leaving.length) ||
    (after - listedHere < r.squadMin && leaving.length > arriving.length)
  ) {
    return fail("squad_size", "Takastan sonra kadro sınırların dışına çıkıyor", { clubId });
  }
  const outWages = leaving.reduce((s, p) => s + salaryOfPlayer(p), 0);
  const inWages = arriving.reduce((s, p) => s + salaryOfPlayer(p), 0);
  if (f.wageTotal - outWages + inWages + f.leadingWages > f.wageCap && inWages > outWages) {
    return fail("wage_cap_exceeded", "Takastan sonra maaş tavanı aşılıyor", { clubId });
  }
  if (pays > f.available) {
    return fail("insufficient_funds", "Kullanılabilir bütçe yetmiyor", { clubId });
  }
  return null;
}

export function proposeTrade(
  clubId: string,
  body: ProposeTradeBody,
  now = Date.now(),
): TradeOutcome {
  const window = transferWindow(now);
  if (!window.open || !window.endsAt) {
    return fail("window_closed", "Takas yalnızca transfer dönemi açıkken yapılır");
  }
  const receiverId = body.receiverClubId;
  if (receiverId === clubId || !tradingClub(clubId) || !tradingClub(receiverId)) {
    return fail("invalid_partner", "Bu kulüple takas yapılamaz");
  }
  const r = rules(clubId);
  if (openCount(clubId, now) >= r.maxOpen) {
    return fail("too_many_open", "Açık teklif sınırına ulaştın");
  }
  const offered = sidePlayers(clubId, body.offeredPlayerIds);
  if (!Array.isArray(offered)) return offered;
  const requested = sidePlayers(receiverId, body.requestedPlayerIds);
  if (!Array.isArray(requested)) return requested;
  const money = body.money ?? null;
  if (body.kind === "loan") return proposeLoan(clubId, receiverId, offered, requested, money, now);
  const values = {
    proposer: tradeSideValue("proposer", offered.map(priceOf), money),
    receiver: tradeSideValue("receiver", requested.map(priceOf), money),
  };
  if (!tradeValueGapOk(values.proposer, values.receiver, r.maxValueGap)) {
    return fail("value_gap", "Değerler arasındaki fark çok büyük", {
      ...values,
      minRatio: 1 - r.maxValueGap,
    });
  }
  const side = checkSide(
    clubId,
    offered,
    requested,
    money?.payer === "proposer" ? money.amount : 0,
    now,
  );
  if (side) return side;
  const t: TradeState = {
    id: `trade-${nextId++}`,
    kind: "trade",
    windowId: window.id,
    proposerClubId: clubId,
    receiverClubId: receiverId,
    players: [
      ...offered.map((p) => ({ player: p, fromClubId: clubId, basePrice: priceOf(p) })),
      ...requested.map((p) => ({ player: p, fromClubId: receiverId, basePrice: priceOf(p) })),
    ],
    money,
    values,
    status: "pending",
    createdAt: now,
    expiresAt: Math.min(now + r.ttlHours * HOUR, Date.parse(window.endsAt)),
    respondedAt: null,
  };
  trades.push(t);
  return { ok: true, trade: view(t, now) };
}

/** Kiralama teklifi: oyuncular tek yönde; kiralayan maaşı ve bedeli öder. */
function proposeLoan(
  clubId: string,
  receiverId: string,
  offered: PlayerPublic[],
  requested: PlayerPublic[],
  money: TradeMoney | null,
  now: number,
): TradeOutcome {
  const players = offered.length ? offered : requested;
  if (players.some((p) => p.age > LOAN_RULES.maxAge)) {
    return fail("loan_too_old", "Bu oyuncu kiralama için yaş sınırının üstünde");
  }
  if (players.some((p) => seasonsLeftOf(p) <= 1)) {
    return fail("loan_contract_ending", "Sözleşmesi bu sezon biten oyuncu kiralanamaz");
  }
  const borrower = offered.length ? receiverId : clubId;
  const owner = offered.length ? clubId : receiverId;
  if (loanCount(borrower, "in") + players.length > LOAN_RULES.maxIn) {
    return fail("loan_limit", "Kulüplerden biri kiralama sınırına ulaştı", {
      clubId: borrower,
      side: "in",
    });
  }
  if (loanCount(owner, "out") + players.length > LOAN_RULES.maxOut) {
    return fail("loan_limit", "Kulüplerden biri kiralama sınırına ulaştı", {
      clubId: owner,
      side: "out",
    });
  }
  const side = checkSide(borrower, [], players, money?.amount ?? 0, now);
  if (side) return side;
  const window = transferWindow(now);
  const values = {
    proposer: tradeSideValue("proposer", offered.map(priceOf), money),
    receiver: tradeSideValue("receiver", requested.map(priceOf), money),
  };
  const t: TradeState = {
    id: `trade-${nextId++}`,
    kind: "loan",
    windowId: window.id,
    proposerClubId: clubId,
    receiverClubId: receiverId,
    players: players.map((p) => ({ player: p, fromClubId: owner, basePrice: priceOf(p) })),
    money,
    values,
    status: "pending",
    createdAt: now,
    expiresAt: Math.min(now + rules(clubId).ttlHours * HOUR, Date.parse(window.endsAt!)),
    respondedAt: null,
  };
  trades.push(t);
  return { ok: true, trade: view(t, now) };
}

function findTrade(clubId: string, tradeId: string): TradeState | TradeOutcome {
  const t = trades.find((x) => x.id === tradeId);
  if (!t || (t.proposerClubId !== clubId && t.receiverClubId !== clubId)) {
    return { ok: false, status: 404, code: "not_found", message: "Teklif bulunamadı" };
  }
  return t;
}

const clubName = (id: string) => clubs.find((c) => c.id === id)?.name ?? "?";
const fullName = (p: PlayerPublic) => `${p.firstName} ${p.lastName}`;

/** Gelen teklifi kabul et: takas hemen gerçekleşir. */
export function acceptTrade(clubId: string, tradeId: string, now = Date.now()): TradeOutcome {
  const t = findTrade(clubId, tradeId);
  if ("ok" in t) return t;
  if (t.receiverClubId !== clubId) return forbidden("Teklifi yalnızca karşı taraf kabul eder");
  if (!transferWindow(now).open) {
    return fail("window_closed", "Takas yalnızca transfer dönemi açıkken yapılır");
  }
  const status = effectiveStatus(t, now);
  if (status === "cancelled") {
    return fail("player_unavailable", "Oyunculardan biri o kulübün A takımında değil");
  }
  if (status !== "pending") return fail("not_pending", "Bu teklif artık beklemede değil");
  const ids = (from: string) =>
    t.players.filter((p) => p.fromClubId === from).map((p) => p.player.id);
  const fromProposer = sidePlayers(t.proposerClubId, ids(t.proposerClubId));
  if (!Array.isArray(fromProposer)) return fromProposer;
  const fromReceiver = sidePlayers(t.receiverClubId, ids(t.receiverClubId));
  if (!Array.isArray(fromReceiver)) return fromReceiver;
  const pays = (s: "proposer" | "receiver") => (t.money?.payer === s ? t.money.amount : 0);
  const check =
    checkSide(t.proposerClubId, fromProposer, fromReceiver, pays("proposer"), now) ??
    checkSide(t.receiverClubId, fromReceiver, fromProposer, pays("receiver"), now);
  if (check) return check;

  // Oyuncular sözleşmesiyle geçer; forma numarası boşsa korunur.
  const move = (list: PlayerPublic[], from: string, to: string) => {
    const moving = new Set(list.map((p) => p.id));
    const target = squadOf(to);
    const taken = new Set(target.map((p) => p.shirtNumber).filter((n) => n !== null));
    const moved = list.map((p) => {
      let shirt = p.shirtNumber;
      if (shirt === null || taken.has(shirt)) {
        shirt = Array.from({ length: 99 }, (_, i) => i + 1).find((n) => !taken.has(n)) ?? null;
      }
      if (shirt !== null) taken.add(shirt);
      return { ...p, clubId: to, shirtNumber: shirt };
    });
    playersByClub.set(
      from,
      squadOf(from).filter((p) => !moving.has(p.id)),
    );
    playersByClub.set(to, [...squadOf(to), ...moved]);
  };
  // Oynanmış maçların maaşı kadro değişmeden önceki toplamdan kalır.
  freezePastWages(t.proposerClubId);
  freezePastWages(t.receiverClubId);
  move(fromProposer, t.proposerClubId, t.receiverClubId);
  move(fromReceiver, t.receiverClubId, t.proposerClubId);
  if (t.kind === "loan") {
    for (const tp of t.players) {
      const borrower = tp.fromClubId === t.proposerClubId ? t.receiverClubId : t.proposerClubId;
      const p = squadOf(borrower).find((x) => x.id === tp.player.id);
      if (p) p.loan = { fromClubId: tp.fromClubId, untilSeason: LOAN_UNTIL_SEASON };
      loanStarts.set(tp.player.id, now);
    }
  }

  if (t.money) {
    const payer = t.money.payer === "proposer" ? t.proposerClubId : t.receiverClubId;
    const payee = payer === t.proposerClubId ? t.receiverClubId : t.proposerClubId;
    const at = new Date(now).toISOString();
    addTransaction(payer, {
      id: `${t.id}-out`,
      at,
      kind: "transferPurchase",
      amount: -t.money.amount,
      description: `${t.kind === "loan" ? "Kiralama" : "Takas"}: ${clubName(payee)}`,
    });
    addTransaction(payee, {
      id: `${t.id}-in`,
      at,
      kind: "transferSale",
      amount: t.money.amount,
      description: `${t.kind === "loan" ? "Kiralama" : "Takas"}: ${clubName(payer)}`,
    });
  }

  t.status = "accepted";
  t.respondedAt = now;
  const moved = new Set(t.players.map((p) => p.player.id));
  for (const other of trades) {
    if (
      other !== t &&
      other.status === "pending" &&
      other.players.some((p) => moved.has(p.player.id))
    ) {
      other.status = "cancelled";
      other.respondedAt = now;
    }
  }

  const line = (from: string, to: string, list: PlayerPublic[]) =>
    list.length ? `${clubName(from)} → ${clubName(to)}: ${list.map(fullName).join(", ")}` : null;
  addHeadline(
    {
      title: `${t.kind === "loan" ? "Kiralık" : "Takas"}: ${clubName(t.proposerClubId)} – ${clubName(t.receiverClubId)}`,
      body: [
        line(t.proposerClubId, t.receiverClubId, fromProposer),
        line(t.receiverClubId, t.proposerClubId, fromReceiver),
        t.money
          ? `Para: ${t.money.amount.toLocaleString("tr-TR")} € (${clubName(
              t.money.payer === "proposer" ? t.proposerClubId : t.receiverClubId,
            )} öder)`
          : null,
      ]
        .filter((l): l is string => l !== null)
        .join("\n"),
      clubIds: [t.proposerClubId, t.receiverClubId],
      playerIds: [...moved],
    },
    new Date(now),
  );
  return { ok: true, trade: view(t, now) };
}

/** Gelen teklifi reddet ya da gönderdiğin teklifi geri çek. */
export function closeTrade(
  clubId: string,
  tradeId: string,
  action: "reject" | "withdraw",
  now = Date.now(),
): TradeOutcome {
  const t = findTrade(clubId, tradeId);
  if ("ok" in t) return t;
  if (action === "reject" && t.receiverClubId !== clubId) {
    return forbidden("Teklifi yalnızca karşı taraf reddeder");
  }
  if (action === "withdraw" && t.proposerClubId !== clubId) {
    return forbidden("Teklifi yalnızca gönderen geri çeker");
  }
  if (effectiveStatus(t, now) !== "pending") {
    return fail("not_pending", "Bu teklif artık beklemede değil");
  }
  t.status = action === "reject" ? "rejected" : "withdrawn";
  t.respondedAt = now;
  return { ok: true, trade: view(t, now) };
}

/**
 * Tohum: menajerli karşı kulüpten menajerin kulübüne bekleyen bir teklif (değerleri yakın iki
 * oyuncu, 2 saat önce gönderilmiş).
 */
function seedIncoming(now: number) {
  const window = transferWindow(now);
  const own = mockUser.clubId;
  if (!window.open || !window.endsAt || !own) return;
  const theirs = squadOf(MOCK_TRADE_PARTNER_ID).filter((p) => p.position !== "GK")[12];
  if (!theirs) return;
  const target = priceOf(theirs);
  const mine = squadOf(own)
    .filter((p) => p.position !== "GK")
    .sort((a, b) => Math.abs(priceOf(a) - target) - Math.abs(priceOf(b) - target))[0];
  if (!mine) return;
  const values = { proposer: target, receiver: priceOf(mine) };
  if (!tradeValueGapOk(values.proposer, values.receiver, TRADE_MAX_VALUE_GAP)) return;
  const createdAt = now - 2 * HOUR;
  trades.push({
    id: `trade-${nextId++}`,
    kind: "trade",
    windowId: window.id,
    proposerClubId: MOCK_TRADE_PARTNER_ID,
    receiverClubId: own,
    players: [
      { player: theirs, fromClubId: MOCK_TRADE_PARTNER_ID, basePrice: values.proposer },
      { player: mine, fromClubId: own, basePrice: values.receiver },
    ],
    money: null,
    values,
    status: "pending",
    createdAt,
    expiresAt: Math.min(createdAt + 24 * HOUR, Date.parse(window.endsAt)),
    respondedAt: null,
  });
}

/**
 * Tohum: karşı kulüpten menajere bekleyen bir kiralama teklifi (23 yaş altı bir oyuncusunu kiraya
 * vermek istiyor; 3 saat önce, takas tohumundan önce gönderilmiş).
 */
function seedIncomingLoan(now: number) {
  const window = transferWindow(now);
  const own = mockUser.clubId;
  if (!window.open || !window.endsAt || !own) return;
  const young = squadOf(MOCK_TRADE_PARTNER_ID)
    .filter((p) => loanable(p))
    .sort((a, b) => b.currentAbility - a.currentAbility)[0];
  if (!young) return;
  const createdAt = now - 3 * HOUR;
  trades.push({
    id: `trade-${nextId++}`,
    kind: "loan",
    windowId: window.id,
    proposerClubId: MOCK_TRADE_PARTNER_ID,
    receiverClubId: own,
    players: [{ player: young, fromClubId: MOCK_TRADE_PARTNER_ID, basePrice: priceOf(young) }],
    money: null,
    values: { proposer: priceOf(young), receiver: 0 },
    status: "pending",
    createdAt,
    expiresAt: Math.min(createdAt + 24 * HOUR, Date.parse(window.endsAt)),
    respondedAt: null,
  });
}

export function resetTrades(now = Date.now()) {
  trades = [];
  nextId = 1;
  loanStarts.clear();
  seedIncoming(now);
  seedIncomingLoan(now);
}
