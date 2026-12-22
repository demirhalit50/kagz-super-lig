import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/**
 * Seyircinin görünümü (Burak, 2026-12-22: "seyirci manken gibi duruyor"). Modelde herkesin teni
 * aynı ve saçı yoktu. Köşeler bir kez bölgelere ayrılır (`part`), renkleri gölgelendirici her
 * seyircinin kendi tohumundan (`aPhase`) seçer: ten, saç, pantolon, atkı.
 */
export const PART = { skin: 0, hair: 1, trousers: 2, shoes: 3, shirt: 4, scarf: 5 } as const;

/** Modelin taban renklerinden bölge: ten açık, pantolon ve ayakkabı koyu, tişört alfa 1. */
export function markParts(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const pos = g.getAttribute("position");
  const col = g.getAttribute("color");
  const part = new Float32Array(pos.count);
  // Başın tepesi: gövde ekseninin çevresindeki en yüksek ten (kalkan kollar yanda kalır).
  let top = 0,
    back = 0,
    front = 0,
    shoulder = 0;
  for (let i = 0; i < pos.count; i++) {
    const shirt = col.getW(i) > 0.5;
    if (shirt) shoulder = Math.max(shoulder, pos.getY(i));
    else if (Math.abs(pos.getX(i)) < 0.075) top = Math.max(top, pos.getY(i));
  }
  let zMin = Infinity,
    zMax = -Infinity;
  for (let i = 0; i < pos.count; i++)
    if (Math.abs(pos.getX(i)) < 0.1 && pos.getY(i) > top - 0.17) {
      zMin = Math.min(zMin, pos.getZ(i));
      zMax = Math.max(zMax, pos.getZ(i));
    }
  back = zMin;
  front = zMax;
  for (let i = 0; i < pos.count; i++) {
    const x = Math.abs(pos.getX(i)),
      y = pos.getY(i),
      z = pos.getZ(i);
    if (col.getW(i) > 0.5) part[i] = y > shoulder - 0.05 && x < 0.15 ? PART.scarf : PART.shirt;
    else if (col.getX(i) < 0.3) part[i] = y > 0.1 ? PART.trousers : PART.shoes;
    else if (x < 0.13 && y > top - 0.26) {
      const depth = (z - back) / Math.max(0.01, front - back);
      part[i] = y > top - 0.075 || (depth < 0.42 && y > top - 0.17) ? PART.hair : PART.skin;
    } else part[i] = PART.skin;
  }
  g.setAttribute("part", new THREE.BufferAttribute(part, 1));
  return g;
}

/** Uzaktaki seyirci: bacak, gövde, baş ve saç (32 üçgen); bölgeler aynı, renk aynı kuraldan. */
export function farPerson(arms = false): THREE.BufferGeometry {
  const box = (w: number, h: number, d: number, y: number, part: number, x = 0) => {
    const g = new THREE.BoxGeometry(w, h, d).toNonIndexed();
    g.translate(x, y, 0);
    const n = g.getAttribute("position").count;
    g.deleteAttribute("uv");
    g.setAttribute(
      "color",
      new THREE.BufferAttribute(
        new Float32Array(n * 4).map((_, i) => (i % 4 === 3 ? Number(part >= PART.shirt) : 0.5)),
        4,
      ),
    );
    g.setAttribute("part", new THREE.BufferAttribute(new Float32Array(n).fill(part), 1));
    return g;
  };
  const parts = [
    box(0.3, 0.82, 0.2, 0.41, PART.trousers),
    box(0.46, 0.62, 0.25, 1.13, PART.shirt),
    box(0.19, 0.2, 0.2, 1.56, PART.skin),
    box(0.21, 0.09, 0.22, 1.68, PART.hair),
  ];
  if (arms)
    parts.push(
      box(0.1, 0.55, 0.1, 1.7, PART.skin, 0.27),
      box(0.1, 0.55, 0.1, 1.7, PART.skin, -0.27),
    );
  return mergeGeometries(parts)!;
}

/** Renk seçimi: köşe gölgelendiricisinde, seyircinin tohumundan. */
export const CROWD_GLSL = /* glsl */ `
attribute float part;
float fanHash(float n){ return fract(sin(n*91.345+aPhase*47.853)*43758.5453); }
vec3 fanColor(vec3 shirt, vec3 scarf){
  if(part>4.5) return fanHash(1.)<.4 ? scarf : shirt;
  if(part>3.5) return shirt;
  if(part>2.5) return vec3(.05,.045,.045);
  if(part>1.5){
    float k=fanHash(2.);
    return k<.45 ? vec3(.035,.05,.095) : k<.75 ? vec3(.03,.03,.033) : k<.9 ? vec3(.17,.13,.085) : vec3(.12,.13,.14);
  }
  if(part>.5){
    // Bir kısmı takım renginde bere takar, bir kısmı kel.
    float hat=fanHash(5.);
    if(hat<.12) return scarf;
    if(hat>.93) return vec3(.5,.32,.21);
    float h=fanHash(3.);
    return h<.5 ? vec3(.02,.015,.012) : h<.78 ? vec3(.07,.035,.018) : h<.92 ? vec3(.2,.11,.045) : vec3(.3,.29,.28);
  }
  float s=fanHash(4.);
  return mix(vec3(.62,.39,.27),vec3(.3,.16,.09),s*s);
}
`;
