import { useMemo, type RefObject } from "react";
import { useElementSize } from "@/hooks/useElementSize";
import { stageLayout, type StageLayout } from "./stage-layout";

/** Telefonun tam ekran sahnesi (`index.css` › `.landscape-stage` medya sorgusuyla aynı). */
const PHONE_STAGE_QUERY = "(max-width: 767px), (max-height: 500px)";

/**
 * Sahnenin ölçülen boyutuna göre düzeni (bkz. `stageLayout`). Ölçüm yokken ve masaüstünde `tall`:
 * CSS'teki varsayılan düzen.
 */
export function useStageLayout(ref: RefObject<HTMLElement | null>): StageLayout {
  const size = useElementSize(ref);
  return useMemo(() => {
    if (!size) return { mode: "tall" };
    const phoneStage =
      !!ref.current?.closest(".landscape-stage") &&
      typeof window.matchMedia === "function" &&
      window.matchMedia(PHONE_STAGE_QUERY).matches;
    return stageLayout(size.width, size.height, phoneStage);
  }, [size, ref]);
}
