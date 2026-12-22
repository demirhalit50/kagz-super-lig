import { MathUtils } from "three";

const ramp = MathUtils.smoothstep;
const clamp = MathUtils.clamp;

// Klipten bağımsız üst gövde hareketleri. Saat maç saniyesi, mesafe metre.
// Sadece oyuncunun bildiği mevcut durum kullanılır. İleri olay aranmaz.
export class MatchPosture {
  scan = 0;
  call = 0;
  recover = 0;
  mark = 0;
  pivot = 0;
  ready = 0;
  private lastYaw = 0;
  private offset = 0;
  private period = 8;

  constructor(id: string) {
    this.identify(id);
  }

  identify(id: string) {
    let seed = 17;
    for (const c of id) seed = (Math.imul(seed, 31) + c.charCodeAt(0)) >>> 0;
    this.offset = (seed % 997) / 997;
    this.period = 6.4 + ((seed >>> 10) % 47) / 10;
    this.scan = this.call = this.recover = this.mark = this.pivot = this.ready = 0;
  }

  update(
    t: number,
    dt: number,
    snap: boolean,
    yaw: number,
    speed: number,
    distance: number,
    fatigue: number,
    defending: boolean,
    keeper: boolean,
    free: boolean,
    inPossession: boolean,
  ) {
    const delta = yaw - this.lastYaw;
    this.lastYaw = yaw;
    if (!snap && dt <= 0) return;
    const follow = snap ? 1 : -Math.expm1(-dt * 10);
    const phase = t + this.offset * this.period;
    const cycle = Math.floor(phase / this.period);
    const age = phase - cycle * this.period;
    const side = cycle % 2 ? -1 : 1;
    const slow = 1 - ramp(speed, 0.45, 2.4);
    const near = 1 - ramp(distance, 4, 14);
    const look = ramp(age, 0, 0.29) * (1 - ramp(age, 0.43, 0.81));
    const signal = ramp(age, 1.8, 2.15) * (1 - ramp(age, 2.55, 2.94));
    const eligible = free && !keeper;
    const request = eligible && inPossession && !defending && cycle % 3 !== 0;
    const scan = eligible ? side * look * (1 - near) * (1 - ramp(speed, 3, 6)) : 0;
    const arm = request
      ? side *
        signal *
        ramp(distance, 6, 12) *
        (1 - ramp(distance, 23, 30)) *
        (1 - ramp(speed, 3.2, 5.8))
      : 0;
    const rest = eligible
      ? slow * (1 - near) * fatigue * ramp(age, 3.1, 4) * (1 - ramp(age, 5.2, 6.2))
      : 0;
    const guard = eligible && defending ? near * (1 - ramp(speed, 2, 4.5)) : 0;
    const yawRate = snap ? 0 : Math.atan2(Math.sin(delta), Math.cos(delta)) / Math.max(dt, 0.001);
    const pivot = eligible ? slow * clamp(yawRate / 3.8, -1, 1) : 0;
    this.scan += (scan - this.scan) * follow;
    this.call += (arm - this.call) * follow;
    this.recover += (rest - this.recover) * follow;
    this.mark += (guard - this.mark) * follow;
    this.pivot += (pivot - this.pivot) * follow;
    this.ready +=
      ((free && keeper ? slow * (1 - ramp(distance, 12, 26)) : 0) - this.ready) * follow;
  }
}
