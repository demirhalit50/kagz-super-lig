import type { NextOpponent, PlayerPublic, TeamInstructions } from "@kagz/shared";
import { cn } from "@/lib/utils";
import {
  advancedCount,
  effectiveOptions,
  setInstruction,
  setOption,
  setScenarioInstruction,
  setScenarioOption,
  setTightMarking,
  toggleScenario,
  type InstructionKey,
  type LineupDraft,
  type ScenarioKey,
} from "./lineup-editor";
import { SubstitutionsEditor } from "./SubstitutionsEditor";
import { TacticOptionsSet, TightMarkingPicker } from "./TacticOptionsEditor";

/**
 * Talimat ölçeği 1–5 (3 = dengeli). Uç etiketleri shared'daki tanımdan; ipuçları
 * GAME_DESIGN > "Taktiklerin birbirini kesmesi" tablosundan.
 */
export const INSTRUCTIONS: {
  key: InstructionKey;
  label: string;
  low: string;
  high: string;
  hint?: string;
}[] = [
  {
    key: "mentality",
    label: "Oyun anlayışı",
    low: "Defansif",
    high: "Hücumcu",
    hint: "Derin blok ve kontra, hücumcu ve yüksek hat oynayan rakibe karşı etkili.",
  },
  {
    key: "pressing",
    label: "Pres yoğunluğu",
    low: "Düşük",
    high: "Çok yoğun",
    hint: "Yoğun pres kısa pasla çıkan rakibi zorlar ama kondisyonu çabuk bitirir.",
  },
  {
    key: "defensiveLine",
    label: "Savunma hattı",
    low: "Derin",
    high: "Yüksek",
    hint: "Yüksek hat rakibi kendi yarı sahasına hapseder; hızlı forvete ve uzun topa karşı risklidir.",
  },
  { key: "tempo", label: "Tempo", low: "Yavaş", high: "Hızlı" },
  {
    key: "width",
    label: "Oyun genişliği",
    low: "Dar",
    high: "Geniş",
    hint: "Geniş oyun ve orta, kafa vuruşu iyi forvetle dar savunan rakibe karşı etkili.",
  },
  { key: "passingStyle", label: "Pas stili", low: "Kısa", high: "Uzun" },
];

function Scale({
  id,
  label,
  low,
  high,
  hint,
  value,
  onChange,
}: {
  id: string;
  label: string;
  low: string;
  high: string;
  hint?: string;
  value: number;
  onChange: (v: number) => void;
}) {
  return (
    <div className="flex flex-col gap-1.5 border-b border-border/50 pb-3 last:border-0">
      <span id={id} className="text-sm font-medium">
        {label}
      </span>
      <div role="radiogroup" aria-labelledby={id} className="grid grid-cols-5 gap-1">
        {[1, 2, 3, 4, 5].map((v) => (
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={value === v}
            aria-label={`${label}: ${v}${v === 1 ? ` (${low})` : v === 5 ? ` (${high})` : v === 3 ? " (dengeli)" : ""}`}
            onClick={() => onChange(v)}
            className={cn(
              "min-h-11 rounded-md border font-display text-sm font-bold tabular-nums",
              value === v ? "border-home bg-home/15 text-home" : "border-border hover:bg-surface-2",
            )}
          >
            {v}
          </button>
        ))}
      </div>
      <div className="flex justify-between text-xs text-muted">
        <span>{low}</span>
        <span>{high}</span>
      </div>
      {hint && <p className="text-xs text-muted">{hint}</p>}
    </div>
  );
}

function InstructionSet({
  prefix,
  values,
  onChange,
  withHints,
}: {
  prefix: string;
  values: TeamInstructions;
  onChange: (key: InstructionKey, v: number) => void;
  withHints?: boolean;
}) {
  return (
    <div className="flex flex-col gap-3">
      {INSTRUCTIONS.map((ins) => (
        <Scale
          key={ins.key}
          id={`${prefix}-${ins.key}`}
          label={ins.label}
          low={ins.low}
          high={ins.high}
          hint={withHints ? ins.hint : undefined}
          value={values[ins.key]}
          onChange={(v) => onChange(ins.key, v)}
        />
      ))}
    </div>
  );
}

const SCENARIOS: { key: ScenarioKey; title: string; text: string }[] = [
  { key: "losing", title: "Geride kalırsak", text: "Rakip öndeyken bu talimatlar kullanılır." },
  { key: "winning", title: "Öne geçersek", text: "Biz öndeyken bu talimatlar kullanılır." },
];

const MODES = [
  { advanced: false, label: "Temel" },
  { advanced: true, label: "Gelişmiş" },
] as const;

/**
 * Takım talimatları ve "geride kalırsak / öne geçersek" senaryoları. Temel görünümde ölçekli
 * talimatlar, senaryolar ve değişiklikler; Gelişmiş görünümde ayrıca ayrıntılı talimatlar ve yakın
 * markaj. Görünüm yalnızca ekranı değiştirir: gizlenen ayarlar maçta geçerli kalır.
 */
export function InstructionsEditor({
  draft,
  players,
  opponent,
  advanced = true,
  onAdvancedChange,
  onChange,
}: {
  draft: LineupDraft;
  players: PlayerPublic[];
  /** Sıradaki rakip (yakın markaj seçimi için); bilinmiyorsa `undefined`. */
  opponent?: NextOpponent | null;
  /** Gelişmiş görünüm açık mı (verilmezse açık). */
  advanced?: boolean;
  onAdvancedChange?: (advanced: boolean) => void;
  onChange: (next: LineupDraft) => void;
}) {
  const hidden = advanced ? 0 : advancedCount(draft);
  return (
    <div className="flex flex-col gap-6">
      {onAdvancedChange && (
        <div className="flex flex-col gap-2">
          <div
            role="radiogroup"
            aria-label="Talimat görünümü"
            className="grid grid-cols-2 gap-1 rounded-lg bg-surface p-1"
          >
            {MODES.map((m) => (
              <button
                key={m.label}
                type="button"
                role="radio"
                aria-checked={advanced === m.advanced}
                onClick={() => onAdvancedChange(m.advanced)}
                className={cn(
                  "min-h-11 rounded-md text-sm font-medium",
                  advanced === m.advanced
                    ? "bg-surface-2 text-foreground"
                    : "text-muted hover:text-foreground",
                )}
              >
                {m.label}
              </button>
            ))}
          </div>
          {hidden > 0 && (
            <p role="status" className="rounded-md bg-surface-2 px-3 py-2 text-xs">
              Gelişmiş görünümde seçtiğin {hidden} ayar maçta geçerli.{" "}
              <button
                type="button"
                onClick={() => onAdvancedChange(true)}
                className="min-h-11 font-medium text-home underline"
              >
                Göster
              </button>
            </p>
          )}
        </div>
      )}

      <section
        aria-labelledby="ins-base"
        className="rounded-lg border border-border bg-surface p-4"
      >
        <h2 id="ins-base" className="mb-3 font-semibold">
          Takım talimatları
        </h2>
        <InstructionSet
          prefix="base"
          values={draft.rest.instructions}
          onChange={(k, v) => onChange(setInstruction(draft, k, v))}
          withHints
        />
      </section>

      {advanced && (
        <section
          aria-labelledby="ins-options"
          className="rounded-lg border border-border bg-surface p-4"
        >
          <h2 id="ins-options" className="font-semibold">
            Ayrıntılı talimatlar
          </h2>
          <p className="mb-3 text-xs text-muted">
            Her talimatın güçlü olduğu ve zayıf kaldığı bir rakip var. İlk seçenek talimat vermemek
            demektir.
          </p>
          <div className="flex flex-col gap-3">
            <TacticOptionsSet
              prefix="base"
              values={effectiveOptions(draft.rest.instructions)}
              onChange={(k, v) => onChange(setOption(draft, k, v))}
            />
            <TightMarkingPicker
              opponent={opponent}
              value={draft.rest.tightMarking}
              onChange={(id) => onChange(setTightMarking(draft, id))}
            />
          </div>
        </section>
      )}

      {SCENARIOS.map((s) => {
        const values = draft.rest.scenarios?.[s.key];
        const on = !!values;
        return (
          <section
            key={s.key}
            aria-labelledby={`sc-${s.key}`}
            className="rounded-lg border border-border bg-surface p-4"
          >
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 id={`sc-${s.key}`} className="font-semibold">
                  {s.title}
                </h2>
                <p className="text-xs text-muted">
                  {on ? s.text : "Kapalı: maç boyunca takım talimatları geçerli."}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={on}
                aria-label={`${s.title} senaryosu`}
                onClick={() => onChange(toggleScenario(draft, s.key, !on))}
                className={cn(
                  "relative h-7 w-12 shrink-0 rounded-full border transition-colors",
                  "before:absolute before:-inset-2 before:content-['']",
                  on ? "border-home bg-home" : "border-border bg-surface-2",
                )}
              >
                <span
                  className={cn(
                    "absolute top-0.5 size-5 rounded-full bg-white transition-all",
                    on ? "left-6" : "left-0.5",
                  )}
                />
              </button>
            </div>
            {values && (
              <div className="mt-3">
                <InstructionSet
                  prefix={s.key}
                  values={{ ...draft.rest.instructions, ...values }}
                  onChange={(k, v) => onChange(setScenarioInstruction(draft, s.key, k, v))}
                />
                {advanced && (
                  <details className="mt-3 rounded-md bg-surface-2 px-3">
                    <summary className="min-h-11 cursor-pointer content-center text-sm font-medium">
                      Ayrıntılı talimatlar
                    </summary>
                    <div className="pb-3">
                      <TacticOptionsSet
                        prefix={s.key}
                        values={effectiveOptions(draft.rest.instructions, values)}
                        onChange={(k, v) => onChange(setScenarioOption(draft, s.key, k, v))}
                      />
                    </div>
                  </details>
                )}
              </div>
            )}
            <SubstitutionsEditor
              draft={draft}
              players={players}
              which={s.key}
              title={s.title}
              onChange={onChange}
            />
          </section>
        );
      })}
      <p className="text-xs text-muted">
        Maçta en fazla 5 oyuncu değişikliği yapılır. Sakatlanan oyuncu hemen, yorulan oyuncu 60.
        dakikadan sonra otomatik değişebilir; bir hak sakatlık için saklanır.
      </p>
    </div>
  );
}
