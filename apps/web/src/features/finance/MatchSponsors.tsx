import type { Club } from "@kagz/shared";

type SponsorClub = Pick<Club, "shortName" | "sponsor"> | undefined;

/** Maç ekranında iki takımın sponsoru (GAME_DESIGN › Sponsor); ikisinde de yoksa hiçbir şey. */
export function MatchSponsors({ home, away }: { home: SponsorClub; away: SponsorClub }) {
  if (!home?.sponsor && !away?.sponsor) return null;
  const side = (c: SponsorClub) =>
    c?.sponsor ? (
      <span className="min-w-0 truncate">
        <span className="font-semibold">{c.shortName}</span> · {c.sponsor.brand}
      </span>
    ) : (
      <span className="text-muted">{c?.shortName ?? "?"} · sponsorsuz</span>
    );
  return (
    <p
      aria-label="Sponsorlar"
      className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2 text-xs"
    >
      {side(home)}
      <span className="shrink-0 text-muted">Sponsorlar</span>
      <span className="flex min-w-0 justify-end">{side(away)}</span>
    </p>
  );
}
