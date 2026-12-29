import {
  ApiRequestError,
  TOURNAMENT_MAX_PARTICIPANTS,
  TOURNAMENT_MIN_ENTRANTS,
  type Club,
  type Tournament,
  type TournamentSummary,
} from "@kagz/shared";
import { ChevronRight } from "lucide-react";
import { Link, useParams } from "react-router";
import { ClubBadge } from "@/components/ClubBadge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Bracket, DrawVerification, Podium, STATUS_TEXT } from "@/features/tournament/Tournament";
import {
  useClubs,
  useMe,
  useTournament,
  useTournamentById,
  useTournamentEntry,
  useTournaments,
} from "@/hooks/queries";
import { formatKickoff, formatRemaining } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ErrorBox, LoadingList, PageTitle } from "./common";

const card = "rounded-lg border border-border bg-surface p-3";
const sectionTitle = "font-display text-base font-semibold";

function useClubMap(): Map<string, Club> {
  const clubs = useClubs();
  return new Map((clubs.data ?? []).map((c) => [c.id, c]));
}

const ENTRY_ERRORS: Record<string, string> = {
  tournament_closed: "Kayıt kapandı.",
  not_eligible: "Kulübün turnuvaya katılamaz.",
};

/** Salı Turnuvası (GAME_DESIGN › Salı Turnuvası): kayıt, eşleşmeler, kura doğrulama, geçmiş. */
export function TournamentPage() {
  const overview = useTournament();
  const clubs = useClubMap();
  const history = useTournaments();

  return (
    <div className="flex flex-col gap-4">
      <PageTitle>Salı Turnuvası</PageTitle>
      {overview.isLoading ? (
        <LoadingList rows={4} />
      ) : overview.error || !overview.data ? (
        <ErrorBox error={overview.error} />
      ) : (
        <>
          <p className="text-sm text-muted">
            Her Salı 21:00, isteyenlerin katıldığı hızlı eleme; en az {TOURNAMENT_MIN_ENTRANTS}, en
            çok {TOURNAMENT_MAX_PARTICIPANTS} kulüp. Sayı tekse tek kalan ligdeki bir botla oynar;
            bot yoksa kurayla biri üst tura çıkar. Maçlar {overview.data.rules.speed}x hızda,
            beraberlikte doğrudan penaltı. Şampiyona{" "}
            {overview.data.rules.prizeWinner.toLocaleString("tr-TR")}, finaliste{" "}
            {overview.data.rules.prizeFinalist.toLocaleString("tr-TR")} jeton. Lig sayılarına,
            kondisyona ve sakatlığa etkisi yok.
          </p>
          {overview.data.current ? (
            <TournamentView
              tournament={overview.data.current}
              clubs={clubs}
              entryCloseMinutes={overview.data.rules.entryCloseMinutes}
            />
          ) : (
            <p className="text-sm text-muted">Şu an turnuva yok; sezon içinde her Salı açılır.</p>
          )}
          {overview.data.last && overview.data.last.id !== overview.data.current?.id && (
            <section aria-label="Son turnuva" className="flex flex-col gap-2">
              <h2 className={sectionTitle}>
                Son turnuva{" "}
                <span className="text-sm font-normal text-muted">
                  {formatKickoff(overview.data.last.startsAt)}
                </span>
              </h2>
              <Podium tournament={overview.data.last} clubs={clubs} />
              <Bracket tournament={overview.data.last} clubs={clubs} />
              <DrawVerification tournament={overview.data.last} />
            </section>
          )}
          <History rows={history.data ?? []} clubs={clubs} />
        </>
      )}
    </div>
  );
}

/** Geçmişteki bir turnuva (`/tournament/:tournamentId`). */
export function TournamentDetailPage() {
  const { tournamentId } = useParams();
  const t = useTournamentById(tournamentId);
  const clubs = useClubMap();
  return (
    <div className="flex flex-col gap-4">
      <PageTitle>Salı Turnuvası</PageTitle>
      {t.isLoading ? (
        <LoadingList rows={4} />
      ) : t.error || !t.data ? (
        <ErrorBox error={t.error} />
      ) : (
        <>
          <p className="text-sm text-muted">
            {t.data.season}. sezon · {formatKickoff(t.data.startsAt)} · {STATUS_TEXT[t.data.status]}
          </p>
          <Podium tournament={t.data} clubs={clubs} />
          <Bracket tournament={t.data} clubs={clubs} />
          <DrawVerification tournament={t.data} />
        </>
      )}
      <Link to="/tournament" className="flex min-h-11 items-center gap-1 text-sm text-home">
        Turnuva sayfası <ChevronRight className="size-4" aria-hidden />
      </Link>
    </div>
  );
}

function TournamentView({
  tournament: t,
  clubs,
  entryCloseMinutes,
}: {
  tournament: Tournament;
  clubs: Map<string, Club>;
  entryCloseMinutes: number;
}) {
  const clubId = useMe().data?.user?.clubId ?? undefined;
  const entry = useTournamentEntry(clubId);
  const joined = !!clubId && t.entrants.some((e) => e.clubId === clubId);
  const open = t.status === "open";
  const now = Date.now();
  const entryError =
    entry.error instanceof ApiRequestError
      ? (ENTRY_ERRORS[entry.error.code] ?? "Yapılamadı. Tekrar dene.")
      : entry.error
        ? "Yapılamadı. Tekrar dene."
        : null;

  return (
    <section aria-label="Bu haftanın turnuvası" className="flex flex-col gap-3">
      <div className={cn(card, "flex flex-col gap-2")}>
        <div className="flex items-center justify-between gap-2">
          <h2 className={sectionTitle}>{formatKickoff(t.startsAt)}</h2>
          <Badge variant={open ? "default" : "outline"}>{STATUS_TEXT[t.status]}</Badge>
        </div>
        {open && (
          <p className="text-sm text-muted">
            Kayıt başlamadan {entryCloseMinutes} dakika önce kapanır:{" "}
            <span className="font-semibold text-foreground tabular-nums">
              {formatRemaining(Date.parse(t.entryClosesAt) - now)} kaldı
            </span>
            . Kura o an çekilir.
          </p>
        )}
        {open && clubId && (
          <Button
            className="min-h-11"
            variant={joined ? "outline" : "default"}
            disabled={entry.isPending}
            onClick={() => entry.mutate(!joined)}
          >
            {joined ? "Vazgeç" : "Katıl"}
          </Button>
        )}
        {open && joined && (
          <p role="status" className="text-sm text-success">
            Kayıtlısın. Turnuvaya girersen taktiğin kuradan itibaren kilitlenir.
          </p>
        )}
        {entryError && (
          <p role="alert" className="text-sm text-danger">
            {entryError}
          </p>
        )}
      </div>

      <div className="flex flex-col gap-1.5">
        <h3 className="text-sm font-semibold">
          Katılanlar{" "}
          <span className="font-normal text-muted tabular-nums">{t.entrants.length}</span>
        </h3>
        {t.entrants.length === 0 ? (
          <p className="text-sm text-muted">Henüz katılan yok.</p>
        ) : (
          <ul className="flex flex-wrap gap-1.5" aria-label="Katılanlar">
            {t.entrants.map((e) => {
              const club = clubs.get(e.clubId);
              return (
                <li
                  key={e.clubId}
                  className={cn(
                    "flex min-h-11 items-center gap-1.5 rounded-md border border-border px-2 text-sm",
                    e.selected === false && "opacity-50",
                  )}
                >
                  {club && <ClubBadge club={club} size="sm" />}
                  {club?.shortName ?? "?"}
                  {e.selected === false && <span className="text-xs text-muted">yer yok</span>}
                </li>
              );
            })}
          </ul>
        )}
        {open && t.entrants.length < TOURNAMENT_MIN_ENTRANTS && (
          <p className="text-xs text-muted">
            En az {TOURNAMENT_MIN_ENTRANTS} kulüp katılırsa oynanır.
          </p>
        )}
      </div>

      <Podium tournament={t} clubs={clubs} />
      <Bracket tournament={t} clubs={clubs} />
      <DrawVerification tournament={t} />
    </section>
  );
}

function History({ rows, clubs }: { rows: TournamentSummary[]; clubs: Map<string, Club> }) {
  if (rows.length === 0) return null;
  return (
    <section aria-label="Geçmiş turnuvalar" className="flex flex-col gap-2">
      <h2 className={sectionTitle}>Geçmiş</h2>
      <ul className="flex flex-col gap-1" aria-label="Geçmiş turnuvalar">
        {rows.map((r) => {
          const count = r.participantCount ?? r.size;
          const champ = r.championClubId ? clubs.get(r.championClubId) : undefined;
          return (
            <li key={r.id}>
              <Link
                to={`/tournament/${r.id}`}
                className="flex min-h-11 items-center gap-2 rounded-md border border-border bg-surface px-3 text-sm"
              >
                <span className="shrink-0 text-xs text-muted">{formatKickoff(r.startsAt)}</span>
                <span className="flex min-w-0 flex-1 items-center gap-1.5">
                  {champ && <ClubBadge club={champ} size="sm" />}
                  <span className="truncate">{champ?.shortName ?? "—"}</span>
                </span>
                <span className="text-xs text-muted">{count ? `${count} kulüp` : ""}</span>
                <ChevronRight className="size-4 shrink-0 text-muted" aria-hidden />
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
