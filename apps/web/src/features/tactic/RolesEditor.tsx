import {
  CONDITION_WARNING_BELOW,
  FORMATION_LAYOUTS,
  POSITION_LABELS,
  POSITION_ROLES,
  ROLE_LABELS,
  type PlayerPublic,
  type Role,
} from "@kagz/shared";
import { AbilityBadge } from "@/components/AbilityBadge";
import { RatingBadge } from "@/features/match/RatingBadge";
import { cn } from "@/lib/utils";
import { setRole, type LineupDraft } from "./lineup-editor";

/** Rol açıklamaları. Kanat örnekleri GAME_DESIGN'dan; diğerleri genel futbol anlamı (motor etkisi Faz 1 motor işinde). */
export const ROLE_HINTS: Partial<Record<Role, string>> = {
  sweeperKeeper: "Kalesinden çıkıp savunmanın arkasını süpürür.",
  ballPlayingDefender: "Topu ayağında tutar, oyunu geriden kurar.",
  wingBack: "Bekten daha çok hücuma çıkar.",
  anchor: "Savunmanın önünde yerini korur.",
  deepPlaymaker: "Oyunu derinden yönlendirir.",
  ballWinner: "Rakibe basar, top kazanır.",
  boxToBox: "İki ceza sahası arasında koşar.",
  playmaker: "Pas trafiğini yönetir.",
  advancedPlaymaker: "Son pası arar.",
  shadowStriker: "Forvetin arkasından ceza sahasına girer.",
  classicWinger: "Çizgiye iner, orta yapar.",
  invertedWinger: "İçe kat eder, şut çeker.",
  targetMan: "Hava toplarında ve sırtı dönük oyunda güçlü.",
  poacher: "Ceza sahasında fırsat kollar.",
  falseNine: "Geriye gelip boşluk açar.",
};

/**
 * Her ilk 11 yuvası için rol seçimi. Seçenekler yuvanın mevkiine göre (2–3 rol); açılır liste
 * yerine tek dokunuşla seçilen çipler (kullanıcı isteği, 2026-12-08: "daha elverişli").
 */
export function RolesEditor({
  draft,
  players,
  onChange,
  condition,
  rating,
}: {
  draft: LineupDraft;
  players: PlayerPublic[];
  onChange: (next: LineupDraft) => void;
  /**
   * Canlı maçta oyuncunun o anki kondisyonu (0–100); verilirse adın yanında "%NN" görünür,
   * düşükse uyarı renginde.
   */
  condition?: (playerId: string) => number | undefined;
  /**
   * Canlı maçta oyuncunun o ana kadarki maç puanı (1–10); verilirse kondisyonun yanında puan
   * rozeti görünür. Henüz puanı olmayan (10 dakikadan az oynayan) oyuncuda tire.
   */
  rating?: (playerId: string) => number | undefined;
}) {
  const byId = new Map(players.map((p) => [p.id, p]));
  const layout = FORMATION_LAYOUTS[draft.formation];
  return (
    <ul className="flex flex-col gap-2">
      {layout.map((slot, i) => {
        const p = draft.slots[i] ? byId.get(draft.slots[i]!) : undefined;
        const role = draft.roles[i]!;
        const name = p ? `${p.firstName} ${p.lastName}` : "Boş yuva";
        const cond = p ? condition?.(p.id) : undefined;
        const rate = p ? rating?.(p.id) : undefined;
        return (
          <li key={i} className="rounded-lg border border-border bg-surface p-3">
            <div className="mb-2 flex items-center gap-2 text-sm">
              <span className="w-9 shrink-0 font-display text-xs font-bold text-muted">
                {POSITION_LABELS[slot.position]}
              </span>
              <span className="min-w-0 flex-1 truncate font-medium">{name}</span>
              {cond !== undefined && (
                <span
                  className={cn(
                    "shrink-0 text-xs tabular-nums",
                    cond < CONDITION_WARNING_BELOW ? "font-semibold text-warning" : "text-muted",
                  )}
                >
                  <span aria-hidden="true">%{cond}</span>
                  <span className="sr-only">Kondisyon %{cond}</span>
                </span>
              )}
              {p &&
                rating &&
                (rate !== undefined ? (
                  <RatingBadge
                    rating={rate}
                    label={`Maç puanı ${rate.toFixed(1)}`}
                    className="shrink-0"
                  />
                ) : (
                  <span className="w-10 shrink-0 text-center text-xs text-muted">
                    <span aria-hidden="true">–</span>
                    <span className="sr-only">Henüz maç puanı yok</span>
                  </span>
                ))}
              {p && <AbilityBadge value={p.currentAbility} size="sm" />}
            </div>
            <div
              role="radiogroup"
              aria-label={`${POSITION_LABELS[slot.position]} ${name}: rol`}
              className="flex flex-wrap gap-1.5"
            >
              {POSITION_ROLES[slot.position].map((r) => (
                <button
                  key={r}
                  type="button"
                  role="radio"
                  aria-checked={role === r}
                  onClick={() => onChange(setRole(draft, i, r))}
                  className={cn(
                    "min-h-11 rounded-md border px-2.5 text-sm",
                    role === r
                      ? "border-home bg-home/15 font-semibold text-home"
                      : "border-border hover:bg-surface-2",
                  )}
                >
                  {ROLE_LABELS[r]}
                </button>
              ))}
            </div>
            {ROLE_HINTS[role] && <p className="mt-1.5 text-xs text-muted">{ROLE_HINTS[role]}</p>}
          </li>
        );
      })}
    </ul>
  );
}
