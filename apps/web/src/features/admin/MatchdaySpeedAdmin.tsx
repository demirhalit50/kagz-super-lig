import { watchMinutes, type LiveSpeed, type MatchdaySpeed } from "@kagz/shared";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useMatchdaySpeeds, useSetMatchdaySpeed, useSetTournamentSpeed } from "@/hooks/queries";
import { isFeatureReady } from "@/lib/features";
import { adminErrorMessage } from "./admin-errors";
import { SpeedPicker } from "./SpeedPicker";

const dayFormatter = new Intl.DateTimeFormat("tr-TR", {
  weekday: "long",
  day: "numeric",
  month: "long",
  timeZone: "Europe/Istanbul",
});

/** "2026-12-05" → "5 Aralık Cumartesi" (İstanbul günü; öğlen seçilir ki gün kaymasın). */
export const formatMatchday = (day: string) =>
  dayFormatter.format(new Date(`${day}T12:00:00+03:00`));

/** Seçilen hızda bir maçın gerçek süresi, gol duraklamaları hariç: "30 dk", "2 dk", "30 sn". */
export function watchTime(speed: LiveSpeed): string {
  const minutes = watchMinutes(speed);
  return minutes >= 1 ? `${Math.round(minutes)} dk` : `${Math.round(minutes * 60)} sn`;
}

/** Telefonda kart uzamasın diye önce bu kadar gün gösterilir. */
const VISIBLE_DAYS = 3;

function dayStatus(d: MatchdaySpeed): string {
  const parts = [`${d.fixtures} maç`];
  if (d.live) parts.push(`${d.live} canlı`);
  if (d.played) parts.push(`${d.played} bitti`);
  return parts.join(" · ");
}

/**
 * Adminin maç günü hızı (GAME_DESIGN › Maç izleme kuralları › Admin'in maç günü hızı): o günün
 * bütün maçları seçilen hızda oynar; maçlar sürerken değişirse yayındakiler hemen geçer.
 */
export function MatchdaySpeedAdmin() {
  return isFeatureReady("matchdaySpeed") ? <MatchdaySpeedCard /> : null;
}

/** Bayraktan bağımsız kart (testler bunu doğrudan çizer). */
export function MatchdaySpeedCard() {
  const query = useMatchdaySpeeds();
  const set = useSetMatchdaySpeed();
  const setTournament = useSetTournamentSpeed();
  const tournament = query.data?.tournament;
  const speeds = query.data?.speeds ?? [];
  const days = query.data?.days ?? [];
  const [showAll, setShowAll] = useState(false);
  const shown = showAll ? days : days.slice(0, VISIBLE_DAYS);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Maç günü hızı</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        <p className="text-muted">
          Seçilen hız o günün bütün maçlarına uygulanır; maçlar sürerken değiştirirsen canlı maçlar
          hemen geçer. 1x dışında bir hızda menajerler 2x isteyemez.
        </p>
        {query.isLoading && <p className="text-muted">Yükleniyor…</p>}
        {query.error && <p className="text-danger">{adminErrorMessage(query.error)}</p>}
        {query.isSuccess && days.length === 0 && (
          <p className="text-muted">Bitmemiş maçı olan gün yok.</p>
        )}
        {tournament && (
          <div className="rounded-lg border border-border p-3">
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-semibold">Salı Turnuvası</span>
              <span className="text-xs text-muted">Maç ~{watchTime(tournament.speed)}</span>
            </div>
            <p className="text-xs text-muted">
              {dayFormatter.format(new Date(tournament.startsAt))}
              {tournament.live > 0 && ` · ${tournament.live} canlı`}
            </p>
            <SpeedPicker
              label="Salı Turnuvası hızı"
              speeds={speeds}
              value={tournament.speed}
              disabled={setTournament.isPending}
              onPick={(speed) => setTournament.mutate({ id: tournament.id, speed })}
            />
            {setTournament.error && (
              <p role="alert" className="mt-2 text-sm text-danger">
                {adminErrorMessage(setTournament.error)}
              </p>
            )}
          </div>
        )}
        <ul className="flex flex-col gap-3">
          {shown.map((d) => (
            <li key={d.day} className="rounded-lg border border-border p-3">
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-semibold">{formatMatchday(d.day)}</span>
                <span className="text-xs text-muted">Maç ~{watchTime(d.speed)}</span>
              </div>
              <p className="text-xs text-muted">{dayStatus(d)}</p>
              <SpeedPicker
                label={`${formatMatchday(d.day)} hızı`}
                speeds={speeds}
                value={d.speed}
                disabled={set.isPending}
                onPick={(speed) => set.mutate({ day: d.day, speed })}
              />
            </li>
          ))}
        </ul>
        {days.length > VISIBLE_DAYS && (
          <Button variant="ghost" className="min-h-11" onClick={() => setShowAll((v) => !v)}>
            {showAll ? "Daha az göster" : `Tüm günler (${days.length})`}
          </Button>
        )}
        {set.error && (
          <p role="alert" className="text-sm text-danger">
            {adminErrorMessage(set.error)}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
