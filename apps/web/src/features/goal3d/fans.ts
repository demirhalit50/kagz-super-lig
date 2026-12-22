import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/**
 * Seyirci (Burak, 2026-12-22: "yakından kutu gibi"). Yuvarlak hatlı gövde kodla kurulur, hareketi
 * gölgelendiricidedir: aynı geometriyi kullanan yan yana iki taraftar farklı boyda, farklı kıyafette
 * ve farklı harekettedir (alkış, kollar havada, atkı kaldırma, bağırma…). Golde herkes coşar.
 * Metre; ayaklar y = 0, yüz +z. Her şey koltuğun tohumundan (`aPhase`) çıkar, rastgelelik yok.
 */
export const PART = {
  skin: 0,
  hair: 1,
  trousers: 2,
  shoes: 3,
  shirt: 4,
  scarf: 5,
  sleeve: 6,
} as const;

/** Gölgelendiricinin döndürdüğü uzuvlar (sol +x). */
const LIMB = {
  none: 0,
  armL: 1,
  armR: 2,
  foreL: 3,
  foreR: 4,
  thighL: 5,
  thighR: 6,
  shinL: 7,
  shinR: 8,
  /** İki elle kaldırılan atkı, uzun saç ve boyundaki atkı: takmayanda görünmez. */
  banner: 9,
  long: 10,
  collar: 11,
} as const;

type Ring = [y: number, x: number, z: number, rx: number, rz: number];

function tag(g: THREE.BufferGeometry, part: number, limb: number) {
  const n = g.getAttribute("position").count;
  g.deleteAttribute("uv");
  g.setAttribute("part", new THREE.BufferAttribute(new Float32Array(n).fill(part), 1));
  g.setAttribute("limb", new THREE.BufferAttribute(new Float32Array(n).fill(limb), 1));
  return g;
}

/** Aşağıdan yukarı elips kesitlerden kapalı, yumuşak gövde. */
function loft(rings: Ring[], sides: number, part: number, limb: number = LIMB.none, caps = true) {
  const data: number[] = [];
  const index: number[] = [];
  for (const [y, x, z, rx, rz] of rings)
    for (let j = 0; j < sides; j++) {
      const a = ((j + 0.5) / sides) * Math.PI * 2;
      data.push(x + rx * Math.cos(a), y, z + rz * Math.sin(a));
    }
  for (let i = 0; i + 1 < rings.length; i++)
    for (let j = 0; j < sides; j++) {
      const a = i * sides + j;
      const b = i * sides + ((j + 1) % sides);
      index.push(a, a + sides, b, b, a + sides, b + sides);
    }
  if (caps) {
    const last = (rings.length - 1) * sides;
    for (let j = 1; j + 1 < sides; j++) index.push(0, j, j + 1, last, last + j + 1, last + j);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(data, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return tag(g, part, limb);
}

const SHOULDER = { x: 0.205, y: 1.36 };
const HEAD = 1.575;

function head(sides: number, rows: number) {
  const skull: Ring[] = [];
  for (let i = 0; i <= rows; i++) {
    const v = -1 + (2 * i) / rows;
    const r = Math.sqrt(Math.max(0.05, 1 - v * v));
    // Çeneye doğru daralır.
    const jaw = v < 0 ? 1 + 0.18 * v : 1;
    skull.push([HEAD + 0.125 * v, 0, 0.012, 0.082 * r * jaw, 0.1 * r * jaw]);
  }
  return loft(skull, sides, PART.skin);
}

/** Saç: başın üstünü ve ensesini saran kabuk; bere takanda takım renginde. */
function hair(sides: number) {
  return loft(
    [
      [HEAD - 0.045, 0, -0.03, 0.082, 0.078],
      [HEAD + 0.035, 0, -0.012, 0.093, 0.101],
      [HEAD + 0.09, 0, 0, 0.084, 0.099],
      [HEAD + 0.135, 0, 0, 0.045, 0.056],
    ],
    sides,
    PART.hair,
  );
}

function arm(side: 1 | -1, sides: number, rows: 1 | 2) {
  const caps = rows > 1;
  const { x, y } = SHOULDER;
  const at = (d: number, r: number): Ring => [y - d, side * x, 0, r, r * 1.08];
  const upper = [at(0.29, 0.046), ...(rows > 1 ? [at(0.14, 0.057)] : []), at(-0.035, 0.058)];
  const fore = [at(0.52, 0.03), ...(rows > 1 ? [at(0.38, 0.045)] : []), at(0.27, 0.046)];
  const l = side > 0;
  const parts = [
    loft(upper, sides, PART.shirt, l ? LIMB.armL : LIMB.armR, caps),
    loft(fore, sides, PART.sleeve, l ? LIMB.foreL : LIMB.foreR, caps),
  ];
  // El: yumruk ya da açık el gibi okunan küçük top.
  if (rows > 1)
    parts.push(
      loft(
        [at(0.62, 0.02), at(0.575, 0.04), at(0.515, 0.028)],
        Math.max(5, sides - 1),
        PART.skin,
        l ? LIMB.foreL : LIMB.foreR,
      ),
    );
  return parts;
}

function legs(sides: number, shoes: boolean) {
  return ([1, -1] as const).flatMap((s) => {
    const x = s * 0.095;
    const l = s > 0;
    const parts = [
      loft(
        [
          [0.46, x, 0, 0.068, 0.074],
          [0.9, x * 0.92, 0, 0.098, 0.112],
        ],
        sides,
        PART.trousers,
        l ? LIMB.thighL : LIMB.thighR,
      ),
      loft(
        [
          [0.05, x, 0, 0.058, 0.066],
          [0.48, x, 0, 0.07, 0.076],
        ],
        sides,
        PART.trousers,
        l ? LIMB.shinL : LIMB.shinR,
      ),
    ];
    if (shoes)
      parts.push(
        loft(
          [
            [0, x, 0.045, 0.05, 0.135],
            [0.065, x, 0.03, 0.045, 0.105],
          ],
          6,
          PART.shoes,
          l ? LIMB.shinL : LIMB.shinR,
        ),
      );
    return parts;
  });
}

/** Yakındaki taraftar (~700 üçgen). */
export function fanGeometry(): THREE.BufferGeometry {
  const torso = loft(
    [
      [0.8, 0, 0, 0.172, 0.118],
      [0.96, 0, 0, 0.17, 0.118],
      [1.12, 0, 0.004, 0.176, 0.12],
      [1.27, 0, 0.004, 0.2, 0.126],
      [1.37, 0, -0.004, 0.196, 0.108],
      [1.425, 0, -0.01, 0.12, 0.078],
      [1.455, 0, -0.008, 0.062, 0.062],
    ],
    10,
    PART.shirt,
  );
  const neck = loft(
    [
      [1.41, 0, -0.008, 0.05, 0.052],
      [1.5, 0, 0, 0.046, 0.05],
    ],
    7,
    PART.skin,
    LIMB.none,
    false,
  );
  const scarf = loft(
    [
      [1.39, 0, 0, 0.12, 0.112],
      [1.43, 0, 0.004, 0.11, 0.108],
      [1.475, 0, 0.004, 0.076, 0.082],
    ],
    8,
    PART.scarf,
    LIMB.collar,
    false,
  );
  // Atkının göğse sarkan iki ucu.
  const tails = ([1, -1] as const).map((s) =>
    loft(
      [
        [1.12 + 0.04 * s, 0.058 * s, 0.128, 0.034, 0.012],
        [1.41, 0.05 * s, 0.112, 0.032, 0.014],
      ],
      4,
      PART.scarf,
      LIMB.collar,
    ),
  );
  const cloth = new THREE.PlaneGeometry(0.86, 0.17, 6, 1);
  const back = cloth.clone().rotateY(Math.PI);
  const long = loft(
    [
      [1.38, 0, -0.085, 0.075, 0.03],
      [1.5, 0, -0.07, 0.092, 0.045],
      [1.6, 0, -0.03, 0.095, 0.08],
    ],
    7,
    PART.hair,
    LIMB.long,
  );
  return mergeGeometries([
    torso,
    neck,
    head(9, 5),
    hair(8),
    long,
    scarf,
    ...tails,
    ...arm(1, 6, 2),
    ...arm(-1, 6, 2),
    ...legs(6, true),
    tag(cloth, PART.scarf, LIMB.banner),
    tag(back, PART.scarf, LIMB.banner),
  ])!;
}

/** Uzaktaki taraftar (~90 üçgen): aynı oranlar ve hareketler, daha az kesit. */
export function farFan(): THREE.BufferGeometry {
  return mergeGeometries([
    loft(
      [
        [0.05, 0, 0, 0.12, 0.09],
        [0.86, 0, 0, 0.165, 0.11],
      ],
      4,
      PART.trousers,
      LIMB.none,
      false,
    ),
    loft(
      [
        [0.82, 0, 0, 0.17, 0.115],
        [1.28, 0, 0, 0.2, 0.12],
        [1.43, 0, 0, 0.09, 0.07],
      ],
      5,
      PART.shirt,
      LIMB.none,
      false,
    ),
    head(5, 2),
    loft(
      [
        [HEAD + 0.01, 0, -0.012, 0.094, 0.1],
        [HEAD + 0.12, 0, 0, 0.055, 0.066],
      ],
      5,
      PART.hair,
    ),
    ...arm(1, 3, 1),
    ...arm(-1, 3, 1),
    tag(new THREE.PlaneGeometry(0.86, 0.17), PART.scarf, LIMB.banner),
    tag(new THREE.PlaneGeometry(0.86, 0.17).rotateY(Math.PI), PART.scarf, LIMB.banner),
  ])!;
}

/** Hareket ve renk: köşe gölgelendiricisi. `aSit` 1: oturur, golde ayağa kalkar. */
const FAN_VERTEX = /* glsl */ `
uniform float uCheer;
uniform float uTime;
attribute float aPhase;
attribute vec3 aScarf;
attribute float aSit;
attribute float part;
attribute float limb;
varying vec3 vFan;
varying vec3 vTrim;
varying vec3 vFanInfo;
vec3 fanP, fanN;
float fanHash(float n){ return fract(sin(n*91.345+aPhase*47.853)*43758.5453); }
void turnX(inout vec3 v,float a){ float s=sin(a),c=cos(a); v.yz=vec2(c*v.y-s*v.z,s*v.y+c*v.z); }
void turnY(inout vec3 v,float a){ float s=sin(a),c=cos(a); v.xz=vec2(c*v.x+s*v.z,-s*v.x+c*v.z); }
void turnZ(inout vec3 v,float a){ float s=sin(a),c=cos(a); v.xy=vec2(c*v.x-s*v.y,s*v.x+c*v.y); }
// Kol açıları: öne kalkış, yana açılış, dirsek, içe dönüş.
vec4 armPose(float act,float right,float beat){
  if(act<1.) return vec4(.06,.09,.28,0.);
  if(act<2.) return vec4(.98,.02,1.02,.24+.17*beat);
  if(act<3.) return vec4(2.25+.12*beat,.42,.42,0.);
  if(act<4.) return right>.5 ? vec4(2.05+.34*beat,.16,.75,0.) : vec4(.25,.12,.9,.1);
  if(act<5.) return vec4(2.42,.34,.32,0.);
  if(act<6.) return vec4(.52,.02,1.72,.62);
  if(act<7.) return vec4(1.25,.1,2.12,.26);
  return right>.5 ? vec4(1.2,.02,.85,.2) : vec4(.4,.05,1.3,.5);
}
void fanPose(vec3 p,vec3 n){
  // Kulübedekiler (aSit 2) hep oturur.
  float bench=step(1.5,aSit);
  float cheer=smoothstep(0.,.3,uCheer)*(1.-bench);
  float sit=min(1.,aSit)*(1.-cheer);
  // Herkes kendi süresinde hareket değiştirir.
  float span=26.+34.*fanHash(11.);
  float turn=uTime/span+7.*fanHash(12.);
  float k=fract(turn);
  float pick=fract(fanHash(13.)*7.7+floor(turn)*.379);
  float act=pick<.27?0.:pick<.45?1.:pick<.56?2.:pick<.67?3.:pick<.76?4.:pick<.87?5.:pick<.94?6.:7.;
  if(aSit>.5 && act>1.5 && act<4.5) act=5.;
  float w=smoothstep(0.,.05,k)*(1.-smoothstep(.95,1.,k));
  float beat=sin(uTime*4.3+aPhase*(act<2.?.35:1.));
  float glee=fanHash(14.);
  float held=max(step(3.5,act)*step(act,4.5)*step(.5,w)*(1.-step(.5,cheer)),step(.86,glee)*step(.5,cheer));
  float wave=sin(uTime*2.6+aPhase);
  float up=smoothstep(.5,1.5,p.y);
  float scale=1.;
  int part_=int(limb+.5);
  if(part_>=1 && part_<=4){
    bool fore=part_>2;
    float right=(part_==2||part_==4)?1.:0.;
    float s=1.-2.*right;
    vec4 a=mix(armPose(0.,right,beat),armPose(act,right,beat),w);
    vec4 joy=armPose(glee<.52?2.:glee<.8?3.:glee<.86?1.:4.,right,sin(uTime*8.+aPhase));
    a=mix(a,joy,cheer);
    a.x+=.05*wave;
    vec3 shoulder=vec3(s*${SHOULDER.x.toFixed(3)},${SHOULDER.y.toFixed(3)},0.);
    p-=shoulder;
    if(fore){ p.y+=.28; turnX(p,-a.z); turnX(n,-a.z); p.y-=.28; }
    turnX(p,-a.x); turnX(n,-a.x);
    float roll=s*a.y*1.4*cos(a.x);
    turnZ(p,roll); turnZ(n,roll);
    turnY(p,-s*a.w); turnY(n,-s*a.w);
    p+=shoulder;
  } else if(part_>=5 && part_<=8 && sit>.001){
    float bendLeg=1.42*sit;
    if(part_>=7){ p.y-=.47; turnX(p,bendLeg*.95); turnX(n,bendLeg*.95); p.y+=.47; }
    p.y-=.88; turnX(p,-bendLeg); turnX(n,-bendLeg); p.y+=.88;
  } else if(part_==9){
    // Kaldırılan atkı: iki elin arasında, ortası hafif sarkık.
    vec3 q=vec3(p.x*.92,1.9+p.y-.05*(1.-p.x*p.x*5.4)+.03*beat,.2+.03*sin(p.x*9.+uTime*3.));
    p=mix(vec3(0.,1.2,0.),q,held);
  } else if(part_==10){
    if(fanHash(6.)>.24) p=vec3(0.,1.5,0.);
  } else if(part_==11){
    if(fanHash(1.)>.5 || held>.5 || aSit>1.5) p=vec3(0.,1.3,0.);
  }
  // Tribünün üçte biri tezahüratla yaylanır, golde herkes zıplar.
  float fan=step(.66,fanHash(15.))*(1.-step(.5,aSit));
  float hop=fan*.05*abs(sin(uTime*4.4+floor(aPhase*2.)*.35))+(1.-bench)*uCheer*.32*abs(sin(uTime*9.+aPhase));
  p.x+=up*(.03+.05*uCheer)*wave;
  p.z+=up*(.03*cos(uTime*1.75+aPhase)+.13*sit);
  p.y+=hop-.44*sit;
  fanP=p; fanN=n;
}
vec3 fanColor(vec3 shirt){
  if(part>5.5){ float h=fanHash(7.); return h<.62||aSit>1.5 ? shirt : mix(vec3(.8,.53,.39),vec3(.36,.2,.12),pow(fanHash(4.),2.)); }
  if(part>4.5) return aScarf;
  if(part>3.5) return shirt;
  if(part>2.5) return vec3(.05,.045,.045);
  if(part>1.5){
    if(aSit>1.5) return vec3(.02,.025,.035);
    float k=fanHash(2.);
    return k<.45 ? vec3(.035,.05,.095) : k<.75 ? vec3(.03,.03,.033) : k<.9 ? vec3(.17,.13,.085) : vec3(.12,.13,.14);
  }
  float s=fanHash(4.);
  vec3 skin=mix(vec3(.8,.53,.39),vec3(.36,.2,.12),s*s);
  if(part>.5){
    // Bir kısmı takım renginde bere takar, bir kısmı kel.
    float hat=fanHash(5.);
    if(aSit<1.5){ if(hat<.14) return aScarf; if(hat>.94) return skin*.9; }
    float h=fanHash(3.);
    return h<.5 ? vec3(.02,.015,.012) : h<.78 ? vec3(.07,.035,.018) : h<.92 ? vec3(.2,.11,.045) : vec3(.3,.29,.28);
  }
  return skin;
}
`;

/** Yüz, forma çizgileri, fermuar ve kıvrımlar: yalnızca yakından seçilir. */
const FAN_FRAGMENT = /* glsl */ `
varying vec3 vFan;
varying vec3 vTrim;
varying vec3 vFanInfo;
float spot(vec2 p,vec2 r){ vec2 q=p/r; return 1.-smoothstep(.7,1.1,dot(q,q)); }
vec3 fanDetail(vec3 c){
  float part=vFanInfo.x, style=vFanInfo.y, seat=vFanInfo.z;
  vec3 p=vFan;
  float x=abs(p.x);
  float near=1.-smoothstep(.004,.016,fwidth(p.y));
  if(part<.5 && p.y>1.46 && p.z>.03){
    vec3 f=c;
    f*=1.-.72*spot(vec2(x-.031,p.y-1.592),vec2(.013,.0075));
    f*=1.-.5*spot(vec2(x-.032,p.y-1.612),vec2(.019,.005));
    f*=1.-.3*spot(vec2(p.x,p.y-1.556),vec2(.014,.007));
    f=mix(f,vec3(.2,.05,.045),.75*spot(vec2(p.x,p.y-1.525),vec2(.024,.006+.012*step(.55,style))));
    if(style>.62 && style<.86) f*=1.-.5*smoothstep(1.55,1.51,p.y);
    c=mix(c,f,near);
  }
  if(part>3.5 && part<4.5 && x<.21){
    // Üç taraftardan biri çizgili forma, biri fermuarlı mont, kalanı düz.
    if(seat<1.5){
      if(style<.34) c=mix(c,vTrim,step(.5,fract(p.x/.115+.25))*step(.8,p.y));
      else if(style<.5) c=mix(c,vTrim,smoothstep(.052,.046,abs(p.y-1.24)));
    }
    if(style>.58||seat>1.5){
      c*=1.-.55*near*smoothstep(.007,.003,x)*step(0.,p.z);
      c*=1.-.35*near*smoothstep(.006,.002,abs(p.y-.93-.25*(x-.1)))*step(.06,x)*step(x,.14)*step(0.,p.z);
    }
    float fold=sin(46.*p.y+9.*sin(11.*p.x+style*20.));
    c*=.95+.09*fold*near;
  }
  if(part>4.5 && part<5.5){
    // Atkı: iki renkli kuşaklar.
    float band=step(.5,fract((p.y>1.2||p.z>.09 ? p.y*9. : p.x*6.)+.2));
    c=mix(c,vFanInfo.y<.5?vec3(.85):c*.45,band*.85);
  }
  // Öndeki sıranın gölgesi: aşağı indikçe koyulaşır.
  return c*mix(.34,1.,smoothstep(.45,1.3,p.y));
}
`;

export interface FanUniforms {
  uCheer: { value: number };
  uTime: { value: number };
}

export function fanMaterial(uniforms: FanUniforms): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.88 });
  material.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader =
      FAN_VERTEX +
      s.vertexShader
        .replace(
          "#include <beginnormal_vertex>",
          "fanPose(position,normal);\nvec3 objectNormal=fanN;",
        )
        .replace("#include <begin_vertex>", "vec3 transformed=fanP;\nvFan=position;")
        .replace(
          "#include <color_vertex>",
          "#include <color_vertex>\n#ifdef USE_INSTANCING_COLOR\n" +
            "vColor.rgb=fanColor(instanceColor.rgb);\n#endif\n" +
            "vTrim=aScarf;\nvFanInfo=vec3(part,fanHash(8.),aSit);",
        );
    s.fragmentShader =
      FAN_FRAGMENT +
      s.fragmentShader
        .replace(
          "#include <color_fragment>",
          "#include <color_fragment>\ndiffuseColor.rgb=fanDetail(diffuseColor.rgb);",
        )
        // Uzakta tek piksele inen seyircilerin ışık farklarını yumuşat.
        .replace(
          "#include <opaque_fragment>",
          `
      float distanceFade=smoothstep(35.,95.,length(vViewPosition));
      outgoingLight=mix(outgoingLight,vec3(.095,.105,.125),.19*distanceFade);
      #include <opaque_fragment>
    `,
        );
  };
  material.customProgramCacheKey = () => "fans-1";
  return material;
}
