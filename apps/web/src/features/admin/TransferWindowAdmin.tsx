import { ADMIN_REASON_MAX, ADMIN_REASON_MIN, AUCTION_KIND_LABELS } from "@kagz/shared";
import { DoorClosed, DoorOpen } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useAuction, useCloseTransferWindow, useOpenTransferWindow } from "@/hooks/queries";
import { isFeatureReady } from "@/lib/features";
import { formatKickoff } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ActionSheet, fieldClass } from "./ActionSheet";
import { adminErrorMessage } from "./admin-errors";

type Sheet = "open" | "close";

/**
 * Transfer dönemini aç / kapat (GAME_DESIGN › Transfer › Admin aç/kapat). Dönemler takvimle
 * kendiliğinden açılır; admin erken açabilir (dalgalar o an başlar) ya da erken kapatabilir (yeni
 * dalga açılmaz, açık oyuncular süresini doldurur). Her ikisi gerekçeyle işlem kaydına düşer.
 */
export function TransferWindowAdmin() {
  const state = useAuction();
  const open = useOpenTransferWindow();
  const close = useCloseTransferWindow();
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [reason, setReason] = useState("");

  if (!isFeatureReady("transferWindowControls")) return null;
  const auction = state.data?.auction ?? null;
  const isOpen = auction?.status === "open";
  const closedEarly = auction?.closedEarlyAt !== undefined;
  const canClose = isOpen && !closedEarly;
  const mutation = sheet === "close" ? close : open;

  let status: string;
  if (state.isLoading) status = "Yükleniyor…";
  else if (!auction) status = "Takvimde transfer dönemi yok.";
  else {
    const name = `${auction.season}. sezon ${AUCTION_KIND_LABELS[auction.kind].toLowerCase()} dönemi`;
    const wave = auction.waves?.current
      ? ` · dalga ${auction.waves.current.number} / ${auction.waves.total}`
      : "";
    status =
      auction.status === "scheduled"
        ? `${name} ${formatKickoff(auction.startsAt)}'te açılacak.`
        : isOpen
          ? `${name} açık${wave}${closedEarly ? " · erken kapatıldı, açık oyuncular bitiyor" : ""}.`
          : `${name} kapandı.`;
  }

  const closeSheet = () => {
    setSheet(null);
    setReason("");
    mutation.reset();
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Transfer dönemi</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        <p>{status}</p>
        <div className="flex flex-wrap gap-2">
          {!isOpen && (
            <Button variant="outline" className="h-11" onClick={() => setSheet("open")}>
              <DoorOpen /> Dönemi şimdi aç
            </Button>
          )}
          {canClose && (
            <Button variant="outline" className="h-11" onClick={() => setSheet("close")}>
              <DoorClosed /> Dönemi erken kapat
            </Button>
          )}
        </div>
        {open.isSuccess && !sheet && (
          <p role="status" className="text-success">
            Transfer dönemi açıldı; ilk dalga şimdi çıktı.
          </p>
        )}
        {close.isSuccess && !sheet && (
          <p role="status" className="text-success">
            Dönem erken kapatıldı: yeni dalga açılmayacak.
          </p>
        )}
      </CardContent>

      {sheet && (
        <ActionSheet
          title={sheet === "open" ? "Transfer dönemini aç" : "Transfer dönemini kapat"}
          submitLabel={sheet === "open" ? "Dönemi aç" : "Dönemi kapat"}
          submitting={mutation.isPending}
          canSubmit={reason.trim().length >= ADMIN_REASON_MIN}
          error={adminErrorMessage(mutation.error)}
          onClose={closeSheet}
          onSubmit={() =>
            mutation.mutate(reason.trim(), {
              onSuccess: () => {
                setSheet(null);
                setReason("");
              },
            })
          }
        >
          <p className="rounded-md bg-surface-2 p-2 text-sm">
            {sheet === "open"
              ? "Dönem hemen açılır ve 12 saatte bir yeni dalga çıkar. Takvimde sıradaki dönem varsa onun yerine geçer."
              : "Yeni dalga açılmaz ve henüz çıkmamış oyuncular bu dönemde çıkmaz. Açık dalgadaki oyuncuların açık artırması süresini doldurur."}
          </p>
          <label className="flex flex-col gap-1 text-sm">
            Gerekçe (zorunlu)
            <textarea
              className={cn(fieldClass, "min-h-20")}
              value={reason}
              maxLength={ADMIN_REASON_MAX}
              onChange={(e) => setReason(e.target.value)}
            />
            <span className="text-xs text-muted">
              En az {ADMIN_REASON_MIN} karakter; herkese açık kayda yazılır.
            </span>
          </label>
        </ActionSheet>
      )}
    </Card>
  );
}
