import * as THREE from "three";
import type { BroadcastLook } from "./broadcast-look";
import { ATMOSPHERE } from "./daylight";
import { END_GAP, ROW_DEPTH, ROW_RISE, SIDE_GAP, STAND_ROWS } from "./stands";

/**
 * Maçın havası (Burak, 2026-12-21):
 * - `night`: akşam maçı. Çatı projektörleri yanar, tribün kararır, saha ışıkla dolar.
 * - `rain`: yağmur yağar. Renkler canlı kalır (gri hava yok); çim ıslak, hafif parlar.
 * İkisi birlikte de olur (yağmurlu gece maçı). Hangi maçta ne olduğu `match-weather.ts`'te.
 */
export interface Atmosphere {
  night: boolean;
  rain: boolean;
}

export const CLEAR: Atmosphere = { night: false, rain: false };

/** Deneme için adresten zorla: `?hava=gece`, `?hava=yagmur`, `?hava=gece-yagmur`, `?hava=gunduz`. */
export function atmosphereOverride(): Atmosphere | null {
  if (typeof location === "undefined") return null;
  const v = new URLSearchParams(location.search).get("hava");
  if (!v) return null;
  return { night: v.includes("gece"), rain: v.includes("yagmur") };
}

export interface AtmosphereContext {
  scene: THREE.Scene;
  look: BroadcastLook;
  sun: THREE.DirectionalLight;
  sunOffset: THREE.Vector3;
  hemi: THREE.HemisphereLight;
  rim: THREE.DirectionalLight;
  ground: THREE.MeshStandardMaterial;
  sky: THREE.Mesh | undefined;
  /** Tribünler, üst kat, bayraklar: gece projektör dışında kalır, kararır. */
  stands: THREE.Object3D[];
  /** Üst katın kale arkasındaki boşluğu (upper-tier.ts ile aynı). */
  endGap: number | undefined;
  shadows: boolean;
  shadowSize: number;
  /** Gece ikinci projektörün gölgesi (pahalı: bütün oyuncular bir kez daha çizilir). */
  secondShadow: boolean;
  lowPower: boolean;
}

export interface AtmosphereControl {
  /** `focus`: kameranın baktığı yer (ışıklar ve yağmur onu izler). */
  update(time: number, focus: THREE.Vector3): void;
  setFullLights(on: boolean): void;
  dispose(): void;
}

/** Dikey gökyüzü geçişi (equirect arka plan): üstten alta renk durakları. */
export function skyGradient(stops: [number, string][]): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 8;
  c.height = 256;
  const g = c.getContext("2d")!;
  const grad = g.createLinearGradient(0, 0, 0, 256);
  for (const [at, color] of stops) grad.addColorStop(at, color);
  g.fillStyle = grad;
  g.fillRect(0, 0, 8, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Gece gökyüzü; sahaya çıkış da aynısını kullanır (entrance.ts). */
export const NIGHT_SKY: [number, string][] = [
  [0, "#010309"],
  [0.38, "#071226"],
  [0.48, "#1a2d52"],
  [0.53, "#2c3f66"],
  [0.58, "#0b1424"],
  [1, "#04070d"],
];

/** Yumuşak ışık hâlesi: görüntü işlemesiz telefonda da projektör parlasın. */
export function glowTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, "rgba(255,255,250,1)");
  grad.addColorStop(0.08, "rgba(246,250,255,.9)");
  grad.addColorStop(0.22, "rgba(220,232,255,.22)");
  grad.addColorStop(0.5, "rgba(190,216,255,.105)");
  grad.addColorStop(1, "rgba(200,220,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  // Projektör sırasının çevresinde zayıf yatay saçılma, tek doku ve aynı çizim sayısı.
  g.save();
  g.translate(64, 64);
  g.scale(1, 0.1);
  const streak = g.createRadialGradient(0, 0, 0, 0, 0, 64);
  streak.addColorStop(0, "rgba(255,255,255,.94)");
  streak.addColorStop(0.28, "rgba(193,224,255,.44)");
  streak.addColorStop(1, "rgba(128,172,255,0)");
  g.fillStyle = streak;
  g.fillRect(-64, -64, 128, 128);
  g.restore();
  return new THREE.CanvasTexture(c);
}

/**
 * Çatı altındaki lamba şeritlerinin ortaları (upper-tier.ts'teki ışık şeritleriyle aynı yer):
 * uzun kenarlarda 10, kale arkalarında 6 şerit.
 */
export function roofLampSpots(endGap = END_GAP): THREE.Vector3[] {
  const width = 52.5 + endGap,
    depth = 34 + SIDE_GAP;
  const d = STAND_ROWS * ROW_DEPTH + 2.95;
  const y = STAND_ROWS * ROW_RISE + 15.41;
  const spots: THREE.Vector3[] = [];
  for (const side of [0, 1, 2, 3]) {
    const sign = side < 2 ? 1 : -1;
    const count = side % 2 ? 6 : 10;
    for (let j = 0; j < count; j++) {
      const f = -1 + (2 * j + 1) / count;
      if (side % 2) spots.push(new THREE.Vector3((width + d) * sign, y, (depth + d) * f * sign));
      else spots.push(new THREE.Vector3((width + d) * f * sign, y, -(depth + d) * sign));
    }
  }
  return spots;
}

/** Tribünde patlayan fotoğraf flaşları: zamanla yanıp sönen küçük beyaz noktalar. */
export function cameraFlashes(endGap: number, count: number) {
  const width = 52.5 + endGap,
    depth = 34 + SIDE_GAP;
  const pos = new Float32Array(count * 3);
  const seed = new Float32Array(count);
  let s = 7;
  const rnd = () => (s = Math.imul(s, 16807) >>> 0) / 4294967296;
  for (let i = 0; i < count; i++) {
    const side = Math.floor(rnd() * 4);
    const f = rnd() * 2 - 1;
    const back = 2 + rnd() * 16; // alt ve üst tribünde
    const y = 1.5 + back * 0.62;
    const sign = side < 2 ? 1 : -1;
    if (side % 2) pos.set([(width + back) * sign, y, (depth + back) * f], i * 3);
    else pos.set([(width + back) * f, y, -(depth + back) * sign], i * 3);
    seed[i] = rnd() * 100;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("seed", new THREE.BufferAttribute(seed, 1));
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      attribute float seed;
      uniform float uTime;
      varying float vOn;
      void main() {
        // Her nokta kendi aralığıyla kısa bir an yanar.
        float phase = fract(uTime * (0.21 + fract(seed) * 0.17) + seed);
        vOn = smoothstep(0.0, 0.015, phase) * (1.0 - smoothstep(0.03, 0.07, phase));
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = vOn * 260.0 / -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying float vOn;
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        float a = (1.0 - smoothstep(0.0, 1.0, r)) * vOn;
        gl_FragColor = vec4(vec3(1.0, 0.98, 0.94) * a, a);
      }`,
  });
  const points = new THREE.Points(geo, material);
  points.frustumCulled = false;
  return { points, material };
}

/** Düşen yağmur: kameranın baktığı alanın çevresinde eğik çizgiler, GPU'da kayar. */
export function rain(count: number): { mesh: THREE.LineSegments; material: THREE.ShaderMaterial } {
  const pos = new Float32Array(count * 6);
  let s = 11;
  const rnd = (a: number, b: number) =>
    a + ((s = Math.imul(s, 16807) >>> 0) / 4294967296) * (b - a);
  for (let i = 0; i < count; i++) {
    const x = rnd(-45, 45);
    const y = rnd(0, 32);
    const z = rnd(-35, 35);
    // İki uç aynı tabandan başlar; boy ve eğim gölgelendiricide (taşma bir damlayı bölmesin).
    pos.set([x, y, z, x, y, z], i * 6);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uTime: { value: 0 }, uTint: { value: new THREE.Color(0.86, 0.9, 0.96) } },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying float vTop;
      void main() {
        vec3 p = position;
        vTop = mod(float(gl_VertexID), 2.0);
        p.y = mod(p.y - uTime * 24.0, 32.0) + 0.7 * vTop;
        p.x += 0.1 * vTop;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uTint;
      varying float vTop;
      void main() { gl_FragColor = vec4(uTint, 0.1 + 0.24 * vTop); }`,
  });
  const mesh = new THREE.LineSegments(geo, material);
  mesh.frustumCulled = false;
  return { mesh, material };
}

export function applyAtmosphere(kind: Atmosphere, ctx: AtmosphereContext): AtmosphereControl {
  const { scene, look, sun, sunOffset, hemi, rim, ground, sky } = ctx;
  const endGap = ctx.endGap ?? END_GAP;
  const extras: THREE.Object3D[] = [];
  const textures: THREE.Texture[] = [];
  const lights: THREE.DirectionalLight[] = [];
  let rainFx: ReturnType<typeof rain> | undefined;
  let flashes: ReturnType<typeof cameraFlashes> | undefined;
  let soft: THREE.HemisphereLight | undefined;
  const fullLights = (on: boolean) => {
    for (const l of lights) {
      if (l.userData.second) l.castShadow = on;
      if (l.userData.fill) l.visible = on;
    }
    if (soft) soft.visible = !on;
  };
  const add = (o: THREE.Object3D) => {
    extras.push(o);
    scene.add(o);
  };

  const tinted = new Map<THREE.Material & { color: THREE.Color }, THREE.Color>();
  /** Tribünü karartır; çatı altındaki lamba şeridi (aydınlık düz renk) `lamps` katı parlar. */
  const dimStands = (k: number, tint: THREE.Color, lamps: number) => {
    for (const root of ctx.stands)
      root.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        for (const m of [o.material].flat() as THREE.Material[]) {
          const c = (m as THREE.MeshStandardMaterial).color;
          if (!c || tinted.has(m as never)) continue;
          tinted.set(m as never, c.clone());
          const lamp =
            !m.toneMapped && !(m as THREE.MeshBasicMaterial).map && c.r + c.g + c.b > 2.6;
          if (lamp) c.multiplyScalar(lamps);
          else c.multiplyScalar(k).multiply(tint);
        }
      });
  };

  if (kind.night) {
    // Çatı gölgesi yok: ışık her yerden. Saha dışı karanlığa iner (daylight.ts).
    ATMOSPHERE.shelter.value = 0;
    ATMOSPHERE.night.value = 1;
    const night = skyGradient(NIGHT_SKY);
    textures.push(night);
    scene.background = night;
    if (sky) sky.visible = false;
    scene.fog = null;
    scene.environmentIntensity = 0.12;
    hemi.color.set(0x6988af);
    hemi.groundColor.set(0x394539);
    hemi.intensity = 0.62;
    rim.color.set(0xbad8ff);
    rim.intensity = 1.54;
    // Projektör ışığı: beyaz, güçlü. Üç yönden daha; biri gölgeli, ikisi gölgesiz dolgu.
    sun.color.set(0xfff1de);
    sun.intensity = 3.14;
    sunOffset.set(-58, 56, 44);
    const fills: [number, number, number, number, boolean][] = [
      [58, 56, -44, 1.55, true],
      [58, 62, 44, 0.56, false],
      [-58, 62, -44, 0.56, false],
    ];
    for (const [x, y, z, intensity, shadow] of fills) {
      const l = new THREE.DirectionalLight(shadow ? 0xc1d9ff : 0xf4f7ff, intensity);
      l.userData.offset = new THREE.Vector3(x, y, z);
      if (shadow && ctx.shadows) {
        l.castShadow = ctx.secondShadow;
        l.userData.second = true;
        l.shadow.mapSize.setScalar(Math.min(2048, ctx.shadowSize));
        l.shadow.normalBias = 0.025;
        l.shadow.bias = -0.00022;
        l.shadow.radius = 2;
        Object.assign(l.shadow.camera, { left: -34, right: 34, top: 34, bottom: -34, far: 180 });
        l.shadow.camera.updateProjectionMatrix();
      }
      l.userData.fill = !shadow;
      l.target = sun.target;
      lights.push(l);
      scene.add(l);
    }
    // Hafif kademe: iki gölgesiz dolgu projektörü yerine aynı parlaklıkta tek gök ışığı. Her piksel
    // iki yönlü ışık daha az hesaplar, sahnenin aydınlığı değişmez.
    soft = new THREE.HemisphereLight(0xf4f7ff, 0x3a4350, 0.69);
    add(soft);
    fullLights(ctx.secondShadow);
    // Çim ışıkta daha canlı (dolgun gece görünümü).
    ground.color.setRGB(1.08, 1.12, 1.04);
    dimStands(0.44, new THREE.Color(0.78, 0.9, 1.12), 7);
    // Lamba hâleleri: her çatı şeridinde bir parlama, uzaktan bile ışığın kaynağı görünsün.
    const glow = glowTexture();
    textures.push(glow);
    const halo = new THREE.SpriteMaterial({
      map: glow,
      color: 0xeef4ff,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
      fog: false,
    });
    for (const spot of roofLampSpots(endGap)) {
      const s = new THREE.Sprite(halo);
      s.position.copy(spot);
      s.position.y -= 0.3;
      s.scale.set(22, 12, 1);
      add(s);
    }
    flashes = cameraFlashes(endGap, ctx.lowPower ? 140 : 320);
    add(flashes.points);
    look.setGrade({ contrast: 1.06, saturation: 1.05, warmth: -0.002, vignette: 0.19 });
  }

  if (kind.rain) {
    // Renkler canlı kalır: ışık ve gökyüzü değişmez, yalnızca çim ıslanır ve yağmur yağar.
    ATMOSPHERE.wet.value = 1;
    ground.roughness = Math.min(ground.roughness, 0.78);
    ground.envMapIntensity = 1.08;
    rainFx = rain(ctx.lowPower ? 5000 : 9000);
    if (kind.night) rainFx.material.uniforms.uTint!.value.setRGB(0.9, 0.94, 1);
    add(rainFx.mesh);
  }

  return {
    update(time, focus) {
      // Ana gölge kamerası topu izlerken projektörlerin yönü
      // kamera kesmeleriyle değil, sahanın aydınlatılan bölgesiyle değişir.
      if (kind.night && ctx.shadows) {
        const centre = sun.target.position;
        sun.position.copy(sunOffset).addScaledVector(centre, 0.65);
        for (const l of lights)
          l.position.copy(l.userData.offset as THREE.Vector3).addScaledVector(centre, 0.65);
      } else {
        for (const l of lights) l.position.copy(focus).add(l.userData.offset as THREE.Vector3);
      }
      if (rainFx) {
        rainFx.material.uniforms.uTime!.value = time;
        rainFx.mesh.position.set(focus.x, 0, focus.z);
      }
      if (flashes) flashes.material.uniforms.uTime!.value = time;
    },
    setFullLights: fullLights,
    dispose() {
      ATMOSPHERE.shelter.value = 1;
      ATMOSPHERE.wet.value = 0;
      ATMOSPHERE.night.value = 0;
      for (const [m, c] of tinted) m.color.copy(c);
      const sprites = new Set<THREE.SpriteMaterial>();
      for (const o of extras) {
        scene.remove(o);
        if (o instanceof THREE.Sprite) sprites.add(o.material);
        if (o instanceof THREE.Points || o instanceof THREE.LineSegments) {
          o.geometry.dispose();
          (o.material as THREE.Material).dispose();
        }
      }
      for (const l of lights) {
        scene.remove(l);
        l.shadow.dispose();
      }
      for (const m of sprites) m.dispose();
      for (const t of textures) t.dispose();
    },
  };
}
