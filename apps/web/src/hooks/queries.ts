import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";

/** Tüm sunucu verisi bu kancalardan gelir (TanStack Query + @kagz/shared istemcisi). */

export const useMe = () => useQuery({ queryKey: ["me"], queryFn: () => api.me() });

export const useClubs = () =>
  useQuery({ queryKey: ["clubs"], queryFn: () => api.listClubs(), staleTime: 5 * 60_000 });

export const useClub = (clubId: string | undefined) =>
  useQuery({
    queryKey: ["club", clubId],
    queryFn: () => api.getClub({ params: { clubId: clubId! } }),
    enabled: !!clubId,
  });

export const useTactic = (clubId: string | undefined) =>
  useQuery({
    queryKey: ["tactic", clubId],
    queryFn: () => api.getTactic({ params: { clubId: clubId! } }),
    enabled: !!clubId,
  });

export const useFixtures = (filter: { round?: number; clubId?: string } = {}) =>
  useQuery({ queryKey: ["fixtures", filter], queryFn: () => api.listFixtures({ query: filter }) });

export const useMatch = (fixtureId: string | undefined) =>
  useQuery({
    queryKey: ["match", fixtureId],
    queryFn: () => api.getMatch({ params: { fixtureId: fixtureId! } }),
    enabled: !!fixtureId,
  });

export const useMatchReplay = (fixtureId: string | undefined, enabled: boolean) =>
  useQuery({
    queryKey: ["replay", fixtureId],
    queryFn: () => api.getMatchReplay({ params: { fixtureId: fixtureId! } }),
    enabled: !!fixtureId && enabled,
    staleTime: Infinity,
  });

export const useAdminSettings = (enabled: boolean) =>
  useQuery({ queryKey: ["admin", "settings"], queryFn: () => api.adminListSettings(), enabled });
