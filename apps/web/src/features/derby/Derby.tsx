import {
  rivalryKey,
  TENSION_REASON_LABELS,
  type Club,
  type Rivalry,
  type DerbyRules,
} from "@kagz/shared";
import { ChevronDown, Flame } from "lucide-react";
import { Link } from "react-router-dom";
import { ClubBadge } from "@/components/ClubBadge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useRivalries } from "@/hooks/queries";
import { cn } from "@/lib/utils";

/** İki kulüp derbi mi? (eşleşme anahtarı → gerginlik) */
export function useDerbyLookup() {
  const q = useRivalries();
  const map = new Map((q.data?.rivalries ?? []).map((r) => [rivalryKey(...r.clubIds), r]));
  return (a: string, b: string) => {
    const r = map.get(rivalryKey(a, b));
    return r?.derby ? r : undefined;
  };
}

export function DerbyBadge({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5 rounded bg-danger/15 px-1.5 py-0.5 text-[10px] font-bold text-danger",
        className,
      )}
    >
      <Flame className="size-3" aria-hidden />
      DERBİ
    </span>
  );
}

/** Maç ekranı için: derbinin etkileri tek satırda. */
export function DerbyNotice({ rivalry, rules }: { rivalry: Rivalry; rules: DerbyRules }) {
  return (
    <p className="flex flex-wrap items-center gap-2 rounded-md border border-danger/40 bg-danger/10 px-3 py-2 text-sm">
      <DerbyBadge />
      <span>
        Gerginlik {rivalry.tension}. Stadyum +%{Math.round(rules.attendanceBonus * 100)} dolu, kart
        ihtimali ×{rules.cardMultiplier.toLocaleString("tr-TR")}.
      </span>
    </p>
  );
}

function TensionBar({ tension, threshold }: { tension: number; threshold: number }) {
  const pct = Math.min(100, Math.round((tension / threshold) * 100));
  return (
    <div
      className="h-2 overflow-hidden rounded-full bg-surface-2"
      role="progressbar"
      aria-label="Gerginlik"
      aria-valuenow={tension}
      aria-valuemin={0}
      aria-valuemax={threshold}
    >
      <div
        className={cn("h-full rounded-full", tension >= threshold ? "bg-danger" : "bg-warning")}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

/**
 * Kulübün rekabetleri (GAME_DESIGN › Derbiler): gerginliği en yüksek 5 rakip, derbi olanlar
 * işaretli. Her satır açılınca puanın nereden geldiği görünür.
 */
export function RivalryCard({ clubId, clubs }: { clubId: string; clubs: Club[] | undefined }) {
  const q = useRivalries();
  if (!q.data) return null;
  const { rules } = q.data;
  const mine = q.data.rivalries.filter((r) => r.clubIds.includes(clubId)).slice(0, 5);
  const byId = new Map((clubs ?? []).map((c) => [c.id, c]));
  return (
    <Card className="mb-4">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Flame className="size-5 text-muted" aria-hidden /> Rekabetler
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-2 text-sm">
        {mine.length === 0 && <p className="text-muted">Henüz gergin bir eşleşme yok.</p>}
        <ul className="flex flex-col gap-2" aria-label="Rekabetler">
          {mine.map((r) => {
            const otherId = r.clubIds[0] === clubId ? r.clubIds[1] : r.clubIds[0];
            const other = byId.get(otherId);
            return (
              <li key={otherId} className="rounded-md border border-border">
                <details className="group">
                  <summary className="flex min-h-11 cursor-pointer list-none flex-col justify-center gap-1.5 px-3 py-2 [&::-webkit-details-marker]:hidden">
                    <span className="flex items-center gap-2">
                      {other && <ClubBadge club={other} size="sm" />}
                      <span className="min-w-0 flex-1 truncate">{other?.name ?? "?"}</span>
                      {r.derby && <DerbyBadge />}
                      <span className="tabular-nums text-muted">
                        {r.tension}/{rules.threshold}
                      </span>
                      <ChevronDown
                        className="size-4 text-muted transition-transform group-open:rotate-180"
                        aria-hidden
                      />
                    </span>
                    <TensionBar tension={r.tension} threshold={rules.threshold} />
                  </summary>
                  <ul className="border-t border-border px-3 py-2 text-xs">
                    {r.recent.map((e, i) => (
                      <li key={i} className="flex min-h-11 items-center gap-2">
                        <span className="flex-1">
                          {TENSION_REASON_LABELS[e.reason]}
                          {e.count > 1 && ` ×${e.count}`}
                        </span>
                        {e.fixtureId && (
                          <Link
                            to={`/matches/${e.fixtureId}`}
                            className="flex min-h-11 min-w-11 items-center justify-center px-2 text-home"
                            aria-label={`Maçı aç: ${TENSION_REASON_LABELS[e.reason]}`}
                          >
                            maç
                          </Link>
                        )}
                        <span className="w-8 text-right font-semibold tabular-nums">
                          +{e.points}
                        </span>
                      </li>
                    ))}
                  </ul>
                </details>
              </li>
            );
          })}
        </ul>
        <p className="text-xs text-muted">
          Kartlar, kıl payı ve farklı skorlar, son dakika golleri ve basında laf atma gerginliği
          artırır. {rules.threshold} puanda eşleşme derbi olur; her yeni sezonda puan yarıya iner.
        </p>
      </CardContent>
    </Card>
  );
}
