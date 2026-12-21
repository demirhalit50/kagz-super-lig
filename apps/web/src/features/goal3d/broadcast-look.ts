import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { GTAOPass } from "three/examples/jsm/postprocessing/GTAOPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { SMAAPass } from "three/examples/jsm/postprocessing/SMAAPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { FXAAShader } from "three/examples/jsm/shaders/FXAAShader.js";

/**
 * Yayın görünümü (Burak, 2026-12-21: "FIFA kadar güzel"): sahnenin üstüne bindirilen görüntü
 * işleme zinciri. Kademeler:
 * - `high` (geniş ekranlı bilgisayar, gol tekrarı): ortam gölgesi (GTAO; oyuncunun ayağı, kale
 *   direği ve file zemine oturur), ışık parlaması, renk düzeltme ve MSAA (desteklenmezse SMAA);
 * - `medium` (telefonda gol tekrarı): parlama, renk düzeltme, FXAA;
 * - `live` (tam maç, her kare): şimdilik ek geçiş yok (bkz. aşağıdaki not);
 * - `low` (düşük güç): doğrudan çizim, ek geçiş yok.
 */
export type LookTier = "high" | "medium" | "live" | "low";

export function lookTier(opts: { lowPower?: boolean; continuous?: boolean }): LookTier {
  if (opts.lowPower) return "low";
  if (typeof window === "undefined") return "medium";
  const small = Math.min(window.innerWidth, window.innerHeight) < 600;
  const coarse = window.matchMedia?.("(pointer: coarse)").matches ?? false;
  if (opts.continuous) return "live";
  if (small || coarse) return "medium";
  return "high";
}

/**
 * Renk düzeltme (ton eşlemeden sonra, sRGB'de): biraz kontrast ve doygunluk, yayın kamerasındaki
 * hafif sıcak ton ve kenarlarda yumuşak kararma.
 */
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    contrast: { value: 1.055 },
    saturation: { value: 1.065 },
    warmth: { value: 0.006 },
    vignette: { value: 0.2 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float contrast, saturation, warmth, vignette;
    varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      vec3 col = (c.rgb - 0.5) * contrast + 0.5;
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(l), col, saturation);
      col += vec3(warmth, warmth * 0.35, -warmth);
      vec2 d = vUv - 0.5;
      col *= 1.0 - vignette * smoothstep(0.32, 0.95, length(d * vec2(1.15, 1.0)) * 1.25);
      gl_FragColor = vec4(clamp(col, 0.0, 1.0), c.a);
    }`,
};

export interface GradeSettings {
  contrast?: number;
  saturation?: number;
  warmth?: number;
  vignette?: number;
}

export interface BroadcastLook {
  tier: LookTier;
  /** Hava ve atmosfer ön ayarları renk düzeltmesini değiştirir (atmosphere.ts). */
  setGrade(g: GradeSettings): void;
  render(): void;
  setSize(width: number, height: number): void;
  dispose(): void;
}

export function createBroadcastLook(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  tier: LookTier,
): BroadcastLook {
  // Canlıda tek çıktı dönüşümü renderer'da. Tekrarda lineer HDR tamponundan
  // sRGB'ye yalnızca OutputPass geçer. Sonraki geçişler ekran rengini kullanır.
  if (tier === "low" || tier === "live") {
    return {
      tier,
      setGrade: () => {},
      render: () => renderer.render(scene, camera),
      setSize: () => {},
      dispose: () => {},
    };
  }
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  const target = new THREE.WebGLRenderTarget(size.x, size.y, {
    type: THREE.HalfFloatType,
    // Yüksek kademede donanım kenar yumuşatma (MSAA): ince çizgiler ve file için.
    samples: tier === "high" && renderer.capabilities.maxSamples >= 4 ? 4 : 0,
  });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));

  let gtao: GTAOPass | undefined;
  if (tier === "high") {
    gtao = new GTAOPass(scene, camera, size.x, size.y);
    gtao.output = GTAOPass.OUTPUT.Default;
    gtao.blendIntensity = 0.65;
    // Sahne metre ölçeğinde: oyuncu boyunda gölge, stadyumda boğulmasın.
    gtao.updateGtaoMaterial({
      radius: 0.6,
      distanceExponent: 2,
      thickness: 0.8,
      distanceFallOff: 0.6,
      scale: 1,
      samples: 12,
    });
    gtao.updatePdMaterial({
      lumaPhi: 10,
      depthPhi: 2,
      normalPhi: 3,
      radius: 6,
      rings: 2,
      samples: 12,
    });
    // Derinlik yazmayan saydam katmanlar (çim lifleri, temas gölgeleri, halka) gölge hesabına
    // girmesin: çim lifleri yakın planda çimde siyah benekler bırakıyordu (2026-12-21).
    const pass = gtao as unknown as { overrideVisibility(): void };
    const hideLines = pass.overrideVisibility.bind(gtao);
    pass.overrideVisibility = () => {
      hideLines();
      scene.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.Material | undefined;
        if ((o as THREE.Mesh).isMesh && m && !Array.isArray(m) && m.transparent && !m.depthWrite)
          o.visible = false;
      });
    };
    composer.addPass(gtao);
  }

  // Yalnızca gerçekten parlak yerler (projektör, LED pano, beyaz forma güneşte) hafif parlar.
  // Eşik HDR'de 1'in üstü: çim ve forma parlamaz, yalnızca projektör ve LED pano.
  const bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.19, 0.5, 1.15);
  composer.addPass(bloom);
  const output = new OutputPass();
  composer.addPass(output);
  const grade = new ShaderPass(GradeShader);
  composer.addPass(grade);

  let smaa: SMAAPass | undefined;
  let fxaa: ShaderPass | undefined;
  if (tier === "high" && !target.samples) {
    smaa = new SMAAPass(size.x, size.y);
    composer.addPass(smaa);
  } else if (tier === "medium") {
    fxaa = new ShaderPass(FXAAShader);
    fxaa.uniforms.resolution!.value.set(1 / size.x, 1 / size.y);
    composer.addPass(fxaa);
  }

  return {
    tier,
    setGrade(g) {
      for (const [k, v] of Object.entries(g)) {
        const u = grade.uniforms[k];
        if (u && v !== undefined) u.value = v;
      }
    },
    render: () => composer.render(),
    setSize(width, height) {
      composer.setPixelRatio(renderer.getPixelRatio());
      composer.setSize(width, height);
      const buffer = renderer.getDrawingBufferSize(new THREE.Vector2());
      fxaa?.uniforms.resolution!.value.set(1 / buffer.x, 1 / buffer.y);
    },
    dispose() {
      gtao?.dispose();
      bloom.dispose();
      smaa?.dispose();
      fxaa?.dispose();
      grade.dispose();
      output.dispose();
      composer.dispose();
    },
  };
}
