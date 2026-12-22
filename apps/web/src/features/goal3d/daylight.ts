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
export function daylight(
  mat: THREE.MeshStandardMaterial,
  turf = false,
  /** Saha çizgileri (105×68 m): ayrı katman yerine çimin içinde, saha tek kez ışıklandırılır. */
  marks?: THREE.Texture,
) {
  if (lit.has(mat)) return;
  lit.add(mat);
  const compile = mat.onBeforeCompile;
  const key = mat.customProgramCacheKey();
  mat.customProgramCacheKey = () => key + "-day-" + Number(turf) + Number(!!marks);
  mat.onBeforeCompile = (shader, renderer) => {
    compile.call(mat, shader, renderer);
    shader.uniforms = Object.assign(shader.uniforms ?? {}, {
      uShelter: ATMOSPHERE.shelter,
      uWet: ATMOSPHERE.wet,
      uNight: ATMOSPHERE.night,
      ...(marks ? { uMarks: { value: marks } } : {}),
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
      outgoingLight*=mix(vec3(1.),vec3(.48,.56,.71),shelter);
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
    if (!turf) return;
    shader.fragmentShader =
      `
float turfHash(vec2 q){ vec3 h=fract(vec3(q.xyx)*vec3(.1031,.1030,.0973)); h+=dot(h,h.yzx+33.33); return fract((h.x+h.y)*h.z); }
float tufts(vec2 q){
  vec2 i=floor(q),f=fract(q);
  f=f*f*(3.-2.*f);
  return mix(mix(turfHash(i),turfHash(i+vec2(1.,0.)),f.x),mix(turfHash(i+vec2(0.,1.)),turfHash(i+vec2(1.)),f.x),f.y);
}
` + shader.fragmentShader;
    if (marks)
      shader.fragmentShader =
        "#define PITCH_MARKS\nuniform sampler2D uMarks;\n" + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <map_fragment>",
      `
      #include <map_fragment>
      vec2 p=pitchPosition().xz;
      #ifdef USE_MAP
        // Çim bıçağı, biçme yönü ve metre ölçeğinde ton farkı için tek doku.
        float leaf=clamp(diffuseColor.g/.23,.35,2.15);
        vec3 sward=texture2D(map,mat2(.8,.6,-.6,.8)*p*.027).rgb;
        float broad=clamp((sward.g-.23)*.67,-.11,.12);
        float blade=texture2D(map,vec2(-p.y,p.x)*.76).g;
        // Onlarca metrelik yumuşak lekeler (gerçek sahada sulama ve güneş farkı).
        float macro=texture2D(map,mat2(.6,-.8,.8,.6)*p*.0049+vec2(.31,.17)).g;
      #else
        float leaf=1.;
        float broad=0.;
        float blade=.23;
        float macro=.23;
      #endif
      // Biçme şeritleri (yayın görünümü, 2026-12-21): komşu şeritler ters yöne biçilir, bıçaklar
      // biçme yönüne yatar. Kameraya doğru yatan şerit parlak, karşı yatan koyu görünür; kamera
      // sahanın öbür ucuna dönünce şeritler yer değiştirir (üçte ikisi sabit, kalanı bakışa bağlı: yan kamerada da şerit görünsün).
      vec2 toCam=normalize(cameraPosition.xz-p+vec2(1e-4));
      float lane=mod(floor(p.x/5.25+.5),2.)*2.-1.;
      float mow=lane*(.64+.36*toCam.x);
      float cross=(mod(floor(p.y/5.67+.5),2.)*2.-1.)*toCam.y;
      vec3 grass=vec3(.048,.19,.055)*(1.+.19*mow+.04*cross);
      grass*=1.+(leaf-1.)*.45+broad*.6;
      grass*=1.+clamp((blade-.23)*.9,-.15,.18);
      // Yakın plan (Burak, 2026-12-22: "çim düz"): öbek öbek bıçaklar. Işığın geldiği yandaki
      // komşusundan yüksek olan öbek parlar, alçak olan gölgede kalır; uzaklaşınca söner.
      float detail=length(fwidth(p));
      float grow=1.-smoothstep(.012,.06,detail);
      if(grow>.01){
        vec2 sunward=vec2(-.8,.6);
        float near=1.-smoothstep(.005,.02,detail);
        float tuft=tufts(p*17.)-tufts((p+sunward*.022)*17.);
        float tip=tufts(p*vec2(58.,41.))-tufts((p+sunward*.007)*vec2(58.,41.));
        float clump=tufts(p*5.3)-.5;
        grass*=1.+grow*(.62*tuft+.26*clump)+near*.85*tip;
        grass+=vec3(.010,.013,-.002)*near*max(0.,tip);
      }
      grass*=mix(.9,1.09,smoothstep(.12,.34,macro));
      grass+=vec3(.007,.006,-.005)*smoothstep(-.06,.14,broad);
      // Aşınma: kale ağzı, penaltı noktası ve orta yuvarlak; toprak rengine doğru, düzensiz.
      float gx=52.5-abs(p.x);
      float mouth=exp(-pow((gx-2.6)/2.6,2.)-pow(p.y/4.6,2.));
      float spot=.6*exp(-pow((gx-11.)/1.1,2.)-pow(p.y/1.,2.));
      float centre=.3*exp(-dot(p,p)/14.);
      float wear=clamp((mouth+spot+centre)*(.45+2.2*(macro-.23)+3.*broad),0.,1.);
      grass=mix(grass,vec3(.112,.118,.058)*(.78+.5*blade),wear*.62);
      // Saha dışı: çim çizgilerin 6 m dışına kadar biçilmiş ve biraz koyu, sonra koyu yapay çim
      // (önceden lacivert pist kale arkasında boş bir leke gibi duruyordu).
      float outside=max(abs(p.x)-52.5,abs(p.y)-34.);
      grass*=mix(1.,.82,smoothstep(-.1,.1,outside));
      vec3 artificial=vec3(.021,.078,.038)*(.82+.36*blade)*(1.+.08*lane);
      diffuseColor.rgb=mix(grass,artificial,smoothstep(5.8,6.,outside));
      // Yağmur: ıslak çim biraz koyulaşır ama griye dönmez, yeşili derinleşir
      // (parlaklık malzemenin pürüzlülüğünden gelir).
      diffuseColor.rgb*=mix(vec3(1.),vec3(.84,.95,.82),uWet);
      #ifdef PITCH_MARKS
        vec2 at=vec2(p.x/105.+.5,.5-p.y/68.);
        vec4 mark=texture2D(uMarks,at);
        vec2 inside=step(vec2(0.),at)*step(at,vec2(1.));
        diffuseColor.rgb=mix(diffuseColor.rgb,mark.rgb,mark.a*inside.x*inside.y);
      #endif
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
      float rim=pow(1.-facing,3.2);
      outgoingLight+=vec3(1.,.97,.9)*rim*(.045+.16*dot(outgoingLight,vec3(.33)));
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
  opacity = 0.29,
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
       gl_FragColor=vec4(.018,.045,.075,${opacity.toFixed(3)}*(1.-smoothstep(.27,1.,fall)));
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

/**
 * Yakın planda birkaç santimetrelik çim yaprakları: krampon ve top çimin içinde durur. Kökler dünya
 * ızgarasına sabitlenir, kenarlarda yere iner. Bütün saha için geometri üretilmez. Renk zemininkiyle
 * aynı kuraldan (biçme şeridi, gece ışığı) gelir ki yama gibi durmasın.
 */
const BLADE_PATCH = 14;
export function turfBlades(count = 30000) {
  const vertices = new Float32Array(count * 9);
  const colour = new Float32Array(count * 9);
  const anchors = new Float32Array(count * 6);
  let seed = 2026;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < count; i++) {
    const x = (random() - 0.5) * BLADE_PATCH,
      z = (random() - 0.5) * BLADE_PATCH;
    anchors.set([x, z, x, z, x, z], i * 6);
    const l = random() * 0.026 + 0.022;
    const w = 0.004 + random() * 0.006;
    const turn = random() * Math.PI;
    const wx = Math.cos(turn) * w,
      wz = Math.sin(turn) * w;
    const h = (random() - 0.5) * 0.022,
      k = (random() - 0.5) * 0.022;
    vertices.set([x - wx, 0, z - wz, x + wx, 0, z + wz, x + h, l, z + k], i * 9);
    // Dip gölgede, uç ışıkta.
    const v = 0.8 + 0.5 * random();
    colour.set([0.034, 0.13, 0.038, 0.034, 0.13, 0.038, 0.085 * v, 0.29 * v, 0.078 * v], i * 9);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(vertices, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(colour, 3));
  geo.setAttribute("anchor", new THREE.BufferAttribute(anchors, 2));
  // Işık gövdedeki gibi yukarıdan: yaprağın yüzü değil zeminin yönü (düz parlaklık).
  const up = new Float32Array(count * 9);
  for (let i = 1; i < up.length; i += 3) up[i] = 1;
  geo.setAttribute("normal", new THREE.BufferAttribute(up, 3));
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    roughness: 0.95,
  });
  mat.onBeforeCompile = (s) => {
    s.vertexShader =
      "attribute vec2 anchor;\n" +
      s.vertexShader.replace(
        "#include <begin_vertex>",
        `
    #include <begin_vertex>
    vec2 focus=modelMatrix[3].xz;
    transformed.xz+=mod(anchor-focus+${BLADE_PATCH / 2}.,${BLADE_PATCH}.)-${BLADE_PATCH / 2}.-anchor;
    vec3 field=(modelMatrix*vec4(transformed,1.)).xyz;
    float edge=max(abs(field.x)-52.5,abs(field.z)-34.);
    transformed.y*=1.-smoothstep(${BLADE_PATCH / 2 - 2.5},${BLADE_PATCH / 2 - 0.2},length(transformed.xz));
    transformed.y-=.012+smoothstep(4.8,5.4,edge);
    float lane=mod(floor(field.x/5.25+.5),2.)*2.-1.;
    vec2 toCam=normalize(cameraPosition.xz-field.xz);
    vColor.rgb*=1.+.19*lane*(.64+.36*toCam.x);
    `,
      );
    s.fragmentShader = s.fragmentShader.replace(
      "#include <normal_fragment_begin>",
      "#include <normal_fragment_begin>\nnormal=normalize((viewMatrix*vec4(0.,1.,0.,0.)).xyz);",
    );
  };
  const mesh = new THREE.Mesh(geo, mat);
  daylight(mat);
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  mesh.visible = false;
  return mesh;
}
