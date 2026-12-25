/**
 * Sevinç ve baraj duruşları (Burak, 2026-12-22: "kutlamada çoğu aynı pozda"). Eskiden modeldeki iki
 * hazır hareket herkeste aynıydı. Burada her duruş kolların, gövdenin ve dizlerin hedefidir;
 * iskelete `football-pose.ts` uygular. Saf hesap: aynı an ve aynı oyuncu hep aynı duruşu verir.
 * Yönler oyuncunun kendi ekseninde: x sol, y yukarı, z ön. Saatler gerçek hareket saniyesi.
 */
export const SCORER_CHEERS = ["fists", "sky", "punch", "ears", "slide", "calm"] as const;
export const MATE_CHEERS = ["hug", "clap", "leap", "pump", "wave", "point"] as const;
export type Cheer = (typeof SCORER_CHEERS)[number] | (typeof MATE_CHEERS)[number];
export const CHEER_SECONDS = 4.6;

type Dir = [number, number, number];
export interface CheerPose {
  /** Üst kol ve ön kol yönleri. */
  left: { upper: Dir; fore: Dir };
  right: { upper: Dir; fore: Dir };
  /** Eğim (öne artı) ve dönüş (sola artı), radyan. */
  neck: [number, number];
  spine: [number, number];
  /** Yerden yükseklik (m), dizlerin kırılması, diz çökme (0–1). */
  hop: number;
  crouch: number;
  kneel: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const ramp = (a: number, b: number, v: number) => {
  const u = clamp((v - a) / (b - a), 0, 1);
  return u * u * (3 - 2 * u);
};
const wave = (s: number, rate: number, shift = 0) => Math.sin((s * rate + shift) * Math.PI * 2);

/** Sıçrama döngüsü: çök, uç, in. */
function jump(s: number, period: number, height: number) {
  const p = (((s / period) % 1) + 1) % 1;
  const air = clamp((p - 0.26) / 0.46, 0, 1);
  return {
    hop: height * 4 * air * (1 - air),
    crouch: Math.max(
      ramp(0, 0.2, p) * (1 - ramp(0.22, 0.32, p)),
      0.6 * (1 - ramp(0.72, 0.95, p)) * ramp(0.68, 0.74, p),
    ),
    up: ramp(0.12, 0.34, p) * (1 - 0.35 * ramp(0.7, 0.95, p)),
  };
}

/** Aynı kolun iki yanı: sağ kol solun aynasıdır. */
const both = (upper: Dir, fore: Dir) => ({
  left: { upper, fore },
  right: {
    upper: [-upper[0], upper[1], upper[2]] as Dir,
    fore: [-fore[0], fore[1], fore[2]] as Dir,
  },
});
const mirror = ({ left, right, ...rest }: CheerPose): CheerPose => {
  const flip = (a: { upper: Dir; fore: Dir }) => ({
    upper: [-a.upper[0], a.upper[1], a.upper[2]] as Dir,
    fore: [-a.fore[0], a.fore[1], a.fore[2]] as Dir,
  });
  return {
    ...rest,
    left: flip(right),
    right: flip(left),
    neck: [rest.neck[0], -rest.neck[1]],
    spine: [rest.spine[0], -rest.spine[1]],
  };
};

/** `s`: hareketin saniyesi; `seed`: oyuncunun kendi temposu (0–1). */
export function cheerPose(cheer: Cheer, s: number, seed: number): CheerPose {
  const still = { neck: [0, 0], spine: [0, 0], hop: 0, crouch: 0, kneel: 0 } as {
    neck: [number, number];
    spine: [number, number];
    hop: number;
    crouch: number;
    kneel: number;
  };
  const pace = 0.9 + 0.25 * seed;
  const pose = ((): CheerPose => {
    switch (cheer) {
      case "fists": {
        // Yumruklar sıkılı, göğüs önde: haykırır.
        const shake = 0.1 * wave(s, 2.6 * pace);
        return {
          ...still,
          ...both([0.72, -0.5 + shake, 0.42], [0.12, 0.86 + shake, 0.5]),
          neck: [-0.34, 0.12 * wave(s, 0.35, seed)],
          spine: [-0.2, 0],
          crouch: 0.22 + 0.12 * wave(s, 1.3 * pace),
        };
      }
      case "sky":
        // İki parmak gökte, başı yukarıda.
        return {
          ...still,
          ...both([0.34, 0.92, 0.14 + 0.05 * wave(s, 0.5)], [0.05, 0.99, 0.06]),
          neck: [-0.52, 0],
          spine: [-0.13, 0],
        };
      case "punch": {
        const j = jump(s, 1.2 / pace, 0.36);
        return {
          ...still,
          left: { upper: [0.5, -0.76, 0.12], fore: [0.1, 0.2, 0.95] },
          right: {
            upper: [-0.3, -0.5 + 1.5 * j.up, 0.35],
            fore: [-0.04, 0.35 + 0.65 * j.up, 0.7 - 0.6 * j.up],
          },
          neck: [-0.24, -0.15],
          spine: [-0.06, 0.22 * j.up],
          hop: j.hop,
          crouch: j.crouch,
        };
      }
      case "ears": {
        // Elini kulağına götürür: tribünü dinler; ortasında yan değiştirir.
        const p: CheerPose = {
          ...still,
          left: { upper: [0.72, -0.62, 0.2], fore: [0.62, -0.1, 0.72] },
          right: { upper: [-0.86, 0.3, 0.22], fore: [0.7, 0.72, 0.02] },
          neck: [-0.06, -0.34 + 0.08 * wave(s, 0.6)],
          spine: [-0.04, -0.2],
          crouch: 0.08,
        };
        return s < CHEER_SECONDS / 2 ? p : mirror(p);
      }
      case "slide": {
        const down = ramp(0.1, 0.55, s) * (1 - ramp(3.7, 4.4, s));
        return {
          ...still,
          ...both(
            [0.86, 0.16 + 0.3 * wave(s, 0.4), 0.14],
            [0.62, 0.74 + 0.08 * wave(s, 1.9), 0.18],
          ),
          neck: [-0.36, 0],
          spine: [-0.3, 0],
          kneel: down,
        };
      }
      case "calm":
        // Kollarını kavuşturur, başı dik.
        return {
          ...still,
          left: { upper: [0.34, -0.82, 0.46], fore: [-0.94, 0.12, 0.3] },
          right: { upper: [-0.34, -0.86, 0.38], fore: [0.95, 0.02, 0.38] },
          neck: [-0.14, 0.2 * wave(s, 0.22, seed)],
          spine: [-0.1, 0],
        };
      case "hug": {
        // Golcüye sarılır, sırtına vurur.
        const pat = Math.max(0, wave(s, 1.7 * pace));
        return {
          ...still,
          left: { upper: [0.42, -0.06, 0.9], fore: [-0.5, 0.06, 0.86] },
          right: { upper: [-0.46, 0.12, 0.88], fore: [0.42 - 0.2 * pat, 0.2 + 0.2 * pat, 0.86] },
          neck: [0.12, 0.5 * (seed > 0.5 ? 1 : -1)],
          spine: [0.2 + 0.03 * wave(s, 1.1), 0.08 * wave(s, 0.6)],
          crouch: 0.1 + 0.08 * wave(s, 1.4 * pace),
        };
      }
      case "clap": {
        const open = 0.5 - 0.5 * wave(s, 1.9 * pace);
        return {
          ...still,
          ...both([0.36 + 0.1 * open, 0.72, 0.5], [-0.36 + 0.42 * open, 0.84, 0.34]),
          neck: [-0.24, 0.15 * wave(s, 0.3, seed)],
          spine: [-0.06, 0],
          crouch: 0.06,
        };
      }
      case "leap": {
        const j = jump(s, 0.98 / pace, 0.3);
        return {
          ...still,
          ...both([0.5, 0.1 + 0.8 * j.up, 0.3], [0.2, 0.5 + 0.48 * j.up, 0.4 - 0.3 * j.up]),
          neck: [-0.2, 0],
          hop: j.hop,
          crouch: j.crouch,
        };
      }
      case "pump": {
        const a = wave(s, 1.5 * pace);
        return {
          ...still,
          left: { upper: [0.42, -0.7 + 0.25 * a, 0.5], fore: [0.05, 0.6 + 0.35 * a, 0.72] },
          right: { upper: [-0.42, -0.7 - 0.25 * a, 0.5], fore: [-0.05, 0.6 - 0.35 * a, 0.72] },
          neck: [-0.15, 0.1 * a],
          spine: [0.04, 0.16 * a],
          crouch: 0.2 + 0.12 * wave(s, 3 * pace),
        };
      }
      case "wave": {
        // Bir eli armada, öbürüyle tribünü selamlar.
        const swing = 0.3 * wave(s, 1.2 * pace);
        const p: CheerPose = {
          ...still,
          left: { upper: [0.44, -0.72, 0.42], fore: [-0.72, 0.5, 0.4] },
          right: { upper: [-0.46, 0.84, 0.18], fore: [-0.1 + swing, 0.97, 0.12] },
          neck: [-0.2, -0.25],
          spine: [-0.05, -0.12],
        };
        return seed > 0.5 ? mirror(p) : p;
      }
      default: {
        // İki eliyle golcüyü gösterir.
        const push = 0.12 * wave(s, 1.6 * pace);
        return {
          ...still,
          ...both([0.26, -0.16 + push, 0.94], [0.02, 0.04 + push, 1]),
          neck: [0.05 + 0.1 * push, 0],
          spine: [0.1, 0],
          crouch: 0.16 + push * 0.5,
        };
      }
    }
  })();
  return pose;
}

/** Golcünün ve arkadaşlarının sıradaki sevinci. */
export const scorerCheer = (variant: number): Cheer =>
  SCORER_CHEERS[((variant % SCORER_CHEERS.length) + SCORER_CHEERS.length) % SCORER_CHEERS.length]!;
/** Sarılma yalnızca golcünün yanındakilere (`near`), ilk turda. */
export const mateCheer = (variant: number, near: boolean): Cheer =>
  near
    ? "hug"
    : MATE_CHEERS[
        1 +
          (((variant % (MATE_CHEERS.length - 1)) + MATE_CHEERS.length - 1) %
            (MATE_CHEERS.length - 1))
      ]!;
/** Maç sonunda tribünün önünde: alkış, sıçrama, selam, yumruk. */
export const fansCheer = (variant: number): Cheer =>
  (["clap", "leap", "wave", "fists", "clap", "sky", "pump"] as const)[((variant % 7) + 7) % 7]!;

/** Barajda sıçrarken: elleri önde, kolları göğsünde, yana dönük ya da başını uzatmış. */
export function wallPose(variant: number): CheerPose {
  const kind = ((variant % 4) + 4) % 4;
  const still = { crouch: 0, kneel: 0, hop: 0.3 + 0.045 * (((variant * 7) % 5) + 0) };
  if (kind === 0)
    return {
      ...still,
      left: { upper: [0.24, -0.94, 0.2], fore: [-0.5, -0.7, 0.5] },
      right: { upper: [-0.24, -0.94, 0.2], fore: [0.5, -0.66, 0.56] },
      neck: [0.16, 0],
      spine: [0.08, 0],
    };
  if (kind === 1)
    return {
      ...still,
      left: { upper: [0.34, -0.74, 0.56], fore: [-0.7, 0.6, 0.38] },
      right: { upper: [-0.34, -0.78, 0.5], fore: [0.74, 0.52, 0.42] },
      neck: [0.24, 0.12],
      spine: [0.1, 0],
    };
  if (kind === 2)
    return {
      ...still,
      left: { upper: [0.3, -0.9, 0.12], fore: [-0.42, -0.5, 0.75] },
      right: { upper: [-0.5, -0.5, 0.5], fore: [0.55, 0.72, 0.3] },
      neck: [0.1, 0.55],
      spine: [0.05, 0.62],
    };
  return {
    ...still,
    ...both([0.42, -0.82, -0.3], [0.26, -0.88, 0.32]),
    neck: [-0.3, 0],
    spine: [-0.14, 0],
  };
}
