import { ADMIN_REASON_MAX, ADMIN_REASON_MIN, type Club, type TrashedClub } from "@kagz/shared";
import { RotateCcw } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useDeleteClub, useRestoreClub, useTrashedClubs } from "@/hooks/queries";
import { cn } from "@/lib/utils";
import { ActionSheet, fieldClass } from "./ActionSheet";
import { adminErrorMessage } from "./admin-errors";

const dateFormat = new Intl.DateTimeFormat("tr-TR", {
  day: "numeric",
  month: "long",
  hour: "2-digit",
  minute: "2-digit",
});

function ReasonField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      Gerekçe (zorunlu)
      <textarea
        className={cn(fieldClass, "min-h-20")}
        value={value}
        maxLength={ADMIN_REASON_MAX}
        onChange={(e) => onChange(e.target.value)}
      />
      <span className="text-xs text-muted">
        En az {ADMIN_REASON_MIN} karakter; herkese açık kayda yazılır.
      </span>
    </label>
  );
}

/** Bot takımı çöp kutusuna taşı (GAME_DESIGN › Takım silme ve çöp kutusu). */
export function DeleteClubSheet({ club, onClose }: { club: Club; onClose: () => void }) {
  const remove = useDeleteClub();
  const [reason, setReason] = useState("");
  const [sure, setSure] = useState(false);
  return (
    <ActionSheet
      title="Takımı sil"
      submitLabel="Çöp kutusuna taşı"
      submitting={remove.isPending}
      canSubmit={sure && reason.trim().length >= ADMIN_REASON_MIN}
      error={adminErrorMessage(remove.error)}
      onSubmit={() =>
        remove.mutate({ clubId: club.id, reason: reason.trim() }, { onSuccess: onClose })
      }
      onClose={onClose}
    >
      <p className="text-sm font-semibold">{club.name}</p>
      <ul className="list-disc space-y-1 pl-5 text-sm text-muted">
        <li>Takım kadrosu, bütçesi ve tesisleriyle çöp kutusuna gider.</li>
        <li>Fikstür kalan takımlarla yeniden çekilir.</li>
        <li>Sezon başlamadan çöp kutusundan geri alınabilir.</li>
      </ul>
      <p className="text-xs text-muted">Yalnızca bot takım ve yalnızca sezon başlamadan silinir.</p>
      <ReasonField value={reason} onChange={setReason} />
      <label className="flex min-h-11 items-center gap-3 text-sm">
        <input
          type="checkbox"
          className="size-5 shrink-0 accent-primary"
          checked={sure}
          onChange={(e) => setSure(e.target.checked)}
        />
        Eminim: {club.name} silinsin.
      </label>
    </ActionSheet>
  );
}

function RestoreSheet({ entry, onClose }: { entry: TrashedClub; onClose: () => void }) {
  const restore = useRestoreClub();
  const [reason, setReason] = useState("");
  return (
    <ActionSheet
      title="Takımı geri al"
      submitLabel="Geri al"
      submitting={restore.isPending}
      canSubmit={reason.trim().length >= ADMIN_REASON_MIN}
      error={adminErrorMessage(restore.error)}
      onSubmit={() =>
        restore.mutate({ clubId: entry.club.id, reason: reason.trim() }, { onSuccess: onClose })
      }
      onClose={onClose}
    >
      <p className="text-sm">
        <span className="font-semibold">{entry.club.name}</span> kadrosuyla lige geri döner; fikstür
        yeniden çekilir.
      </p>
      <ReasonField value={reason} onChange={setReason} />
    </ActionSheet>
  );
}

/** Çöp kutusu: silinen takımlar ve geri alma. */
export function ClubTrashCard() {
  const trash = useTrashedClubs();
  const [restoring, setRestoring] = useState<TrashedClub | null>(null);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Çöp kutusu</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-2 text-sm">
        {trash.isSuccess && trash.data.length === 0 && (
          <p className="text-muted">Silinen takım yok.</p>
        )}
        <ul className="flex flex-col gap-2" aria-label="Silinen takımlar">
          {(trash.data ?? []).map((t) => (
            <li
              key={t.club.id}
              className="flex flex-wrap items-center gap-2 rounded-md border border-border p-2"
            >
              <span
                className="size-3 shrink-0 rounded-full border border-border"
                style={{ backgroundColor: t.club.primaryColor }}
                aria-hidden
              />
              <span className="min-w-0 flex-1">
                <span className="font-medium">{t.club.name}</span>
                <span className="block text-xs text-muted">
                  {dateFormat.format(new Date(t.deletedAt))} · {t.playerCount} oyuncu · {t.reason}
                </span>
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="min-h-11"
                onClick={() => setRestoring(t)}
              >
                <RotateCcw /> Geri al
              </Button>
            </li>
          ))}
        </ul>
      </CardContent>
      {restoring && <RestoreSheet entry={restoring} onClose={() => setRestoring(null)} />}
    </Card>
  );
}
