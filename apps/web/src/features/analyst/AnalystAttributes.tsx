import {
  ANALYST_ATTRIBUTE_EFFECTS,
  ANALYST_ATTRIBUTE_LABELS,
  ANALYST_ATTRIBUTES,
  analystProfile,
  type AnalystAttributes as Attrs,
} from "@kagz/shared";
import { ATTRIBUTE_DISPLAY_MAX, displayAttribute } from "@/lib/attribute-scale";
import { cn } from "@/lib/utils";

/** Analistin ortalama puanı, 100 üzerinden. */
export const analystAverage = (a: Attrs) =>
  displayAttribute(ANALYST_ATTRIBUTES.reduce((s, k) => s + a[k], 0) / ANALYST_ATTRIBUTES.length);

/** "Güçlü: A · Zayıf: B" kısa özeti. */
export function analystSummary(a: Attrs) {
  const p = analystProfile(a);
  return `Güçlü: ${ANALYST_ATTRIBUTE_LABELS[p.strength]} · Zayıf: ${ANALYST_ATTRIBUTE_LABELS[p.weakness]}`;
}

/** 3 özellik, neyi etkilediği ve güçlü / zayıf işareti. */
export function AnalystAttributes({ attributes: a }: { attributes: Attrs }) {
  const { strength, weakness } = analystProfile(a);
  return (
    <ul className="flex flex-col gap-3" aria-label="Analist özellikleri">
      {ANALYST_ATTRIBUTES.map((k) => {
        const tag = k === strength ? "Güçlü" : k === weakness ? "Zayıf" : null;
        return (
          <li key={k} className="flex flex-col gap-1">
            <span className="flex items-baseline justify-between gap-2 text-sm">
              <span className="font-medium">
                {ANALYST_ATTRIBUTE_LABELS[k]}
                {tag && (
                  <span
                    className={cn(
                      "ml-2 rounded px-1.5 py-0.5 text-[11px] font-semibold",
                      tag === "Güçlü" ? "bg-success/15 text-success" : "bg-danger/15 text-danger",
                    )}
                  >
                    {tag}
                  </span>
                )}
              </span>
              <span className="font-semibold tabular-nums">{displayAttribute(a[k])}</span>
            </span>
            <div
              role="meter"
              aria-label={ANALYST_ATTRIBUTE_LABELS[k]}
              aria-valuemin={0}
              aria-valuemax={ATTRIBUTE_DISPLAY_MAX}
              aria-valuenow={displayAttribute(a[k])}
              className="h-1.5 overflow-hidden rounded-full bg-surface-2"
            >
              <div
                className="h-full rounded-full bg-home"
                style={{ width: `${(a[k] / 20) * 100}%` }}
              />
            </div>
            <span className="text-xs text-muted">{ANALYST_ATTRIBUTE_EFFECTS[k]}</span>
          </li>
        );
      })}
    </ul>
  );
}
