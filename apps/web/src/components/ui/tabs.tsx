import type { ReactNode } from "react";
import { useSearchParams } from "react-router";
import { cn } from "@/lib/utils";

/**
 * Sayfayı bölümlere ayıran sekme şeridi (arayüz incelemesi, madde 19: çok uzun sayfalar). Kara
 * market ve iddiadaki şeritle aynı görünüm; düğmeler 44 px.
 */
export function SegmentedTabs<T extends string>({
  label,
  tabs,
  value,
  onChange,
  className,
}: {
  /** Ekran okuyucu için şeridin adı (ör. "Kulüp bölümleri"). */
  label: string;
  tabs: readonly { key: T; label: ReactNode }[];
  value: T;
  onChange: (key: T) => void;
  className?: string;
}) {
  return (
    <div
      role="tablist"
      aria-label={label}
      className={cn("flex gap-1 rounded-lg bg-surface-2 p-1", className)}
    >
      {tabs.map((t) => (
        <button
          key={t.key}
          type="button"
          role="tab"
          aria-selected={value === t.key}
          onClick={() => onChange(t.key)}
          className={cn(
            "min-h-11 min-w-0 flex-1 rounded-md px-2 text-sm font-medium",
            value === t.key ? "bg-background shadow-sm" : "text-muted hover:text-foreground",
          )}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

/**
 * Seçili sekmeyi adreste tutar (`?bolum=kulup`): geri tuşu ve paylaşılan bağlantı aynı sekmeyi
 * açar. İlk sekme varsayılandır ve adreste yazmaz. Sekme değişimi geçmişe yeni kayıt eklemez.
 */
export function useTabParam<T extends string>(
  name: string,
  keys: readonly T[],
): [T, (key: T) => void] {
  const [params, setParams] = useSearchParams();
  const raw = params.get(name);
  const first = keys[0]!;
  const tab = keys.find((k) => k === raw) ?? first;
  const setTab = (key: T) => {
    const next = new URLSearchParams(params);
    if (key === first) next.delete(name);
    else next.set(name, key);
    setParams(next, { replace: true });
  };
  return [tab, setTab];
}
