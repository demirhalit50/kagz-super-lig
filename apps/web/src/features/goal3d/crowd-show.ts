import * as THREE from "three";
import type { Side } from "@kagz/shared";
import { crestTextureNow } from "./crest-texture";
import type { Kit } from "./players";
import { END_GAP, ROW_DEPTH, ROW_RISE, SIDE_GAP, STAND_ROWS } from "./stands";

/**
 * Tribün şovu (Burak, 2026-12-21): kale arkalarında kulüp renginde koreografi (kartlarla dev
 * pankart), ev sahibi tribününde meşaleler ve dumanı, golde atan takımın tribününden konfeti.
 * Görseldir; oyun sonucuna ve seyirci modellerine dokunmaz.
 */
export interface CrowdShowOptions {
  derby?: boolean;
  home: Kit;
  away: Kit;
  teamNames?: { home?: string; away?: string };
  endGap?: number;
  lowPower?: boolean;
}

export interface CrowdShow {
  group: THREE.Group;
  /** `cheerT`: golün maç saati (yoksa null); `scorer`: atan takım. */
  update(t: number, cheerT: number | null, scorer: Side | null): void;
  dispose(): void;
}

const HALF_L = 52.5;

/** Kartlarla yapılmış pankart: kulüp renginde şeritler, ortada arma ya da kısa ad. */
function tifoTexture(kit: Kit, name: string, derby: boolean, away: boolean): THREE.CanvasTexture {
  const cols = 160,
    rows = 40,
    cell = 8;
  const small = document.createElement("canvas");
  small.width = cols;
  small.height = rows;
  const g = small.getContext("2d")!;
  // Çapraz şeritler: kulübün iki rengi.
  for (let x = -rows; x < cols; x += 16) {
    g.fillStyle = kit.primary;
    g.beginPath();
    g.moveTo(x, rows);
    g.lineTo(x + 8, rows);
    g.lineTo(x + 8 + rows * 0.5, 0);
    g.lineTo(x + rows * 0.5, 0);
    g.fill();
    g.fillStyle = kit.secondary;
    g.beginPath();
    g.moveTo(x + 8, rows);
    g.lineTo(x + 16, rows);
    g.lineTo(x + 16 + rows * 0.5, 0);
    g.lineTo(x + 8 + rows * 0.5, 0);
    g.fill();
  }
  // Orta pano: arma ve ad.
  g.fillStyle = kit.primary;
  g.fillRect(cols * 0.3, 3, cols * 0.4, rows - 6);
  g.strokeStyle = kit.secondary;
  g.lineWidth = 2;
  g.strokeRect(cols * 0.3 + 1, 4, cols * 0.4 - 2, rows - 8);
  const crest = kit.crest ? crestTextureNow(kit.crest) : null;
  const image = crest?.image as CanvasImageSource | undefined;
  if (image) g.drawImage(image, cols * 0.5 - 15, 6, 30, 28);
  else {
    g.fillStyle = kit.secondary;
    g.font = "bold 22px system-ui, sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(name.slice(0, 3).toLocaleUpperCase("tr-TR"), cols * 0.5, rows * 0.54);
  }
  if (derby || away) {
    const motto = away ? "DEPLASMAN" : "BU ŞEHİR BİZİM";
    g.fillStyle = "#081427";
    g.fillRect(0, 0, cols, rows);
    for (let x = 0; x < cols; x += 4) {
      const h = 4 + Math.round(9 * Math.abs(Math.sin(x * 0.08)));
      g.fillStyle = x % 8 === 0 ? kit.primary : kit.secondary;
      g.fillRect(x, 0, 4, h);
      g.fillRect(x, rows - h, 4, h);
    }
    g.fillStyle = kit.primary;
    g.fillRect(6, 9, 148, 22);
    g.strokeStyle = "#f4faff";
    g.lineWidth = 1;
    g.strokeRect(6, 9, 148, 22);
    g.font = "900 15px sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.lineWidth = 2;
    g.strokeStyle = "#04132d";
    g.strokeText(motto, 80, 20, 139);
    g.fillStyle = "white";
    g.fillText(motto, 80, 20, 139);
  }
  // Her hücre bir kart: hafif ton farkı ve araları.
  const big = document.createElement("canvas");
  big.width = cols * cell;
  big.height = rows * cell;
  const b = big.getContext("2d")!;
  b.imageSmoothingEnabled = false;
  b.drawImage(small, 0, 0, big.width, big.height);
  let s = 3;
  const rnd = () => (s = Math.imul(s, 16807) >>> 0) / 4294967296;
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < cols; x++) {
      const v = rnd();
      b.fillStyle =
        v < 0.5 ? `rgba(0,0,0,${0.18 * (0.5 - v)})` : `rgba(255,255,255,${0.12 * (v - 0.5)})`;
      b.fillRect(x * cell, y * cell, cell, cell);
      if (rnd() < 0.035) {
        // Kartını kaldırmamış seyirci.
        b.fillStyle = "rgba(20,24,30,.85)";
        b.fillRect(x * cell + 1, y * cell + 1, cell - 2, cell - 2);
      }
    }
  b.strokeStyle = "rgba(0,0,0,.22)";
  b.lineWidth = 1;
  for (let x = 0; x <= cols; x++) {
    b.beginPath();
    b.moveTo(x * cell + 0.5, 0);
    b.lineTo(x * cell + 0.5, big.height);
    b.stroke();
  }
  for (let y = 0; y <= rows; y++) {
    b.beginPath();
    b.moveTo(0, y * cell + 0.5);
    b.lineTo(big.width, y * cell + 0.5);
    b.stroke();
  }
  const tex = new THREE.CanvasTexture(big);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Kale arkası tribünün eğimine yaslanan pankart (`sign` -1 batı/ev, +1 doğu/deplasman). */
function tifo(kit: Kit, name: string, sign: number, endGap: number, derby = false) {
  const texture = tifoTexture(kit, name, derby, sign > 0);
  const material = new THREE.ShaderMaterial({
    uniforms: { uMap: { value: texture }, uTime: { value: 0 }, uWave: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform float uTime, uWave;
      varying vec2 vUv;
      void main() {
        vec4 c = texture2D(uMap, vUv);
        // Golde kartlar dalgalanır: yana doğru ilerleyen parıltı.
        float cellX = floor(vUv.x * 160.0), cellY = floor(vUv.y * 40.0);
        float wave = sin(cellX * 0.35 - uTime * 6.0 + cellY * 0.2);
        float lane=abs(vUv.x-.5)*2.;
        float crest=smoothstep(.48,.98,cos(14.*lane-uTime*2.8+vUv.y*2.));
        c.rgb *= 1.0 + uWave * (.32*wave+.6*crest);
        c.rgb+=uWave*crest*vec3(.13,.11,.065);
        gl_FragColor = vec4(c.rgb, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  // Ön sıradan arka sıraya, seyircinin kafası hizasında (kartı başının üstünde tutar).
  const inner = HALF_L + endGap + 0.4;
  const outer = HALF_L + endGap + STAND_ROWS * ROW_DEPTH - 0.4;
  const low = ROW_RISE + 1.62,
    high = STAND_ROWS * ROW_RISE + 1.98;
  const width = sign > 0 ? 55 : 62;
  const geo = new THREE.BufferGeometry();
  const x0 = sign * inner,
    x1 = sign * outer;
  geo.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(
      [x0, low, -width / 2, x0, low, width / 2, x1, high, width / 2, x1, high, -width / 2],
      3,
    ),
  );
  // Doku sahadan bakınca okunur yönde.
  const flip = sign < 0;
  geo.setAttribute(
    "uv",
    new THREE.Float32BufferAttribute(flip ? [1, 0, 0, 0, 0, 1, 1, 1] : [0, 0, 1, 0, 1, 1, 0, 1], 2),
  );
  geo.setIndex(flip ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, material);
  mesh.name = "Tifo";
  return { mesh, material, texture };
}

function softDot(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.4, "rgba(255,255,255,.45)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

/** Meşaleler: parlak kırmızı alev, çevresine kızıl ışık, yukarı kıvrılan pembe-gri duman. */
function flares(sign: number, endGap: number, count: number, smokePer: number, dot: THREE.Texture) {
  const group = new THREE.Group();
  const spots: THREE.Vector3[] = [];
  for (let i = 0; i < count; i++) {
    const z = -24 + (48 * (i + 0.5)) / count + Math.sin(i * 7.3) * 2;
    const row = 1 + ((i * 5) % 6);
    spots.push(
      new THREE.Vector3(
        sign * (HALF_L + endGap + (row + 0.5) * ROW_DEPTH),
        (row + 1) * ROW_RISE + 1.9,
        z,
      ),
    );
  }
  const core = new THREE.SpriteMaterial({
    map: dot,
    color: new THREE.Color(9, 2.2, 1.1),
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    transparent: true,
  });
  const glow = new THREE.SpriteMaterial({
    map: dot,
    color: new THREE.Color(1.4, 0.32, 0.14),
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    transparent: true,
  });
  const sprites: THREE.Sprite[] = [];
  for (const p of spots) {
    const a = new THREE.Sprite(core);
    a.position.copy(p);
    a.scale.setScalar(0.7);
    const b = new THREE.Sprite(glow);
    b.position.copy(p);
    b.scale.setScalar(7);
    sprites.push(a, b);
    group.add(a, b);
  }
  // Duman: her meşaleden yükselen parçacıklar (konum gölgelendiricide zamandan).
  const n = count * smokePer;
  const base = new Float32Array(n * 3);
  const seed = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    base.set(spots[i % count]!.toArray(), i * 3);
    seed[i] = (i * 0.618034) % 1;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(base, 3));
  geo.setAttribute("seed", new THREE.BufferAttribute(seed, 1));
  const smoke = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uTime: { value: 0 }, uMap: { value: dot }, uWind: { value: -sign } },
    vertexShader: /* glsl */ `
      attribute float seed;
      uniform float uTime, uWind;
      varying float vAge;
      void main() {
        float age = fract(uTime * 0.09 + seed);
        vAge = age;
        vec3 p = position;
        float k = seed * 43.0;
        p.y += age * 9.0;
        p.x += uWind * age * age * 9.0 + sin(k + uTime * 0.5) * age * 1.6;
        p.z += cos(k * 1.7) * age * 6.0;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = (4.0 + age * 20.0) * 120.0 / -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      varying float vAge;
      void main() {
        float a = texture2D(uMap, gl_PointCoord).a;
        // Alevin yanında kızıl, yükseldikçe gri.
        vec3 c = mix(vec3(1.0, 0.45, 0.38), vec3(0.62, 0.6, 0.62), smoothstep(0.0, 0.35, vAge));
        gl_FragColor = vec4(c, a * 0.1 * smoothstep(0.0, 0.06, vAge) * (1.0 - smoothstep(0.45, 1.0, vAge)));
      }`,
  });
  const smokePoints = new THREE.Points(geo, smoke);
  smokePoints.frustumCulled = false;
  group.add(smokePoints);
  const light = new THREE.PointLight(0xff4a26, 0, 34, 1.6);
  light.position.set(sign * (HALF_L + endGap + 3), 4, 0);
  group.add(light);
  return { group, sprites, smoke, light, geo };
}

/** Golde atan takımın tribününden konfeti: renkleri kulübün, dönerek süzülür. */
function confetti(count: number) {
  const pos = new Float32Array(count * 3);
  const color = new Float32Array(count * 3);
  const seed = new Float32Array(count);
  for (let i = 0; i < count; i++) seed[i] = ((i * 0.754877) % 1) + Math.floor(i / 3) * 0.0001;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(color, 3));
  geo.setAttribute("seed", new THREE.BufferAttribute(seed, 1));
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uAge: { value: -1 } },
    vertexShader: /* glsl */ `
      attribute float seed;
      attribute vec3 color;
      uniform float uAge;
      varying vec3 vColor;
      varying float vSpin;
      void main() {
        vColor = color;
        float a = uAge - seed * 0.8;
        vec3 p = position;
        // Atış: önce sahaya doğru savrulur, sonra süzülerek düşer.
        float fall = max(a, 0.0);
        p.y += 5.0 * fall - 2.2 * fall * fall;
        p.y = max(p.y, position.y - 9.0 + 0.5 * sin(seed * 91.0));
        p.x += sin(seed * 57.0 + fall * 3.0) * 0.6 * fall;
        p.z += cos(seed * 33.0 + fall * 2.0) * 0.6 * fall;
        vSpin = sin(seed * 100.0 + uAge * (7.0 + seed * 9.0));
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = (a > 0.0 && uAge < 9.0 ? 1.0 : 0.0) * 22.0 / -mv.z * 6.0;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying float vSpin;
      void main() {
        // Dönen kağıt: genişliği değişen dikdörtgen, ışığı yakaladıkça parlar.
        vec2 q = gl_PointCoord - 0.5;
        if (abs(q.x) > 0.18 + 0.3 * abs(vSpin) || abs(q.y) > 0.42) discard;
        gl_FragColor = vec4(vColor * (0.75 + 0.45 * abs(vSpin)), 1.0);
      }`,
  });
  const points = new THREE.Points(geo, material);
  points.frustumCulled = false;
  return { points, material, geo };
}

export function crowdShow(opts: CrowdShowOptions): CrowdShow {
  const endGap = opts.endGap ?? END_GAP;
  const group = new THREE.Group();
  group.name = "CrowdShow";
  const names = { home: opts.teamNames?.home ?? "EV", away: opts.teamNames?.away ?? "DEP" };
  const homeTifo = tifo(opts.home, names.home, -1, endGap, opts.derby);
  const awayTifo = tifo(opts.away, names.away, 1, endGap, opts.derby);
  group.add(homeTifo.mesh, awayTifo.mesh);
  const dot = softDot();
  const fire = flares(-1, endGap, opts.lowPower ? 6 : 10, opts.lowPower ? 18 : 44, dot);
  const visitors = flares(1, endGap, opts.lowPower ? 4 : 8, opts.lowPower ? 15 : 36, dot);
  group.add(fire.group, visitors.group);
  const paper = confetti(opts.lowPower ? 1400 : 3200);
  group.add(paper.points);
  let lastCheer: number | null = null;

  /** Konfetiyi atan takımın kale arkası tribününün önüne ve üstüne yerleştir. */
  function throwConfetti(scorer: Side) {
    const kit = scorer === "home" ? opts.home : opts.away;
    const sign = scorer === "home" ? -1 : 1;
    const pos = paper.geo.getAttribute("position") as THREE.BufferAttribute;
    const col = paper.geo.getAttribute("color") as THREE.BufferAttribute;
    const colors = [
      new THREE.Color(kit.primary),
      new THREE.Color(kit.secondary),
      new THREE.Color(1, 1, 1),
    ];
    let s = 9;
    const rnd = () => (s = Math.imul(s, 16807) >>> 0) / 4294967296;
    for (let i = 0; i < pos.count; i++) {
      const back = rnd() * STAND_ROWS * ROW_DEPTH;
      const y = (back / ROW_DEPTH + 1) * ROW_RISE + 2.5 + rnd() * 2;
      if (rnd() < 0.55) {
        // Kale arkası tribün.
        pos.setXYZ(i, sign * (HALF_L + endGap + back), y, (rnd() - 0.5) * 70);
      } else {
        // Yan tribünlerin o kaleye yakın bölümü: yayın kamerası da görür.
        const near = rnd() < 0.5 ? -1 : 1;
        pos.setXYZ(i, sign * (18 + rnd() * 40), y, near * (34 + SIDE_GAP + back));
      }
      const c = colors[Math.floor(rnd() * 3)]!;
      col.setXYZ(i, c.r, c.g, c.b);
    }
    pos.needsUpdate = col.needsUpdate = true;
  }

  return {
    group,
    update(t, cheerT, scorer) {
      const since = cheerT === null ? -1 : t - cheerT;
      const wave = since >= 0 && since < 8 ? Math.min(1, since / 0.4) * (1 - since / 8) : 0;
      for (const m of [homeTifo.material, awayTifo.material]) {
        m.uniforms.uTime!.value = t;
        m.uniforms.uWave!.value =
          (m === awayTifo.material) === (scorer === "away") ? wave : opts.derby ? 0.68 : 0;
      }
      for (const bank of [fire, visitors]) {
        const boost = (bank === visitors) === (scorer === "away") ? wave : 0;
        const strength = bank === visitors ? 0.52 + boost : 1 + 0.52 * boost;
        bank.smoke.uniforms.uTime!.value = t;
        // Alev titrer.
        const flicker = 0.85 + 0.15 * Math.sin(t * 23) * Math.sin(t * 7.1);
        for (let i = 0; i < bank.sprites.length; i += 2) {
          const f = flicker * (0.9 + 0.1 * Math.sin(t * 17 + i));
          bank.sprites[i]!.scale.setScalar(0.82 * strength * f);
          bank.sprites[i + 1]!.scale.setScalar(7.7 * strength * f);
        }
        bank.light.intensity = opts.lowPower ? 0 : 60 * flicker * strength;
      }
      if (cheerT !== lastCheer) {
        lastCheer = cheerT;
        if (cheerT !== null) throwConfetti(scorer ?? "home");
      }
      paper.material.uniforms.uAge!.value = since;
    },
    dispose() {
      for (const x of [homeTifo, awayTifo]) {
        x.mesh.geometry.dispose();
        x.material.dispose();
        x.texture.dispose();
      }
      for (const bank of [fire, visitors]) {
        bank.geo.dispose();
        bank.smoke.dispose();
        for (const sp of bank.sprites) sp.material.dispose();
      }
      paper.geo.dispose();
      paper.material.dispose();
      dot.dispose();
    },
  };
}
