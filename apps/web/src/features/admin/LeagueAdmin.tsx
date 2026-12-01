import type { DivisionMap, Fixture } from "@kagz/shared";
import { CalendarPlus, Play } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useFixtures, useLeagueStructure, useRunMatchday, useStartSeason } from "@/hooks/queries";
import { formatKickoff } from "@/lib/format";
import { ActionSheet, fieldClass } from "./ActionSheet";
import { adminErrorMessage } from "./admin-errors";
import { todayIstanbul } from "./admin-time";
import { SeasonDivisions, seasonDivisionsReady } from "./SeasonDivisions";

/** Sezon durumu ve lig işleri: maç gününü elle çalıştırma, yeni sezon başlatma. */
export function LeagueAdmin() {
  const fixtures = useFixtures();
  const all = fixtures.data ?? [];
  const season = all[0]?.season ?? null;
  const played = all.filter((f) => f.status === "played").length;
  const next = all.find((f: Fixture) => f.status !== "played");
  const inProgress = all.length > 0 && played < all.length;

  const runMatchday = useRunMatchday();
  const startSeason = useStartSeason();
  const [sheet, setSheet] = useState<"season" | "matchday" | null>(null);
  const [startsOn, setStartsOn] = useState(todayIstanbul());
  const structure = useLeagueStructure();
  const [two, setTwo] = useState<boolean | null>(null);
  const [divisions, setDivisions] = useState<DivisionMap | null>(null);
  // Varsayılan: bu sezonun yapısı (iki lig oynanıyorsa iki lig).
  const twoLeagues = two ?? structure.data?.divisions.length === 2;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Lig</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        <dl className="grid grid-cols-2 gap-2">
          <div className="rounded-md bg-surface-2 p-2">
            <dt className="text-xs text-muted">Sezon</dt>
            <dd className="font-display text-lg font-bold">{season ?? "—"}</dd>
          </div>
          <div className="rounded-md bg-surface-2 p-2">
            <dt className="text-xs text-muted">Oynanan maç</dt>
            <dd className="font-display text-lg font-bold tabular-nums">
              {played} / {all.length}
            </dd>
          </div>
        </dl>
        {next && (
          <p className="text-muted">
            Sıradaki: {next.round}. hafta · {formatKickoff(next.scheduledAt)}
          </p>
        )}
        {runMatchday.isSuccess && (
          <p role="status" className="text-success">
            Maç günü kuyruğa alındı ({runMatchday.data.jobId}).
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => setSheet("matchday")}>
            <Play /> Maç gününü çalıştır
          </Button>
          <Button variant="outline" onClick={() => setSheet("season")} disabled={inProgress}>
            <CalendarPlus /> Yeni sezon başlat
          </Button>
        </div>
        {inProgress && (
          <p className="text-xs text-muted">Yeni sezon, bu sezonun bütün maçları bitince açılır.</p>
        )}
      </CardContent>

      {sheet === "matchday" && (
        <ActionSheet
          title="Maç gününü çalıştır"
          submitLabel="Çalıştır"
          submitting={runMatchday.isPending}
          error={adminErrorMessage(runMatchday.error)}
          onClose={() => setSheet(null)}
          onSubmit={() => runMatchday.mutate(undefined, { onSuccess: () => setSheet(null) })}
        >
          <p className="text-sm">
            Saati gelmiş ve henüz oynanmamış maçlar şimdi simüle edilir. Normalde bu iş zamanlanmış
            olarak kendiliğinden çalışır.
          </p>
        </ActionSheet>
      )}
      {sheet === "season" && (
        <ActionSheet
          title="Yeni sezon başlat"
          submitLabel="Başlat"
          submitting={startSeason.isPending}
          canSubmit={
            /^\d{4}-\d{2}-\d{2}$/.test(startsOn) && seasonDivisionsReady(twoLeagues, divisions)
          }
          error={adminErrorMessage(startSeason.error)}
          onClose={() => setSheet(null)}
          onSubmit={() =>
            startSeason.mutate(
              { startsOn, ...(twoLeagues && divisions ? { divisions } : {}) },
              { onSuccess: () => setSheet(null) },
            )
          }
        >
          <label className="flex flex-col gap-1 text-sm">
            İlk maç günü
            <input
              type="date"
              className={fieldClass}
              value={startsOn}
              onChange={(e) => setStartsOn(e.target.value)}
            />
          </label>
          <p className="text-xs text-muted">
            Çift devreli fikstür bu günden itibaren maç günü saatlerine yerleştirilir.
          </p>
          <SeasonDivisions
            two={twoLeagues}
            onTwoChange={setTwo}
            value={divisions}
            onChange={setDivisions}
          />
        </ActionSheet>
      )}
      {startSeason.isSuccess && (
        <p role="status" className="px-4 pb-4 text-sm text-success">
          {startSeason.data.season}. sezon başladı: {startSeason.data.fixtureCount} maç.
        </p>
      )}
    </Card>
  );
}
