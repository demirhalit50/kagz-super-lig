import { mirrorAir } from "./aerial";
import { driveHeight } from "./strike";
import { planCover } from "./cover";
import { planFootwork } from "./duels";
import type { MatchEvent, MatchLineups, PositionFrame } from "@kagz/shared";
import { eventCountAt } from "../match/replay";
import { ballHeight, clipActions, shotFlights } from "./clip";

// Hareket zamanları sunucunun gönderdiği kısa tamponda hesaplanır. Skor, ses ve tribün
// tepkisi için bu tampon değil, MatchStage'in ortak saate kadar açtığı olaylar kullanılır.
export function motionWindow(
  events: MatchEvent[],
  initial: MatchLineups | null,
  frames: PositionFrame[],
  interval: number,
  second: number,
  swapped: boolean,
) {
  // Geriye doğru bekleyen duran toplar ve kadro değişiklikleri de hesaba katılır.
  const start = second - 10;
  const end = second + 5;
  const { actions, contacts } = planFootwork(
    events,
    initial,
    frames,
    interval,
    start,
    end,
    clipActions(events, initial, { start, end }),
  );
  const recent = events.slice(
    Math.max(0, eventCountAt(events, start) - 1),
    eventCountAt(events, end + 2),
  );
  const flights = shotFlights(recent, actions);
  if (swapped) {
    for (const a of actions) {
      if (a.air) a.air = mirrorAir(a.air);
      if (a.stance)
        a.stance = { ...a.stance, x: -a.stance.x, z: -a.stance.z, yaw: a.stance.yaw + Math.PI };
      if (a.saveOrigin) a.saveOrigin = { x: -a.saveOrigin.x, z: -a.saveOrigin.z };
      if (a.toward) a.toward = { x: -a.toward.x, z: -a.toward.z };
    }
  }
  return {
    actions,
    cover: planCover(events, initial, frames, interval, second),
    contacts,
    height(t: number, frame: PositionFrame) {
      const recorded = (frame.ballHeight ?? 0) / 10;
      for (const [release, end, path] of flights.values())
        if (path && t >= (path.cross?.start ?? release) && t <= end) return driveHeight(path, t);
      const i = eventCountAt(recent, t) - 1;
      const e = recent[i];
      const next = recent[i + 1];
      if (next?.type === "shot" && t >= (flights.get(next.seq)?.[0] ?? Infinity))
        return ballHeight(recent, t, recorded, flights);
      if (!e) return recorded;
      if (
        (e.type === "shot" && recent[i + 1]) ||
        (recent[i - 1]?.type === "shot" && (e.type === "goal" || e.type === "save"))
      ) {
        return ballHeight(recent, t, recorded, flights);
      }
      return recorded;
    },
  };
}
