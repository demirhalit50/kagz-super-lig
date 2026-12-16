import { POSITION_LABELS, type PlayerPublic } from "@kagz/shared";
import { AbilityBadge } from "@/components/AbilityBadge";
import { ConditionMeter, type StatusMap } from "@/features/squad/PlayerStatus";
import { cn } from "@/lib/utils";
import type { LineupDraft } from "./lineup-editor";

type Role = "xi" | "bench" | "out";

const ROLE_LABELS: Record<Role, string> = { xi: "İlk 11", bench: "Yedek", out: "Kadro dışı" };

export interface ConditionRow {
  player: PlayerPublic;
  condition: number;
  role: Role;
}

/** Kadronun maça giriş kondisyonu, düşükten yükseğe (eşitlikte ilk 11 önce, sonra ada göre). */
export function conditionRows(
  players: readonly PlayerPublic[],
  draft: Pick<LineupDraft, "slots" | "bench">,
  status: StatusMap | undefined,
): ConditionRow[] {
  const xi = new Set(draft.slots.filter((id): id is string => !!id));
  const bench = new Set(draft.bench);
  const order: Record<Role, number> = { xi: 0, bench: 1, out: 2 };
  return players
    .map((player) => ({
      player,
      condition: status?.[player.id]?.condition ?? 100,
      role: (xi.has(player.id) ? "xi" : bench.has(player.id) ? "bench" : "out") as Role,
    }))
    .sort(
      (a, b) =>
        a.condition - b.condition ||
        order[a.role] - order[b.role] ||
        a.player.lastName.localeCompare(b.player.lastName, "tr"),
    );
}

/**
 * Taktik ekranının "Kondisyon" sekmesi (kullanıcı isteği, 2026-12-17): bütün kadronun maça giriş
 * kondisyonu yüzdeyle, en yorgundan başlayarak; ilk 11'deki yorgunlar ve dinç yedekler kolay
 * görülsün diye her satırda ilk 11 / yedek etiketi.
 */
export function ConditionList({
  players,
  draft,
  status,
}: {
  players: readonly PlayerPublic[];
  draft: Pick<LineupDraft, "slots" | "bench">;
  status: StatusMap | undefined;
}) {
  if (!status) {
    return <p className="text-sm text-muted">Kondisyon bilgisi yükleniyor…</p>;
  }
  const rows = conditionRows(players, draft, status);
  const xi = rows.filter((r) => r.role === "xi");
  const avg = xi.length ? Math.round(xi.reduce((s, r) => s + r.condition, 0) / xi.length) : null;
  const tired = xi.filter((r) => r.condition < 70).length;
  return (
    <section aria-label="Kondisyon" className="flex flex-col gap-3">
      <p className="text-sm text-muted">
        {avg !== null && (
          <>
            İlk 11'in kondisyon ortalaması <strong className="text-foreground">%{avg}</strong>
            {tired > 0 && (
              <>
                {" · "}
                <strong className="text-warning">{tired} oyuncu %70'in altında</strong>
              </>
            )}
            .{" "}
          </>
        )}
        Kondisyon 85'in altına inince oyuncu maçta zayıflar.
      </p>
      <ul className="flex flex-col divide-y divide-border rounded-lg border border-border bg-surface">
        {rows.map((r) => (
          <li
            key={r.player.id}
            className="flex min-h-11 items-center gap-2 px-3 py-1.5 text-sm"
            aria-label={`${r.player.firstName} ${r.player.lastName}, ${ROLE_LABELS[r.role]}, kondisyon %${r.condition}`}
          >
            <span className="w-8 shrink-0 font-display text-xs font-bold text-muted">
              {POSITION_LABELS[r.player.position]}
            </span>
            <span className="min-w-0 flex-1 truncate">{r.player.lastName}</span>
            <span
              className={cn(
                "shrink-0 rounded px-1.5 text-[10px] leading-5 font-semibold",
                r.role === "xi"
                  ? "bg-home/15 text-home"
                  : r.role === "bench"
                    ? "bg-surface-2 text-foreground"
                    : "text-muted",
              )}
            >
              {ROLE_LABELS[r.role]}
            </span>
            <AbilityBadge value={r.player.currentAbility} size="sm" />
            <ConditionMeter value={r.condition} className="w-[4.5rem] justify-end" />
          </li>
        ))}
      </ul>
    </section>
  );
}
