import * as THREE from "three";
import { ATMOSPHERE } from "./daylight";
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
  /** Şapka siperi, kapüşon: bere ya da mont renginde. */
  cap: 7,
  phone: 8,
  flag: 9,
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
  brim: 12,
  hood: 13,
  /** Sağ elde telefon ve küçük bayrak. */
  phone: 14,
  flag: 15,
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

const SHOULDER = { x: 0.192, y: 1.355 };
const HEAD = 1.575;

/** Kafatası, elmacık ve çene; yakında burun ve kulaklar da var. */
function head(sides: number, rows: number) {
  const skull: Ring[] = [];
  for (let i = 0; i <= rows; i++) {
    const v = -1 + (2 * i) / rows;
    const r = Math.sqrt(Math.max(0.04, 1 - v * v));
    // Çene dar ve önde, alın geniş, ense geride.
    const jaw = v < 0 ? 1 + 0.2 * v : 1;
    skull.push([HEAD + 0.122 * v, 0, 0.012 - 0.012 * v, 0.079 * r * jaw, 0.098 * r * jaw]);
  }
  const skin = loft(skull, sides, PART.skin);
  if (sides < 8) return skin;
  const nose = loft(
    [
      [HEAD - 0.032, 0, 0.112, 0.016, 0.018],
      [HEAD - 0.012, 0, 0.114, 0.012, 0.014],
      [HEAD + 0.028, 0, 0.1, 0.007, 0.008],
    ],
    5,
    PART.skin,
  );
  const ears = ([1, -1] as const).map((s) =>
    loft(
      [
        [HEAD - 0.03, 0.08 * s, 0.002, 0.007, 0.014],
        [HEAD + 0.024, 0.086 * s, -0.004, 0.009, 0.021],
      ],
      4,
      PART.skin,
    ),
  );
  return mergeGeometries([skin, nose, ...ears])!;
}

/** Saç: alından enseye inen kabuk; bere ve şapka takanda takım renginde. */
function hair(sides: number) {
  return loft(
    [
      [HEAD - 0.065, 0, -0.045, 0.07, 0.058],
      [HEAD - 0.01, 0, -0.03, 0.086, 0.08],
      [HEAD + 0.045, 0, -0.012, 0.09, 0.103],
      [HEAD + 0.1, 0, -0.004, 0.076, 0.09],
      [HEAD + 0.136, 0, -0.004, 0.038, 0.048],
    ],
    sides,
    PART.hair,
  );
}

function arm(side: 1 | -1, sides: number, rows: 1 | 2) {
  const caps = rows > 1;
  const { x, y } = SHOULDER;
  const at = (d: number, r: number): Ring => [y - d, side * x, 0, r, r * 1.08];
  // Omuz başı yuvarlak, pazı dolgun, dirsek ince: kol gövdeden doğar.
  const upper =
    rows > 1
      ? [at(0.29, 0.043), at(0.17, 0.052), at(0.07, 0.061), at(0.0, 0.066), at(-0.045, 0.045)]
      : [at(0.29, 0.046), at(-0.035, 0.058)];
  const fore =
    rows > 1
      ? [at(0.53, 0.028), at(0.4, 0.041), at(0.27, 0.044)]
      : [at(0.6, 0.042), at(0.27, 0.046)];
  const l = side > 0;
  const parts = [
    loft(upper, sides, PART.shirt, l ? LIMB.armL : LIMB.armR, caps),
    loft(fore, sides, PART.sleeve, l ? LIMB.foreL : LIMB.foreR, caps),
  ];
  // El: yassı avuç, birleşik parmaklar ve ayrık başparmak.
  if (rows > 1) {
    const hand = l ? LIMB.foreL : LIMB.foreR;
    const palm = (d: number, rx: number, rz: number): Ring => [y - d, side * x, 0, rx, rz];
    parts.push(
      loft(
        [palm(0.7, 0.013, 0.036), palm(0.62, 0.016, 0.045), palm(0.52, 0.02, 0.026)],
        6,
        PART.skin,
        hand,
      ),
      loft(
        [
          [y - 0.625, side * x, 0.06, 0.009, 0.009],
          [y - 0.555, side * x, 0.032, 0.013, 0.014],
        ],
        4,
        PART.skin,
        hand,
      ),
    );
  }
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
          [0.88, x * 0.9, 0, 0.088, 0.104],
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

/** Telefon ve bayrak: yalnızca elinde tutan taraftarda görünür (gölgelendirici seçer). */
function props(near: boolean) {
  const x = -SHOULDER.x;
  const phone = near
    ? new THREE.BoxGeometry(0.078, 0.012, 0.155).toNonIndexed()
    : new THREE.PlaneGeometry(0.09, 0.16).rotateX(Math.PI / 2).toNonIndexed();
  phone.translate(x, SHOULDER.y - 0.7, 0.02);
  const cloth = new THREE.PlaneGeometry(0.52, 0.34, near ? 5 : 1, 1).translate(
    x - 0.27,
    SHOULDER.y - 1.3,
    0,
  );
  const parts = [tag(phone, PART.phone, LIMB.phone), tag(cloth, PART.flag, LIMB.flag)];
  parts.push(
    tag(
      cloth
        .clone()
        .rotateY(Math.PI)
        .translate(2 * x, 0, 0),
      PART.flag,
      LIMB.flag,
    ),
  );
  if (near)
    parts.push(
      tag(
        new THREE.CylinderGeometry(0.008, 0.008, 1.0, 4, 1, true).translate(
          x,
          SHOULDER.y - 0.98,
          0,
        ),
        PART.shoes,
        LIMB.flag,
      ),
    );
  for (const g of parts)
    if (!g.getIndex()) g.setIndex([...Array(g.getAttribute("position").count).keys()]);
  return parts;
}

/** Yakındaki taraftar (~1100 üçgen). */
export function fanGeometry(): THREE.BufferGeometry {
  // Kalça, bel, göğüs, omuz eğimi: yamuk değil insan gövdesi.
  const torso = loft(
    [
      [0.79, 0, 0, 0.186, 0.136],
      [0.93, 0, 0, 0.176, 0.128],
      [1.06, 0, 0.004, 0.162, 0.115],
      [1.2, 0, 0.008, 0.18, 0.124],
      [1.31, 0, 0.002, 0.194, 0.118],
      [1.375, 0, -0.008, 0.18, 0.094],
      [1.42, 0, -0.012, 0.118, 0.07],
      [1.452, 0, -0.01, 0.062, 0.058],
    ],
    12,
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
  const brim = loft(
    [
      [HEAD + 0.05, 0, 0.12, 0.062, 0.062],
      [HEAD + 0.06, 0, 0.115, 0.064, 0.066],
    ],
    8,
    PART.cap,
    LIMB.brim,
  );
  // Sırta düşen kapüşon ya da kalın yaka.
  const hood = loft(
    [
      [1.36, 0, -0.085, 0.1, 0.045],
      [1.42, 0, -0.07, 0.115, 0.07],
      [1.475, 0, -0.045, 0.092, 0.075],
      [1.485, 0, -0.045, 0.078, 0.06],
    ],
    8,
    PART.cap,
    LIMB.hood,
  );
  return mergeGeometries([
    torso,
    neck,
    head(10, 7),
    hair(10),
    brim,
    hood,
    ...props(true),
    long,
    scarf,
    ...tails,
    ...arm(1, 7, 2),
    ...arm(-1, 7, 2),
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
    ...props(false),
    tag(new THREE.PlaneGeometry(0.86, 0.17), PART.scarf, LIMB.banner),
    tag(new THREE.PlaneGeometry(0.86, 0.17).rotateY(Math.PI), PART.scarf, LIMB.banner),
  ])!;
}

/**
 * Hareket ve renk: köşe gölgelendiricisi. `aSit` 1: oturur, ayağa kalkar; 2: kulübede. `aWho`:
 * kişi (0 erkek, 1 kadın, 2 çocuk), tarafı (0 ev, 1 deplasman), golde sarıldığı komşunun yönü.
 */
const FAN_VERTEX = /* glsl */ `
uniform vec2 uCheer;
uniform vec2 uSad;
uniform vec2 uTense;
uniform vec2 uBall;
uniform vec3 uTeam[2];
uniform float uTime;
attribute float aPhase;
attribute vec3 aScarf;
attribute float aSit;
attribute vec3 aWho;
attribute float part;
attribute float limb;
varying vec3 vFan;
varying vec3 vTrim;
varying vec4 vFanInfo;
varying vec3 vTeam;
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
  if(act<8.) return right>.5 ? vec4(1.2,.02,.85,.2) : vec4(.4,.05,1.3,.5);
  // 8: eller başta. 9: baş üstünde alkış. 10: telefon havada.
  if(act<9.) return vec4(2.2,.5,2.25,.62);
  if(act<10.) return vec4(2.35,.3,.7,.16+.2*beat);
  return right>.5 ? vec4(1.75,.02,.62,.12) : vec4(.3,.1,1.2,.4);
}
void fanPose(vec3 p,vec3 n){
  float away=step(.5,aWho.y);
  float bench=step(1.5,aSit);
  // Aynı tribünün küçük grupları farklı anlarda ayağa kalkar.
  vec3 seat=(modelMatrix*instanceMatrix*vec4(0.,0.,0.,1.)).xyz;
  float blockPhase=fract(dot(floor(seat.xz/4.),vec2(.373,.717)));
  float delay=.055*blockPhase+.05*fanHash(35.)+.08*min(1.,seat.y/5.);
  float cheer=smoothstep(delay,.24+delay,mix(uCheer.x,uCheer.y,away))*(1.-bench);
  float glow=mix(uCheer.x,uCheer.y,away);
  float sad=mix(uSad.x,uSad.y,away)*(1.-cheer)*step(.12,fanHash(21.));
  float tense=mix(uTense.x,uTense.y,away)*(1.-bench)*(1.-cheer)*(1.-sad);
  float sit=min(1.,aSit)*(1.-max(cheer,smoothstep(.15,.7,tense)*step(.25,fanHash(22.))));
  // Gol yiyen ev sahibi tribünü yerine çöker; toplu tezahürat da kesilir.
  float gone=smoothstep(.15,.8,sad)*(1.-bench);
  sit=max(sit,gone*(1.-away)*step(.14,fanHash(29.)));
  // Herkes kendi süresinde hareket değiştirir.
  float span=12.+16.*fanHash(11.);
  float turn=uTime/span+7.*fanHash(12.);
  float k=fract(turn);
  float pick=fract(fanHash(13.)*7.7+floor(turn)*.379);
  float act=pick<.3?0.:pick<.45?1.:pick<.53?2.:pick<.63?3.:pick<.7?4.:pick<.83?5.:pick<.92?6.:7.;
  if(aSit>.5 && act>1.5 && act<4.5) act=5.;
  float w=smoothstep(0.,.05,k)*(1.-smoothstep(.95,1.,k));
  float free=uTime*7.5+aPhase*(act<2.?.35:1.);
  // Toplu tezahürat: tribün lideri başlatır, sıradan sıraya yayılır. Alkış, atkı şovu, dalga.
  float show=uTime/34.+away*.5;
  float kind=mod(floor(show),3.);
  float clock=fract(show)*34.-length(seat.xz-vec2(mix(-34.,34.,away),-48.))*.055-1.5*fanHash(17.);
  // Deplasman köşesi daha az kişiyle bağırır.
  float joined=(1.-gone)*step(fanHash(16.),mix(.86,.42,away))*(1.-bench)*smoothstep(2.,3.,clock)*(1.-smoothstep(19.,20.5,clock));
  float beat=sin(free);
  if(kind<.5 && joined>.01){ act=9.; w=joined; beat=sin(uTime*8.4-blockPhase*1.45-.42*aPhase); }
  else if(kind<1.5 && joined>.01){ act=4.; w=joined; }
  if(kind>1.5 && bench<.5 && gone<.05){
    // Dalga: tribün boyunca koşan ayağa kalkış.
    float run=fract(show)*34.*1.15-(atan(seat.z,seat.x)+3.1416)*2.2;
    float lift=smoothstep(0.,.5,run)*(1.-smoothstep(.7,1.5,run))+smoothstep(0.,.5,run-16.)*(1.-smoothstep(.7,1.5,run-16.));
    if(lift>.01){ act=2.; w=max(lift,.02); sit*=1.-lift; }
  }
  float phone=step(.93,fanHash(18.))*(1.-min(1.,aSit));
  float flagger=step(.93,fanHash(19.))*(1.-phone)*(1.-min(1.,aSit));
  if(phone>.5){ act=10.; w=1.; }
  if(flagger>.5){ act=3.; w=1.; beat=sin(uTime*4.+aPhase); }
  // Gergin atakta kimi ellerini başına koyar, kimi öne eğilip kollarını açar.
  float nervous=fanHash(23.);
  if(tense>.3 && phone+flagger<.5){ float g=smoothstep(.3,.7,tense); if(nervous<.3){ act=8.; w=g; } else if(nervous<.62){ act=7.; w=g; } }
  if(sad>.05 && phone+flagger<.5){ act=fanHash(24.)<.55?8.:0.; w=smoothstep(.05,.5,sad); }
  float glee=fanHash(14.);
  float hug=abs(aWho.z)*cheer;
  float held=max(step(3.5,act)*step(act,4.5)*step(.5,w)*(1.-step(.5,cheer)),step(.86,glee)*step(.5,cheer))*(1.-step(.5,hug))*(1.-step(.3,sad))*(1.-phone)*(1.-flagger);
  float wave=sin(uTime*2.6+aPhase);
  float up=smoothstep(.5,1.5,p.y);
  int part_=int(limb+.5);
  // Kadın: dar omuz, belli bel. Çocuk: iri kafa.
  float woman=step(.5,aWho.x)*step(aWho.x,1.5);
  float child=step(1.5,aWho.x);
  bool skull=p.y>1.46 && (part<1.5||part>6.5&&part<7.5) && part_!=3 && part_!=4 && part_<14;
  if(skull){
    vec3 c=vec3(0.,1.47,0.);
    p=c+(p-c)*(1.+.24*child-.04*woman);
    // Kabarık ya da kıvırcık saç.
    if(part>.5&&part<1.5) p+=n*(.012*step(.55,fanHash(25.))+.02*step(.85,fanHash(25.)));
    // Başlar topu izler; üzülünce öne düşer.
    vec3 fx=normalize(vec3(instanceMatrix[0].x,0.,instanceMatrix[0].z));
    vec3 fz=normalize(vec3(instanceMatrix[2].x,0.,instanceMatrix[2].z));
    vec3 to=vec3(uBall.x-seat.x,0.,uBall.y-seat.z);
    float look=clamp(atan(dot(to,fx),dot(to,fz)),-.95,.95)*(.65+.35*fanHash(26.))*(1.-.7*max(cheer,sad));
    vec3 q=p-c;
    float nod=.42*sad*step(.55,fanHash(24.))+.09*tense-.22*cheer+.08*sin(uTime*1.1+aPhase*3.)-phone*.12;
    turnX(q,nod); turnX(n,nod);
    turnY(q,look); turnY(n,look);
    p=q+c;
  }
  if(part_==0 && part>3.5) p.x*=1.-woman*(.13*smoothstep(1.2,1.36,p.y)+.14*exp(-60.*(p.y-1.08)*(p.y-1.08)));
  bool prop=part_>13;
  if(part_>=1 && part_<=4 || prop){
    bool fore=part_>2;
    float right=(part_==2||part_==4||prop)?1.:0.;
    float s=1.-2.*right;
    if((part_==14&&phone<.5)||(part_==15&&flagger<.5)) p=vec3(s*.19,1.2,0.);
    else {
    vec4 a=mix(armPose(0.,right,beat),armPose(act,right,beat),w);
    vec4 joy=armPose(glee<.52?2.:glee<.8?3.:glee<.86?1.:4.,right,sin(uTime*7.+aPhase));
    if(phone<.5) a=mix(a,joy,cheer);
    // Sarılma: komşuya bakan kol omzuna uzanır, öbürü havada.
    if(hug>.01) a=mix(a,s*aWho.z>0.?vec4(1.35,1.05,.35,-.2):vec4(2.3,.3,.4,0.),hug);
    a.x+=.05*wave;
    vec3 shoulder=vec3(s*(${SHOULDER.x.toFixed(3)}-.02*woman),${SHOULDER.y.toFixed(3)},0.);
    p.x+=s*-.02*woman;
    p-=shoulder;
    if(part_==15 && part>8.5){ float e=max(0.,-p.x); p.z+=e*.16*sin(e*9.-uTime*9.+aPhase); p.y-=e*.12; }
    if(fore){ p.y+=.28; turnX(p,-a.z); turnX(n,-a.z); p.y-=.28; }
    turnX(p,-a.x); turnX(n,-a.x);
    float roll=s*a.y*1.4*cos(a.x)+(hug>.01&&s*aWho.z>0.?s*.75*hug:0.);
    turnZ(p,roll); turnZ(n,roll);
    turnY(p,-s*a.w); turnY(n,-s*a.w);
    p+=shoulder;
    }
  } else if(part_>=5 && part_<=8 && sit>.001){
    float bendLeg=1.42*sit;
    if(part_>=7){ p.y-=.47; turnX(p,bendLeg*.95); turnX(n,bendLeg*.95); p.y+=.47; }
    p.y-=.88; turnX(p,-bendLeg); turnX(n,-bendLeg); p.y+=.88;
  } else if(part_==9){
    // Kaldırılan atkı: iki elin arasında, ortası hafif sarkık.
    vec3 q=vec3(p.x*.92,1.9+p.y-.05*(1.-p.x*p.x*5.4)+.03*beat,.2+.03*sin(p.x*9.+uTime*3.));
    p=mix(vec3(0.,1.2,0.),q,held);
  } else if(part_==10){
    if(woman<.5&&fanHash(6.)>.06||child>.5&&fanHash(6.)>.4) p=vec3(0.,1.5,0.);
  } else if(part_==11){
    if(fanHash(1.)>.5 || held>.5 || aSit>1.5) p=vec3(0.,1.3,0.);
  } else if(part_==12){
    float hat=fanHash(5.);
    if(hat<.12||hat>.3||aSit>1.5) p=vec3(0.,1.55,0.);
  } else if(part_==13){
    if(fanHash(8.)<.68||fanHash(1.)<.5||aSit>1.5) p=vec3(0.,1.35,0.);
  }
  // Ayaktakiler tezahüratla yaylanır, golde herkes zıplar, üzülünce kimse kımıldamaz.
  float fan=step(.6,fanHash(15.))*(1.-step(.5,aSit))*(1.-.5*away)*(1.-sad)*(1.-tense);
  float together=kind<.5?joined:0.;
  float hop=max(fan*.045,together*.07)*abs(sin(uTime*(together>.1?4.2:3.6)+floor(aPhase*2.)*.35*(1.-together)))+(1.-bench)*glow*mix(.34,.2,away)*abs(sin(uTime*(5.6+1.4*fanHash(27.))+aPhase));
  p.x+=up*((.03+.03*cheer)*wave*(1.-.7*sad)+hug*aWho.z*.17);
  p.z+=up*(.03*cos(uTime*1.75+aPhase)+.13*sit+.1*tense+.05*sad);
  float rock=(1.-bench)*(1.-gone)*(.024+.028*tense)*sin(uTime*3.1+blockPhase*6.28+aPhase*.25);
  p.z+=up*rock;
  p.x+=up*joined*.052*sin(uTime*3.4-blockPhase*3.);
  float surge=abs(sin(uTime*4.6+.32*blockPhase));
  p.y+=mix(hop*(.8+.35*fanHash(31.)),.29*surge+.065*fanHash(19.),cheer)-.44*sit;
  // İnce bayrak hep sahadan aydınlanır: arkası dönükken kararmasın.
  if(part>8.5) n=vec3(0.,.4,.9);
  fanP=p; fanN=n;
}
vec3 fanColor(vec3 shirt){
  if(part>8.5) return uTeam[int(aWho.y+.5)];
  if(part>7.5) return vec3(.02);
  vec3 bareSkin=mix(vec3(1.05,.7,.54),vec3(.36,.2,.12),pow(fanHash(4.),2.6));
  if(part>6.5) return limb>12.5 ? shirt*.85 : aScarf;
  if(part>5.5){ float h=fanHash(7.); return h<.62||aSit>1.5 ? shirt : bareSkin; }
  if(part>4.5) return aScarf;
  if(part>3.5) return shirt;
  if(part>2.5) return fanHash(28.)<.4?vec3(.5):vec3(.05,.045,.045);
  if(part>1.5){
    if(aSit>1.5) return vec3(.02,.025,.035);
    float k=fanHash(2.);
    return k<.45 ? vec3(.035,.05,.095) : k<.75 ? vec3(.03,.03,.033) : k<.9 ? vec3(.17,.13,.085) : vec3(.12,.13,.14);
  }
  if(part>.5){
    // Bere, şapka (siperli), kel; kalanı saç.
    float hat=fanHash(5.);
    if(aSit<1.5){ if(hat<.3) return aScarf; if(hat>.95&&aWho.x<.5) return bareSkin*.92; }
    float h=fanHash(3.);
    return h<.45 ? vec3(.018,.013,.011) : h<.72 ? vec3(.055,.028,.015) : h<.88 ? vec3(.16,.085,.035) : aWho.x>.5 ? vec3(.42,.27,.1) : vec3(.3,.29,.28);
  }
  return bareSkin;
}
`;

/** Yüz, forma çizgileri, arma, fermuar ve kıvrımlar: yalnızca yakından seçilir. */
const FAN_FRAGMENT = /* glsl */ `
varying vec3 vFan;
varying vec3 vTrim;
varying vec4 vFanInfo;
varying vec3 vTeam;
float spot(vec2 p,vec2 r){ vec2 q=p/r; return 1.-smoothstep(.7,1.1,dot(q,q)); }
vec3 fanDetail(vec3 c){
  float part=vFanInfo.x, style=vFanInfo.y, seat=vFanInfo.z, who=vFanInfo.w;
  vec3 p=vFan;
  float x=abs(p.x);
  float near=1.-smoothstep(.004,.016,fwidth(p.y));
  if(part<.5 && p.y>1.46 && p.z>.02){
    vec3 f=c;
    float man=step(who,.5);
    // Göz çukuru, ak, bebek, üst kapak, kaş.
    f*=1.-.35*spot(vec2(x-.031,p.y-1.592),vec2(.021,.014));
    f=mix(f,vec3(.62,.6,.57),.85*spot(vec2(x-.031,p.y-1.59),vec2(.0145,.0065)));
    f=mix(f,vec3(.025,.015,.012),spot(vec2(x-.0305,p.y-1.5905),vec2(.0068,.0068)));
    f=mix(f,vec3(.03,.02,.016),.8*spot(vec2(x-.031,p.y-1.5975),vec2(.0165,.0028)));
    f=mix(f,vec3(.04,.025,.018),(.55+.3*man)*spot(vec2(x-.033,p.y-1.613-.12*(x-.033)),vec2(.02,.0034+.0014*man)));
    // Burun altı gölgesi, yanak, dudak.
    f*=1.-.4*spot(vec2(p.x,p.y-1.538),vec2(.02,.005));
    f=mix(f,f*vec3(1.16,.86,.82),.5*spot(vec2(x-.045,p.y-1.548),vec2(.02,.016)));
    float shout=step(.5,style);
    f=mix(f,vec3(.36,.12,.1),(.6+.25*(1.-man))*spot(vec2(p.x,p.y-1.517),vec2(.026,.0085+.008*shout)));
    f=mix(f,vec3(.06,.015,.015),.9*spot(vec2(p.x,p.y-1.517),vec2(.018,.0022+.008*shout)));
    // Sakal, bıyık, kirli sakal; gözlük; yanakta takım boyası.
    float h=fract(style*37.7);
    float chin=smoothstep(1.535,1.515,p.y)*(1.-spot(vec2(p.x,p.y-1.517),vec2(.027,.011)));
    float stache=spot(vec2(p.x,p.y-1.531),vec2(.03,.007));
    f=mix(f,vec3(.03,.02,.016),man*(h<.3?.88*max(chin,stache):h<.55?.38*max(chin,stache):h<.65?.85*stache:0.));
    if(h>.86){ vec2 g=vec2(x-.033,p.y-1.589)/vec2(.024,.017); float r=length(g); f=mix(f,vec3(.015),smoothstep(.72,.85,r)*(1.-smoothstep(1.05,1.18,r))); f=mix(f,vec3(.015),step(x,.011)*spot(vec2(0.,p.y-1.592),vec2(1.,.003))); }
    if(h>.7&&h<.84) f=mix(f,mod(floor((p.y-1.54)/.009),2.)<.5?vTrim:vec3(.7),.8*step(abs(p.y-1.551),.0135)*step(abs(x-.049),.013));
    c=mix(c,f,near);
  }
  if(part>3.5 && part<4.5 && x<.21){
    float hem=step(.8,p.y);
    // Forma (çizgili, göğüs bantlı, düz armalı), fermuarlı mont, kapüşonlu.
    if(seat<1.5){
      if(style<.3) c=mix(c,vTrim,step(.5,fract(p.x/.115+.25))*hem);
      else if(style<.5) c=mix(c,vTrim,smoothstep(.05,.044,abs(p.y-1.23)));
      if(style<.68){
        c=mix(c,vTrim,smoothstep(1.405,1.41,p.y)*.9);
        if(p.z>.03){ c=mix(c,vec3(.75),near*spot(vec2(p.x-.075,p.y-1.31),vec2(.026,.03))); c=mix(c,vTrim*.7,near*spot(vec2(p.x-.075,p.y-1.31),vec2(.019,.023))); }
      }
    }
    if(style>.68||seat>1.5){
      c*=1.-.55*near*smoothstep(.007,.003,x)*step(0.,p.z);
      c*=1.-.35*near*smoothstep(.006,.002,abs(p.y-.93-.25*(x-.1)))*step(.06,x)*step(x,.14)*step(0.,p.z);
      if(style>.86) c=mix(c,vTrim,smoothstep(.02,.016,abs(p.y-1.29)));
    }
    // Kumaş: omuzdan aşağı çekilen kıvrımlar, bel üstünde kırışık.
    float fold=sin(46.*p.y+9.*sin(11.*p.x+style*20.))+.8*sin(30.*p.x+14.*p.y*(p.x>0.?1.:-1.));
    c*=.95+.065*fold*near;
    c*=mix(.72,1.,smoothstep(.0,.05,abs(x-.2)+max(0.,p.y-1.3)));
  }
  if(part>4.5 && part<5.5){
    // Atkı: iki renkli kuşaklar, uçta saçak.
    float band=step(.5,fract((p.y>1.2||p.z>.09 ? p.y*9. : p.x*6.)+.2));
    c=mix(c,vTeam,band);
  }
  if(part>8.5) c=mix(c,vTrim,step(abs(p.y-.055),.055));
  // Öndeki sıranın gölgesi: aşağı indikçe koyulaşır.
  // Kafalar ve omuzlar saha ışığını alır: gece de yüzler seçilir.
  if(part>7.5||(part>4.5&&part<5.5&&p.y<.5)) return c*1.5;
  return c*mix(.36,1.42,smoothstep(.45,1.45,p.y));
}
`;

export interface FanUniforms {
  uCheer: { value: THREE.Vector2 };
  uSad: { value: THREE.Vector2 };
  uTense: { value: THREE.Vector2 };
  uBall: { value: THREE.Vector2 };
  uTime: { value: number };
  /** Ev ve deplasman ana rengi (atkı, bayrak). */
  uTeam: { value: THREE.Color[] };
}

export const fanUniforms = (home: THREE.Color, away: THREE.Color): FanUniforms => ({
  uTeam: { value: [home, away] },
  uCheer: { value: new THREE.Vector2() },
  uSad: { value: new THREE.Vector2() },
  uTense: { value: new THREE.Vector2() },
  uBall: { value: new THREE.Vector2() },
  uTime: { value: 0 },
});

export function fanMaterial(uniforms: FanUniforms): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.88 });
  material.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms, { uFanNight: ATMOSPHERE.night });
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
            "vTrim=aScarf;\nvTeam=uTeam[int(aWho.y+.5)];vFanInfo=vec4(part,fanHash(8.),aSit,aWho.x);",
        );
    s.fragmentShader =
      "uniform float uFanNight;\n" +
      FAN_FRAGMENT +
      s.fragmentShader
        .replace(
          "#include <color_fragment>",
          "#include <color_fragment>\ndiffuseColor.rgb=fanDetail(diffuseColor.rgb);",
        )
        .replace(
          "#include <emissivemap_fragment>",
          // Telefonun ekranı ve ışığı.
          "#include <emissivemap_fragment>\nif(vFanInfo.x>7.5&&vFanInfo.x<8.5) totalEmissiveRadiance+=vec3(2.2,2.5,3.);\n" +
            // Gece tribün projektörlerin sahadan dönen ışığıyla aydınlanır: renkler seçilir.
            "totalEmissiveRadiance+=diffuseColor.rgb*mix(.05,.5,uFanNight);",
        )
        // Uzakta tek piksele inen seyircilerin ışık farklarını yumuşat.
        .replace(
          "#include <opaque_fragment>",
          `
      float distanceFade=smoothstep(35.,95.,length(vViewPosition));
      // Saçak altındaki beyaz forma ve yüzlerin ışığını sıkıştır.
      float peak=max(outgoingLight.r,max(outgoingLight.g,outgoingLight.b));
      outgoingLight*=mix(.78,.95,uFanNight)/(1.+.36*peak);
      outgoingLight=mix(outgoingLight,vec3(.065,.086,.113),.22*distanceFade);
      #include <opaque_fragment>
    `,
        );
  };
  material.customProgramCacheKey = () => "fans-3";
  return material;
}

// Uzak bloklarda kişi başına tek kamera yönelimli yüzey. Kol, baş ve
// gövdeyi ekranda birkaç piksel kapladığında bile ayrı renkte tut.
export function wideFan() {
  return new THREE.PlaneGeometry(0.94, 2.3).translate(0, 1.15, 0);
}

export function wideFanMaterial(u: FanUniforms) {
  return new THREE.ShaderMaterial({
    uniforms: { ...u, uNight: ATMOSPHERE.night },
    vertexShader: `
      attribute vec3 aWho, aScarf;
      attribute float aPhase,aSit;
      uniform vec2 uCheer,uSad,uTense;
      uniform float uTime,uNight;
      varying vec2 vP;
      varying vec3 vShirt,vScarf;
      varying float vRaise,vSeed;
      void main(){
        float away=step(.5,aWho.y);
        float phase=fract(aPhase*2.17);
        float joy=smoothstep(phase*.15,.28+phase*.15,mix(uCheer.x,uCheer.y,away));
        float sad=mix(uSad.x,uSad.y,away);
        float tense=mix(uTense.x,uTense.y,away);
        float sit=max(aSit*(1.-smoothstep(.25,.8,tense)),sad)*(1.-joy);
        float beat=sin(5.*uTime+aPhase);
        vRaise=max(joy,step(.84,phase)*(.8+.1*beat)*(1.-sad));
        vP=position.xy;
        vSeed=phase;
        vShirt=instanceColor*mix(.78,1.2,uNight);
        vScarf=aScarf;
        vec4 seat=modelViewMatrix*instanceMatrix[3];
        seat.x+=(position.x+.03*beat)*length(instanceMatrix[0].xyz);
        seat.y+=(position.y*(1.-.25*sit)+joy*.23*abs(beat))*length(instanceMatrix[1].xyz);
        gl_Position=projectionMatrix*seat;
      }`,
    fragmentShader: `
      varying vec2 vP;
      varying vec3 vShirt,vScarf;
      varying float vRaise,vSeed;
      void main(){
        float x=abs(vP.x),y=vP.y;
        vec3 c=vShirt;
        if(y<.82 && x<.15) c=vec3(.032,.04,.053);
        else if(y>=.82&&y<1.43&&x<.194) c*=mix(.46,1.,smoothstep(.8,1.35,y));
        else if(length(vec2(x,(y-1.56)*.78))<.113)
          c=y>1.61?vec3(.048,.031,.021):mix(vec3(.22,.11,.061),vec3(.72,.44,.27),vSeed);
        else if(vRaise>.65&&vSeed>.57&&y>1.89&&y<2.04&&x<.43) c=vScarf;
        else if(abs(x-(.22+.19*(y-1.32)))<.055 && y>1.30 && y<1.32+.62*vRaise) c=vShirt;
        else discard;
        gl_FragColor=vec4(c,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}
