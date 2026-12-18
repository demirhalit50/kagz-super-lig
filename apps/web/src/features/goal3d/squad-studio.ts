import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { modelRig, type PlayerRig } from "./players";

export interface Subject {
  id: string;
  position: string;
  primary: string;
  secondary: string;
}

// Tüm kartlar tek bir tuvali paylaşır. Stadyum, seyirci ve hareket paketini yükleme.
async function createStudio() {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const [player, face] = await Promise.all(
    ["player", "face"].map((name) =>
      loader.loadAsync(import.meta.env.BASE_URL + "3d/" + name + ".glb"),
    ),
  );
  const detail = face!.scene.getObjectByName("MatchFace");
  if (detail) player!.scene.getObjectByName("Head")?.add(detail);
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.setSize(240, 240);
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xfff7eb, 0xffdbbf, 1.78));
  const key = new THREE.DirectionalLight(0xfff4e7, 2.18);
  key.position.set(2, 3, 4);
  const rim = new THREE.DirectionalLight(0x92bcff, 4);
  rim.position.set(-2, 2, -2);
  scene.add(key, rim);
  const camera = new THREE.PerspectiveCamera(26, 1, 0.01, 10);
  const rigs = new Map<string, PlayerRig>();
  return {
    render({ id, position, primary, secondary }: Subject) {
      for (const r of rigs.values()) r.group.visible = false;
      const keeper = position === "GK";
      const kit = keeper ? { primary: "#078775", secondary: "#ffffff" } : { primary, secondary };
      const k = kit.primary + kit.secondary + keeper;
      let rig = rigs.get(k);
      if (!rig) {
        rig = modelRig(scene, player!, {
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
      rig.update(0, 0, 0, 0, new THREE.Vector3(-2, 1, 10), true);
      rig.group.rotation.y = -0.19;
      const center = rig.group.getObjectByName("Head")!.getWorldPosition(new THREE.Vector3());
      center.y -= 0.048;
      camera.position.copy(center).add(new THREE.Vector3(0, 0.04, 1.38));
      camera.lookAt(center);
      renderer.render(scene, camera);
      return renderer.domElement.toDataURL("image/webp", 0.9);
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
        const url = instance.render(subject);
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
