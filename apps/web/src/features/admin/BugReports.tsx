import type { BugReport } from "@kagz/shared";
import { useState } from "react";
import { Link } from "react-router";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { BUG_LABELS } from "@/features/match/ReportBug";
import { useBugReports, useSetBugReportDone } from "@/hooks/queries";
import { cn } from "@/lib/utils";

const clock = (second: number) =>
  `${Math.floor(second / 60)}:${String(Math.floor(second % 60)).padStart(2, "0")}`;

/** Açık bildirimlerin tamamı tek metinde: geliştiriciye yapıştırılır. */
export function bugReportText(reports: readonly BugReport[], origin: string): string {
  return reports
    .filter((r) => !r.done)
    .map(
      (r) =>
        `${r.match} · ${clock(r.second)} · ${BUG_LABELS[r.kind]} (${r.view})${r.note ? `: ${r.note}` : ""} · ${r.by}\n${origin}/matches/${r.fixtureId}?t=${watchFrom(r)}`,
    )
    .join("\n\n");
}

/** Tekrar, hatadan birkaç saniye önce açılır. */
const watchFrom = (r: BugReport) => Math.max(0, Math.floor(r.second) - 10);

export function BugReportsCard() {
  const reports = useBugReports();
  const setDone = useSetBugReportDone();
  const [copied, setCopied] = useState(false);
  const list = reports.data ?? [];
  const open = list.filter((r) => !r.done).length;
  const copy = async () => {
    await navigator.clipboard.writeText(bugReportText(list, window.location.origin));
    setCopied(true);
  };
  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between gap-2">
        <CardTitle>Hatalar{open > 0 && ` (${open})`}</CardTitle>
        {open > 0 && (
          <Button size="sm" variant="outline" className="min-h-11" onClick={() => void copy()}>
            {copied ? "Kopyalandı" : "Hepsini kopyala"}
          </Button>
        )}
      </CardHeader>
      <CardContent className="flex flex-col gap-2 text-sm">
        {reports.isPending && <p className="text-muted">Yükleniyor…</p>}
        {reports.isError && <p className="text-danger">Yüklenemedi.</p>}
        {reports.data?.length === 0 && <p className="text-muted">Bildirim yok.</p>}
        {list.map((r) => (
          <div
            key={r.id}
            className={cn("rounded-lg border border-border p-3", r.done && "opacity-60")}
          >
            <p className="font-semibold">
              {BUG_LABELS[r.kind]} · {clock(r.second)}
            </p>
            <p className="text-muted">
              {r.match} · {r.by}
            </p>
            {r.note && <p className="mt-1 break-words">{r.note}</p>}
            <div className="mt-2 flex gap-2">
              <Link
                to={`/matches/${r.fixtureId}?t=${watchFrom(r)}`}
                className={cn(buttonVariants({ size: "sm" }), "min-h-11")}
              >
                O anı aç
              </Link>
              <Button
                size="sm"
                variant="outline"
                className="min-h-11"
                disabled={setDone.isPending}
                onClick={() => setDone.mutate({ reportId: r.id, done: !r.done })}
              >
                {r.done ? "Yeniden aç" : "Çözüldü"}
              </Button>
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
