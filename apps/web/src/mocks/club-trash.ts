import type { Club, PlayerPublic, TrashedClub } from "@kagz/shared";
import { clubs, fixtures, playersByClub } from "./data";

/**
 * Takım silme ve çöp kutusu (GAME_DESIGN › Takım silme ve çöp kutusu). Mock'ta sezon hep sürdüğü
 * için silme ve geri alma 409 `season_started` döner; testler `setMockPreSeason(true)` ile sezon
 * öncesini kurar. Fikstürün yeniden çekilmesi yalnızca sunucuda yapılır.
 */
type Trashed = TrashedClub & { players: PlayerPublic[]; index: number };
const trash = new Map<string, Trashed>();
let preSeason = false;

/** Testler için: sezon başlamamış gibi davran. */
export function setMockPreSeason(value: boolean) {
  preSeason = value;
}

function seasonStarted(): boolean {
  return !preSeason && fixtures.some((f) => f.status === "played" || f.status === "live");
}

export type TrashOutcome<T> =
  { ok: true; value: T } | { ok: false; status: 404 | 409; code: string; message: string };

const fail = (status: 404 | 409, code: string, message: string) =>
  ({ ok: false, status, code, message }) as const;

const STARTED = () => fail(409, "season_started", "Sezon başladı; takım silinmez ve geri alınmaz");

export function deleteClub(
  id: string,
  reason: string,
  reserved: boolean,
): TrashOutcome<TrashedClub> {
  const index = clubs.findIndex((c) => c.id === id);
  const club = clubs[index];
  if (!club) return fail(404, "not_found", "Kulüp bulunamadı");
  if (!club.isBot || club.ownerName) return fail(409, "club_not_bot", "Yalnızca bot takım silinir");
  if (reserved) return fail(409, "club_reserved", "Bu kulüp için bekleyen bir davet var");
  if (seasonStarted()) return STARTED();
  const players = playersByClub.get(id) ?? [];
  const entry: Trashed = {
    club: { ...club },
    deletedAt: new Date().toISOString(),
    reason,
    playerCount: players.length,
    players,
    index,
  };
  clubs.splice(index, 1);
  playersByClub.delete(id);
  trash.set(id, entry);
  return { ok: true, value: publicEntry(entry) };
}

export function restoreClub(id: string, maxClubs: number): TrashOutcome<Club> {
  const entry = trash.get(id);
  if (!entry) return fail(404, "not_found", "Çöp kutusunda böyle bir takım yok");
  if (seasonStarted()) return STARTED();
  const same = (a: string, b: string) => a.toLocaleLowerCase("tr") === b.toLocaleLowerCase("tr");
  if (clubs.some((c) => same(c.name, entry.club.name) || same(c.shortName, entry.club.shortName))) {
    return fail(409, "club_name_taken", "Bu ad ya da kısaltma artık başka bir kulüpte");
  }
  if (clubs.length >= maxClubs) {
    return fail(409, "league_full", `Ligde en fazla ${maxClubs} kulüp olabilir`);
  }
  clubs.splice(Math.min(entry.index, clubs.length), 0, entry.club);
  playersByClub.set(id, entry.players);
  trash.delete(id);
  return { ok: true, value: entry.club };
}

const publicEntry = ({ players: _p, index: _i, ...rest }: Trashed): TrashedClub => rest;

export function listTrashedClubs(): TrashedClub[] {
  return [...trash.values()]
    .sort((a, b) => b.deletedAt.localeCompare(a.deletedAt))
    .map(publicEntry);
}

/** Testler için: silinen takımları geri koyar, sezonu yeniden "sürüyor" yapar. */
export function resetClubTrash() {
  for (const id of [...trash.keys()].reverse()) {
    const entry = trash.get(id)!;
    clubs.splice(Math.min(entry.index, clubs.length), 0, entry.club);
    playersByClub.set(id, entry.players);
  }
  trash.clear();
  preSeason = false;
}
