import * as THREE from "three";
import type { Mascot, Side } from "@kagz/shared";
import { loadCrestTexture } from "./crest-texture";
import { daylight } from "./daylight";
import { ATLAS } from "./kit-atlas";
import { loadKitCloth } from "./kit-cloth";
import { kitWithImage } from "./kit-image";
import { mascotAt, type MascotCue, type Pose } from "./mascot-act";
import { BONES, HEAD_Y, JOINTS, mascotGeometry, type BoneName } from "./mascot-body";
import { mascotLook, type MascotLook } from "./mascot-heads";
import { IMAGE_SIZE, loadImageHead } from "./mascot-image";
import { rgb, type Rgb } from "./mascot-mesh";
import type { Kit } from "./players";

/**
 * Kulübün seçtiği maskot saha kenarında (Burak, 2026-12-23): koca kafalı, tüylü kostüm, sırtında
 * kulübün o maçtaki forması. Şablon hayvanların kafası `mascot-heads.ts`'te, yüklenen görselinki
 * `mascot-image.ts`'te; hareketi `mascot-act.ts`'te. Yalnızca görüntüdür.
 */
export interface MascotRig {
  group: THREE.Group;
  /** `near`: tüy katmanları yalnızca yakından çizilir. */
  update(t: number, cue: MascotCue, pace: number, near: boolean): void;
  dispose(): void;
}

const SHELLS = 10;
const HEAD_SCALE = 1.34;
const SINK = 0.05;
const FUR_NOISE = /* glsl */ `
float furHash(vec3 p){ p=fract(p*.3183099+vec3(.1,.17,.13)); p*=17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
`;

/** Kumaş: göbekte yumuşak kıvrımlar. */
const CLOTH = /* glsl */ `(.93+.09*sin(vBind.y*34.+5.*sin(vBind.x*9.+vBind.z*4.)))`;

/** Kürk, kumaş ve parlak parçalar tek malzemede: `fur` 1 tüy, 0,5 kumaş, 0 parlak. */
function bodyMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
  m.onBeforeCompile = (s) => {
    s.vertexShader =
      "attribute float fur;\nvarying float vFur;\nvarying vec3 vBind;\n" +
      s.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvFur=fur;vBind=position;",
      );
    s.fragmentShader =
      "varying float vFur;\nvarying vec3 vBind;\n" +
      FUR_NOISE +
      s.fragmentShader
        .replace(
          "#include <color_fragment>",
          `#include <color_fragment>
          float strand=furHash(floor(vBind*150.));
          diffuseColor.rgb*=mix(1.,.62+.42*strand,step(.9,vFur));
          if(vFur>.4&&vFur<.6) diffuseColor.rgb*=${CLOTH};`,
        )
        .replace(
          "#include <roughnessmap_fragment>",
          "float roughnessFactor=vFur>.9?1.:mix(.2,1.5,vFur);",
        );
  };
  m.customProgramCacheKey = () => "mascot-1";
  return m;
}

/** Tüy katmanı: yüzeyden `h` (0–1) kadar yukarıda, uca doğru seyrelen tutamlar. */
function shellMaterial(h: number, pile: number): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  m.onBeforeCompile = (s) => {
    s.vertexShader =
      "varying vec3 vBind;\n" +
      s.vertexShader.replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vBind=position;
        // Uçlar yer çekimiyle aşağı yatar.
        transformed+=normal*${(h * pile).toFixed(5)}+vec3(0.,${(-h * h * pile * 0.45).toFixed(5)},0.);`,
      );
    s.fragmentShader =
      "varying vec3 vBind;\n" +
      FUR_NOISE +
      s.fragmentShader.replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        vec3 cell=vBind*150.;
        float len=.35+.65*furHash(floor(cell));
        float tuft=.75+.25*furHash(floor(vBind*28.)+7.);
        if(len*tuft<${h.toFixed(3)}) discard;
        diffuseColor.rgb*=${(0.6 + 0.58 * h).toFixed(3)}*(.86+.24*furHash(floor(cell)+3.));`,
      );
  };
  m.customProgramCacheKey = () => `mascot-fur-${h.toFixed(3)}-${pile}`;
  return m;
}

/**
 * Ön ve arka yüzü ayrı dokulu kumaş. `map`: bağlanma pozundaki noktadan (`vBind`) dokuya giden
 * GLSL ifadesi (`vec2 uv`).
 */
function twoFaced(
  front: THREE.Texture,
  back: THREE.Texture,
  map: string,
  key: string,
): { material: THREE.MeshStandardMaterial; set(f: THREE.Texture, b: THREE.Texture): void } {
  const uniforms = { uFront: { value: front }, uBack: { value: back } };
  const material = new THREE.MeshStandardMaterial({ roughness: 0.82 });
  material.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader =
      "varying vec3 vBind;\nvarying float vFace;\n" +
      s.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvBind=position;vFace=normal.z;",
      );
    s.fragmentShader =
      "uniform sampler2D uFront,uBack;\nvarying vec3 vBind;\nvarying float vFace;\n" +
      s.fragmentShader.replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        vec2 uv; ${map}
        vec3 f=texture2D(uFront,uv).rgb, b=texture2D(uBack,uv).rgb;
        diffuseColor.rgb*=mix(b,f,smoothstep(-.06,.06,vFace))*${CLOTH};`,
      );
  };
  material.customProgramCacheKey = () => key;
  return {
    material,
    set(f, b) {
      uniforms.uFront.value = f;
      uniforms.uBack.value = b;
    },
  };
}

/** Tombul gövdeden oyuncu formasının düzlemine: aynı doku (kit-cloth.ts) maskota da giyilir. */
const SHIRT_MAP = /* glsl */ `
  float a=abs(vBind.x), y=vBind.y;
  float arm=smoothstep(.27,.33,a)*smoothstep(1.03,1.07,y);
  vec2 torso=vec2(a*.545,mix(.98,1.545,clamp((y-.655)/.69,0.,1.)));
  vec2 sleeve=vec2(mix(.185,.348,clamp((a-.27)/.205,0.,1.)),1.436+(y-1.19)*.46);
  vec2 q=mix(torso,sleeve,arm);
  uv=vec2(.5+sign(vBind.x)*q.x/${(2 * ATLAS.x).toFixed(2)},(${ATLAS.y1}-q.y)/${(ATLAS.y1 - ATLAS.y0).toFixed(3)});
`;
/** Peluş kafanın ortası, kafa kemiğine göre (m). */
const PILLOW_Y = HEAD_Y + 0.11 - JOINTS.head[1][1];
const PILLOW_MAP = /* glsl */ `
  uv=vec2(.5+vBind.x/${IMAGE_SIZE.toFixed(2)},.5-vBind.y/${IMAGE_SIZE.toFixed(2)});
`;

/** Görseli olmayan formanın iki yüzü: desen, yaka, arma; arkada "12". */
function templateShirt(kit: Kit, crest: CanvasImageSource | null): [THREE.Texture, THREE.Texture] {
  const size = 512;
  const px = (x: number) => (0.5 + x / (2 * ATLAS.x)) * size;
  const py = (y: number) => ((ATLAS.y1 - y) / (ATLAS.y1 - ATLAS.y0)) * size;
  const faces = [false, true].map((rear) => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const g = canvas.getContext("2d")!;
    g.fillStyle = kit.primary;
    g.fillRect(0, 0, size, size);
    g.fillStyle = kit.secondary;
    const w = px(0.19) - px(-0.19);
    const left = px(-0.19);
    if (kit.pattern === "verticalStripes")
      for (let i = 0; i < 4; i++) g.fillRect(left + (w * (2 * i + 0.5)) / 8, 0, w / 8, size);
    if (kit.pattern === "horizontalStripes")
      for (let y = 40; y < size; y += 92) g.fillRect(left, y, w, 46);
    if (kit.pattern === "halves") g.fillRect(size / 2, 0, size / 2, size);
    if (kit.pattern === "chestBand") g.fillRect(left, py(1.36), w, py(1.24) - py(1.36));
    if (kit.pattern === "sash") {
      g.save();
      g.beginPath();
      g.rect(left, 0, w, size);
      g.clip();
      g.lineWidth = 74;
      g.strokeStyle = kit.secondary;
      g.beginPath();
      g.moveTo(rear ? left + w : left, 0);
      g.lineTo(rear ? left : left + w, size);
      g.stroke();
      g.restore();
    }
    // Kollar ve kol ağızları.
    if (kit.sleeve) {
      g.fillStyle = kit.sleeve;
      g.fillRect(0, 0, px(-0.19), py(1.33));
      g.fillRect(px(0.19), 0, size, py(1.33));
    }
    g.fillStyle = kit.secondary;
    g.fillRect(0, 0, px(-0.333), py(1.33));
    g.fillRect(px(0.333), 0, size, py(1.33));
    g.fillStyle = kit.collarColor ?? kit.secondary;
    g.fillRect(px(-0.1), 0, px(0.1) - px(-0.1), py(1.528));
    if (rear) {
      g.save();
      // Arka yüz karşıdan bakınca okunsun.
      g.translate(size, 0);
      g.scale(-1, 1);
      g.fillStyle = kit.numberColor ?? kit.secondary;
      g.strokeStyle = kit.primary;
      g.lineWidth = 12;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.font = "900 190px system-ui, sans-serif";
      g.strokeText("12", size / 2, py(1.26));
      g.fillText("12", size / 2, py(1.26));
      g.restore();
    } else if (crest) g.drawImage(crest, px(0.085) - 34, py(1.38) - 34, 68, 68);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.flipY = false;
    tex.anisotropy = 8;
    return tex;
  });
  return [faces[0]!, faces[1]!];
}

const X = new THREE.Vector3(1, 0, 0);
const NX = new THREE.Vector3(-1, 0, 0);
const dir = new THREE.Vector3();
const upper = new THREE.Quaternion();
const fore = new THREE.Quaternion();
/** Uyluğun boyu (m): çömelirken diz öne, kalça arkaya gider, taban yerde kalır. */
const THIGH = 0.27;

function applyPose(b: Record<BoneName, THREE.Bone>, p: Pose) {
  const fold = Math.acos(1 - Math.min(0.12, Math.max(0, p.crouch)) / THIGH);
  b.hips.position.set(0, JOINTS.hips[1][1] - p.crouch, -THIGH * Math.sin(fold));
  b.hips.rotation.set(0, p.twist * 0.5, p.sway * 0.5);
  b.spine.rotation.set(p.lean, p.twist * 0.5, p.sway * 0.5);
  b.head.rotation.set(...p.head);
  b.tail.rotation.set(0, p.tail, 0);
  for (const [s, up, fo, arm, hand] of [
    [1, p.upperL, p.foreL, b.armL, b.foreL],
    [-1, p.upperR, p.foreR, b.armR, b.foreR],
  ] as const) {
    const from = s > 0 ? X : NX;
    upper.setFromUnitVectors(from, dir.set(up[0] * s, up[1], up[2]).normalize());
    fore.setFromUnitVectors(from, dir.set(fo[0] * s, fo[1], fo[2]).normalize());
    arm.quaternion.copy(upper);
    hand.quaternion.copy(upper).invert().multiply(fore);
  }
  for (const [i, s, thigh, shin] of [
    [0, 1, b.thighL, b.shinL],
    [1, -1, b.thighR, b.shinR],
  ] as const) {
    // Kalça yana yatınca bacaklar dik kalır.
    thigh.rotation.set(-p.legs[i] - fold, 0, s * p.splay - p.sway * 0.5);
    shin.rotation.set(p.knees[i] + fold, 0, 0);
  }
}

/** Görselli maskotun bedeni: kısa tüy, kuyruksuz. */
const plainLook = (fur: Rgb): MascotLook => ({
  fur,
  head: [],
  eyes: { x: 0, y: 0, r: 0.05, iris: fur },
  tubes: [],
  balls: [],
  tail: [{ c: [0, 0.76, -0.3], r: [0.07, 0.07, 0.07], color: fur, k: 0.04 }],
  pile: 0.018,
});

export function mascotRig(side: Side, club: Kit, mascot: Mascot, low = false): MascotRig {
  const group = new THREE.Group();
  group.name = `Mascot-${side}`;
  group.visible = false;
  let closed = false;
  let ready = false;
  const owned: { dispose(): void }[] = [];
  const shells: THREE.SkinnedMesh[] = [];
  const bones = Object.fromEntries(
    BONES.map((name) => {
      const bone = new THREE.Bone();
      bone.name = name;
      return [name, bone];
    }),
  ) as Record<BoneName, THREE.Bone>;
  for (const name of BONES) {
    const [parent, at] = JOINTS[name];
    const from = parent ? JOINTS[parent][1] : [0, 0, 0];
    bones[name].position.set(at[0] - from[0]!, at[1] - from[1]!, at[2] - from[2]!);
    (parent ? bones[parent] : group).add(bones[name]);
  }
  group.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(BONES.map((n) => bones[n]));
  // Koca kafa: boyun formanın yakasına gömülür.
  bones.head.scale.setScalar(HEAD_SCALE);
  bones.head.position.y -= SINK;
  const reach = new THREE.Sphere(new THREE.Vector3(0, 1.25, 0), 2);

  function dress(look: MascotLook, kit: Kit, head: boolean) {
    const made = mascotGeometry(
      look,
      { shorts: rgb(kit.secondary), socks: rgb(kit.primary), boots: rgb(kit.secondary) },
      low,
      head,
    );
    const add = (
      g: THREE.BufferGeometry,
      m: THREE.MeshStandardMaterial | THREE.MeshLambertMaterial,
    ) => {
      const mesh = new THREE.SkinnedMesh(g, m);
      mesh.bind(skeleton, new THREE.Matrix4());
      // Kaba küre: her karede köşelerden hesaplanmasın.
      mesh.boundingSphere = reach;
      group.add(mesh);
      owned.push(g, m);
      return mesh;
    };
    const skin = bodyMaterial();
    daylight(skin);
    add(made.body, skin).castShadow = !low;
    const cloth = twoFaced(...templateShirt(kit, null), SHIRT_MAP, "mascot-shirt-1");
    daylight(cloth.material);
    const shirt = add(made.shirt, cloth.material);
    shirt.castShadow = !low;
    if (!low)
      for (let i = 1; i <= SHELLS; i++) {
        const shell = add(made.fur, shellMaterial(i / SHELLS, look.pile));
        shell.visible = false;
        shells.push(shell);
      }
    else made.fur.dispose();
    // Yüklenen forma ya da arma hazır olunca giydirilir.
    void loadKitCloth(club, low).then(async (c) => {
      const front = c?.front ?? c?.back;
      if (closed) return;
      if (front) return cloth.set(front, c?.back ?? front);
      const crest = club.crest ? await loadCrestTexture(club.crest) : null;
      if (!closed && crest) cloth.set(...templateShirt(kit, crest.image as CanvasImageSource));
    });
  }

  async function open() {
    // Yüklenen formanın renkleri: şort, tozluk ve krampon ona uyar.
    const kit = club.imageUrl ? await kitWithImage(club) : club;
    if (mascot.kind === "template") {
      if (!closed) dress(mascotLook(mascot.animal), kit, true);
    } else {
      const image = await loadImageHead(mascot.url, "#f4f2ec", low);
      if (closed || !image) return;
      dress(plainLook(image.fur), kit, false);
      const face = twoFaced(image.front, image.back, PILLOW_MAP, "mascot-pillow-1");
      daylight(face.material);
      const pillow = new THREE.Mesh(image.geometry, face.material);
      pillow.position.set(0, PILLOW_Y, 0.04);
      pillow.castShadow = !low;
      bones.head.add(pillow);
      owned.push(image.geometry, face.material, image.front, image.back);
    }
    ready = true;
  }
  if (mascot.kind === "template" && !club.imageUrl) {
    dress(mascotLook(mascot.animal), club, true);
    ready = true;
  } else void open();

  return {
    group,
    update(t, cue, pace, near) {
      group.visible = ready;
      if (!ready) return;
      const state = mascotAt(side, t, cue, pace);
      group.position.set(state.x, state.pose.hop, state.z);
      group.rotation.y = state.yaw;
      applyPose(bones, state.pose);
      for (const s of shells) s.visible = near;
    },
    dispose() {
      closed = true;
      for (const o of owned) o.dispose();
      skeleton.dispose();
    },
  };
}
