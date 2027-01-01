import * as THREE from "three";
import type { ActionKind } from "./clip";
import type { FaceLook } from "./face-look";
import { HEAD_GLSL } from "./head-bake";
import { hairRegion, softNoise } from "./head-shape";

// İfade doğrudan maç saatinden hesaplanır. Geri sarma ve duraklatma birikim yapmaz.
export function expression(
  t: number,
  seed: number,
  speed: number,
  fatigue: number,
  distance: number,
  action: ActionKind | undefined,
  progress: number,
) {
  const smooth = THREE.MathUtils.smoothstep;
  const cycle = 3.2 + (seed % 2.1);
  const phase = (t + seed) % cycle;
  const blink = smooth(phase, 0, 0.065) * (1 - smooth(phase, 0.078, 0.178));
  const active = smooth(progress, 0, 0.17) * (1 - smooth(progress, 0.74, 1));
  const joy = action === "celebrate" ? active : 0;
  const strain =
    action &&
    [
      "strike",
      "penaltyKick",
      "kickLong",
      "header",
      "volley",
      "dive",
      "tackle",
      "trip",
      "catch",
      "keeperBlock",
    ].includes(action)
      ? active
      : 0;
  const run = smooth(speed, 1.3, 7.8);
  const alert = (1 - smooth(distance, 1, 10)) * (1 - joy);
  const breath = 0.5 + 0.5 * Math.sin(t * 5 + seed);
  const effort = Math.max(run, strain);
  /** Oyuncunun kendi duruşu: kimi daha kısık bakar, kiminin dudak köşesi yukarıdadır. */
  const calm = (seed * 1.37) % 1;
  const focus = (1 - joy) * Math.min(0.94, 0.05 + 0.35 * alert + 0.65 * effort);
  const jaw =
    0.012 * breath * (1 - run) +
    (0.12 + 0.12 * breath) * effort +
    0.11 * fatigue +
    0.14 * strain +
    joy * (0.28 + 0.27 * (1 - smooth(progress, 0.28, 0.64)) + 0.1 * Math.sin(progress * 16 + seed));
  return {
    blink,
    // Dinlenirken kapak irisin üstünü örter; ağın kendi açıklığı şaşkın bakar.
    widen: (1 - blink) * 0.16 * joy * (1 - Math.min(1, progress * 2)),
    squint: (1 - blink) * Math.min(1, 0.11 + 0.15 * calm + 0.05 * alert + 0.2 * effort + 0.3 * joy),
    focus,
    lift: joy * 0.72 + (1 - joy) * alert * (1 - effort) * 0.19,
    jaw: Math.min(0.86, jaw),
    smile: joy * 0.64 + (1 - joy) * (0.1 + 0.12 * calm) * (1 - 0.6 * effort),
    grin: joy * 0.29,
  };
}

/**
 * Ten atlası (`scripts/bake-face-skin.py`, Blender): gerçek tenlerin kendi ortasına oranı, son kare
 * kapanma gölgesi. Dosya gelmezse oran 1'dir ve yüz yalnızca kodla boyanır.
 */
const skinAtlas = { value: plainSkin() as THREE.Texture };
function plainSkin() {
  const even = Math.round(255 * Math.sqrt(1 / 2.2));
  const flat = new THREE.DataTexture(new Uint8Array([even, even, even, 255]), 1, 1);
  flat.needsUpdate = true;
  return flat;
}
const skinReady = { value: 0 };
export function setSkinAtlas(texture: THREE.Texture | null) {
  if (!texture) return;
  texture.colorSpace = THREE.NoColorSpace;
  texture.flipY = false;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  skinAtlas.value = texture;
  skinReady.value = 1;
}

// Kadro ve maç aynı dokuyu paylaşır. Başarısız istek sonraki açılışta yeniden denenir.
let loadingSkin: Promise<void> | undefined;
export function ensureSkinAtlas(): Promise<void> {
  if (skinReady.value) return Promise.resolve();
  loadingSkin ??= new THREE.TextureLoader()
    .loadAsync(`${import.meta.env.BASE_URL}3d/skin.webp`)
    .then(setSkinAtlas)
    .catch(() => {
      loadingSkin = undefined;
    });
  return loadingSkin;
}

/** Yüzün boyasına giden değerler (`face-look.ts`); biçim `head-bake.ts`'ten gelir. */
export function faceUniforms() {
  return {
    /** Yaş, çil, koyuluk, ağız açıklığı. */
    uTone: { value: new THREE.Vector4() },
    uSkinMap: skinAtlas,
    uSkinOn: skinReady,
    /** Atlasın iki karesi ve ikincinin payı. */
    uSkinPick: { value: new THREE.Vector3() },
  };
}

export function applyFace(uniforms: ReturnType<typeof faceUniforms>, look: FaceLook) {
  uniforms.uTone.value.set(look.age, look.freckles, look.tone / 2, 0);
  uniforms.uSkinPick.value.fromArray(look.skinMap);
}

const headVertex = /* glsl */ `
${HEAD_GLSL}
uniform mat4 uRest;
varying vec3 vRest;
varying vec2 vSurface;
`;

const headFragment = /* glsl */ `
${softNoise}
${hairRegion}
varying vec3 vRest;
varying vec2 vSurface;
//BODY
uniform vec3 uSkin,uHair,uIris,uDetail;
uniform vec2 uLook;
uniform float uBeard,uJoy,uEffort;
uniform vec4 uStructure,uTone;
uniform sampler2D uSkinMap;
uniform float uSkinOn;
uniform vec3 uSkinPick;
// Başı saran silindir: pişirme betiğiyle aynı eksen, açı ve yükseklik.
vec2 wrapHead(vec3 p){
 return clamp(vec2(atan(p.x,p.z-.012)/4.0143+.5,(.205-p.y)/.25),.012,.988);
}
vec3 skinTile(float n,vec2 q){
 return texture2D(uSkinMap,(q+vec2(mod(n,4.),floor(n/4.)))/vec2(4.,2.)).rgb;
}
float lipMask=0.,seamShade=0.,relief=0.,softLight=0.;
float oval(vec2 p,vec2 radius){
 vec2 q=p/radius;return exp(-dot(q,q));
}
float stroke(float d,float r){
 float w=max(.0003,.7*fwidth(d));
 return 1.-smoothstep(r-w,r+w,abs(d));
}
const vec3 EYE=vec3(.0305,.1001,.0759);
vec3 cornea(vec3 p){
 vec2 q=p.xy-vec2(sign(p.x)*.0306,.0996)-uLook;
 float r=length(q);
 float w=max(.0003,fwidth(r));
 float rays=soft(vec3(atan(q.y,q.x)*9.,r*300.,3.));
 // Göz akı beyaz değil: köşelerde pembe, üst kapağın altında gri.
 vec3 white=mix(vec3(.45,.415,.39),vec3(.30,.17,.145),smoothstep(.0062,.0132,abs(p.x-sign(p.x)*EYE.x)));
 vec3 iris=uIris*(.75+.7*rays)*mix(1.25,.7,smoothstep(-.004,.004,q.y));
 iris=mix(iris,uIris*.16,smoothstep(.0044,.0060,r));
 vec3 c=mix(iris,white,smoothstep(.0060-w*.5,.0063+w,r));
 c=mix(vec3(.004),c,smoothstep(.0024-w*.5,.0027+w*.5,r));
 // Kapak ve kirpiğin göz küresine düşen gölgesi.
 c*=1.-.80*smoothstep(-.0016,.0056,p.y-EYE.y);
 c*=1.-.45*(1.-smoothstep(-.0066,-.0026,p.y-EYE.y));
 // Üst tribün projektörünün kornea üzerindeki iki kısa yansıması.
 float glint=oval(q-vec2(.0017,.0015),vec2(.0013,.00063))+.45*oval(q+vec2(.002,.0004),vec2(.00065));
 return c+vec3(.9,.94,1.)*glint*(1.-smoothstep(.00065,.0025,w));
}
vec3 mouthInside(vec3 p){
 float x=abs(p.x),y=p.y;
 float tooth=abs(fract(p.x*118.)-.5);
 float edge=.0322+.002*tooth*tooth+.004*smoothstep(.01,.026,x);
 float row=smoothstep(edge-.0005,edge+.0005,y);
 vec3 enamel=vec3(.88,.79,.66)*(.86+.14*smoothstep(0.,.09,.5-tooth))*(1.-.80*smoothstep(.006,.023,x));
 // Üst dudağın gölgesi ve diş eti.
 enamel*=1.-.62*smoothstep(.031,.039,y);
 enamel=mix(enamel,vec3(.34,.12,.11),smoothstep(.0385,.041,y));
 vec3 inside=vec3(.022,.005,.005)+vec3(.20,.055,.05)*oval(vec2(x,y-.013),vec2(.015,.006));
 // Kapalı ağızda dudak arası karanlık kalır; açıldıkça dişler ışık alır.
 return mix(inside,enamel,row)*mix(.08,1.,smoothstep(.20,.46,uTone.w));
}
vec3 portraitColor(){
 vec3 p=vRest;
 float x=abs(p.x),y=p.y,z=p.z;
 float region=vSurface.x;
 if(region>.50)return mouthInside(p);
 if(region>.16)return cornea(p);
 float px=fwidth(y)+fwidth(x);
 float close=1.-smoothstep(.0011,.0034,px);
 float dark=uTone.z,age=uTone.x;
 float front=smoothstep(.01,.057,z);
 float pore=soft(p*1500.)-.5;
 float mottle=soft(p*260.)*.6+soft(p*95.+7.)*.6-.6;
 float ao=clamp(vSurface.y,.0,1.);
 vec2 wrap=wrapHead(p);
 vec3 real=mix(skinTile(uSkinPick.x,wrap),skinTile(uSkinPick.y,wrap),uSkinPick.z);
 real=mix(vec3(1.),real*real*2.2,uSkinOn);
 ao*=mix(1.,skinTile(7.,wrap).r,.75*uSkinOn);
 // Boya, gerçek tenin üstünde yalnızca kimliği ve anı (yaş, efor) taşır.
 float paint=mix(1.,.4,uSkinOn);
 // Kıvrımlarda koyulaşma: ışık tenin içinden geçtiği için kırmızı kanal daha geç söner.
 vec3 c=uSkin*pow(vec3(mix(.34,1.,ao)),vec3(.80,1.12,1.2));
 c*=1.+vec3(.07,.12,.13)*mottle+.06*pore*close;
 // Saçın altındaki deri kendi kökleriyle boyanır; fotoğrafın saçı karışmaz.
 c*=mix(real,vec3(1.),smoothstep(-.012,.004,hairEdge(p)));
 // Yüzün üç kuşağı: alın sarımsı, orta yüz kızıl, tıraşlı alt yüz soğuk.
 float lower=(1.-smoothstep(.022,.052,y))*front*smoothstep(-.02,-.004,y);
 c*=mix(vec3(1.),vec3(.93,.955,.985),lower*(1.-.5*dark)*paint);
 // Kan rengi: yanak, burun ucu, kulak. Çene ve alın daha soluk.
 float socket=oval(vec2(x-.031,y-.101),vec2(.025,.015))*front;
 c*=1.-.20*socket;
 float ridge=oval(vec2(x-.042,y-.081),vec2(.025,.008))*front;
 c*=1.+ridge*vec3(.12,.085,.06);
 float cheek=oval(vec2(x-.044,y-.070),vec2(.021,.017))*front;
 float tip=oval(vec2(x,y-.063),vec2(.014,.011))*smoothstep(.09,.105,z);
 float earness=smoothstep(.0745,.080,x)*smoothstep(.05,.062,y)*(1.-smoothstep(.116,.126,y));
 float blood=(.55*cheek+.7*tip)*(paint+.8*uEffort)+.75*paint*earness+.25*uEffort*front;
 c*=mix(vec3(1.),vec3(1.05,.84,.80),blood*(1.-.45*dark));
 c*=mix(vec3(1.),vec3(1.02,1.,.93),oval(vec2(x,y-.142),vec2(.05,.018))*front);
 // Kulağın içi.
 c*=1.-.42*earness*oval(vec2(y-.088,z-.004),vec2(.013,.008));
 c*=1.-uTone.y*.24*smoothstep(.60,.78,soft(p*520.+3.))*front*oval(vec2(x-.022,y-.078),vec2(.036,.018));

 // Saç dipleri: çizgi keskin bitmez, son santimde seyrelir. Kazınmış yanda deriye karışır.
 float edge=hairEdge(p)+.0050*(soft(p*vec3(300.,110.,300.))-.5);
 float cover=smoothstep(-.002,.0095,edge)*(1.-earness)*hairCover(p);
 float roots=mix(.86,.62+.62*soft(p*1250.),close);
 float shaved=step(uCut.w,.0005);
 float density=clamp(cover*(1.+.35*cover)*roots,0.,.97)*mix(1.,.34,shaved);
 c=mix(c,mix(uHair*.62,uSkin*vec3(.50,.52,.56),shaved*.6),density);

 if(z<.008)return c;
 vec2 eye=vec2(x-EYE.x,y-EYE.y);
 // Göz çukuru ve üst kapak kıvrımı.
 float ball=length((vec3(x,y,z)-EYE)/vec3(.0157,.0143,.0147));
 c*=mix(vec3(1.),vec3(.80,.70,.68),.62*paint*oval(eye-vec2(-.006,.004),vec2(.021,.013)));
 float crease=eye.y-(.0096-18.*eye.x*eye.x);
 c*=1.-.30*bell(crease,.0011)*(1.-smoothstep(.012,.018,abs(eye.x)));
 // Kirpik dibi: kapağın göz küresine değen kenarı.
 float upper=smoothstep(-.0012,.0022,eye.y);
 // Üst kirpik dışa doğru gürleşir.
 float rim=1.-smoothstep(1.045,1.115+upper*(.045+2.2*max(eye.x,0.))+.4*px/.0147*.3,ball);
 c=mix(c,mix(c*vec3(.85,.60,.56),vec3(.016,.011,.010),upper),rim*mix(.55,.9,upper));
 // Göz altı: yaşla belirginleşen torba ve morluk.
 c*=mix(vec3(1.),vec3(.84,.76,.80),(.37*paint+.58*age)*oval(vec2(eye.x+.003,eye.y+.0105),vec2(.014,.0048)));
 relief-=.00022*age*bell(eye.y+.0165-3.5*eye.x*eye.x,.0014)*(1.-smoothstep(.010,.017,abs(eye.x)));

 // Kaş: içte yukarı, dışa doğru yatan kıllar; kenarı seyrelir.
 float t=clamp((x-.009)/.046,0.,1.);
 float arch=.1155+uDetail.x+.0050*sin(2.9*t)-.0008*t+.001*uStructure.w*sign(p.x);
 float lean=mix(1.3,.16,smoothstep(0.,.45,t));
 float hairU=(x-(y-arch)*min(1./lean,5.)*.55);
 float strand=soft(vec3(hairU*1350.,(y-arch)*mix(150.,900.,smoothstep(.1,.6,t)),1.));
 float thick=(.0050-.0030*t*t)*uDetail.y*(.55+.45*smoothstep(0.,.22,t));
 float body=1.-smoothstep(thick*.30,thick*1.22,abs(y-arch)+(strand-.5)*.0016*close);
 body*=smoothstep(.0070,.0165,x+(strand-.5)*.004)*(1.-smoothstep(.044,.057,x));
 float hairs=mix(.86,.68+.45*smoothstep(.2,.75,strand),close);
 c=mix(c,mix(uHair*.62,uSkin*.10,.18),clamp(body*hairs,0.,.94));
 relief+=.0004*body*strand*close;

 // Burun: kanat kıvrımı, delik, uç altı.
 c*=1.-.30*paint*oval(vec2(x-.0165,y-.0605),vec2(.0022,.0062));
 c=mix(c,uSkin*vec3(.10,.05,.045),.86*oval(vec2(x-.0072,y-.0535),vec2(.0042,.0021))*smoothstep(.088,.098,z));
 c*=1.-.24*oval(vec2(x,y-.0515),vec2(.013,.0036));
 c*=1.-.13*oval(vec2(x-.0125,y-.084),vec2(.005,.016));

 // Dudaklar: kenarı yumuşak, alt dudak daha dolgun ve ıslak.
 float lx=x,u=clamp(lx/.0265,0.,1.);
 float seam=.0340+.0011*sin(u*6.)-.0004;
 float up=(.0060+.0010*sin(u*7.))*(1.-u*u);
 float down=.0084*(1.-u*u*u);
 float d=y-seam;
 float lip=smoothstep(-down-.0011,-down+.0010,d)*(1.-smoothstep(up-.0009,up+.0009,d))
          *smoothstep(.080,.092,z)*(1.-smoothstep(.0225,.0275,lx));
 vec3 rosy=uSkin*mix(vec3(.88,.60,.60),mix(vec3(.60,.52,.54),vec3(.92,.64,.62),smoothstep(.001,-.004,d)),dark);
 float lines=soft(vec3(p.x*1500.,y*160.,9.));
 // Üst dudak aşağı bakar, alttakinden koyu durur.
 rosy*=mix(1.,.80,smoothstep(-.0006,.0014,d));
 c=mix(c,rosy*(.90+.16*lines*close),lip*.72*mix(1.,.45,uSkinOn));
 relief+=lip*.00030*lines*close;lipMask=lip;
 seamShade=bell(d,.0016)*(1.-smoothstep(.022,.030,lx))*smoothstep(.078,.09,z);
 c*=1.-.80*bell(d,.0013)*(1.-smoothstep(.016,.0275,lx))*smoothstep(.078,.09,z);
 c*=1.-.30*oval(vec2(lx-.0268,d),vec2(.0035,.0026));
 c*=1.-.20*oval(vec2(x,y-.0205),vec2(.016,.0036));
 c*=1.-.10*oval(vec2(x,y-.047),vec2(.0028,.0060));

 // Gülünce ve yaşla derinleşen çizgiler.
 float fold=x-(.0195+(.058-y)*.42);
 float foldLine=bell(fold,.0022)*smoothstep(.026,.038,y)*(1.-smoothstep(.052,.060,y));
 c*=1.-(.07+.10*age+.24*uJoy)*foldLine;
 relief-=foldLine*(.0002+.0004*age+.0003*uJoy);
 float brows=smoothstep(.126,.132,y)*(1.-smoothstep(.150,.156,y))*(1.-smoothstep(.030,.048,x))*front;
 float furrow=smoothstep(.2,1.,sin((y+.0016*sin(p.x*70.+uStructure.w*3.))*760.))*brows*smoothstep(.35,1.,age)*soft(vec3(p.x*60.,y*700.,2.));
 relief-=.00022*furrow;c*=1.-.05*furrow;
 float crow=smoothstep(.72,1.,sin(atan(y-.099,x-.040)*17.))*oval(vec2(x-.056,y-.099),vec2(.006,.010))*(age*.7+uJoy);
 c*=1.-.10*crow;

 // Sakal: tıraş gölgesinden gür sakala. Yanakta seyrek, çenede sık.
 float wob=(soft(p*330.)-.5)*.006+(soft(p*1100.)-.5)*.003*close;
 float jawLine=.019+.82*max(x-.019,0.)+.030*smoothstep(.051,.068,x);
 float line=jawLine+.009*sin(4.*uStructure.w)+.006*smoothstep(1.5,2.,uBeard)*smoothstep(.015,.046,x)+(.005+.006*uStructure.x)*smoothstep(.022,.051,x);
 float jawHair=(1.-smoothstep(line-.013,line+.004,y+wob))*smoothstep(.012,.040,z)*smoothstep(-.019,-.006,y);
 float lipHair=bell(y+wob*.35-(.0460-.24*x),.0050)*(1.-smoothstep(.021,.030,x))*(.62+.38*smoothstep(0.,.005,x));
 float soul=oval(vec2(x,y-.0205),vec2(.0075,.0050));
 // Bıyık ile çene arasındaki değişken genişlikte sakal köprüleri.
 float joinWidth=.0035+.0018*sin(7.*uStructure.w);
 float bridge=bell(x-.025+.20*(y-.026)+wob*.29,joinWidth)*smoothstep(.006,.018,y)*(1.-smoothstep(.034,.041,y))*front;
 float full=max(max(jawHair,bridge)*(1.-lip),max(lipHair*(1.-lip),soul));
 float goatee=max(lipHair*(1.-lip),max(soul,jawHair*(1.-smoothstep(.018,.034,x))*(1.-lip)));
 float mask=uBeard>2.5&&uBeard<3.5?goatee:full;
 if(uBeard>4.5)mask=max(lipHair*(1.-lip),jawHair*.23);
 else if(uBeard>3.5)mask=max(lipHair,full*(1.-smoothstep(.02,.052,y-.35*x)));
 float temple=smoothstep(.037,.068,x)*smoothstep(.016,.06,y)*(1.-smoothstep(.063,.102,y));
 mask=max(mask,temple*jawHair*.84);
 float cheekPlane=oval(vec2(x-.047,y-.075),vec2(.026,.012))*front;
 c*=1.+.095*cheekPlane-.12*oval(vec2(x-.044,y-.055),vec2(.024,.014))*front;
 relief+=.0011*cheekPlane;
 // Çenede aşağı, bıyıkta dışa, favoride daha dik uzayan kıllar.
 float flow=mix(.1,.56,(1.-smoothstep(.026,.066,x)))+.56*lipHair;
 float kil=soft(vec3((x+y*flow)*1650.,y*325.,z*780.));
 float clump=soft(vec3(p.x*310.,y*172.,z*210.));
 float whisker=smoothstep(.28,.76,kil+.32*(clump-.5));
 float amount=uBeard<.5?.10:uBeard<1.5?.34:uBeard<2.5?.93:uBeard<3.5?.85:uBeard>4.5?.97:.78;
 float grown=smoothstep(.5,.9,amount);
 float cov=mask*mix(amount,clamp(amount*(.58+.84*whisker),0.,1.),close);
 // Kısa sakalda kıl dibi deriden mavi-gri görünür.
 vec3 beardInk=mix(uSkin*vec3(.40,.42,.46)+uHair*.25,uHair*(.36+.28*kil)+uSkin*.016,grown);
 // Çene boyunca yönlenen kısa teller ve favoride kademeli geçiş.
 float strands=soft(vec3((x+y*flow*.71)*2060.,y*244.,z*490.));
 float stubble=close*grown*(strands-.5);
 cov=clamp(cov+mask*stubble*.36,0.,1.);
 beardInk*=.70+.46*clump+.45*stubble;
 beardInk+=vec3(.054,.047,.04)*smoothstep(.58,.91,strands)*grown*close;
 c=mix(c,beardInk,clamp(cov,0.,.97));
 relief+=mask*grown*whisker*.00065*close;
 relief+=(pore*.00008+(soft(p*820.)-.5)*.00009)*close*(1.-lip);
 return c;
}
`;

// Boyun ve baş farklı kemikleri izler. Kesişimde aynı baş koordinatından
// ten rengi ve normal üretmek, oyuncu döndüğünde aydınlatmanın kopmasını önler.
export function blendNeck(shader: string, area: string) {
  return (
    "uniform mat4 uViewToHead;\n" +
    shader.replace(
      "#include <normal_fragment_maps>",
      `
    #include <normal_fragment_maps>
    if(${area}){
      vec3 q=(uViewToHead*vec4(-vViewPosition,1.)).xyz;
      float join=smoothstep(-.075,-.036,q.y)*(1.-smoothstep(-.015,.021,q.y))
                  *(1.-smoothstep(.006,.048,q.z));
      vec3 radial=vec3(q.x,-.009,q.z+.021);
      vec3 neckNormal=normalize(transpose(mat3(uViewToHead))*radial);
      normal=normalize(mix(normal,neckNormal,join));
      float tone=.88-.20*smoothstep(-.052,.012,q.z);
      diffuseColor.rgb=mix(diffuseColor.rgb,uSkin*tone,join);
      roughnessFactor=mix(roughnessFactor,.72,join);
    }
  `,
    )
  );
}

/**
 * Tenin ışığı: ışık derinin altında yayılıp gölge sınırını kırmızı kanalda daha geniş geçer.
 * Her projektör için ayrı hesaplanır; yüz, ışığın geldiği yandan okunur.
 */
export const SKIN_LIGHT = THREE.ShaderChunk.lights_physical_pars_fragment.replace(
  "reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );",
  `if(softLight>0.){
    float facing=dot(geometryNormal,directLight.direction);
    vec3 spread=vec3(.34,.14,.09)*softLight;
    vec3 through=max((facing+spread)/(1.+spread),0.);
    irradiance=through*through*(1.+spread*.35)*directLight.color;
  }
  reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );`,
);

/** `distant`: aynı boya, kıl ve gözenek gürültüsü olmadan (uzakta zaten görünmez). */
export function faceMaterial(
  mesh: THREE.Mesh,
  profile: Record<string, THREE.IUniform>,
  distant = false,
) {
  mesh.updateMatrix();
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.55 });
  mat.customProgramCacheKey = () => (distant ? "match-face-far" : "match-face");
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, profile, { uRest: { value: mesh.matrix.clone() } });
    s.vertexShader =
      headVertex +
      s.vertexShader
        .replace(
          "#include <morphnormal_vertex>",
          `
     #include <morphnormal_vertex>
     // Mimik normali korunur, kafanın biçiminden gelen dönüş üstüne eklenir.
     objectNormal=normalize(objectNormal+shapedNormal(gl_VertexID)-normalize(normal));
   `,
        )
        .replace(
          "#include <morphtarget_vertex>",
          `
     #include <morphtarget_vertex>
     vRest=(uRest*vec4(position,1.)).xyz;
     vSurface=uv;
     transformed+=(shapedHead(gl_VertexID)-vRest)/uRest[0][0];
   `,
        );
    s.fragmentShader =
      (distant ? headFragment.replace("//BODY", "#define soft(p) .5") : headFragment) +
      s.fragmentShader
        .replace(
          "#include <roughnessmap_fragment>",
          `
      #include <roughnessmap_fragment>
      // Alın, burun ve elmacık yağlı; terledikçe parlar. Gözenek parlamayı böler, ten plastik
      // gibi düz ışımaz. Göz ve dudak ıslak.
      vec2 a=vec2(abs(vRest.x),vRest.y);
      float sheen=oval(a-vec2(.018,.138),vec2(.034,.016))+oval(a-vec2(.043,.082),vec2(.016,.009))+
                  oval(a-vec2(0.,.072),vec2(.009,.022))+.5*oval(a-vec2(0.,.006),vec2(.014,.008));
      float wet=clamp(sheen*(.55+.8*uEffort),0.,1.)*smoothstep(.032,.066,vRest.z);
      float damp=soft(vRest*620.),grain=soft(vRest*1900.);
      roughnessFactor=vSurface.x>.16?(vSurface.x>.5?.35:.10)
        :mix(.69,.42,wet*(.55+.65*damp))+.16*(grain-.5)-.20*lipMask;
      `,
        )
        .replace("#include <lights_physical_pars_fragment>", SKIN_LIGHT)
        .replace(
          "#include <lights_physical_fragment>",
          "#include <lights_physical_fragment>\nsoftLight=vSurface.x<.16?1.:0.;\nif(softLight>0.){float open=smoothstep(.25,.75,vSurface.y)*(1.-.95*seamShade);material.specularF90=.7*open;material.specularColor*=open;}\nif(vSurface.x>.5){float open=smoothstep(.2,.46,uTone.w);material.specularF90=.15*open;material.specularColor*=.35*open;}",
        )
        .replace(
          "#include <opaque_fragment>",
          `
      if(vSurface.x<.16){
        // Yüksek projektör yüzü alnın gölgesinde bırakır; aydınlık çimden dönen ışık onu doldurur.
        // Işığa karşı kulak ve burun kanadı içinden kızarır; kenarda ince tüyün ışığı.
        // Yayın kamerasında arkadan ışık alan yüzler için yumuşak gökyüzü dolgusu.
        float shade=1.-smoothstep(.03,.38,dot(outgoingLight,vec3(.27,.65,.08)));
        float facing=clamp(dot(normal,normalize(vViewPosition)),0.,1.);
        outgoingLight+=diffuseColor.rgb*shade*(.10+.22*facing)*vec3(.96,.99,1.);
        float thin=smoothstep(.074,.082,abs(vRest.x))*smoothstep(.05,.062,vRest.y);
        float graze=pow(1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.),4.);
        outgoingLight+=diffuseColor.rgb*(vec3(.106,.091,.078)+thin*vec3(.16,.035,.02)+graze*(1.-seamShade)*vec3(.16,.15,.15));
      }
      // Dişler dudağın gölgesinde gri kalmasın.
      if(vSurface.x>.5)outgoingLight=outgoingLight*1.15+diffuseColor.rgb*.16;
      #include <opaque_fragment>
      `,
        )
        .replace(
          "#include <color_fragment>",
          `
     #include <color_fragment>
     diffuseColor.rgb=portraitColor();
   `,
        );
    // Kabartma boyundan önce uygulanır ki ense ile gövdenin birleştiği yer düz kalsın.
    s.fragmentShader = blendNeck(s.fragmentShader, "vRest.y<.048 && vSurface.x<.16").replace(
      "#include <normal_fragment_maps>",
      "#include <normal_fragment_maps>\nif(vSurface.x<.16)normal=emboss(normal,-vViewPosition,relief,1.);",
    );
  };
  return mat;
}
