import {
  FORMATION_LAYOUTS,
  POSITION_LABELS,
  POSITION_ROLES,
  ROLE_LABELS,
  type PlayerPublic,
  type Role,
} from "@kagz/shared";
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

/** Her ilk 11 yuvası için rol seçimi. Seçenekler yuvanın mevkiine göre (2–3 rol). */
export function RolesEditor({
  draft,
  players,
  onChange,
}: {
  draft: LineupDraft;
  players: PlayerPublic[];
  onChange: (next: LineupDraft) => void;
}) {
  const byId = new Map(players.map((p) => [p.id, p]));
  const layout = FORMATION_LAYOUTS[draft.formation];
  return (
    <ul className="flex flex-col gap-2">
      {layout.map((slot, i) => {
        const p = draft.slots[i] ? byId.get(draft.slots[i]!) : undefined;
        const role = draft.roles[i]!;
        const id = `role-${i}`;
        return (
          <li key={i} className="rounded-lg border border-border bg-surface p-3">
            <label htmlFor={id} className="mb-1.5 flex items-baseline gap-2 text-sm">
              <span className="w-9 shrink-0 font-display text-xs font-bold text-muted">
                {POSITION_LABELS[slot.position]}
              </span>
              <span className="min-w-0 truncate font-medium">
                {p ? `${p.firstName} ${p.lastName}` : "Boş yuva"}
              </span>
            </label>
            <select
              id={id}
              value={role}
              onChange={(e) => onChange(setRole(draft, i, e.target.value as Role))}
              className="min-h-11 w-full rounded-md border border-border bg-background px-2 text-sm"
            >
              {POSITION_ROLES[slot.position].map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABELS[r]}
                </option>
              ))}
            </select>
            {ROLE_HINTS[role] && <p className="mt-1 text-xs text-muted">{ROLE_HINTS[role]}</p>}
          </li>
        );
      })}
    </ul>
  );
}
