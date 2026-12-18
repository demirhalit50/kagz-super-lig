import * as THREE from "three";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";

/**
 * 3D tekrarın dosyaları (`public/3d/`, kaynaklar `public/3d/CREDITS.md`). Yalnızca 3D tekrar
 * açılınca yüklenir. Biri yüklenemezse sahne onsuz çizilir: oyuncu modeli yoksa kapsül, stadyum
 * yoksa koyu arka plan, çim yoksa düz yeşil, seyirci modeli yoksa basit figür.
 */
export interface GoalAssets {
  player: GLTF | null;
  stadium: THREE.Texture | null;
  grass: THREE.Texture | null;
  /** Seyirci modelinin pozları (ayaklar y = 0, yüz +z); yoksa tribünde yedek figür. */
  crowd?: THREE.BufferGeometry[];
}

const BASE = `${import.meta.env.BASE_URL}3d/`;

export async function loadGoalAssets(includePrivate = true): Promise<GoalAssets> {
  const gltf = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const tex = new THREE.TextureLoader();
  const [player, stadium, grass, crowd, face] = await Promise.allSettled([
    gltf.loadAsync(`${BASE}player.glb`),
    tex.loadAsync(`${BASE}stadium.jpg`),
    tex.loadAsync(`${BASE}grass.webp`),
    gltf.loadAsync(`${BASE}crowd.glb`),
    gltf.loadAsync(`${BASE}face.glb`),
  ]);
  const ok = <T>(r: PromiseSettledResult<T>) => (r.status === "fulfilled" ? r.value : null);
  const model = ok(player);
  const detail = ok(face)?.scene.getObjectByName("MatchFace");
  if (model && detail instanceof THREE.Mesh && detail.morphTargetDictionary) {
    model.scene.getObjectByName("Head")?.add(detail);
  }
  if (model && includePrivate) model.animations.push(...(await loadPrivateClips()));
  return {
    player: model,
    stadium: ok(stadium),
    grass: ok(grass),
    crowd: crowdPoses(ok(crowd)),
  };
}

/**
 * Mixamo hareketleri (Soccer Game Pack: vuruşlar, kayış, çelme, kaleci, sekiz yönlü koşu):
 * `public/3d/private/mixamo.json`.
 * Repoda değil (Mixamo dosyaları dağıtılamaz): `scripts/build-3d-mixamo.mjs` üretir, sunucuya elle
 * konur. Yoksa boş: oyuncular yedek hareketleri oynar.
 */
async function loadPrivateClips(): Promise<THREE.AnimationClip[]> {
  try {
    const res = await fetch(`${BASE}private/mixamo.json`);
    if (!res.ok) return [];
    const data = (await res.json()) as { clips?: unknown[] };
    return (data.clips ?? []).map((c) =>
      THREE.AnimationClip.parse(c as Parameters<typeof THREE.AnimationClip.parse>[0]),
    );
  } catch {
    return [];
  }
}

/**
 * Seyirci modelinin pozları (her mesh bir poz); model yoksa boş (tribünde yedek figür). Dosyada
 * konumlar sıkıştırılmış (tam sayı + düğüm ölçeği): ondalığa çevrilip düğümün dönüşümü uygulanır,
 * böylece ayaklar y = 0'da, boy metre cinsinden olur.
 */
export function crowdPoses(gltf: GLTF | null): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  if (!gltf) return out;
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((n) => {
    if (!(n instanceof THREE.Mesh)) return;
    const src = n.geometry as THREE.BufferGeometry;
    const g = new THREE.BufferGeometry();
    for (const name of ["position", "normal", "color"]) {
      const a = src.getAttribute(name);
      if (!a) continue;
      const arr = new Float32Array(a.count * a.itemSize);
      for (let i = 0; i < a.count; i++)
        for (let c = 0; c < a.itemSize; c++) arr[i * a.itemSize + c] = a.getComponent(i, c);
      g.setAttribute(name, new THREE.BufferAttribute(arr, a.itemSize));
    }
    if (src.index) g.setIndex(src.index.clone());
    g.applyMatrix4(n.matrixWorld);
    out.push(g);
  });
  return out;
}
