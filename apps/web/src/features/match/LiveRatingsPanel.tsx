import type { MatchEvent, MatchLineups, MatchRatings, Side } from "@kagz/shared";
import { cn } from "@/lib/utils";
import { RatingBadge } from "./RatingBadge";

/** Bir takımda oyuna giren oyuncu: ilk 11, sonra girdiği dakikayla yedek; çıktığı dakika. */
export interface LiveRatingRow {
  playerId: string;
  name: string;
  shirtNumber: number | null;
  position: string;
  /** Yedekten girdiği dakika. */
  inMinute?: number;
  /** Değiştirilip çıktığı ya da kırmızı kartla atıldığı dakika. */
  outMinute?: number;
  sentOff: boolean;
  /** Henüz puanı yok (10 dakikadan az oynadı). */
  rating?: number;
}

/**
 * Bir takımın canlı puan listesi: ilk 11 kadro sırasıyla, sonra oyuna girenler. Yalnızca açılmış
 * olaylar (`events`) kullanılır; puanlar `liveRatings`ten gelir.
 */
export function liveRatingRows(
  side: Side,
  lineups: MatchLineups,
  events: readonly MatchEvent[],
  ratings: MatchRatings,
): LiveRatingRow[] {
  const bySide = new Map(ratings[side].map((r) => [r.playerId, r.rating]));
  const bench = new Map((lineups.bench?.[side] ?? []).map((p) => [p.playerId, p]));
  const rows = new Map<string, LiveRatingRow>();
  for (const p of lineups[side]) {
    rows.set(p.playerId, {
      playerId: p.playerId,
      name: p.name,
      shirtNumber: p.shirtNumber ?? null,
      position: p.position,
      sentOff: false,
    });
  }
  for (const e of events) {
    if (e.side !== side || !e.playerId) continue;
    if (e.type === "substitution" && e.targetPlayerId) {
      const out = rows.get(e.targetPlayerId);
      if (out) out.outMinute = e.minute;
      const p = bench.get(e.playerId);
      rows.set(e.playerId, {
        playerId: e.playerId,
        name: p?.name ?? "?",
        shirtNumber: p?.shirtNumber ?? null,
        position: out?.position ?? p?.position ?? "",
        inMinute: e.minute,
        sentOff: false,
      });
    }
    if (e.type === "redCard") {
      const p = rows.get(e.playerId);
      if (p) {
        p.outMinute = e.minute;
        p.sentOff = true;
      }
    }
  }
  return [...rows.values()].map((r) => ({ ...r, rating: bySide.get(r.playerId) }));
}

/**
 * Canlı maçta ve tekrarda "Puanlar" paneli (GAME_DESIGN › Maç izleme kuralları): iki takımın oyuna
 * giren oyuncularının o ana kadarki puanı. Maç ilerledikçe oluşur; maç bitince rapordakiyle aynı.
 */
export function LiveRatingsPanel({
  ratings,
  events,
  lineups,
  homeName,
  awayName,
}: {
  ratings: MatchRatings | null;
  events: readonly MatchEvent[];
  lineups: MatchLineups | null;
  homeName: string;
  awayName: string;
}) {
  if (!lineups || !ratings) {
    return <p className="px-3 py-3 text-sm text-muted">Puan verisi yok.</p>;
  }
  if (events.length === 0) {
    return <p className="px-3 py-3 text-sm text-muted">Maç başlamadı.</p>;
  }
  return (
    <div className="@container">
      <div className="grid grid-cols-1 gap-4 p-3 @sm:grid-cols-2 @sm:gap-3">
        {(["home", "away"] as const).map((side) => (
          <TeamRatings
            key={side}
            side={side}
            name={side === "home" ? homeName : awayName}
            rows={liveRatingRows(side, lineups, events, ratings)}
          />
        ))}
      </div>
      <p className="px-3 pb-3 text-xs text-muted">
        Puan o ana kadarki oyuna göre, maç şimdi bitseymiş gibi hesaplanır. 10 dakikadan az
        oynayanın puanı yok.
      </p>
    </div>
  );
}

function TeamRatings({ side, name, rows }: { side: Side; name: string; rows: LiveRatingRow[] }) {
  return (
    <section aria-label={`${name} puanlar`} className="min-w-0">
      <h3
        className={cn(
          "mb-1.5 truncate text-xs font-semibold",
          side === "home" ? "text-home" : "text-away",
        )}
      >
        {name}
      </h3>
      <ul className="flex flex-col gap-1">
        {rows.map((r) => (
          <li
            key={r.playerId}
            className={cn(
              "flex min-w-0 items-center gap-1.5 text-xs",
              r.outMinute !== undefined && "text-muted",
            )}
          >
            <span className="w-5 shrink-0 text-right text-muted tabular-nums">
              {r.shirtNumber ?? "–"}
            </span>
            <span className="w-7 shrink-0 text-muted">{r.position}</span>
            <span className="min-w-0 flex-1 truncate">
              {r.name}
              {r.inMinute !== undefined && (
                <span className="ml-1 text-success" aria-label={`${r.inMinute}. dakikada girdi`}>
                  ↑{r.inMinute}'
                </span>
              )}
              {r.sentOff ? (
                <span
                  className="ml-1 inline-block h-2.5 w-2 rounded-[1px] bg-danger align-middle"
                  role="img"
                  aria-label={`${r.outMinute}. dakikada kırmızı kart`}
                />
              ) : (
                r.outMinute !== undefined && (
                  <span className="ml-1 text-danger" aria-label={`${r.outMinute}. dakikada çıktı`}>
                    ↓{r.outMinute}'
                  </span>
                )
              )}
            </span>
            {r.rating !== undefined ? (
              <RatingBadge rating={r.rating} label={`${r.name} puanı ${r.rating.toFixed(1)}`} />
            ) : (
              <span className="w-10 text-center text-muted" aria-label={`${r.name} henüz puan yok`}>
                –
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
