import { useState } from "react";
import { useQueries } from "@tanstack/react-query";
import type { Club, Fixture, GoalOfWeekWinner, MatchDetail } from "@kagz/shared";
import { api } from "@/lib/api";
import { useFixtures } from "@/hooks/queries";
import { SeasonReel } from "./SeasonReel";

type Teams = Map<string, Club>;
export function roundGoals(matches: MatchDetail[]) {
  const clips: GoalOfWeekWinner[] = [];
  for (const { fixture: f, events, lineups } of matches) {
    if (f.status !== "played" || f.forfeit || (f.competition ?? "league") !== "league") continue;
    for (const e of events) {
      if (e.type !== "goal" || !e.side || !e.playerId) continue;
      const home = e.side === "home";
      const player =
        lineups &&
        [
          ...lineups.home,
          ...lineups.away,
          ...(lineups.bench?.home ?? []),
          ...(lineups.bench?.away ?? []),
        ].find((p) => p.playerId === e.playerId);
      clips.push({
        season: f.season,
        week: f.round,
        candidate: {
          id: f.id + "-" + e.t,
          fixtureId: f.id,
          competition: "league",
          t: e.t,
          minute: e.minute,
          added: e.added,
          clubId: home ? f.homeClubId : f.awayClubId,
          opponentClubId: home ? f.awayClubId : f.homeClubId,
          playerId: e.playerId,
          playerName: player?.name ?? "Gol",
          assistName: null,
          difficulty: 0,
          votes: null,
        },
      });
    }
  }
  return clips;
}
function Film({ fixtures, clubs }: { fixtures: Fixture[]; clubs: Teams }) {
  const matches = useQueries({
    queries: fixtures.map((f) => ({
      queryKey: ["match", f.id],
      queryFn: () => api.getMatch({ params: { fixtureId: f.id } }),
      staleTime: 300000,
    })),
  });
  const [pick, setPick] = useState("");
  if (matches.some((m) => m.isPending)) return <p>Maçlar hazırlanıyor…</p>;
  const goals = roundGoals(matches.flatMap((m) => (m.data ? [m.data] : [])));
  const selected = goals.find((g) => g.candidate.id === pick);
  return (
    <>
      {matches.some((m) => m.isError) && (
        <p role="status">Bazı maçlar yüklenemedi. Erişilebilen kayıtlar gösteriliyor.</p>
      )}
      {goals.length ? (
        <>
          <select
            aria-label="Görüntü seç"
            className="min-h-11 w-full rounded bg-slate-900 p-2 text-white"
            value={pick}
            onChange={(e) => setPick(e.target.value)}
          >
            <option value="">Tüm goller · {goals.length} pozisyon</option>
            {goals.map(({ candidate: g }) => (
              <option key={g.id} value={g.id}>
                {clubs.get(g.clubId)?.name} · {g.minute}′ {g.playerName}
              </option>
            ))}
          </select>
          <SeasonReel key={pick} clubs={clubs} winners={selected ? [selected] : goals} weekly />
        </>
      ) : (
        <p>Bu haftada izlenebilir gol bulunamadı.</p>
      )}
    </>
  );
}
export function WeeklyFilm({ clubs }: { clubs: Teams }) {
  const { data = [], isLoading, isError } = useFixtures({ competition: "league" });
  const [key, setKey] = useState("");
  const rounds = new Map<string, Fixture[]>();
  for (const f of [...data].sort(
    (a, b) =>
      b.season - a.season || b.round - a.round || a.scheduledAt.localeCompare(b.scheduledAt),
  )) {
    if (f.status !== "played" || f.forfeit) continue;
    const k = f.season + " / " + f.round + ". hafta";
    const list = rounds.get(k) ?? [];
    list.push(f);
    rounds.set(k, list);
  }
  const active = rounds.has(key) ? key : [...rounds.keys()][0];
  return (
    <section className="grid min-w-0 gap-3 rounded-2xl border border-slate-700 bg-gradient-to-br from-slate-900 to-teal-950 p-4 text-white">
      <div className="text-xs font-bold tracking-widest text-teal-300">KAGZ TV / LİG ARŞİVİ</div>
      <h2 className="text-xl font-bold">Haftanın golleri</h2>
      {active ? (
        <>
          <select
            aria-label="Sezon ve hafta"
            className="min-h-11 rounded bg-slate-900 p-2"
            value={active}
            onChange={(e) => setKey(e.target.value)}
          >
            {[...rounds.keys()].map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
          <Film key={active} fixtures={rounds.get(active)!} clubs={clubs} />
        </>
      ) : (
        <p>
          {isLoading
            ? "Fikstür yükleniyor…"
            : isError
              ? "Fikstür alınamadı."
              : "Tamamlanmış lig maçı yok."}
        </p>
      )}
    </section>
  );
}
