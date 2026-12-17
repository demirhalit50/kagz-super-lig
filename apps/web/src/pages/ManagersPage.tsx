import {
  AWARD_LABELS,
  DIVISION_LABELS,
  SEASON_GOAL_LABELS,
  type Club,
  type ManagerProfile,
  type ManagerRecord,
} from "@kagz/shared";
import { ChevronRight, Medal, Star, Target, Trophy } from "lucide-react";
import type { ReactNode } from "react";
import { Link, useParams } from "react-router";
import { ClubBadge } from "@/components/ClubBadge";
import { HeadToHeadView, recordShort } from "@/features/manager/HeadToHead";
import { SeasonCardButton } from "@/features/manager/SeasonSummaryCard";
import {
  useClubs,
  useHeadToHead,
  useManager,
  useManagers,
  useMe,
  useSeasonSummaries,
} from "@/hooks/queries";
import { isFeatureReady } from "@/lib/features";
import { ErrorBox, LoadingList, PageTitle } from "./common";

const card = "rounded-lg border border-border bg-surface p-3";
const sectionTitle = "mb-2 font-display text-base font-semibold";

/** Galibiyet yüzdesi (maç yoksa tire). */
export const winRate = (r: ManagerRecord) =>
  r.played === 0 ? "–" : `%${Math.round((r.wins / r.played) * 100)}`;

function useClubMap(): Map<string, Club> {
  const clubs = useClubs();
  return new Map((clubs.data ?? []).map((c) => [c.id, c]));
}

/** Menajerler (GAME_DESIGN › Menajer sayfası ve ikili geçmiş): herkese açık liste. */
export function ManagersPage() {
  const managers = useManagers();
  const clubs = useClubMap();
  return (
    <div className="flex flex-col gap-4">
      <PageTitle>Menajerler</PageTitle>
      <p className="text-sm text-muted">
        Kulüp el değiştirse de kayıt menajerle kalır. Sayılar resmi maçlardan (lig, kupa, play-off).
      </p>
      {managers.isLoading ? (
        <LoadingList rows={6} kind="table" />
      ) : managers.error || !managers.data ? (
        <ErrorBox error={managers.error} />
      ) : managers.data.length === 0 ? (
        <p className="text-sm text-muted">Henüz menajer yok.</p>
      ) : (
        <ol className="flex flex-col gap-2" aria-label="Menajer listesi">
          {managers.data.map(({ manager, record, seasons, titles }) => {
            const club = manager.clubId ? clubs.get(manager.clubId) : undefined;
            return (
              <li key={manager.userId}>
                <Link
                  to={`/managers/${manager.userId}`}
                  className="flex min-h-14 items-center gap-3 rounded-lg border border-border bg-surface px-3 py-2 hover:bg-surface-2"
                >
                  {club && <ClubBadge club={club} size="sm" />}
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{manager.name}</p>
                    <p className="truncate text-xs text-muted tabular-nums">
                      {club?.shortName ?? "Kulübü yok"} · {seasons} sezon · {recordShort(record)} ·{" "}
                      {winRate(record)}
                    </p>
                  </div>
                  {titles > 0 && (
                    <span
                      className="flex items-center gap-0.5 text-sm font-semibold text-warning"
                      aria-label={`${titles} şampiyonluk`}
                    >
                      <Trophy className="size-4" aria-hidden />
                      {titles}
                    </span>
                  )}
                  <ChevronRight className="size-4 shrink-0 text-muted" aria-hidden />
                </Link>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

/** Menajer sayfası: kişinin kaydı; kendi sayfası değilse seninle ikili geçmişi. */
export function ManagerPage() {
  const { userId } = useParams();
  const profile = useManager(userId);
  const me = useMe();
  const myId = me.data?.user?.id;
  const iAmManager = useManagers().data?.some((m) => m.manager.userId === myId) ?? false;
  const h2h = useHeadToHead(iAmManager ? myId : undefined, userId);
  const clubs = useClubMap();

  return (
    <div className="flex flex-col gap-4">
      <PageTitle>{profile.data?.manager.name ?? "Menajer"}</PageTitle>
      {profile.isLoading ? (
        <LoadingList rows={3} kind="profile" />
      ) : profile.error || !profile.data ? (
        <ErrorBox error={profile.error} />
      ) : (
        <>
          <Overview profile={profile.data} clubs={clubs} />
          {h2h.data && <HeadToHeadView data={h2h.data} title="Seninle ikili geçmiş" />}
          <Honours profile={profile.data} clubs={clubs} />
          {isFeatureReady("seasonSummary") && (
            <SeasonSummaries
              userId={profile.data.manager.userId}
              managerName={profile.data.manager.name}
              clubs={clubs}
            />
          )}
          <ClubHistory profile={profile.data} clubs={clubs} />
        </>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="rounded-md bg-surface-2 px-1 py-1.5 text-center">
      <dd className="font-display text-lg font-bold tabular-nums">{value}</dd>
      <dt className="truncate text-[11px] text-muted">{label}</dt>
    </div>
  );
}

function Overview({ profile, clubs }: { profile: ManagerProfile; clubs: Map<string, Club> }) {
  const { record, manager } = profile;
  const club = manager.clubId ? clubs.get(manager.clubId) : undefined;
  return (
    <section aria-label="Menajer özeti" className={card}>
      {club ? (
        <Link
          to={`/clubs/${club.id}`}
          className="mb-2 flex min-h-11 items-center gap-2 text-sm font-medium"
        >
          <ClubBadge club={club} size="sm" />
          {club.name}
        </Link>
      ) : (
        <p className="mb-2 text-sm text-muted">Şu an bir kulübü yok.</p>
      )}
      <dl className="grid grid-cols-4 gap-1.5">
        <Stat label="Sezon" value={profile.seasons} />
        <Stat label="Maç" value={record.played} />
        <Stat label="Galibiyet %" value={winRate(record)} />
        <Stat label="İddia net" value={profile.bettingNet} />
      </dl>
      <p className="mt-2 text-xs text-muted tabular-nums">
        Resmi maçlar: {record.wins} galibiyet, {record.draws} beraberlik, {record.losses} mağlubiyet
        · goller {record.goalsFor}–{record.goalsAgainst}
      </p>
    </section>
  );
}

function Honours({ profile, clubs }: { profile: ManagerProfile; clubs: Map<string, Club> }) {
  const short = (id: string) => clubs.get(id)?.shortName ?? "?";
  const best = profile.bestLeagueFinish;
  const goals = profile.seasonGoals ?? [];
  const cups = profile.tournamentTitles ?? [];
  const months = profile.managerOfMonth ?? [];
  const empty =
    profile.titles.length === 0 &&
    profile.awards.length === 0 &&
    !best &&
    goals.length === 0 &&
    cups.length === 0 &&
    months.length === 0;
  return (
    <section aria-label="Başarılar" className={card}>
      <h2 className={sectionTitle}>Başarılar</h2>
      {empty ? (
        <p className="text-sm text-muted">Henüz kupa ya da ödül yok.</p>
      ) : (
        <ul className="flex flex-col gap-1.5 text-sm">
          {profile.titles.map((t) => (
            <li key={`${t.kind}-${t.season}`} className="flex items-center gap-2">
              <Trophy className="size-4 shrink-0 text-warning" aria-hidden />
              {t.kind === "cup"
                ? "Lig kupası"
                : t.division
                  ? `${DIVISION_LABELS[t.division]} şampiyonu`
                  : "Lig şampiyonu"}{" "}
              <span className="text-muted">
                · {t.season}. sezon · {short(t.clubId)}
              </span>
            </li>
          ))}
          {best && (
            <li>
              <span className="text-muted">En iyi lig sırası: </span>
              {best.position}.{best.division && ` (${DIVISION_LABELS[best.division]})`}{" "}
              <span className="text-muted">
                · {best.season}. sezon · {short(best.clubId)}
              </span>
            </li>
          )}
          {cups.length > 0 && (
            <li className="flex items-center gap-2">
              <Medal className="size-4 shrink-0 text-warning" aria-hidden />
              Salı Turnuvası şampiyonu:{" "}
              <span className="font-semibold tabular-nums">{cups.length} kez</span>
            </li>
          )}
          {months.length > 0 && (
            <li className="flex flex-wrap items-center gap-2">
              <Star className="size-4 shrink-0 text-warning" aria-hidden />
              Ayın menajeri: <span className="font-semibold tabular-nums">
                {months.length} kez
              </span>{" "}
              <span className="text-muted">
                · son: {months[0]!.season}. sezon, {months[0]!.fromRound}–{months[0]!.toRound}.
                haftalar, {months[0]!.points} puan
              </span>
            </li>
          )}
          {goals.map((g) => (
            <li key={`goal-${g.season}`} className="flex items-center gap-2">
              <Target className="size-4 shrink-0 text-success" aria-hidden />
              Sezon hedefi: {SEASON_GOAL_LABELS[g.kind]}{" "}
              <span className="text-muted">
                · {g.season}. sezon · {short(g.clubId)}
              </span>
            </li>
          ))}
          {profile.awards.map((a) => (
            <li key={`${a.season}-${a.kind}-${a.playerId}`}>
              {AWARD_LABELS[a.kind]}:{" "}
              <Link to={`/players/${a.playerId}`} className="underline">
                {a.playerName}
              </Link>{" "}
              <span className="text-muted">· {a.season}. sezon</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Sezon özeti kartları (GAME_DESIGN › Sezon özeti kartı): ödül töreninden sonra, sezon sezon. */
function SeasonSummaries({
  userId,
  managerName,
  clubs,
}: {
  userId: string;
  managerName: string;
  clubs: Map<string, Club>;
}) {
  const summaries = useSeasonSummaries(userId);
  const cards = summaries.data?.cards ?? [];
  if (cards.length === 0) return null;
  return (
    <section aria-label="Sezon özetleri" className={card}>
      <h2 className={sectionTitle}>Sezon özetleri</h2>
      <ul className="flex flex-col gap-1">
        {cards.map((c) => {
          const club = clubs.get(c.clubId) ?? null;
          return (
            <li key={c.season} className="flex min-h-11 items-center gap-2 text-sm">
              {club && <ClubBadge club={club} size="sm" />}
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">
                  {c.season}. sezon · {c.clubName}
                </span>
                <span className="block text-xs text-muted tabular-nums">
                  {c.position !== null && `${c.position}. sıra · `}
                  {c.league.wins}G {c.league.draws}B {c.league.losses}M
                </span>
              </span>
              <SeasonCardButton card={c} managerName={managerName} club={club} />
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function ClubHistory({ profile, clubs }: { profile: ManagerProfile; clubs: Map<string, Club> }) {
  if (profile.clubs.length === 0) return null;
  return (
    <section aria-label="Yönettiği kulüpler" className={card}>
      <h2 className={sectionTitle}>Yönettiği kulüpler</h2>
      <ul className="flex flex-col gap-1">
        {profile.clubs.map((c) => {
          const club = clubs.get(c.clubId);
          const seasons =
            c.firstSeason === c.lastSeason
              ? `${c.firstSeason}. sezon`
              : `${c.firstSeason}–${c.lastSeason}. sezon`;
          const body = (
            <>
              {club && <ClubBadge club={club} size="sm" />}
              <span className="min-w-0 flex-1 truncate">{c.clubName}</span>
              <span className="shrink-0 text-xs text-muted tabular-nums">
                {seasons} · {c.played} maç
              </span>
            </>
          );
          return (
            <li key={c.clubId}>
              {club ? (
                <Link
                  to={`/clubs/${c.clubId}`}
                  className="flex min-h-11 items-center gap-2 text-sm"
                >
                  {body}
                </Link>
              ) : (
                <div className="flex min-h-11 items-center gap-2 text-sm">{body}</div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
