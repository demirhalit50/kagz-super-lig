import * as THREE from "three";
import type { Kit } from "./players";

// Bir kulübün baskısı bütün oyuncularında ve röportajda aynı dokuyu kullanır.
export function printSponsor(kit: Kit): Kit {
  const label = kit.sponsor?.trim();
  if (!label || kit.wear) return kit;
  const canvas = document.createElement("canvas");
  canvas.width = 768;
  canvas.height = 192;
  const c = canvas.getContext("2d");
  if (!c) return kit;
  const ink = new THREE.Color(kit.primary);
  const light = ink.r * 0.2126 + ink.g * 0.7152 + ink.b * 0.0722 > 0.42;
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.font = "900 128px Arial, sans-serif";
  const text = label.toLocaleUpperCase("tr-TR");
  const lines = [text];
  if (c.measureText(text).width > 1420 && text.includes(" ")) {
    const breaks = [...text.matchAll(/ /g)]
      .map((v) => v.index!)
      .sort((a, b) => Math.abs(a - text.length / 2) - Math.abs(b - text.length / 2));
    const i = breaks[0]!;
    lines.splice(0, 1, text.slice(0, i), text.slice(i + 1));
    c.font = "900 86px Arial, sans-serif";
  }
  c.lineJoin = "round";
  c.lineWidth = 7;
  c.fillStyle = light ? "#091832" : "#ffffff";
  c.strokeStyle = light ? "#ffffffa8" : "#00142aa8";
  lines.forEach((line, i) => {
    const y = lines.length === 1 ? 102 : 51 + i * 90;
    c.strokeText(line, 384, y, 743);
    c.fillText(line, 384, y, 743);
  });
  const sponsorMap = new THREE.CanvasTexture(canvas);
  sponsorMap.colorSpace = THREE.SRGBColorSpace;
  sponsorMap.anisotropy = 4;
  return { ...kit, sponsorMap };
}
