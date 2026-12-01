import {
  DIVISION_LABELS,
  DIVISIONS,
  divisionMapProblem,
  type Division,
  type DivisionMap,
} from "@kagz/shared";
import { useEffect } from "react";
import { useClubs, useSeasonPlan } from "@/hooks/queries";
import { cn } from "@/lib/utils";

/**
 * Yeni sezon formunda lig yapısı (GAME_DESIGN › Lig yapısı): tek lig ya da iki lig. İki ligde
 * her kulüp bir lige atanır; öneri sunucudan gelir (düşme-çıkma ya da geçen sezonun tablosu),
 * admin istediğini değiştirir. Lig büyüklüğü serbest; her ligde en az 2 kulüp.
 */
export function SeasonDivisions({
  two,
  onTwoChange,
  value,
  onChange,
}: {
  two: boolean;
  onTwoChange: (two: boolean) => void;
  value: DivisionMap | null;
  onChange: (m: DivisionMap) => void;
}) {
  const plan = useSeasonPlan(two);
  const clubs = useClubs();

  // Öneri gelince bir kez doldurulur.
  useEffect(() => {
    if (two && !value && plan.data) onChange(plan.data.suggested);
  }, [two, value, plan.data, onChange]);

  const ids = Object.keys(plan.data?.suggested ?? {});
  const name = (id: string) => clubs.data?.find((c) => c.id === id)?.name ?? id;
  const count = (d: Division) => ids.filter((id) => value?.[id] === d).length;
  const problem = two && value ? divisionMapProblem(value, ids) : null;

  return (
    <fieldset className="flex flex-col gap-2 text-sm">
      <legend className="mb-1">Lig yapısı</legend>
      <div className="grid grid-cols-2 gap-1 rounded-lg border border-border p-1">
        {[false, true].map((t) => (
          <button
            key={String(t)}
            type="button"
            aria-pressed={two === t}
            onClick={() => onTwoChange(t)}
            className={cn(
              "min-h-11 rounded-md font-medium",
              two === t ? "bg-home/15 text-home" : "text-muted",
            )}
          >
            {t ? "İki lig" : "Tek lig"}
          </button>
        ))}
      </div>
      {two && (
        <>
          {plan.isLoading && <p className="text-muted">Öneri yükleniyor…</p>}
          {plan.data && (
            <p className="text-xs text-muted">
              {plan.data.basis === "moves"
                ? "Öneri: bu sezonun düşme-çıkma sonucu (play-off oynanmadıysa Süper Lig takımı kalır)."
                : "Öneri: bu sezonun puan tablosu, üst yarı Süper Lig'e."}{" "}
              Lige yeni giren kulüpler 1. Lig&apos;e önerilir.
            </p>
          )}
          {value && (
            <>
              <p className="font-medium">
                {DIVISIONS.map((d) => `${DIVISION_LABELS[d]}: ${count(d)}`).join(" · ")}
              </p>
              <ul className="flex flex-col gap-1">
                {ids.map((id) => (
                  <li key={id} className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate">{name(id)}</span>
                    <div
                      role="group"
                      aria-label={`${name(id)} ligi`}
                      className="grid shrink-0 grid-cols-2 gap-1"
                    >
                      {DIVISIONS.map((d) => (
                        <button
                          key={d}
                          type="button"
                          aria-pressed={value[id] === d}
                          onClick={() => onChange({ ...value, [id]: d })}
                          className={cn(
                            "min-h-11 rounded-md border px-2 text-xs",
                            value[id] === d
                              ? "border-home bg-home/15 text-home"
                              : "border-border text-muted",
                          )}
                        >
                          {DIVISION_LABELS[d]}
                        </button>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
          {problem && (
            <p role="alert" className="text-danger">
              {problem}
            </p>
          )}
        </>
      )}
    </fieldset>
  );
}

/** Formun gönderilebilir olup olmadığı (iki lig seçiliyse dağılım geçerli olmalı). */
export function seasonDivisionsReady(two: boolean, value: DivisionMap | null): boolean {
  if (!two) return true;
  if (!value) return false;
  return divisionMapProblem(value, Object.keys(value)) === null;
}
