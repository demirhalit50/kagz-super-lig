import type { MatchDecor } from "@kagz/shared";
import { createContext } from "react";

/**
 * Maçın donmuş stadyum süsleri (GAME_DESIGN › Kara market: stadyum süsleri): maç sayfası verir,
 * canlı 3D maç ve tam tekrar (`MatchStage` › `MatchPitch3D`) okur. null: süs yok ya da yüklenmedi;
 * 3D varsayılan panoları çizer.
 */
export const MatchDecorContext = createContext<MatchDecor | null>(null);
