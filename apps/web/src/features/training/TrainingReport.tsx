import {
  ATTRIBUTE_LABELS,
  POSITION_LABELS,
  type AttributeKey,
  type TrainingReport,
  type TrainingReportEntry,
} from "@kagz/shared";
import { ChevronRight, Dumbbell } from "lucide-react";
import { Link } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { useTrainingReport, type TrainingSquad } from "@/hooks/queries";
import { displayAttribute } from "@/lib/attribute-scale";

const dayFormatter = new Intl.DateTimeFormat("tr-TR", {
  weekday: "long",
  day: "numeric",
  month: "long",
  timeZone: "UTC",
});

/** Raporun günü (YYYY-MM-DD) → "5 Aralık Cumartesi". */
export function formatReportDay(day: string): string {
  return dayFormatter.format(new Date(`${day}T12:00:00Z`));
}

/** Raporu seçili takıma göre süzer (PAF sekmesinde PAF oyuncuları). */
export function reportEntries(report: TrainingReport, squad: TrainingSquad): TrainingReportEntry[] {
  const wanted = squad === "youth" ? "paf" : "first";
  return report.players.filter((p) => p.squad === wanted);
}

const signed = (n: number) => (n > 0 ? `+${n}` : `${n}`);
/** Özellik değişimi ekranda 100 üzerinden (×5) yazılır. */
const signedAttribute = (n: number) => signed(Math.sign(n) * displayAttribute(Math.abs(n)));

function ChangeChips({ changes }: { changes: TrainingReportEntry["changes"] }) {
  const items = Object.entries(changes) as [AttributeKey, number][];
  return (
    <ul className="flex flex-wrap gap-1" aria-label="Değişen özellikler">
      {items.map(([key, delta]) => (
        <li key={key}>
          <Badge variant={delta > 0 ? "success" : "outline"} className="font-normal">
            {signedAttribute(delta)} {ATTRIBUTE_LABELS[key]}
          </Badge>
        </li>
      ))}
    </ul>
  );
}

function EntryRow({ entry }: { entry: TrainingReportEntry }) {
  return (
    <li>
      <Link
        to={`/players/${entry.playerId}`}
        className="flex min-h-11 items-start gap-3 rounded-lg border border-border bg-surface p-3 hover:bg-surface-2"
      >
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-baseline gap-x-2">
            <span className="font-semibold">
              {entry.firstName} {entry.lastName}
            </span>
            <span className="text-xs text-muted">{POSITION_LABELS[entry.position]}</span>
          </span>
          <span className="mt-1 block">
            <ChangeChips changes={entry.changes} />
          </span>
        </span>
        <span className="flex shrink-0 flex-col items-end text-sm">
          <span>
            <span className="text-muted">MY </span>
            <span className="font-semibold tabular-nums">{entry.currentAbility}</span>
          </span>
          {entry.abilityChange !== 0 && (
            <span
              className={entry.abilityChange > 0 ? "text-xs text-success" : "text-xs text-muted"}
            >
              {signed(entry.abilityChange)} MY
            </span>
          )}
        </span>
      </Link>
    </li>
  );
}

/**
 * Günlük antrenman raporu (GAME_DESIGN › Günlük gelişim): her sabahki antrenmanda özelliği ya da
 * MY'si değişen oyuncular. Antrenman sayfasında seçili takıma (A takım / PAF) göre gösterilir.
 */
export function TrainingReportSection({ clubId, squad }: { clubId: string; squad: TrainingSquad }) {
  const report = useTrainingReport(clubId);
  const data = report.data;
  const entries = data ? reportEntries(data, squad) : [];
  return (
    <section aria-labelledby="training-report-title" className="flex flex-col gap-2">
      <h2 id="training-report-title" className="font-display text-base font-semibold">
        Günlük antrenman raporu
      </h2>
      {report.isLoading ? (
        <p className="text-sm text-muted">Rapor yükleniyor…</p>
      ) : report.error || !data ? (
        <p className="text-sm text-muted">Rapor şu an alınamadı.</p>
      ) : !data.day ? (
        <p className="text-sm text-muted">
          Antrenman raporu, sezonun ilk maç gününün ertesi sabahı başlar. Oyuncular her sabah biraz
          gelişir; özelliği artan oyuncular burada listelenir.
        </p>
      ) : (
        <>
          <p className="text-sm text-muted">
            {formatReportDay(data.day)} sabahı · {data.trained} oyuncu çalıştı
            {entries.length > 0 ? ` · ${entries.length} oyuncu gelişti` : ""}
          </p>
          {entries.length === 0 ? (
            <p className="text-sm text-muted">
              {squad === "youth" ? "PAF'ta" : "A takımda"} bugün görünen bir değişim yok; gelişim
              birikiyor, özellik bir puan dolunca artar.
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {entries.map((e) => (
                <EntryRow key={e.playerId} entry={e} />
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

const HOME_NAMES = 3;

/** Ana sayfada bugünkü antrenmanın özeti; gelişen yoksa görünmez. */
export function TrainingReportCard({ clubId }: { clubId: string }) {
  const report = useTrainingReport(clubId);
  const data = report.data;
  if (!data?.day || data.players.length === 0) return null;
  const top = data.players.slice(0, HOME_NAMES);
  const rest = data.players.length - top.length;
  return (
    <Link to="/training" aria-label="Günlük antrenman raporu">
      <Card className="flex items-center gap-3 p-4 transition-colors hover:bg-surface-2">
        <Dumbbell className="size-8 shrink-0 text-home" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="font-semibold">Bugünkü antrenman: {data.players.length} oyuncu gelişti</p>
          <p className="truncate text-sm text-muted">
            {top
              .map((p) => {
                const [key, delta] =
                  (Object.entries(p.changes) as [AttributeKey, number][])[0] ?? [];
                return key
                  ? `${p.lastName} ${signedAttribute(delta!)} ${ATTRIBUTE_LABELS[key]}`
                  : `${p.lastName} ${signed(p.abilityChange)} MY`;
              })
              .join(", ")}
            {rest > 0 ? ` ve ${rest} oyuncu daha` : ""}
          </p>
        </div>
        <ChevronRight className="size-5 shrink-0 text-muted" aria-hidden />
      </Card>
    </Link>
  );
}
