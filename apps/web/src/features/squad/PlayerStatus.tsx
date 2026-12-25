import {
  CONDITION_WARNING_BELOW,
  DAY_FORM_EFFECTS,
  MORALE_REASON_LABELS,
  formLabel,
  formSymbol,
  playerMoraleLabel,
  type MoraleReason,
  type PlayerCondition,
} from "@kagz/shared";
import { Angry, Frown, Laugh, Meh, Smile, type LucideIcon } from "lucide-react";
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

const MORALE_ICONS: Record<string, LucideIcon> = {
  "2": Laugh,
  "1": Smile,
  "0": Meh,
  "-1": Frown,
  "-2": Angry,
};

/** Oyuncu morali: gülen / nötr / üzgün yüz, ekran okuyucuya "Moral: Yüksek". */
export function MoraleMark({ level, className }: { level: number; className?: string }) {
  const Icon = MORALE_ICONS[String(level)] ?? Meh;
  return (
    <span
      role="img"
      className={cn("inline-flex shrink-0", formTone(level), className)}
      aria-label={`Moral: ${playerMoraleLabel(level)}`}
      title={`Moral: ${playerMoraleLabel(level)}`}
    >
      <Icon className="h-4 w-4" aria-hidden="true" />
    </span>
  );
}

/** Ondalıklı değer işaretiyle, Türkçe yazımla: +0,5 / −1,4. */
export const signed = (x: number) =>
  `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x).toLocaleString("tr-TR", { maximumFractionDigits: 2 })}`;

/** Moralin son değişimi: "Galibiyet +2 · İlk 11'de oynadı +0,5". */
export const moraleReasonsText = (reasons: readonly MoraleReason[]) =>
  reasons.map((r) => `${MORALE_REASON_LABELS[r.kind]} ${signed(r.delta)}`).join(" · ");

/** Maça giriş kondisyonu: yüzde ve ince çubuk; %85 altı sarı. */
export function ConditionMeter({
  value,
  className,
  wide = false,
}: {
  value: number;
  className?: string;
  /** Çubuk kalan yeri doldurur (kadro kartı). */
  wide?: boolean;
}) {
  const low = value < CONDITION_WARNING_BELOW;
  return (
    <span
      className={cn("inline-flex items-center gap-1", className)}
      aria-label={`Kondisyon %${value}`}
    >
      <span
        className={cn("h-1.5 overflow-hidden rounded-full bg-surface-3", wide ? "flex-1" : "w-8")}
        aria-hidden="true"
      >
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

/**
 * Kart ve satırlar için form + moral + kondisyon. `labels`: simgelerin önüne adını yazar ("Form ▲",
 * "Moral", "Kond."); yeri olan kartlarda simge tek başına kalmasın diye.
 */
export function PlayerStatus({
  status,
  labels = false,
}: {
  status: PlayerCondition;
  labels?: boolean;
}) {
  if (!labels) {
    return (
      <span className="inline-flex items-center gap-2">
        <FormMark form={status.form} />
        <MoraleMark level={status.morale.level} />
        <ConditionMeter value={status.condition} />
      </span>
    );
  }
  // Ad görünür yazıdır; simgenin ekran okuyucu metni zaten adını söylediği için ad ona gizlenir.
  const name = (text: string) => <span aria-hidden="true">{text}</span>;
  return (
    <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
      <span className="inline-flex items-center gap-1">
        {name("Form")}
        <FormMark form={status.form} />
      </span>
      <span className="inline-flex items-center gap-1">
        {name("Moral")}
        <MoraleMark level={status.morale.level} />
      </span>
      <span className="inline-flex items-center gap-1">
        {name("Kond.")}
        <ConditionMeter value={status.condition} />
      </span>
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
      <div className="col-span-2 rounded-md bg-surface-2 p-2">
        <dt className="text-xs text-muted">Moral</dt>
        <dd className="flex flex-wrap items-center gap-x-1.5">
          <MoraleMark level={status.morale.level} />
          <span>{playerMoraleLabel(status.morale.level)}</span>
          <span className="text-xs text-muted">
            (
            {status.morale.effect === 0
              ? "etkisiz"
              : `${signed(status.morale.effect)} tüm özellikler`}
            )
          </span>
        </dd>
        <dd className="mt-1 text-xs text-muted">
          {status.morale.reasons.length > 0
            ? `Son maç: ${moraleReasonsText(status.morale.reasons)}`
            : "Henüz resmî maç oynamadı."}
        </dd>
      </div>
    </dl>
  );
}
