import * as THREE from "three";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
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
  /** Seyirci modelinin pozları (ayaklar y = 0, yüz +z); yoksa tribünde yedek figür. */
  crowd?: THREE.BufferGeometry[];
}

const BASE = `${import.meta.env.BASE_URL}3d/`;

export async function loadGoalAssets(): Promise<GoalAssets> {
  const gltf = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const tex = new THREE.TextureLoader();
  const [player, stadium, grass] = await Promise.allSettled([
    gltf.loadAsync(`${BASE}player.glb`),
    tex.loadAsync(`${BASE}stadium.jpg`),
    tex.loadAsync(`${BASE}grass.webp`),
  ]);
  const ok = <T>(r: PromiseSettledResult<T>) => (r.status === "fulfilled" ? r.value : null);
  return { player: ok(player), stadium: ok(stadium), grass: ok(grass) };
}
