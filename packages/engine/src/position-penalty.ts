import type { Position } from "@kagz/shared";

/**
 * Mevki uygunluk cezası (Halit kararı, 2026-12-06; GAME_DESIGN › Taktik ve maç motoru › Mevki
 * dışı oynama). Ceza mevkiler arasındaki mesafeyle artar: yan yana aynı hat −3, yakın komşu −6,
 * iki adım öte −12, farklı bölge −18, uç uca −25; kaleci ile saha oyuncusu arasında 1000 (oynamaz).
 * Motor (oyuncunun yuvadaki gücü, otomatik dizilim, yedek seçimi; maçta saha özelliklerinden düşülen
 * kayıp: `team.ts` › `positionLoss`) ve sunucu bunu kullanır; web
 * `@kagz/shared` › `position-penalty.ts` kopyasını kullanır (test ikisinin aynı olduğunu denetler).
 */
export const POSITION_PENALTY_TIERS: readonly { penalty: number; pairs: string[] }[] = [
  {
    penalty: 3,
    pairs: ["CB-LB", "CB-RB", "LB-RB", "DM-CM", "CM-AM", "LM-RM", "LW-RW", "LM-LW", "RM-RW"],
  },
  {
    penalty: 6,
    pairs: [
      "CB-DM",
      "LB-LM",
      "RB-RM",
      "CM-LM",
      "CM-RM",
      "AM-LW",
      "AM-RW",
      "AM-ST",
      "LW-ST",
      "RW-ST",
      "LM-RW",
      "RM-LW",
    ],
  },
  {
    penalty: 12,
    pairs: [
      "DM-AM",
      "CB-CM",
      "LB-LW",
      "RB-RW",
      "LB-DM",
      "RB-DM",
      "CM-LW",
      "CM-RW",
      "AM-LM",
      "AM-RM",
      "CM-ST",
      "LM-ST",
      "RM-ST",
      "LB-RM",
      "RB-LM",
      "DM-LM",
      "DM-RM",
    ],
  },
  { penalty: 25, pairs: ["CB-ST", "CB-LW", "CB-RW", "LB-ST", "RB-ST", "LB-RW", "RB-LW"] },
];

/** Listede olmayan saha oyuncusu çiftleri: farklı bölge. */
export const POSITION_PENALTY_FAR = 18;
/** Kaleci ile saha oyuncusu: o yuvada oynamaz. */
export const POSITION_PENALTY_GK = 1000;

const TABLE = new Map<string, number>();
for (const tier of POSITION_PENALTY_TIERS) {
  for (const pair of tier.pairs) {
    const [a, b] = pair.split("-");
    TABLE.set(`${a}-${b}`, tier.penalty);
    TABLE.set(`${b}-${a}`, tier.penalty);
  }
}

/** Bir oyuncunun bir yuvaya uygunluk cezası (0 = kendi mevkisi). */
export function positionPenalty(player: Position, slot: Position): number {
  if (player === slot) return 0;
  if (player === "GK" || slot === "GK") return POSITION_PENALTY_GK;
  return TABLE.get(`${player}-${slot}`) ?? POSITION_PENALTY_FAR;
}
