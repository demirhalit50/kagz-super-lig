import type { AuditEntry } from "@kagz/shared";
import { ArrowRight, ShieldCheck } from "lucide-react";
import { useMemo } from "react";
import { Button } from "@/components/ui/button";
import {
  actionLabel,
  auditChanges,
  formatAuditTime,
  groupByDay,
} from "@/features/audit/audit-format";
import { useAuditLog } from "@/hooks/queries";
import { ErrorBox, LoadingList, PageTitle } from "./common";

/**
 * Herkese açık işlem kaydı (GAME_DESIGN > Admin paneli ve güven): admin panelindeki her
 * müdahale ve sistem işleri. Kayıt silinemez; en yeni üstte.
 */
export function AuditLogPage() {
  const log = useAuditLog();
  const entries = useMemo(() => log.data?.pages.flatMap((p) => p.entries) ?? [], [log.data]);
  const days = useMemo(() => groupByDay(entries), [entries]);
  // Sonraki sayfa hatası da sorguyu hata durumuna sokar; yüklü kayıtlar yine gösterilir.
  const error: unknown = log.error;

  return (
    <div className="flex flex-col gap-4">
      <PageTitle>İşlem kaydı</PageTitle>
      <p className="flex gap-2 rounded-lg border border-border bg-surface p-3 text-sm text-muted">
        <ShieldCheck className="size-5 shrink-0 text-success" aria-hidden />
        Admin panelindeki her işlem buraya otomatik düşer ve silinemez. Lig üyelerinin hepsi aynı
        kaydı görür.
      </p>

      {log.isLoading ? (
        <LoadingList rows={5} />
      ) : error && entries.length === 0 ? (
        <ErrorBox error={error} />
      ) : entries.length === 0 ? (
        <p className="text-sm text-muted">Henüz kayıt yok.</p>
      ) : (
        <>
          {days.map((d) => (
            <section key={d.day} aria-label={d.day}>
              <h2 className="mb-2 text-xs font-medium tracking-wide text-muted uppercase">
                {d.day}
              </h2>
              <ol className="flex flex-col gap-2">
                {d.entries.map((e) => (
                  <AuditItem key={e.id} entry={e} />
                ))}
              </ol>
            </section>
          ))}
          {log.hasNextPage && (
            <Button
              variant="outline"
              className="min-h-11"
              onClick={() => log.fetchNextPage()}
              disabled={log.isFetchingNextPage}
            >
              {log.isFetchingNextPage ? "Yükleniyor…" : "Daha eski kayıtlar"}
            </Button>
          )}
          {log.isFetchNextPageError && <ErrorBox error={error} />}
        </>
      )}
    </div>
  );
}

function AuditItem({ entry }: { entry: AuditEntry }) {
  const changes = auditChanges(entry);
  return (
    <li className="rounded-lg border border-border bg-surface p-3 text-sm">
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-semibold">{actionLabel(entry.action, entry.after)}</span>
        <time dateTime={entry.createdAt} className="shrink-0 text-xs text-muted tabular-nums">
          {formatAuditTime(entry.createdAt)}
        </time>
      </div>
      <div className="mt-0.5 flex flex-wrap gap-x-2 text-xs text-muted">
        <span>{entry.actor ? entry.actor.displayName : "Sistem"}</span>
        {entry.target && (
          <>
            <span aria-hidden>·</span>
            <code className="break-all">{entry.target}</code>
          </>
        )}
      </div>
      {changes.length > 0 && (
        <dl className="mt-2 flex flex-col gap-1 text-xs">
          {changes.map((c, i) => (
            <div key={i} className="flex flex-wrap items-center gap-1.5">
              {c.field && <dt className="text-muted">{c.field}:</dt>}
              <dd className="flex flex-wrap items-center gap-1.5 break-all tabular-nums">
                {c.before !== null && (
                  <>
                    <span className="rounded bg-danger/10 px-1.5 py-0.5 line-through decoration-danger/60">
                      {c.before}
                    </span>
                    <ArrowRight className="size-3 text-muted" aria-label="yeni değer" />
                  </>
                )}
                <span className="rounded bg-success/10 px-1.5 py-0.5">{c.after ?? "—"}</span>
              </dd>
            </div>
          ))}
        </dl>
      )}
    </li>
  );
}
