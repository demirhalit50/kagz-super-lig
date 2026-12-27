import type { Position } from "@kagz/shared";

export type Defender = { id: number; role: Position; x: number; y: number; busy: boolean };
export type Assignment = {
  id: number;
  kind: "cover" | "post" | "collect" | "screen";
  x: number;
  y: number;
};
type Threat = { x: number; y: number };
const cap = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const gap = (p: Threat, x: number, y: number) => Math.hypot(p.x - x, p.y - y);

// Metre, kendi kalesinden ileri doğru. Temas ve mücadele görevleri öncelikli.
export function defendTogether(
  team: Defender[],
  rivals: Threat[],
  x: number,
  y: number,
  press: number,
  line: number,
  second: Threat | null,
) {
  const jobs: Assignment[] = [];
  const wing = Math.sign(y - 34);
  function send(kind: Assignment["kind"], p: Defender, gx: number, gy: number) {
    if (jobs.some((j) => j.id === p.id || gap(j, gx, gy) < 3.5)) return;
    jobs.push({ kind, id: p.id, x: gx, y: gy });
  }
  if (second) {
    // Topu alacak oyuncu fizik motorunda zaten sabit. Diğerleri ilk dokunuş ve yay arasını paylaşır.
    const mx = cap(second.x, 6, 25),
      my = cap(second.y, 14, 54);
    const mids = team.filter(
      (p) => !p.busy && (p.role === "DM" || p.role === "CM") && gap(p, mx, my) < 19,
    );
    const owns = team.some((p) => p.busy && gap(p, mx, my) < 3);
    if (!owns) {
      const near = mids
        .filter((p) => gap(p, mx, my) < 12)
        .sort((a, b) => gap(a, mx, my) - gap(b, mx, my))[0];
      if (near) send("collect", near, mx - 1.6, my + (34 - my) * 0.12);
    }
    const sx = cap(mx + 5, 17, 23),
      sy = 34 + (my - 34) * 0.38;
    const guard = mids
      .filter((p) => p.id !== jobs[0]?.id)
      .sort((a, b) => gap(a, sx, sy) - gap(b, sx, sy))[0];
    if (guard) send("screen", guard, sx, sy);
  }
  if (x < 3 || x > 29) return jobs;
  const stopper = team.find((p) => p.id === press && p.role === "CB");
  if (stopper && x <= 22 && gap(stopper, x, y) < 9) {
    // Çıkan stoperin yanındaki tek oyuncu derinliği alır. Üçlü hatta öteki stoper hattı tutar.
    const depth = cap(Math.min(x, stopper.x) - 4, 5, 24);
    const gy = 34 + cap((stopper.y - 34) * 0.42, -6, 6);
    const partner = team
      .filter((p) => !p.busy && p.role === "CB" && p.id !== press && gap(p, depth, gy) < 16)
      .sort((a, b) => gap(a, depth, gy) - gap(b, depth, gy))[0];
    // Zaten arada bir savunmacı varsa ikinci stoper kendi koridorunu bırakmaz.
    const covered = team.some((p) => p.id !== press && p !== partner && gap(p, depth, gy) < 4);
    if (partner && !covered && gap(partner, depth, gy) > 3)
      send("cover", partner, Math.max(depth, line - 1.5), gy);
  }
  if (Math.abs(y - 34) > 15 && x < 20) {
    const back = team.find((p) => !p.busy && p.role === (wing > 0 ? "LB" : "RB"));
    if (back) {
      const runner = rivals
        .filter((p) => p.x < 19 && (34 - p.y) * wing > 2 && Math.abs(p.y - 34) < 20)
        .sort((a, b) => gap(a, 6, 34 - wing * 5) - gap(b, 6, 34 - wing * 5))[0];
      // Ters kanatta markaj paylaşılır. Boş direğe yalnız son çizgideki ortada daral.
      const tracked = runner && team.some((p) => p !== back && gap(p, runner.x, runner.y) < 4);
      if (!tracked && (runner || x < 13)) {
        const gy = runner ? 34 + cap(Math.abs(runner.y - 34) * 0.78, 4, 13) * -wing : 34 - wing * 6;
        const gx = cap(runner ? runner.x - 1.6 : x * 0.62, 4, 17);
        send("post", back, cap(gx, line - 0.6, line + 6), gy);
      }
    }
  }
  return jobs;
}
