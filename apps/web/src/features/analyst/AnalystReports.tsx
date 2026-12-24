import {
  FLANK_LABELS,
  ROLE_LABELS,
  type AnalystMatchReport,
  type AnalystOpponentReport,
  type Flank,
  type TeamInstructions,
} from "@kagz/shared";
import { ChartColumn } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { INSTRUCTIONS } from "@/features/tactic/InstructionsEditor";
import { useAnalystMatchReport, useAnalystOpponentReport } from "@/hooks/queries";
import { isFeatureReady } from "@/lib/features";

const LEVELS = ["", "Temel", "Ayrıntılı", "Derin"] as const;

/** "sol kanat ×2, merkez" gibi kısa özet. */
export function flankSummary(list: Flank[]): string {
  if (list.length === 0) return "yok";
  const counts = new Map<Flank, number>();
  for (const f of list) counts.set(f, (counts.get(f) ?? 0) + 1);
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([f, n]) => (n > 1 ? `${FLANK_LABELS[f]} ×${n}` : FLANK_LABELS[f]))
    .join(", ");
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs text-muted">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function Lines({ list }: { list: string[] }) {
  return (
    <ul className="flex flex-col gap-1">
      {list.map((x) => (
        <li key={x}>{x}</li>
      ))}
    </ul>
  );
}

function ReportCard({
  title,
  level,
  children,
}: {
  title: string;
  level: number;
  children: ReactNode;
}) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle className="flex items-center gap-2">
          <ChartColumn className="size-4" aria-hidden />
          {title}
        </CardTitle>
        <span className="rounded bg-surface-2 px-2 py-0.5 text-xs text-muted">
          {LEVELS[level] ?? ""} rapor
        </span>
      </CardHeader>
      <CardContent>
        <dl className="flex flex-col gap-3 text-sm">{children}</dl>
      </CardContent>
    </Card>
  );
}

function NoAnalyst({ title, text }: { title: string; text: string }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ChartColumn className="size-4" aria-hidden />
          {title}
        </CardTitle>
      </CardHeader>
      <CardContent className="text-sm text-muted">
        {text}{" "}
        <Link to="/analyst" className="text-home underline">
          Analist tut
        </Link>
      </CardContent>
    </Card>
  );
}

export function AnalystMatchReportView({ report: r }: { report: AnalystMatchReport }) {
  return (
    <ReportCard title="Analist raporu" level={r.level}>
      <Row label="Özet">{r.summary}</Row>
      {r.best && (
        <Row label="En iyi">
          {r.best.name}{" "}
          <span className="text-muted tabular-nums">({r.best.rating.toFixed(1)})</span>
        </Row>
      )}
      {r.worst && (
        <Row label="En kötü">
          {r.worst.name}{" "}
          <span className="text-muted tabular-nums">({r.worst.rating.toFixed(1)})</span>
        </Row>
      )}
      {r.goalsFor && <Row label="Attığımız goller">{flankSummary(r.goalsFor)}</Row>}
      {r.goalsAgainst && <Row label="Yediğimiz goller">{flankSummary(r.goalsAgainst)}</Row>}
      {r.tired && (
        <Row label="Çok yorulanlar">
          {r.tired.length === 0
            ? "Kimse %60'ın altına düşmedi"
            : r.tired.map((t) => `${t.name} (%${t.condition})`).join(", ")}
        </Row>
      )}
      {r.incidents && r.incidents.length > 0 && (
        <Row label="Sakatlık ve kartlar">
          <ul className="list-inside list-disc">
            {r.incidents.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        </Row>
      )}
      {r.worked && r.worked.length > 0 && (
        <Row label="Lehimize">
          <Lines list={r.worked} />
        </Row>
      )}
      {r.didntWork && r.didntWork.length > 0 && (
        <Row label="Aleyhimize">
          <Lines list={r.didntWork} />
        </Row>
      )}
      {r.suggestion && <Row label="Öneri">{r.suggestion}</Row>}
      {r.level < 3 && (
        <p className="text-xs text-muted">Maç okuması daha iyi bir analist daha derin yazar.</p>
      )}
    </ReportCard>
  );
}

/** Maç sayfası için: kendi kulübünün bitmiş maçında analist raporu. */
export function AnalystMatchReportSection({
  clubId,
  fixtureId,
}: {
  clubId: string;
  fixtureId: string;
}) {
  const q = useAnalystMatchReport(clubId, fixtureId);
  if (!isFeatureReady("analyst") || !q.isSuccess) return null;
  if (!q.data) {
    return (
      <NoAnalyst
        title="Analist raporu"
        text="Analistin olsaydı bu maçın nedenlerini ve sıradaki maç için önerisini yazardı."
      />
    );
  }
  return <AnalystMatchReportView report={q.data} />;
}

const instructionText = (key: string, value: unknown) => {
  const def = INSTRUCTIONS.find((i) => i.key === key);
  if (!def || typeof value !== "number") return null;
  const hint = value <= 2 ? def.low : value >= 4 ? def.high : "Orta";
  return `${def.label}: ${value} (${hint})`;
};

export function AnalystOpponentReportView({
  report: r,
  opponentName,
  playerName,
}: {
  report: AnalystOpponentReport;
  opponentName: string;
  playerName: (id: string) => string;
}) {
  const shown = Object.entries(r.revealed.instructions as Partial<TeamInstructions>)
    .map(([k, v]) => instructionText(k, v))
    .filter((x): x is string => x !== null);
  return (
    <ReportCard title={`Rakip raporu: ${opponentName}`} level={r.level}>
      {r.formation && <Row label="Beklenen dizilim">{r.formation}</Row>}
      {r.dangerousPlayer && <Row label="En tehlikeli oyuncu">{r.dangerousPlayer.name}</Row>}
      {r.weakFlank && <Row label="En çok gol yediği yer">{FLANK_LABELS[r.weakFlank]}</Row>}
      {r.counterSuggestion && <Row label="Öneri">{r.counterSuggestion}</Row>}
      <Row label="Analistin gördükleri (maça kadar değişebilir)">
        {shown.length === 0 && r.revealed.roles.length === 0 ? (
          <span className="text-muted">Gizli bilgi görülemedi.</span>
        ) : (
          <ul className="list-inside list-disc">
            {shown.map((s) => (
              <li key={s}>{s}</li>
            ))}
            {r.revealed.roles.map((x) => (
              <li key={x.playerId}>
                {playerName(x.playerId)}: {ROLE_LABELS[x.role]}
              </li>
            ))}
          </ul>
        )}
        {r.revealed.hiddenLeft > 0 && (
          <span className="mt-1 block text-xs text-muted">
            {r.revealed.hiddenLeft} bilgi daha gizli; gözlemi daha iyi bir analist daha çok görür.
          </span>
        )}
      </Row>
    </ReportCard>
  );
}

/** Taktik sayfası için: sıradaki rakip için analist raporu. */
export function AnalystOpponentSection({
  clubId,
  opponentName,
  playerName,
}: {
  clubId: string;
  opponentName: string;
  playerName: (id: string) => string;
}) {
  const q = useAnalystOpponentReport(clubId);
  if (!isFeatureReady("analyst") || !q.isSuccess) return null;
  if (!q.data) {
    return (
      <NoAnalyst
        title="Rakip raporu"
        text="Analistin olsaydı rakibin zayıf yerini ve gizli talimatlarından bir kısmını gösterirdi."
      />
    );
  }
  return (
    <AnalystOpponentReportView
      report={q.data}
      opponentName={opponentName}
      playerName={playerName}
    />
  );
}
