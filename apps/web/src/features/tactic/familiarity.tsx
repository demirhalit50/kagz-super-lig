import type { Formation, FormationFamiliarity, TacticFamiliarity } from "@kagz/shared";
import { cn } from "@/lib/utils";

/**
 * Taktik uyumu (GAME_DESIGN › Taktik uyumu): takımın her formasyonu benimseme oranı. Sunucu
 * `getTactic.familiarity` ile sıradaki maça göre hesaplar; bu dosya yalnızca gösterir.
 */
export type FamiliarityMap = ReadonlyMap<Formation, FormationFamiliarity>;

export function familiarityMap(familiarity: TacticFamiliarity | null | undefined): FamiliarityMap {
  return new Map((familiarity?.formations ?? []).map((f) => [f.formation, f]));
}

/** Verim kaybı yüzde olarak ("%3,6"). */
export function lossText(loss: number): string {
  return `%${(loss * 100).toLocaleString("tr-TR", { maximumFractionDigits: 1 })}`;
}

/** Seçili formasyonun benimseme açıklaması (tek cümle). */
export function familiarityText(f: FormationFamiliarity): string {
  if (f.matchesLeft === 0) return "Takım bu formasyona alışkın; verim kaybı yok.";
  return `Bu maçta verim ${lossText(f.loss)} düşer; bu formasyonla ${f.matchesLeft} maç daha oynarsan takım tam alışır.`;
}

/** Benimseme çubuğunun rengi: tam alışkın, yarı yolda, yeni. */
function barClass(percent: number): string {
  if (percent >= 100) return "bg-success";
  if (percent >= 50) return "bg-warning";
  return "bg-danger";
}

/** Dizilim sekmesinde seçili formasyonun benimseme oranı: yüzde, çubuk ve kısa açıklama. */
export function FormationFamiliarityNote({
  familiarity,
  formation,
}: {
  familiarity: TacticFamiliarity | null | undefined;
  formation: Formation;
}) {
  const f = familiarity?.formations.find((x) => x.formation === formation);
  if (!familiarity || !f) return null;
  const label = `Takımın ${formation} benimseme oranı`;
  return (
    <section aria-label="Taktik uyumu" className="rounded-lg border border-border bg-surface p-3">
      <div className="flex items-center justify-between gap-3 text-sm">
        <span className="font-medium">Benimseme oranı</span>
        <span className="font-semibold tabular-nums">%{f.percent}</span>
      </div>
      <div
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={f.percent}
        aria-valuetext={`%${f.percent}`}
        className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-2"
      >
        <div
          className={cn("h-full rounded-full", barClass(f.percent))}
          style={{ width: `${f.percent}%` }}
        />
      </div>
      <p className="mt-1.5 text-xs text-muted">
        {familiarityText(f)} Yeni formasyona {familiarity.matchesNeeded} maçta alışılır (antrenörün
        taktik bilgisine göre).
      </p>
    </section>
  );
}
