import * as THREE from "three";
import { hipWeights, lowerBodyGeometry, SOCK_TOP, type BoneIndex } from "./lower-body";

/** Formanın eteği: görseldeki alt kenarın modeldeki yüksekliği (`kit-atlas.ts` HEM). */
const HEM = 0.973;
/** Formanın eteği belden aşağı bu kadar uzar; kumaş göğsün altından başlayarak esner. */
const DROP = 0.092;
const DROP_FROM = 1.24;
/** `anatomy.ts` ile aynı kural: tasarımın yeri değişmez, yalnızca kumaş aşağı iner. */
export const SHIRT_DROP = /* glsl */ `
float shirtDrop(float y){ return ${DROP}*(1.-smoothstep(${HEM},${DROP_FROM},y)); }
`;
export const shirtDrop = (y: number) => DROP * (1 - THREE.MathUtils.smoothstep(y, HEM, DROP_FROM));

/**
 * Omuzlar bir parmak dar, kollar biraz uzun, eller küçük: paket model çizgi roman kahramanı
 * kalıbında. Kemiklerin yeri değiştiği için kol hedefleme ve kaleci uzanması kendiliğinden uyar
 * (dünyadaki konumdan hesaplanır; klipler bu kemiklerin yerini yazmaz).
 */
export function athleteFrame(root: THREE.Object3D) {
  if (root.userData.athlete) return;
  root.userData.athlete = true;
  for (const [end, side] of [
    ["_l", 1],
    ["_r", -1],
  ] as const) {
    const clavicle = root.getObjectByName("clavicle" + end);
    const upper = root.getObjectByName("upperarm" + end);
    if (!clavicle || !upper) continue;
    // Köprücük kemiğinin ekseni eğik: omzu gövdenin enine göre içeri al.
    const p = upper.getWorldPosition(new THREE.Vector3());
    p.x -= side * 0.016;
    upper.position.copy(clavicle.worldToLocal(p));
    root.getObjectByName("lowerarm" + end)?.position.multiplyScalar(1.06);
    const hand = root.getObjectByName("hand" + end);
    hand?.position.multiplyScalar(1.05);
    hand?.scale.setScalar(0.9);
  }
  root.updateMatrixWorld(true);
}

function boneIndex(skeleton: THREE.Skeleton): BoneIndex {
  const at = (name: string) =>
    Math.max(
      0,
      skeleton.bones.findIndex((b) => b.name === name),
    );
  const pair = (name: string) => [at(name + "_l"), at(name + "_r")] as const;
  const pelvis = at("pelvis");
  return { pelvis: [pelvis, pelvis], thigh: pair("thigh"), calf: pair("calf"), foot: pair("foot") };
}

const fitted = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();
/**
 * Formanın eteği: alt kenar tam düz bir halka olur ve şortla aynı kurala göre leğen ile
 * uyluklara bağlanır. Diz karna çekilince etek uylukla birlikte kalkar, şort dışarı fırlamaz.
 */
export function fitShirt(mesh: THREE.SkinnedMesh, bind: THREE.Matrix4): THREE.BufferGeometry {
  const source = mesh.geometry;
  const done = fitted.get(source);
  if (done) return done;
  const g = source.clone();
  const count = source.getAttribute("position").count;
  const position = source.getAttribute("position");
  const skin = source.getAttribute("skinIndex");
  const weight = source.getAttribute("skinWeight");
  const index = source.index!;
  // Açık kenardaki köşeler: yalnızca bir üçgene ait kenarların uçları.
  const p = new THREE.Vector3();
  const places = Array.from({ length: count }, (_, i) =>
    p.fromBufferAttribute(position, i).applyMatrix4(bind).toArray(),
  );
  const key = (i: number) => places[i]!.map((v) => Math.round(v * 1e4)).join();
  const edges = new Map<string, { n: number; ends: [string, string] }>();
  for (let i = 0; i < index.count; i += 3)
    for (let k = 0; k < 3; k++) {
      const ends: [string, string] = [key(index.getX(i + k)), key(index.getX(i + ((k + 1) % 3)))];
      const id = [...ends].sort().join("/");
      const e = edges.get(id) ?? { n: 0, ends };
      e.n++;
      edges.set(id, e);
    }
  const open = new Set([...edges.values()].filter((e) => e.n === 1).flatMap((e) => e.ends));
  const bones = boneIndex(mesh.skeleton);
  const inverse = bind.clone().invert();
  const points: number[] = [];
  const skins: number[] = [];
  const weights: number[] = [];
  for (let i = 0; i < count; i++) {
    const [x, y, z] = places[i] as [number, number, number];
    const rest = y > 1.1 ? y : open.has(key(i)) ? HEM : Math.max(y, HEM + 0.014);
    points.push(...p.set(x, rest, z).applyMatrix4(inverse).toArray());
    const share = new Map<number, number>();
    const add = (bone: number, w: number) => w > 0 && share.set(bone, (share.get(bone) ?? 0) + w);
    const hem = Math.abs(x) < 0.24 ? 1 - THREE.MathUtils.smoothstep(rest, 1.0, 1.12) : 0;
    for (let k = 0; k < 4; k++) add(skin.getComponent(i, k), weight.getComponent(i, k) * (1 - hem));
    if (hem > 0) {
      const [own, other] = hipWeights(x, rest - shirtDrop(rest), z);
      const side = x >= 0 ? 0 : 1;
      add(bones.thigh[side], own * hem);
      add(bones.thigh[1 - side]!, other * hem);
      add(bones.pelvis[0], (1 - own - other) * hem);
    }
    const best = [...share].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const sum = best.reduce((s, [, w]) => s + w, 0) || 1;
    for (let k = 0; k < 4; k++) {
      skins.push(best[k]?.[0] ?? 0);
      weights.push((best[k]?.[1] ?? 0) / sum);
    }
  }
  g.setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
  g.setAttribute("skinIndex", new THREE.Uint8BufferAttribute(skins, 4));
  g.setAttribute("skinWeight", new THREE.Float32BufferAttribute(weights, 4));
  fitted.set(source, g);
  return g;
}

const VERTEX = /* glsl */ `
attribute float loose;
uniform vec4 uFrame;
uniform vec2 uDrape;
varying vec3 vRest;
varying float vLoose;
`;
// Oyuncunun bacak kalınlığı, sonra kumaşın ağırlığı: kalkan bacakta şort uyluğun üstüne oturur,
// boşluğun tamamı altta sarkar. Duran bacakta yerçekimi paça boyuncadır, kumaş ortada kalır.
const SLACK = /* glsl */ `
#include <skinning_vertex>
if(loose>0.){
  mat3 pose=mat3(bindMatrixInverse)*mat3(skinMatrix)*mat3(bindMatrix);
  vec3 axis=normalize(pose*vec3(0.,-1.,0.));
  vec3 down=normalize(vec3(0.,-1.,0.)*mat3(modelMatrix));
  vec3 across=normalize(pose*vec3(1.,0.,0.));
  vec3 sag=down-axis*dot(axis,down);
  // Yalnızca öne ya da arkaya kalkan bacakta; yana açılınca paça bacağı izler.
  sag-=across*dot(across,sag)*.6;
  float under=max(0.,dot(normalize(pose*normal),down));
  transformed+=loose*(sag*(.007+.022*under)+.006*uDrape.x*cross(across,axis)*sign(position.x));
}
`;

const COMMON = /* glsl */ `
varying vec3 vRest;
varying float vLoose;
uniform vec3 uPrimary;
uniform vec3 uSecondary;
uniform vec3 uCollarColor;
uniform vec3 uSkin;
uniform vec3 uShortsInk;
uniform sampler2D uCrestMap;
uniform float uHasCrest;
uniform sampler2D uNumberMap;
uniform vec4 uNumberBox;
uniform float uNumberOnShorts;
uniform vec2 uDrape;
uniform int uWear;
float band(float d,float width){
  float f=max(.00035,fwidth(d)*.55);
  return 1.-smoothstep(width-f,width+f,abs(d));
}
float spot(vec2 p,vec2 r){ vec2 q=p/r; return exp(-dot(q,q)); }
`;
const LEG_COLOR = /* glsl */ `
float bareSkin(vec3 p){ return step(${SOCK_TOP},p.y); }
float relief(vec3 p){ return 0.; }
vec3 clothing(vec3 p){
  float x=abs(p.x),y=p.y;
  if(y>${SOCK_TOP}){
    // Diz kapağı biraz koyu ve kızıl; şortun altında kalan yer gölgede.
    float knee=spot(vec2(x-.12,y-.545),vec2(.035,.03))*smoothstep(-.03,.0,p.z);
    vec3 c=uSkin*mix(vec3(1.),vec3(.9,.8,.77),knee);
    c*=1.-.18*spot(vec2(x-.12,y-.505),vec2(.03,.01))*smoothstep(-.03,.0,p.z);
    c*=1.-.62*smoothstep(.612,.665,y);
    return c*(1.-.35*smoothstep(${SOCK_TOP}+.012,${SOCK_TOP},y));
  }
  float fine=1.-smoothstep(.001,.004,fwidth(x)+fwidth(p.z));
  float angle=atan(p.z+.07,x-.12);
  float rib=.05*cos(angle*52.)*fine;
  float welt=max(band(y-.4585,.0165),band(y-.428,.0035));
  float fold=.05*sin(y*260.)*exp(-pow((y-.155)/.035,2.));
  vec3 c=mix(uPrimary,uSecondary,welt)*(.97+rib+fold);
  return c*(1.-.25*band(y-.441,.0014))*(1.-.35*smoothstep(.11,.085,y));
}
`;
const GARMENT_COLOR = /* glsl */ `
float bareSkin(vec3 p){ return 0.; }
// Kasıktan yayılan ve paçaya inen birkaç geniş kıvrım (m).
float relief(vec3 p){
  float x=abs(p.x),y=p.y;
  bool fore=p.z>-.03;
  float face=smoothstep(.015,.045,abs(p.z+.03));
  vec2 q=vec2(x-.004,y-.822);
  float r=length(q),a=atan(q.y,q.x);
  float whisker=sin(a*6.5+14.*r+(fore?0.:1.7)+.6*sign(p.x))*exp(-pow((r-.085)/.045,2.));
  float fall=sin(46.*p.x+9.*sin(7.*y+p.x*8.)+(fore?0.:2.1))*smoothstep(.86,.70,y);
  float leg=uWear>0?smoothstep(.45,.62,y):1.;
  // Dizin arkasında ve paçada toplanan pantolon.
  float bunch=uWear>0?sin(70.*y+5.*sin(11.*p.x+8.*p.z))*(.55*exp(-pow((y-.53)/.06,2.))+.8*smoothstep(.2,.07,y)):0.;
  return .0021*whisker*face+.0011*fall*face*leg+.0013*bunch;
}
vec3 clothing(vec3 p){
  float x=abs(p.x),y=p.y;
  float fine=1.-smoothstep(.001,.004,fwidth(y)+fwidth(x));
  float weave=cos(955.*(p.x+.54*y))*cos(803.*(p.z-.54*y));
  bool front=p.z>-.02;
  vec3 c;
  if(uWear==0){
    c=uSecondary*(1.+.03*weave*fine);
    float side=step(.13,x);
    c=mix(c,uPrimary,side*band(p.z+.034,.0125));
    c*=1.-.2*side*band(abs(p.z+.034)-.0135,.0012);
    if(front){
      // Sol paçada küçük numara, sağ paçada arma.
      if(p.x>.03){
        vec2 uv=(vec2((p.x-.112)/.168,(y-.717)/.576)*2.3)/uNumberBox.zw*.5+.5;
        vec2 inside=step(vec2(0.),uv)*step(uv,vec2(1.));
        c=mix(c,uShortsInk,texture2D(uNumberMap,uv).a*inside.x*inside.y*uNumberOnShorts);
      }else if(uHasCrest>.5){
        vec2 q=vec2((p.x+.112)/.052+.5,(y-.712)/.054+.5);
        if(q.x>0.&&q.x<1.&&q.y>0.&&q.y<1.){ vec4 t=texture2D(uCrestMap,q); c=mix(c,t.rgb,t.a); }
      }
    }
    // Paçanın çift dikişi.
    c*=1.-.16*band(vLoose-.93,.006);
  }else if(uWear==1){
    c=uSecondary*(1.+.04*fine*cos(1400.*p.x));
    if(front) c*=1.+.4*band(x-.12,.0022)*smoothstep(.86,.7,y);
  }else{
    c=mix(uSecondary,vec3(.02,.025,.033),.7);
    c=mix(c,uPrimary,step(.13,x)*band(p.z+.034+.055*smoothstep(.7,.3,y),.0095));
  }
  c*=1.+42.*relief(p);
  // Kapalı yerler: iki paçanın arası, kasık ve formanın eteğinin altı.
  float inner=1.-smoothstep(.0,.055,x);
  c*=1.-.42*inner*smoothstep(.845,.80,y);
  c*=1.-.5*smoothstep(.855,.905,y);
  return gl_FrontFacing ? c : c*.34;
}
`;

type Uniforms = Record<string, THREE.IUniform>;
function material(leg: boolean, profile: Uniforms): THREE.MeshPhysicalMaterial {
  const mat = new THREE.MeshPhysicalMaterial({
    roughness: 0.82,
    sheen: 1,
    sheenRoughness: 0.42,
    sheenColor: new THREE.Color(0.42, 0.42, 0.44),
    side: leg ? THREE.FrontSide : THREE.DoubleSide,
  });
  mat.name = leg ? "legs" : "bottoms";
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, profile);
    s.vertexShader =
      VERTEX +
      s.vertexShader
        .replace(
          "#include <begin_vertex>",
          // İnce bacakta şort bol kalır: içe katlı paça dışarı dönmesin.
          /* glsl */ `
      #include <begin_vertex>
      vRest=position;
      vLoose=loose;
      float girth=.075*smoothstep(.5,.66,position.y)*(1.-smoothstep(.86,.99,position.y))
                 +.055*smoothstep(.16,.34,position.y)*(1.-smoothstep(.37,.5,position.y));
      transformed+=normalize(vec3(objectNormal.x,0.,objectNormal.z)+vec3(1.e-5))*${leg ? "uFrame.w" : "max(uFrame.w,0.)"}*girth;
    `,
        )
        .replace("#include <skinning_vertex>", SLACK);
    s.fragmentShader =
      COMMON +
      (leg ? LEG_COLOR : GARMENT_COLOR) +
      s.fragmentShader
        .replace(
          "#include <color_fragment>",
          "#include <color_fragment>\ndiffuseColor.rgb=clothing(vRest);\nfloat skinPart=bareSkin(vRest);",
        )
        .replace(
          "#include <normal_fragment_maps>",
          /* glsl */ `
      #include <normal_fragment_maps>
      {
        // Kıvrımların eğimi ekran türevinden: ışık ve kamera dönünce kıvrım da döner.
        vec3 view=-vViewPosition,dx=dFdx(view),dy=dFdy(view);
        float h=relief(vRest);
        vec3 a=cross(dy,normal),b=cross(normal,dx);
        float det=dot(dx,a);
        vec3 grad=sign(det)*(a*dFdx(h)+b*dFdy(h))/max(abs(det),1.e-9);
        normal=normalize(normal-(1.-smoothstep(.006,.024,fwidth(vRest.y)))*grad);
      }
    `,
        )
        .replace(
          "#include <roughnessmap_fragment>",
          "#include <roughnessmap_fragment>\nroughnessFactor=mix(roughnessFactor,.52,skinPart);",
        )
        .replace(
          "#include <lights_physical_fragment>",
          "#include <lights_physical_fragment>\nmaterial.sheenColor*=(1.-skinPart)*(.55+.45*diffuseColor.rgb);",
        )
        .replace(
          "#include <opaque_fragment>",
          /* glsl */ `
      // Üst gövdedeki tenle aynı sıcak gölge.
      float lum=dot(outgoingLight,vec3(.299,.587,.114));
      outgoingLight=mix(outgoingLight,outgoingLight*vec3(1.06,.98,.95)+diffuseColor.rgb*vec3(.16,.055,.03)*(1.-smoothstep(.05,.6,lum)),skinPart);
      #include <opaque_fragment>
    `,
        );
  };
  mat.customProgramCacheKey = () => mat.name + "-v1";
  return mat;
}

/** Bacakları, şortu ve pantolonu iskelete takar; kıyafet değişince hangisinin göründüğünü seçer. */
export function dressBottoms(body: THREE.SkinnedMesh, bind: THREE.Matrix4, profile: Uniforms) {
  const bones = boneIndex(body.skeleton);
  const fromMetres = bind.clone().invert();
  const cloth = material(false, profile);
  const make = (kind: "legs" | "shorts" | "trousers", mat: THREE.Material) => {
    const mesh = new THREE.SkinnedMesh(lowerBodyGeometry(kind, bones), mat);
    mesh.name = kind;
    mesh.position.copy(body.position);
    mesh.quaternion.copy(body.quaternion);
    mesh.scale.copy(body.scale);
    body.parent!.add(mesh);
    mesh.updateMatrixWorld(true);
    mesh.bind(body.skeleton, fromMetres);
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    return mesh;
  };
  const legs = make("legs", material(true, profile));
  const shorts = make("shorts", cloth);
  const trousers = make("trousers", cloth);
  return (kit: boolean) => {
    legs.visible = shorts.visible = kit;
    trousers.visible = !kit;
  };
}
