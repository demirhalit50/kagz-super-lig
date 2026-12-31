import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { loadCrestTexture } from "./crest-texture";
import { ensureSkinAtlas } from "./face";
import { kitWithImage } from "./kit-image";
import { loadKitCloth } from "./kit-cloth";
import { modelRig, type Kit, type PlayerRig } from "./players";

/** Tek karelik çizimden önce forma görselinin renklerini ve armayı yükle. */
async function prepared(subject: Subject): Promise<Subject> {
  const kit = await kitWithImage(subject.kit);
  if (kit.crest) await loadCrestTexture(kit.crest);
  await loadKitCloth(kit);
  return { ...subject, kit };
}

export interface Subject {
  id: string;
  position: string;
  /** Kulübün iç saha forması (desen, kol, yaka dahil; `fromDesign`). Kaleci kendi formasını giyer. */
  kit: Kit;
}

// Tüm kartlar tek bir tuvali paylaşır. Stadyum, seyirci ve hareket paketini yükleme.
async function createStudio(size = 384) {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const [player, face] = await Promise.all([
    loader.loadAsync(import.meta.env.BASE_URL + "3d/player.glb"),
    loader.loadAsync(import.meta.env.BASE_URL + "3d/face.glb"),
    ensureSkinAtlas(),
  ]);
  const detail = face.scene.getObjectByName("MatchFace");
  if (detail) player.scene.getObjectByName("Head")?.add(detail);
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.setSize(size, size);
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xfff7eb, 0xffdbbf, 1.25));
  const key = new THREE.DirectionalLight(0xfff4e7, 2.18);
  key.position.set(3, 2.5, 4);
  const rim = new THREE.DirectionalLight(0x92bcff, 3);
  rim.position.set(-2, 2, -2);
  scene.add(key, rim);
  const camera = new THREE.PerspectiveCamera(26, 1, 0.01, 10);
  const rigs = new Map<string, PlayerRig>();
  return {
    render({ id, position, kit: outfield }: Subject, turn = 0) {
      for (const r of rigs.values()) r.group.visible = false;
      const keeper = position === "GK";
      const kit: Kit = keeper
        ? {
            primary: "#078775",
            secondary: "#ffffff",
            ...(outfield.crest ? { crest: outfield.crest } : {}),
          }
        : outfield;
      const k = JSON.stringify(kit) + keeper;
      let rig = rigs.get(k);
      if (!rig) {
        rig = modelRig(scene, player, {
          portrait: true,
          slot: keeper ? 0 : 1,
          side: "home",
          kit,
          playerId: id,
          position,
          actions: [],
        });
        rigs.set(k, rig);
      }
      rig.group.visible = true;
      rig.setIdentity?.(id, position);
      rig.update(0, 0, 0, 0, new THREE.Vector3(0, 1.65, 10), true);
      rig.group.rotation.y = -0.09 + turn;
      const center = rig.group.getObjectByName("Head")!.getWorldPosition(new THREE.Vector3());
      center.y -= 0.035;
      camera.position.copy(center).add(new THREE.Vector3(0, 0.035, 1.21));
      camera.lookAt(center);
      renderer.render(scene, camera);
      return renderer.domElement;
    },
    close() {
      scene.traverse((obj) => {
        if (obj instanceof THREE.SkinnedMesh) obj.skeleton.dispose();
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          for (const mat of [obj.material].flat()) {
            mat.map?.dispose();
            mat.dispose();
          }
        }
      });
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}

let studio: ReturnType<typeof createStudio> | undefined;
let idle: number | undefined;
const cache = new Map<string, string>();
let queue = Promise.resolve();
export function requestPortrait(
  subject: Subject,
  signal: AbortSignal,
  show: (url: string) => void,
) {
  const k = JSON.stringify(subject);
  queue = queue
    .then(async () => {
      if (signal.aborted) return;
      const hit = cache.get(k);
      if (hit) {
        show(hit);
        return;
      }
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      if (signal.aborted) return;
      window.clearTimeout(idle);
      const current = (studio ??= createStudio());
      try {
        const instance = await current;
        if (signal.aborted) return;
        const ready = await prepared(subject);
        if (signal.aborted) return;
        const url = instance.render(ready).toDataURL("image/webp", 0.95);
        if (cache.size >= 72) cache.delete(cache.keys().next().value!);
        cache.set(k, url);
        show(url);
      } finally {
        idle = window.setTimeout(() => {
          studio = undefined;
          void current.then((s) => s.close()).catch(() => {});
        }, 1800);
      }
    })
    .catch(() => {
      /* WebGL kapalıysa veya model yoksa baş harfler kalır. */
    });
}

// Profilde gerçek modeli kısa bir yay üzerinde döndür. Son kare 2D tuvalde
// kalır, işlem bittikten sonra WebGL bağlamı sayfada açık tutulmaz.
export async function filmPortrait(
  subject: Subject,
  canvas: HTMLCanvasElement,
  signal: AbortSignal,
) {
  const ctx = canvas.getContext("2d");
  if (!ctx || signal.aborted) return;
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const ready = await prepared(subject);
  if (signal.aborted) return;
  const stage = await createStudio(canvas.width);
  try {
    let start: number | undefined;
    let previous = -Infinity;
    while (!signal.aborted) {
      const now = await new Promise<number>((resolve) => requestAnimationFrame(resolve));
      if (signal.aborted) break;
      if (now - previous < 1000 / 30) continue;
      previous = now;
      start ??= now;
      const t = motion.matches ? 1 : Math.min(1, (now - start) / 2100);
      const image = stage.render(ready, -0.52 * (1 - t) ** 3 + 0.105 * Math.sin(Math.PI * t));
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(image, 0, 0);
      canvas.dataset.ready = "true";
      if (t === 1) break;
    }
  } finally {
    stage.close();
  }
}
