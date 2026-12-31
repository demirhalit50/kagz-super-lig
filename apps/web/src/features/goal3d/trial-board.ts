import { ACTION_LEAD, shotPosition, type ClipAction } from "./clip";
import type { PlayFrame } from "./play-track";
import type { GoalScene, SceneOptions, RenderState } from "./scene";

// CPU perspektif kamerası. Dünya eksenleri: kale yönü, taç yönü, yükseklik (m).
type V = [number, number, number];
type Point = { x: number; y: number; scale: number; depth: number };
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const tau = 2 * Math.PI;
// İşlemci görünümünde de vuruşun aynı tepki ve temas saatlerini kullan.
// İkinci hamle başladığında önceki kurtarışın toparlanması sona erer.
export function keeperMotion(
  actions: ClipAction[],
  side: ClipAction["side"],
  t: number,
  z: number,
) {
  let selected: ClipAction | undefined;
  let start = -Infinity;
  for (const a of actions) {
    if (a.slot !== 0 || a.side !== side || !a.reach) continue;
    if (!["dive", "concede", "catch", "keeperBlock"].includes(a.kind)) continue;
    const hit = a.t + ACTION_LEAD[a.kind];
    const react = a.reactAt ?? a.t;
    if (react >= hit || t < react || t > hit + 1.08 || react < start) continue;
    selected = a;
    start = react;
  }
  if (!selected?.reach) return;
  const hit = selected.t + ACTION_LEAD[selected.kind];
  const age = t - hit;
  const smooth = (u: number) => {
    const v = clamp(u, 0, 1);
    return v * v * (3 - 2 * v);
  };
  const push = smooth((t - start) / (hit - start));
  const fall = smooth(age / 0.39);
  const recovery = 1 - smooth((age - 0.39) / 0.69);
  const weight = push * recovery;
  const aim = selected.toward;
  const lateral = aim ? aim.z + 34 - z : (selected.reach.side ?? 0) * selected.reach.lateral;
  const height = selected.reach.interceptHeight ?? selected.reach.height;
  const jump = selected.missMove === "jump" || (Math.abs(lateral) < 0.7 && height > 1.9);
  const low = height < 0.75;
  const stretch = jump ? 0 : clamp((selected.reach.lateral - 0.25) / 1.1, 0, 1);
  const sign = Math.sign(lateral);
  const angle = sign * stretch * weight * ((low ? 1.44 : 1.06) + (low ? 0.06 : 0.44) * fall);
  const lift = clamp(height - (jump ? 2.04 : 1.55), 0, 0.68);
  const drop = low ? 0.52 : 0.09;
  const hip = 0.93 + weight * ((lift - drop * stretch) * (1 - fall) - 0.69 * stretch * fall);
  const drift = sign * Math.min(1.5, Math.max(0, Math.abs(lateral) - 1.14)) * weight;
  return { angle, hip, drift, weight, jump, low, sign };
}

export function trialBoard(
  canvas: HTMLCanvasElement,
  actions: ClipAction[],
  options?: Pick<SceneOptions, "home" | "away" | "lineup" | "goalX" | "scorer">,
): GoalScene {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw Error("Tarayıcı çizim alanı açamadı.");
  const g = ctx;
  // Seyircileri her karede ayrı ayrı çizmek yerine iki takım için birer doku.
  function terrace(kit: string) {
    const tile = document.createElement("canvas");
    tile.width = 432;
    tile.height = 256;
    const paint = tile.getContext("2d")!;
    paint.fillStyle = "#132943";
    paint.fillRect(0, 0, 432, 256);
    let seed = 19;
    const sample = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let row = 0; row < 24; row++) {
      const y = row * 11;
      for (let i = 0; i < 36; i++) {
        const x = i * 12 + sample() * 3;
        if (i === 13 || i === 14 || sample() < 0.07) continue;
        const r = sample();
        paint.fillStyle = r < 0.13 ? "#adc4ce" : r < 0.32 ? "#102239" : r < 0.52 ? "#426083" : kit;
        paint.fillRect(x, y + 4, 9, 9);
        paint.fillStyle = sample() < 0.6 ? "#9b7159" : "#473838";
        paint.fillRect(x + 2, y, 5, 5);
        paint.fillStyle = "#191e2a";
        paint.fillRect(x + 2, y, 5, 2);
      }
    }
    return g.createPattern(tile, "repeat")!;
  }
  const crowd = [
    terrace(options?.home.primary ?? "#105ac4"),
    terrace(options?.away.primary ?? "#e05a21"),
  ];
  const targets: { side: "home" | "away"; slot: number; x: number; y: number; radius: number }[] =
    [];
  const pose = Array.from({ length: 22 }, () => ({
    x: 0,
    z: 0,
    phase: 0,
    angle: 0,
    tempo: 0,
    brake: 0,
    bank: 0,
  }));
  let last = -1,
    tx = 52.5,
    tz = 34;
  function resize(w: number, h: number) {
    const scale = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
  }
  function render({
    frame,
    live,
    t,
    mode,
    snap,
    walkout,
    ceremony,
    ballHeight,
    swapped,
  }: RenderState) {
    targets.length = 0;
    if (!canvas.width || !canvas.height) return;
    const W = canvas.width,
      H = canvas.height;
    const rawX = frame.ball[0] / 10;
    const rawZ = frame.ball[1] / 10;
    const [sxBall, szBall] = shotPosition(actions, t, rawX - 52.5, rawZ - 34, swapped);
    const bx = sxBall + 52.5,
      bz = szBall + 34;
    const dt = t - last,
      cut = snap || dt <= 0 || dt > 0.55 || last < 0;
    last = t;
    const ease = cut ? 1 : 1 - Math.exp(-dt * 5);
    tx += (clamp(bx, 4, 101) - tx) * ease;
    tz += (clamp(bz, 4, 64) - tz) * ease;
    const high = mode === "stand",
      wide = mode === "wide",
      bench = mode === "homeBench" || mode === "awayBench",
      behind = mode === "behindGoal",
      close = mode === "close";
    const targetX = wide ? 52.5 : tx * 0.89 + 52.5 * 0.11,
      targetZ = wide ? 34 : tz;
    const cx = behind
      ? options?.goalX
        ? 118
        : -13
      : wide
        ? 52.5
        : bench
          ? mode === "homeBench"
            ? 43
            : 62
          : 52.5 + (tx - 52.5) * 0.63;
    const cz = behind
        ? 34
        : ceremony
          ? 58
          : walkout !== undefined
            ? 23
            : wide
              ? 128
              : bench
                ? 73
                : high
                  ? 88
                  : 79,
      cy = ceremony
        ? 2.6
        : walkout !== undefined
          ? 4
          : wide
            ? 65
            : bench
              ? 2.05
              : high
                ? 32
                : behind
                  ? 7
                  : close
                    ? 12
                    : 17;
    const dx = targetX - cx,
      dz = targetZ - cz,
      dist = Math.hypot(dx, dz);
    const sx = -dz / dist,
      sz = dx / dist;
    const pitch = Math.atan2(cy - (bench ? 1.2 : 0.75), dist);
    const cp = Math.cos(pitch),
      sp = Math.sin(pitch);
    const f = behind
      ? W * 0.84
      : close
        ? W * clamp(dist / 32, 0.94, 2.1)
        : wide
          ? W * 0.76
          : bench
            ? W * 0.86
            : high
              ? W * 1.07
              : W * clamp(dist / 46, 0.82, 1.5);
    function project([x, z, y]: V): Point {
      const u = x - cx,
        v = z - cz,
        h = y - cy,
        forward = sz * u - sx * v;
      const depth = cp * forward - sp * h,
        scale = f / Math.max(0.1, depth);
      return {
        x: W * 0.5 + (sx * u + sz * v) * scale,
        y: H * 0.52 - (sp * forward + cp * h) * scale,
        depth,
        scale,
      };
    }
    const sky = g.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, "#86b6db");
    sky.addColorStop(0.48, "#deecec");
    sky.addColorStop(0.49, "#236046");
    sky.addColorStop(1, "#163e2a");
    g.fillStyle = sky;
    g.fillRect(0, 0, W, H);
    function shape(ps: V[], color: string | CanvasPattern, thick = 0) {
      let a = ps[ps.length - 1]!,
        d = project(a).depth;
      const clipped: Point[] = [];
      for (const b of ps) {
        const p = project(b);
        if (d < 0.5 !== p.depth < 0.5) {
          const k = (0.5 - d) / (p.depth - d);
          clipped.push(
            project([a[0] + k * (b[0] - a[0]), a[1] + k * (b[1] - a[1]), a[2] + k * (b[2] - a[2])]),
          );
        }
        if (p.depth >= 0.5) clipped.push(p);
        a = b;
        d = p.depth;
      }
      if (clipped.length < 2) return;
      g.beginPath();
      for (const p of clipped) g.lineTo(p.x, p.y);
      if (thick) {
        g.lineWidth = clamp(clipped[0]!.scale * thick, 0.7, W * 0.006);
        g.strokeStyle = color;
        g.stroke();
      } else {
        g.closePath();
        g.fillStyle = color;
        g.fill();
      }
    }
    const line = (a: V, b: V, width = 0.1, c = "#ecf7de") => {
      if (project(a).depth < 0.5 && project(b).depth < 0.5) return;
      shape([a, b], c, width);
    };
    const field = (x: number, z: number, w: number, h: number, c: string) =>
      shape(
        [
          [x, z, 0],
          [x + w, z, 0],
          [x + w, z + h, 0],
          [x, z + h, 0],
        ],
        c,
      );
    field(-9, -8, 123, 83, "#20563a");
    for (let i = 0; i < 20; i++) field(i * 5.25, 0, 5.25, 68, i % 2 ? "#358b48" : "#3e984f");
    for (let i = 0; i < 68; i += 0.75) field(0, i, 105, 0.36, "#ffffff06");
    const rect = (x: number, z: number, w: number, h: number) =>
      shape(
        [
          [x, z, 0],
          [x + w, z, 0],
          [x + w, z + h, 0],
          [x, z + h, 0],
          [x, z, 0],
        ],
        "#f1f7db",
        0.11,
      );
    rect(0, 0, 105, 68);
    line([52.5, 0, 0], [52.5, 68, 0]);
    function arc(x: number, z: number, r: number, start = 0, len = tau) {
      const pts: V[] = [];
      for (let i = 0; i <= 48; i++) {
        const a = start + (i * len) / 48;
        pts.push([x + r * Math.cos(a), z + r * Math.sin(a), 0]);
      }
      shape(pts, "#fffde9", 0.11);
    }
    arc(52.5, 34, 9.15);
    arc(52.5, 34, 0.13);
    for (const x of [0, 105]) {
      const s = x ? -1 : 1;
      rect(x, 13.84, s * 16.5, 40.32);
      rect(x, 24.84, s * 5.5, 18.32);
      arc(x + s * 11, 34, 0.14);
      arc(x + s * 11, 34, 9.15, (x ? Math.PI : 0) - 0.924, 1.848);
      for (const z of [0, 68]) {
        line([x, z, 0], [x, z, 1.5], 0.05);
        shape(
          [
            [x, z, 1.5],
            [x + 0.46, z, 1.36],
            [x, z, 1.15],
          ],
          "#ffbd26",
        );
      }
    }
    // Tribün sıraları ve saha kenarındaki reklam panoları.
    function stand(x: number, z: number, ux: number, uz: number, n: number) {
      const at = (q: number, h: number): V => [
        x + q * ux + h * uz * 0.85,
        z + q * uz - h * ux * 0.85,
        h,
      ];
      const edge = (q: number, h: number) => at(q + ((2 * q) / n - 1) * h * 0.85, h);
      const corners = [edge(0, 0), edge(n, 0), edge(n, 25), edge(0, 25)];
      const center = project(at(n / 2, 5)),
        right = project(at(n / 2 + 1, 5));
      const k = clamp(center.scale / 16, 0.14, 2);
      const pattern = crowd[x > 106 ? 1 : 0]!;
      const tilt = Math.atan2(right.y - center.y, right.x - center.x);
      pattern.setTransform(
        new DOMMatrix()
          .translate(center.x, center.y)
          .rotate((tilt * 180) / Math.PI)
          .scale(k),
      );
      shape(corners, pattern);
      for (const y of [1, 8, 16, 20]) line(edge(0, y), edge(n, y), 0.19, "#677d97");
      for (let q = 0; q < n; q += 10) {
        shape(
          [at(q, 0), at(q + 10, 0), at(q + 10, 1.1), at(q, 1.1)],
          q % 20 ? "#074c8c" : "#091d39",
        );
        const p = project(at(q + 5, 0.5)),
          l = project(at(q, 0.5)),
          r = project(at(q + 10, 0.5));
        if (p.depth < 4 || p.x < 0 || p.x > W || p.y < 0 || p.y > H || r.x <= l.x) continue;
        g.save();
        g.translate(p.x, p.y);
        g.rotate(Math.atan2(r.y - l.y, r.x - l.x));
        g.fillStyle = "#f6fcff";
        g.font = "bold " + p.scale * 0.63 + "px Arial";
        g.textAlign = "center";
        g.fillText(q % 20 ? "SÜPER LİG" : "KAGZ TV", 0, 0.22 * p.scale, (r.x - l.x) * 0.86);
        g.restore();
      }
    }
    stand(-7, -5, 1, 0, 119);
    if (behind) stand(112, 73, -1, 0, 119);
    stand(-7, 73, 0, -1, 78);
    stand(112, -5, 0, 1, 78);
    const draw: { depth: number; paint: () => void }[] = [];
    for (const x of [0, 105]) {
      const rear = x ? 107 : -2;
      draw.push({
        depth: project([x, 34, 0]).depth,
        paint: () => {
          const net = "#eaf5ff72";
          for (let i = 0; i <= 32; i++) {
            const z = 30.34 + (7.32 * i) / 32;
            line([rear, z, 0], [rear, z, 2.44], 0.022, net);
            line([rear, z, 2.44], [x, z, 2.44], 0.022, net);
          }
          for (let i = 0; i <= 12; i++) {
            const h = (i * 2.44) / 12;
            line([rear, 30.34, h], [rear, 37.66, h], 0.02, net);
            for (const z of [30.34, 37.66]) line([rear, z, h], [x, z, h], 0.02, net);
          }
          for (const z of [30.34, 37.66]) line([x, z, 0], [x, z, 2.44], 0.14, "white");
          line([x, 30.34, 2.44], [x, 37.66, 2.44], 0.14, "white");
        },
      });
    }
    function ellipse(a: Point, w: number, h: number, color: string) {
      g.beginPath();
      g.ellipse(a.x, a.y, w * a.scale, h * a.scale, 0, 0, tau);
      g.fillStyle = color;
      g.fill();
    }
    g.lineCap = "round";
    for (const side of ["home", "away"] as const) {
      const home = side === "home";
      for (let j = 0; j < 11; j++) {
        const q = pose[(home ? 0 : 11) + j]!,
          p = (live?.lineups ?? options?.lineup)?.[side][j];
        const x = frame[side][2 * j]! / 10,
          z = frame[side][2 * j + 1]! / 10;
        if (!Number.isFinite(x + z) || x < 0 || z < 0 || (p && live?.sentOff.has(p.playerId)))
          continue;
        const a = project([x, z, 0]);
        const vx = x - q.x,
          vz = z - q.z,
          length = Math.hypot(vx, vz);
        const speed = cut ? 0 : Math.min(1, length / dt / 5);
        const kick =
          walkout === undefined
            ? actions.find(
                (a) =>
                  a.side === side &&
                  a.slot === j &&
                  a.toward &&
                  ["kick", "kickLong", "keeperPass", "strike", "penaltyKick", "tackle"].includes(
                    a.kind,
                  ) &&
                  Math.abs(t - a.t - ACTION_LEAD[a.kind]) < 0.45,
              )
            : undefined;
        const move =
          j === 0 && walkout === undefined ? keeperMotion(actions, side, t, z) : undefined;
        const age = kick ? t - kick.t - ACTION_LEAD[kick.kind] : 1;
        const swingKick =
          age < -0.2 ? 0 : age < 0 ? Math.cos(age * 17) * 0.99 : Math.max(0, 1 - age / 0.38);
        const turn =
          walkout !== undefined
            ? Math.PI / 2
            : kick?.toward
              ? Math.atan2(kick.toward.z + 34 - z, kick.toward.x + 52.5 - x)
              : speed > 0.23
                ? Math.atan2(vz, vx)
                : Math.atan2(bz - z, bx - x);
        if (cut) {
          q.angle = turn;
          q.phase = j;
          q.tempo = q.bank = q.brake = 0;
        } else {
          const turnBy = Math.atan2(Math.sin(turn - q.angle), Math.cos(turn - q.angle));
          q.brake += (Math.max(0, q.tempo - speed) - q.brake) * Math.min(1, dt * 9);
          q.bank += (clamp(turnBy, -1, 1) * speed - q.bank) * Math.min(1, dt * 7);
          const limit = dt * (kick ? 12 : 9 - speed * 4);
          q.angle += clamp(turnBy * Math.min(1, dt * 10), -limit, limit);
          q.phase += Math.min(length, 0.38) * 2.75;
          q.tempo += (speed - q.tempo) * Math.min(1, dt * 8);
        }
        q.x = x;
        q.z = z;
        if (a.depth < 1 || a.x < -70 || a.x > W + 70 || a.y < 0 || a.y > H + a.scale * 2.3)
          continue;
        if (options)
          targets.push({
            side,
            slot: j,
            x: a.x,
            y: a.y - 0.9 * a.scale,
            radius: Math.max((12 * W) / Math.max(1, canvas.clientWidth), a.scale),
          });
        if (options?.scorer?.side === side && options.scorer.slot === j)
          ellipse(a, 0.58, 0.18, "#ffda45");
        ellipse(a, 0.43, 0.125, "#00172966");
        line([x, z, 0.01], [x + 0.65, z + 0.33, 0.01], 0.24, "#12263645");
        draw.push({
          depth: a.depth,
          paint: () => {
            const cs = Math.cos(q.angle),
              sn = Math.sin(q.angle),
              step = Math.sin(q.phase) * q.tempo;
            const kit = options?.[side];
            const shirt =
              j === 0
                ? home
                  ? "#f3ce32"
                  : "#2cd4ba"
                : (kit?.primary ?? (home ? "#1665ee" : "#fa4816"));
            const shade = j === 0 ? "#183539" : kit ? "#172033" : home ? "#082579" : "#a42611",
              shorts = kit?.secondary ?? (home ? "#ecf4ff" : "#20293c");
            const skin = ["#b9764b", "#754731", "#e1a678", "#87533a"][j % 4]!;
            const at = (ahead: number, side: number, y: number): V => [
              x + ahead * cs - (side + Math.max(0, y - 0.93) * q.bank * 0.23) * sn,
              z + ahead * sn + (side + Math.max(0, y - 0.93) * q.bank * 0.23) * cs,
              y,
            ];
            const hip = 0.93 + 0.052 * Math.abs(step) - 0.085 * q.brake,
              lean = 0.135 * q.tempo - 0.16 * q.brake + 0.08 * Math.abs(swingKick);
            const limb = (u: V, v: V, r: number, c: string) => {
              line(u, v, r + 0.024, "#0a112560");
              line(u, v, r, c);
            };
            if (move && move.weight > 0) {
              const { angle, weight, drift, sign, jump, low } = move;
              const sin = Math.sin(angle),
                cos = Math.cos(angle);
              const facing = x < 52.5 ? 1 : -1;
              const joint = (u: number, h: number, forward = 0): V => [
                x + facing * forward,
                z + drift + u * cos + h * sin,
                Math.max(0.08, move.hip + h * cos - u * sin),
              ];
              for (const s of [-1, 1]) {
                const knee = joint(s * 0.16, -0.42, 0.12);
                const toe = joint(s * 0.24, -0.84, -0.19 * weight);
                limb(joint(s * 0.11, 0), knee, 0.17, shorts);
                limb(knee, toe, 0.12, shirt);
                limb(toe, [toe[0] + facing * 0.17, toe[1], toe[2]], 0.105, "#191e28");
                const reach = jump || s === sign ? 1 : 0.78;
                const arm = weight * reach;
                const elbow = joint(s * (0.3 - 0.09 * arm), 0.18 + arm * 0.51, 0.18);
                const glove = joint(s * 0.18, 0.02 + arm * (low ? 0.91 : 1.02), 0.33);
                limb(joint(s * 0.17, 0.44), elbow, 0.13, shirt);
                limb(elbow, glove, 0.105, skin);
                ellipse(project(glove), 0.1, 0.12, "#fffdf1");
              }
              limb(joint(0, 0), joint(0, 0.1), 0.34, shorts);
              limb(joint(0, 0.11), joint(0, 0.46), 0.36, shirt);
              ellipse(project(joint(0, 0.66, 0.06)), 0.132, 0.15, skin);
              ellipse(project(joint(0, 0.76, 0.04)), 0.12, 0.09, "#241e20");
              return;
            }
            const near = cs * (cz - z) - sn * (cx - x) > 0 ? 1 : -1;
            function half(s: number) {
              const swing =
                  s * step * (1 - Math.abs(swingKick)) +
                  (s === (kick?.kick?.foot ?? 1) ? swingKick : 0),
                lift = Math.max(0, -s * Math.cos(q.phase)) * q.tempo;
              const knee = at(0.095 + swing * 0.245, s * 0.106, 0.52 + 0.12 * lift);
              const foot = at(
                swing * 0.46 - 0.19 * lift,
                s * 0.123,
                0.095 +
                  0.29 * lift +
                  (kick && age > 0 && s === (kick.kick?.foot ?? 1)
                    ? Math.sin(Math.PI * clamp(age / 0.38, 0, 1)) *
                      (kick.kind === "kick" ? 0.12 : 0.36)
                    : 0),
              );
              limb(at(0, 0.083 * s, hip), knee, 0.176, shorts);
              limb(knee, foot, 0.12, shirt);
              limb(
                foot,
                [foot[0] + cs * 0.18, foot[1] + sn * 0.18, foot[2] - 0.03],
                0.102,
                j % 3 ? "#181d27" : "#f7eb5a",
              );
              const elbow = at(
                lean - 0.12 - 0.28 * swing,
                s * 0.295,
                hip + 0.24 + 0.09 * Math.abs(swing),
              );
              limb(at(lean, 0.19 * s, hip + 0.43), elbow, 0.135, shirt);
              limb(
                elbow,
                at(lean + 0.045 - 0.37 * swing, s * 0.295, hip + 0.031 + 0.29 * Math.abs(swing)),
                0.088,
                skin,
              );
            }
            half(-near);
            limb(at(0, 0, hip), at(0, 0, hip + 0.045), 0.38, shorts);
            limb(at(0.01, 0, hip + 0.12), at(lean, 0, hip + 0.425), 0.385, shade);
            line(at(0.01, 0, hip + 0.12), at(lean, 0, hip + 0.44), 0.342, shirt);
            line(at(lean, -0.16, hip + 0.44), at(lean, 0.16, hip + 0.44), 0.185, shirt);
            half(near);
            ellipse(project(at(lean + 0.037, 0, hip + 0.666)), 0.124, 0.155, skin);
            ellipse(project(at(lean + 0.012, 0, hip + 0.747)), 0.127, 0.09, "#241e20");
            const number = project(at(lean * 0.6, 0, hip + 0.276));
            if (a.scale > 10 && j) {
              g.fillStyle = kit?.numberColor ?? "white";
              g.textAlign = "center";
              g.font = "bold " + a.scale * 0.21 + "px Arial";
              g.fillText(String(p?.shirtNumber ?? j + 1), number.x, number.y + 0.08 * a.scale);
            }
          },
        });
      }
    }
    if (walkout === undefined && !(frame as PlayFrame).hidden) {
      const b = project([bx, bz, 0.12 + Math.max(0, ballHeight)]);
      ellipse(project([bx, bz, 0]), 0.17, 0.06, "#001c3170");
      draw.push({
        depth: b.depth - 0.17,
        paint: () => {
          ellipse(b, 0.158, 0.158, "#11202f");
          ellipse(b, 0.131, 0.131, "white");
          ellipse(b, 0.047, 0.047, "#102438");
        },
      });
    }
    draw.sort((a, b) => b.depth - a.depth);
    for (const o of draw) o.paint();
  }
  return {
    resize,
    render,
    pick(x, y) {
      const px = (x * canvas.width) / canvas.clientWidth,
        py = (y * canvas.height) / canvas.clientHeight;
      let best = Infinity,
        hit = null;
      for (const target of targets) {
        const dist = Math.hypot(px - target.x, py - target.y);
        if (dist <= target.radius && dist < best) {
          best = dist;
          hit = { side: target.side, slot: target.slot };
        }
      }
      return hit;
    },
    dispose() {
      canvas.width = 0;
    },
  };
}
