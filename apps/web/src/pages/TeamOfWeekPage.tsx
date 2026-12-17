import {
  DIVISION_LABELS,
  POSITION_LABELS,
  TEAM_OF_WEEK_LINE_LABELS,
  TEAM_OF_WEEK_LINES,
  type TeamOfWeek,
} from "@kagz/shared";
import { useState } from "react";
import { Link } from "react-router";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { fieldClass } from "@/features/admin/ActionSheet";
import { RatingBadge } from "@/features/match/RatingBadge";
import { useTeamOfWeek } from "@/hooks/queries";
import { ErrorBox, LoadingList, PageTitle } from "./common";

const weekLabel = (w: TeamOfWeek) =>
  `${w.round}. hafta${w.division ? ` · ${DIVISION_LABELS[w.division]}` : ""}`;

/**
 * Haftanın 11'i (GAME_DESIGN › Haftanın 11'i ve ayın menajeri): lig haftası bitince, o hafta en az
 * 60 dakika oynayanlardan maç puanı en yüksek 4-4-2. Ödülü yok; profilde ve müzede sayaç.
 */
export function TeamOfWeekPage() {
  const tow = useTeamOfWeek();
  const weeks = tow.data?.weeks ?? [];
  const [index, setIndex] = useState(0);
  const week = weeks[Math.min(index, weeks.length - 1)];
  return (
    <div className="flex flex-col gap-4">
      <PageTitle>Haftanın 11'i</PageTitle>
      {tow.isLoading ? (
        <LoadingList rows={5} kind="player" />
      ) : tow.error ? (
        <ErrorBox error={tow.error} />
      ) : !week ? (
        <p className="text-sm text-muted">
          Bu sezon henüz maçları biten bir lig haftası yok. İlk hafta bitince haftanın 11'i burada.
        </p>
      ) : (
        <>
          <label className="flex flex-col gap-1 text-sm">
            Hafta
            <select
              className={fieldClass}
              value={Math.min(index, weeks.length - 1)}
              onChange={(e) => setIndex(Number(e.target.value))}
            >
              {weeks.map((w, i) => (
                <option key={`${w.round}-${w.division ?? ""}`} value={i}>
                  {weekLabel(w)}
                </option>
              ))}
            </select>
          </label>
          <TeamOfWeekLines week={week} />
          <p className="text-xs text-muted">
            O hafta en az 60 dakika oynayanlardan maç puanı en yüksek 1 kaleci, 4 savunma, 4 orta
            saha ve 2 forvet. Mevki, oyuncunun maçta oynadığı yer; eşitlikte gol + asist, sonra genç
            olan.
          </p>
        </>
      )}
    </div>
  );
}

function TeamOfWeekLines({ week }: { week: TeamOfWeek }) {
  // Sahadaki gibi: forvet üstte, kaleci altta.
  const lines = [...TEAM_OF_WEEK_LINES].reverse();
  return (
    <Card>
      <CardHeader>
        <CardTitle>{weekLabel(week)} · 4-4-2</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {lines.map((line) => {
          const picks = week.picks.filter((p) => p.line === line);
          if (picks.length === 0) return null;
          return (
            <section key={line} aria-label={TEAM_OF_WEEK_LINE_LABELS[line]}>
              <h3 className="mb-1 text-xs font-semibold text-muted uppercase">
                {TEAM_OF_WEEK_LINE_LABELS[line]}
              </h3>
              <ul className="grid gap-2 sm:grid-cols-2">
                {picks.map((p) => (
                  <li
                    key={p.playerId}
                    className="flex min-h-11 items-center gap-3 rounded-md border border-border p-2"
                  >
                    <RatingBadge rating={p.rating} label={`Maç puanı ${p.rating}`} />
                    <Link
                      to={`/players/${p.playerId}`}
                      className="group flex min-h-11 min-w-0 flex-1 flex-col justify-center text-sm"
                    >
                      <span className="truncate font-medium underline-offset-2 group-hover:underline">
                        {p.playerName}
                      </span>
                      <span className="truncate text-xs text-muted">
                        {POSITION_LABELS[p.position]} · {p.clubName}
                      </span>
                    </Link>
                    <Link
                      to={`/matches/${p.fixtureId}?view=report`}
                      className="flex min-h-11 min-w-11 shrink-0 items-center justify-end text-xs text-muted"
                      aria-label={`${p.playerName}: maç raporu`}
                    >
                      {[p.goals > 0 && `${p.goals} gol`, p.assists > 0 && `${p.assists} asist`]
                        .filter(Boolean)
                        .join(", ") || "Maç"}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </CardContent>
    </Card>
  );
}
