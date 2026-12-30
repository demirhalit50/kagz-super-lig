import type { MatchEvent, MatchLineups } from "@kagz/shared";
export function ReplayRibbon({
  goal,
  events,
  lineups,
  angle,
}: {
  goal: MatchEvent;
  events: MatchEvent[];
  lineups?: MatchLineups | null;
  angle: string;
}) {
  const player =
    lineups &&
    [
      ...lineups.home,
      ...lineups.away,
      ...(lineups.bench?.home ?? []),
      ...(lineups.bench?.away ?? []),
    ].find((p) => p.playerId === goal.playerId);
  const score = { home: 0, away: 0 };
  for (const e of events) {
    if (e.t > goal.t) break;
    if (e.type === "goal" && e.side) score[e.side]++;
  }
  return (
    <div
      role="status"
      style={{
        position: "absolute",
        bottom: "7%",
        left: "3%",
        maxWidth: "72%",
        pointerEvents: "none",
        color: "white",
        fontFamily: "Inter, sans-serif",
        borderLeft: "4px solid #56edd5",
        boxShadow: "0 8px 24px #00112666",
        background: "linear-gradient(110deg,#04132bf5,#0c2b46eb)",
        fontSize: "clamp(10px,1.2vw,15px)",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          fontWeight: 900,
          letterSpacing: 1,
          fontSize: ".78em",
        }}
      >
        <b style={{ background: "#56edd5", color: "#04132b", padding: "5px 10px" }}>KAGZ TV</b>
        <span style={{ padding: "0 9px" }}>TEKRAR · {angle}</span>
      </div>
      <div style={{ padding: "6px 12px", display: "flex", alignItems: "center", gap: 12 }}>
        <strong style={{ color: "#56edd5", whiteSpace: "nowrap" }}>
          {score.home} – {score.away}
        </strong>
        <b style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
          {player?.name ?? "Gol"}
        </b>
        <span>
          {goal.minute}
          {goal.added ? "+" + goal.added : ""}′
        </span>
      </div>
    </div>
  );
}
