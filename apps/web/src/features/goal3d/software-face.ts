import type { Mesh } from "three";
import { HAIRCUTS } from "./face-look";
import { FACE_OFFSET_Y } from "./head-bake";

interface Features {
  skin: number;
  hair: number;
  iris: number;
  style: number;
  hairline: number;
  beard: number;
  seed: number;
}

// Yalnızca baş verisine referans tut. Yeni oyuncu geldiğinde nesnenin değişmesi
// aynı forma yuvasının eski köşe renklerini de geçersiz kılar.
export const matchHeads = new WeakMap<
  Mesh,
  { look: Features; data: Float32Array; rest: Float32Array; eyes: Uint8Array }
>();

function tint(a: number, b: number, amount: number) {
  const channel = (shift: number) =>
    Math.round(((a >> shift) & 255) * (1 - amount) + ((b >> shift) & 255) * amount);
  return (channel(16) << 16) | (channel(8) << 8) | channel(0);
}

/** İşlemci görünümünde de kafa dokusunun koordinatlarını kullan. Sadece önbellek kurulurken. */
export function headVertex(look: Features, x: number, y: number, z: number, eye: boolean) {
  const { skin, hair, beard, seed } = look;
  const cut = HAIRCUTS[look.style];
  const u = Math.abs(x);
  y -= FACE_OFFSET_Y;
  if (eye) return Math.hypot(u - 0.0305, y - 0.1001) < 0.0073 ? look.iris : 0xaa9a8e;
  const wave = Math.sin(280 * x + seed) * Math.sin(230 * z - seed);
  const line = look.hairline + 0.008 * Math.min(1, u / 0.048) + wave * 0.002;
  const side = z < 0.032 && y > 0.065 + Math.min(0, z) * 0.5 && u < 0.075;
  if (y > line || side || (y > 0.124 && z < 0.048)) {
    const fade = Math.min(1, Math.max(0, (y - 0.088) / 0.058));
    const density = cut === "shaved" ? 0.14 : cut === "buzz" ? 0.72 : 0.96;
    return tint(skin, hair, density * (0.46 + 0.54 * fade) * (0.95 + 0.05 * wave));
  }
  if (z < 0.014) return skin;
  if (u < 0.025 && Math.abs(y - 0.034) < 0.004) return tint(skin, 0x761f25, 0.46);
  if (u > 0.013 && u < 0.051 && Math.abs(y - 0.117 + 11 * (u - 0.032) ** 2) < 0.0036)
    return tint(skin, hair, 0.8);
  const moustache = u < 0.027 && Math.abs(y - 0.046 + 0.19 * u) < 0.0045;
  const jaw = y > -0.012 && y < 0.018 + 0.84 * Math.max(0, u - 0.02);
  if (beard && (moustache || (jaw && beard !== 5 && (beard !== 3 || u < 0.026)))) {
    const cover = beard === 1 ? 0.28 : beard === 4 ? 0.57 : 0.86;
    return tint(skin, hair, cover + 0.08 * wave);
  }
  return skin;
}

export function hairLift(look: Features, x: number, y: number, z: number) {
  const cut = HAIRCUTS[look.style];
  const top = Math.max(0, Math.min(1, (y - FACE_OFFSET_Y - 0.136) / 0.041));
  if (!top || cut === "shaved" || cut === "buzz") return 0;
  const curl = cut === "afro" || cut === "curlyFade" || cut === "twists";
  const length = curl ? 0.021 : cut === "crop" ? 0.01 : 0.014;
  return top * length * (1 + 0.19 * Math.sin(270 * x + 155 * z + look.seed));
}

export const necks = new WeakMap<Mesh, Features>();

export function facePixel(a: number, b: number, c: number, u: number, v: number, light: number) {
  const w = 1 - u - v;
  const red = (a >> 16) * w + (b >> 16) * u + (c >> 16) * v;
  const green = ((a >> 8) & 255) * w + ((b >> 8) & 255) * u + ((c >> 8) & 255) * v;
  const blue = (a & 255) * w + (b & 255) * u + (c & 255) * v;
  return (
    0xff000000 |
    Math.min(255, red * light) |
    (Math.min(255, green * light) << 8) |
    (Math.min(255, blue * light) << 16)
  );
}
