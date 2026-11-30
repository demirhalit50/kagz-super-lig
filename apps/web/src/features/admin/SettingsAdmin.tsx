import type { Setting } from "@kagz/shared";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useAdminSettings, useUpdateSetting } from "@/hooks/queries";
import { ErrorBox, LoadingList } from "@/pages/common";
import { ActionSheet, fieldClass } from "./ActionSheet";
import { adminErrorMessage } from "./admin-errors";

/**
 * Denge ayarlarını düzenleme (`settings` tablosu). Değerin türü mevcut değerden çıkarılır
 * (sayı, metin, açık/kapalı; diğerleri JSON). Sunucu her ayarı kendi şemasıyla doğrular.
 */
export function SettingsAdmin() {
  const settings = useAdminSettings(true);
  const [editing, setEditing] = useState<Setting | null>(null);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Denge ayarları</CardTitle>
      </CardHeader>
      <CardContent>
        {settings.isLoading ? (
          <LoadingList rows={3} />
        ) : settings.error ? (
          <ErrorBox error={settings.error} />
        ) : (
          <ul className="flex flex-col text-sm">
            {settings.data?.map((s) => (
              <li
                key={s.key}
                className="flex flex-wrap items-center gap-2 border-b border-border/50 py-2 last:border-0"
              >
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{s.description ?? s.key}</p>
                  <code className="text-xs break-all text-muted">{s.key}</code>
                </div>
                <span className="font-mono text-xs">{display(s.value)}</span>
                {s.isDefault && <Badge variant="outline">varsayılan</Badge>}
                <Button variant="outline" onClick={() => setEditing(s)}>
                  Değiştir
                </Button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
      {editing && <EditSettingSheet setting={editing} onClose={() => setEditing(null)} />}
    </Card>
  );
}

const display = (v: unknown) =>
  typeof v === "boolean" ? (v ? "açık" : "kapalı") : typeof v === "string" ? v : JSON.stringify(v);

/** Girdi metnini ayarın türüne çevirir; geçersizse `undefined`. */
export function parseSettingInput(current: unknown, text: string): unknown {
  if (typeof current === "number") {
    const n = Number(text.replace(",", "."));
    return text.trim() !== "" && Number.isFinite(n) ? n : undefined;
  }
  if (typeof current === "string") return text;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

function EditSettingSheet({ setting, onClose }: { setting: Setting; onClose: () => void }) {
  const update = useUpdateSetting();
  const isBool = typeof setting.value === "boolean";
  const [text, setText] = useState(
    typeof setting.value === "string" ? setting.value : JSON.stringify(setting.value),
  );
  const [bool, setBool] = useState(setting.value === true);
  const value = isBool ? bool : parseSettingInput(setting.value, text);
  const changed = value !== undefined && JSON.stringify(value) !== JSON.stringify(setting.value);

  return (
    <ActionSheet
      title="Ayarı değiştir"
      submitLabel="Kaydet"
      submitting={update.isPending}
      canSubmit={changed}
      error={adminErrorMessage(update.error)}
      onSubmit={() => update.mutate({ key: setting.key, value }, { onSuccess: onClose })}
      onClose={onClose}
    >
      <div>
        <p className="text-sm font-medium">{setting.description ?? setting.key}</p>
        <code className="text-xs text-muted">{setting.key}</code>
      </div>
      <p className="text-sm">
        Şu an: <span className="font-mono">{display(setting.value)}</span>
      </p>
      {isBool ? (
        <label className="flex min-h-11 items-center gap-3 text-sm">
          <input
            type="checkbox"
            className="size-5"
            checked={bool}
            onChange={(e) => setBool(e.target.checked)}
          />
          Açık
        </label>
      ) : (
        <label className="flex flex-col gap-1 text-sm">
          Yeni değer
          {typeof setting.value === "object" && setting.value !== null ? (
            <textarea
              className={`${fieldClass} min-h-24 font-mono`}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          ) : (
            <input
              className={fieldClass}
              inputMode={typeof setting.value === "number" ? "decimal" : undefined}
              value={text}
              onChange={(e) => setText(e.target.value)}
              aria-invalid={value === undefined}
            />
          )}
        </label>
      )}
    </ActionSheet>
  );
}
