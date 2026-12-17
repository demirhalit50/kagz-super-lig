import {
  CONDITION_WARNING_BELOW,
  DAY_FORM_EFFECTS,
  DAY_FORM_LEVELS,
  MORALE_LEVELS,
  formLabel,
  playerMoraleLabel,
} from "@kagz/shared";
import { HowItWorks } from "@/components/HowItWorks";
import { ConditionMeter, FormMark, MoraleMark } from "./PlayerStatus";

/**
 * Listelerdeki form oku, moral yüzü ve kondisyon çubuğunun açıklaması (arayüz incelemesi,
 * madde 17): simgelerin anlamı yalnızca oyuncuya dokununca yazıyordu. Kadro ve taktik ekranında
 * tek satır olarak durur, dokununca açılır.
 */
export function StatusLegend({ className }: { className?: string }) {
  return (
    <HowItWorks title="Form, moral ve kondisyon simgeleri" className={className}>
      <p>
        <strong className="font-semibold text-foreground">Günün formu</strong> her maç için ayrı
        belirlenir ve o maçta bütün özellikleri etkiler:
      </p>
      <ul aria-label="Form simgeleri" className="grid grid-cols-2 gap-x-3 gap-y-1">
        {DAY_FORM_LEVELS.map((f) => (
          <li key={f} className="flex items-baseline gap-1.5">
            <FormMark form={f} className="w-7 shrink-0 text-center" />
            <span className="text-foreground">{formLabel(f)}</span>
            <span className="tabular-nums">({DAY_FORM_EFFECTS[String(f)]})</span>
          </li>
        ))}
      </ul>
      <p>
        <strong className="font-semibold text-foreground">Moral</strong> son maçın sonucuna,
        oyuncunun oynayıp oynamadığına ve sözleşmesine göre değişir; yüksek moral özellikleri biraz
        artırır, düşük moral azaltır:
      </p>
      <ul aria-label="Moral simgeleri" className="grid grid-cols-2 gap-x-3 gap-y-1">
        {MORALE_LEVELS.map((m) => (
          <li key={m} className="flex items-center gap-1.5">
            <MoraleMark level={m} className="w-7 justify-center" />
            <span className="text-foreground">{playerMoraleLabel(m)}</span>
          </li>
        ))}
      </ul>
      <p className="flex flex-wrap items-center gap-x-1.5">
        <strong className="font-semibold text-foreground">Kondisyon</strong>
        <ConditionMeter value={CONDITION_WARNING_BELOW - 7} />
        maça giriş yüzdesidir; %{CONDITION_WARNING_BELOW} altı sarı görünür, oyuncu maçta erken
        yorulur.
      </p>
      <p>Bir oyuncuya dokununca üçünün de o oyuncudaki etkisi yazar.</p>
    </HowItWorks>
  );
}
