import type {
  Attributes,
  MatchEvent,
  MatchLineups,
  MatchStats,
  Position,
  PositionFrame,
  Score,
  Tactic,
} from "@kagz/shared";

/** Motora giren oyuncu. Yalnızca görünen değerler; gizli değerler (PO, GK, yaşlanma) GİRMEZ. */
export interface EnginePlayer {
  id: string;
  name: string;
  shirtNumber: number | null;
  position: Position;
  age: number;
  attributes: Attributes;
}

/** Motora giren takım. */
export interface EngineTeam {
  /** Yalnızca çıktıya etiket olarak kopyalanır; motor mantığında KULLANILMAZ. */
  meta?: { id: string; name: string; owner?: string | null };
  players: EnginePlayer[];
  tactic: Tactic;
}

/**
 * Denge ayarları. Sunucu bunları `settings` tablosundan okuyup verir.
 * Motor yalnızca varsayılanları bilir.
 */
export interface EngineConfig {
  /** Ev sahibi başarı olasılıklarına eklenen sabit pay (ör. 0,015 = +1,5 puan). */
  homeAdvantage: number;
  /** Tüm şutların xG'sine uygulanan genel çarpan (denge ayarı). */
  xgMultiplier: number;
  /** Maç süresi (saniye). */
  matchLengthSeconds: number;
  /** Konum örnekleme aralığı (saniye). 0,5 = saniyede 2 örnek. */
  frameIntervalSeconds: number;
  /**
   * Konum örneklerini üret. Maçlar her zaman `true` ile oynanır; yalnızca toplu denge
   * simülasyonları hız için kapatır. Sonucu (skor, olaylar) ETKİLEMEZ.
   */
  recordFrames: boolean;
}

export const DEFAULT_ENGINE_CONFIG: EngineConfig = {
  homeAdvantage: 0.015,
  xgMultiplier: 0.92,
  matchLengthSeconds: 90 * 60,
  frameIntervalSeconds: 0.5,
  recordFrames: true,
};

export interface MatchResult {
  meta: { home: EngineTeam["meta"] | null; away: EngineTeam["meta"] | null; seed: string };
  score: Score;
  stats: MatchStats;
  lineups: MatchLineups;
  events: MatchEvent[];
  frames: PositionFrame[];
}
