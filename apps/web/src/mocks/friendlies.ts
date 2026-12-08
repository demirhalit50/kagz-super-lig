/**
 * Mock dostluk maçı (gerçekte sunucu `league/friendlies.ts`; shared `friendly.ts`). Kurallar
 * sunucudakiyle aynı (varsayılan ayarlar). Mock sadeleştirmesi: karşı kulübün menajeri olarak giriş
 * yapılamadığı için ondan gelen bir teklif tohumlanır; herkese açık listede oynanmış bir maç olarak
 * mock fikstürlerinden ilk oynanmış maç gösterilir; kabul edilen maç mock takvimine girmez.
 * Bahisli dostluk maçı: gelen teklif bahislidir; tutar sınırı denetlenir, mock cüzdanı değişmez.
 */
import {
  friendlyTimeProblem,
  type ClubFriendlies,
  type Friendly,
  type FriendlyErrorCode,
  type FriendlyRules,
  type ProposeFriendlyBody,
} from "@kagz/shared";
import { clubs, fixtures, MOCK_TRADE_PARTNER_ID, mockUser } from "./data";

const MIN = 60_000;
const HOUR = 60 * MIN;

/** shared `FriendlyRules` (sunucuda `friendly.*` ayarları). */
export const MOCK_FRIENDLY_RULES: FriendlyRules = {
  minLeadMinutes: 10,
  maxLeadDays: 7,
  clashHours: 2,
  ttlHours: 24,
  maxOpen: 3,
  wager: { min: 100, max: 2000, perWeek: 2 },
};

let friendlies: Friendly[] = [];
let seq = 0;

export function resetFriendlies() {
  seq = 0;
  const now = Date.now();
  const own = mockUser.clubId!;
  const played = fixtures.find((f) => f.status === "played");
  friendlies = [
    {
      id: "friendly-incoming",
      proposerClubId: MOCK_TRADE_PARTNER_ID,
      receiverClubId: own,
      scheduledAt: new Date(now + 26 * HOUR).toISOString(),
      status: "pending",
      expiresAt: new Date(now + 20 * HOUR).toISOString(),
      createdAt: new Date(now - 4 * HOUR).toISOString(),
      fixture: null,
      wager: { amount: 500, status: "held", winnerClubId: null },
    },
  ];
  if (played) {
    friendlies.push({
      id: "friendly-played",
      proposerClubId: played.homeClubId,
      receiverClubId: played.awayClubId,
      scheduledAt: played.scheduledAt,
      status: "accepted",
      expiresAt: played.scheduledAt,
      createdAt: new Date(Date.parse(played.scheduledAt) - 24 * HOUR).toISOString(),
      fixture: { id: played.id, status: "played", score: played.score ?? null },
    });
  }
}
resetFriendlies();

type Result =
  | { ok: true; friendly: Friendly }
  | {
      ok: false;
      status: number;
      code: FriendlyErrorCode | "not_found" | "forbidden";
      message: string;
    };

const fail = (code: FriendlyErrorCode, message: string): Result => ({
  ok: false,
  status: 409,
  code,
  message,
});

/** Süresi dolan bekleyen teklif `expired` görünür. */
const current = (f: Friendly, now = Date.now()): Friendly =>
  f.status === "pending" && Date.parse(f.expiresAt) <= now ? { ...f, status: "expired" } : f;

export const publicFriendlies = (): Friendly[] =>
  friendlies
    .map((f) => current(f))
    .filter((f) => f.status === "accepted")
    .sort((a, b) => b.scheduledAt.localeCompare(a.scheduledAt));

export const clubFriendlies = (clubId: string): ClubFriendlies => ({
  friendlies: friendlies
    .filter((f) => f.proposerClubId === clubId || f.receiverClubId === clubId)
    .map((f) => current(f))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  rules: MOCK_FRIENDLY_RULES,
});

const canPlay = (clubId: string) => {
  const c = clubs.find((x) => x.id === clubId);
  return !!c && !c.isBot && !!c.ownerName;
};

/** İki kulübün oynanmamış maçları ve kabul edilmiş dostluk maçları. */
const busy = (ids: readonly string[]) => [
  ...fixtures
    .filter(
      (f) =>
        ["scheduled", "locked", "live"].includes(f.status) &&
        (ids.includes(f.homeClubId) || ids.includes(f.awayClubId)),
    )
    .map((f) => new Date(f.scheduledAt)),
  ...friendlies
    .filter(
      (f) =>
        f.status === "accepted" &&
        f.fixture?.status === "scheduled" &&
        (ids.includes(f.proposerClubId) || ids.includes(f.receiverClubId)),
    )
    .map((f) => new Date(f.scheduledAt)),
];

function timeError(at: Date, ids: readonly string[]): Result | null {
  const r = MOCK_FRIENDLY_RULES;
  const problem = friendlyTimeProblem(at, new Date(), busy(ids), r);
  if (problem === "too_soon")
    return fail(problem, `Maç en erken ${r.minLeadMinutes} dakika sonraya konur`);
  if (problem === "too_late") return fail(problem, `Maç en geç ${r.maxLeadDays} gün sonraya konur`);
  if (problem === "clash") {
    return fail(
      problem,
      `Bu saat iki kulüpten birinin başka bir maçına ${r.clashHours} saatten yakın`,
    );
  }
  return null;
}

export function proposeFriendly(clubId: string, body: ProposeFriendlyBody): Result {
  const now = Date.now();
  if (body.opponentClubId === clubId || !canPlay(body.opponentClubId)) {
    return fail("invalid_opponent", "Bu kulüple dostluk maçı yapılamaz");
  }
  const open = friendlies.filter(
    (f) => f.proposerClubId === clubId && current(f, now).status === "pending",
  ).length;
  if (open >= MOCK_FRIENDLY_RULES.maxOpen) {
    return fail("too_many_open", "Açık teklif sınırına ulaştın");
  }
  const at = new Date(body.scheduledAt);
  const err = timeError(at, [clubId, body.opponentClubId]);
  if (err) return err;
  const w = MOCK_FRIENDLY_RULES.wager!;
  if (body.wager !== undefined && (body.wager < w.min || body.wager > w.max)) {
    return fail("invalid_wager", `Bahis ${w.min}–${w.max} jeton arasında olur`);
  }
  const expiresAt = Math.min(
    now + MOCK_FRIENDLY_RULES.ttlHours * HOUR,
    at.getTime() - MOCK_FRIENDLY_RULES.minLeadMinutes * MIN,
  );
  const friendly: Friendly = {
    id: `friendly-${++seq}`,
    proposerClubId: clubId,
    receiverClubId: body.opponentClubId,
    scheduledAt: at.toISOString(),
    status: "pending",
    expiresAt: new Date(expiresAt).toISOString(),
    createdAt: new Date(now).toISOString(),
    fixture: null,
    ...(body.wager !== undefined
      ? { wager: { amount: body.wager, status: "held" as const, winnerClubId: null } }
      : {}),
  };
  friendlies.push(friendly);
  return { ok: true, friendly };
}

function update(clubId: string, id: string, action: "accept" | "reject" | "withdraw"): Result {
  const i = friendlies.findIndex((f) => f.id === id);
  const row = friendlies[i];
  if (!row) return { ok: false, status: 404, code: "not_found", message: "Teklif bulunamadı" };
  const party = action === "withdraw" ? row.proposerClubId : row.receiverClubId;
  if (party !== clubId) {
    return { ok: false, status: 403, code: "forbidden", message: "Bu işlemi yapamazsın" };
  }
  if (current(row).status !== "pending") {
    return fail("not_pending", "Bu teklif artık beklemede değil");
  }
  let next: Friendly;
  if (action === "accept") {
    const err = timeError(new Date(row.scheduledAt), [row.proposerClubId, row.receiverClubId]);
    if (err) return err;
    next = {
      ...row,
      status: "accepted",
      fixture: { id: `friendly-fx-${row.id}`, status: "scheduled", score: null },
    };
  } else {
    next = {
      ...row,
      status: action === "reject" ? "rejected" : "withdrawn",
      ...(row.wager ? { wager: { ...row.wager, status: "refunded" as const } } : {}),
    };
  }
  friendlies[i] = next;
  return { ok: true, friendly: next };
}

export const acceptFriendly = (clubId: string, id: string) => update(clubId, id, "accept");
export const closeFriendly = (clubId: string, id: string, action: "reject" | "withdraw") =>
  update(clubId, id, action);
