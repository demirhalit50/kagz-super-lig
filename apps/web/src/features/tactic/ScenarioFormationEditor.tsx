import {
  FORMATION_LAYOUTS,
  FORMATIONS,
  POSITION_LABELS,
  type Formation,
  type PlayerPublic,
} from "@kagz/shared";
import {
  isOutOfPosition,
  scenarioShape,
  setScenarioFormation,
  swapScenarioSlots,
  type LineupDraft,
  type ScenarioKey,
} from "./lineup-editor";
import type { FamiliarityMap } from "./familiarity";

const selectClass =
  "min-h-11 w-full min-w-0 rounded-md border border-border bg-surface-2 px-2 text-sm";

/**
 * Senaryoda formasyon değişikliği (GAME_DESIGN › Paket 2 ayrıntıları). Oyuncular yeni formasyonda
 * mevkiye göre kendiliğinden yerleşir; bir yuvada başka oyuncu seçmek ikisinin yerini değiştirir.
 */
export function ScenarioFormationEditor({
  draft,
  players,
  which,
  title,
  familiarity,
  onChange,
}: {
  draft: LineupDraft;
  players: PlayerPublic[];
  which: ScenarioKey;
  title: string;
  /** Takımın formasyonları benimseme oranı (seçeneklerde gösterilir). */
  familiarity?: FamiliarityMap;
  onChange: (next: LineupDraft) => void;
}) {
  const shape = scenarioShape(draft, which, players);
  const byId = new Map(players.map((p) => [p.id, p]));
  const name = (id: string) => {
    const p = byId.get(id);
    return p ? `${p.shirtNumber ?? "–"} ${p.firstName} ${p.lastName} (${p.position})` : "?";
  };
  const complete = draft.slots.every((id) => id !== null);
  const id = `${which}-formation`;

  return (
    <div className="mt-3 flex flex-col gap-2">
      <label htmlFor={id} className="text-sm font-medium">
        Formasyon
      </label>
      <select
        id={id}
        aria-label={`${title}: formasyon`}
        value={shape?.formation ?? ""}
        disabled={!complete}
        onChange={(e) =>
          onChange(
            setScenarioFormation(
              draft,
              which,
              (e.target.value || undefined) as Formation | undefined,
              players,
            ),
          )
        }
        className={selectClass}
      >
        <option value="">Değişmesin ({draft.formation})</option>
        {FORMATIONS.filter((f) => f !== draft.formation).map((f) => {
          const percent = familiarity?.get(f)?.percent;
          return (
            <option key={f} value={f}>
              {percent === undefined ? f : `${f} · benimseme %${percent}`}
            </option>
          );
        })}
      </select>
      <p className="text-xs text-muted">
        {!complete
          ? "Önce ilk 11'i tamamla."
          : shape
            ? "Senaryo başlayınca takım bu formasyona geçer. Bedeli: yeni formasyona alışık değilse taktik uyumu düşer."
            : "Senaryoda formasyon aynı kalır."}
        {shape && " Kaleci değişmez."}
      </p>

      {shape && (
        <ul className="flex flex-col gap-1.5" aria-label={`${title}: dizilim`}>
          {FORMATION_LAYOUTS[shape.formation].map((slot, i) => {
            const current = shape.lineup.find((s) => s.slot === i)?.playerId;
            const out =
              current && byId.get(current)
                ? isOutOfPosition(byId.get(current)!.position, slot.position)
                : false;
            return (
              <li key={i} className="grid grid-cols-[4.5rem_1fr] items-center gap-2">
                <span className="text-xs font-medium text-muted">
                  {POSITION_LABELS[slot.position]}
                  {out && <span className="block text-warning">mevki dışı</span>}
                </span>
                <select
                  aria-label={`${title}: ${POSITION_LABELS[slot.position]} yuvası`}
                  value={current ?? ""}
                  disabled={i === 0}
                  onChange={(e) => {
                    const j = shape.lineup.find((s) => s.playerId === e.target.value)?.slot;
                    if (j !== undefined) onChange(swapScenarioSlots(draft, which, i, j, players));
                  }}
                  className={`${selectClass} ${out ? "border-warning" : ""}`}
                >
                  {shape.lineup
                    .filter((s) => (i === 0 ? s.slot === 0 : s.slot !== 0))
                    .map((s) => (
                      <option key={s.playerId} value={s.playerId}>
                        {name(s.playerId)}
                      </option>
                    ))}
                </select>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
