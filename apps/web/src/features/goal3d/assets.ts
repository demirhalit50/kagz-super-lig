import * as THREE from "three";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { setSkinAtlas } from "./face";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";

/**
 * 3D tekrarın dosyaları (`public/3d/`, kaynaklar `public/3d/CREDITS.md`). Yalnızca 3D tekrar
 * açılınca yüklenir. Biri yüklenemezse sahne onsuz çizilir: oyuncu modeli yoksa kapsül, stadyum
 * yoksa koyu arka plan, çim yoksa düz yeşil.
 */
export interface GoalAssets {
  player: GLTF | null;
  stadium: THREE.Texture | null;
  grass: THREE.Texture | null;
}

const BASE = `${import.meta.env.BASE_URL}3d/`;

export async function loadGoalAssets(includePrivate = true): Promise<GoalAssets> {
  const gltf = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const tex = new THREE.TextureLoader();
  const [player, stadium, grass, face, skin] = await Promise.allSettled([
    gltf.loadAsync(`${BASE}player.glb`),
    tex.loadAsync(`${BASE}stadium.jpg`),
    tex.loadAsync(`${BASE}grass.webp`),
    gltf.loadAsync(`${BASE}face.glb`),
    tex.loadAsync(`${BASE}skin.webp`),
  ]);
  const ok = <T>(r: PromiseSettledResult<T>) => (r.status === "fulfilled" ? r.value : null);
  const model = ok(player);
  setSkinAtlas(ok(skin));
  const detail = ok(face)?.scene.getObjectByName("MatchFace");
  if (model && detail instanceof THREE.Mesh && detail.morphTargetDictionary) {
    model.scene.getObjectByName("Head")?.add(detail);
  }
  if (model && includePrivate) model.animations.push(...(await loadPrivateClips()));
  return {
    player: model,
    stadium: ok(stadium),
    grass: ok(grass),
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
