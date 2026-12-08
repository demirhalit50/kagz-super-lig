/**
 * Mock maç önü: muhtemel 11'ler (`getMatchPreview`) ve iki menajerin ikili geçmişi
 * (`getMatchHeadToHead`). Sadeleştirme: kayıtlı taktik olduğu gibi döner; kayıt yoksa maç saatinde
 * sakat ve cezalı olmayanlardan otomatik dizilim. Gerçek onarım ve hesap sunucuda.
 */
import { autoPickTactic } from "@kagz/engine";
import {
  type Fixture,
  type MatchPreview,
  type PreviewLineup,
  type SavedTactic,
} from "@kagz/shared";
import { playersByClub } from "./data";

function lineupFor(
  clubId: string,
  kickoff: string,
  saved: SavedTactic | undefined,
  final: boolean,
): PreviewLineup | null {
  const squad = playersByClub.get(clubId) ?? [];
  const at = Date.parse(kickoff);
  const fit = squad.filter(
    (p) =>
      !p.injuredMatches &&
      !p.suspendedMatches &&
      !(p.injuredUntil && Date.parse(p.injuredUntil) > at),
  );
  const tactic = saved?.tactic ?? (fit.length >= 11 ? autoPickTactic(fit) : null);
  if (!tactic) return null;
  const byId = new Map(squad.map((p) => [p.id, p]));
  return {
    formation: tactic.formation,
    starters: [...tactic.lineup]
      .sort((a, b) => a.slot - b.slot)
      .map((s) => {
        const p = byId.get(s.playerId);
        return {
          slot: s.slot,
          playerId: s.playerId,
          shirtNumber: p?.shirtNumber ?? null,
          name: p ? `${p.firstName} ${p.lastName}` : "?",
          position: p?.position ?? "?",
        };
      }),
    source: saved ? "saved" : "auto",
    final,
  };
}

export function matchPreview(
  f: Fixture,
  savedTactic: (clubId: string) => SavedTactic | undefined,
): MatchPreview | null {
  if (f.status !== "scheduled" && f.status !== "locked") return null;
  const final = f.status === "locked";
  return {
    fixtureId: f.id,
    home: lineupFor(f.homeClubId, f.scheduledAt, savedTactic(f.homeClubId), final),
    away: lineupFor(f.awayClubId, f.scheduledAt, savedTactic(f.awayClubId), final),
  };
}
