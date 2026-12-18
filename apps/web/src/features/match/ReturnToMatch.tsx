import { ApiRequestError, formatMatchMinute } from "@kagz/shared";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useMatch as useRouteMatch } from "react-router";
import { useClubs, useLiveRound, useMatch } from "@/hooks/queries";

// Yalnızca bu oturumda izlenmiş son canlı maç. Sayfadan ayrılınca sahayı
// ve SSE bağlantısını açık tutmadan mevcut skor sorgusunu kullan.
export function ReturnToMatch() {
  const qc = useQueryClient();
  const route = useRouteMatch("/matches/:fixtureId/*");
  const current = route?.params.fixtureId;
  const viewed = useMatch(current).data?.fixture;
  const [last, setLast] = useState<string>();
  const id = route ? undefined : last;
  const round = useLiveRound(id ?? "", !!id);
  const clubs = useClubs().data;
  const match = round.data?.matches.find((m) => m.fixtureId === id);
  const ended =
    match?.phase === "finished" ||
    (round.error instanceof ApiRequestError && [401, 403, 404, 409].includes(round.error.status));
  useEffect(() => {
    if (id && ended) {
      void qc.invalidateQueries({ queryKey: ["fixtures"] });
      void qc.invalidateQueries({ queryKey: ["match", id] });
      void qc.invalidateQueries({ queryKey: ["standings"] });
    }
    if (viewed?.status === "live") setLast(viewed.id);
    else if (ended || (last && viewed?.id === last)) setLast(undefined);
  }, [viewed, ended, last, qc, id]);
  if (!id || ended || round.isError || match?.phase !== "live") return null;
  const home = clubs?.find((c) => c.id === match.homeClubId);
  const away = clubs?.find((c) => c.id === match.awayClubId);
  return (
    <Link
      to={`/matches/${id}`}
      className="mb-4 flex min-h-11 items-center gap-2 rounded-xl border border-success/25 bg-linear-to-r from-success/10 to-home/10 px-2 text-xs font-semibold tabular-nums hover:border-home sm:gap-3 sm:px-4 sm:text-sm"
    >
      <span className="flex items-center gap-1 text-success">
        <span className="size-1.5 rounded-full bg-success" />
        {match.clock ? formatMatchMinute(match.clock) : "CANLI"}
      </span>
      <span className="truncate">{home?.shortName ?? "Ev"}</span>
      <b className="whitespace-nowrap">
        {match.score.home} – {match.score.away}
      </b>
      <span className="truncate">{away?.shortName ?? "Dep"}</span>
      <span className="ml-auto flex shrink-0 items-center text-home">
        Maça dön
        <ChevronRight className="size-4" aria-hidden />
      </span>
    </Link>
  );
}
