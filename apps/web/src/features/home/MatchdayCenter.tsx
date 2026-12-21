import {
  clubKits,
  type Club,
  type Fixture,
  type LiveRoundMatch,
  type StandingRow,
} from "@kagz/shared";
import { formatMatchMinute } from "@kagz/shared";
import { AlertTriangle, CheckCircle2, ChevronRight, Lock, UserX, Video } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { Link } from "react-router";
import { PlayerKit } from "@/components/Kit";
import { MatchdayBadge } from "@/components/ClubBadge";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { HeadToHeadLine } from "@/features/manager/HeadToHead";
import { isAvailable } from "@/features/squad/Availability";
import { PortraitClub, SquadPortrait } from "@/features/squad/SquadPortrait";
import { useClub, useClubFinance, useTactic } from "@/hooks/queries";
import { formatKickoff, formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Countdown, FORM_CLASS, FORM_LABEL, FORM_TEXT } from "./HomeHub";
import { MatchdayFace } from "./MatchdayFace";

/**
 * Ana sayfa › Maç günü merkezi: kulüp kartı ile sıradaki maç tek kartta. Üstte kulübün bandı
 * (arma, ad, bütçe, 3D portre), altında maç: iki takımın sırası ve son 5 maçı, geri sayım,
 * hazırlık (taktik, eksikler) ve tek ana düğme.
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
    <Card
      role="region"
      aria-label="Maç günü"
      className="relative isolate flex flex-col overflow-hidden rounded-2xl"
    >
      <ClubBand club={club} />
      {fixture ? (
        <MatchArea club={club} fixture={fixture} clubs={clubs} rows={rows} />
      ) : (
        <div className="p-4">
          <p className="font-semibold">Sıradaki maç</p>
          <p className="text-sm text-muted">Planlanmış maçın yok.</p>
        </div>
      )}
    </Card>
  );
}

function ClubBand({ club }: { club: Club }) {
  const finance = useClubFinance(club.id);
  const squad = useClub(club.id).data?.players;
  const star = squad?.length
    ? squad.reduce((best, p) => (p.currentAbility > best.currentAbility ? p : best))
    : undefined;
  const budget = finance.data?.summary.budget;
  return (
    <Link
      to="/club"
      aria-label={`${club.name}, kulübüm`}
      className="club-hero club-showcase relative flex min-h-24 items-center gap-3 bg-linear-to-r from-transparent to-[color-mix(in_srgb,var(--hero-color)_45%,transparent)] p-3 sm:min-h-28 sm:p-4"
      style={{ "--hero-color": club.primaryColor } as CSSProperties}
    >
      <MatchdayBadge club={club} size="md" />
      <div className="min-w-0 flex-1">
        <div className="truncate font-display text-base font-bold sm:text-lg">{club.name}</div>
        <div className="text-xs text-muted">
          Bütçe{" "}
          <b
            className={cn(
              "font-display tabular-nums",
              budget !== undefined && budget < 0 ? "text-danger" : "text-foreground",
            )}
          >
            {budget === undefined ? "–" : <AnimatedNumber value={budget} format={formatMoney} />}
          </b>
        </div>
      </div>
      <span aria-hidden className={cn("club-shirt", star && "mr-[26%]")}>
        <PlayerKit kit={clubKits(club).home} className="size-full" />
      </span>
      {star && (
        <PortraitClub.Provider value={club}>
          <SquadPortrait player={star} hero />
        </PortraitClub.Provider>
      )}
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
  return (
    <div
      className="fixture-card relative isolate flex flex-col gap-3 border-t border-white/10 p-3 sm:p-4"
      style={
        {
          "--fixture-home": clubs.get(fixture.homeClubId)?.primaryColor ?? "var(--color-home)",
          "--fixture-away": clubs.get(fixture.awayClubId)?.primaryColor ?? "var(--color-away)",
        } as CSSProperties
      }
    >
      <div className="flex items-center justify-between gap-2">
        <span
          className={cn(
            "inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] font-semibold tracking-wide uppercase",
            live ? "bg-emerald-950/90 text-emerald-200" : "bg-black/35 text-slate-100",
          )}
        >
          {live && <span aria-hidden className="fixture-dot size-1.5 rounded-full bg-current" />}
          {live ? "Canlı maç" : "Maç günü"}
          {competition && (
            <Badge variant="outline" className="ml-1">
              {competition}
            </Badge>
          )}
        </span>
        <span className="text-right text-xs text-slate-200">
          {fixture.round}. hafta · {home ? "İç saha" : "Deplasman"}
        </span>
      </div>

      <MatchdayFace fixture={fixture} clubs={clubs} />

      {/* İki takımın sırası ve son 5 maçı, armaların altında. */}
      <div className="grid grid-cols-[1fr_auto_1fr] items-start gap-2 text-center">
        <TeamMeta row={rowOf(fixture.homeClubId)} />
        <span className="pt-0.5 text-[11px] text-muted uppercase">Form</span>
        <TeamMeta row={rowOf(fixture.awayClubId)} />
      </div>

      <HeadToHeadLine fixtureId={fixture.id} home={home} />

      {!live && (
        <div className="rounded-lg bg-black/30 px-3 py-2">
          <Countdown at={fixture.scheduledAt} />
        </div>
      )}

      <Readiness club={club} fixture={fixture} />

      {live ? (
        <div className="grid grid-cols-[1fr_1.4fr] gap-2">
          <Link
            to="/tactic"
            className="flex min-h-12 items-center justify-center rounded-lg border border-border text-sm font-medium hover:bg-surface-2"
          >
            Taktiği gör
          </Link>
          <Link
            to={`/matches/${fixture.id}`}
            className="flex min-h-12 items-center justify-center gap-2 rounded-lg bg-home px-3 text-sm font-semibold text-background"
          >
            <Video className="size-4" aria-hidden />{" "}
            {typeof WebGL2RenderingContext !== "undefined" ? "3D izle" : "Maçı izle"}
          </Link>
        </div>
      ) : (
        <Link
          to="/tactic"
          className={cn(
            "flex min-h-12 items-center justify-center rounded-lg px-3 text-base font-semibold",
            fixture.status === "locked"
              ? "border border-border hover:bg-surface-2"
              : "bg-home text-background hover:opacity-90",
          )}
        >
          {fixture.status === "locked" ? "Taktiği gör" : "Taktiği düzenle"}
        </Link>
      )}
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
  let tacticTile: ReactNode;
  if (fixture.status !== "scheduled") {
    tacticTile = <Tile icon={<Lock />} label="Taktik" value="Kilitli" />;
  } else if (saved) {
    tacticTile = (
      <Tile
        tone="ok"
        icon={<CheckCircle2 />}
        label="Taktik"
        value="Kayıtlı"
        hint={formatKickoff(saved.updatedAt)}
      />
    );
  } else {
    tacticTile = <Tile tone="warn" icon={<AlertTriangle />} label="Taktik" value="Kaydedilmedi" />;
  }
  const mineMissing = missing(mine);
  const theirsMissing = missing(theirs);
  return (
    <ul className="grid grid-cols-3 gap-2" aria-label="Maç hazırlığı">
      <li>{tacticTile}</li>
      <li>
        <Tile
          tone={mineMissing ? "warn" : "ok"}
          icon={<UserX />}
          label="Eksiğin"
          value={mineMissing === undefined ? "–" : mineMissing ? `${mineMissing} oyuncu` : "Yok"}
        />
      </li>
      <li>
        <Tile
          icon={<UserX />}
          label="Rakipte eksik"
          value={
            theirsMissing === undefined ? "–" : theirsMissing ? `${theirsMissing} oyuncu` : "Yok"
          }
        />
      </li>
    </ul>
  );
}

function Tile({
  icon,
  label,
  value,
  hint,
  tone,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  hint?: string;
  tone?: "ok" | "warn";
}) {
  return (
    <div
      className={cn(
        "flex h-full min-h-16 flex-col justify-center gap-0.5 rounded-lg border bg-black/30 px-2 py-2",
        tone === "warn"
          ? "border-warning/60"
          : tone === "ok"
            ? "border-success/40"
            : "border-white/10",
      )}
    >
      <span
        className={cn(
          "flex items-center gap-1 text-[11px] text-muted [&>svg]:size-3.5",
          tone === "warn" && "[&>svg]:text-warning",
          tone === "ok" && "[&>svg]:text-success",
        )}
      >
        {icon}
        {label}
      </span>
      <b className={cn("font-display text-sm leading-tight", tone === "warn" && "text-warning")}>
        {value}
      </b>
      {hint && <span className="truncate text-[11px] text-muted">{hint}</span>}
    </div>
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
