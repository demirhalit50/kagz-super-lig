import * as THREE from "three";

// Uzak tribünün çatısı ve taşıyıcıları. Hem zeminde hem forma üzerinde aynı dünya koordinatı.
const shade = `
float roofShade(vec3 p){
  vec2 q=p.xz-vec2(.97,-.67)*p.y;
  float edge=q.y+17.4-.19*q.x+.0016*q.x*q.x;
  float roof=1.-smoothstep(-.58,.58,edge);
  float post=abs(fract((q.x+q.y*.58)/6.)-.5)*6.;
  float crossbar=1.-smoothstep(.05,.46,abs(edge-1.25));
  float truss=(1.-smoothstep(.06,.39,post))*(1.-smoothstep(.9,1.6,edge));
  return max(roof,max(crossbar,truss)*.41);
}
vec3 pitchPosition(){
  return cameraPosition-(vec4(vViewPosition,0.)*viewMatrix).xyz;
}
`;

/**
 * Hava ön ayarlarının (atmosphere.ts) bütün malzemelere aynı anda verdiği değerler: çatı gölgesi
 * (gece yok), ıslaklık (yağmurda çim koyulaşır ve parlar).
 */
export const ATMOSPHERE = {
  shelter: { value: 1 },
  wet: { value: 0 },
  night: { value: 0 },
};

/** Herhangi bir yeni gölge haritası veya tam ekran geçişi gerektirmez. */
const lit = new WeakSet<THREE.MeshStandardMaterial>();
export function daylight(mat: THREE.MeshStandardMaterial) {
  if (lit.has(mat)) return;
  lit.add(mat);
  const compile = mat.onBeforeCompile;
  const key = mat.customProgramCacheKey();
  mat.customProgramCacheKey = () => key + "-day";
  mat.onBeforeCompile = (shader, renderer) => {
    compile.call(mat, shader, renderer);
    shader.uniforms = Object.assign(shader.uniforms ?? {}, {
      uShelter: ATMOSPHERE.shelter,
      uWet: ATMOSPHERE.wet,
      uNight: ATMOSPHERE.night,
    });
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "void main() {",
        "uniform float uShelter;\nuniform float uWet;\nuniform float uNight;\n" +
          shade +
          "\nvoid main() {",
      )
      .replace(
        "#include <opaque_fragment>",
        `
      vec3 world=pitchPosition();
      float shelter=roofShade(world)*uShelter;
      outgoingLight*=mix(vec3(1.),vec3(.55,.65,.77),shelter);
      // Gece: saha projektörle dolu, çizgi dışı karanlığa iner.
      float beyond=length(max(abs(world.xz)-vec2(52.5,34.),0.));
      // Dört köşe projektörünün sahaya düşen geniş ışık havuzları: ortası ve köşeler parlak,
      // aralar biraz loş (gece yayınlarındaki dalgalı aydınlık).
      vec2 pool=abs(world.xz)-vec2(30.,19.);
      float lit=.76+.20*exp(-dot(pool,pool)/900.)+.08*exp(-dot(world.xz,world.xz)/700.);
      outgoingLight*=mix(1.,lit*mix(1.,.45,smoothstep(0.,13.,beyond)),uNight);
      #include <opaque_fragment>
    `,
      );
  };
}

export function kitDaylight(group: THREE.Group) {
  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
      daylight(obj.material);
      rimLight(obj.material);
    }
  });
}

const rimmed = new WeakSet<THREE.MeshStandardMaterial>();
/**
 * Kenar ışığı (yayın görünümü, 2026-12-21): oyuncunun kenarlarında stadyum ışığından gelen ince
 * parlaklık. Yayın kamerasında oyuncu çimden ayrışır; tek ek işlem, yeni ışık ya da geçiş yok.
 */
function rimLight(mat: THREE.MeshStandardMaterial) {
  if (rimmed.has(mat)) return;
  rimmed.add(mat);
  const compile = mat.onBeforeCompile;
  const key = mat.customProgramCacheKey();
  mat.customProgramCacheKey = () => key + "-rim";
  mat.onBeforeCompile = (shader, renderer) => {
    compile.call(mat, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <opaque_fragment>",
      `
      float facing=clamp(dot(normal,normalize(vViewPosition)),0.,1.);
      // Ana ışık omuz ve dizlerde kalır. Forma altındaki dolgu, ışığa
      // bakmayan yüzlerde azalır. Dünya uzayı kamera dönerken sabittir.
      vec3 surfaceUp=(vec4(normal,0.)*viewMatrix).xyz;
      float keyFacing=dot(surfaceUp,vec3(-.594,.686,.420));
      float litSide=smoothstep(-.56,.80,keyFacing);
      float underside=1.-smoothstep(-.74,.09,surfaceUp.y);
      float sculpt=mix(.74,1.085,litSide)*(1.-.18*underside);
      outgoingLight*=mix(1.,sculpt,.77+.23*uNight);
      float rim=pow(1.-facing,3.2)*smoothstep(-.60,.55,surfaceUp.y-.32*keyFacing);
      outgoingLight+=vec3(.88,.95,1.)*rim*(.115+.26*dot(outgoingLight,vec3(.33)));
      #include <opaque_fragment>
    `,
    );
  };
}

// Düşük güçte ikinci kamera ve gölge haritası yok. Eklemleri güneş yönünde
// zemine izdüşür. Kol ve bacakların gölgesi animasyonla birlikte hareket eder.
/**
 * Telefonda gölge haritası yerine yere yansıtılmış gölgeler. `directions`: ışığın yere düşürdüğü
 * kayma (yükseklik başına x, z). Gece maçında dört projektörden dört soluk gölge.
 */
export function projectedShadows(
  groups: THREE.Group[],
  directions: [number, number][] = [[0.97, -0.67]],
  opacity = 0.33,
) {
  const bones = [
    "pelvis",
    "spine_03",
    "Head",
    "upperarm_l",
    "lowerarm_l",
    "hand_l",
    "upperarm_r",
    "lowerarm_r",
    "hand_r",
    "thigh_l",
    "calf_l",
    "foot_l",
    "thigh_r",
    "calf_r",
    "foot_r",
  ];
  const spans: [number, number, number][] = [
    [0, 1, 0.45],
    [1, 2, 0.29],
    [2, 2, 0.29],
    [3, 4, 0.16],
    [4, 5, 0.13],
    [6, 7, 0.16],
    [7, 8, 0.13],
    [9, 10, 0.23],
    [10, 11, 0.18],
    [12, 13, 0.23],
    [13, 14, 0.18],
  ];
  const skeletons = groups.map((group) => ({
    group,
    joints: bones.map((name) => group.getObjectByName(name)),
  }));
  const mesh = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      vertexShader: `varying vec2 vPoint;
     void main(){
       vPoint=uv*2.-1.;
       gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
     }`,
      fragmentShader: `varying vec2 vPoint;
     void main(){
       float fall=length(vec2(max(0.,abs(vPoint.x)-.56)*2.27,vPoint.y));
       // Çimin kendi koyu yeşili: gölge haritasından gelen gölgeyle aynı renk dursun.
       gl_FragColor=vec4(.020,.050,.018,${opacity.toFixed(3)}*(1.-smoothstep(.33,1.,fall)));
     }`,
    }),
    groups.length * spans.length * directions.length,
  );
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  const matrix = new THREE.Matrix4();
  const points = bones.map(() => new THREE.Vector3());
  function update() {
    mesh.count = 0;
    for (const { group, joints } of skeletons) {
      if (!group.visible) continue;
      group.updateMatrixWorld(true);
      for (const [shiftX, shiftZ] of directions) {
        joints.forEach((bone, i) => {
          if (!bone) return;
          const pt = points[i]!.setFromMatrixPosition(bone.matrixWorld);
          pt.x += pt.y * shiftX;
          pt.z += pt.y * shiftZ;
        });
        for (const [a, b, w] of spans) {
          if (!joints[a] || !joints[b]) continue;
          const p = points[a]!,
            q = points[b]!;
          const dx = q.x - p.x,
            dz = q.z - p.z;
          const len = Math.hypot(dx, dz);
          const c = len > 0 ? dx / len : 1,
            s = len > 0 ? dz / len : 0;
          const width = w + 0.085,
            length = len + width * 0.66;
          matrix.set(
            c * length,
            0,
            -s * width,
            (p.x + q.x) * 0.5,
            0,
            1,
            0,
            0.008,
            s * length,
            0,
            c * width,
            (p.z + q.z) * 0.5,
            0,
            0,
            0,
            1,
          );
          mesh.setMatrixAt(mesh.count++, matrix);
        }
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
  }
  return { mesh, update };
}
