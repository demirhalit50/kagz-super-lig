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

const headVertex = /* glsl */ `
uniform vec3 uShape;
uniform vec3 uDetail;
uniform vec4 uFeatures,uStructure;
uniform mat4 uRest;
varying vec3 vRest;
varying vec2 vSurface;
// Bağlanma pozundaki anatomik işaretler. Göz küresi ve kapak aynı eğimi paylaşır.
vec3 shapeHead(vec3 p){
 float x=abs(p.x),y=p.y;
 float front=smoothstep(.005,.061,p.z);
 float jaw=(1.-smoothstep(.018,.086,y))*smoothstep(-.026,.006,y);
 float ramus=(1.-smoothstep(.002,.070,y))*smoothstep(-.035,.006,y)*(1.-smoothstep(.032,.078,p.z));
 // Elmacık kemikleri, çene köşesi, burun köprüsü ve orta yüz her oyuncuda farklı.
 float cheek=exp(-dot(vec2((x-.047)/.023,(y-.077)/.018),vec2((x-.047)/.023,(y-.077)/.018)))*front;
 float lower=1.-smoothstep(.058,.105,y);
 p.x*=1.+jaw*(.86*uShape.x+.045)+(.11-.08*uStructure.x)*ramus;
 p.x+=sign(p.x)*cheek*(.002+.003*uStructure.x);
 p.y-=.005*uStructure.z*lower*front;
 p.z+=cheek*(.003+.003*uStructure.x);
 float hollow=length(vec2((x-.050)/.022,(y-.046)/.021));
 p.z-=front*(.004+.002*uStructure.x)*exp(-hollow*hollow);
 p.z+=.003*front*(1.-smoothstep(.008,.022,y));
 p.y+=.005*front*smoothstep(.017,.051,x)*(1.-smoothstep(.002,.038,y));
 p.x+=.0018*uStructure.w*lower*front;
 p.y-=jaw*uFeatures.w*front;
 p.z+=jaw*front*.002;
 float nose=(1.-smoothstep(.010,.024,x))*smoothstep(.045,.062,y)*(1.-smoothstep(.067,.111,y))*front;
 p.x*=1.+nose*uFeatures.x;
 p.z+=nose*(uShape.y*.031+.004*uStructure.y*smoothstep(.069,.085,y));
 p.x+=.0015*nose*uStructure.w;
 p.y+=.0028*nose*uStructure.y;
 float orbital=smoothstep(.068,.084,y)*(1.-smoothstep(.116,.142,y))*smoothstep(.001,.015,x)*(1.-smoothstep(.05,.072,x))*front;
 p.x+=sign(p.x)*orbital*uFeatures.y;
 p.y+=orbital*uFeatures.z*(x-.031);
 p.y+=.0011*uStructure.w*sign(p.x)*orbital;
 p.z+=.0035*orbital*smoothstep(.102,.116,y);
 float mouth=(1.-smoothstep(.012,.024,abs(y-.034)))*(1.-smoothstep(.027,.05,x))*front;
 p.x*=1.+mouth*(uDetail.z-1.);
 // Yalnızca baş kemiğini izleyen ense ucunu hareketli boynun içine göm.
 float base=(1.-smoothstep(-.035,.009,y))*(1.-smoothstep(.010,.049,p.z));
 p.xz=mix(p.xz,vec2(0.,-.024),.56*base);
 p.y+=${FACE_OFFSET_Y};
 return p;
}
`;

const headFragment = /* glsl */ `
varying vec3 vRest;
varying vec2 vSurface;
uniform vec3 uSkin,uHair,uIris,uDetail;
uniform vec2 uLook;
uniform float uBeard,uStyle,uJoy,uEffort;
uniform vec4 uStructure;
float noiseAt(vec2 p){
 vec3 a=fract(p.xyx*vec3(.1031,.103,.0973));
 a+=dot(a,a.yzx+33.33);
 return fract((a.x+a.y)*a.z);
}
float oval(vec2 p,vec2 radius){
 vec2 q=p/radius;return exp(-dot(q,q));
}
float stroke(float d,float r){
 float w=max(.00018,.55*fwidth(d));
 return 1.-smoothstep(r-w,r+w,abs(d));
}
vec3 cornea(vec3 p){
 vec2 q=p.xy-vec2(sign(p.x)*.0308,.1000)-uLook;
 float r=length(q);
 float rays=sin(43.*atan(q.y,q.x)+r*460.);
 vec3 iris=uIris*(1.+.21*rays)*mix(1.18,.20,smoothstep(.0047,.0065,r));
 vec3 c=mix(iris,vec3(.39,.34,.31),smoothstep(.0066,.0073,r));
 c=mix(vec3(.003),c,smoothstep(.0026,.0033,r));
 c*=.96-.68*smoothstep(.097,.105,p.y);
 return c+vec3(1.65)*oval(q-vec2(.0018,.0015),vec2(.0011))+.27*oval(q+vec2(.002,.002),vec2(.0007));
}
vec3 portraitColor(){
 vec3 p=vRest;
 float x=abs(p.x),y=p.y,z=p.z;
 float region=vSurface.x;
 if(region>.50){
   float tooth=abs(fract(p.x*122.)-.5);
   float edge=.025+.002*tooth*tooth+.004*smoothstep(.01,.028,x);
   float row=smoothstep(edge-.00034,edge+.00034,y)*(1.-smoothstep(.041,.046,y));
   vec3 enamel=vec3(.84,.78,.72)*(.66+.34*smoothstep(.0,.105,.5-tooth))*(1.-.58*smoothstep(.009,.027,x));
   vec3 inside=vec3(.035,.005,.006)+vec3(.18,.035,.032)*oval(vec2(x,y-.014),vec2(.014,.005));
   return mix(inside,enamel,row);
 }
 if(region>.16)return cornea(p);
 float close=1.-smoothstep(.0008,.0028,fwidth(y));
 float grain=noiseAt(floor(p.xy*1480.))-.5;
 float fibre=noiseAt(floor(vec2(x*1170.+y*220.,y*416.)))-.5;
 float ao=clamp(vSurface.y,.08,1.);
 vec3 c=uSkin*mix(vec3(.18,.074,.059),vec3(1.),ao)*(.61+.39*smoothstep(-.02,.031,y));
 c*=1.+.085*grain*close;
 float cheek=oval(vec2(x-.046,y-.074),vec2(.024,.018));
 float front=smoothstep(.01,.057,z);
 // Koşuda yanaklarda renk ve kaş altında yumuşak gölge.
 c*=mix(vec3(1.),vec3(1.16,.91,.86),uEffort*front*cheek);
 c*=1.-.15*front*oval(vec2(x-.03,y-.095),vec2(.024,.009));
 float temple=smoothstep(.056,.080,x);
 float hollow=oval(vec2(x-.051,y-.046),vec2(.016,.019));
 c*=1.-.20*hollow*front-.12*temple;
 c*=mix(vec3(1.),vec3(1.13,.77,.69),cheek*(.7+.6*uEffort)+.3*temple);
 c*=1.+.11*oval(vec2(x-.043,y-.081),vec2(.023,.007));
 c*=1.-.14*oval(vec2(x-.041,y-.020),vec2(.025,.008));
 // Saç çizgisini alnın önünde net tut, ensede ve şakaklarda kademeli kısalt.
 if(uStyle<5.5){
  float side=1.-smoothstep(.029,.067,z);
  float high=.145+.005*cos(x*60.)+.002*uStructure.y;
  float fadeLine=.066+.049*smoothstep(-.08,.005,z)+.012*uStructure.w;
  float h=mix(high,fadeLine,side);
  float local=y+.0022*grain*close+.001*sin(230.*p.x);
  float fade=smoothstep(h-.015,h+.018,local+.008*fibre*close);
  float rim=smoothstep(high-.001,high+.002,local);
  float coverage=mix(rim,fade,side);
  float ear=smoothstep(.069,.075,x)*(1.-smoothstep(.098,.126,y));
  float buzz=uStyle<.5?.86:1.;
  vec3 hair=uHair*(.76+.68*grain*close);
  c=mix(c,hair,coverage*(1.-ear)*buzz);
 }else{
  // Çok kısa tıraşta kafa derisinde kalan saç gölgesi.
  float h=mix(.093,.164,smoothstep(-.085,.070,z))+.009*cos(80.*x);
  c*=1.-smoothstep(h-.016,h+.009,y)*(.15+.12*grain*close);

 }
 if(z<.008)return c;
 // Göz çukuru, kapak kenarı ve ince kaş kılları.
 vec2 eye=vec2(x-.031,y-.1006);
 float socket=oval(eye,vec2(.023,.014));
 c*=1.-.36*socket;
 float t=clamp((x-.010)/.047,0.,1.);
 float arch=.114+uDetail.x+.0045*sin(3.3*t)+.0015*t+.001*uStructure.w*sign(p.x);
 arch+=.002*uStructure.x*t;
 float edge=y-arch+.0014*fibre*close;
 float brow=stroke(edge,(.0039-.0028*t*t)*uDetail.y)*smoothstep(.008,.017,x)*(1.-smoothstep(.052,.061,x));
 c*=1.-.19*oval(vec2(x-.033,y-arch),vec2(.023,.008));
 c=mix(c,uHair*(.54+.38*fibre*close),(.86+.19*fibre*close)*brow);
 c*=1.-.27*oval(vec2(x-.022,y-.11),vec2(.019,.006));
 c*=1.-.16*oval(vec2(x-.012,y-.081),vec2(.006,.015));
 c*=1.-.36*oval(vec2(x-.010,y-.060),vec2(.004,.0017));
 c*=1.-.23*oval(vec2(x-.03,y-.091),vec2(.018,.0023));
 c*=1.-.45*oval(vec2(x-.03,y-.106),vec2(.016,.0018));
 c*=1.-.27*oval(vec2(x-.012,y-.061),vec2(.004,.0028));
 // Dudak rengi dinlenme pozunda sabit. Açılışta ağız içi ve dişler ayrı yüzeyler.
 float u=clamp(x/.027,0.,1.);
 float seam=.034+.001*sin(u*6.);
 float lip=stroke(y-seam,(.0073+.0014*sin(u*7.))*(1.-u*u))*smoothstep(.083,.097,z)*(1.-smoothstep(.022,.027,x));
 c=mix(c,c*vec3(.89,.41,.42),lip*.86);
 c*=1.-.26*stroke(y-seam,.00082)*(1.-smoothstep(.012,.026,x));
 if(y>.022 && y<.045 && x<.021 && z<.080)c*=.18;
 float crease=x-(.017+(.059-y)*.49);
 c*=1.-(.09+uJoy*.18)*oval(vec2(crease,y-.044),vec2(.003,.017));
 // Elmacık altında kirli sakal, çene ve favorilerde daha yoğun kıl yönleri.
 float stubble=clamp(.69+(.41*grain+.53*fibre)*close,0.,1.);
 float fuzz=y+.0025*(fibre+grain)*close;
 float line=.019+.80*max(x-.018,0.)+.033*smoothstep(.051,.068,x);
 float jaw=(1.-smoothstep(line-.014,line+.004,fuzz))*smoothstep(.009,.040,z)*smoothstep(-.017,-.004,y);
 float stache=stroke(fuzz-(.048-.21*x),.004)*(1.-smoothstep(.018,.030,x))*(.48+.52*smoothstep(0.,.006,x));
 float chinHair=oval(vec2(x,y-.022),vec2(.007,.005));
 float beard=max(jaw,max(stache,chinHair));
 if(uBeard>2.5)beard*=1.-.72*smoothstep(.019,.035,x);
 if(uBeard>3.5)beard=max(beard*.83,jaw*.59);
 float strength=uBeard<.5?.13:uBeard<1.5?.52:uBeard>3.5?.92:1.;
 vec3 hair=uHair*(.29+.36*stubble);
 float density=mix(stubble,.96,(uBeard>1.5&&uBeard<2.5)?.61:.0);
 c=mix(c,hair,beard*strength*density);
 // Alt dudak ve burun altına hafif temas gölgesi.
 c*=1.-.18*oval(vec2(x,y-.023),vec2(.018,.004));
 c*=1.-.17*oval(vec2(x,y-.057),vec2(.015,.003));
 c+=.06*uSkin*oval(vec2(x-.007,y-.030),vec2(.011,.0018));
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
