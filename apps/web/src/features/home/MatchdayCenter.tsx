import { type Club, type Fixture, type LiveRoundMatch, type StandingRow } from "@kagz/shared";
import { formatMatchMinute } from "@kagz/shared";
import { ChevronRight, Play } from "lucide-react";
import type { CSSProperties } from "react";
import { Link } from "react-router";
import { MatchdayBadge } from "@/components/ClubBadge";
import { Card } from "@/components/ui/card";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { HeadToHeadLine } from "@/features/manager/HeadToHead";
import { isAvailable } from "@/features/squad/Availability";
import { ScenePhoto } from "@/features/scene/ScenePhoto";
import { useClub, useClubFinance, useTactic } from "@/hooks/queries";
import { formatKickoff, formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Countdown, FORM_CLASS, FORM_LABEL, FORM_TEXT } from "./HomeHub";
import { MatchdayFace } from "./MatchdayFace";

/**
 * Ana sayfa › Maç günü merkezi (Burak onayı, 2026-12-25): ekranı kaplayan stadyum fotoğrafı; üstte
 * kulüp ve bütçe, ortada skor ya da saat, altında tek ana düğme ve hazırlık.
 */
export function MatchdayHero({
  club,
  fixture,
  clubs,
  rows,
}: {
  club: Club;
  fixture: Fixture | undefined;
  clubs: Map<string, Club>;
  rows: StandingRow[];
}) {
  return (
    <section
      aria-label="Maç günü"
      className="relative isolate -mx-4 -mt-4 flex min-h-[34rem] flex-col overflow-hidden px-4 pt-3 pb-1 md:mx-0 md:mt-0 md:rounded-2xl md:pb-4"
    >
      <ScenePhoto photo="stadium" color={club.primaryColor} />
      <ClubBar club={club} />
      {fixture ? (
        <MatchArea club={club} fixture={fixture} clubs={clubs} rows={rows} />
      ) : (
        <div className="mt-auto mb-6 rounded-xl border border-white/20 bg-slate-950/85 p-4 text-white">
          <p className="text-xs font-bold tracking-wider text-emerald-300">KULÜP MERKEZİ</p>
          <p className="my-2 font-display text-lg font-bold">Planlanmış maçın yok.</p>
          <nav aria-label="Maç arası" className="grid grid-cols-2 gap-2 text-sm">
            {[
              ["/training", "Antrenman planı"],
              ["/fixtures", "Haftanın maçları"],
              ["/news?sekme=sosyal", "Lig gündemi"],
              ["/trades", "Takas teklifleri"],
            ].map(([to, label]) => (
              <Link
                key={to}
                to={to!}
                className="flex min-h-11 items-center justify-between rounded-lg border border-white/20 bg-white/5 px-3 hover:bg-white/15"
              >
                {label}
                <ChevronRight aria-hidden className="size-4" />
              </Link>
            ))}
          </nav>
        </div>
      )}
    </section>
  );
}

function ClubBar({ club }: { club: Club }) {
  const finance = useClubFinance(club.id);
  const budget = finance.data?.summary.budget;
  return (
    <Link
      to="/club"
      aria-label={`${club.name}, kulübüm`}
      className="scene-text flex min-h-11 items-center gap-2.5"
    >
      <MatchdayBadge club={club} size="md" />
      <span className="min-w-0 flex-1 truncate font-display text-lg font-bold">{club.name}</span>
      <b
        className={cn(
          "shrink-0 rounded-full bg-black/55 px-3 py-1 font-display text-sm tabular-nums",
          budget !== undefined && budget < 0 && "text-danger",
        )}
      >
        <span className="sr-only">Bütçe </span>
        {budget === undefined ? "–" : <AnimatedNumber value={budget} format={formatMoney} />}
      </b>
    </Link>
  );
}

const COMPETITION_LABEL = { cup: "Kupa", playoff: "Play-off" } as const;

function MatchArea({
  club,
  fixture,
  clubs,
  rows,
}: {
  club: Club;
  fixture: Fixture;
  clubs: Map<string, Club>;
  rows: StandingRow[];
}) {
  const home = fixture.homeClubId === club.id;
  const live = fixture.status === "live";
  const competition =
    fixture.competition === "cup" || fixture.competition === "playoff"
      ? COMPETITION_LABEL[fixture.competition]
      : null;
  const rowOf = (id: string) => rows.find((r) => r.clubId === id);
  const main =
    "flex min-h-14 items-center justify-center gap-2 rounded-2xl bg-home px-3 text-lg font-bold text-background shadow-lg shadow-home/25 hover:opacity-90";
  const second =
    "flex min-h-11 items-center justify-center rounded-xl bg-black/45 px-3 text-sm font-medium hover:bg-black/60";
  return (
    <div
      className="fixture-glass relative mt-auto flex flex-col gap-4"
      style={
        {
          "--fixture-home": clubs.get(fixture.homeClubId)?.primaryColor ?? "var(--color-home)",
          "--fixture-away": clubs.get(fixture.awayClubId)?.primaryColor ?? "var(--color-away)",
        } as CSSProperties
      }
    >
      <p className="scene-text text-center text-sm font-medium text-slate-200">
        {competition ?? `${fixture.round}. hafta`} · {home ? "İç saha" : "Deplasman"}
      </p>
      <MatchdayFace fixture={fixture} clubs={clubs} />
      <div className="scene-text grid grid-cols-2 items-start gap-2 text-center">
        <TeamMeta row={rowOf(fixture.homeClubId)} />
        <TeamMeta row={rowOf(fixture.awayClubId)} />
      </div>
      {!live && <Countdown at={fixture.scheduledAt} />}
      {live ? (
        <>
          <Link to={`/matches/${fixture.id}`} className={main}>
            <Play className="size-5 fill-current" aria-hidden /> Maçı izle
          </Link>
          <Link to="/tactic" className={second}>
            Taktiği gör
          </Link>
        </>
      ) : (
        <Link to="/tactic" className={fixture.status === "locked" ? second : main}>
          {fixture.status === "locked" ? "Taktiği gör" : "Taktiği düzenle"}
        </Link>
      )}
      <Readiness club={club} fixture={fixture} />
      <HeadToHeadLine fixtureId={fixture.id} home={home} />
    </div>
  );
}

function TeamMeta({ row }: { row: StandingRow | undefined }) {
  return (
    <div className="flex min-w-0 flex-col items-center gap-1">
      <span className="text-xs text-slate-200 tabular-nums">
        {row ? `${row.position}. sıra · ${row.points} P` : "–"}
      </span>
      <span className="flex gap-0.5">
        {row && row.form.length > 0 ? (
          row.form.map((r, i) => (
            <span
              key={i}
              aria-label={FORM_TEXT[r]}
              className={cn(
                "inline-flex size-5 items-center justify-center rounded text-[11px] font-bold",
                FORM_CLASS[r],
              )}
            >
              {FORM_LABEL[r]}
            </span>
          ))
        ) : (
          <span className="text-xs text-muted">henüz maç yok</span>
        )}
      </span>
    </div>
  );
}

/** Hazırlık: taktik kayıtlı mı, sende ve rakipte kaç oyuncu eksik. */
function Readiness({ club, fixture }: { club: Club; fixture: Fixture }) {
  const tactic = useTactic(club.id);
  const opponentId = fixture.homeClubId === club.id ? fixture.awayClubId : fixture.homeClubId;
  const mine = useClub(club.id).data?.players;
  const theirs = useClub(opponentId).data?.players;
  const missing = (list: typeof mine) => list?.filter((p) => !isAvailable(p)).length;

  const saved = tactic.data?.tactic;
  const count = (n: number | undefined) => (n === undefined ? "–" : n ? String(n) : "Yok");
  const mineMissing = missing(mine);
  const [tacticValue, tacticTone] =
    fixture.status !== "scheduled"
      ? (["Kilitli", undefined] as const)
      : saved
        ? (["Kayıtlı", "ok"] as const)
        : (["Yok", "warn"] as const);
  return (
    <ul
      className="grid grid-cols-3 divide-x divide-white/10 text-center"
      aria-label="Maç hazırlığı"
    >
      <Fact label="Taktik" value={tacticValue} tone={tacticTone} />
      <Fact label="Eksiğin" value={count(mineMissing)} tone={mineMissing ? "warn" : undefined} />
      <Fact label="Rakipte eksik" value={count(missing(theirs))} />
    </ul>
  );
}

function Fact({ label, value, tone }: { label: string; value: string; tone?: "ok" | "warn" }) {
  return (
    <li className="flex flex-col px-1">
      <b
        className={cn(
          "font-display text-base",
          tone === "warn" && "text-warning",
          tone === "ok" && "text-success",
        )}
      >
        {value}
      </b>
      <span className="text-xs text-muted">{label}</span>
    </li>
  );
}

/**
 * Bu hafta: ligin diğer maçları yatay kayan küçük skor kartlarında (kendi maçın üstteki kartta).
 * Canlıyken skor ve dakika kendiliğinden güncellenir.
 */
export function RoundStrip({
  round,
  fixtures,
  clubs,
  live,
  ownClubId,
}: {
  round: number | undefined;
  fixtures: Fixture[];
  clubs: Map<string, Club>;
  live: (f: Fixture) => LiveRoundMatch | undefined;
  ownClubId: string | undefined;
}) {
  const others = fixtures.filter((f) => f.homeClubId !== ownClubId && f.awayClubId !== ownClubId);
  if (others.length === 0) return null;
  return (
    <section aria-labelledby="round-strip-title" className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <h2 id="round-strip-title" className="font-display text-base font-semibold">
          {round ? `${round}. hafta` : "Bu hafta"} · diğer maçlar
        </h2>
        <Link to="/fixtures" className="flex min-h-11 items-center gap-1 px-1 text-sm text-home">
          Fikstür <ChevronRight className="size-4" aria-hidden />
        </Link>
      </div>
      <ul className="-mx-4 flex snap-x gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] lg:mx-0 lg:grid lg:grid-cols-2 lg:overflow-visible lg:px-0 xl:grid-cols-3">
        {others.map((f) => (
          <li key={f.id} className="shrink-0 snap-start">
            <ScoreChip fixture={f} clubs={clubs} live={live(f)} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function ScoreChip({
  fixture,
  clubs,
  live,
}: {
  fixture: Fixture;
  clubs: Map<string, Club>;
  live: LiveRoundMatch | undefined;
}) {
  const running = live && live.phase === "live";
  const played = fixture.status === "played";
  const score = live && live.phase !== "waiting" ? live.score : played ? fixture.score : null;
  const top = running
    ? live.clock
      ? formatMatchMinute(live.clock)
      : "Canlı"
    : played || live?.phase === "finished"
      ? "MS"
      : formatKickoff(fixture.scheduledAt).split(" ").pop();
  return (
    <Link
      to={`/matches/${fixture.id}`}
      className={cn(
        "flex w-40 flex-col gap-1.5 rounded-xl border bg-surface p-2.5 hover:bg-surface-2 lg:w-auto",
        running ? "border-success/50" : "border-border",
      )}
    >
      <span
        className={cn(
          "flex items-center gap-1 text-[11px] font-semibold tabular-nums",
          running ? "text-success" : "text-muted",
        )}
      >
        {running && <span aria-hidden className="fixture-dot size-1.5 rounded-full bg-current" />}
        {top}
      </span>
      {[fixture.homeClubId, fixture.awayClubId].map((id, i) => {
        const team = clubs.get(id);
        const goals = score ? (i === 0 ? score.home : score.away) : null;
        return (
          <span key={id} className="flex items-center gap-2">
            {team && <MatchdayBadge club={team} size="sm" />}
            <span className="min-w-0 flex-1 truncate text-sm">{team?.shortName ?? "?"}</span>
            <b className="font-display text-base tabular-nums">{goals ?? ""}</b>
          </span>
        );
      })}
    </Link>
  );
}

/** Puan tablosu: kendi sıranın iki üstü ve iki altı, dar sütuna sığan sade liste. */
export function StandingsAround({
  rows,
  clubs,
  ownClubId,
  previous,
}: {
  rows: StandingRow[];
  clubs: Map<string, Club>;
  ownClubId: string | null;
  previous?: ReadonlyMap<string, number>;
}) {
  const own = rows.findIndex((r) => r.clubId === ownClubId);
  const start = Math.max(0, Math.min(own < 0 ? 0 : own - 2, rows.length - 5));
  const shown = rows.slice(start, start + 5);
  return (
    <Card className="flex flex-col gap-1 p-3 sm:p-4">
      <div className="flex items-center justify-between">
        <h2 className="font-display text-base font-semibold">Tablodaki yerin</h2>
        <Link
          to="/fixtures?view=table"
          className="flex min-h-11 items-center gap-1 px-1 text-sm text-home"
        >
          Tüm tablo <ChevronRight className="size-4" aria-hidden />
        </Link>
      </div>
      {shown.length === 0 ? (
        <p className="text-sm text-muted">Tablo henüz oluşmadı.</p>
      ) : (
        <ol className="flex flex-col gap-1" aria-label="Puan tablosu">
          <li
            aria-hidden
            className="grid grid-cols-[2rem_1fr_2rem_2.5rem_2.75rem] gap-2 px-2 text-[11px] text-muted"
          >
            <span>#</span>
            <span>Kulüp</span>
            <span className="text-center">O</span>
            <span className="text-center">AV</span>
            <span className="text-center">P</span>
          </li>
          {shown.map((r) => {
            const club = clubs.get(r.clubId);
            const mine = r.clubId === ownClubId;
            const before = previous?.get(r.clubId);
            const move = before === undefined ? 0 : before - r.position;
            return (
              <li
                key={r.clubId}
                className={cn(
                  "grid min-h-11 grid-cols-[2rem_1fr_2rem_2.5rem_2.75rem] items-center gap-2 rounded-lg px-2",
                  mine ? "bg-home/15 ring-1 ring-home/40" : "odd:bg-surface-2/40",
                )}
              >
                <span className="flex flex-col leading-none tabular-nums">
                  <b className="font-display text-sm">{r.position}</b>
                  {move !== 0 && (
                    <span className={cn("text-[11px]", move > 0 ? "text-success" : "text-danger")}>
                      {move > 0 ? "↑" : "↓"}
                      {Math.abs(move)}
                    </span>
                  )}
                </span>
                <span className="flex min-w-0 items-center gap-2">
                  {club && <MatchdayBadge club={club} size="sm" />}
                  <span className={cn("truncate text-sm", mine && "font-semibold")}>
                    {club?.name ?? "?"}
                  </span>
                </span>
                <span className="text-center text-sm text-muted tabular-nums">{r.played}</span>
                <span
                  className={cn(
                    "text-center text-sm tabular-nums",
                    r.goalDifference > 0
                      ? "text-success"
                      : r.goalDifference < 0
                        ? "text-danger"
                        : "text-muted",
                  )}
                >
                  {r.goalDifference > 0
                    ? `+${r.goalDifference}`
                    : r.goalDifference < 0
                      ? `−${-r.goalDifference}`
                      : 0}
                </span>
                <b
                  className={cn(
                    "rounded-md py-1 text-center font-display text-sm tabular-nums",
                    mine ? "bg-home text-background" : "bg-surface-2",
                  )}
                >
                  {r.points}
                </b>
              </li>
            );
          })}
        </ol>
      )}
    </Card>
  );
}
