import * as THREE from "three";
import type { ActionKind } from "./clip";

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
  const focus = (1 - joy) * Math.min(0.94, 0.09 + 0.35 * alert + 0.65 * effort);
  const jaw =
    0.019 +
    0.04 * breath +
    (0.12 + 0.12 * breath) * effort +
    0.11 * fatigue +
    0.14 * strain +
    joy * (0.36 + 0.135 * Math.sin(progress * 16));
  return {
    blink,
    widen: (1 - blink) * Math.max(0, 0.52 - 0.25 * effort - 0.16 * joy),
    squint: (1 - blink) * (0.05 * alert + 0.14 * effort + 0.12 * joy),
    focus,
    lift: joy * 0.72 + (1 - joy) * alert * (1 - effort) * 0.19,
    jaw: Math.min(0.86, jaw),
    smile: joy * 0.64,
    grin: joy * 0.29,
  };
}

// Ortak düşey kaydırma, sıkıştırılmış yüzün dinlenme koordinatlarını değiştirmez.
export const FACE_OFFSET_Y = -0.016;

/** Yüz oranlarının gölgelendiriciye giden kısmı (`face-look.ts`). */
export function faceUniforms() {
  return {
    /** Yüz uzunluğu, dudak dolgunluğu, kaş kemiği, yaş. */
    uFace: { value: new THREE.Vector4() },
    /** Çökük yanak, çene ucu genişliği, alın yüksekliği, kulak açıklığı. */
    uForm: { value: new THREE.Vector4() },
    /** Burun kanadı, çil, koyuluk, ağız açıklığı. */
    uTone: { value: new THREE.Vector4() },
  };
}

export function applyFace(uniforms: ReturnType<typeof faceUniforms>, look: FaceLook) {
  uniforms.uFace.value.set(look.faceLength, look.lipFull, look.browRidge, look.age);
  uniforms.uForm.value.set(look.gaunt, look.chinWidth, look.foreheadHeight, look.earOut);
  uniforms.uTone.value.set(look.nostrils, look.freckles, look.tone / 2, 0);
}

/** Bağlanma pozundaki başı oyuncunun oranlarına getirir; saç kabuğu da aynı işlevi kullanır. */
export const headShape = /* glsl */ `
uniform vec3 uShape;
uniform vec3 uDetail;
uniform vec4 uFeatures,uStructure,uFace,uForm,uTone;
float bell(float d,float r){d/=r;return exp(-d*d);}
// Göz küresi ve kapak aynı eğimi paylaşır.
vec3 shapeHead(vec3 p){
 float x=abs(p.x),y=p.y,side=sign(p.x);
 float front=smoothstep(.005,.061,p.z);
 float jaw=(1.-smoothstep(.018,.086,y))*smoothstep(-.026,.006,y);
 float ramus=(1.-smoothstep(.002,.070,y))*smoothstep(-.035,.006,y)*(1.-smoothstep(.032,.078,p.z));
 float cheek=bell(x-.047,.023)*bell(y-.077,.018)*front;
 float lower=1.-smoothstep(.058,.105,y);
 // Çene yukarıdan aşağı daralır; köşeli ve ince çene arasındaki fark burada.
 p.x*=1.+jaw*(.46*uShape.x-.035)+(.028*uStructure.x-.01)*ramus;
 p.x+=side*cheek*(.0012+.0028*uStructure.x);
 p.z+=cheek*(.0032+.0026*uStructure.x);
 float hollow=bell(x-.050,.019)*bell(y-.047,.021)*front;
 p.z-=hollow*(.004+.0036*uForm.x);
 p.x-=side*hollow*(.0018+.0026*uForm.x);
 // Alt yüzün boyu ve çene ucu.
 float low=(1.-smoothstep(.028,.098,y))*smoothstep(-.03,.004,y);
 p.y-=low*(.0035+.0052*uFace.x+.003*uStructure.z)*front;
 float chin=bell(y-.004,.013)*front;
 p.x+=side*chin*.0045*uForm.y*smoothstep(.004,.02,x)*(1.-smoothstep(.026,.044,x));
 p.z+=chin*bell(x,.021)*(.0035+.0022*uForm.y);
 p.y-=jaw*uFeatures.w*front;
 p.x+=.0018*uStructure.w*lower*front;
 // Alın geriye yatar, kafatasının tepesi oyuncuya göre yükselir.
 p.z-=front*smoothstep(.128,.19,y)*.0055;
 p.y+=smoothstep(.125,.2,y)*(.004+.0055*uForm.z);
 // Kaş kemiği: erkek yüzünde gözün üstüne gölge düşüren çıkıntı.
 p.z+=front*bell(y-.1135,.0085)*smoothstep(.002,.012,x)*(1.-smoothstep(.040,.058,x))*(.0032+.0024*uFace.z);
 float nose=(1.-smoothstep(.010,.024,x))*smoothstep(.045,.062,y)*(1.-smoothstep(.067,.111,y))*front;
 p.x*=1.+nose*uFeatures.x*.8;
 float wing=smoothstep(.006,.013,x)*(1.-smoothstep(.019,.027,x))*bell(y-.059,.0085)*front;
 p.x+=side*wing*(.0008+.0027*uTone.x);
 p.z+=nose*(uShape.y*.026+.004*uStructure.y*smoothstep(.069,.085,y));
 p.x+=.0015*nose*uStructure.w;
 p.y+=.0028*nose*uStructure.y;
 float orbital=smoothstep(.068,.084,y)*(1.-smoothstep(.116,.142,y))*smoothstep(.001,.015,x)*(1.-smoothstep(.05,.072,x))*front;
 p.x+=side*orbital*uFeatures.y;
 p.y+=orbital*uFeatures.z*(x-.031);
 p.y+=.0011*uStructure.w*side*orbital;
 float mouth=(1.-smoothstep(.012,.024,abs(y-.034)))*(1.-smoothstep(.027,.05,x))*front;
 p.x*=1.+mouth*(uDetail.z-1.);
 float lips=bell(y-.034,.0105)*(1.-smoothstep(.013,.028,x))*smoothstep(.07,.09,p.z);
 p.z+=lips*(.0008+.0042*uFace.y);
 p.y+=(y-.034)*lips*(.12+.42*uFace.y);
 // Kepçe duran kulağı başa yatır.
 float ear=max(x-.0735,0.)*smoothstep(.05,.062,y)*(1.-smoothstep(.118,.126,y));
 p.x-=side*ear*(.44-.36*uForm.w);
 // Yalnızca baş kemiğini izleyen ense ucunu hareketli boynun içine göm.
 float base=(1.-smoothstep(-.035,.009,y))*(1.-smoothstep(.010,.049,p.z));
 p.xz=mix(p.xz,vec2(0.,-.024),.56*base);
 p.y+=${FACE_OFFSET_Y};
 return p;
}
// Oranlar değişince ışık da değişsin: normal, biçimlenmiş yüzeyden yeniden hesaplanır.
vec3 shapeNormal(vec3 p,vec3 n){
 vec3 a=normalize(cross(n,abs(n.y)<.9?vec3(0.,1.,0.):vec3(1.,0.,0.)));
 vec3 b=cross(n,a);
 vec3 o=shapeHead(p);
 return normalize(cross(shapeHead(p+a*.0016)-o,shapeHead(p+b*.0016)-o));
}
`;

/** Yumuşak değer gürültüsü: gözenek, kıl ve saç tutamı aynı işlevden. */
export const softNoise = /* glsl */ `
float hash3(vec3 p){
 p=fract(p*vec3(.1031,.1030,.0973));
 p+=dot(p,p.yzx+33.33);
 return fract((p.x+p.y)*p.z);
}
float soft(vec3 p){
 vec3 i=floor(p),f=fract(p);
 f=f*f*(3.-2.*f);
 return mix(mix(mix(hash3(i),hash3(i+vec3(1,0,0)),f.x),mix(hash3(i+vec3(0,1,0)),hash3(i+vec3(1,1,0)),f.x),f.y),
            mix(mix(hash3(i+vec3(0,0,1)),hash3(i+vec3(1,0,1)),f.x),mix(hash3(i+vec3(0,1,1)),hash3(i+vec3(1,1,1)),f.x),f.y),f.z);
}
// Yükseklikten kabartma: komşu piksel farkıyla (ek doku yok).
vec3 emboss(vec3 n,vec3 view,float h,float amount){
 vec3 sx=dFdx(view),sy=dFdy(view);
 vec3 r1=cross(sy,n),r2=cross(n,sx);
 float det=dot(sx,r1);
 vec3 g=sign(det)*(dFdx(h)*r1+dFdy(h)*r2)*amount;
 return normalize(abs(det)*n-g);
}
`;

const headVertex = /* glsl */ `
${headShape}
uniform mat4 uRest;
varying vec3 vRest;
varying vec2 vSurface;
`;

const headFragment = /* glsl */ `
${softNoise}
${hairRegion}
varying vec3 vRest;
varying vec2 vSurface;
uniform vec3 uSkin,uHair,uIris,uDetail;
uniform vec2 uLook;
uniform float uBeard,uJoy,uEffort;
uniform vec4 uStructure,uFace,uForm,uTone;
float relief=0.;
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
 vec3 white=mix(vec3(.50,.465,.44),vec3(.40,.25,.22),smoothstep(.0075,.0135,abs(p.x-sign(p.x)*EYE.x)));
 vec3 iris=uIris*(.75+.7*rays)*mix(1.25,.7,smoothstep(-.004,.004,q.y));
 iris=mix(iris,uIris*.16,smoothstep(.0044,.0060,r));
 vec3 c=mix(iris,white,smoothstep(.0060-w*.5,.0063+w,r));
 c=mix(vec3(.004),c,smoothstep(.0024-w*.5,.0027+w*.5,r));
 // Kapak ve kirpiğin göz küresine düşen gölgesi.
 c*=1.-.72*smoothstep(-.0008,.0062,p.y-EYE.y);
 c*=1.-.35*smoothstep(-.0035,-.0075,p.y-EYE.y);
 return c+vec3(.62)*oval(q-vec2(.0017,.0019),vec2(.0008));
}
vec3 mouthInside(vec3 p){
 float x=abs(p.x),y=p.y;
 float tooth=abs(fract(p.x*118.)-.5);
 float edge=.0262+.002*tooth*tooth+.003*smoothstep(.01,.026,x);
 float row=smoothstep(edge-.0005,edge+.0005,y);
 vec3 enamel=vec3(.60,.555,.48)*(.78+.22*smoothstep(0.,.09,.5-tooth))*(1.-.72*smoothstep(.008,.024,x));
 // Üst dudağın gölgesi ve diş eti.
 enamel*=1.-.62*smoothstep(.031,.039,y);
 enamel=mix(enamel,vec3(.34,.12,.11),smoothstep(.0385,.041,y));
 vec3 inside=vec3(.022,.005,.005)+vec3(.20,.055,.05)*oval(vec2(x,y-.013),vec2(.015,.006));
 // Kapalı ağızda dudak arası karanlık kalır; açıldıkça dişler ışık alır.
 return mix(inside,enamel,row)*mix(.10,1.,smoothstep(.10,.42,uTone.w));
}
vec3 portraitColor(){
 vec3 p=vRest;
 float x=abs(p.x),y=p.y,z=p.z;
 float region=vSurface.x;
 if(region>.50)return mouthInside(p);
 if(region>.16)return cornea(p);
 float px=fwidth(y)+fwidth(x);
 float close=1.-smoothstep(.0011,.0034,px);
 float dark=uTone.z,age=uFace.w;
 float front=smoothstep(.01,.057,z);
 float pore=soft(p*1500.)-.5;
 float mottle=soft(p*260.)*.6+soft(p*95.+7.)*.6-.6;
 float ao=clamp(vSurface.y,.0,1.);
 // Kıvrımlarda koyulaşma: ışık tenin içinden geçtiği için kırmızı kanal daha geç söner.
 vec3 c=uSkin*pow(vec3(mix(.34,1.,ao)),vec3(.80,1.12,1.2));
 c*=1.+.07*mottle+.05*pore*close;
 // Kan rengi: yanak, burun ucu, kulak. Çene ve alın daha soluk.
 float cheek=oval(vec2(x-.044,y-.070),vec2(.021,.017))*front;
 float tip=oval(vec2(x,y-.063),vec2(.014,.011))*smoothstep(.09,.105,z);
 float earness=smoothstep(.0745,.080,x)*smoothstep(.05,.062,y)*(1.-smoothstep(.116,.126,y));
 float blood=(.55*cheek+.7*tip)*(1.+.8*uEffort)+.75*earness+.25*uEffort*front;
 c*=mix(vec3(1.),vec3(1.05,.84,.80),blood*(1.-.45*dark));
 c*=mix(vec3(1.),vec3(1.02,1.,.93),oval(vec2(x,y-.142),vec2(.05,.018))*front);
 // Kulağın içi.
 c*=1.-.42*earness*oval(vec2(y-.088,z-.004),vec2(.013,.008));
 c*=1.-uTone.y*.24*smoothstep(.60,.78,soft(p*520.+3.))*front*oval(vec2(x-.022,y-.078),vec2(.036,.018));

 // Saç dipleri: kazınmış yanda deriye karışır, tepede saçın altını koyultur.
 float edge=hairEdge(p)+.0035*(soft(p*vec3(420.,160.,420.))-.5);
 float cover=smoothstep(-.0012,.0045,edge)*(1.-earness)*hairCover(p);
 float roots=mix(.78,.55+.75*soft(p*1250.),close);
 float shaved=step(uCut.w,.0005);
 float density=clamp(cover*roots*1.25,0.,1.)*mix(1.,.34,shaved);
 c=mix(c,mix(uHair*.55+uSkin*.05,uSkin*vec3(.50,.52,.56),shaved*.6),density);
 relief+=cover*soft(p*900.)*.0002*close;

 if(z<.008)return c;
 vec2 eye=vec2(x-EYE.x,y-EYE.y);
 // Göz çukuru ve üst kapak kıvrımı.
 float ball=length((vec3(x,y,z)-EYE)/vec3(.0157,.0143,.0147));
 float lidZone=oval(eye-vec2(0.,.0055),vec2(.019,.0085));
 c*=mix(vec3(1.),vec3(.80,.70,.68),.62*oval(eye-vec2(-.006,.004),vec2(.021,.013)));
 float crease=eye.y-(.0092-.000024/.0000157*eye.x*eye.x*.02-.012*max(-eye.x,0.)*.3);
 c*=1.-.30*bell(crease,.0011)*(1.-smoothstep(.012,.018,abs(eye.x)));
 // Kirpik dibi: kapağın göz küresine değen kenarı.
 float rim=1.-smoothstep(1.045,1.115+.4*px/.0147*.3,ball);
 float upper=smoothstep(-.0012,.0022,eye.y);
 c=mix(c,mix(c*vec3(.85,.60,.56),vec3(.016,.011,.010),upper),rim*mix(.55,.9,upper));
 // Göz altı: yaşla belirginleşen torba ve morluk.
 float bag=eye.y+.0125+.00022/.0157*eye.x*0.-.09*eye.x*eye.x/.0157;
 c*=mix(vec3(1.),vec3(.84,.76,.80),(.30+.55*age)*oval(vec2(eye.x+.003,eye.y+.0105),vec2(.014,.0048)));
 relief-=.0005*(.3+.9*age)*bell(eye.y+.0165-.0035*(eye.x*eye.x)/.00025*.25,.0014)*(1.-smoothstep(.010,.017,abs(eye.x)));

 // Kaş: içte yukarı, dışa doğru yatan kıllar; kenarı seyrelir.
 float t=clamp((x-.009)/.046,0.,1.);
 float arch=.1155+uDetail.x+.0050*sin(2.9*t)-.0008*t+.001*uStructure.w*sign(p.x)-.0011*uFace.z;
 float lean=mix(1.3,.16,smoothstep(0.,.45,t));
 float hairU=(x-(y-arch)*(1./max(lean,.2))*.55);
 float strand=soft(vec3(hairU*1350.,(y-arch)*mix(150.,900.,smoothstep(.1,.6,t)),1.));
 float thick=(.0040-.0024*t*t)*uDetail.y*smoothstep(-.02,.16,t+.03);
 float body=1.-smoothstep(thick*.45,thick*1.18,abs(y-arch)+(strand-.5)*.0014*close);
 body*=smoothstep(.0085,.0135,x)*(1.-smoothstep(.048,.057,x));
 float hairs=mix(.80,.42+.75*smoothstep(.25,.72,strand),close);
 c=mix(c,mix(uHair*.62,uSkin*.10,.18),clamp(body*hairs,0.,.94));
 relief+=.0004*body*strand*close;

 // Burun: kanat kıvrımı, delik, uç altı.
 c*=1.-.30*oval(vec2(x-.0165-.0015*uTone.x,y-.0605),vec2(.0022,.0062));
 c=mix(c,uSkin*vec3(.10,.05,.045),.86*oval(vec2(x-.0072,y-.0535),vec2(.0042,.0021))*smoothstep(.088,.098,z));
 c*=1.-.24*oval(vec2(x,y-.0515),vec2(.013,.0036));
 c*=1.-.13*oval(vec2(x-.0125,y-.084),vec2(.005,.016));

 // Dudaklar: kenarı yumuşak, alt dudak daha dolgun ve ıslak.
 float lx=x/uDetail.z,u=clamp(lx/.0265,0.,1.);
 float seam=.0340+.0011*sin(u*6.)-.0004;
 float up=(.0064+.0010*sin(u*7.))*(1.-u*u);
 float down=.0084*(1.-u*u*u);
 float d=y-seam;
 float lip=smoothstep(-down-.0011,-down+.0010,d)*(1.-smoothstep(up-.0009,up+.0009,d))
          *smoothstep(.080,.092,z)*(1.-smoothstep(.0225,.0275,lx));
 vec3 rosy=uSkin*mix(vec3(.88,.60,.60),mix(vec3(.60,.52,.54),vec3(.92,.64,.62),smoothstep(.001,-.004,d)),dark);
 float lines=soft(vec3(p.x*1500.,y*160.,9.));
 c=mix(c,rosy*(.90+.16*lines*close),lip*.84);
 relief+=lip*.00030*lines*close;
 c*=1.-.62*stroke(d,.0007)*(1.-smoothstep(.016,.0275,lx))*smoothstep(.078,.09,z);
 c*=1.-.30*oval(vec2(lx-.0268,d),vec2(.0035,.0026));
 c*=1.-.20*oval(vec2(x,y-.0205),vec2(.016,.0036));
 c*=1.-.10*oval(vec2(x,y-.047),vec2(.0028,.0060));

 // Gülünce ve yaşla derinleşen çizgiler.
 float fold=x-(.0195+(.058-y)*.42);
 float foldLine=bell(fold,.0022)*smoothstep(.026,.038,y)*(1.-smoothstep(.052,.060,y));
 c*=1.-(.07+.10*age+.24*uJoy)*foldLine;
 relief-=foldLine*(.0002+.0006*age+.0012*uJoy);
 float brows=smoothstep(.126,.132,y)*(1.-smoothstep(.150,.156,y))*(1.-smoothstep(.030,.048,x))*front;
 float furrow=smoothstep(.62,1.,sin((y+.0011*sin(x*85.+uStructure.w*3.))*930.))*brows*age;
 relief-=.00035*furrow;c*=1.-.07*furrow;
 float crow=smoothstep(.72,1.,sin(atan(y-.099,x-.040)*17.))*oval(vec2(x-.056,y-.099),vec2(.006,.010))*(age*.7+uJoy);
 relief-=.0004*crow;c*=1.-.12*crow;

 // Sakal: tıraş gölgesinden gür sakala. Yanakta seyrek, çenede sık.
 float wob=(soft(p*330.)-.5)*.006+(soft(p*1100.)-.5)*.003*close;
 float line=.019+.82*max(x-.019,0.)+.030*smoothstep(.051,.068,x);
 float jawHair=(1.-smoothstep(line-.013,line+.004,y+wob))*smoothstep(.012,.040,z)*smoothstep(-.019,-.006,y);
 float lipHair=bell(y+wob*.35-(.0460-.24*x),.0050)*(1.-smoothstep(.021,.030,x))*(.62+.38*smoothstep(0.,.005,x));
 float soul=oval(vec2(x,y-.0205),vec2(.0075,.0050));
 float bare=smoothstep(.0105,.0125,abs(d)/(1.-.6*u*u))*1.;
 float full=max(jawHair*(1.-lip),max(lipHair*(1.-lip),soul));
 float goatee=max(lipHair*(1.-lip),max(soul,jawHair*(1.-smoothstep(.018,.034,x))*(1.-lip)));
 float mask=uBeard>2.5&&uBeard<3.5?goatee:full;
 float kil=soft(vec3((x*1.+y*.25)*1300.,y*420.,z*500.));
 float amount=uBeard<.5?.10:uBeard<1.5?.34:uBeard<2.5?.93:uBeard<3.5?.80:.62;
 float grown=smoothstep(.5,.9,amount);
 float cov=mask*mix(amount,clamp(amount*(.62+.75*kil),0.,1.),close);
 // Kısa sakalda kıl dibi deriden mavi-gri görünür.
 vec3 beardInk=mix(uSkin*vec3(.40,.42,.46)+uHair*.25,uHair*(.45+.45*kil),grown);
 c=mix(c,beardInk,clamp(cov,0.,.96));
 relief+=mask*grown*kil*.0007*close;
 relief+=pore*.00010*close*(1.-lip);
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
      float tone=.74-.21*smoothstep(-.052,.012,q.z);
      diffuseColor.rgb=mix(diffuseColor.rgb,uSkin*tone,join);
      roughnessFactor=mix(roughnessFactor,.72,join);
    }
  `,
    )
  );
}

export function faceMaterial(mesh: THREE.Mesh, profile: Record<string, THREE.IUniform>) {
  mesh.updateMatrix();
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.62 });
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, profile, { uRest: { value: mesh.matrix.clone() } });
    s.vertexShader =
      headVertex +
      s.vertexShader.replace(
        "#include <morphtarget_vertex>",
        `
     #include <morphtarget_vertex>
     vRest=(uRest*vec4(position,1.)).xyz;
     vSurface=uv;
     transformed+=(shapeHead(vRest)-vRest)/uRest[0][0];
   `,
      );
    s.fragmentShader =
      headFragment +
      s.fragmentShader
        .replace(
          "#include <roughnessmap_fragment>",
          `
      #include <roughnessmap_fragment>
      // Efor arttıkça alın, burun ve elmacık kemikleri ışığı daha çok yansıtır.
      vec2 a=vec2(abs(vRest.x),vRest.y);
      float sheen=oval(a-vec2(.025,.132),vec2(.042,.015))+
                  oval(a-vec2(.043,.079),vec2(.023,.009))+
                  oval(a-vec2(0.,.077),vec2(.012,.029));
      float wet=clamp(sheen*(.44+uEffort),0.,1.)*smoothstep(.032,.066,vRest.z);
      roughnessFactor=vSurface.x>.16?.38:mix(.61,.32,wet);
      `,
        )
        .replace(
          "#include <opaque_fragment>",
          `
      // Ciltte ortam ışığı ve kulak kenarındaki sıcak yansıma.
      if(vSurface.x<.16){
        float rim=pow(1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.),3.);
        float skin=smoothstep(.02,.05,vRest.y)*(1.-smoothstep(.125,.157,vRest.y));
        float ear=smoothstep(.065,.084,abs(vRest.x));
        outgoingLight+=diffuseColor.rgb*skin*(vec3(.105,.062,.045)+rim*vec3(.32,.26,.21));
        outgoingLight+=uSkin*vec3(.14,.032,.01)*ear*skin;
      }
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
    s.fragmentShader = blendNeck(s.fragmentShader, "vRest.y<.048 && vSurface.x<.16");
  };
  return mat;
}
