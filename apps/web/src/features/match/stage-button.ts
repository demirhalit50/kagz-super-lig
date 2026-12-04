import { cn } from "@/lib/utils";

/**
 * Maç ekranındaki işlem düğmelerinin (taktik, iddia) görünümü. `stage`: telefonda sahnenin
 * yanındaki dar sütun (simge üstte, yazı altta); `bar`: geniş ekranda sahnenin altındaki
 * kontrol satırı (simge ve yazı yan yana). İkisi de en az 44×44 px.
 */
export type StageButtonLayout = "stage" | "bar";

export function stageButtonClass(layout: StageButtonLayout): string {
  return cn(
    "flex items-center justify-center rounded-md border border-border bg-surface font-medium",
    layout === "stage"
      ? "min-h-11 w-14 flex-col gap-0.5 py-1 text-[11px] leading-none"
      : "min-h-11 gap-1.5 px-3 text-sm",
  );
}
