import { MAX_SUBSTITUTIONS, type PlayerPublic, type SubstitutionPlan } from "@kagz/shared";
import { ArrowDown, ArrowUp, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  addSubstitution,
  DEFAULT_SUB_MINUTE,
  isValidSub,
  setSubstitutions,
  type LineupDraft,
  type ScenarioKey,
} from "./lineup-editor";

const selectClass =
  "min-h-11 w-full min-w-0 rounded-md border border-border bg-surface-2 px-2 text-sm";

/**
 * Senaryoya bağlı oyuncu değişiklikleri (GAME_DESIGN › Senaryo taktikleri): senaryo devredeyken
 * (geride / önde) en erken verilen dakikada yapılır. Çıkan ilk 11'den, giren yedeklerden.
 */
export function SubstitutionsEditor({
  draft,
  players,
  which,
  title,
  onChange,
}: {
  draft: LineupDraft;
  players: PlayerPublic[];
  which: ScenarioKey;
  title: string;
  onChange: (next: LineupDraft) => void;
}) {
  const list = draft.rest.substitutions?.[which] ?? [];
  const byId = new Map(players.map((p) => [p.id, p]));
  const label = (id: string) => {
    const p = byId.get(id);
    return p ? `${p.shirtNumber ?? "–"} ${p.firstName} ${p.lastName} (${p.position})` : "?";
  };
  const update = (i: number, patch: Partial<SubstitutionPlan>) =>
    onChange(
      setSubstitutions(
        draft,
        which,
        list.map((x, k) => (k === i ? { ...x, ...patch } : x)),
      ),
    );
  const remove = (i: number) =>
    onChange(
      setSubstitutions(
        draft,
        which,
        list.filter((_, k) => k !== i),
      ),
    );
  const next = addSubstitution(draft, which);
  const canAdd = next !== draft;
  const starters = draft.slots.filter((id): id is string => !!id);

  return (
    <div className="mt-4 border-t border-border pt-3">
      <h3 className="text-sm font-medium">Oyuncu değişiklikleri</h3>
      <p className="mb-2 text-xs text-muted">
        {list.length === 0
          ? "Yok. Eklersen bu senaryo devredeyken, verdiğin dakikadan sonra yapılır."
          : `${list.length}/${MAX_SUBSTITUTIONS}. Bu senaryo devredeyken, dakikası gelince yapılır.`}
      </p>
      <ol className="flex flex-col gap-3" aria-label={`${title}: oyuncu değişiklikleri`}>
        {list.map((sub, i) => {
          const valid = isValidSub(draft, sub);
          const otherOut = new Set(list.filter((_, k) => k !== i).map((x) => x.outPlayerId));
          const otherIn = new Set(list.filter((_, k) => k !== i).map((x) => x.inPlayerId));
          return (
            <li
              key={i}
              className={cn(
                "grid grid-cols-[1fr_auto] gap-2 rounded-md border p-2",
                valid ? "border-border" : "border-warning",
              )}
            >
              <div className="flex min-w-0 flex-col gap-2">
                <label className="flex items-center gap-2">
                  <ArrowDown className="size-4 shrink-0 text-danger" aria-hidden />
                  <span className="sr-only">Çıkan</span>
                  <select
                    className={selectClass}
                    aria-label={`${i + 1}. değişiklik: çıkan`}
                    value={sub.outPlayerId}
                    onChange={(e) => update(i, { outPlayerId: e.target.value })}
                  >
                    {!starters.includes(sub.outPlayerId) && (
                      <option value={sub.outPlayerId}>
                        {label(sub.outPlayerId)} (ilk 11'de değil)
                      </option>
                    )}
                    {starters
                      .filter((id) => id === sub.outPlayerId || !otherOut.has(id))
                      .map((id) => (
                        <option key={id} value={id}>
                          {label(id)}
                        </option>
                      ))}
                  </select>
                </label>
                <label className="flex items-center gap-2">
                  <ArrowUp className="size-4 shrink-0 text-success" aria-hidden />
                  <span className="sr-only">Giren</span>
                  <select
                    className={selectClass}
                    aria-label={`${i + 1}. değişiklik: giren`}
                    value={sub.inPlayerId}
                    onChange={(e) => update(i, { inPlayerId: e.target.value })}
                  >
                    {!draft.bench.includes(sub.inPlayerId) && (
                      <option value={sub.inPlayerId}>
                        {label(sub.inPlayerId)} (yedekte değil)
                      </option>
                    )}
                    {draft.bench
                      .filter((id) => id === sub.inPlayerId || !otherIn.has(id))
                      .map((id) => (
                        <option key={id} value={id}>
                          {label(id)}
                        </option>
                      ))}
                  </select>
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <span className="text-muted">En erken</span>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={90}
                    aria-label={`${i + 1}. değişiklik: en erken dakika`}
                    className="min-h-11 w-20 rounded-md border border-border bg-surface-2 px-2 tabular-nums"
                    value={sub.minute ?? DEFAULT_SUB_MINUTE}
                    onChange={(e) => {
                      const m = Math.round(Number(e.target.value));
                      if (Number.isFinite(m)) update(i, { minute: Math.min(90, Math.max(1, m)) });
                    }}
                  />
                  <span className="text-muted">. dakika</span>
                </label>
                {!valid && (
                  <p className="text-xs text-warning">
                    Kadro değişti: bu değişiklik kaydedilmez. Oyuncuları yeniden seç ya da sil.
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => remove(i)}
                aria-label={`${i + 1}. değişikliği sil`}
                className="flex size-11 items-center justify-center rounded-md text-muted hover:bg-surface-2"
              >
                <X className="size-4" />
              </button>
            </li>
          );
        })}
      </ol>
      <Button
        type="button"
        variant="outline"
        className="mt-2 h-11"
        disabled={!canAdd}
        onClick={() => onChange(next)}
      >
        <Plus /> Değişiklik ekle
      </Button>
    </div>
  );
}
