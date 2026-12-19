import { renderToStaticMarkup } from "react-dom/server";
import * as THREE from "three";
import { leagueShield } from "@/components/ClubBadge";
import { CrestTemplateView } from "@/components/Crest";
import type { KitCrest } from "./kit";

/**
 * Formanın göğsündeki arma (kullanıcı isteği, 2026-12-19): kulübün arması; özel arması yoksa maç
 * kartlarındaki gibi kulüp renklerinde kısa adlı kalkan. Bir kez dokuya çizilir, önbellekte kalır.
 */
const SIZE = 256;
const cache = new Map<string, Promise<THREE.Texture | null>>();
const ready = new Map<string, THREE.Texture | null>();
const keyOf = (c: KitCrest) => JSON.stringify(c);

function sourceOf(c: KitCrest): string {
  const crest = c.crest ?? leagueShield;
  if (crest.kind === "image") return crest.url;
  const svg = renderToStaticMarkup(
    <CrestTemplateView
      shape={crest.shape}
      symbol={crest.symbol}
      primary={c.primaryColor}
      secondary={c.secondaryColor}
      shortName={c.shortName}
    />,
  ).replace("<svg", `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}"`);
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}

/** Arma dokusu (yüklenince). Çizilemezse null: formada eski genel kalkan kalır. */
export function loadCrestTexture(c: KitCrest): Promise<THREE.Texture | null> {
  const key = keyOf(c);
  let p = cache.get(key);
  if (!p) {
    p = new Promise<THREE.Texture | null>((resolve) => {
      if (typeof Image === "undefined" || typeof document === "undefined") return resolve(null);
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = SIZE;
        const ctx = canvas.getContext("2d");
        if (!ctx) return resolve(null);
        const w = img.naturalWidth || SIZE;
        const h = img.naturalHeight || SIZE;
        const k = Math.min(SIZE / w, SIZE / h);
        ctx.drawImage(img, (SIZE - w * k) / 2, (SIZE - h * k) / 2, w * k, h * k);
        const tex = new THREE.CanvasTexture(canvas);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = 4;
        resolve(tex);
      };
      img.onerror = () => resolve(null);
      img.src = sourceOf(c);
    }).then((t) => {
      ready.set(key, t);
      return t;
    });
    cache.set(key, p);
  }
  return p;
}

/** Daha önce yüklendiyse doku (portre gibi tek karelik çizimler önce yükleyip bunu kullanır). */
export function crestTextureNow(c: KitCrest): THREE.Texture | null | undefined {
  return ready.get(keyOf(c));
}
