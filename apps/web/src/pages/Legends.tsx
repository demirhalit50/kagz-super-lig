import { LEAGUE_RECORD_META, type LeagueRecord } from "@kagz/shared";
import { Link } from "react-router";
export function Legends({ list }: { list: LeagueRecord[] }) {
  const career = list.filter(
    (r) => r.key === "careerGoals" || r.key === "careerApps" || r.key === "mostGoalsSeason",
  );
  const latest = Math.max(...list.map((r) => r.season));
  if (!list.length) return null;
  return (
    <section
      style={{
        background: "linear-gradient(120deg,#071728,#21364a)",
        borderRadius: 16,
        padding: 18,
        color: "white",
        fontFamily: "Inter,sans-serif",
      }}
    >
      <div style={{ color: "#ffcf72", fontWeight: 800, letterSpacing: 2, fontSize: 12 }}>
        KAGZ / ONUR PANOSU
      </div>
      <h2 style={{ fontSize: 23, fontWeight: 800, margin: "6px 0 12px" }}>Ligin efsaneleri</h2>
      <div
        style={{
          display: "grid",
          gap: 10,
          gridTemplateColumns: "repeat(auto-fit,minmax(min(190px,100%),1fr))",
        }}
      >
        {career.map((r) => (
          <article
            key={r.key}
            style={{ borderTop: "2px solid #ffcf72", background: "#0817289c", padding: 14 }}
          >
            <span style={{ fontSize: 12, color: "#b3c9df" }}>
              {LEAGUE_RECORD_META[r.key].label}
            </span>
            <div style={{ fontSize: 30, color: "#ffcf72", fontWeight: 900 }}>
              {r.value} <small style={{ fontSize: 13 }}>{LEAGUE_RECORD_META[r.key].unit}</small>
            </div>
            {r.playerId && r.playerName ? (
              <Link className="font-bold underline" to={`/players/${r.playerId}`}>
                {r.playerName}
              </Link>
            ) : (
              r.playerName
            )}
            <div style={{ fontSize: 12, opacity: 0.8 }}>
              {r.clubName} · {r.season}. sezon
            </div>
          </article>
        ))}
      </div>
      <details style={{ marginTop: 14 }}>
        <summary style={{ cursor: "pointer", paddingBlock: 10, fontWeight: 700 }}>
          {latest}. sezona ait lig rekorları
        </summary>
        {list
          .filter((r) => r.season === latest)
          .map((r) => (
            <p key={r.key} style={{ paddingBlock: 7, fontSize: 13 }}>
              <b>{LEAGUE_RECORD_META[r.key].label} · </b>
              {r.fixtureId ? (
                <Link className="underline" to={`/matches/${r.fixtureId}?view=report`}>
                  {r.detail}
                </Link>
              ) : (
                r.detail
              )}
            </p>
          ))}
      </details>
    </section>
  );
}
