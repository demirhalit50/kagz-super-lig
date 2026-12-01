import {
  POSITION_LABELS,
  type NextOpponent,
  type Position,
  type TacticOptions,
} from "@kagz/shared";
import { cn } from "@/lib/utils";
import type { OptionKey } from "./lineup-editor";

/**
 * Ayrıntılı talimatlar (GAME_DESIGN › Taktik ve maç motoru › Ayrıntılı talimatlar). Her seçeneğin
 * altında seçili değerin güçlü yanı ve bedeli yazar; ilk değer varsayılandır (talimat yok).
 */
type Choice<K extends OptionKey> = { value: TacticOptions[K]; label: string; hint: string };
type OptionDef<K extends OptionKey = OptionKey> = { key: K; label: string; choices: Choice<K>[] };

const def = <K extends OptionKey>(key: K, label: string, choices: Choice<K>[]): OptionDef<K> => ({
  key,
  label,
  choices,
});

export const TACTIC_OPTIONS = [
  def("transition", "Top kazanınca", [
    {
      value: "balanced",
      label: "Dengeli",
      hint: "Duruma göre: bazen hızlı çıkar, bazen topu tutar.",
    },
    {
      value: "direct",
      label: "Hemen ileri",
      hint: "Hücumcu ve yüksek hat oynayan rakibe karşı kontra. Bedeli: top kaybı artar.",
    },
    {
      value: "hold",
      label: "Topu tut",
      hint: "Pres yapmayan rakibe karşı topa sahip olursun, kondisyon korunur. Bedeli: yoğun preste kendi yarı sahanda top kaybedersin, kontra fırsatı kaçar.",
    },
  ]),
  def("onLoss", "Top kaybedince", [
    {
      value: "balanced",
      label: "Dengeli",
      hint: "Duruma göre: bazen basar, bazen yerine döner.",
    },
    {
      value: "press",
      label: "Hemen bas",
      hint: "Tekniği zayıf rakipten topu hızla geri kazanırsın. Bedeli: kondisyon erir; pres kırılırsa arkada açık kalırsın.",
    },
    {
      value: "regroup",
      label: "Yerine dön",
      hint: "Oyuncular topu kaybedince hemen savunma düzenine döner.",
    },
  ]),
  def("marking", "Markaj", [
    { value: "zone", label: "Alan", hint: "Her oyuncu kendi bölgesini savunur." },
    {
      value: "man",
      label: "Adam adama",
      hint: "Tekniği zayıf rakipten daha çok top kazanırsın. Bedeli: dribling ve hızı iyi oyuncu adamını geçince arkada boşluk kalır, kondisyon çabuk düşer.",
    },
  ]),
  def("offsideTrap", "Ofsayt tuzağı", [
    { value: false, label: "Kapalı", hint: "Savunma ofsayt için çizgiyi öne çekmez." },
    {
      value: true,
      label: "Açık",
      hint: "Hızlı forvete atılan ara pası keser; yüksek savunma hattıyla daha etkili. Bedeli: savunmacıların pozisyon alması düşükse tuzak bozulur.",
    },
  ]),
  def("attackSide", "Hücum yönü", [
    { value: "mixed", label: "Karışık", hint: "Ataklar sahanın her yerinden gelir." },
    {
      value: "left",
      label: "Sol",
      hint: "Ataklar çoğunlukla soldan gelir; rakibin o taraftaki savunmacısı zayıfsa avantaj. Bedeli: oyun tahmin edilebilir olur.",
    },
    {
      value: "center",
      label: "Merkez",
      hint: "Ataklar çoğunlukla ortadan gelir; rakibin stoperleri zayıfsa avantaj. Bedeli: oyun tahmin edilebilir olur.",
    },
    {
      value: "right",
      label: "Sağ",
      hint: "Ataklar çoğunlukla sağdan gelir; rakibin o taraftaki savunmacısı zayıfsa avantaj. Bedeli: oyun tahmin edilebilir olur.",
    },
  ]),
  def("finalThird", "Son bölge", [
    {
      value: "mixed",
      label: "Karışık",
      hint: "Ataklar duruma göre orta, pas ya da çalımla biter.",
    },
    {
      value: "cross",
      label: "Orta aç",
      hint: "Hava hakimiyeti olan forvetle etkili. Bedeli: uzun stoperlere çarpar.",
    },
    {
      value: "throughBall",
      label: "Araya pas",
      hint: "Yüksek hat oynayan rakibe karşı etkili. Bedeli: derin blokta kaybolur.",
    },
    {
      value: "workIntoBox",
      label: "Ceza sahasına gir",
      hint: "Top yerden, paslaşarak ceza sahasına kadar taşınır.",
    },
  ]),
  def("buildUp", "Oyun kurulumu", [
    { value: "mixed", label: "Karışık", hint: "Kaleci duruma göre kısa ya da uzun oynar." },
    {
      value: "short",
      label: "Kısa",
      hint: "Pres yapmayan rakibe karşı topla rahat çıkarsın. Bedeli: yoğun preste kaleci ve stoperler hata yapar.",
    },
    {
      value: "long",
      label: "Uzun",
      hint: "Presi atlar; uzun boylu, kafası iyi forvetle işe yarar. Bedeli: top kaybı artar, hava toplarında güçlü stoperlere karşı etkisiz.",
    },
  ]),
  def("aggression", "Sertlik", [
    {
      value: "careful",
      label: "Dikkatli",
      hint: "Kartı olan oyuncular kart görmez. Bedeli: daha az top kazanırsın.",
    },
    { value: "normal", label: "Normal", hint: "Olağan müdahaleler." },
    {
      value: "hard",
      label: "Sert",
      hint: "Daha çok top kazanır, teknik rakibi yıldırırsın. Bedeli: daha çok faul, kart ve penaltı.",
    },
  ]),
] as const satisfies readonly OptionDef[];

function OptionGroup<K extends OptionKey>({
  id,
  option,
  value,
  onChange,
}: {
  id: string;
  option: OptionDef<K>;
  value: TacticOptions[K];
  onChange: (v: TacticOptions[K]) => void;
}) {
  const selected = option.choices.find((c) => c.value === value) ?? option.choices[0]!;
  return (
    <div className="flex flex-col gap-1.5 border-b border-border/50 pb-3 last:border-0">
      <span id={id} className="text-sm font-medium">
        {option.label}
      </span>
      <div
        role="radiogroup"
        aria-labelledby={id}
        className={cn(
          "grid gap-1",
          option.choices.length === 4
            ? "grid-cols-4"
            : option.choices.length === 3
              ? "grid-cols-3"
              : "grid-cols-2",
        )}
      >
        {option.choices.map((c) => (
          <button
            key={String(c.value)}
            type="button"
            role="radio"
            aria-checked={value === c.value}
            aria-label={`${option.label}: ${c.label}`}
            onClick={() => onChange(c.value)}
            className={cn(
              "min-h-11 rounded-md border px-1 text-sm font-medium",
              value === c.value
                ? "border-home bg-home/15 text-home"
                : "border-border hover:bg-surface-2",
            )}
          >
            {c.label}
          </button>
        ))}
      </div>
      <p className="text-xs text-muted">{selected.hint}</p>
    </div>
  );
}

/** Altı ayrıntılı talimat (asıl taktikte ve senaryolarda aynı bileşen). */
export function TacticOptionsSet({
  prefix,
  values,
  onChange,
}: {
  prefix: string;
  values: TacticOptions;
  onChange: <K extends OptionKey>(key: K, v: TacticOptions[K]) => void;
}) {
  return (
    <div className="flex flex-col gap-3">
      {TACTIC_OPTIONS.map((o) => (
        <OptionGroup
          key={o.key}
          id={`${prefix}-opt-${o.key}`}
          option={o as OptionDef}
          value={values[o.key]}
          onChange={(v) => onChange(o.key, v)}
        />
      ))}
    </div>
  );
}

/**
 * Yakın markaj: rakibin maç öncesi görünen ilk 11'inden bir oyuncu. Takip edeni motor seçer.
 * Kayıtlı oyuncu artık rakip ilk 11'inde değilse seçim korunur ama etkisiz olduğu yazılır.
 */
export function TightMarkingPicker({
  opponent,
  value,
  onChange,
}: {
  opponent: NextOpponent | null | undefined;
  value: string | undefined;
  onChange: (playerId: string | undefined) => void;
}) {
  const starters = opponent?.lineup?.starters ?? [];
  const missing = value !== undefined && !starters.some((s) => s.playerId === value);
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor="tight-marking" className="text-sm font-medium">
        Yakın markaj
      </label>
      <select
        id="tight-marking"
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value || undefined)}
        disabled={starters.length === 0 && !value}
        className="min-h-11 rounded-md border border-border bg-surface px-2 text-sm"
      >
        <option value="">Yok</option>
        {starters.map((s) => (
          <option key={s.playerId} value={s.playerId}>
            {s.shirtNumber !== null ? `${s.shirtNumber} · ` : ""}
            {s.name} ({POSITION_LABELS[s.position as Position] ?? s.position})
          </option>
        ))}
        {missing && <option value={value}>Seçili oyuncu (rakip ilk 11'inde değil)</option>}
      </select>
      <p className="text-xs text-muted">
        {starters.length === 0
          ? "Rakibin ilk 11'i henüz görünmüyor; görününce buradan seçebilirsin."
          : missing
            ? "Seçtiğin oyuncu rakibin şu anki ilk 11'inde yok; maçta oynamazsa talimatın etkisi olmaz."
            : "Seçtiğin rakip oyuncunun topla buluşması ve başarısı azalır. Bedeli: onu takip eden oyuncunun kondisyonu düşer, kendi bölgesi boşalır. Takip edeni maç motoru seçer."}
      </p>
    </div>
  );
}
