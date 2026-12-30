import { useRivalries } from "@/hooks/queries";
export function useDerby(home?: string, away?: string) {
  const { data } = useRivalries();
  return (
    !!home &&
    !!away &&
    home !== away &&
    !!data?.rivalries.some((r) => r.derby && r.clubIds.includes(home) && r.clubIds.includes(away))
  );
}
