import { PITCH_LENGTH, type Side } from "@kagz/shared";
import { ACTION_LEAD, type ClipAction } from "./clip";

/** Kaleye gidip kaleci dokunmadan auta çıkan, direğe ya da üst direğe çarpan top (m, sn). */
export interface MissPath {
  release: number;
  /** Topun yeri ve merkezinin yerden yüksekliği. */
  ball: (t: number) => { x: number; y: number; z: number };
  keeper: (t: number) => [number, number];
}

const LINE = PITCH_LENGTH / 20;
const POST = 3.66;
const BAR = 2.44;

/**
 * Auta çıkan şutta kalecinin atlayışı (Burak, 2027-01-01: "yakın pozisyonlardan auta çıkan
 * pozisyonlarda kalecinin her türlü atlaması lazım"). Yakından atılan şutta top direğin 5 metre
 * dışından bile geçse uzanır; uzaktan atılanda yalnız direğe yakın geçene. Topun gittiği yere göre
 * yerden, yana, köşeye ya da yukarı atlar, topa dokunmaz.
 */
export function missDive(side: Side, { release, ball, keeper }: MissPath): ClipAction | undefined {
  const dir = side === "away" ? 1 : -1;
  const start = ball(release);
  const distance = Math.hypot(LINE - dir * start.x, start.z);
  let end: number | undefined;
  let hit: number | undefined;
  for (let t = release + 0.04; t < release + 3; t += 0.02) {
    const { x } = ball(t);
    if (hit === undefined && dir * x >= dir * keeper(t)[0]) hit = t;
    if (dir * x >= LINE - 0.2) {
      end = t;
      break;
    }
  }
  if (end === undefined) return;
  const exit = ball(end);
  const wide = Math.max(0, Math.abs(exit.z) - POST);
  const over = Math.max(0, exit.y - BAR);
  const limit = distance < 20 ? 5.2 : distance < 30 ? 3.2 : 1.9;
  if (Math.hypot(wide, over) > limit) return;
  // Çok yakından atılan şutta refleksle, top yanından geçerken uzanır.
  hit = Math.max(Math.min(hit ?? end, end), release + 0.16);
  const now = ball(hit);
  const [kx, kz] = keeper(hit);
  const aim = now.z + (exit.z - now.z) * 0.38;
  const offset = dir * (aim - kz);
  if (!Number.isFinite(offset + kx)) return;
  const high = over > 0 || exit.y > 2;
  const straight = high && Math.abs(offset) < 0.95 && wide < 0.6;
  // Ulaşamayacağı topa doğru da boyunun yettiği kadar uzanır.
  const lateral = straight
    ? Math.min(0.62, Math.abs(offset))
    : Math.min(2.7, Math.max(1.05, Math.abs(offset)));
  const sign = Math.sign(Math.abs(offset) > 0.2 ? offset : dir * exit.z) || 1;
  const height = high ? Math.min(3.1, Math.max(2.1, exit.y)) : Math.max(0.2, now.y);
  const t = hit - ACTION_LEAD.dive;
  return {
    kind: "dive",
    slot: 0,
    side,
    t,
    reactAt: Math.max(t, Math.min(release + 0.1, hit - 0.12)),
    nearMiss: true,
    missMove: straight ? "jump" : high ? "reach" : height < 0.75 ? "low" : "stretch",
    fingertip: !straight && lateral > 1.6,
    parry: true,
    saveOrigin: { x: kx, z: kz },
    toward: { x: now.x, z: kz + dir * sign * lateral },
    reach: {
      lateral,
      height,
      interceptHeight: height,
      side: straight && lateral < 0.16 ? 0 : sign,
    },
  };
}
