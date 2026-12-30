import type { RenderState } from "./scene";

// WebGL olmadan aynı konum akışı. Sayılar saha dizisindeki oyuncu yuvalarıdır.
export function trialBoard(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D çizim alanı oluşturulamadı.");
  const g = ctx;
  function dot(x: number, y: number, r: number, color: string) {
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fillStyle = color;
    g.fill();
    g.stroke();
  }
  function resize(w: number, h: number) {
    const scale = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
  }
  function render({ frame, live, ballHeight }: RenderState) {
    const unit = Math.min(canvas.width / 1110, canvas.height / 714);
    g.setTransform(
      unit,
      0,
      0,
      unit,
      (canvas.width - 1050 * unit) / 2,
      (canvas.height - 680 * unit) / 2,
    );
    g.fillStyle = "#07283a";
    g.fillRect(-1000, -1000, 3100, 2700);
    for (let i = 0; i < 14; i++) {
      g.fillStyle = i % 2 ? "#146e51" : "#187959";
      g.fillRect(i * 75, 0, 75, 680);
    }
    g.lineWidth = 2.5;
    g.strokeStyle = "#d9fff2";
    g.strokeRect(0, 0, 1050, 680);
    g.beginPath();
    g.moveTo(525, 0);
    g.lineTo(525, 680);
    g.stroke();
    dot(525, 340, 91.5, "transparent");
    dot(525, 340, 3, "white");
    for (const k of [0, 1050]) {
      const sign = k ? -1 : 1;
      g.strokeRect(k, 138.4, sign * 165, 403.2);
      g.strokeRect(k, 248.4, sign * 55, 183.2);
      g.strokeRect(k, 303.4, -sign * 21, 73.2);
      dot(k + sign * 110, 340, 2, "white");
    }
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.font = "bold 18px system-ui";
    for (const side of ["home", "away"] as const) {
      const coords = frame[side];
      for (let j = 0; j < 11; j++) {
        const x = coords[j * 2],
          y = coords[j * 2 + 1],
          p = live?.lineups?.[side][j];
        if (
          x == null ||
          y == null ||
          x < 0 ||
          y < 0 ||
          x > 1050 ||
          y > 680 ||
          (p && live?.sentOff.has(p.playerId))
        )
          continue;
        g.strokeStyle = "#fff";
        dot(x, y, 17, side === "home" ? "#0841b9" : "#be350d");
        g.fillStyle = "white";
        g.fillText(String(p?.shirtNumber ?? j + 1), x, y);
      }
    }
    g.strokeStyle = "#04152b";
    dot(frame.ball[0], frame.ball[1], 9 + Math.min(5, ballHeight), "white");
  }
  return { resize, render, dispose: () => g.clearRect(-1000, -1000, 3100, 2700) };
}
