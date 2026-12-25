import * as THREE from "three";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";

/**
 * Three, `onBeforeRender`'ı kopyalamaz. Çene ve boyun teni baş kemiğine göre konumunu her çizimden
 * önce oradan alır; kopyada eksik kalınca maç kamerasının matrisiyle hesaplanıp ağız ve çeneye
 * açık renkli bir bant çiziyordu.
 */
export function clonePlayer(group: THREE.Group) {
  const model = cloneSkinned(group);
  const sources: THREE.Object3D[] = [];
  group.traverse((o) => sources.push(o));
  let i = 0;
  model.traverse((o) => {
    o.onBeforeRender = sources[i++]!.onBeforeRender;
  });
  return model;
}

// Yalnızca kart açılırken, sahadaki formayı ve yüzü aynı WebGL bağlamında çiz.
// Kamerayı başa göre kurarak koşu ve kaleci uçuşunda da portreyi dik tut.
export function renderPortrait(renderer: THREE.WebGLRenderer, group: THREE.Group) {
  const canvas = document.createElement("canvas");
  const size = 240;
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const model = clonePlayer(group);
  const head = model.getObjectByName("Head");
  if (!head) return;
  const studio = new THREE.Scene();
  studio.background = new THREE.Color(0x182d41);
  model.visible = true;
  studio.add(model);
  model.updateMatrixWorld(true);
  const q = head.getWorldQuaternion(new THREE.Quaternion());
  const center = head
    .getWorldPosition(new THREE.Vector3())
    .add(new THREE.Vector3(0, 0.02, 0).applyQuaternion(q));
  const camera = new THREE.PerspectiveCamera(27, 1, 0.01, 5);
  camera.position.copy(center).add(new THREE.Vector3(0.16, 0.04, 1.04).applyQuaternion(q));
  camera.up.applyQuaternion(q);
  camera.lookAt(center);
  const lights = new THREE.Group();
  const key = new THREE.DirectionalLight(0xfff4e7, 2.2);
  key.position.set(2, 3, 4);
  const rim = new THREE.DirectionalLight(0xbde4ff, 3);
  rim.position.set(-2, 2, -2);
  lights.add(new THREE.HemisphereLight(0xe9f5ff, 0xffdbbf, 1.2), key, rim);
  lights.quaternion.copy(q);
  studio.add(lights);
  const previous = renderer.getRenderTarget();
  const target = new THREE.WebGLRenderTarget(size, size, {
    colorSpace: THREE.SRGBColorSpace,
    samples: 2,
  });
  try {
    renderer.setRenderTarget(target);
    renderer.render(studio, camera);
    const pixels = new Uint8Array(size * size * 4);
    renderer.readRenderTargetPixels(target, 0, 0, size, size, pixels);
    const image = ctx.createImageData(size, size);
    const stride = size * 4;
    for (let row = 0; row < size; row++) {
      image.data.set(pixels.subarray(row * stride, (row + 1) * stride), (size - row - 1) * stride);
    }
    ctx.putImageData(image, 0, 0);
    return canvas.toDataURL();
  } finally {
    renderer.setRenderTarget(previous);
    target.dispose();
    // Geometri ve malzemeler sahadaki oyuncuyla ortak.
    model.traverse((o) => {
      if (o instanceof THREE.SkinnedMesh) o.skeleton.dispose();
    });
  }
}
