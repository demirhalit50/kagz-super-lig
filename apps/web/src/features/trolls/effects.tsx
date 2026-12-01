import { QueryClientContext } from "@tanstack/react-query";
import { PINK_KIT, type TrollEffect } from "@kagz/shared";
import { useContext } from "react";
import { useActiveTrolls } from "@/hooks/queries";

/**
 * Etkin trollerin görünüşe uygulanması. Troller oyunu etkilemez; yalnızca rozet, isim,
 * stadyum adı ve 2D sahadaki forma rengi değişir.
 */

type Kind = TrollEffect["kind"];

/** Kulübe uygulanan etkin trol (yoksa undefined). */
export function useClubTroll(clubId: string | undefined, kind: Kind): TrollEffect | undefined {
  const effects = useActiveTrolls();
  return clubId
    ? effects.data?.find((e) => e.kind === kind && e.targetClubId === clubId)
    : undefined;
}

/** Oyuncunun lakabı (yoksa undefined). */
export function usePlayerNickname(playerId: string): string | undefined {
  const effects = useActiveTrolls();
  return (
    effects.data?.find((e) => e.kind === "playerNickname" && e.playerId === playerId)?.text ??
    undefined
  );
}

function NickTagInner({ playerId }: { playerId: string }) {
  const nick = usePlayerNickname(playerId);
  if (!nick) return null;
  return (
    <span className="ml-1.5 inline-block rounded bg-warning/15 px-1.5 text-xs font-semibold text-warning">
      “{nick}”
    </span>
  );
}

/** Oyuncu adının yanındaki lakap. Sorgu istemcisi yoksa (yalın testler) hiçbir şey çizmez. */
export function NickTag({ playerId }: { playerId: string }) {
  const qc = useContext(QueryClientContext);
  return qc ? <NickTagInner playerId={playerId} /> : null;
}

/** Amblemin üstüne çizilen karalama. */
export function Scribble() {
  return (
    <svg
      viewBox="0 0 48 36"
      role="img"
      aria-label="Amblem karalanmış"
      className="pointer-events-none absolute inset-0 size-full"
      preserveAspectRatio="none"
    >
      <path
        d="M3 8 C12 2 18 30 26 6 S40 32 45 10 M5 28 C14 18 22 34 30 20 S42 14 46 26"
        fill="none"
        stroke="#111"
        strokeWidth={2.5}
        strokeLinecap="round"
        opacity={0.75}
      />
    </svg>
  );
}

/** 2D saha için forma renkleri: pembe forma trolü olan takım pembe giyer. */
export function useKitColors(homeClubId: string | undefined, awayClubId: string | undefined) {
  const home = useClubTroll(homeClubId, "pinkKit");
  const away = useClubTroll(awayClubId, "pinkKit");
  return {
    ...(home ? { home: PINK_KIT.primary } : {}),
    ...(away ? { away: PINK_KIT.primary } : {}),
  };
}
