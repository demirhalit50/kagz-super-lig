import {
  ADMIN_BUDGET_ADJUST_MAX,
  ADMIN_REASON_MAX,
  ADMIN_REASON_MIN,
  type Club,
} from "@kagz/shared";
import { useState } from "react";
import { useAdjustClubBudget, useFinances } from "@/hooks/queries";
import { formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ActionSheet, fieldClass } from "./ActionSheet";
import { adminErrorMessage } from "./admin-errors";

/** "1.250.000", "1 250 000" ya da "-500000" gibi yazılan tutarı tam sayı euroya çevirir. */
export function parseAmount(text: string): number | null {
  const cleaned = text.replace(/[\s.]/g, "").replace(/^\u2212/, "-");
  if (!/^-?\d+$/.test(cleaned)) return null;
  const value = Number(cleaned);
  return Number.isSafeInteger(value) ? value : null;
}

/**
 * Admin bütçe düzeltmesi (kullanıcı isteği, 2026-12-21; GAME_DESIGN › Admin paneli): gerekçeyle
 * para eklenir ya da düşülür. Kulübün bütçe hareketlerine ve herkese açık işlem kaydına düşer.
 */
export function AdjustBudgetSheet({ club, onClose }: { club: Club; onClose: () => void }) {
  const adjust = useAdjustClubBudget();
  const finances = useFinances();
  const budget = finances.data?.find((f) => f.clubId === club.id)?.budget;
  const [mode, setMode] = useState<"add" | "remove">("add");
  const [amountText, setAmountText] = useState("");
  const [reason, setReason] = useState("");
  const parsed = parseAmount(amountText);
  const amount = parsed === null ? null : Math.abs(parsed) * (mode === "add" ? 1 : -1);
  const validAmount =
    amount !== null && amount !== 0 && Math.abs(amount) <= ADMIN_BUDGET_ADJUST_MAX;
  const trimmed = reason.trim();
  const canSubmit =
    validAmount && trimmed.length >= ADMIN_REASON_MIN && trimmed.length <= ADMIN_REASON_MAX;

  return (
    <ActionSheet
      title="Bütçe düzelt"
      submitLabel={mode === "add" ? "Para ekle" : "Para düş"}
      submitting={adjust.isPending}
      canSubmit={canSubmit}
      error={adminErrorMessage(adjust.error)}
      onSubmit={() =>
        amount !== null &&
        adjust.mutate({ clubId: club.id, amount, reason: trimmed }, { onSuccess: onClose })
      }
      onClose={onClose}
    >
      <p className="text-sm">
        <span className="font-semibold">{club.name}</span>
        {budget !== undefined && (
          <span className={cn("text-muted", budget < 0 && "text-danger")}>
            {" "}
            · Bütçe: {formatMoney(budget)}
          </span>
        )}
      </p>
      <div role="radiogroup" aria-label="Yön" className="grid grid-cols-2 gap-2">
        {(
          [
            ["add", "Ekle"],
            ["remove", "Düş"],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="radio"
            aria-checked={mode === key}
            className={cn(
              "min-h-11 rounded-md border border-border text-sm font-medium",
              mode === key ? "bg-primary text-background" : "bg-surface-2",
            )}
            onClick={() => setMode(key)}
          >
            {label}
          </button>
        ))}
      </div>
      <label className="flex flex-col gap-1 text-sm">
        Tutar (€)
        <input
          className={fieldClass}
          inputMode="numeric"
          value={amountText}
          onChange={(e) => setAmountText(e.target.value)}
          placeholder="Ör. 750000"
        />
        <span className="text-xs text-muted">
          {validAmount && budget !== undefined
            ? `Sonra: ${formatMoney(budget + amount)}`
            : `En çok ${formatMoney(ADMIN_BUDGET_ADJUST_MAX)}.`}
        </span>
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Gerekçe (zorunlu)
        <textarea
          className={cn(fieldClass, "min-h-20")}
          value={reason}
          maxLength={ADMIN_REASON_MAX}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Ör. lige satış parası bütçeye geçmedi"
        />
        <span className="text-xs text-muted">
          En az {ADMIN_REASON_MIN} karakter; kulübün bütçe hareketlerine ve herkese açık kayda
          yazılır.
        </span>
      </label>
    </ActionSheet>
  );
}
