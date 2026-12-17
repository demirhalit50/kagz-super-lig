import {
  ATTRIBUTE_LABELS,
  TRAINING_FOCUS_ATTRIBUTES,
  TRAINING_FOCUS_LABELS,
  TRAINING_FOCUSES,
  TRAINING_GROUPS,
  trainingGroupRate,
  type TrainingFocus,
  type TrainingGroup,
  type TrainingRates,
} from "@kagz/shared";
import { Check, Save } from "lucide-react";
import { useState } from "react";
import { useSearchParams } from "react-router";
import { Button } from "@/components/ui/button";
import { AttributeTrainingSection } from "@/features/training/AttributeTraining";
import { TrainingReportSection } from "@/features/training/TrainingReport";
import { useMe, useSaveTraining, useTraining, type TrainingSquad } from "@/hooks/queries";
import { formatKickoff } from "@/lib/format";
import { HowItWorks } from "@/components/HowItWorks";
import { cn } from "@/lib/utils";
import { ErrorBox, LoadingList, PageTitle, NoClubPlaceholder } from "./common";

/** Odak kartında gösterilen açıklama. */
export function focusDescription(focus: TrainingFocus): string {
  const keys = TRAINING_FOCUS_ATTRIBUTES[focus];
  if (keys.length === 0) return "Tüm özellik grupları eşit hızda gelişir.";
  return keys.map((k) => ATTRIBUTE_LABELS[k]).join(", ");
}

/** Odağın grup başına çalışma oranı: "Dengeli"ye göre gelişim hızı, yüzde olarak. */
export function focusRates(
  focus: TrainingFocus,
  rates: TrainingRates,
): { group: TrainingGroup; label: string; percent: number }[] {
  return TRAINING_GROUPS.map((group) => ({
    group,
    label: TRAINING_FOCUS_LABELS[group],
    percent: Math.round(trainingGroupRate(focus, group, rates) * 100),
  }));
}

/**
 * Odak kartında dört grubun çalışma oranı: yüzde ve oranla dolan ince çubuk. Radyo düğmesinin
 * içinde olduğu için yalnızca `span` kullanılır; ekran okuyucu bunu açıklama olarak okur.
 */
function FocusRates({
  id,
  focus,
  rates,
}: {
  id: string;
  focus: TrainingFocus;
  rates: TrainingRates;
}) {
  const list = focusRates(focus, rates);
  const top = Math.max(...list.map((r) => r.percent), 1);
  return (
    <span id={id} className="mt-2 grid grid-cols-4 gap-2">
      <span className="sr-only">Çalışma oranı: </span>
      {list.map((r) => {
        const fast = r.percent > 100;
        return (
          <span key={r.group} className="block min-w-0">
            <span className="block truncate text-[11px] text-muted">{r.label} </span>
            <span
              className={cn(
                "block text-xs tabular-nums",
                fast ? "font-semibold text-foreground" : "text-muted",
              )}
            >
              %{r.percent}
              <span className="sr-only">, </span>
            </span>
            <span
              aria-hidden
              className="mt-0.5 block h-1 overflow-hidden rounded-full bg-surface-2"
            >
              <span
                className={cn("block h-full rounded-full", fast ? "bg-home" : "bg-muted/60")}
                style={{ width: `${(r.percent / top) * 100}%` }}
              />
            </span>
          </span>
        );
      })}
    </span>
  );
}

const SQUADS: { key: TrainingSquad; label: string }[] = [
  { key: "first", label: "A takım" },
  { key: "youth", label: "PAF" },
];

/**
 * Antrenman odağı (GAME_DESIGN > Gelişim, "A"): kulüp A takım için tek odak seçer; PAF'ın ayrı bir
 * odağı vardır (Halit kararı, `?squad=youth`). Seçilen grup daha hızlı, diğerleri biraz daha yavaş
 * gelişir. Altında günlük antrenman raporu (GAME_DESIGN › Günlük gelişim).
 */
export function TrainingPage() {
  const me = useMe();
  const clubId = me.data?.user?.clubId ?? undefined;
  const [params, setParams] = useSearchParams();
  const squad: TrainingSquad = params.get("squad") === "youth" ? "youth" : "first";
  const training = useTraining(clubId, squad);
  const save = useSaveTraining(clubId, squad);
  const [draft, setDraft] = useState<TrainingFocus | null>(null);
  const switchSquad = (s: TrainingSquad) => {
    setDraft(null);
    save.reset();
    setParams(s === "youth" ? { squad: "youth" } : {}, { replace: true });
  };

  if (!clubId) {
    return (
      <>
        <PageTitle>Antrenman</PageTitle>
        <NoClubPlaceholder />
      </>
    );
  }

  const current = training.data?.focus;
  const selected = draft ?? current;
  const dirty = !!draft && draft !== current;

  return (
    <div className="flex flex-col gap-4">
      <PageTitle>Antrenman</PageTitle>
      <div role="group" aria-label="Takım" className="grid grid-cols-2 gap-2">
        {SQUADS.map((s) => (
          <button
            key={s.key}
            type="button"
            aria-pressed={squad === s.key}
            onClick={() => switchSquad(s.key)}
            className={cn(
              "min-h-11 rounded-full border px-4 text-sm",
              squad === s.key
                ? "border-home bg-home/15 text-foreground"
                : "border-border text-muted",
            )}
          >
            {s.label}
          </button>
        ))}
      </div>
      <p className="text-sm text-muted">
        {squad === "youth"
          ? "PAF oyuncuları için antrenman odağını seç (A takımdan ayrı)."
          : "A takım için antrenman odağını seç."}
      </p>
      <HowItWorks>
        <p>
          Oyuncular her sabah antrenman yapıp biraz gelişir: seçtiğin özellik grubu daha hızlı,
          diğerleri biraz daha yavaş.
        </p>
        <p>Çalışma oranı, her grubun Dengeli'ye göre gelişim hızıdır.</p>
        <p>Değişiklik ertesi sabahki antrenmanda geçerli olur.</p>
      </HowItWorks>

      {training.isLoading ? (
        <LoadingList rows={5} kind="player" />
      ) : training.error ? (
        <ErrorBox error={training.error} />
      ) : (
        <>
          <div
            role="radiogroup"
            aria-label={squad === "youth" ? "PAF antrenman odağı" : "Antrenman odağı"}
            className="flex flex-col gap-2"
          >
            {TRAINING_FOCUSES.map((f) => {
              const checked = selected === f;
              return (
                <button
                  key={f}
                  type="button"
                  role="radio"
                  aria-checked={checked}
                  aria-labelledby={`focus-${f}-title`}
                  aria-describedby={`focus-${f}-desc focus-${f}-rates`}
                  onClick={() => setDraft(f)}
                  className={cn(
                    "flex min-h-11 items-start gap-3 rounded-lg border p-3 text-left",
                    checked ? "border-home bg-home/10" : "border-border bg-surface",
                  )}
                >
                  <span
                    aria-hidden
                    className={cn(
                      "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border",
                      checked ? "border-home bg-home text-background" : "border-border",
                    )}
                  >
                    {checked && <Check className="size-3.5" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span id={`focus-${f}-title`} className="flex items-center gap-2 font-semibold">
                      {TRAINING_FOCUS_LABELS[f]}
                      {current === f && (
                        <span className="text-xs font-normal text-muted">(şu anki)</span>
                      )}
                    </span>
                    <span id={`focus-${f}-desc`} className="block text-sm text-muted">
                      {focusDescription(f)}
                    </span>
                    {training.data && (
                      <FocusRates id={`focus-${f}-rates`} focus={f} rates={training.data.rates} />
                    )}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted" aria-live="polite">
              {save.isError
                ? "Kaydedilemedi. Biraz sonra tekrar dene."
                : training.data?.updatedAt
                  ? `Son değişiklik: ${formatKickoff(training.data.updatedAt)}`
                  : squad === "youth"
                    ? "Henüz odak seçilmedi; PAF dengeli çalışıyor."
                    : "Henüz odak seçilmedi; kadro dengeli çalışıyor."}
            </p>
            <Button
              disabled={!dirty || save.isPending}
              onClick={() => draft && save.mutate(draft, { onSuccess: () => setDraft(null) })}
            >
              <Save />
              {save.isPending ? "Kaydediliyor…" : "Kaydet"}
            </Button>
          </div>
        </>
      )}

      <AttributeTrainingSection clubId={clubId} />

      <TrainingReportSection clubId={clubId} squad={squad} />
    </div>
  );
}
