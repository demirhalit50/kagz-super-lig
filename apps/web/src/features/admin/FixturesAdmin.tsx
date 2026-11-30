import { ADMIN_REASON_MAX, ADMIN_REASON_MIN, type Club, type Fixture } from "@kagz/shared";
import { useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useClubs, useFixtures, usePostponeFixture, useReplayFixture } from "@/hooks/queries";
import { formatKickoff } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ActionSheet, fieldClass } from "./ActionSheet";
import { adminErrorMessage } from "./admin-errors";
import { fromLocalInput, toLocalInput } from "./admin-time";

const STATUS_LABEL: Record<Fixture["status"], string> = {
  scheduled: "Planlandı",
  locked: "Taktik kilitli",
  live: "Canlı",
  played: "Oynandı",
  postponed: "Ertelendi",
};

type Action = { kind: "postpone" | "replay"; fixture: Fixture };

/** Maç yönetimi: haftaya göre fikstür; oynanmamış maçı ertele, oynanmışı yeniden oynat. */
export function FixturesAdmin() {
  const fixtures = useFixtures();
  const clubs = useClubs();
  const byId = useMemo(() => new Map((clubs.data ?? []).map((c) => [c.id, c])), [clubs.data]);
  const all = useMemo(() => fixtures.data ?? [], [fixtures.data]);
  const rounds = useMemo(() => [...new Set(all.map((f) => f.round))].sort((a, b) => a - b), [all]);
  const [round, setRound] = useState<number | null>(null);
  const [action, setAction] = useState<Action | null>(null);

  useEffect(() => {
    if (round === null && all.length) setRound(all.find((f) => f.status !== "played")?.round ?? 1);
  }, [all, round]);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Maçlar</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <label className="flex items-center gap-2 text-sm">
          Hafta
          <select
            className={cn(fieldClass, "w-auto")}
            value={round ?? ""}
            onChange={(e) => setRound(Number(e.target.value))}
          >
            {rounds.map((r) => (
              <option key={r} value={r}>
                {r}. hafta
              </option>
            ))}
          </select>
        </label>
        <ul className="flex flex-col gap-2">
          {all
            .filter((f) => f.round === round)
            .map((f) => (
              <FixtureAdminRow key={f.id} fixture={f} clubs={byId} onAction={setAction} />
            ))}
        </ul>
      </CardContent>
      {action && (
        <FixtureActionSheet action={action} clubs={byId} onClose={() => setAction(null)} />
      )}
    </Card>
  );
}

const name = (clubs: Map<string, Club>, id: string) => clubs.get(id)?.name ?? id;

function FixtureAdminRow({
  fixture: f,
  clubs,
  onAction,
}: {
  fixture: Fixture;
  clubs: Map<string, Club>;
  onAction: (a: Action) => void;
}) {
  const canPostpone = f.status === "scheduled" || f.status === "locked";
  return (
    <li className="rounded-lg border border-border p-3 text-sm">
      <div className="flex items-start justify-between gap-2">
        <span className="min-w-0">
          <span className="block truncate font-semibold">
            {name(clubs, f.homeClubId)} – {name(clubs, f.awayClubId)}
          </span>
          <span className="text-xs text-muted">
            {formatKickoff(f.scheduledAt)}
            {f.score && ` · ${f.score.home}–${f.score.away}`}
          </span>
        </span>
        <Badge variant="outline" className="shrink-0">
          {STATUS_LABEL[f.status]}
        </Badge>
      </div>
      <div className="mt-2 flex gap-2">
        {canPostpone && (
          <Button variant="outline" onClick={() => onAction({ kind: "postpone", fixture: f })}>
            Ertele
          </Button>
        )}
        {f.status === "played" && (
          <Button variant="outline" onClick={() => onAction({ kind: "replay", fixture: f })}>
            Yeniden oynat
          </Button>
        )}
      </div>
    </li>
  );
}

function FixtureActionSheet({
  action,
  clubs,
  onClose,
}: {
  action: Action;
  clubs: Map<string, Club>;
  onClose: () => void;
}) {
  const f = action.fixture;
  const replay = action.kind === "replay";
  const postpone = usePostponeFixture();
  const replayM = useReplayFixture();
  const mutation = replay ? replayM : postpone;
  const [when, setWhen] = useState(toLocalInput(f.scheduledAt));
  const [reason, setReason] = useState("");
  const scheduledAt = fromLocalInput(when);
  const reasonOk = reason.trim().length >= ADMIN_REASON_MIN;
  const canSubmit = scheduledAt !== null && (reasonOk || (!replay && reason.trim() === ""));

  const submit = () => {
    if (!scheduledAt) return;
    const r = reason.trim();
    if (replay) replayM.mutate({ fixtureId: f.id, scheduledAt, reason: r }, { onSuccess: onClose });
    else
      postpone.mutate(
        { fixtureId: f.id, scheduledAt, ...(r ? { reason: r } : {}) },
        { onSuccess: onClose },
      );
  };

  return (
    <ActionSheet
      title={replay ? "Maçı yeniden oynat" : "Maçı ertele"}
      submitLabel={replay ? "Yeniden oynat" : "Ertele"}
      submitting={mutation.isPending}
      canSubmit={canSubmit}
      error={adminErrorMessage(mutation.error)}
      onSubmit={submit}
      onClose={onClose}
    >
      <p className="text-sm font-semibold">
        {name(clubs, f.homeClubId)} – {name(clubs, f.awayClubId)}
        {f.score && ` (${f.score.home}–${f.score.away})`}
      </p>
      {replay && (
        <p className="rounded-md bg-danger/10 p-2 text-sm">
          Bu maçın sonucu silinir ve maç <strong>yeni bir seed</strong> ile baştan oynanır. Yeni
          seed'in hash'i hemen yayımlanır.
        </p>
      )}
      <label className="flex flex-col gap-1 text-sm">
        {replay ? "Yeniden oynanacağı saat" : "Yeni saat"} (İstanbul)
        <input
          type="datetime-local"
          className={fieldClass}
          value={when}
          onChange={(e) => setWhen(e.target.value)}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Gerekçe {replay ? "(zorunlu)" : "(isteğe bağlı)"}
        <textarea
          className={cn(fieldClass, "min-h-20")}
          value={reason}
          maxLength={ADMIN_REASON_MAX}
          onChange={(e) => setReason(e.target.value)}
          placeholder={replay ? "Ör. motor hatası nedeniyle" : "Ör. sunucu bakımı"}
        />
        <span className="text-xs text-muted">
          En az {ADMIN_REASON_MIN} karakter; herkese açık kayda yazılır.
        </span>
      </label>
    </ActionSheet>
  );
}
