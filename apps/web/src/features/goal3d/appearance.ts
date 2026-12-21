import { blendNeck, expression, faceMaterial, FACE_OFFSET_Y } from "./face";
import type { ActionKind } from "./clip";
import { bootGeometry, bootFinish } from "./boots";
import * as THREE from "three";
import { crestTextureNow, loadCrestTexture } from "./crest-texture";
import { kitWithImage, kitWithImageNow } from "./kit-image";
import type { KitCollar, KitPattern, Position } from "@kagz/shared";
import { haircut, hairMaterial } from "./hair";
import { anatomy, complexion, fabric } from "./anatomy";
import type { Kit } from "./players";

// Boy ve en için hedef oranlar. Aynı mevkideki oyuncuların kendi ölçüleri
// korunur. Bu değerler yalnızca çizim sırasında kullanılır.
type Silhouette = { height: number; shoulders: number; waist: number; legs: number };
const fullback = { height: 0.986, shoulders: -0.024, waist: -0.026, legs: 0.019 };
const wideMid = { height: 0.976, shoulders: -0.029, waist: -0.038, legs: -0.036 };
const wing = { height: 0.969, shoulders: -0.034, waist: -0.042, legs: -0.05 };
const silhouettes: Record<Position, Silhouette> = {
  GK: { height: 1.036, shoulders: 0.038, waist: -0.014, legs: -0.018 },
  CB: { height: 1.029, shoulders: 0.05, waist: 0.03, legs: 0.052 },
  LB: fullback,
  RB: fullback,
  DM: { height: 1.007, shoulders: 0.022, waist: 0.014, legs: 0.051 },
  CM: { height: 0.99, shoulders: -0.009, waist: -0.012, legs: 0.016 },
  AM: { height: 0.981, shoulders: -0.022, waist: -0.032, legs: -0.024 },
  LM: wideMid,
  RM: wideMid,
  LW: wing,
  RW: wing,
  ST: { height: 1.012, shoulders: 0.02, waist: -0.024, legs: 0.042 },
};

export function playerLook(id: string, position?: string) {
  let seed = 2166136261;
  for (const c of id) seed = Math.imul(seed ^ c.charCodeAt(0), 16777619);
  function random() {
    seed = Math.imul(seed ^ (seed >>> 16), 0x45d9f3b);
    seed = Math.imul(seed ^ (seed >>> 16), 0x45d9f3b);
    return ((seed ^ (seed >>> 16)) >>> 0) / 4294967296;
  }
  const pick = (list: number[]) => list[Math.floor(random() * list.length)]!;
  const look = {
    skin: pick([0xe0aa81, 0xeec39f, 0xa76542, 0x8a5135, 0x633b2c, 0xc9895c, 0xf0b993, 0xba7952]),
    hair: pick([0x231913, 0x472d1f, 0x171518, 0x241b1b, 0x75402a, 0xb4844f, 0x100e0f]),
    iris: pick([0x66391e, 0x432819, 0x463022, 0x54663f, 0x507184]),
    boots: pick([0xff592d, 0xeaff54, 0x111c34, 0xeef5ff, 0x10202b, 0x12dec9]),
    style: Math.floor(random() * 7),
    beard: Math.floor(random() * 5),
    width: 0.94 + random() * 0.19,
    jaw: random() * 0.26 - 0.1,
    nose: random() * 0.34 - 0.11,
    build: 0.95 + random() * 0.09,
    tape: random() > 0.55,
    seed: random() * 70,
    height: 0.945 + 0.113 * random(),
    shoulders: -0.055 + 0.135 * random(),
    waist: -0.075 + 0.15 * random(),
    arms: -0.14 + 0.155 * random(),
    legs: -0.115 + 0.265 * random(),
    noseWidth: -0.19 + 0.43 * random(),
    eyeSpacing: -0.0027 + 0.0054 * random(),
    eyeSlope: -0.095 + 0.19 * random(),
    chin: -0.005 + 0.013 * random(),
    browHeight: -0.002 + 0.005 * random(),
    browWeight: 0.76 + 0.53 * random(),
    lips: 0.86 + 0.31 * random(),
    // Önceki kimlik dizisinden sonra ekle. Ten, saç ve göz renkleri sabit kalır.
    neck: 0.99 + random() * 0.075,
    cheek: random() * 2 - 1,
    bridge: random() * 2 - 1,
    midface: random() * 2 - 1,
    asymmetry: random() * 2 - 1,
  };
  // Mevkisi bilinmeyen eski kayıtlarda kimlikten üretilen ilk görünümü koru.
  if (!position || !Object.hasOwn(silhouettes, position)) return look;
  const shape = silhouettes[position as Position];
  look.height = shape.height + 0.4 * (look.height - 1);
  look.shoulders = shape.shoulders + 0.3 * (look.shoulders - 0.0125);
  look.waist = shape.waist + 0.44 * look.waist;
  look.legs = shape.legs + 0.45 * (look.legs - 0.0175);
  look.arms = Math.min(0.012, look.arms * 0.66 - 0.035 + shape.shoulders * 0.36);
  look.neck = 1.01 + 0.58 * (look.neck - 0.99) + 0.22 * shape.shoulders;
  look.build = 0.98 + 0.52 * (look.build - 0.995) + 0.46 * shape.waist;
  return look;
}

const PATTERN_ID: Record<KitPattern, number> = {
  plain: 0,
  verticalStripes: 1,
  horizontalStripes: 2,
  halves: 3,
  sash: 4,
  chestBand: 5,
};

/** Arma yokken bağlanan şeffaf 1×1 doku. */
const EMPTY_CREST = new THREE.DataTexture(new Uint8Array(4), 1, 1);
EMPTY_CREST.needsUpdate = true;

const COLLAR_ID: Record<KitCollar, number> = { round: 0, v: 1, polo: 2 };

/**
 * Forma gölgelendiricide: bağlanma pozundaki (metre; y yukarı, +z göğüs) yere göre zemin, desen,
 * kol, yaka ve sırt numarası. Gövde yarı genişliği ~0.18 m, kollar |x| > 0.2, yaka y > 1.47.
 */
const KIT_GLSL = /* glsl */ `
uniform vec3 uPrimary;
uniform vec3 uSecondary;
uniform vec3 uSleeve;
uniform vec3 uCollarColor;
uniform vec3 uNumberColor;
uniform int uPattern;
uniform int uCollar;
uniform int uNumber;
uniform sampler2D uCrestMap;
uniform float uHasCrest;
varying vec3 vKitPos;
const int SEGMENTS[10] = int[10](63, 6, 91, 79, 102, 109, 125, 7, 127, 111);
float digitMask(vec2 q, int d) {
  if (q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0) return 0.0;
  // Forma baskısında köşeleri kırp, tek rakamı ortala.
  if (d==1) {
    if(q.x>.4 && q.x<.65)return 1.;
    return q.x>.17 && q.x<.4 && q.y<.81+q.x*.475 && q.y>.68+q.x*.475 ? 1. : 0.;
  }
  if (abs(q.x-.5)+abs(q.y-.5)*1.8>1.26) return 0.;
  int m = SEGMENTS[d];
  float t = 0.225;
  float hit = 0.0;
  if ((m & 1) != 0 && q.y > 1.0 - .56*t) hit = 1.0;
  if ((m & 2) != 0 && q.x > 1.0 - t && q.y > 0.5) hit = 1.0;
  if ((m & 4) != 0 && q.x > 1.0 - t && q.y < 0.5) hit = 1.0;
  if ((m & 8) != 0 && q.y < .56*t) hit = 1.0;
  if ((m & 16) != 0 && q.x < t && q.y < 0.5) hit = 1.0;
  if ((m & 32) != 0 && q.x < t && q.y > 0.5) hit = 1.0;
  if ((m & 64) != 0 && abs(q.y - 0.5) < t * 0.28) hit = 1.0;
  return hit;
}
float printMask(vec2 p) {
  // Arkadan bakan için sağ, -x yönüdür.
  float u = -p.x;
  float v = (p.y - 1.09) / 0.21;
  float w = 0.112;
  float gap = 0.02;
  if (uNumber < 10) return digitMask(vec2((u + w * 0.5) / w, v), uNumber);
  float left = -(w + gap * 0.5);
  return max(
    digitMask(vec2((u - left) / w, v), uNumber / 10),
    digitMask(vec2((u - gap * 0.5) / w, v), uNumber - (uNumber / 10) * 10)
  );
}
float numberMask(vec3 p) {
  vec2 dx = dFdx(p.xy)*.25;
  vec2 dy = dFdy(p.xy)*.25;
  if (uNumber < 0 || p.z > -.05 || abs(p.x) > .17 || abs(p.y-1.195) > .16) return 0.;
  // Yalnızca sırt baskısında dört alt örnek. Küçük rakamlarda titreşimi bastır.
  return .25*(printMask(p.xy+dx+dy)+printMask(p.xy+dx-dy)
             +printMask(p.xy-dx+dy)+printMask(p.xy-dx-dy));
}
float collarMask(vec3 p) {
  if (abs(p.x) > 0.15) return 0.0;
  if (uCollar == 1 && p.z > 0.0) {
    return step(abs(p.y - (1.38 + abs(p.x) * 1.2)), 0.02) * step(abs(p.x), 0.12);
  }
  if (uCollar == 2) {
    float placket = step(abs(p.x), 0.012) * step(1.34, p.y) * step(0.0, p.z);
    return max(step(1.44, p.y), placket);
  }
  return 0.0;
}
vec3 kitColor(vec3 p) {
  if (abs(p.x) > 0.2) return uSleeve;
  float s = 0.0;
  if (uPattern == 1) s = step(0.5, fract(p.x / 0.14 + 0.25));
  else if (uPattern == 2) s = step(0.5, fract(p.y / 0.14));
  else if (uPattern == 3) s = step(0.0, p.x);
  else if (uPattern == 4) s = step(abs(p.x + (p.y - 1.24) * 0.9), 0.06);
  else if (uPattern == 5) s = step(abs(p.y - 1.3), 0.055);
  vec3 c = mix(uPrimary, uSecondary, s);
  c = mix(c, uCollarColor, collarMask(p));
  return mix(c, uNumberColor, numberMask(p));
}
uniform vec3 uSkin;
uniform vec3 uHair;
uniform vec3 uIris;
uniform vec3 uBoot;
uniform float uBeard;
uniform float uTape;
uniform float uKeeper;
uniform int uPart;
uniform bool uHighFace;
float disk(vec2 p,float radius){
  float w=max(0.00025,fwidth(length(p))*.6);
  return 1.0-smoothstep(radius-w,radius+w,length(p));
}
float band(float d,float width) {
  float f=max(0.00035,fwidth(d)*.55);
  return 1.0-smoothstep(width-f,width+f,abs(d));
}
${complexion}
${fabric}
// Yüzey eğimini ekran türevlerinden çıkar. Kıvrımlar ışıkla birlikte yön değiştirir.
vec3 jerseyNormal(vec3 n, vec3 viewPos, vec3 p){
 vec3 dx=dFdx(viewPos),dy=dFdy(viewPos);
 float h=clothHeight(p);
 vec3 a=cross(dy,n),b=cross(n,dx);
 float det=dot(dx,a);
 vec3 grad=sign(det)*(a*dFdx(h)+b*dFdy(h))/max(abs(det),1.e-9);
 float fade=1.-smoothstep(.006,.024,fwidth(p.y));
 return normalize(n-.64*fade*grad);
}
bool neckSkin=false;
vec3 outfit(vec3 p){
  float x=abs(p.x),y=p.y;
  if(uHighFace && y>1.635 && x<.15) discard;

  if (uPart==1) return eyeColor(p);

  if(y>1.46 && x<.15){
    // Yaka enseye doğru yükselir. Sabit yükseklikte renk kesmek omuzda leke bırakır.
    float neck=length(vec2(x,(p.z+.036)*.87));
    float edge=1.447+1.44*neck;
    float line=y-edge;
    if(line>0. || y>1.59) {
      if(!uHighFace)return faceColor(p);
      neckSkin=true;
      // Köprücük kemiğinden kulağa uzanan iki kas ve gırtlak.
      float front=smoothstep(-.088,.002,p.z);
      float tendon=x-(.018+.39*(y-1.515));
      float tone=.84-.40*smoothstep(1.522,1.599,y)*(.85+.15*front);
      tone+=front*(.105*ovalShade(vec2(tendon,0.),vec2(.009,1.))-.10*ovalShade(vec2(tendon+.013,0.),vec2(.008,1.)));
      tone+=front*(.105*ovalShade(vec2(x,y-1.55),vec2(.012,.014))-.18*ovalShade(vec2(x,y-1.521),vec2(.020,.014)));
      tone*=.77+.23*smoothstep(0.,.009,line);
      return uSkin*tone;
    }
    if(line>-.024){
      float rib=1.-smoothstep(.001,.004,fwidth(x));
      vec3 knit=uCollarColor*(.89+.075*rib*cos(1750.*p.x));
      knit=mix(knit,uPrimary,band(line+.009,.0045));
      return knit*(.64+.36*smoothstep(-.024,-.018,line));
    }
  }
  if(y>1.59)return faceColor(p);
  if(x>.355){
    if(uKeeper>0.5 && x>.718) {
       if(x<.759)return uSecondary;
       float strap=band(x-.777,.018);
       float pad=band(x-.831,.009)+band(x-.865,.008);
       vec3 latex=mix(vec3(.84,.87,.93),uBoot,.75*pad);
       return mix(latex,uPrimary,strap)*(.84+.16*smoothstep(.751,.81,x));
    }
    if(uTape>0.5&&p.x>.698&&p.x<.743)return vec3(.85,.86,.89);
    return uSkin;
  }
  if(y>.979){
    vec3 c=kitColor(p);
    // Omuzdan koltuk altına uzanan raglan dikiş. Örgü uzakta kaybolur.
    float fine=1.-smoothstep(.0012,.0038,fwidth(y));
    float seam=x-.095-(1.534-y)*.61;
    float panel=smoothstep(-.001,.001,seam);
    float weave=cos(955.*(p.x+.54*y))*cos(803.*(p.x-.54*y));
    float chevron=cos(218.*(y+.47*x));
    c*=1.+.055*weave*fine+.045*chevron*(1.-smoothstep(.002,.008,fwidth(y)));
    c*=1.-.18*panel-.23*band(seam,.003);
    c=mix(c,uSecondary,.32*band(seam-.006,.0014)*smoothstep(1.35,1.44,y));
    float shoulder=1.534-.22*(x-.097);
    float stripe=band(y-shoulder,.0043)+.70*band(y-shoulder+.010,.0016);
    c=mix(c,uSecondary,stripe*smoothstep(.092,.122,x)*(1.-smoothstep(.243,.289,x)));
    if(x>.297){
      float cuff=x-.334;
      c=mix(c,uSecondary,max(band(cuff,.011),band(cuff+.018,.002)));
      c*=1.-.22*band(cuff-.013,.002);
    }
    if(p.z>.012 && x<.157){
      // Forma arması ve karşı göğüste iki kademeli spor işareti.
      vec2 s=p.xy-vec2(.099,1.420);
      if(uHasCrest>.5){
        // Kulübün arması (dokudan; şeffaf yerlerde forma görünür).
        vec2 q=vec2(s.x/.072+.5,(s.y+.038)/.074);
        if(q.x>0.&&q.x<1.&&q.y>0.&&q.y<1.){
          vec4 t=texture2D(uCrestMap,q);
          c=mix(c,t.rgb,t.a);
        }
      }else{
        float shield=max(abs(s.x)-.029,max(s.y-.031,-s.y-.036+.49*abs(s.x)));
        vec3 crest=mix(vec3(.008,.018,.049),uPrimary,step(0.,s.x)*.68);
        crest=mix(crest,uSecondary,band(length(s)-.016,.0014));
        crest=mix(crest,uSecondary,band(abs(s.x)-(.005-.66*s.y),.0023)*(1.-smoothstep(.010,.012,abs(s.y))));
        crest=mix(crest,vec3(.99,.73,.26),smoothstep(-.004,-.0025,shield));
        c=mix(c,crest,1.-smoothstep(-.001,.001,shield));
      }
      vec2 mark=p.xy-vec2(-.099,1.420);
      if(abs(mark.x)<.022){
        float d=mark.y-.011+.56*abs(mark.x);
        c=mix(c,uSecondary,max(band(d,.0036),band(d+.011,.0022)));
      }
    }
    float fold=clamp(117.*clothHeight(p),-1.,1.);
    float stitch=y-1.001+.008*cos(p.x*17.);
    c*=1.-.24*band(stitch,.002)-.11*band(stitch-.006,.001);
    c*=1.-.24*smoothstep(.132,.189,x)*(1.-smoothstep(.19,.24,x));
    c*=.78+.22*smoothstep(.979,1.012,y);
    // Kumaşın boyun altı ve koltuk altı gölgeleri.
    c*=1.-.18*ovalShade(vec2(x,y-1.515),vec2(.105,.068));
    c*=1.-.26*ovalShade(vec2(x-.186,y-1.358),vec2(.036,.079));
    c*=1.-.11*ovalShade(vec2(x-.095,y-1.277-.13*x),vec2(.083,.03));
    c*=1.+.04*(grain(floor(p.xy*630.))-.5)*(1.-smoothstep(.001,.004,fwidth(y)));
    // Bel kıvrımları renkte yumuşak: güçlü hâli karında çizgili desen gibi duruyordu.
    return c*(.97+.1*fold+.035*cos(145.*x)*smoothstep(.04,.12,x));
  }
  if(y>.59){
    vec3 c=mix(uSecondary,uPrimary,band(y-.619,.009)+band(y-.644,.003));
    if(x>.167)c=mix(c,uPrimary,band(p.z+.023,.018));
    // Aynı basım maskesi şortun önünde de kullanılır.
    if(p.z>.022 && p.x>.045 && p.x<.2 && y<.836){
      vec3 printPoint=vec3((.122-p.x)*1.85,(y-.737)*1.85+1.195,-.1);
      c=mix(c,uPrimary,numberMask(printPoint));
    }
    float crease=sin(64.*x+5.*sin(6.*y)+uDrape.x);
    c*=1.-.28*band(y-.603,.002)-.22*smoothstep(.93,.98,y);
    return c*(.91+.115*crease+.052*sin(112.*y-42.*x+uDrape.y));
  }
  if(y>.477)return uSkin*(.76+.24*smoothstep(.48,.52,y))*(1.-.23*smoothstep(.556,.59,y));
  if(y>.126){
    float rib=1.-smoothstep(.001,.004,fwidth(x));
    float knit=.032*cos(1190.*x)*rib;
    float folds=sin(192.*y+21.*p.x)*.082*(1.-smoothstep(.14,.24,y));
    float welt=band(y-.46,.017)+band(y-.425,.004);
    return mix(uPrimary,uSecondary,welt)*(.96+knit+folds-.15*band(y-.44,.003));
  }
  if(y<.07)discard;
  float lace=band(mod(p.z+.10,.018)-.009,.002)*step(-.03,p.z)*step(p.z,.046)*step(.07,y);
  return mix(uBoot,vec3(.95),max(lace,band(y-.055-.27*p.z,.008)));
}
// Ten mi kumaş mı (outfit ile aynı sınırlar): kumaş parlaması ve tenin ışığı buna göre.
float skinMask(vec3 p){
  float x=abs(p.x),y=p.y;
  if(uPart==1) return 0.;
  if(y>1.46 && x<.15) return step(1.447+1.44*length(vec2(x,(p.z+.036)*.87)),y);
  if(y>1.59) return 1.;
  if(x>.355) return uKeeper>.5 && x>.718 ? 0. : 1.;
  return step(.477,y)*step(y,.59);
}
float bootMask(vec3 p){ return 1.-step(.126,p.y); }
`;
export function dressPlayer(
  root: THREE.Object3D,
  wornKit: Kit,
  keeper: boolean,
  identity: string,
  number?: number,
  position?: string,
  bootSlot?: number,
) {
  // Yüklenen forma görselinin renkleri okunduysa hemen, değilse okununca uygulanır.
  let kit = kitWithImageNow(wornKit);
  const head = root.getObjectByName("Head");
  const face = head?.getObjectByName("MatchFace") as THREE.Mesh | undefined;
  const eyes = root.getObjectByName("Eyes");
  const profile = {
    uHighFace: { value: !!face },
    uStyle: { value: 0 },
    uJoy: { value: 0 },
    uLook: { value: new THREE.Vector2() },
    uPrimary: { value: new THREE.Color(kit.primary) },
    uSecondary: { value: new THREE.Color(kit.secondary) },
    uSleeve: { value: new THREE.Color(kit.sleeve ?? kit.primary) },
    uCollarColor: { value: new THREE.Color(kit.collarColor ?? kit.secondary) },
    uNumberColor: { value: new THREE.Color(kit.numberColor ?? kit.secondary) },
    uPattern: { value: PATTERN_ID[kit.pattern ?? "plain"] },
    uCollar: { value: COLLAR_ID[kit.collar ?? "round"] },
    uNumber: { value: -1 },
    uCrestMap: { value: (kit.crest && crestTextureNow(kit.crest)) || EMPTY_CREST },
    uHasCrest: { value: kit.crest && crestTextureNow(kit.crest) ? 1 : 0 },
    uHair: { value: new THREE.Color() },
    uSkin: { value: new THREE.Color() },
    uBoot: { value: new THREE.Color() },
    uIris: { value: new THREE.Color() },
    uKeeper: { value: keeper ? 1 : 0 },
    uTape: { value: 0 },
    uBeard: { value: 0 },
    uShape: { value: new THREE.Vector3() },
    uFrame: { value: new THREE.Vector4() },
    uFeatures: { value: new THREE.Vector4() },
    uBlink: { value: 0 },
    uDrape: { value: new THREE.Vector2() },
    uViewToHead: { value: new THREE.Matrix4() },
    uNeck: { value: 1 },
    uStructure: { value: new THREE.Vector4() },
    uEffort: { value: 0 },
    uDetail: { value: new THREE.Vector3() },
  };
  function applyKit(next: Kit) {
    kit = next;
    profile.uPrimary.value.set(next.primary);
    profile.uSecondary.value.set(next.secondary);
    profile.uSleeve.value.set(next.sleeve ?? next.primary);
    profile.uCollarColor.value.set(next.collarColor ?? next.secondary);
    profile.uNumberColor.value.set(next.numberColor ?? next.secondary);
    profile.uPattern.value = PATTERN_ID[next.pattern ?? "plain"];
  }
  if (wornKit.imageUrl && kit === wornKit) void kitWithImage(wornKit).then(applyKit);
  if (wornKit.crest && !profile.uHasCrest.value)
    void loadCrestTexture(wornKit.crest).then((t) => {
      if (!t) return;
      profile.uCrestMap.value = t;
      profile.uHasCrest.value = 1;
    });
  const hair: THREE.MeshStandardMaterial[] = [];
  const boots = bootFinish(bootSlot ?? Math.floor(playerLook(identity).seed));
  for (const side of [1, -1]) {
    const joint = root.getObjectByName(side === 1 ? "foot_l" : "foot_r");
    if (!joint) continue;
    const geo = bootGeometry(side);
    geo.applyMatrix4(joint.matrixWorld.clone().invert());
    const mesh = new THREE.Mesh(geo, boots.material);
    mesh.name = "Boot";
    mesh.castShadow = true;

    joint.add(mesh);
  }
  function headSpace(_renderer: THREE.WebGLRenderer, _scene: THREE.Scene, camera: THREE.Camera) {
    if (head && profile.uHighFace.value)
      profile.uViewToHead.value.copy(head.matrixWorld).invert().multiply(camera.matrixWorld);
  }
  root.traverse((n) => {
    if (!(n instanceof THREE.Mesh) || n.name === "Boot") return;
    n.castShadow = true;
    n.frustumCulled = false;
    if (n === face) {
      n.onBeforeRender = headSpace;
      n.material = faceMaterial(n, profile);
      return;
    }
    const source = n.material as THREE.MeshStandardMaterial;
    // Gövde: kumaş parlaması (sheen) için fiziksel malzeme; saç ve diğerleri aynen kopyalanır.
    const mat =
      n instanceof THREE.SkinnedMesh
        ? new THREE.MeshPhysicalMaterial({
            name: source.name,
            color: source.color,
            roughness: source.roughness,
            metalness: source.metalness,
            sheen: 1,
            sheenRoughness: 0.42,
            sheenColor: new THREE.Color(0.42, 0.42, 0.44),
          })
        : source.clone();
    n.material = mat;
    if (!(n instanceof THREE.SkinnedMesh)) {
      if (mat.name === "hair") {
        hair.push(mat);
        mat.roughness = 0.77;
        mat.onBeforeCompile = (s) => {
          s.uniforms.uSkin = profile.uSkin;
          s.vertexShader =
            "varying vec3 vScalp;\n" +
            s.vertexShader.replace(
              "#include <begin_vertex>",
              "#include <begin_vertex>\nvScalp=position;",
            );
          s.fragmentShader =
            "uniform vec3 uSkin;varying vec3 vScalp;\n" +
            s.fragmentShader.replace(
              "#include <color_fragment>",
              `
            #include <color_fragment>
            float n=fract(sin(dot(floor(vScalp*70.),vec3(9.64,13.21,45.53)))*483.77);
            float amount=1.-smoothstep(.012,.05,length(fwidth(vScalp)));
            float fade=(1.-smoothstep(-.79,.24,vScalp.y))*.33;
            diffuseColor.rgb=mix(diffuseColor.rgb,uSkin,fade)*(1.+(n-.5)*amount*.72);
          `,
            );
        };
      }
      return;
    }
    if (mat.name === "skin") n.onBeforeRender = headSpace;
    const bone = n.skeleton.bones[0]!;
    const bind = bone.matrixWorld.clone().multiply(n.skeleton.boneInverses[0]!);
    const inverse = bind.clone().invert();
    const part = mat.name === "eyes" ? 1 : 0;
    // Yüzeyde çizilen kaş ile eski kabartma kaş üst üste gelmesin.
    if (n.name === "Eyebrows") {
      n.visible = false;
      return;
    }
    mat.color.set(0xffffff);
    mat.roughness = part === 1 ? 0.32 : 0.82;
    mat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, profile, {
        uKit: { value: bind },
        uInverseKit: { value: inverse },
        uPart: { value: part },
      });
      s.vertexShader =
        anatomy +
        "uniform bool uHighFace; uniform mat4 uKit, uInverseKit; varying vec3 vKitPos;\n" +
        s.vertexShader
          .replace(
            "#include <beginnormal_vertex>",
            `
      #include <beginnormal_vertex>
      vec3 bindPoint=(uKit*vec4(position,1.)).xyz;
      if(uHighFace && abs(bindPoint.x)<.15 && bindPoint.y>1.515){
        // Omuzların yukarı bakan normalleri boyunda parlak bir bant oluşturmamalı.
        vec3 radial=vec3(bindPoint.x,-.018,bindPoint.z+.038);
        vec3 n=normalize(mat3(uInverseKit)*radial);
        objectNormal=normalize(mix(objectNormal,n,.84*smoothstep(1.515,1.565,bindPoint.y)));
      }
      `,
          )
          .replace(
            "#include <begin_vertex>",
            `
      #include <begin_vertex>
      vKitPos=(uKit * vec4(position,1.)).xyz;
      vec3 tailored=sculpt(vKitPos);
      if(uHighFace && vKitPos.y>1.515 && abs(vKitPos.x)<.15){
        // Boynun mevcut kesitini koru. Üstte eski çene ve başı elipsin içine al.
        float y=vKitPos.y;
        float upper=smoothstep(1.552,1.617,y);
        float cap=smoothstep(1.602,1.640,y);
        vec2 center=vec2(0.,mix(-.039,-.030,upper));
        vec2 delta=(vKitPos.xz-center)/vec2(.94,1.);
        float r=mix(.064,.046,upper);
        float scale=min(1.,r/max(.0001,length(delta)));
        tailored.xz=mix(tailored.xz,center+(vKitPos.xz-center)*scale*(1.-.85*cap),smoothstep(1.532,1.575,y));
        float slope=smoothstep(.057,.09,abs(vKitPos.x))*(1.-smoothstep(.09,.143,abs(vKitPos.x)));
        tailored.y-=.004*slope*smoothstep(1.517,1.566,y);
        float muscle=smoothstep(1.515,1.55,y)*(1.-smoothstep(1.57,1.61,y));
        tailored.xz+=(tailored.xz-center)*(uNeck-1.)*muscle;
        float tendon=abs(vKitPos.x)-(.018+.39*(y-1.515));
        tailored.z+=muscle*smoothstep(-.042,.006,vKitPos.z)*(.0035*exp(-6200.*tendon*tendon)+.0025*exp(-4700.*vKitPos.x*vKitPos.x));
      }
      transformed=(uInverseKit*vec4(tailored,1.)).xyz;
    `,
          );
      s.fragmentShader =
        KIT_GLSL +
        s.fragmentShader
          .replace(
            "#include <normal_fragment_maps>",
            "#include <normal_fragment_maps>\nnormal=jerseyNormal(normal,-vViewPosition,vKitPos);",
          )
          .replace(
            "#include <color_fragment>",
            "#include <color_fragment>\ndiffuseColor.rgb=outfit(vKitPos);\nfloat skinPart=skinMask(vKitPos);",
          )
          .replace(
            "#include <roughnessmap_fragment>",
            // Ten hafif yağlı parlar; kramponun sentetiği daha da parlak.
            "#include <roughnessmap_fragment>\nroughnessFactor=mix(roughnessFactor,.5,skinPart);\nroughnessFactor=mix(roughnessFactor,.34,bootMask(vKitPos));",
          )
          .replace(
            "#include <lights_physical_fragment>",
            // Kumaşta yumuşak parlama (forma rengine yakın), tende ve kramponda yok.
            "#include <lights_physical_fragment>\nmaterial.sheenColor*=(uPart==1?0.:1.)*(1.-skinPart)*(1.-bootMask(vKitPos))*(.55+.45*diffuseColor.rgb);",
          )
          .replace(
            "#include <opaque_fragment>",
            // Tenin altından geçen ışık: gölgede kalan yer sıcak kırmızıya kayar, ten canlı durur.
            `float lum=dot(outgoingLight,vec3(.299,.587,.114));
      outgoingLight=mix(outgoingLight,outgoingLight*vec3(1.06,.98,.95)+diffuseColor.rgb*vec3(.16,.055,.03)*(1.-smoothstep(.05,.6,lum)),skinPart);
      #include <opaque_fragment>`,
          );
      if (mat.name === "skin") s.fragmentShader = blendNeck(s.fragmentShader, "neckSkin");
    };
    mat.customProgramCacheKey = () => (mat.name === "skin" ? "match-skin-v7" : "match-outfit-v7");
  });
  let blinkSeed = 0;
  function updateExpression(
    t: number,
    speed: number,
    fatigue: number,
    distance: number,
    angle: number,
    elevation: number,
    kind: ActionKind | undefined,
    progress: number,
    stride = 0,
  ) {
    const state = expression(t, blinkSeed, speed, fatigue, distance, kind, progress);
    profile.uBlink.value = state.blink;
    const flow = THREE.MathUtils.smoothstep(speed, 0.4, 7);
    const beat = stride * Math.PI * 2;
    profile.uDrape.value.set(
      flow * Math.sin(beat - 0.48),
      flow * Math.sin(2 * beat - 0.75) + (1 - flow) * 0.34 * Math.sin(t * 3.4 + blinkSeed),
    );
    if (!face?.morphTargetInfluences || !face.morphTargetDictionary) return;
    for (const key in state) {
      const i = face.morphTargetDictionary[key];
      if (i !== undefined) face.morphTargetInfluences[i] = state[key as keyof typeof state];
    }
    profile.uJoy.value = state.smile;
    profile.uEffort.value = Math.min(
      1,
      0.42 * state.focus + 0.35 * fatigue + 0.23 * THREE.MathUtils.smoothstep(speed, 1, 7),
    );
    profile.uLook.value.set(
      0.0035 * Math.sin(angle) * (1 - state.smile),
      0.0023 * elevation + 0.0016 * state.smile,
    );
  }
  let current: string | undefined;
  let currentPosition: string | undefined;
  let extension: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> | null = null;
  const short = head?.getObjectByName("hair_0");
  const parted = head?.getObjectByName("hair_1");
  let distant = false;
  function setIdentity(id: string, role?: string) {
    if (current === id && currentPosition === role) return;
    const samePlayer = current === id;
    current = id;
    currentPosition = role;
    const look = playerLook(id, role);
    profile.uShape.value.set(look.jaw, look.nose, look.build - 1);
    profile.uFrame.value.set(look.shoulders, look.waist, look.arms, look.legs);
    profile.uNeck.value = look.neck;
    root.scale.set(1, look.height, 1);
    head?.scale.set(look.width, 1 / look.height, 1);
    if (samePlayer) return;
    blinkSeed = look.seed;
    profile.uStyle.value = look.style;
    profile.uStructure.value.set(look.cheek, look.bridge, look.midface, look.asymmetry);
    profile.uHair.value.set(look.hair);
    profile.uSkin.value.set(look.skin);
    profile.uIris.value.set(look.iris);
    profile.uBoot.value.copy(boots.primary);
    boots.pattern.value = Math.floor(look.seed) % 4;
    profile.uFeatures.value.set(look.noseWidth, look.eyeSpacing, look.eyeSlope, look.chin);
    profile.uDetail.value.set(look.browHeight, look.browWeight, look.lips);
    profile.uTape.value = Number(look.tape);
    profile.uBeard.value = look.beard;
    if (!head) return;
    for (const m of hair) m.color.set(look.hair);
    if (extension) {
      head.remove(extension);
      extension.geometry.dispose();
      extension.material.dispose();
      extension = null;
    }
    const shape = haircut(look.style, look.seed);
    if (shape) {
      extension = new THREE.Mesh(shape, hairMaterial(look.hair));
      extension.castShadow = true;
      extension.name = "HairDetail";
      head.add(extension);
    }
    applyDetail();
  }
  function setNumber(value?: number) {
    profile.uNumber.value =
      kit.numberColor && value !== undefined && value >= 0 && value < 100 ? Math.round(value) : -1;
  }
  setIdentity(identity, position);
  setNumber(number);
  function setDistant(value: boolean) {
    if (value === distant) return;
    distant = value;
    applyDetail();
  }
  function applyDetail() {
    if (face) {
      face.visible = !distant;
      if (eyes) eyes.visible = distant;
      profile.uHighFace.value = !distant;
    }
    const simple = !face || distant;
    if (short) short.visible = simple && profile.uStyle.value !== 1 && profile.uStyle.value !== 6;
    if (parted) parted.visible = simple && profile.uStyle.value === 1;
    if (!extension) return;
    extension.position.y = simple ? 0 : FACE_OFFSET_Y;
    const g = extension.geometry;
    g.setDrawRange(0, distant ? g.userData.distantCount : Infinity);
  }
  return { setIdentity, setNumber, updateExpression, setDistant };
}
