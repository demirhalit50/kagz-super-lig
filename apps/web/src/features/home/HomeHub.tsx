import { clubKits } from "@kagz/shared";
import { PlayerKit } from "@/components/Kit";
import { MatchdayFace } from "./MatchdayFace";
import type { Club, Fixture, FormResult, StandingRow } from "@kagz/shared";
import {
  Search,
  Award,
  Contact,
  Star,
  Medal,
  Target,
  Building2,
  ChevronRight,
  CircleHelp,
  Dumbbell,
  Landmark,
  Lock,
  Mic,
  Music,
  Newspaper,
  MessagesSquare,
  PawPrint,
  ScrollText,
  Shield,
  ShoppingBag,
  Sprout,
  Telescope,
  Trophy,
  UserRound,
  Video,
  Wallet,
  Shirt,
  ChartColumn,
} from "lucide-react";
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { Link } from "react-router";
import { MatchdayBadge } from "@/components/ClubBadge";
import { PinnedLinks } from "./PinnedLinks";
import { PortraitClub, SquadPortrait } from "@/features/squad/SquadPortrait";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useDivisionChoice } from "@/features/league/Divisions";
import { StandingsTable } from "@/features/league/StandingsTable";
import { HeadToHeadLine } from "@/features/manager/HeadToHead";
import { useClub, useClubFinance, useStandings, useTactic } from "@/hooks/queries";
import { isFeatureReady, type FeatureKey } from "@/lib/features";
import { formatKickoff, formatMoney, formatRemaining } from "@/lib/format";
import { cn } from "@/lib/utils";
import { AnimatedNumber } from "@/components/ui/animated-number";

export const FORM_LABEL: Record<FormResult, string> = { W: "G", D: "B", L: "M" };
export const FORM_TEXT: Record<FormResult, string> = {
  W: "galibiyet",
  D: "beraberlik",
  L: "mağlubiyet",
};
export const FORM_CLASS: Record<FormResult, string> = {
  W: "bg-success/20 text-success",
  D: "bg-surface-2 text-muted",
  L: "bg-danger/20 text-danger",
};

/** Ana sayfadaki puan tablosu sorgusu: iki lig varken kendi kulübünün ligi. */
export function useHomeStandings() {
  const { division } = useDivisionChoice();
  return useStandings(division);
}

function Stat({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="truncate font-display text-base font-bold tabular-nums">{children}</dd>
    </div>
  );
}

/** Kulüp kartı: sıra, puan, son 5 maç ve bütçe. (Biten sözleşmeler "Yapılacaklar"da.) */
export function ClubHubCard({ club, row }: { club: Club; row: StandingRow | undefined }) {
  const finance = useClubFinance(club.id);
  const squad = useClub(club.id).data?.players;
  const star = squad?.length
    ? squad.reduce((best, p) => (p.currentAbility > best.currentAbility ? p : best))
    : undefined;
  const budget = finance.data?.summary.budget;
  return (
    <Link to="/club" aria-label={`${club.name}, kulübüm`}>
      <Card
        className="club-hero club-showcase flex h-full min-h-44 flex-col overflow-hidden rounded-xl transition-colors hover:bg-surface-2"
        style={{ "--hero-color": club.primaryColor } as CSSProperties}
      >
        <div className="relative flex min-h-28 flex-1 items-center gap-2 bg-linear-to-r from-transparent to-[color-mix(in_srgb,var(--hero-color)_45%,transparent)] p-3 sm:p-4">
          <MatchdayBadge club={club} size="lg" />
          <div className="min-w-0 flex-1">
            <div className="line-clamp-2 font-display text-base font-bold break-words sm:text-xl">
              {club.name}
            </div>
            <div className="truncate text-xs text-muted sm:text-sm">{club.stadiumName}</div>
          </div>
          <span aria-hidden className={cn("club-shirt", star && "mr-[26%]")}>
            <PlayerKit kit={clubKits(club).home} className="size-full" />
          </span>
          {star && (
            <PortraitClub.Provider value={club}>
              <SquadPortrait player={star} hero />
            </PortraitClub.Provider>
          )}
        </div>
        <dl className="grid grid-cols-[auto_auto_1fr_auto] gap-3 border-t border-white/10 bg-surface/85 p-3 lg:gap-5 lg:p-4">
          <Stat label="Sıra">{row ? `${row.position}.` : "–"}</Stat>
          <Stat label="Puan">{row ? row.points : "–"}</Stat>
          <Stat label="Bütçe">
            {budget === undefined ? (
              "–"
            ) : (
              <span className={cn(budget < 0 && "text-danger")}>
                <AnimatedNumber value={budget} format={formatMoney} />
              </span>
            )}
          </Stat>
          <div className="flex min-w-0 flex-col">
            <dt className="text-xs text-muted">Form</dt>
            <dd className="flex gap-0.5 pt-1">
              {row && row.form.length > 0 ? (
                row.form.map((r, i) => (
                  <span
                    key={i}
                    title={FORM_TEXT[r]}
                    aria-label={FORM_TEXT[r]}
                    className={cn(
                      "inline-flex size-4 items-center justify-center rounded text-[11px] font-bold",
                      FORM_CLASS[r],
                    )}
                  >
                    {FORM_LABEL[r]}
                  </span>
                ))
              ) : (
                <span className="font-display font-bold">–</span>
              )}
            </dd>
          </div>
        </dl>
      </Card>
    </Link>
  );
}

/** Önce devam eden karşılaşma, yoksa en yakın tarihli maç. */
export function nextFixtureOf(fixtures: Fixture[], clubId: string): Fixture | undefined {
  return fixtures
    .filter(
      (f) =>
        (f.homeClubId === clubId || f.awayClubId === clubId) &&
        (f.status === "scheduled" || f.status === "locked" || f.status === "live"),
    )
    .sort(
      (a, b) =>
        Number(b.status === "live") - Number(a.status === "live") ||
        Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt),
    )[0];
}

function useNow(intervalMs: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

export function Countdown({ at }: { at: string }) {
  const now = useNow(1000);
  const ms = Date.parse(at) - now;
  const lastHour = ms > 0 && ms <= 3_600_000;
  return (
    <div className={cn("flex items-center justify-between gap-2", lastHour && "kickoff-hour")}>
      <span className="text-sm text-muted">{lastHour ? "Maç günü · Son saat" : "Başlamasına"}</span>
      <span className="font-display text-base font-bold tabular-nums">
        {ms > 0 ? formatRemaining(ms) : "Başlamak üzere"}
      </span>
    </div>
  );
}

const COMPETITION_LABEL = { cup: "Kupa", playoff: "Play-off" } as const;

/** Sıradaki maç kartı: rakip, geri sayım ve taktik durumu. */
export function NextMatchCard({
  club,
  fixture,
  clubs,
}: {
  club: Club;
  fixture: Fixture | undefined;
  clubs: Map<string, Club>;
}) {
  const tactic = useTactic(club.id);
  if (!fixture) {
    return (
      <Card className="p-4">
        <p className="font-semibold">Sıradaki maç</p>
        <p className="text-sm text-muted">Planlanmış maçın yok.</p>
      </Card>
    );
  }
  const home = fixture.homeClubId === club.id;
  const saved = tactic.data?.tactic;
  const competition =
    fixture.competition === "cup" || fixture.competition === "playoff"
      ? COMPETITION_LABEL[fixture.competition]
      : null;

  let tacticText: string;
  if (fixture.status !== "scheduled") tacticText = "Taktik kilitlendi.";
  else if (saved) tacticText = `Taktik kayıtlı (${formatKickoff(saved.updatedAt)}).`;
  else if (tactic.isSuccess) tacticText = "Henüz taktik kaydetmedin.";
  else tacticText = "";

  return (
    <Card
      role="region"
      className="fixture-card relative isolate flex flex-col gap-3 overflow-hidden rounded-xl p-3 sm:p-4"
      aria-label="Sıradaki maç"
      style={
        {
          "--fixture-home": clubs.get(fixture.homeClubId)?.primaryColor ?? "var(--color-home)",
          "--fixture-away": clubs.get(fixture.awayClubId)?.primaryColor ?? "var(--color-away)",
        } as CSSProperties
      }
    >
      <div className="flex items-center justify-between gap-2">
        <p className="font-semibold">
          {fixture.status === "live" ? (
            <span className="inline-flex items-center gap-1.5 rounded-md bg-emerald-950/90 px-2 py-1 text-[11px] tracking-wide text-emerald-200 uppercase">
              <span aria-hidden className="fixture-dot size-1.5 rounded-full bg-current" />
              Canlı maç
            </span>
          ) : (
            "Sıradaki maç"
          )}
          {competition && (
            <Badge variant="outline" className="ml-2 align-middle">
              {competition}
            </Badge>
          )}
        </p>
        <span className="text-right text-xs text-slate-200">
          {fixture.round}. hafta · {home ? "İç saha" : "Deplasman"}
        </span>
      </div>
      <MatchdayFace fixture={fixture} clubs={clubs} />
      <HeadToHeadLine fixtureId={fixture.id} home={home} />
      {fixture.status === "live" ? (
        <div className="grid grid-cols-[1fr_1.4fr] gap-2">
          <Link
            to="/tactic"
            className="flex min-h-11 items-center justify-center rounded-md border border-border text-center text-sm font-medium hover:bg-surface-2"
          >
            Taktiği gör
          </Link>
          <Link
            to={`/matches/${fixture.id}`}
            className="flex min-h-11 items-center justify-center gap-2 rounded-md bg-home px-3 text-sm font-semibold text-background"
          >
            <Video className="size-4" aria-hidden />{" "}
            {typeof WebGL2RenderingContext !== "undefined" ? "3D izle" : "Maçı izle"}
          </Link>
        </div>
      ) : (
        <>
          <Countdown at={fixture.scheduledAt} />
          <p role="status" className="flex items-center gap-1.5 text-sm text-muted">
            {fixture.status === "locked" && <Lock className="size-4" aria-hidden />}
            {tacticText}
          </p>
          <Link
            to="/tactic"
            className={cn(
              "flex min-h-11 items-center justify-center rounded-md px-3 text-sm font-semibold",
              fixture.status === "locked"
                ? "border border-border hover:bg-surface-2"
                : "bg-home text-background hover:opacity-90",
            )}
          >
            {fixture.status === "locked" ? "Taktiği gör" : "Taktiği düzenle"}
          </Link>
        </>
      )}
    </Card>
  );
}

interface QuickLink {
  to: string;
  label: string;
  icon: ReactNode;
  /** Kulübü olan menajere. */
  clubOnly?: boolean;
  feature?: FeatureKey;
}

interface QuickGroup {
  id: string;
  label: string;
  links: QuickLink[];
}

/** Menüde olmayan sayfalar, konusuna göre gruplu. */
const QUICK_GROUPS: QuickGroup[] = [
  {
    id: "club",
    label: "Kulüp",
    links: [
      { to: "/training", label: "Antrenman", icon: <Dumbbell />, clubOnly: true },
      { to: "/coach", label: "Antrenör", icon: <UserRound />, clubOnly: true, feature: "coach" },
      {
        to: "/analyst",
        label: "Analist",
        icon: <ChartColumn />,
        clubOnly: true,
        feature: "analyst",
      },
      { to: "/youth", label: "PAF takım", icon: <Sprout />, clubOnly: true, feature: "youth" },
      {
        to: "/scout",
        label: "Yetenek avcısı",
        icon: <Telescope />,
        clubOnly: true,
        feature: "scout",
      },
      {
        to: "/facilities",
        label: "Tesisler",
        icon: <Building2 />,
        clubOnly: true,
        feature: "facilities",
      },
      { to: "/finance", label: "Finans", icon: <Wallet /> },
      { to: "/museum", label: "Müze", icon: <Landmark />, clubOnly: true, feature: "museum" },
    ],
  },
  {
    id: "identity",
    label: "Kimlik",
    links: [
      { to: "/club/crest", label: "Arma", icon: <Shield />, clubOnly: true, feature: "crest" },
      { to: "/club/kits", label: "Forma", icon: <Shirt />, clubOnly: true, feature: "kits" },
      {
        to: "/club/songs",
        label: "Marş ve gol müziği",
        icon: <Music />,
        clubOnly: true,
        feature: "clubSongs",
      },
      {
        to: "/club/mascot",
        label: "Maskot",
        icon: <PawPrint />,
        clubOnly: true,
        feature: "mascot",
      },
      {
        to: "/market",
        label: "Kara market",
        icon: <ShoppingBag />,
        clubOnly: true,
        feature: "market",
      },
    ],
  },
  {
    id: "league",
    label: "Lig",
    links: [
      { to: "/managers", label: "Menajerler", icon: <Contact /> },
      { to: "/season-goal", label: "Sezon hedefi", icon: <Target /> },
      { to: "/tournament", label: "Salı Turnuvası", icon: <Medal /> },
      { to: "/news", label: "Haberler", icon: <Newspaper /> },
      { to: "/news?sekme=sosyal", label: "Sosyal akış", icon: <MessagesSquare /> },
      { to: "/goal-of-week", label: "Haftanın golü", icon: <Video />, feature: "goalOfWeek" },
      { to: "/team-of-week", label: "Haftanın 11'i", icon: <Star />, feature: "teamOfWeek" },
      { to: "/records", label: "Lig rekorları", icon: <Award />, feature: "leagueRecords" },
      { to: "/awards", label: "Ödüller", icon: <Trophy />, feature: "awards" },
    ],
  },
  {
    id: "other",
    label: "Diğer",
    links: [
      { to: "/voice", label: "Sesli odalar", icon: <Mic />, feature: "voice" },
      { to: "/log", label: "İşlem kaydı", icon: <ScrollText /> },
      { to: "/how-to-play", label: "Nasıl oynanır", icon: <CircleHelp /> },
    ],
  },
];

function PendingDot({ className }: { className?: string }) {
  return (
    <span className={cn("size-2 rounded-full bg-danger", className)}>
      <span className="sr-only">(bekleyen iş var)</span>
    </span>
  );
}

/**
 * Menüde olmayan sayfalara hızlı erişim. Kısayollar konusuna göre gruplanır (Kulüp, Kimlik, Lig,
 * Diğer): telefonda grup düğmeleriyle biri gösterilir (ızgara iki satırı geçmez), geniş ekranda
 * dört grup birden görünür. Bekleyen işi olan sayfanın kutusunda ve grubunda kırmızı nokta durur.
 */
const searchKey = (s: string) =>
  s
    .toLocaleLowerCase("tr-TR")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replaceAll("ı", "i")
    .trim();
export function QuickLinks({
  hasClub,
  userId,
  pending,
}: {
  hasClub: boolean;
  userId: string;
  /** Bekleyen işi olan sayfalar (yol). */
  pending?: ReadonlySet<string>;
}) {
  const groups = QUICK_GROUPS.map((g) => ({
    ...g,
    links: g.links.filter((l) => hasClub || !l.clubOnly),
  })).filter((g) => g.links.length > 0);
  // Misafirde "Kulüp" grubunda tek kısayol kalır: lig grubu açık başlar.
  // Seçim yapılmadıysa varsayılan: kulüp bilgisi sonradan geldiğinde de doğru grup açılır.
  const [choice, setActive] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const key = searchKey(query);
  const visible = key
    ? groups
        .map((g) => ({ ...g, links: g.links.filter((l) => searchKey(l.label).includes(key)) }))
        .filter((g) => g.links.length > 0)
    : groups;
  const active = choice ?? (hasClub ? "club" : "league");
  const shown = groups.some((g) => g.id === active) ? active : groups[0]?.id;
  return (
    <nav aria-label="Hızlı erişim">
      <PinnedLinks
        userId={userId}
        pending={pending}
        links={groups
          .flatMap((g) => g.links)
          .filter((l) => !l.feature || isFeatureReady(l.feature))}
      />
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-lg font-bold">Hızlı erişim</h2>
        <label className="flex min-h-11 w-full items-center gap-2 rounded-xl border border-border bg-surface px-3 text-muted focus-within:border-home sm:w-64">
          <Search size={17} aria-hidden="true" />
          <input
            type="search"
            aria-label="Kısayol ara"
            placeholder="Kısayol ara"
            className="min-w-0 flex-1 bg-transparent text-base text-foreground outline-none placeholder:text-muted sm:text-sm"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setQuery("");
            }}
          />
        </label>
      </div>
      {key && (
        <p role="status" className="mb-2 text-sm text-muted">
          {visible.length
            ? visible.reduce((n, g) => n + g.links.length, 0) + " kısayol bulundu"
            : "Kısayol bulunamadı."}
        </p>
      )}
      {!key && (
        <div
          role="group"
          aria-label="Kısayol grubu"
          className="mb-2 flex rounded-lg border border-border bg-surface p-1 md:hidden"
        >
          {groups.map((g) => (
            <button
              key={g.id}
              type="button"
              aria-pressed={g.id === shown}
              onClick={() => setActive(g.id)}
              className={cn(
                "relative flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-md px-1 text-sm font-semibold",
                g.id === shown ? "bg-surface-2 text-foreground" : "text-muted",
              )}
            >
              {g.label}
              {g.links.some((l) => pending?.has(l.to)) && <PendingDot />}
            </button>
          ))}
        </div>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        {visible.map((g) => (
          <section
            key={g.id}
            aria-label={g.label}
            className={cn(!key && g.id !== shown && "hidden md:block")}
          >
            <h3 className={cn("mb-2 text-sm font-semibold text-muted", !key && "hidden md:block")}>
              {g.label}
            </h3>
            <ul className="grid grid-cols-3 gap-2 min-[390px]:grid-cols-4">
              {g.links.map((l) => {
                const soon = l.feature && !isFeatureReady(l.feature);
                return (
                  <li key={l.to}>
                    <Link
                      to={l.to}
                      className="menu-action relative flex h-full min-h-[4.5rem] flex-col items-center justify-center gap-1 rounded-lg border border-border bg-surface px-1 py-2 text-center text-xs font-medium hover:bg-surface-2 [&_svg]:size-5 [&_svg]:text-home"
                    >
                      {l.icon}
                      <span className="leading-tight break-words hyphens-auto">{l.label}</span>
                      {soon && (
                        <Badge variant="outline" className="px-1 py-0 text-[11px] leading-4">
                          Yakında
                        </Badge>
                      )}
                      {pending?.has(l.to) && <PendingDot className="absolute top-1.5 right-1.5" />}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </nav>
  );
}

const TOP_ROWS = 5;

/** Mini puan tablosu: ilk 5 ve (dışındaysa) kendi kulübün. */
export function MiniStandings({
  rows,
  previous,
  clubs,
  ownClubId,
}: {
  rows: StandingRow[];
  previous?: ReadonlyMap<string, number>;
  clubs: Map<string, Club>;
  ownClubId: string | null;
}) {
  const shown = rows.filter((r) => r.position <= TOP_ROWS || r.clubId === ownClubId);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Puan tablosu</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        {shown.length === 0 ? (
          <p className="text-sm text-muted">Tablo henüz oluşmadı.</p>
        ) : (
          <StandingsTable previous={previous} rows={shown} clubs={clubs} ownClubId={ownClubId} />
        )}
        <Link
          to="/fixtures?view=table"
          className="flex min-h-11 items-center justify-between rounded-md px-1 text-sm text-home"
        >
          Tüm tablo <ChevronRight className="size-4" aria-hidden />
        </Link>
      </CardContent>
    </Card>
  );
}
