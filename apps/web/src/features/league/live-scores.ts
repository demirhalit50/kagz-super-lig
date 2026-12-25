import type { Fixture, LiveRoundMatch } from "@kagz/shared";
import { useMemo } from "react";
import { useLiveRound } from "@/hooks/queries";

/**
 * Listedeki canlı haftanın anlık skorları, maça girmeden fikstürde görünsün diye. Kaynak maç
 * ekranındaki "Skorlar" paneliyle aynı (`useLiveRound`, birkaç saniyede bir yenilenir): her maçın
 * skoru kendi yayın saatiyle açılmış gollerdir, saatin ilerisi gelmez. Listede canlı maç yoksa
 * istek atılmaz; yayın bitince (409) boş döner ve satırlar fikstürün kendi skoruna döner.
 */
export function useRoundLiveScores(fixtures: readonly Fixture[]) {
  const liveId = fixtures.find((f) => f.status === "live")?.id ?? "";
  const round = useLiveRound(liveId, liveId !== "");
  return useMemo(() => {
    const byFixture = new Map<string, LiveRoundMatch>();
    if (!liveId || round.isError) return byFixture;
    for (const m of round.data?.matches ?? []) byFixture.set(m.fixtureId, m);
    return byFixture;
  }, [liveId, round.data, round.isError]);
}

/** Canlı skor bu maça mı ait (aynı kimlik, aynı ev sahibi ve konuk)? */
export function liveScoreOf(
  fixture: Fixture,
  scores: ReadonlyMap<string, LiveRoundMatch> | undefined,
): LiveRoundMatch | undefined {
  const m = scores?.get(fixture.id);
  return m && m.homeClubId === fixture.homeClubId && m.awayClubId === fixture.awayClubId
    ? m
    : undefined;
}

/** Canlı haftada, maçlar şu anki skorla biterse puan tablosu; canlı maç yoksa boş. */
export function useRoundLiveTable(fixtures: readonly Fixture[]) {
  const liveId = fixtures.find((f) => f.status === "live")?.id ?? "";
  const round = useLiveRound(liveId, liveId !== "");
  return liveId && !round.isError ? round.data?.standings?.rows : undefined;
}
