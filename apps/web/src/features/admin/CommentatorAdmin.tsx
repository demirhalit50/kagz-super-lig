import {
  ADMIN_REASON_MAX,
  ADMIN_REASON_MIN,
  AI_PROVIDER_LABELS,
  AI_PROVIDERS,
  COMMENTATOR_FEATURE_LABELS,
  COMMENTATOR_FEATURES,
  CommentatorSettingsSchema,
  type CommentatorSettings,
  type CommentatorState,
} from "@kagz/shared";
import { KeyRound, Sparkles } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useCommentator, useUpdateCommentator } from "@/hooks/queries";
import { cn } from "@/lib/utils";
import { ErrorBox, LoadingList } from "@/pages/common";
import { ActionSheet, fieldClass } from "./ActionSheet";
import { adminErrorMessage } from "./admin-errors";

const usd = (n: number) =>
  n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 });

/**
 * Spiker ayarları (GAME_DESIGN › Yapay zeka spiker): sağlayıcı, modeller, karakter, açık
 * özellikler ve aylık bütçe; bu ayın harcaması. API anahtarları burada yoktur, sunucudadır.
 */
export function CommentatorAdmin() {
  const state = useCommentator(true);
  if (state.isLoading) return <LoadingList rows={3} />;
  if (state.error || !state.data) return <ErrorBox error={state.error} />;
  // Kaydedilen yeni ayarlar gelince form baştan kurulsun.
  return <CommentatorForm key={JSON.stringify(state.data.settings)} state={state.data} />;
}

function Usage({ state }: { state: CommentatorState }) {
  const { usage, settings } = state;
  const budget = settings.monthlyBudgetUsd;
  const pct = budget > 0 ? Math.min(100, Math.round((usage.spentUsd / budget) * 100)) : 100;
  const full = usage.spentUsd >= budget;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Bu ayın kullanımı</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-2 text-sm">
        <div className="flex items-baseline justify-between gap-2">
          <span className="font-display text-xl font-bold tabular-nums">{usd(usage.spentUsd)}</span>
          <span className="text-muted tabular-nums">
            / {usd(budget)} · {usage.month}
          </span>
        </div>
        <div
          className="h-2 overflow-hidden rounded-full bg-surface-2"
          role="progressbar"
          aria-label="Aylık bütçe kullanımı"
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div
            className={cn(
              "h-full rounded-full",
              full ? "bg-danger" : pct >= 80 ? "bg-warning" : "bg-success",
            )}
            style={{ width: `${pct}%` }}
          />
        </div>
        {full && (
          <p role="status" className="text-danger">
            Bütçe doldu: ay sonuna kadar yeni metin üretilmez; kısa anlatım ve sistem haberleri
            sürer.
          </p>
        )}
        <p className="text-muted">
          {usage.requests} istek
          {usage.lastRunAt &&
            ` · son üretim ${new Date(usage.lastRunAt).toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" })}`}
        </p>
        {usage.lastError && (
          <p role="alert" className="rounded-md bg-danger/10 p-2 text-danger">
            Son hata: {usage.lastError}
          </p>
        )}
        <ul aria-label="API anahtarları" className="flex flex-wrap gap-2">
          {AI_PROVIDERS.map((p) => (
            <li key={p}>
              <Badge variant={state.keys[p] ? "outline" : "warning"}>
                <KeyRound className="size-3" aria-hidden /> {AI_PROVIDER_LABELS[p]}:{" "}
                {state.keys[p] ? "anahtar tanımlı" : "anahtar yok"}
              </Badge>
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted">
          Anahtarlar güvenlik için yalnızca sunucuda tutulur ve buradan girilmez.
        </p>
      </CardContent>
    </Card>
  );
}

function CommentatorForm({ state }: { state: CommentatorState }) {
  const [form, setForm] = useState<CommentatorSettings>(state.settings);
  const [budgetText, setBudgetText] = useState(String(state.settings.monthlyBudgetUsd));
  const [confirming, setConfirming] = useState(false);
  const set = <K extends keyof CommentatorSettings>(k: K, v: CommentatorSettings[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  const budget = Number(budgetText.replace(",", "."));
  const next = { ...form, monthlyBudgetUsd: Number.isFinite(budget) ? budget : -1 };
  const valid = CommentatorSettingsSchema.safeParse(next).success;
  const dirty = JSON.stringify(next) !== JSON.stringify(state.settings);
  const keyMissing = next.enabled && !state.keys[next.provider];

  return (
    <div className="flex flex-col gap-4">
      <Usage state={state} />
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Sparkles className="size-5 text-muted" aria-hidden /> Spiker ayarları
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4 text-sm">
          <label className="flex min-h-11 items-center gap-3">
            <input
              type="checkbox"
              className="size-5"
              checked={form.enabled}
              onChange={(e) => set("enabled", e.target.checked)}
            />
            <span>
              Spiker açık
              <span className="block text-xs text-muted">
                Kapalıyken maçta kısa anlatım, akışta yalnızca sistem haberleri olur.
              </span>
            </span>
          </label>

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 font-medium">Sağlayıcı</legend>
            <div className="grid grid-cols-2 gap-2">
              {AI_PROVIDERS.map((p) => (
                <label
                  key={p}
                  className={cn(
                    "flex min-h-11 cursor-pointer items-center gap-2 rounded-md border px-3",
                    form.provider === p ? "border-home bg-home/10" : "border-border",
                  )}
                >
                  <input
                    type="radio"
                    name="provider"
                    checked={form.provider === p}
                    onChange={() => set("provider", p)}
                  />
                  {AI_PROVIDER_LABELS[p]}
                </label>
              ))}
            </div>
            {keyMissing && (
              <p className="text-xs text-warning">
                Bu sağlayıcının anahtarı sunucuda yok; spiker açıkken kaydedilemez.
              </p>
            )}
          </fieldset>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1">
              Rutin model
              <input
                className={cn(fieldClass, "font-mono")}
                value={form.routineModel}
                maxLength={100}
                onChange={(e) => set("routineModel", e.target.value)}
              />
              <span className="text-xs text-muted">Maç anlatımı ve kısa haberler (ucuz).</span>
            </label>
            <label className="flex flex-col gap-1">
              Öne çıkan içerik modeli
              <input
                className={cn(fieldClass, "font-mono")}
                value={form.featuredModel}
                maxLength={100}
                onChange={(e) => set("featuredModel", e.target.value)}
              />
              <span className="text-xs text-muted">
                Manşet, röportaj, haftanın golü (kaliteli).
              </span>
            </label>
          </div>

          <label className="flex flex-col gap-1">
            Spiker adı
            <input
              className={fieldClass}
              value={form.persona.name}
              maxLength={40}
              onChange={(e) => set("persona", { ...form.persona, name: e.target.value })}
            />
          </label>
          <label className="flex flex-col gap-1">
            Karakter
            <textarea
              className={cn(fieldClass, "min-h-24")}
              value={form.persona.style}
              maxLength={500}
              onChange={(e) => set("persona", { ...form.persona, style: e.target.value })}
            />
            <span className="text-xs text-muted">
              Dil modeline verilen kısa tarif. Gizli oyuncu değerleri modele hiç gönderilmez.
            </span>
          </label>

          <fieldset className="flex flex-col gap-1">
            <legend className="mb-1 font-medium">Üretilecekler</legend>
            {COMMENTATOR_FEATURES.map((f) => (
              <label key={f} className="flex min-h-11 items-center gap-3">
                <input
                  type="checkbox"
                  className="size-5"
                  checked={form.features[f]}
                  onChange={(e) => set("features", { ...form.features, [f]: e.target.checked })}
                />
                {COMMENTATOR_FEATURE_LABELS[f]}
              </label>
            ))}
          </fieldset>

          <label className="flex flex-col gap-1">
            Aylık bütçe (USD)
            <input
              className={cn(fieldClass, "tabular-nums")}
              inputMode="decimal"
              value={budgetText}
              onChange={(e) => setBudgetText(e.target.value)}
            />
            <span className="text-xs text-muted">Dolunca ay sonuna kadar üretim durur.</span>
          </label>

          <Button
            className="h-11"
            disabled={!dirty || !valid || keyMissing}
            onClick={() => setConfirming(true)}
          >
            Kaydet
          </Button>
          {!valid && dirty && (
            <p className="text-xs text-danger">Boş alan ya da geçersiz bütçe var.</p>
          )}
        </CardContent>
      </Card>
      {confirming && <ConfirmSheet settings={next} onClose={() => setConfirming(false)} />}
    </div>
  );
}

function ConfirmSheet({
  settings,
  onClose,
}: {
  settings: CommentatorSettings;
  onClose: () => void;
}) {
  const update = useUpdateCommentator();
  const [reason, setReason] = useState("");
  return (
    <ActionSheet
      title="Spiker ayarlarını kaydet"
      submitLabel="Kaydet"
      submitting={update.isPending}
      canSubmit={reason.trim().length >= ADMIN_REASON_MIN}
      error={adminErrorMessage(update.error)}
      onSubmit={() => update.mutate({ settings, reason: reason.trim() }, { onSuccess: onClose })}
      onClose={onClose}
    >
      <label className="flex flex-col gap-1 text-sm">
        Gerekçe (zorunlu)
        <textarea
          className={cn(fieldClass, "min-h-20")}
          value={reason}
          maxLength={ADMIN_REASON_MAX}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Ör. aylık bütçeyi artırdık"
        />
        <span className="text-xs text-muted">
          En az {ADMIN_REASON_MIN} karakter; önceki ve yeni değerle herkese açık kayda yazılır.
        </span>
      </label>
    </ActionSheet>
  );
}
