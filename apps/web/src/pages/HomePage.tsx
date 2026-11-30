import type { Club, Fixture } from "@kagz/shared";
import { ShieldCheck } from "lucide-react";
import { Link } from "react-router-dom";
import { ClubBadge } from "@/components/ClubBadge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useClubs, useFixtures, useMe } from "@/hooks/queries";
import { formatKickoff } from "@/lib/format";
import { LoadingList, PageTitle } from "./common";

export function HomePage() {
  const me = useMe();
  const clubs = useClubs();
  const fixtures = useFixtures();
  const byId = new Map((clubs.data ?? []).map((c) => [c.id, c]));
  const myClub = me.data?.user?.clubId ? byId.get(me.data.user.clubId) : undefined;

  const all = fixtures.data ?? [];
  const results = all
    .filter((f) => f.status === "played")
    .slice(-6)
    .reverse();
  const nextRound = all.find((f) => f.status !== "played")?.round;
  const upcoming = all.filter((f) => f.round === nextRound);

  return (
    <div className="flex flex-col gap-4">
      <PageTitle>
        {me.data?.user ? `Hoş geldin, ${me.data.user.displayName}` : "KAGZ Süper Lig"}
      </PageTitle>

      {myClub && (
        <Link to="/club">
          <Card className="flex items-center gap-3 p-4 transition-colors hover:bg-surface-2">
            <ClubBadge club={myClub} size="lg" />
            <div>
              <div className="font-display text-lg font-bold">{myClub.name}</div>
              <div className="text-sm text-muted">{myClub.stadiumName}</div>
            </div>
          </Card>
        </Link>
      )}

      {fixtures.isLoading || clubs.isLoading ? (
        <LoadingList rows={3} />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>{nextRound ? `${nextRound}. hafta` : "Sıradaki maçlar"}</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-1">
              {upcoming.length === 0 && <p className="text-sm text-muted">Planlanmış maç yok.</p>}
              {upcoming.map((f) => (
                <FixtureRow key={f.id} fixture={f} clubs={byId} />
              ))}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Son sonuçlar</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-1">
              {results.length === 0 && <p className="text-sm text-muted">Henüz maç oynanmadı.</p>}
              {results.map((f) => (
                <FixtureRow key={f.id} fixture={f} clubs={byId} />
              ))}
            </CardContent>
          </Card>
        </div>
      )}

      <Link
        to="/log"
        className="flex min-h-11 items-center gap-2 self-start rounded-md px-1 text-sm text-muted hover:text-foreground"
      >
        <ShieldCheck className="size-4" aria-hidden /> İşlem kaydı: admin işlemleri herkese açık
      </Link>
    </div>
  );
}

export function FixtureRow({ fixture, clubs }: { fixture: Fixture; clubs: Map<string, Club> }) {
  const home = clubs.get(fixture.homeClubId);
  const away = clubs.get(fixture.awayClubId);
  return (
    <Link
      to={`/matches/${fixture.id}`}
      className="flex min-h-11 items-center gap-2 rounded-md px-2 text-sm hover:bg-surface-2"
    >
      <span className="flex flex-1 items-center justify-end gap-2 truncate text-right">
        <span className="truncate">{home?.name ?? "?"}</span>
        {home && <ClubBadge club={home} size="sm" />}
      </span>
      <span className="w-16 shrink-0 text-center font-display font-bold tabular-nums">
        {fixture.status === "live" ? (
          <span className="rounded bg-danger px-1.5 py-0.5 text-[10px] font-bold text-white">
            CANLI
          </span>
        ) : fixture.score ? (
          `${fixture.score.home} – ${fixture.score.away}`
        ) : (
          <span className="text-xs font-normal text-muted">
            {formatKickoff(fixture.scheduledAt).split(" ").slice(-1)}
          </span>
        )}
      </span>
      <span className="flex flex-1 items-center gap-2 truncate">
        {away && <ClubBadge club={away} size="sm" />}
        <span className="truncate">{away?.name ?? "?"}</span>
      </span>
    </Link>
  );
}
