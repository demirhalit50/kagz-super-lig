import {
  FORMATION_LAYOUTS,
  POSITION_LABELS,
  type Club,
  type Fixture,
  type FixtureOdds,
  type Formation,
  type FormResult,
  type KitDesign,
  type LineupEntry,
  type PlayerPublic,
  type Position,
  type PreviewLineup,
  type StandingRow,
} from "@kagz/shared";
import { MatchOpening, openingData } from "./MatchOpening";
import { Ticket, Tv } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { AbilityBadge } from "@/components/AbilityBadge";
import { ClubBadge } from "@/components/ClubBadge";
import { PlayerKit } from "@/components/Kit";
import { formatOdds } from "@/features/betting/BettingUi";
import { HeadToHeadCard } from "@/features/manager/HeadToHead";
import { withUploadedImages } from "@/features/match/worn-kits";
import { AvailabilityTags, isAvailable } from "@/features/squad/Availability";
import { PitchLines, PitchStripes } from "@/features/tactic/PitchView";
import { useBettingBoard, useClub, useMatchPreview, useStandings } from "@/hooks/queries";
import { isFeatureReady } from "@/lib/features";
import { formatKickoff } from "@/lib/format";
import { cn } from "@/lib/utils";

type Side = "home" | "away";

/**
 * Maç önü (kullanıcı isteği, 2026-12-08: "maçların üstüne basınca muhtemel kadrolar, oranlar").
 * Başlamamış maçın ekranında: kazanma ihtimali ve oranlar (iddia bülteninde varsa), form ve sıra,
 * iki takımın muhtemel 11'i (giyilecek formayla), ikili geçmiş ve eksikler. Muhtemel 11 ligdeki
 * herkese açık (GAME_DESIGN › Maç öncesi görünürlük); roller ve talimatlar gizli.
 */
export function MatchPreview({
  fixture,
  home,
  away,
  kits,
}: {
  fixture: Fixture;
  home: Club | undefined;
  away: Club | undefined;
  /** Maçta giyilecek formalar (forma özelliği kapalıysa null). */
  kits: Record<Side, KitDesign> | null;
}) {
  const preview = useMatchPreview(fixture.id, true);
  const [showIntro, setShowIntro] = useState(true);
  const opening =
    preview.data?.home &&
    preview.data.away &&
    (fixture.status === "scheduled" || fixture.status === "locked")
      ? openingData(fixture, home, away, kits, {
          home: preview.data.home.starters,
          away: preview.data.away.starters,
        })
      : null;
  if (opening)
    opening.probable = { home: !preview.data?.home?.final, away: !preview.data?.away?.final };
  const standings = useStandings(home?.division);
  const homeSquad = useClub(fixture.homeClubId);
  const awaySquad = useClub(fixture.awayClubId);
  const rowOf = (clubId: string) => standings.data?.rows.find((r) => r.clubId === clubId);
  const league = (fixture.competition ?? "league") === "league";
  const squads = {
    home: homeSquad.data?.players ?? [],
    away: awaySquad.data?.players ?? [],
  };

  return (
    <div className="flex flex-col gap-3">
      {opening &&
        (showIntro ? (
          <MatchOpening data={opening} inline onFinish={() => setShowIntro(false)} />
        ) : (
          <button
            type="button"
            onClick={() => setShowIntro(true)}
            className="flex min-h-11 items-center justify-center gap-2 rounded-lg border border-border bg-surface text-sm font-medium hover:bg-surface-2"
          >
            <Tv className="size-4 text-home" aria-hidden />
            Takım tanıtımını izle
          </button>
        ))}
      <PreviewHeader
        fixture={fixture}
        home={home}
        away={away}
        homeRow={league ? rowOf(fixture.homeClubId) : undefined}
        awayRow={league ? rowOf(fixture.awayClubId) : undefined}
      />
      {isFeatureReady("betting") && <OddsCard fixture={fixture} home={home} away={away} />}
      {standings.isSuccess && (
        <FormCard
          home={home}
          away={away}
          homeRow={rowOf(fixture.homeClubId)}
          awayRow={rowOf(fixture.awayClubId)}
        />
      )}
      {preview.data && (
        <ProbableLineups
          lineups={{ home: preview.data.home, away: preview.data.away }}
          clubs={{ home, away }}
          squads={squads}
          kits={kits}
        />
      )}
      <HeadToHeadCard fixtureId={fixture.id} />
      {(homeSquad.isSuccess || awaySquad.isSuccess) && (
        <Absentees clubs={{ home, away }} squads={squads} />
      )}
    </div>
  );
}

function roundLabel(f: Fixture): string {
  switch (f.competition) {
    case "cup":
      return "Kupa";
    case "playoff":
      return "Play-off";
    case "friendly":
      return "Dostluk maçı";
    case "tournament":
      return "Salı Turnuvası";
    default:
      return `${f.round}. hafta`;
  }
}

function PreviewHeader({
  fixture,
  home,
  away,
  homeRow,
  awayRow,
}: {
  fixture: Fixture;
  home: Club | undefined;
  away: Club | undefined;
  homeRow: StandingRow | undefined;
  awayRow: StandingRow | undefined;
}) {
  const team = (club: Club | undefined, row: StandingRow | undefined) => (
    <Link
      to={club ? `/clubs/${club.id}` : "#"}
      className="flex min-h-11 min-w-0 flex-1 flex-col items-center gap-1 text-center"
    >
      {club && <ClubBadge club={club} size="lg" />}
      <span className="max-w-full truncate text-sm font-semibold">{club?.name ?? "?"}</span>
      {row && (
        <span className="text-xs text-muted tabular-nums">
          {row.position}. sıra · {row.points} puan
        </span>
      )}
    </Link>
  );
  return (
    <section
      aria-label="Maç önü"
      className="flex flex-col gap-3 rounded-xl border border-border bg-gradient-to-r from-home/15 via-surface to-away/15 p-4"
    >
      <p className="text-center text-xs text-muted">
        {roundLabel(fixture)} · {formatKickoff(fixture.scheduledAt)}
      </p>
      <div className="flex items-start gap-2">
        {team(home, homeRow)}
        <span className="mt-3 font-display text-lg font-bold text-muted">VS</span>
        {team(away, awayRow)}
      </div>
      {homeRow && awayRow && homeRow.form.length > 0 && awayRow.form.length > 0 && (
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 border-t border-border pt-3 text-center text-xs">
          {[homeRow, awayRow].map((row, i) => {
            const points = row.form.reduce(
              (sum, r) => sum + (r === "W" ? 3 : r === "D" ? 1 : 0),
              0,
            );
            return (
              <div key={i} className={i ? "col-start-3 row-start-1" : "col-start-1 row-start-1"}>
                <b>
                  {row.form.length} maçta {points} puan
                </b>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-2">
                  <div
                    className={i ? "h-full bg-away" : "h-full bg-home"}
                    style={{ width: (100 * points) / (3 * row.form.length) + "%" }}
                  />
                </div>
              </div>
            );
          })}
          <span className="col-start-2 row-start-1 text-muted">Son form</span>
        </div>
      )}
    </section>
  );
}

/** Oranlardan kazanma ihtimali: 1/oran, toplam 100 olacak şekilde (bülten bilerek cömert). */
export function resultChances(odds: FixtureOdds): { home: number; draw: number; away: number } {
  const result = odds.markets.find((m) => m.market === "result");
  const inv = (pick: string) => {
    const o = result?.options.find((x) => x.pick === pick)?.odds;
    return o ? 1 / o : 0;
  };
  const raw = { home: inv("1"), draw: inv("X"), away: inv("2") };
  const sum = raw.home + raw.draw + raw.away;
  if (!sum) return { home: 0, draw: 0, away: 0 };
  const home = Math.round((raw.home / sum) * 100);
  const away = Math.round((raw.away / sum) * 100);
  return { home, draw: 100 - home - away, away };
}

function OddsCard({
  fixture,
  home,
  away,
}: {
  fixture: Fixture;
  home: Club | undefined;
  away: Club | undefined;
}) {
  const board = useBettingBoard();
  if (!board.data) return null;
  const odds = board.data.fixtures.find((f) => f.fixtureId === fixture.id);
  if (!odds) {
    return (
      <section
        aria-label="Oranlar"
        className="rounded-lg border border-border bg-surface p-3 text-sm text-muted"
      >
        Oranlar maç iddia bültenine girince burada görünür.
      </section>
    );
  }
  const chances = resultChances(odds);
  const option = (market: string, pick: string) =>
    odds.markets.find((m) => m.market === market)?.options.find((o) => o.pick === pick)?.odds;
  const likelyScore = odds.markets
    .find((m) => m.market === "correctScore")
    ?.options.filter((o) => o.pick !== "other")
    .sort((a, b) => a.odds - b.odds)[0];
  const homeName = home?.shortName ?? "Ev";
  const awayName = away?.shortName ?? "Dep";
  const result: [string, string, number | undefined][] = [
    ["1", homeName, option("result", "1")],
    ["X", "Beraberlik", option("result", "X")],
    ["2", awayName, option("result", "2")],
  ];
  const extra: [string, number | undefined][] = [
    ["2,5 üst", option("totalGoals", "over")],
    ["2,5 alt", option("totalGoals", "under")],
    ["KG var", option("btts", "yes")],
    ["KG yok", option("btts", "no")],
  ];

  return (
    <section
      aria-label="Oranlar"
      className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-3"
    >
      <h2 className="text-sm font-semibold">Kazanma ihtimali</h2>
      <div>
        <div
          className="flex h-3 gap-0.5 overflow-hidden rounded-full"
          role="img"
          aria-label={`${homeName} %${chances.home}, beraberlik %${chances.draw}, ${awayName} %${chances.away}`}
        >
          <span className="bg-home" style={{ width: `${chances.home}%` }} />
          <span className="bg-muted/60" style={{ width: `${chances.draw}%` }} />
          <span className="bg-away" style={{ width: `${chances.away}%` }} />
        </div>
        <div className="mt-1 flex justify-between text-xs tabular-nums" aria-hidden="true">
          <span className="text-home">
            {homeName} %{chances.home}
          </span>
          <span className="text-muted">Beraberlik %{chances.draw}</span>
          <span className="text-away">
            {awayName} %{chances.away}
          </span>
        </div>
      </div>
      <dl className="grid grid-cols-3 gap-1.5">
        {result.map(([pick, label, o]) => (
          <div
            key={pick}
            className="flex flex-col items-center rounded-md bg-surface-2 px-1 py-1.5 text-center"
          >
            <dt className="max-w-full truncate text-[11px] text-muted">
              {pick} · {label}
            </dt>
            <dd className="font-display text-base font-bold tabular-nums">
              {o ? formatOdds(o) : "–"}
            </dd>
          </div>
        ))}
      </dl>
      <dl className="grid grid-cols-4 gap-1.5">
        {extra.map(([label, o]) => (
          <div
            key={label}
            className="flex flex-col items-center rounded-md bg-surface-2 px-1 py-1 text-center"
          >
            <dt className="text-[11px] text-muted">{label}</dt>
            <dd className="text-sm font-semibold tabular-nums">{o ? formatOdds(o) : "–"}</dd>
          </div>
        ))}
      </dl>
      {likelyScore && (
        <p className="text-xs text-muted">
          En olası skor:{" "}
          <strong className="text-foreground">{likelyScore.pick.replace("-", " – ")}</strong> (oran{" "}
          {formatOdds(likelyScore.odds)})
        </p>
      )}
      <Link
        to="/betting"
        className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground"
      >
        <Ticket className="size-4" aria-hidden /> İddia oyna
      </Link>
    </section>
  );
}

const FORM_LABEL: Record<FormResult, string> = { W: "G", D: "B", L: "M" };
const FORM_TEXT: Record<FormResult, string> = { W: "galibiyet", D: "beraberlik", L: "mağlubiyet" };
const FORM_CLASS: Record<FormResult, string> = {
  W: "bg-success/20 text-success",
  D: "bg-surface-2 text-muted",
  L: "bg-danger/20 text-danger",
};

function FormRow({ club, row }: { club: Club | undefined; row: StandingRow | undefined }) {
  const form = row?.form ?? [];
  return (
    <li className="flex min-h-11 items-center gap-2">
      {club && <ClubBadge club={club} size="sm" />}
      <span className="min-w-0 flex-1 truncate text-sm">{club?.shortName ?? "?"}</span>
      <span
        className="flex gap-0.5"
        aria-label={`${club?.shortName ?? ""} son maçlar: ${form.map((x) => FORM_TEXT[x]).join(", ") || "yok"}`}
      >
        {form.length === 0 && <span className="text-xs text-muted">Maç yok</span>}
        {form.map((x, i) => (
          <span
            key={i}
            aria-hidden="true"
            className={cn(
              "flex size-6 items-center justify-center rounded text-[11px] font-bold",
              FORM_CLASS[x],
            )}
          >
            {FORM_LABEL[x]}
          </span>
        ))}
      </span>
    </li>
  );
}

function FormCard({
  home,
  away,
  homeRow,
  awayRow,
}: {
  home: Club | undefined;
  away: Club | undefined;
  homeRow: StandingRow | undefined;
  awayRow: StandingRow | undefined;
}) {
  return (
    <section aria-label="Form" className="rounded-lg border border-border bg-surface p-3">
      <h2 className="mb-1 text-sm font-semibold">
        Form <span className="font-normal text-muted">son 5 lig maçı</span>
      </h2>
      <ul className="flex flex-col">
        <FormRow club={home} row={homeRow} />
        <FormRow club={away} row={awayRow} />
      </ul>
    </section>
  );
}

function ProbableLineups({
  lineups,
  clubs,
  squads,
  kits,
}: {
  lineups: Record<Side, PreviewLineup | null>;
  clubs: Record<Side, Club | undefined>;
  squads: Record<Side, PlayerPublic[]>;
  kits: Record<Side, KitDesign> | null;
}) {
  const [side, setSide] = useState<Side>("home");
  const lineup = lineups[side];
  const final = !!(lineups.home?.final || lineups.away?.final);
  return (
    <section
      aria-label={final ? "Kesin 11'ler" : "Muhtemel 11'ler"}
      className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-3"
    >
      <h2 className="text-sm font-semibold">{final ? "Kesin 11'ler" : "Muhtemel 11'ler"}</h2>
      <div
        role="tablist"
        aria-label="Takım"
        className="grid grid-cols-2 gap-1 rounded-lg bg-background p-1"
      >
        {(["home", "away"] as const).map((s) => (
          <button
            key={s}
            type="button"
            role="tab"
            aria-selected={side === s}
            onClick={() => setSide(s)}
            className={cn(
              "flex min-h-11 items-center justify-center gap-1.5 rounded-md text-sm font-medium",
              side === s ? "bg-surface-2 text-foreground" : "text-muted",
            )}
          >
            <span className="truncate">{clubs[s]?.shortName ?? (s === "home" ? "Ev" : "Dep")}</span>
            {lineups[s] && (
              <span className="font-display text-xs font-bold tabular-nums text-muted">
                {lineups[s]!.formation}
              </span>
            )}
          </button>
        ))}
      </div>
      {lineup ? (
        <>
          <p className="text-xs text-muted">
            {lineup.final
              ? "Maç kilitlendi: bu dizilim kesin."
              : lineup.source === "saved"
                ? "Kayıtlı taktiğe göre; maç kilitlenene kadar değişebilir."
                : "Kayıtlı taktik yok: maçta otomatik dizilim oynar."}
          </p>
          <PreviewPitch
            lineup={lineup}
            squad={squads[side]}
            kit={kits ? withUploadedImages(kits[side], clubs[side]) : null}
          />
        </>
      ) : (
        <p className="text-sm text-muted">Bu takım 11 kişi çıkaramıyor.</p>
      )}
    </section>
  );
}

/** Salt okunur saha: oyuncular giyilecek formayla, sağ üstte renkli güç, altında soyadı. */
function PreviewPitch({
  lineup,
  squad,
  kit,
}: {
  lineup: PreviewLineup;
  squad: PlayerPublic[];
  kit: KitDesign | null;
}) {
  const byId = new Map(squad.map((p) => [p.id, p.currentAbility]));
  return (
    <LineupPitch
      formation={lineup.formation}
      starters={lineup.starters}
      abilities={byId}
      kit={kit}
    />
  );
}

/**
 * Dizilim sahası (maç önü ve maç ekranının "Diziliş" paneli). `link` kapalıyken oyuncular profile
 * gitmez (canlı maçta ekrandan çıkılmasın diye).
 */
export function LineupPitch({
  formation,
  starters,
  abilities,
  kit,
  link = true,
}: {
  formation: Formation;
  starters: readonly LineupEntry[];
  abilities?: ReadonlyMap<string, number>;
  kit: KitDesign | null;
  link?: boolean;
}) {
  const layout = FORMATION_LAYOUTS[formation];
  return (
    <div
      className="relative mx-auto aspect-[68/92] w-full max-w-lg overflow-hidden rounded-lg border border-border bg-[#14301f]"
      role="list"
      aria-label={`Dizilim ${formation}`}
    >
      <PitchStripes />
      <PitchLines />
      <div className="absolute inset-x-8 top-9 bottom-12">
        {starters.map((s) => {
          const slot = layout[s.slot];
          if (!slot) return null;
          const ability = abilities?.get(s.playerId);
          const lastName = s.name.split(" ").slice(1).join(" ") || s.name;
          const pos = POSITION_LABELS[slot.position as Position];
          const className =
            "absolute flex min-h-11 w-[4.25rem] -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-0.5";
          const style = {
            left: `${Math.min(100, Math.max(0, slot.y * 100))}%`,
            top: `${Math.min(100, Math.max(0, 100 - (slot.x / 0.66) * 100))}%`,
          };
          const label = `${pos}: ${s.name}${ability !== undefined ? `, güç ${ability}` : ""}`;
          const body = (
            <>
              <span className="relative flex size-12 items-center justify-center">
                {kit ? (
                  <PlayerKit
                    kit={kit}
                    number={s.shirtNumber ?? undefined}
                    className="size-11 drop-shadow-md"
                  />
                ) : (
                  <span className="flex size-10 items-center justify-center rounded-full bg-home font-display text-sm font-bold text-background">
                    {s.shirtNumber ?? "–"}
                  </span>
                )}
                <span className="absolute -top-1 -left-1 rounded bg-black/70 px-1 font-display text-[11px] leading-4 font-bold text-white/90">
                  {pos}
                </span>
                {ability !== undefined && (
                  <AbilityBadge
                    value={ability}
                    size="sm"
                    className="absolute -top-1 -right-1 shadow-sm"
                  />
                )}
              </span>
              <span className="max-w-full truncate rounded bg-black/70 px-1 text-[11px] leading-4 text-white">
                {lastName}
              </span>
            </>
          );
          return link ? (
            <Link
              key={s.playerId}
              to={`/players/${s.playerId}`}
              role="listitem"
              aria-label={label}
              className={className}
              style={style}
            >
              {body}
            </Link>
          ) : (
            <span
              key={s.playerId}
              role="listitem"
              aria-label={label}
              className={className}
              style={style}
            >
              {body}
            </span>
          );
        })}
      </div>
    </div>
  );
}

function Absentees({
  clubs,
  squads,
}: {
  clubs: Record<Side, Club | undefined>;
  squads: Record<Side, PlayerPublic[]>;
}) {
  const out = (s: Side) => squads[s].filter((p) => !isAvailable(p));
  const total = out("home").length + out("away").length;
  return (
    <section aria-label="Eksikler" className="rounded-lg border border-border bg-surface p-3">
      <h2 className="mb-1 text-sm font-semibold">Eksikler</h2>
      {total === 0 ? (
        <p className="text-sm text-muted">İki takımda da sakat ya da cezalı oyuncu yok.</p>
      ) : (
        <div className="flex flex-col gap-2">
          {(["home", "away"] as const).map((s) => (
            <div key={s}>
              <p className="text-xs font-semibold text-muted">{clubs[s]?.shortName ?? "?"}</p>
              {out(s).length === 0 ? (
                <p className="text-sm text-muted">Eksik yok.</p>
              ) : (
                <ul className="flex flex-col">
                  {out(s).map((p) => (
                    <li key={p.id}>
                      <Link
                        to={`/players/${p.id}`}
                        className="flex min-h-11 items-center gap-2 text-sm"
                      >
                        <span className="w-9 shrink-0 font-display text-xs font-bold text-muted">
                          {POSITION_LABELS[p.position]}
                        </span>
                        <span className="min-w-0 flex-1 truncate">
                          {p.firstName} {p.lastName}
                        </span>
                        <AvailabilityTags player={p} className="shrink-0" />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
