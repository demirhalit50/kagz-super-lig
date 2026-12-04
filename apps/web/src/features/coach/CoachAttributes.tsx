import {
  COACH_ATTRIBUTE_EFFECTS,
  COACH_ATTRIBUTE_LABELS,
  COACH_ATTRIBUTES,
  coachProfile,
  type CoachAttributes as Attrs,
} from "@kagz/shared";
import { cn } from "@/lib/utils";
import { ATTRIBUTE_DISPLAY_MAX, displayAttribute } from "@/lib/attribute-scale";

/** Hocanın ortalama puanı, 100 üzerinden (kartlarda büyük sayı). */
export const coachAverage = (a: Attrs) =>
  displayAttribute(COACH_ATTRIBUTES.reduce((s, k) => s + a[k], 0) / COACH_ATTRIBUTES.length);

/** "Güçlü: A, B · Zayıf: C" kısa özeti. */
export function coachSummary(a: Attrs) {
  const p = coachProfile(a);
  return `Güçlü: ${p.strengths.map((k) => COACH_ATTRIBUTE_LABELS[k]).join(", ")} · Zayıf: ${COACH_ATTRIBUTE_LABELS[p.weakness]}`;
}

/** 6 özellik, her birinin neyi etkilediği ve güçlü / zayıf işareti (renk tek başına bilgi taşımaz). */
export function CoachAttributes({ attributes: a }: { attributes: Attrs }) {
  const { strengths, weakness } = coachProfile(a);
  return (
    <ul className="flex flex-col gap-3" aria-label="Hoca özellikleri">
      {COACH_ATTRIBUTES.map((k) => {
        const tag = strengths.includes(k) ? "Güçlü" : k === weakness ? "Zayıf" : null;
        return (
          <li key={k} className="flex flex-col gap-1">
            <span className="flex items-baseline justify-between gap-2 text-sm">
              <span className="font-medium">
                {COACH_ATTRIBUTE_LABELS[k]}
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
              aria-label={COACH_ATTRIBUTE_LABELS[k]}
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
            <span className="text-xs text-muted">{COACH_ATTRIBUTE_EFFECTS[k]}</span>
          </li>
        );
      })}
    </ul>
  );
}
