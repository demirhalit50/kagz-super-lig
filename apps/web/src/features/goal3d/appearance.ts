import { compatibilityRenderers } from "./display";
import { applyFace, blendNeck, expression, faceMaterial, faceUniforms } from "./face";
import { matchHeads, necks } from "./software-face";
import { FACE_OFFSET_Y, farHead, headLibrary, headTexture } from "./head-bake";
import { faceLook, HAIRCUTS } from "./face-look";
import type { ActionKind } from "./clip";
import { bootGeometry, bootFinish } from "./boots";
import * as THREE from "three";
import { crestTextureNow, loadCrestTexture } from "./crest-texture";
import { kitWithImage, kitWithImageNow } from "./kit-image";
import { ATLAS } from "./kit-atlas";
import { kitClothNow, loadKitCloth, plainNumber, printNumber, type KitCloth } from "./kit-cloth";
import type { KitCollar, KitPattern, Position } from "@kagz/shared";
import {
  applyHaircut,
  hairMaterial,
  hairPiece,
  hairShell,
  hairUniforms,
  shellMaterial,
} from "./hair";
import { athleteFrame, dressBottoms, fitShirt } from "./bottoms";
import { anatomy, complexion, fabric } from "./anatomy";
import type { Kit, Wear } from "./players";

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

type Build = {
  /** Gövdenin ve bacakların bütün kalınlığı. */
  girth: number;
  height: number;
  shoulders: number;
  waist: number;
  arms: number;
  legs: number;
};
const BUILDS: readonly Build[] = [
  // İnce, atletik, güçlü, tıknaz.
  { girth: 0.945, height: 0.006, shoulders: -0.05, waist: -0.05, arms: -0.09, legs: -0.14 },
  { girth: 0.992, height: 0, shoulders: 0.015, waist: -0.03, arms: 0, legs: 0 },
  { girth: 1.04, height: 0.012, shoulders: 0.075, waist: 0.0, arms: 0.1, legs: 0.13 },
  { girth: 1.05, height: -0.026, shoulders: 0.025, waist: 0.085, arms: 0.05, legs: 0.15 },
];
/** Mevkiye göre vücut tipinin ağırlığı: ince, atletik, güçlü, tıknaz. */
const BUILD_ODDS: Partial<Record<Position, readonly number[]>> = {
  GK: [2, 4, 4, 0],
  CB: [1, 3, 5, 1],
  DM: [2, 4, 3, 1],
  ST: [2, 4, 3, 1],
};
function pickBuild(position: Position, ticket: number) {
  const odds = BUILD_ODDS[position] ?? [4, 4, 1, 2];
  let left = ticket * odds.reduce((sum, n) => sum + n, 0);
  return Math.max(
    0,
    odds.findIndex((n) => (left -= n) < 0),
  );
}

export function playerLook(id: string, position?: string) {
  let seed = 2166136261;
  for (const c of id) seed = Math.imul(seed ^ c.charCodeAt(0), 16777619);
  function random() {
    seed = Math.imul(seed ^ (seed >>> 16), 0x45d9f3b);
    seed = Math.imul(seed ^ (seed >>> 16), 0x45d9f3b);
    return ((seed ^ (seed >>> 16)) >>> 0) / 4294967296;
  }
  const pick = (list: number[]) => list[Math.floor(random() * list.length)]!;
  const base = {
    // Ten, saç ve göz burada yalnızca sıra numarasıdır; rengi `faceLook` birlikte seçer.
    skin: Math.floor(random() * 8),
    hair: Math.floor(random() * 7),
    iris: Math.floor(random() * 5),
    boots: pick([0xff592d, 0xeaff54, 0x111c34, 0xeef5ff, 0x10202b, 0x12dec9]),
    style: Math.floor(random() * HAIRCUTS.length),
    beard: Math.floor(random() * 5),
    width: 0.925 + random() * 0.105,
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
  const look = { ...base, ...faceLook(base, random), girth: 1 };
  look.jaw *= 1.16;
  look.noseWidth *= 1.18;
  look.chin *= 1.1;
  look.browWeight = 1 + (look.browWeight - 1) * 1.35;
  look.cheek *= 1.12;
  look.bridge *= 1.14;
  if (look.beard === 4 && look.seed % 3 < 1) look.beard = 5;
  // Mevkisi bilinmeyen eski kayıtlarda kimlikten üretilen ilk görünümü koru.
  if (!position || !Object.hasOwn(silhouettes, position)) return look;
  const shape = silhouettes[position as Position];
  // Vücut tipi: aynı mevkide de biri ince uzun, biri kalıplı olabilir.
  const type = BUILDS[pickBuild(position as Position, random())]!;
  look.girth = type.girth + 0.012 * (random() * 2 - 1);
  look.height = shape.height + type.height + 0.75 * (look.height - 1);
  look.shoulders = shape.shoulders + type.shoulders + 0.3 * (look.shoulders - 0.0125);
  look.waist = shape.waist + type.waist + 0.44 * look.waist;
  look.legs = shape.legs + type.legs + 0.45 * (look.legs - 0.0175);
  look.arms = Math.min(0.1, look.arms * 0.66 - 0.035 + shape.shoulders * 0.36 + type.arms);
  look.neck = 1.01 + 0.58 * (look.neck - 0.99) + 0.22 * shape.shoulders + 0.9 * (type.girth - 1);
  look.build = 0.98 + 0.52 * (look.build - 0.995) + 0.46 * shape.waist;
  look.shoulders = Math.max(-0.1, Math.min(0.15, look.shoulders * 1.18));
  look.waist = Math.max(-0.12, Math.min(0.12, look.waist * 1.1 - 0.014));
  look.arms = Math.max(-0.2, Math.min(0.1, look.arms * 1.14 + 0.02));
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

/** Telefonda formanın dokusu küçülür (sahne kurulurken seçilir). */
let smallCloth = false;
export function setClothQuality(low: boolean) {
  smallCloth = low;
}

const WEAR = { kit: 0, suit: 1, track: 2, bib: 3 } as const;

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
uniform int uPattern;
uniform int uCollar;
uniform sampler2D uSponsor;
uniform float uPrint;
uniform sampler2D uCrestMap;
uniform float uHasCrest;
varying vec3 vKitPos;
uniform float uCloth;
uniform sampler2D uKitFront;
uniform sampler2D uKitBack;
uniform sampler2D uNumberMap;
uniform vec4 uNumberBox;
uniform float uNumberOn;
// Yan dikişin yeri: gövdenin ortasında, kolda omuzla birlikte geride.
float seamAt(float x){ return mix(-.028,-.078,smoothstep(.15,.24,x)); }
// Gövdenin çevresinde açılmış yer: kumaş yanlarda ve omzun üstünde uzamasın diye derinlik de
// sayılır. Önden bakınca desen görseldeki yerinde kalır.
vec2 unroll(vec3 p){
  float x=abs(p.x),deep=abs(p.z-seamAt(x));
  float half_=mix(.161,.192,smoothstep(1.16,1.34,p.y));
  float turn=atan(x/half_,deep/.125)/1.5708;
  float bodyX=mix(x,turn*half_,.24);
  // Tam yanda dokunun kenarına (yan panele) ulaşır; önü ve arkası olduğu gibi kalır.
  bodyX=mix(bodyX,half_,smoothstep(.55,.95,turn)*(1.-smoothstep(1.315,1.36,p.y)));
  float arm=smoothstep(.188,.215,x);
  float roll=.5+atan(p.y-1.437,deep)/3.1416;
  float bodyY=p.y-.45*deep*smoothstep(.125,.18,x)*smoothstep(1.44,1.5,p.y);
  return vec2(sign(p.x)*mix(min(bodyX,.19),x,arm),mix(bodyY,mix(1.365,1.506,roll),arm));
}
// Yüklenen formanın kumaşı (kit-atlas.ts). Alfa 0: yakanın içi, oyuncunun boynu görünür.
vec4 jersey(vec3 p){
  vec2 q=unroll(p);
  vec2 uv=vec2((q.x+${ATLAS.x})/${2 * ATLAS.x},(${ATLAS.y1}-q.y)/${(ATLAS.y1 - ATLAS.y0).toFixed(3)});
  vec4 front=texture2D(uKitFront,uv),back=texture2D(uKitBack,uv);
  return mix(back,front,smoothstep(-.004,.004,p.z-seamAt(abs(p.x))));
}
// Sırt numarası: gövdenin yarı eni ve eteğinden yakasına 0–1 ölçüsünde (garmentMap ile aynı).
vec4 numberAt(vec2 q){
  vec2 uv=(q-uNumberBox.xy)/uNumberBox.zw*.5+.5;
  vec2 inside=step(vec2(0.),uv)*step(uv,vec2(1.));
  vec4 t=texture2D(uNumberMap,uv);
  t.a*=inside.x*inside.y;
  return t;
}
vec4 numberMask(vec3 p){
  float half_=mix(.161,.192,smoothstep(1.16,1.34,p.y));
  vec2 q=unroll(p);
  vec4 t=numberAt(vec2(-q.x/half_,(q.y-.972)/.576));
  t.a*=uNumberOn*step(p.z,-.03)*step(abs(p.x),.19);
  return t;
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
  return c;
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
uniform int uWear;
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
// Kenardakilerin kıyafeti. 1: takım elbise, 2: eşofman, 3: eşofman üstüne antrenman yeleği.
vec3 attire(vec3 p){
  float x=abs(p.x),y=p.y;
  bool front=p.z>-.02;
  float fine=1.-smoothstep(.001,.004,fwidth(y)+fwidth(x));
  if(x>.704) return uWear==1 && x<.716 ? vec3(.86) : uSkin;
  vec3 cloth=uPrimary*(1.+.05*fine*cos(1400.*y)*cos(1400.*p.x));
  if(uWear==1){
    vec3 c=cloth*(1.-.3*band(y-.982,.003));
    if(x>.3) return c*(1.-.3*band(x-.694,.002));
    float open=(y-1.205)*.36;
    if(front && y>1.2){
      if(x<open){
        // Gömlek ve kulüp renginde kravat.
        vec3 shirt=vec3(.84,.86,.89)*(1.-.35*smoothstep(open-.012,open,x));
        float knot=.013+.012*smoothstep(1.47,1.5,y)+.006*smoothstep(1.45,1.22,y);
        vec3 tie=uCollarColor*(.8+.2*step(.5,fract((y+p.x*.8)*34.)));
        return mix(tie,shirt,smoothstep(knot-.001,knot+.001,x));
      }
      // Yakalar: dışa kıvrılan parlak kenar.
      float lapel=open+.012+.03*smoothstep(1.2,1.4,y)*(1.-.8*smoothstep(1.43,1.5,y));
      if(x<lapel) c*=1.32-.5*smoothstep(lapel-.004,lapel,x);
      else c*=1.-.4*smoothstep(lapel+.006,lapel,x);
    }
    if(front && y<1.21){
      c*=1.-.55*band(p.x+.006,.0016);
      c=mix(c,vec3(.02),disk(vec2(p.x-.008,y-1.19),.007)+disk(vec2(p.x-.008,y-1.09),.007));
      c*=1.-.45*band(y-1.045,.002)*step(.075,x)*step(x,.142);
    }
    if(front && p.x>.075 && p.x<.118) c=mix(c,vec3(.8,.82,.86),smoothstep(.006,.004,abs(y-1.365)));
    if(!front) c*=1.-.35*band(p.x,.0014);
    return c;
  }
  vec3 c=cloth;
  // Etek ve kol lastiği.
  float rib=.5+.5*cos(900.*(x>.3?p.z:p.x));
  if(y<1.004 && x<.3 || x>.672) c*=.72+.16*rib*fine;
  // Omuzdan bileğe iki şerit.
  if(x>.17 && y>1.4) c=mix(c,uSecondary,max(band(p.z+.062,.0055),band(p.z+.09,.0055)));
  if(front && x<.16){
    c*=1.-.5*band(p.x,.0045);
    c=mix(c,vec3(.62),band(p.x,.0016));
    vec2 q=vec2((p.x-.092)/.062+.5,(y-1.352)/.066+.5);
    if(uHasCrest>.5 && q.x>0.&&q.x<1.&&q.y>0.&&q.y<1.){ vec4 t=texture2D(uCrestMap,q); c=mix(c,t.rgb,t.a); }
    c*=1.-.4*band(y-1.06-.5*(x-.06),.002)*step(.06,x)*step(x,.13);
  }
  if(uWear==3 && x<.176 && y>1.03){
    // Yelek: yanları açık, fosforlu.
    vec3 vest=vec3(.98,.42,.03)*(1.+.08*fine*cos(700.*p.x)*cos(700.*y));
    float edge=max(band(x-.17,.005),band(y-1.036,.005));
    c=mix(vest,vest*.55,edge);
  }
  return c;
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
    // Uzak başın çenesi de yaka yüksekliğindedir; kumaş rengine girmesin.
    if(line>0. || y>1.59 || (y>1.55 && p.z>.01)) {
      if(!uHighFace)return faceColor(p);
      neckSkin=true;
      // Köprücük kemiğinden kulağa uzanan iki kas ve gırtlak.
      float front=smoothstep(-.088,.002,p.z);
      float tendon=x-(.018+.39*(y-1.515));
      float tone=.94-.34*smoothstep(1.522,1.599,y)*(.85+.15*front);
      tone+=front*(.105*ovalShade(vec2(tendon,0.),vec2(.009,1.))-.10*ovalShade(vec2(tendon+.013,0.),vec2(.008,1.)));
      tone+=front*(.105*ovalShade(vec2(x,y-1.55),vec2(.012,.014))-.18*ovalShade(vec2(x,y-1.521),vec2(.020,.014)));
      tone*=.77+.23*smoothstep(0.,.009,line);
      return uSkin*tone;
    }
    if(uWear>0){
      // Gömlek yakası ya da eşofmanın dik yakası.
      vec3 c=uWear==1?vec3(.86,.88,.91):uPrimary*.8;
      if(line>-.026) return c*(.6+.4*smoothstep(-.026,-.02,line));
      return attire(p);
    }
    if(line>-.024 && uCloth<.5){
      float rib=1.-smoothstep(.001,.004,fwidth(x));
      vec3 knit=uCollarColor*(.89+.075*rib*cos(1750.*p.x));
      knit=mix(knit,uPrimary,band(line+.009,.0045));
      return knit*(.64+.36*smoothstep(-.024,-.018,line));
    }
  }
  if(y>1.59)return faceColor(p);
  if(uWear>0)return attire(p);
  if(x>.355){
    if(uKeeper>0.5 && x>.718) {
       if(x<.759)return uSecondary;
       float strap=band(x-.777,.018);
       float pad=band(x-.831,.009)+band(x-.865,.008);
       vec3 latex=mix(vec3(.84,.87,.93),uBoot,.75*pad);
       return mix(latex,uPrimary,strap)*(.84+.16*smoothstep(.751,.81,x));
    }
    if(uTape>0.5&&p.x>.698&&p.x<.743){
      float wrap=smoothstep(.0,.004,min(p.x-.698,.743-p.x));
      float overlap=smoothstep(.0,.002,abs(p.x-.721));
      return vec3(.85,.86,.89)*(.74+.16*wrap+.10*overlap);
    }
    return uSkin;
  }
  // Koltuk altından bele inen nefes alan yan paneller. Örgüyü uzakta söndür.
  float flank= smoothstep(.117,.16,x)*(1.-smoothstep(.18,.217,x))*
    smoothstep(.99,1.06,y)*(1.-smoothstep(1.33,1.42,y));
  // Eğik çekimde yatay iplikler de pikselden daha dar kalabilir.
  float footprint=max(fwidth(p.x),fwidth(y));
  float stitchFade=1.-smoothstep(.001,.004,footprint);
  float vents=cos(781.*(y+.53*x))*cos(781.*(y-.53*x));
  float meshLight=1.-flank*(.17+.14*vents*stitchFade);
  if(uCloth>.5){
    vec4 t=jersey(p);
    vec3 skin=uSkin*(.78+.22*smoothstep(1.44,1.5,y));
    vec4 digits=numberMask(p);
    t.rgb=mix(t.rgb,digits.rgb,digits.a);
    // Örgü dokusu ve kıvrım: tasarımın rengine dokunmadan yalnızca ışığı.
    float fine=1.-smoothstep(.0012,.0038,footprint);
    float weave=cos(955.*(p.x+.54*y))*cos(803.*(p.x-.54*y));
    float fold=clamp(90.*clothHeight(p),-1.,1.);
    t.rgb*=meshLight*(1.+.035*weave*fine)*(1.+.105*fold);
    t.rgb*=1.-.16*ovalShade(vec2(x-.186,y-1.358),vec2(.03,.06));
    return mix(skin,t.rgb,smoothstep(.35,.65,t.a));
  }
  vec3 c=kitColor(p);
  vec4 digits=numberMask(p);
  // Omuzdan koltuk altına uzanan raglan dikiş. Örgü uzakta kaybolur.
  float fine=1.-smoothstep(.0012,.0038,footprint);
  float seam=x-.095-(1.534-y)*.61;
  float panel=smoothstep(-.001,.001,seam);
  float weave=cos(955.*(p.x+.54*y))*cos(803.*(p.x-.54*y));
  float chevron=cos(218.*(y+.47*x));
  c*=1.+.055*weave*fine+.045*chevron*(1.-smoothstep(.002,.008,fwidth(y)));
  float trim=x-.136-.036*smoothstep(1.07,1.36,y);
  float piping=band(trim,.003)*smoothstep(.99,1.04,y)*(1.-smoothstep(1.33,1.39,y));
  c=mix(c,uSecondary,piping*.68);
  c*=meshLight*(1.+.10*clamp(90.*clothHeight(p),-1.,1.));
  c*=1.-.18*panel-.23*band(seam,.003);
  c=mix(c,uSecondary,.32*band(seam-.006,.0014)*smoothstep(1.35,1.44,y));
  c=mix(c,digits.rgb,digits.a);
  float shoulder=1.534-.22*(x-.097);
  float stripe=band(y-shoulder,.007)+.70*band(y-shoulder+.010,.0016);
  c=mix(c,uSecondary,stripe*smoothstep(.092,.122,x)*(1.-smoothstep(.243,.289,x)));
  if(x>.297){
    float cuff=x-.334;
    c=mix(c,uSecondary,max(band(cuff,.014),band(cuff+.018,.002)));
    c*=1.-.22*band(cuff-.013,.002);
    c*=1.-.10*stitchFade*band(cuff,.014)*(1.+cos(810.*y));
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
  float fold=clamp(90.*clothHeight(p),-1.,1.);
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
// Ten mi kumaş mı (outfit ile aynı sınırlar): kumaş parlaması ve tenin ışığı buna göre.
vec3 shirtPrint(vec3 c,vec3 p){
 if(uPrint<.5||uWear!=0||p.z<.012)return c;
 // Özel görselde orta göğüs tasarımını koru, yazıyı aşağı al.
 float w=uCloth>.5?.219:.295;
 vec2 uv=vec2(p.x,p.y-(uCloth>.5?1.125:1.318))/vec2(w,w*.25)+.5;
 if(min(uv.x,uv.y)<=0.||max(uv.x,uv.y)>=1.)return c;
 vec4 logo=texture2D(uSponsor,uv);
 float fade=1.-smoothstep(.012,.032,fwidth(p.y));
 return mix(c,logo.rgb*(1.+.084*clamp(85.*clothHeight(p),-1.,1.)),logo.a*fade);
}
float skinMask(vec3 p){
  float x=abs(p.x),y=p.y;
  if(uPart==1) return 0.;
  if(y>1.46 && x<.15) return step(1.447+1.44*length(vec2(x,(p.z+.036)*.87)),y);
  if(y>1.59) return 1.;
  if(uWear>0) return step(.716,x);
  return x>.355 && (uKeeper<.5 || x<.718) ? 1. : 0.;
}
`;
/** Şorttaki küçük numara: formanın rengi; şortla karışıyorsa zıt renk. */
function shortsInk(kit: Kit): THREE.Color {
  const ink = new THREE.Color(kit.primary);
  const shorts = new THREE.Color(kit.secondary);
  const light = (c: THREE.Color) => 0.3 * c.r + 0.59 * c.g + 0.11 * c.b;
  if (Math.hypot(ink.r - shorts.r, ink.g - shorts.g, ink.b - shorts.b) < 0.4)
    ink.set(light(shorts) > 0.22 ? 0x10161d : 0xf2f4f5);
  return ink;
}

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
  // Ayrıntılı yüz varken paket modelin gözü, kaşı ve saçı hiçbir uzaklıkta çizilmez.
  const packed = ["Eyes", "Face", "hair_0"].flatMap((name) => root.getObjectByName(name) ?? []);
  const library = face && headLibrary(face);
  const baked = library && headTexture(library);
  const profile = {
    uHighFace: { value: !!face },
    uHead: { value: baked?.texture ?? null },
    ...faceUniforms(),
    ...hairUniforms(),
    uJoy: { value: 0 },
    uLook: { value: new THREE.Vector2() },
    uPrimary: { value: new THREE.Color(kit.primary) },
    uSecondary: { value: new THREE.Color(kit.secondary) },
    uSleeve: { value: new THREE.Color(kit.sleeve ?? kit.primary) },
    uCollarColor: { value: new THREE.Color(kit.collarColor ?? kit.secondary) },
    uPattern: { value: PATTERN_ID[kit.pattern ?? "plain"] },
    uCollar: { value: COLLAR_ID[kit.collar ?? "round"] },
    uWear: { value: WEAR[wornKit.wear ?? "kit"] },
    uCloth: { value: 0 },
    uKitFront: { value: EMPTY_CREST as THREE.Texture },
    uKitBack: { value: EMPTY_CREST as THREE.Texture },
    uNumberMap: { value: EMPTY_CREST as THREE.Texture },
    uNumberBox: { value: new THREE.Vector4(0, 0, 1, 1) },
    uNumberOn: { value: 0 },
    uNumberOnShorts: { value: 0 },
    uShortsInk: { value: shortsInk(kit) },
    uSponsor: { value: wornKit.sponsorMap ?? EMPTY_CREST },
    uPrint: { value: wornKit.sponsorMap ? 1 : 0 },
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
    profile.uShortsInk.value.copy(shortsInk(next));
    profile.uSleeve.value.set(next.sleeve ?? next.primary);
    profile.uCollarColor.value.set(next.collarColor ?? next.secondary);
    profile.uPattern.value = PATTERN_ID[next.pattern ?? "plain"];
  }
  if (wornKit.imageUrl && kit === wornKit) void kitWithImage(wornKit).then(applyKit);
  let cloth: KitCloth | null = null;
  let shirt: number | undefined;
  /** Görselin kendi örnek numarası 10: o oyuncuda görsel olduğu gibi kalır. */
  function applyNumber() {
    const color = kit.numberColor;
    const shown = shirt !== undefined && shirt >= 0 && shirt < 100 && color ? shirt : null;
    const style = cloth?.number ?? (color ? plainNumber(color) : null);
    const print = shown !== null && style ? printNumber(shown, style, smallCloth) : null;
    const own = shown === 10 && !!cloth?.sample;
    profile.uNumberMap.value = print?.texture ?? EMPTY_CREST;
    if (print) profile.uNumberBox.value.copy(print.box);
    profile.uNumberOn.value = print && !own ? 1 : 0;
    profile.uNumberOnShorts.value = print ? 1 : 0;
    if (cloth) profile.uKitBack.value = (own ? cloth.sample : cloth.back) ?? cloth.front!;
  }
  function wear(next: KitCloth | null | undefined) {
    if (!next) return;
    cloth = next;
    // Yalnızca arka yüzü yüklenmiş formanın önü şablondur.
    profile.uCloth.value = next.front ? 1 : 0;
    if (next.front) profile.uKitFront.value = next.front;
    applyNumber();
  }
  const clothNow = kitClothNow(wornKit, smallCloth);
  if (clothNow) wear(clothNow);
  else void loadKitCloth(wornKit, smallCloth).then(wear);
  if (wornKit.crest && !profile.uHasCrest.value)
    void loadCrestTexture(wornKit.crest).then((t) => {
      if (!t) return;
      profile.uCrestMap.value = t;
      profile.uHasCrest.value = 1;
    });
  athleteFrame(root);
  let bottoms: ((kit: boolean) => void) | undefined;
  const nearFace = face && { geometry: face.geometry, material: faceMaterial(face, profile) };
  const farFace = face && { geometry: farHead(face), material: faceMaterial(face, profile, true) };
  const hair: THREE.MeshStandardMaterial[] = [];
  const boots = bootFinish(
    bootSlot ?? Math.floor(playerLook(identity).seed),
    wornKit.wear === "suit" ? 0x0d0c0c : undefined,
  );
  const bootParts: THREE.BufferGeometry[] = [];
  for (const side of [1, -1]) {
    const joint = root.getObjectByName(side === 1 ? "foot_l" : "foot_r");
    if (!joint) continue;
    const geo = bootGeometry(side);
    geo.applyMatrix4(joint.matrixWorld.clone().invert());
    const mesh = new THREE.Mesh(geo, boots.material);
    mesh.name = "Boot";
    mesh.castShadow = true;
    bootParts.push(geo);
    joint.add(mesh);
  }
  function headSpace(_renderer: THREE.WebGLRenderer, _scene: THREE.Scene, camera: THREE.Camera) {
    if (head && profile.uHighFace.value)
      profile.uViewToHead.value.copy(head.matrixWorld).invert().multiply(camera.matrixWorld);
  }
  const parts: THREE.Mesh[] = [];
  root.traverse((n) => {
    if (n instanceof THREE.Mesh && n.name !== "Boot") parts.push(n);
  });
  for (const n of parts) {
    n.castShadow = true;
    n.frustumCulled = false;
    if (n === face) {
      n.onBeforeRender = headSpace;
      n.material = nearFace!.material;
      continue;
    }
    const source = n.material as THREE.MeshStandardMaterial;
    // Paketin boyanmış şortu, çorabı ve kramponu yerine ayrı bacak ve kumaş (bottoms.ts).
    if (["shorts", "socks", "boots"].includes(source.name)) {
      n.visible = false;
      continue;
    }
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
      continue;
    }
    if (mat.name === "skin") n.onBeforeRender = headSpace;
    const bone = n.skeleton.bones[0]!;
    const bind = bone.matrixWorld.clone().multiply(n.skeleton.boneInverses[0]!);
    const inverse = bind.clone().invert();
    if (source.name === "shirt") {
      n.geometry = fitShirt(n, bind);
      bottoms = dressBottoms(n, bind, profile);
      bottoms(!wornKit.wear);
    }
    const part = mat.name === "eyes" ? 1 : 0;
    // Yüzeyde çizilen kaş ile eski kabartma kaş üst üste gelmesin.
    if (n.name === "Eyebrows") {
      n.visible = false;
      continue;
    }
    mat.color.set(0xffffff);
    mat.roughness = part === 1 ? 0.32 : 0.82;
    mat.onBeforeCompile = (s, renderer) => {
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
      // Dökülen kumaş ışığı altındaki kaslardan değil kendi kalıbından alır.
      float flow=hang(bindPoint);
      if(flow>0.){
        vec3 mould=drape(bindPoint.y-shirtDrop(bindPoint.y));
        float back=bindPoint.z-SPINE,deep=back>0.?mould.y:mould.z;
        vec3 n=vec3(bindPoint.x/(mould.x*mould.x),0.,back/(deep*deep));
        objectNormal=normalize(mix(objectNormal,normalize(mat3(uInverseKit)*n),.86*flow));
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
      // D3D11 kurtarmasında normal kabartması, boyun karışımı ve kumaş parlamasını atla.
      // Forma deseni, arma ve oyuncu kimliği aynı kalır.
      if (compatibilityRenderers.has(renderer)) {
        s.fragmentShader =
          KIT_GLSL +
          s.fragmentShader
            .replace(
              "#include <color_fragment>",
              "#include <color_fragment>\ndiffuseColor.rgb=shirtPrint(outfit(vKitPos),vKitPos);",
            )
            .replace(
              "#include <lights_physical_fragment>",
              "#include <lights_physical_fragment>\n#ifdef USE_SHEEN\nmaterial.sheenColor=vec3(0.);\n#endif",
            );
        return;
      }
      s.fragmentShader =
        KIT_GLSL +
        s.fragmentShader
          .replace(
            "#include <normal_fragment_maps>",
            "#include <normal_fragment_maps>\nnormal=jerseyNormal(normal,-vViewPosition,vKitPos);",
          )
          .replace(
            "#include <color_fragment>",
            "#include <color_fragment>\ndiffuseColor.rgb=shirtPrint(outfit(vKitPos),vKitPos);\nfloat skinPart=skinMask(vKitPos);",
          )
          .replace(
            "#include <roughnessmap_fragment>",
            // Ten hafif yağlı parlar.
            "#include <roughnessmap_fragment>\nroughnessFactor=mix(roughnessFactor,.54,skinPart);",
          )
          .replace(
            "#include <lights_physical_fragment>",
            // Kumaşta yumuşak parlama (forma rengine yakın), tende yok.
            "#include <lights_physical_fragment>\nmaterial.sheenColor*=(uPart==1?0.:1.)*(1.-skinPart)*(.55+.45*diffuseColor.rgb);",
          )
          .replace(
            "#include <opaque_fragment>",
            // Tenin altından geçen ışık: gölgede kalan yer sıcak kırmızıya kayar, ten canlı durur.
            `float lum=dot(outgoingLight,vec3(.299,.587,.114));
      outgoingLight+=diffuseColor.rgb*(1.-smoothstep(.035,.36,lum))*mix(.12,.075,skinPart);
      outgoingLight=mix(outgoingLight,outgoingLight*vec3(1.06,.98,.95)+diffuseColor.rgb*vec3(.155,.082,.060)*(1.-smoothstep(.05,.6,lum)),skinPart);
      #include <opaque_fragment>`,
          );
      if (mat.name === "skin") s.fragmentShader = blendNeck(s.fragmentShader, "neckSkin");
    };
    mat.customProgramCacheKey = () => (mat.name === "skin" ? "match-skin-v10" : "match-outfit-v10");
  }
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
    profile.uTone.value.w = state.jaw;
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
  /** Bu kesimde saç kabuğu çizilir mi (kazıtılmışta yalnızca deri boyanır). */
  let grown = false;
  const layers = face ? hairShell(face) : null;
  const shell = layers ? new THREE.Mesh(layers.near, shellMaterial(profile)) : null;
  if (shell) {
    shell.name = "HairShell";
    shell.frustumCulled = false;
    head!.add(shell);
  }
  const short = head?.getObjectByName("hair_0");
  const parted = head?.getObjectByName("hair_1");
  if (parted) parted.visible = false;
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
    root.scale.set(look.girth, look.height, look.girth);
    // Baş gövdeyle şişmez.
    head?.scale.set(look.width / look.girth, 1 / look.height, 1 / look.girth);
    if (samePlayer) return;
    blinkSeed = look.seed;
    applyFace(profile, look);
    if (baked && library && face) {
      baked.write(look.head, look);
      for (const mesh of parts) {
        if (!Array.isArray(mesh.material) && mesh.material.name === "skin") necks.set(mesh, look);
      }
      matchHeads.set(face, {
        look,
        data: baked.texture.image.data as unknown as Float32Array,
        eyes: library.eyeball,
        rest: library.rest,
      });
    }
    grown = applyHaircut(profile, look.style, look.seed, look.hairline);
    profile.uStructure.value.set(look.cheek, look.bridge, look.midface, look.asymmetry);
    profile.uHair.value.set(look.hair);
    profile.uSkin.value.set(look.skin);
    profile.uIris.value.set(look.iris);
    boots.setPlayer(look.seed);
    profile.uBoot.value.copy(boots.primary);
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
    const shape = hairPiece(look.style, look.seed);
    if (shape) {
      extension = new THREE.Mesh(shape, hairMaterial(look.hair));
      extension.castShadow = true;
      extension.name = "HairDetail";
      head.add(extension);
    }
    applyDetail();
  }
  function setNumber(value?: number) {
    const next = value === undefined ? undefined : Math.round(value);
    if (next === shirt) return;
    shirt = next;
    applyNumber();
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
      // Aynı kafa, daha az üçgen: yaklaşınca yüz değişmez.
      Object.assign(face, distant ? farFace : nearFace);
      for (const part of packed) part.visible = false;
    } else if (short) short.visible = grown;
    if (shell) {
      shell.visible = grown;
      shell.geometry = distant ? layers!.far : layers!.near;
    }
    for (const g of bootParts) g.setDrawRange(0, distant ? g.userData.distantCount : Infinity);
    if (!extension) return;
    extension.position.y = face ? FACE_OFFSET_Y : 0;
    extension.geometry.setDrawRange(
      0,
      distant ? extension.geometry.userData.distantCount : Infinity,
    );
  }
  function setWear(wear: Wear | undefined) {
    profile.uWear.value = WEAR[wear ?? "kit"];
    bottoms?.(!wear);
  }
  return { setIdentity, setNumber, setWear, updateExpression, setDistant };
}
