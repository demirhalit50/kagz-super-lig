import {
  SPONSOR_BRANDS,
  type ClubSponsorState,
  type SponsorOffer,
  type SponsorOfferKind,
} from "@kagz/shared";
import { clubs, mockUser, playersByClub } from "./data";
import { addTransaction, currentSeason } from "./economy";

/**
 * Mock sponsor (gerçekte sunucu; GAME_DESIGN › Sponsor). Tutarlar GAME_DESIGN'daki öneri
 * (`economy.sponsor`). Mock sadeleştirmesi: mock fikstürü geçmişte başladığı için seçim süresi
 * "şimdiden 2 gün sonra"; menajerin kulübü dışındaki kulüplere sabit teklif kendiliğinden verilmiş.
 */
const AMOUNTS: Record<SponsorOfferKind, { upfront: number; bonus: number }> = {
  fixed: { upfront: 1_000_000, bonus: 0 },
  target: { upfront: 400_000, bonus: 1_400_000 },
  mixed: { upfront: 700_000, bonus: 600_000 },
};
const DEADLINE_MS = 2 * 86_400_000;

interface Choice {
  kind: SponsorOfferKind;
  chosenAt: string;
  auto: boolean;
}
const choices = new Map<string, Choice>();
let deadline = Date.now() + DEADLINE_MS;

/** İlk 11 gücü (en iyi 11 oyuncunun MY ortalaması) sırası, 1 = en güçlü. */
function strengthRank(clubId: string): number {
  const top11 = (id: string) => {
    const cas = (playersByClub.get(id) ?? []).map((p) => p.currentAbility).sort((a, b) => b - a);
    const first = cas.slice(0, 11);
    return first.reduce((s, v) => s + v, 0) / Math.max(1, first.length);
  };
  const order = clubs.map((c) => ({ id: c.id, v: top11(c.id) })).sort((a, b) => b.v - a.v);
  return order.findIndex((o) => o.id === clubId) + 1;
}

function offersOf(clubId: string): SponsorOffer[] {
  const index = Math.max(
    0,
    clubs.findIndex((c) => c.id === clubId),
  );
  const topN = Math.max(1, strengthRank(clubId) - 1);
  return (["fixed", "target", "mixed"] as const).map((kind, i) => ({
    kind,
    brand: SPONSOR_BRANDS[(index * 3 + i) % SPONSOR_BRANDS.length]!,
    ...AMOUNTS[kind],
    target: kind === "fixed" ? null : { topN },
  }));
}

function syncClub(clubId: string) {
  const club = clubs.find((c) => c.id === clubId);
  const choice = choices.get(clubId);
  if (!club) return;
  if (!choice) {
    delete club.sponsor;
    return;
  }
  const offer = offersOf(clubId).find((o) => o.kind === choice.kind)!;
  club.sponsor = { brand: offer.brand, kind: offer.kind };
}

export function sponsorState(clubId: string): ClubSponsorState {
  const offers = offersOf(clubId);
  const choice = choices.get(clubId);
  const chosen = choice ? offers.find((o) => o.kind === choice.kind)! : null;
  return {
    season: currentSeason(),
    offers,
    chosen: chosen && choice ? { ...chosen, chosenAt: choice.chosenAt, auto: choice.auto } : null,
    deadline: choice ? null : new Date(deadline).toISOString(),
    strengthRank: strengthRank(clubId),
    result: null,
  };
}

export function chooseSponsor(
  clubId: string,
  kind: SponsorOfferKind,
  now = Date.now(),
): { ok: true; state: ClubSponsorState } | { ok: false; code: string; message: string } {
  if (choices.has(clubId)) {
    return { ok: false, code: "sponsor_already_chosen", message: "Bu sezonun sponsoru seçildi" };
  }
  if (now > deadline) return { ok: false, code: "sponsor_closed", message: "Seçim süresi bitti" };
  const offer = offersOf(clubId).find((o) => o.kind === kind)!;
  choices.set(clubId, { kind, chosenAt: new Date(now).toISOString(), auto: false });
  addTransaction(clubId, {
    id: `${clubId}-sponsor-${currentSeason()}`,
    at: new Date(now).toISOString(),
    kind: "sponsor",
    amount: offer.upfront,
    description: `Sponsor: ${offer.brand} (peşin)`,
  });
  syncClub(clubId);
  return { ok: true, state: sponsorState(clubId) };
}

/** Testler için: süreyi değiştirir. */
export function setSponsorDeadline(at: number) {
  deadline = at;
}

export function resetSponsors(now = Date.now()) {
  choices.clear();
  deadline = now + DEADLINE_MS;
  for (const c of clubs) {
    if (c.id !== mockUser.clubId) {
      choices.set(c.id, { kind: "fixed", chosenAt: new Date(now).toISOString(), auto: true });
    }
    syncClub(c.id);
  }
}
