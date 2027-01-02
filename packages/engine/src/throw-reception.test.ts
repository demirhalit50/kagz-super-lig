import { expect, it } from "vitest";
import { simulateMatch } from "./simulate";
import { makeStartingTeams } from "./test-helpers";

/** Topun alıcıya ulaştığı sayılan uzaklık (konum birimi, 1,3 m). */
const REACH = 13;

// Önce tek maçın iki anına bağlıydı; motor olayları değişince o anlar kayboluyordu. Oran motor
// 0.66.0'da ve 0.67.0'da ~%87 (4200 taç).
it("iki kanatta taçtan sonraki kısa pas, sonraki vuruştan önce kayıtlı alıcıya ulaşır", () => {
  const teams = makeStartingTeams("league", 12);
  const wings = { sol: [0, 0], sağ: [0, 0] } as Record<"sol" | "sağ", [number, number]>;
  for (let g = 0; g < 14; g++) {
    const { events, frames, lineups } = simulateMatch(
      teams[g % 12]!,
      teams[(g + 5) % 12]!,
      `tac:${g}`,
      { substitutions: false },
    );
    events.forEach((e, i) => {
      if (e.type !== "pass" || events[i - 1]?.type !== "throwIn" || !e.side) return;
      const next = events[i + 1];
      if (!e.targetPlayerId || next?.playerId !== e.targetPlayerId) return;
      const side = e.side;
      const j = lineups[side].find((p) => p.playerId === e.targetPlayerId)!.slot * 2;
      const samples = frames.slice(Math.ceil(e.t * 2), Math.ceil(next.t * 2));
      if (!samples.length) return;
      const nearest = Math.min(
        ...samples.map((f) => Math.hypot(f.ball[0] - f[side][j]!, f.ball[1] - f[side][j + 1]!)),
      );
      const wing = wings[events[i - 1]!.snapshot.ball[1] < 340 ? "sol" : "sağ"];
      wing[0]++;
      if (nearest <= REACH) wing[1]++;
    });
  }
  for (const [passes, reached] of Object.values(wings)) {
    expect(passes).toBeGreaterThan(100);
    expect(reached / passes).toBeGreaterThan(0.8);
  }
}, 60000);
