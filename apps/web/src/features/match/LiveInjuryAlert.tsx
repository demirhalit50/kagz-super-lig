import { MAX_SUBSTITUTIONS, type MatchEvent, type MatchLineups, type Side } from "@kagz/shared";
import { TriangleAlert } from "lucide-react";

/**
 * Menajer canlı izlerken antrenör karışmaz (Halit kararı, 2026-12-06; GAME_DESIGN › Canlı taktik
 * değişikliği): sakatlanan oyuncu menajer çıkarana kadar sahada kalır. Bu kart menajere hangi
 * oyuncusunun sakat olarak sahada olduğunu söyler.
 */

/** `t` anına kadar sakatlanıp hâlâ sahada olan oyuncular (oyundan çıkmamış, kırmızı görmemiş). */
export function injuredOnPitch(events: readonly MatchEvent[], side: Side, t: number): string[] {
  const injured: string[] = [];
  for (const e of events) {
    if (e.t > t) break;
    if (e.side !== side) continue;
    if (e.type === "injury" && e.playerId && !injured.includes(e.playerId)) {
      injured.push(e.playerId);
    } else if (e.type === "substitution" || e.type === "redCard") {
      const gone = e.type === "substitution" ? e.targetPlayerId : e.playerId;
      const i = gone ? injured.indexOf(gone) : -1;
      if (i >= 0) injured.splice(i, 1);
    }
  }
  return injured;
}

/** `t` anına kadar yapılan oyuncu değişikliği sayısı. */
export function subsUsedAt(events: readonly MatchEvent[], side: Side, t: number): number {
  return events.filter((e) => e.type === "substitution" && e.side === side && e.t <= t).length;
}

export function LiveInjuryAlert({
  side,
  events,
  lineups,
  matchSeconds,
}: {
  side: Side;
  events: readonly MatchEvent[];
  lineups: MatchLineups | null;
  matchSeconds: number;
}) {
  const injured = injuredOnPitch(events, side, matchSeconds);
  if (injured.length === 0) return null;
  const names = new Map(
    [...(lineups?.[side] ?? []), ...(lineups?.bench?.[side] ?? [])].map((p) => [
      p.playerId,
      p.name,
    ]),
  );
  const who = injured.map((id) => names.get(id) ?? "Bir oyuncun").join(", ");
  const noSubsLeft = subsUsedAt(events, side, matchSeconds) >= MAX_SUBSTITUTIONS;
  return (
    <div
      role="alert"
      className="flex w-full items-start gap-2 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm"
    >
      <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
      <p className="min-w-0 flex-1">
        <strong>{who} sakat ve sahada.</strong>{" "}
        {noSubsLeft
          ? "Değişiklik hakkın kalmadı; maçı böyle bitirecek."
          : "Sen izlerken antrenör değiştirmez; Taktik panelinden oyuncu değişikliği yap."}
      </p>
    </div>
  );
}
