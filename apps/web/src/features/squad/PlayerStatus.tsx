import {
  CONDITION_WARNING_BELOW,
  DAY_FORM_EFFECTS,
  formLabel,
  formSymbol,
  type PlayerCondition,
} from "@kagz/shared";
import { cn } from "@/lib/utils";

/** Oyuncu id → durum (yalnızca kendi kulübünde dolu). */
export type StatusMap = Record<string, PlayerCondition>;

export const toStatusMap = (players: PlayerCondition[] | undefined): StatusMap | undefined =>
  players && Object.fromEntries(players.map((p) => [p.playerId, p]));

const formTone = (f: number) => (f > 0 ? "text-success" : f < 0 ? "text-danger" : "text-muted");

/** Günün formu: ▲▲ / ▲ / ● / ▼ / ▼▼, ekran okuyucuya "Form: İyi". */
export function FormMark({ form, className }: { form: number; className?: string }) {
  return (
    <span
      className={cn("font-semibold tabular-nums", formTone(form), className)}
      aria-label={`Form: ${formLabel(form)}`}
      title={`Form: ${formLabel(form)}`}
    >
      {formSymbol(form)}
    </span>
  );
}

/** Maça giriş kondisyonu: yüzde ve ince çubuk; %60 altı sarı. */
export function ConditionMeter({ value, className }: { value: number; className?: string }) {
  const low = value < CONDITION_WARNING_BELOW;
  return (
    <span
      className={cn("inline-flex items-center gap-1", className)}
      aria-label={`Kondisyon %${value}`}
    >
      <span className="h-1.5 w-8 overflow-hidden rounded-full bg-surface-2" aria-hidden="true">
        <span
          className={cn("block h-full rounded-full", low ? "bg-warning" : "bg-success")}
          style={{ width: `${value}%` }}
        />
      </span>
      <span
        className={cn("text-xs tabular-nums", low ? "text-warning" : "text-muted")}
        aria-hidden="true"
      >
        %{value}
      </span>
    </span>
  );
}

/** Kart ve satırlar için form + kondisyon. */
export function PlayerStatus({ status }: { status: PlayerCondition }) {
  return (
    <span className="inline-flex items-center gap-2">
      <FormMark form={status.form} />
      <ConditionMeter value={status.condition} />
    </span>
  );
}

/** Oyuncu kartı penceresinde açıklamalı durum. */
export function PlayerStatusDetail({ status }: { status: PlayerCondition }) {
  return (
    <dl className="grid grid-cols-2 gap-2 text-sm">
      <div className="rounded-md bg-surface-2 p-2">
        <dt className="text-xs text-muted">Günün formu</dt>
        <dd className="flex items-baseline gap-1.5">
          <FormMark form={status.form} />
          <span>{formLabel(status.form)}</span>
          <span className="text-xs text-muted">
            ({DAY_FORM_EFFECTS[String(status.form)]} tüm özellikler)
          </span>
        </dd>
      </div>
      <div className="rounded-md bg-surface-2 p-2">
        <dt className="text-xs text-muted">Maça giriş kondisyonu</dt>
        <dd className="mt-1">
          <ConditionMeter value={status.condition} />
        </dd>
      </div>
    </dl>
  );
}
