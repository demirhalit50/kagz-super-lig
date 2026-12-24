/** İlk dokunuş: iç ayak, taban, dış ayak ya da gövdeyi araya koyarak saklama. */
export type TouchKind = "inside" | "sole" | "outside" | "shield";

type Point = [number, number];
export interface TouchContext {
  /** Alıcının topu beklediği yön ve topla çıkacağı yön (birim). */
  facing: Point;
  exit: Point;
  /** En yakın rakibin alıcıya göre yeri ve uzaklığı (dm). */
  rival: Point;
  space: number;
  /** Alıcının temastan sonraki yolu ve ilk dokunuşun topu iteceği yol (dm). */
  stride: number;
  push: number;
  foot: number;
  /** Topun geliş sertliği (0–1). */
  cushion: number;
  seed: number;
}

export interface FirstTouch {
  how: TouchKind;
  /** Gövdenin topun geliş yönünden çıkış yönüne açılması (rad). */
  open: number;
  /** Topa doğru atılan karşılama adımı (dm). */
  meet: number;
}

const cross = (a: Point, b: Point) => a[0] * b[1] - a[1] * b[0];
const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1];

export function firstTouch(c: TouchContext): FirstTouch {
  // Saha ekseninde pozitif açı, yaw = atan2(x, z) ile aynı yöndedir.
  const turn = -Math.atan2(cross(c.facing, c.exit), dot(c.facing, c.exit));
  const limit = (v: number, most: number) => Math.max(-most, Math.min(most, v));
  if (c.space < 21) {
    // Omuzunu rakibe ver, top uzak ayakta kalsın.
    const away = -Math.atan2(cross(c.facing, c.rival), dot(c.facing, c.rival));
    return { how: "shield", open: -Math.sign(away || c.foot) * 0.55, meet: 3.2 };
  }
  const meet = 4.5 * (1 - Math.min(1, c.stride / 22));
  // Durarak alınan yumuşak pasta top tabanın altında durur.
  if (c.push < 0.6 && c.stride < 7 && c.cushion < 0.75 && c.seed < 0.62)
    return { how: "sole", open: limit(0.45 * turn, 0.4), meet };
  // Çıkış, topu alan ayağın dışındaysa dış yüzle açılır.
  if (c.push > 1.2 && turn * c.foot > 0.5 && turn * c.foot < 1.7)
    return { how: "outside", open: limit(0.3 * turn, 0.35), meet };
  return { how: "inside", open: limit(0.55 * turn, 0.75), meet };
}

/** Karşılama adımının evresi: top gelmeden atılır, temastan sonra koşuya karışır. `dt`: temasa göre sn. */
export function meetStep(dt: number) {
  const ramp = (a: number, b: number) => {
    const u = Math.min(1, Math.max(0, (dt - a) / (b - a)));
    return u * u * (3 - 2 * u);
  };
  return ramp(-0.85, -0.08) * (1 - ramp(0.2, 1.1));
}

/** Kontrol biterken top sürmenin temasına geçiş (0–1): iki yer arasında sıçramasın. */
export function carryHandoff(dt: number) {
  const u = Math.min(1, Math.max(0, (dt - 0.39) / 0.36));
  return u * u * (3 - 2 * u);
}
