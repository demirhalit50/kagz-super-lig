/**
 * Mock süper admin düzeltmeleri (oyuncu ve kulüp). Sunucudaki davranışın kopyası: yalnızca açık alanlar
 * değişir, MY yeniden hesaplanır, işlem kaydına yalnızca değişen alanlar düz anahtarlarla yazılır.
 */
import { computeCurrentAbility } from "@kagz/engine";
import {
  wholeAttributes,
  type AdminClubChanges,
  type AdminPlayerChanges,
  type Attributes,
  type Club,
  type PlayerPublic,
} from "@kagz/shared";
import { clubs, freeAgents, playersByClub } from "./data";
import { findYouthPlayer } from "./youth";

type Flat = Record<string, unknown>;

const clubName = (id: string | null) =>
  id === null ? "Serbest" : (clubs.find((c) => c.id === id)?.name ?? id);

export function findPlayer(id: string): PlayerPublic | undefined {
  for (const list of playersByClub.values()) {
    const p = list.find((x) => x.id === id);
    if (p) return p;
  }
  return freeAgents.find((x) => x.id === id) ?? findYouthPlayer(id);
}

const listOf = (clubId: string | null) =>
  clubId === null ? freeAgents : (playersByClub.get(clubId) ?? null);

/** Özellikleri `passing: 14` gibi düz anahtarlara açar (özellik adları gruplar arasında tekil). */
const flatAttributes = (a: Attributes): Flat => Object.assign({}, ...Object.values(a));

export type UpdateOutcome =
  | { ok: true; player: PlayerPublic; before: Flat; after: Flat }
  | { ok: false; status: 400 | 404 | 409; code: string; message: string };

export function updatePlayer(id: string, changes: AdminPlayerChanges): UpdateOutcome {
  const player = findPlayer(id);
  if (!player) return { ok: false, status: 404, code: "not_found", message: "Oyuncu bulunamadı" };
  if (
    changes.clubId !== undefined &&
    changes.clubId !== null &&
    !playersByClub.has(changes.clubId)
  ) {
    return { ok: false, status: 404, code: "not_found", message: "Kulüp bulunamadı" };
  }

  const before: Flat = {};
  const after: Flat = {};
  const { attributes, ...plain } = changes;
  for (const [k, v] of Object.entries(plain)) {
    const old = player[k as keyof typeof plain];
    if (old === v) continue;
    // Kulüp, kayıtta herkesin okuyabileceği adıyla yazılır.
    const key = k === "clubId" ? "club" : k;
    const show = (x: unknown) => (k === "clubId" ? clubName(x as string | null) : x);
    before[key] = show(old);
    after[key] = show(v);
  }
  // Düzeltme tam puanladır: değişen özelliğin ara puanı sıfırlanır, değişmeyenin ara puanı kalır.
  let corrected: Attributes | null = null;
  if (attributes) {
    const whole = flatAttributes(wholeAttributes(player.attributes));
    const next = structuredClone(player.attributes);
    for (const [k, v] of Object.entries(flatAttributes(attributes))) {
      if (whole[k] === v) continue;
      before[k] = whole[k];
      after[k] = v;
      for (const group of Object.values(next) as Record<string, number>[]) {
        if (k in group) group[k] = v as number;
      }
      corrected = next;
    }
  }
  if (Object.keys(after).length === 0) {
    return { ok: false, status: 400, code: "no_changes", message: "Hiçbir alan değişmedi" };
  }

  const clubId = changes.clubId !== undefined ? changes.clubId : player.clubId;
  const shirt = changes.shirtNumber !== undefined ? changes.shirtNumber : player.shirtNumber;
  if (shirt !== null && clubId !== null) {
    const taken = listOf(clubId)!.some((p) => p.id !== id && p.shirtNumber === shirt);
    if (taken) {
      return {
        ok: false,
        status: 409,
        code: "shirt_number_taken",
        message: "Bu forma numarası kulüpte kullanılıyor",
      };
    }
  }

  if (clubId !== player.clubId) {
    const from = listOf(player.clubId)!;
    from.splice(from.indexOf(player), 1);
    listOf(clubId)!.push(player);
  }
  Object.assign(player, plain);
  if (corrected) player.attributes = corrected;
  if (corrected || changes.position) {
    // MY tam puanla hesaplanır (ara puan MY'ye girmez).
    const ca = computeCurrentAbility(wholeAttributes(player.attributes), player.position);
    if (ca !== player.currentAbility) {
      before.currentAbility = player.currentAbility;
      after.currentAbility = ca;
    }
    player.currentAbility = ca;
    // Gerçek PO istemcide yok; mock aralığı yalnızca MY'nin altında kalmayacak şekilde kaydırır.
    const min = Math.max(player.potentialRange.min, ca);
    player.potentialRange = { min, max: Math.max(player.potentialRange.max, min) };
  }
  return { ok: true, player, before, after };
}

export type ClubOutcome =
  | { ok: true; club: Club; before: Flat; after: Flat }
  | { ok: false; status: 400 | 404 | 409; code: string; message: string };

export function updateClub(id: string, changes: AdminClubChanges): ClubOutcome {
  const club = clubs.find((c) => c.id === id);
  if (!club) return { ok: false, status: 404, code: "not_found", message: "Kulüp bulunamadı" };
  const before: Flat = {};
  const after: Flat = {};
  for (const [k, v] of Object.entries(changes)) {
    const old = club[k as keyof AdminClubChanges];
    if (old !== v) {
      before[k] = old;
      after[k] = v;
    }
  }
  if (Object.keys(after).length === 0) {
    return { ok: false, status: 400, code: "no_changes", message: "Hiçbir alan değişmedi" };
  }
  const same = (a: string, b: string) => a.toLocaleLowerCase("tr") === b.toLocaleLowerCase("tr");
  const taken = clubs.some(
    (c) =>
      c.id !== id &&
      ((changes.name !== undefined && same(c.name, changes.name)) ||
        (changes.shortName !== undefined && same(c.shortName, changes.shortName))),
  );
  if (taken) {
    return {
      ok: false,
      status: 409,
      code: "club_name_taken",
      message: "Bu ad ya da kısaltma başka bir kulüpte",
    };
  }
  Object.assign(club, changes);
  return { ok: true, club, before, after };
}

/** Bota devredilen kulüplerin eski sahibi: mock sıfırlanınca geri verilir. */
const released = new Map<string, string>();

/**
 * Kulübü bota devret (GAME_DESIGN › Ayrılan menajer). Mock yalnızca sahipliği değiştirir; kayıtlı
 * taktik, PAF kadrosu ve planlanmış döneme konan oyuncuların temizliği sunucudadır.
 */
export function releaseClub(id: string, windowOpen: boolean): ClubOutcome {
  const club = clubs.find((c) => c.id === id);
  if (!club) return { ok: false, status: 404, code: "not_found", message: "Kulüp bulunamadı" };
  if (club.isBot || !club.ownerName) {
    return { ok: false, status: 409, code: "club_not_managed", message: "Kulübün menajeri yok" };
  }
  if (windowOpen) {
    return {
      ok: false,
      status: 409,
      code: "transfer_window_open",
      message: "Transfer dönemi açıkken kulüp devredilmez",
    };
  }
  const owner = club.ownerName;
  if (!released.has(id)) released.set(id, owner);
  club.ownerName = null;
  club.isBot = true;
  return { ok: true, club, before: { owner }, after: {} };
}

/** Testler için: devredilen kulüpleri eski sahibine döndürür. */
export function resetReleasedClubs() {
  for (const [id, owner] of released) {
    const club = clubs.find((c) => c.id === id);
    if (club) Object.assign(club, { ownerName: owner, isBot: false });
  }
  released.clear();
}
