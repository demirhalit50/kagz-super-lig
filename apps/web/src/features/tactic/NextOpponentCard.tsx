import { POSITION_LABELS, POSITIONS, type Club, type NextOpponent } from "@kagz/shared";
import { ChevronDown } from "lucide-react";
import { ClubBadge } from "@/components/ClubBadge";
import { formatKickoff } from "@/lib/format";

/**
 * Sıradaki maç ve rakibin dizilimi (formasyon + ilk 11). Roller ve talimatlar gizli olduğu için
 * yalnızca isim ve mevki gösterilir. Telefonda yer kaplamasın diye ilk 11 açılır bölümdedir.
 */
export function NextOpponentCard({
  clubId,
  next,
  clubs,
}: {
  clubId: string;
  next: NextOpponent | null;
  clubs: Club[] | undefined;
}) {
  if (!next) {
    return (
      <p className="rounded-md border border-border bg-surface px-3 py-2 text-sm text-muted">
        Bu sezon oynanacak maçın kalmadı.
      </p>
    );
  }
  const opponent = clubs?.find((c) => c.id === next.opponentClubId);
  const isHome = next.fixture.homeClubId === clubId;
  const starters = next.lineup
    ? [...next.lineup.starters].sort(
        (a, b) =>
          POSITIONS.indexOf(a.position as (typeof POSITIONS)[number]) -
            POSITIONS.indexOf(b.position as (typeof POSITIONS)[number]) || a.slot - b.slot,
      )
    : [];

  return (
    <section aria-label="Sıradaki rakip" className="rounded-lg border border-border bg-surface">
      <details className="group">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 p-3 [&::-webkit-details-marker]:hidden">
          {opponent && <ClubBadge club={opponent} size="sm" />}
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">
              {opponent?.name ?? "Rakip"}{" "}
              <span className="font-normal text-muted">{isHome ? "(iç saha)" : "(deplasman)"}</span>
            </p>
            <p className="text-xs text-muted">
              {next.fixture.round}. hafta · {formatKickoff(next.fixture.scheduledAt)}
            </p>
          </div>
          <span className="font-display text-sm font-bold tabular-nums">
            {next.lineup?.formation ?? "Otomatik"}
          </span>
          <ChevronDown
            className="size-4 text-muted transition-transform group-open:rotate-180"
            aria-hidden
          />
        </summary>
        <div className="border-t border-border p-3">
          {next.lineup ? (
            <>
              <ul aria-label="Rakibin ilk 11'i" className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                {starters.map((s) => (
                  <li key={s.playerId} className="flex items-center gap-2 text-sm">
                    <span className="w-6 text-center font-display font-bold text-muted tabular-nums">
                      {s.shirtNumber ?? "–"}
                    </span>
                    <span className="w-9 text-xs text-muted">
                      {POSITION_LABELS[s.position as (typeof POSITIONS)[number]] ?? s.position}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{s.name}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-muted">
                Rakibin şu an kayıtlı dizilimi; maçtan 1 saat önce kesinleşir. Roller ve takım
                talimatları gizli.
              </p>
            </>
          ) : (
            <p className="text-sm text-muted">
              Rakip henüz taktik kaydetmedi; maçta otomatik dizilim oynar.
            </p>
          )}
        </div>
      </details>
    </section>
  );
}
