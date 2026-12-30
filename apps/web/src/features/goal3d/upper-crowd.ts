import * as THREE from "three";
import { ATMOSPHERE } from "./daylight";
import type { CrowdMood } from "./crowd-mood";
import { fanGeometry, fanMaterial, fanUniforms } from "./fans";
import type { Kit } from "./players";
import { END_GAP, ROW_DEPTH, ROW_RISE, SIDE_GAP, STAND_ROWS } from "./stands";
import { TIER } from "./upper-tier";

/**
 * Üst tribündeki insanlar (Burak, 2026-12-23): eskiden dokuya boyanmış siluetlerdi. Alt tribündeki
 * taraftar modellerinin birkaç duruşu açılışta bir kez küçük bir atlasa çizilir, her koltuğa o
 * resimlerden biri konur. Kişi başına iki üçgen; golde kalkar, zıplar, kolları havadadır.
 */
export interface UpperCrowd {
  group: THREE.Group;
  update(mood: CrowdMood): void;
  dispose(): void;
}

const COLS = 16;
/** Atlasın satırları: sakin, coşkulu, üzgün. */
const MOODS = [
  { cheer: 0, sad: 0 },
  { cheer: 1, sad: 0 },
  { cheer: 0, sad: 1 },
];
const CELL = { w: 1.5, h: 2.3, px: 64, py: 98 };

const hash = (n: number) => {
  let h = Math.imul(n ^ (n >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
};

/** Taraftarların resmini bir kez çizer. */
function atlas(renderer: THREE.WebGLRenderer, kit: Kit): THREE.WebGLRenderTarget {
  const n = COLS * MOODS.length;
  const target = new THREE.WebGLRenderTarget(COLS * CELL.px, MOODS.length * CELL.py, {
    type: THREE.HalfFloatType,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
    samples: 4,
  });
  const primary = new THREE.Color(kit.primary);
  const secondary = new THREE.Color(kit.secondary);
  const uniforms = fanUniforms(primary, primary);
  const geometry = fanGeometry();
  const attr = (size: number, f: (i: number) => number[]) =>
    new THREE.InstancedBufferAttribute(
      new Float32Array(Array.from({ length: n }, (_, i) => f(i)).flat()),
      size,
    );
  geometry.setAttribute(
    "aPhase",
    attr(1, (i) => [hash(i % COLS) * Math.PI * 2]),
  );
  geometry.setAttribute(
    "aScarf",
    attr(3, () => secondary.toArray()),
  );
  geometry.setAttribute(
    "aSit",
    attr(1, () => [0]),
  );
  geometry.setAttribute(
    "aWho",
    attr(3, (i) => [i % 3 === 1 ? 1 : 0, 0, 0]),
  );
  const material = fanMaterial(uniforms);
  const mesh = new THREE.InstancedMesh(geometry, material, n);
  mesh.frustumCulled = false;
  const neutral = [0x232b38, 0xb9b3a4, 0x4a4436, 0x6d7780];
  const tint = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const c = i % COLS;
    mesh.setMatrixAt(
      i,
      new THREE.Matrix4().makeTranslation(
        (c - (COLS - 1) / 2) * CELL.w,
        -Math.floor(i / COLS) * 4,
        0,
      ),
    );
    if (c % 8 < 6) tint.copy(primary);
    else if (c % 8 === 6) tint.copy(secondary);
    else tint.setHex(neutral[c % neutral.length]!);
    mesh.setColorAt(i, tint.multiplyScalar(0.62 + 0.38 * hash(c + 40)));
  }
  const scene = new THREE.Scene();
  scene.add(mesh, new THREE.HemisphereLight(0xe2f4ff, 0x9aa392, 1.7));
  const sun = new THREE.DirectionalLight(0xfff2dc, 1.7);
  sun.position.set(-3, 5, 6);
  scene.add(sun);
  const half = (COLS * CELL.w) / 2;
  const camera = new THREE.OrthographicCamera(-half, half, CELL.h, 0, 0.1, 20);
  const before = {
    target: renderer.getRenderTarget(),
    clear: renderer.getClearColor(new THREE.Color()),
    alpha: renderer.getClearAlpha(),
    auto: renderer.autoClear,
  };
  renderer.setClearColor(0x0a0f18, 0);
  renderer.autoClear = false;
  target.scissorTest = true;
  MOODS.forEach((m, row) => {
    uniforms.uCheer.value.setScalar(m.cheer);
    uniforms.uSad.value.setScalar(m.sad);
    uniforms.uTime.value = 5.3;
    uniforms.uBall.value.set(0, 60);
    target.viewport.set(0, row * CELL.py, COLS * CELL.px, CELL.py);
    target.scissor.copy(target.viewport);
    camera.position.set(0, -row * 4 - 0.02, 10);
    renderer.setRenderTarget(target);
    renderer.clear();
    renderer.render(scene, camera);
  });
  renderer.setRenderTarget(before.target);
  renderer.setClearColor(before.clear, before.alpha);
  renderer.autoClear = before.auto;
  geometry.dispose();
  material.dispose();
  mesh.dispose();
  return target;
}

export function upperCrowd(
  renderer: THREE.WebGLRenderer,
  home: Kit,
  away: Kit,
  endGap = END_GAP,
): UpperCrowd {
  const group = new THREE.Group();
  group.name = "UpperCrowd";
  const base = STAND_ROWS * ROW_RISE;
  const start = STAND_ROWS * ROW_DEPTH;
  const uniforms = { uTime: { value: 0 }, uTense: { value: 0 } };
  const spare: { dispose(): void }[] = [];
  const sides: { joy: { value: number }; grief: { value: number }; team: 0 | 1 }[] = [];
  const quad = new THREE.PlaneGeometry(CELL.w, CELL.h).translate(0, CELL.h / 2, 0);
  spare.push(quad);
  const targets = [home, away].map((kit) => atlas(renderer, kit));
  spare.push(...targets);
  for (const side of [0, 1, 2, 3]) {
    const team = side === 1 ? 1 : 0;
    const along = side % 2 ? 34 + SIDE_GAP : 52.5 + endGap;
    const out = side % 2 ? 52.5 + endGap : 34 + SIDE_GAP;
    const sign = side < 2 ? 1 : -1;
    const repeats = Math.round(along / TIER.repeat);
    const total = repeats * TIER.seats;
    // Üst tribünün tek dev sınır küresi her açıdan kadraja giriyordu.
    const blocks = Array.from({ length: 8 }, () => ({
      places: [] as number[],
      looks: [] as number[],
      box: new THREE.Box3(),
    }));
    const center = new THREE.Vector3();
    for (let row = 0; row < TIER.rows; row++) {
      // Dokudaki basamak çizgisi: `terraceMap` satırları yukarıdan sayar.
      const v = 1 - (18 + row * 21) / 512;
      const f = (v - 0.137) / (1 - 0.137);
      const d = start + TIER.depth * f - 0.1;
      const y = base + TIER.from + (TIER.to - TIER.from) * f;
      for (let j = 0; j < total; j++) {
        const seat = j % TIER.seats;
        const block = seat % 28;
        if (block < 2 || (row > 13 && block >= 12 && block <= 17)) continue;
        const key = (side * 64 + row) * 1024 + j;
        if (hash(key) < 0.07) continue;
        const u = (j + 10 / 18) / total;
        const x = (along + d) * (-1 + 2 * u) * sign;
        const z = -(out + d) * sign;
        const { places, looks, box } = blocks[Math.floor(u * blocks.length)]!;
        center.set(side % 2 ? -z : x, y, side % 2 ? x : z);
        box.expandByPoint(center);
        places.push(center.x, center.y, center.z);
        looks.push(
          Math.floor(hash(key + 7) * COLS),
          hash(key + 13),
          // Çatı altına doğru koyulaşır; kişiden kişiye ışık farkı.
          (0.36 + 0.5 * (row / TIER.rows)) * (0.7 + 0.45 * hash(key + 29)),
        );
      }
    }
    const joy = { value: 0 };
    const grief = { value: 0 };
    // Resimler sahaya bakar.
    const yaw = [0, -Math.PI / 2, Math.PI, Math.PI / 2][side]!;
    const material = new THREE.MeshBasicMaterial({
      map: targets[team]!.texture,
      alphaTest: 0.5,
      toneMapped: false,
    });
    material.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, {
        uTime: uniforms.uTime,
        uFanNight: ATMOSPHERE.night,
        uTense: uniforms.uTense,
        uJoy: joy,
        uGrief: grief,
      });
      s.vertexShader =
        "attribute vec3 place,look;\nuniform float uTime,uJoy,uGrief,uTense;\nvarying float vShade;\n" +
        s.vertexShader
          .replace(
            "#include <uv_vertex>",
            `#include <uv_vertex>
            float row=uJoy>.12+.3*look.y?1.:uGrief>.2+.5*look.y?2.:0.;
            // Coşan taraftar gibi, kalkmış kollar arada bir de sakin tribünde görünür.
            if(row<.5&&fract(uTime*.05+look.y*9.)<.12+.5*uTense) row=1.;
            vMapUv=vec2((look.x+uv.x)/${COLS}.,(row+uv.y)/${MOODS.length}.);
            vShade=look.z*mix(.61,.92,smoothstep(0.,1.8,position.y));`,
          )
          .replace(
            "#include <begin_vertex>",
            `vec3 transformed=position;
            transformed.x*=look.y<.5?-1.:1.;
            transformed.x+=position.y*.03*sin(uTime*2.3+look.y*40.);
            transformed.xz=vec2(${Math.cos(yaw).toFixed(4)}*transformed.x,${(-Math.sin(yaw)).toFixed(4)}*transformed.x);
            transformed+=place;
            transformed.y+=(.05*step(.6,look.y)+.3*uJoy)*abs(sin(uTime*(4.+2.*look.y)+look.y*60.));`,
          );
      s.fragmentShader =
        "varying float vShade;\nuniform float uFanNight;\n" +
        s.fragmentShader.replace(
          "#include <map_fragment>",
          "#include <map_fragment>\ndiffuseColor.rgb*=vShade*mix(1.,1.55,uFanNight);",
        );
    };
    material.side = THREE.DoubleSide;
    material.customProgramCacheKey = () => `upper-crowd-${side}`;
    spare.push(material);
    for (const { places, looks, box } of blocks) {
      if (!places.length) continue;
      const geometry = new THREE.InstancedBufferGeometry();
      geometry.index = quad.index;
      geometry.setAttribute("position", quad.getAttribute("position"));
      geometry.setAttribute("uv", quad.getAttribute("uv"));
      geometry.setAttribute(
        "place",
        new THREE.InstancedBufferAttribute(new Float32Array(places), 3),
      );
      geometry.setAttribute("look", new THREE.InstancedBufferAttribute(new Float32Array(looks), 3));
      geometry.instanceCount = places.length / 3;
      geometry.boundingSphere = box.expandByScalar(3).getBoundingSphere(new THREE.Sphere());
      group.add(new THREE.Mesh(geometry, material));
      spare.push(geometry);
    }
    sides.push({ joy, grief, team });
  }
  return {
    group,
    update(mood) {
      uniforms.uTime.value = mood.time;
      uniforms.uTense.value = mood.tense[0];
      for (const s of sides) {
        s.joy.value = mood.cheer[s.team];
        s.grief.value = mood.sad[s.team];
      }
    },
    dispose() {
      for (const o of spare) o.dispose();
    },
  };
}
