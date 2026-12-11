import { CalendarClock } from "lucide-react";
import { Link } from "react-router-dom";
import { useAuction, useInterim, useMe } from "@/hooks/queries";

/**
 * "Lig ara dönemde" bandı (GAME_DESIGN › Ligi iptal et › Ara dönem): yeni sezon başlatılana kadar
 * maç yok; kulüp kimliği, arma ve maskot sınırsız değişir. Ligi sıfırladıktan sonra açılan transfer
 * dönemi 1. sezon başlamadan kapanmaz.
 */
export function InterimBanner() {
  const interim = useInterim();
  const me = useMe();
  const auction = useAuction();
  if (!interim) return null;
  const hasClub = Boolean(me.data?.user?.clubId);
  const a = auction.data?.auction;
  const windowOpen = a?.status === "open" && a.untilSeasonStart === true;

  return (
    <section
      role="status"
      aria-label="Lig ara dönemde"
      className="flex gap-3 rounded-lg border border-home/40 bg-home/10 p-3 text-sm"
    >
      <CalendarClock className="mt-0.5 size-5 shrink-0 text-home" aria-hidden />
      <div className="flex min-w-0 flex-col gap-1">
        <p className="font-semibold">Lig ara dönemde</p>
        <p className="text-muted">
          Yeni sezon başlayana kadar maç oynanmaz.
          {hasClub &&
            " Kulüp adını, renklerini, armanı ve maskotunu sınırsız değiştirebilirsin; sezonluk hakların harcanmaz."}
          {windowOpen && " Transfer dönemi açık, 1. sezon başlamadan kapanmaz."}
        </p>
        <p className="flex flex-wrap gap-x-4">
          {hasClub && (
            <Link
              to="/club/identity"
              className="inline-flex min-h-11 items-center text-home underline"
            >
              Kulüp kimliği
            </Link>
          )}
          {windowOpen && (
            <Link to="/auction" className="inline-flex min-h-11 items-center text-home underline">
              Açık artırma
            </Link>
          )}
        </p>
      </div>
    </section>
  );
}
