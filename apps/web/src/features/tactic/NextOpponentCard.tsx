import { POSITION_LABELS, POSITIONS, type Club, type NextOpponent } from "@kagz/shared";
import { ChevronDown, ChevronRight } from "lucide-react";
import { ClubBadge } from "@/components/ClubBadge";
import { formatKickoff } from "@/lib/format";

/**
 * Sıradaki maç ve rakibin dizilimi (formasyon + ilk 11). Roller ve talimatlar gizli olduğu için
 * yalnızca isim ve mevki gösterilir. Taktik ekranının Rakip sekmesindedir; ilk 11 açılır
 * bölümdedir (`defaultOpen` ile açık gelir).
 */
export function NextOpponentCard({
  clubId,
  next,
  clubs,
  defaultOpen = false,
}: {
  clubId: string;
  next: NextOpponent | null;
  clubs: Club[] | undefined;
  defaultOpen?: boolean;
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
      <details className="group" open={defaultOpen || undefined}>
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
                Rakibin şu an kayıtlı dizilimi; maç başlayınca kesinleşir. Roller ve takım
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

/**
 * Taktik başlığındaki küçük rakip düğmesi: sıradaki rakip, iç saha ya da deplasman ve rakibin
 * kayıtlı formasyonu. Dokununca Rakip sekmesi açılır (ilk 11, analiz, rapor orada).
 */
export function OpponentChip({
  clubId,
  next,
  clubs,
  onOpen,
}: {
  clubId: string;
  next: NextOpponent;
  clubs: Club[] | undefined;
  onOpen: () => void;
}) {
  const opponent = clubs?.find((c) => c.id === next.opponentClubId);
  const name = opponent?.name ?? "Rakip";
  const venue = next.fixture.homeClubId === clubId ? "İç saha" : "Deplasman";
  const formation = next.lineup?.formation ?? "Otomatik";
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`Sıradaki rakip: ${name}, ${venue.toLocaleLowerCase("tr-TR")}, dizilim ${formation}. Rakip sekmesini aç`}
      className="flex min-h-11 min-w-0 items-center gap-2 rounded-lg border border-border bg-surface py-1 pr-1.5 pl-2 text-left hover:bg-surface-2"
    >
      {opponent && <ClubBadge club={opponent} size="sm" />}
      <span className="min-w-0">
        <span className="block truncate text-sm leading-tight font-semibold">{name}</span>
        <span className="block truncate text-[11px] leading-tight text-muted">
          {venue} · <span className="font-display font-bold tabular-nums">{formation}</span>
        </span>
      </span>
      <ChevronRight className="size-4 shrink-0 text-muted" aria-hidden />
    </button>
  );
}
