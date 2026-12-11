import {
  AWARD_LABELS,
  DIVISION_LABELS,
  type Club,
  type ClubMuseum,
  type Legend,
  type Trophy as TrophyItem,
} from "@kagz/shared";
import { Award, Medal, Star, ThumbsDown, Trophy } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { ClubBadge } from "@/components/ClubBadge";
import { MuseumIdentity } from "@/features/club/ClubIdentity";
import { Badge } from "@/components/ui/badge";
import { GoalWatchLinks } from "@/features/goal-of-week/GoalOfWeek";
import { useClubMuseum, useClubs, useMe } from "@/hooks/queries";
import { formatMoney } from "@/lib/format";
import { ErrorBox, LoadingList, PageTitle } from "./common";

/** Kulüp müzesi (GAME_DESIGN › Kulüp müzesi): kupa dolabı, efsaneler, rekorlar. Herkese açık. */
export function MuseumPage() {
  const params = useParams();
  const me = useMe();
  const clubId = params.clubId ?? me.data?.user?.clubId ?? undefined;
  const museum = useClubMuseum(clubId);
  const clubs = useClubs();
  const byId = new Map((clubs.data ?? []).map((c) => [c.id, c]));
  const club = clubId ? byId.get(clubId) : undefined;

  return (
    <div className="flex flex-col gap-5">
      <PageTitle>
        <span className="flex items-center gap-2">
          {club && <ClubBadge club={club} size="sm" />}
          {club ? `${club.name} müzesi` : "Kulüp müzesi"}
        </span>
      </PageTitle>
      {!clubId ? (
        <p className="text-sm text-muted">Bir kulübün yok.</p>
      ) : museum.isLoading ? (
        <LoadingList rows={5} />
      ) : museum.error || !museum.data ? (
        <ErrorBox error={museum.error} />
      ) : (
        <>
          {club && <MuseumIdentity club={club} />}
          <TrophyCabinet trophies={museum.data.trophies} />
          {(museum.data.tournamentTitles ?? 0) > 0 && (
            <p className={`${card} flex items-center gap-2 text-sm`}>
              <Medal className="size-5 shrink-0 text-warning" aria-hidden />
              <span>
                Salı Turnuvası şampiyonluğu:{" "}
                <span className="font-semibold tabular-nums">{museum.data.tournamentTitles}</span>
              </span>
            </p>
          )}
          {(museum.data.teamOfWeekPicks ?? 0) > 0 && (
            <p className={`${card} flex items-center gap-2 text-sm`}>
              <Star className="size-5 shrink-0 text-warning" aria-hidden />
              <span>
                Haftanın 11'ine seçilen oyuncu:{" "}
                <span className="font-semibold tabular-nums">{museum.data.teamOfWeekPicks}</span>{" "}
                kez
              </span>
            </p>
          )}
          <Legends museum={museum.data} />
          <Records museum={museum.data} clubs={byId} />
        </>
      )}
    </div>
  );
}

const sectionTitle = "font-display text-lg font-bold";
const card = "rounded-lg border border-border bg-surface p-3";

function PlayerName({ id, name }: { id: string | null; name: string | null }) {
  if (!id || !name) return null;
  return (
    <Link
      to={`/players/${id}`}
      className="inline-flex min-h-11 items-center font-medium underline-offset-2 hover:underline"
    >
      {name}
    </Link>
  );
}

/** Şampiyonluğun adı: iki lig oynanan sezonda ligiyle (1. Lig şampiyonluğu da sayılır). */
export function titleLabel(t: TrophyItem): string {
  if (t.kind === "cup") return "Kupa şampiyonu";
  return t.division ? `${DIVISION_LABELS[t.division]} şampiyonu` : "Lig şampiyonu";
}

function TrophyCabinet({ trophies }: { trophies: TrophyItem[] }) {
  const titles = trophies.filter((t) => t.kind === "league" || t.kind === "cup");
  const awards = trophies.filter((t) => t.kind === "award" && t.award !== "flop");
  const goals = trophies.filter((t) => t.kind === "goalOfWeek");
  const shame = trophies.filter((t) => t.award === "flop");
  return (
    <section aria-labelledby="museum-cabinet" className="flex flex-col gap-3">
      <h2 id="museum-cabinet" className={sectionTitle}>
        Kupa dolabı
      </h2>
      {trophies.length === 0 && <p className="text-sm text-muted">Dolap henüz boş.</p>}
      {titles.length > 0 && (
        <ul aria-label="Şampiyonluklar" className="grid grid-cols-2 gap-2">
          {titles.map((t) => (
            <li
              key={`${t.kind}-${t.season}-${t.division ?? ""}`}
              className={`${card} flex flex-col items-center gap-1 text-center`}
            >
              <Trophy className="size-8 text-warning" aria-hidden />
              <span className="text-sm font-semibold">{titleLabel(t)}</span>
              <span className="text-xs text-muted">{t.season}. sezon</span>
            </li>
          ))}
        </ul>
      )}
      {awards.length > 0 && (
        <ul aria-label="Oyuncu ödülleri" className="flex flex-col gap-2">
          {awards.map((t) => (
            <li key={`${t.season}-${t.award}`} className={`${card} flex flex-col`}>
              <span className="flex items-center gap-2 text-sm font-semibold">
                <Award className="size-4 text-warning" aria-hidden />
                {AWARD_LABELS[t.award!]}
                <span className="font-normal text-muted">· {t.season}. sezon</span>
              </span>
              <PlayerName id={t.playerId} name={t.playerName} />
              {t.goal && (
                <div className="flex flex-wrap gap-1">
                  <GoalWatchLinks goal={t.goal} />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {goals.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">Haftanın golleri</h3>
          <ul aria-label="Haftanın golleri" className="flex flex-col gap-2">
            {goals.map((t) => (
              <li key={`${t.season}-${t.week}`} className={`${card} flex flex-col`}>
                <span className="flex items-center gap-2 text-sm">
                  <Medal className="size-4 text-home" aria-hidden />
                  <span className="text-muted">
                    {t.season}. sezon, {t.week}. hafta
                  </span>
                </span>
                <PlayerName id={t.playerId} name={t.playerName} />
                {t.goal && (
                  <div className="flex flex-wrap gap-1">
                    <GoalWatchLinks goal={t.goal} />
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {shame.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">Utanç köşesi</h3>
          <ul aria-label="Utanç köşesi" className="flex flex-col gap-2">
            {shame.map((t) => (
              <li key={`${t.season}-flop`} className={`${card} flex flex-col border-danger/40`}>
                <span className="flex items-center gap-2 text-sm font-semibold">
                  <ThumbsDown className="size-4 text-danger" aria-hidden />
                  {AWARD_LABELS.flop}
                  <span className="font-normal text-muted">· {t.season}. sezon</span>
                </span>
                <PlayerName id={t.playerId} name={t.playerName} />
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function LegendCard({ l }: { l: Legend }) {
  return (
    <li className={`${card} flex flex-col gap-1`}>
      <div className="flex flex-wrap items-center gap-2">
        <PlayerName id={l.playerId} name={l.playerName} />
        <span className="text-xs text-muted">{l.position}</span>
        {!l.atClub && <Badge variant="outline">Kulüpten ayrıldı</Badge>}
      </div>
      <dl className="grid grid-cols-3 gap-2 text-center text-xs text-muted">
        {(
          [
            ["Maç", l.matches],
            ["Gol", l.goals],
            ["Sezon", l.seasons],
          ] as const
        ).map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd className="text-base font-semibold tabular-nums text-foreground">{v}</dd>
          </div>
        ))}
      </dl>
      {l.awards.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {l.awards.map((a, i) => (
            <Badge key={`${a}-${i}`} variant="warning">
              {AWARD_LABELS[a]}
            </Badge>
          ))}
        </div>
      )}
    </li>
  );
}

function Legends({ museum }: { museum: ClubMuseum }) {
  return (
    <section aria-labelledby="museum-legends" className="flex flex-col gap-2">
      <h2 id="museum-legends" className={sectionTitle}>
        Efsaneler
      </h2>
      <p className="text-xs text-muted">
        Kulüpte en çok maç oynayan ve en çok gol atan {museum.rules.legendCount}&apos;er oyuncu ile
        sezon ödülü kazananlar. Kulüpten ayrılan da efsane olarak kalır.
      </p>
      {museum.legends.length === 0 ? (
        <p className="text-sm text-muted">Henüz efsane yok.</p>
      ) : (
        <ul aria-label="Efsaneler" className="grid gap-2 sm:grid-cols-2">
          {museum.legends.map((l) => (
            <LegendCard key={l.playerId} l={l} />
          ))}
        </ul>
      )}
    </section>
  );
}

function Records({ museum, clubs }: { museum: ClubMuseum; clubs: Map<string, Club> }) {
  const { biggestWin: w, mostGoalsInSeason: g, mostExpensiveTransfer: t } = museum.records;
  const row = "flex min-h-11 flex-col justify-center";
  return (
    <section aria-labelledby="museum-records" className="flex flex-col gap-2">
      <h2 id="museum-records" className={sectionTitle}>
        Rekorlar
      </h2>
      <ul className="flex flex-col gap-2">
        <li className={card}>
          <span className="text-xs text-muted">En büyük galibiyet</span>
          {w ? (
            <Link to={`/matches/${w.fixtureId}`} className={`${row} hover:underline`}>
              <span className="font-semibold tabular-nums">
                {w.goalsFor} – {w.goalsAgainst}
              </span>
              <span className="text-xs text-muted">
                Rakip: {clubs.get(w.opponentClubId)?.name ?? "?"} · {w.season}. sezon
              </span>
            </Link>
          ) : (
            <p className="text-sm text-muted">Henüz galibiyet yok.</p>
          )}
        </li>
        <li className={card}>
          <span className="text-xs text-muted">Bir sezonda en çok gol</span>
          {g ? (
            <div className={row}>
              <PlayerName id={g.playerId} name={g.playerName} />
              <span className="text-xs text-muted">
                {g.goals} gol · {g.season}. sezon
              </span>
            </div>
          ) : (
            <p className="text-sm text-muted">Henüz gol yok.</p>
          )}
        </li>
        <li className={card}>
          <span className="text-xs text-muted">En pahalı transfer</span>
          {t ? (
            <div className={row}>
              <PlayerName id={t.playerId} name={t.playerName} />
              <span className="text-xs text-muted">
                {formatMoney(t.fee)} · {t.season}. sezon
              </span>
            </div>
          ) : (
            <p className="text-sm text-muted">Henüz transfer yok.</p>
          )}
        </li>
      </ul>
    </section>
  );
}
