import {
  PITCH_LENGTH as L,
  PITCH_WIDTH as W,
  type MatchEvent,
  type MatchLineups,
  type PositionFrame,
  type Side,
} from "@kagz/shared";

/** Oyuncunun sahada kaldığı bir dönem: dizilim yuvası ve maç saati (saniye) aralığı. */
export interface OnPitchSpell {
  slot: number;
  from: number;
  to: number;
}

export interface PlayerSpells {
  side: Side;
  spells: OnPitchSpell[];
}

/**
 * Oyuncuların sahada kaldığı dönemler: ilk on bir 0. saniyeden, oyuna giren çıkanın yuvasında
 * değişiklik anından başlar; oyundan çıkınca ya da kırmızı kart görünce biter.
 */
export function pitchSpells(
  lineups: Pick<MatchLineups, "home" | "away" | "bench">,
  events: MatchEvent[],
): Map<string, PlayerSpells> {
  const out = new Map<string, PlayerSpells>();
  const open = new Map<string, OnPitchSpell>();
  const start = (id: string, side: Side, slot: number, t: number) => {
    const spell = { slot, from: t, to: Infinity };
    const entry = out.get(id) ?? { side, spells: [] };
    entry.spells.push(spell);
    out.set(id, entry);
    open.set(id, spell);
  };
  const end = (id: string | null, t: number) => {
    const spell = id ? open.get(id) : undefined;
    if (!spell || !id) return;
    spell.to = t;
    open.delete(id);
  };

  for (const side of ["home", "away"] as const) {
    for (const p of lineups[side]) start(p.playerId, side, p.slot, 0);
  }
  for (const e of events) {
    if (!e.side) continue;
    if (e.type === "redCard") end(e.playerId, e.t);
    if (e.type !== "substitution" || !e.playerId || !e.targetPlayerId) continue;
    const outgoing = open.get(e.targetPlayerId);
    if (!outgoing) continue;
    end(e.targetPlayerId, e.t);
    start(e.playerId, e.side, outgoing.slot, e.t);
  }
  return out;
}

export const HEAT_COLS = 21;
export const HEAT_ROWS = 14;

export interface HeatGrid {
  /** `HEAT_ROWS` × `HEAT_COLS` hücre, satır satır; 0–1 arası (en yoğun hücre 1). */
  cells: number[];
  /** Hesaba giren konum örneği sayısı. */
  samples: number;
}

/** Hafif yumuşatma çekirdeği (1-2-1): tek tük örnekler nokta nokta görünmesin. */
const KERNEL = [1, 2, 1] as const;

/**
 * Isı haritası: oyuncunun sahada olduğu her konum örneği (saniyede 2) bir hücreye düşer, sonra
 * hafifçe yumuşatılıp en yoğun hücreye göre 0–1'e ölçeklenir. Koordinatlar sahanınkiyle aynıdır
 * (ev sahibi sağa hücum eder).
 */
export function heatGrid(frames: PositionFrame[], side: Side, spells: OnPitchSpell[]): HeatGrid {
  const raw = new Array<number>(HEAT_COLS * HEAT_ROWS).fill(0);
  let samples = 0;
  for (const f of frames) {
    const spell = spells.find((s) => f.t >= s.from && f.t < s.to);
    if (!spell) continue;
    const coords = f[side];
    const x = coords[spell.slot * 2];
    const y = coords[spell.slot * 2 + 1];
    if (x === undefined || y === undefined) continue;
    const c = Math.min(HEAT_COLS - 1, Math.max(0, Math.floor((x / L) * HEAT_COLS)));
    const r = Math.min(HEAT_ROWS - 1, Math.max(0, Math.floor((y / W) * HEAT_ROWS)));
    raw[r * HEAT_COLS + c]! += 1;
    samples++;
  }

  const smooth = new Array<number>(raw.length).fill(0);
  let max = 0;
  for (let r = 0; r < HEAT_ROWS; r++) {
    for (let c = 0; c < HEAT_COLS; c++) {
      let sum = 0;
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          const rr = r + dr;
          const cc = c + dc;
          if (rr < 0 || rr >= HEAT_ROWS || cc < 0 || cc >= HEAT_COLS) continue;
          sum += raw[rr * HEAT_COLS + cc]! * KERNEL[dr + 1]! * KERNEL[dc + 1]!;
        }
      }
      smooth[r * HEAT_COLS + c] = sum;
      if (sum > max) max = sum;
    }
  }
  return { cells: max > 0 ? smooth.map((v) => v / max) : smooth, samples };
}
