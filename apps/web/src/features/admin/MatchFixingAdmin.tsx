import {
  MATCH_FIXING_EXCEPTION_LABELS,
  MATCH_FIXING_SIGNAL_LABELS,
  MATCH_FIXING_STATUS_LABELS,
  type MatchFixingCase,
  type MatchFixingSuspect,
} from "@kagz/shared";
import { ChevronRight, Siren } from "lucide-react";
import { Link } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useMatchFixingCases } from "@/hooks/queries";
import { formatKickoff } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ErrorBox, LoadingList } from "@/pages/common";

/**
 * Admin › Şike: şüpheli maçlar listesi (GAME_DESIGN › Admin paneli ve güven › Şike tespiti).
 * Puanı izleme eşiğini geçen ve şike iddiası olan maçlar, en yenisi üstte. Herkese açık değildir.
 */
export function MatchFixingAdmin() {
  const cases = useMatchFixingCases();
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Siren className="size-5 text-danger" aria-hidden /> Şüpheli maçlar
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        {cases.data && (
          <p className="text-xs text-muted">
            Her lig maçı bitince menajerli iki kulübe şüphe puanı verilir. {cases.data.watch} ve
            üstü burada listelenir; {cases.data.threshold} ve üstü kırmızı bülten olarak mesaj
            kutuna düşer. Bu liste yalnızca adminlere görünür.
          </p>
        )}
        {cases.isPending && <LoadingList rows={3} />}
        {cases.error && <ErrorBox error={cases.error} />}
        {cases.data?.cases.length === 0 && <p className="text-muted">Şimdilik şüpheli maç yok.</p>}
        <ul className="flex flex-col gap-2">
          {cases.data?.cases.map((c) => (
            <li key={c.fixtureId}>
              <CaseCard item={c} />
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

function CaseCard({ item }: { item: MatchFixingCase }) {
  const top = item.suspects[0];
  return (
    <Link
      to={`/admin/match-fixing/${item.fixtureId}`}
      className={cn(
        "flex min-h-11 items-center gap-3 rounded-lg border p-3",
        top?.flagged ? "border-danger/60 bg-danger/5" : "border-border",
      )}
    >
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="font-medium">
          {item.homeName} {item.score.home}-{item.score.away} {item.awayName}
        </span>
        <span className="text-xs text-muted">
          {item.round}. hafta · {formatKickoff(item.playedAt)}
        </span>
        <div className="flex flex-wrap gap-1">
          {item.suspects.map((s) => (
            <SuspectBadge key={s.clubId} suspect={s} />
          ))}
          {item.openClaims > 0 && <Badge variant="warning">{item.openClaims} iddia</Badge>}
          {item.ownClub && <Badge variant="outline">Kendi maçın: karar veremezsin</Badge>}
        </div>
      </div>
      <ChevronRight className="size-5 shrink-0 text-muted" aria-hidden />
    </Link>
  );
}

export function SuspectBadge({ suspect }: { suspect: MatchFixingSuspect }) {
  return (
    <Badge variant={suspect.flagged ? "danger" : "warning"}>
      {suspect.clubName}: {suspect.points} · {MATCH_FIXING_STATUS_LABELS[suspect.status]}
    </Badge>
  );
}

/** İşaret işaret puan dökümü ve istisnalar. */
export function SignalList({ suspect }: { suspect: MatchFixingSuspect }) {
  return (
    <div className="flex flex-col gap-2">
      <ul className="flex flex-col gap-1">
        {suspect.signals.map((s) => (
          <li
            key={s.kind}
            className="flex items-start justify-between gap-2 rounded-md bg-surface-2 p-2"
          >
            <span className="flex flex-col">
              <span className="font-medium">{MATCH_FIXING_SIGNAL_LABELS[s.kind]}</span>
              <span className="text-xs text-muted">{s.detail}</span>
            </span>
            <span className="font-display font-bold tabular-nums text-danger">+{s.points}</span>
          </li>
        ))}
        {suspect.signals.length === 0 && <li className="text-muted">İşaret yok.</li>}
      </ul>
      {suspect.exceptions.length > 0 && (
        <p className="text-xs text-muted">
          İstisnalar (kadro ve mevki puanı yarıya iner):{" "}
          {suspect.exceptions.map((e) => MATCH_FIXING_EXCEPTION_LABELS[e]).join(", ")}
        </p>
      )}
    </div>
  );
}
