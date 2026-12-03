import { ADMIN_REASON_MAX, ADMIN_REASON_MIN, type Club } from "@kagz/shared";
import { useState } from "react";
import { useReleaseClub } from "@/hooks/queries";
import { cn } from "@/lib/utils";
import { ActionSheet, fieldClass } from "./ActionSheet";
import { adminErrorMessage } from "./admin-errors";

/**
 * Süper admin: ayrılan menajerin kulübünü bota devret (GAME_DESIGN › Ayrılan menajer). Gerekçe ve
 * "eminim" onayı olmadan gönderilmez.
 */
export function ReleaseClubSheet({ club, onClose }: { club: Club; onClose: () => void }) {
  const release = useReleaseClub();
  const [reason, setReason] = useState("");
  const [sure, setSure] = useState(false);
  const canSubmit = sure && reason.trim().length >= ADMIN_REASON_MIN;

  return (
    <ActionSheet
      title="Kulübü bota devret"
      submitLabel="Bota devret"
      submitting={release.isPending}
      canSubmit={canSubmit}
      error={adminErrorMessage(release.error)}
      onSubmit={() =>
        release.mutate({ clubId: club.id, reason: reason.trim() }, { onSuccess: onClose })
      }
      onClose={onClose}
    >
      <p className="text-sm">
        <span className="font-semibold">{club.name}</span>
        {club.ownerName && <span className="text-muted"> · Menajer: {club.ownerName}</span>}
      </p>
      <ul className="list-disc space-y-1 pl-5 text-sm text-muted">
        <li>Menajer kulüpten çıkar; hesabı kalır.</li>
        <li>Kulüp bot kurallarıyla yönetilir: taktik ve PAF kadrosunu sunucu seçer.</li>
        <li>Sıradaki transfer dönemine konan oyuncular geri çekilir.</li>
        <li>Kadro, bütçe, tesisler ve fikstür olduğu gibi kalır.</li>
        <li>Kulüp sonra davetle yeni bir menajere verilebilir.</li>
      </ul>
      <p className="text-xs text-muted">Transfer dönemi açıkken devredilemez.</p>
      <label className="flex flex-col gap-1 text-sm">
        Gerekçe (zorunlu)
        <textarea
          className={cn(fieldClass, "min-h-20")}
          value={reason}
          maxLength={ADMIN_REASON_MAX}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Ör. menajer ligden ayrıldı"
        />
        <span className="text-xs text-muted">
          En az {ADMIN_REASON_MIN} karakter; herkese açık kayda yazılır.
        </span>
      </label>
      <label className="flex min-h-11 items-center gap-3 text-sm">
        <input
          type="checkbox"
          className="size-5 shrink-0 accent-primary"
          checked={sure}
          onChange={(e) => setSure(e.target.checked)}
        />
        Eminim: {club.name} bota devredilsin.
      </label>
    </ActionSheet>
  );
}
