import type { BugReport } from "@kagz/shared";
import type { z } from "zod";
import type { CreateBugReportBodySchema } from "@kagz/shared";

/** Mock hata bildirimleri (apps/server/src/routes/bug-reports.ts ile aynı sıra). */
const reports: BugReport[] = [];

export function addBugReport(
  body: z.output<typeof CreateBugReportBodySchema>,
  by: string,
  match: string,
) {
  reports.push({
    ...body,
    id: crypto.randomUUID(),
    by,
    match,
    createdAt: new Date().toISOString(),
    done: false,
  });
}

export const listBugReports = () =>
  [...reports].reverse().sort((a, b) => Number(a.done) - Number(b.done));

export function setBugReportDone(id: string, done: boolean) {
  const found = reports.find((r) => r.id === id);
  if (found) found.done = done;
  return found;
}

export function resetBugReports() {
  reports.length = 0;
}
