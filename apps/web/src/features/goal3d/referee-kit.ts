import * as THREE from "three";
import { kitWithImageNow } from "./kit-image";
import type { Kit } from "./players";

/** Hakem forması: siyah; takımlardan biri koyu giyiyorsa ikisine de benzemeyen parlak renk. */
const REFEREE_COLORS = ["#15171c", "#e8ff3a", "#22d3ee", "#ff7a59"];
export function refereeKit(home: Kit, away: Kit): Kit {
  home = kitWithImageNow(home);
  away = kitWithImageNow(away);
  const rgb = (v: string) => new THREE.Color(v).convertLinearToSRGB();
  const far = (c: string) =>
    Math.min(
      ...[home, away].map((k) => {
        const a = rgb(c);
        const b = rgb(k.primary);
        return Math.hypot(a.r - b.r, a.g - b.g, a.b - b.b);
      }),
    );
  const primary =
    REFEREE_COLORS.find((c) => far(c) > 0.45) ??
    REFEREE_COLORS.reduce((best, c) => (far(c) > far(best) ? c : best));
  // Şort hep siyah, kol ve yaka karşıt renkte.
  const dark = REFEREE_COLORS[0]!;
  const trim = primary === dark ? "#e8ff3a" : dark;
  return { primary, secondary: dark, sleeve: trim, collarColor: trim };
}
