import { SHIRT_DROP } from "./bottoms";

// Ölçüler oyuncu modelinin bağlanma pozunda, metre cinsinden. Renk ve anatomi
// aynı koordinatları kullanır. Göz yuvası ile göz küresi birlikte yer değiştirir.
// Aynı kat izi hem silüeti hem de ışığın örgüdeki yönünü belirler.
export const fabric = /* glsl */ `
uniform vec2 uDrape;
float clothHeight(vec3 p){
 float x=abs(p.x),y=p.y;
 float waist=smoothstep(.98,1.026,y)*(1.-smoothstep(1.16,1.35,y));
 float rib=smoothstep(1.13,1.32,y)*(1.-smoothstep(1.34,1.43,y));
 float side=smoothstep(.038,.19,x);
 float bias=sin(13.*p.x+1.4*uDrape.x)+.45*sin(27.*p.x-1.2*uDrape.y);
 float hem=(y-1.)*84.+bias*2.3+uDrape.y;
 float flank=57.*y-30.*x+1.3*sin(19.*p.x+uDrape.x);
 float bunch=.0040*sin(hem)+.0016*sin(1.9*hem+.9)+.003*sin(flank);
 // Koşuda gergin omuzdan karşı kalçaya uzanan iki geniş kat.
 float pull=(p.x*uDrape.x)*44.+(y-1.2)*42.+uDrape.y;
 float diagonal=sin(pull)+.32*sin(2.*pull+.45);
 return (1.-smoothstep(.17,.24,x))*(waist*bunch+rib*side*.0075*sin(flank)
      +.0048*diagonal*max(waist,rib)*(.45+.55*side));
}
`;

export const anatomy = /* glsl */ `
${fabric}
uniform vec3 uShape;
uniform vec4 uFrame;
uniform float uNeck;
uniform vec4 uFeatures;
uniform int uWear;
${SHIRT_DROP}
// Uzun kol: kaslar kumaşın altında kalır.
vec3 garb(vec3 p,vec3 rest){
  float x=abs(rest.x);
  if(x>.33 && x<.712){
    vec2 c=vec2(1.432,mix(-.074,-.058,smoothstep(.5,.7,x)));
    vec2 d=vec2(p.y,p.z)-c;
    float len=max(.01,length(d));
    float want=mix(.064,.043,smoothstep(.36,.7,x))+.003*sin(60.*x+4.*sin(21.*x));
    p.yz=c+d/len*mix(len+.004,want,.75);
  }
  return p;
}
// Formanın göğüsten eteğe döküldüğü kalıp: dış yan, ön ve arka (merkez çizgisine göre).
vec3 drape(float y){
  float low=1.-smoothstep(.88,1.08,y);
  float high=smoothstep(1.14,1.34,y);
  float waist=1.-smoothstep(.0,.14,abs(y-1.15));
  return vec3(.174+.032*low+.019*high-.009*waist,
              .118+.007*low+.012*high-.006*waist,
              .114+.030*low+.018*high);
}
const float SPINE=-.022;
/** Gövde kumaşı ne kadar kalıba uyar: omuzda ve kolda hiç, belde ve etekte tam. */
float hang(vec3 rest){
  return (1.-smoothstep(.172,.214,abs(rest.x)))*(1.-smoothstep(1.27,1.42,rest.y))*step(.9,rest.y);
}
vec3 sculpt(vec3 p){
 vec3 rest=p;
 float x=abs(p.x),y=p.y;
 if(y>1.57){
   float front=smoothstep(.014,.07,p.z);
   float jaw=(1.-smoothstep(1.598,1.682,y))*smoothstep(1.57,1.594,y);
   p.x*=1.+(uShape.x+.045)*jaw;
   p.z+=.005*jaw*front;
   float nose=(1.-smoothstep(.009,.024,x))*smoothstep(1.635,1.65,y)*(1.-smoothstep(1.663,1.70,y))*front;
   p.z+=nose*uShape.y*.026;
   p.x*=1.+uFeatures.x*nose;
   float mid=smoothstep(1.658,1.684,y)*(1.-smoothstep(1.712,1.749,y))*smoothstep(.002,.021,x)*(1.-smoothstep(.05,.072,x));
   p.x+=sign(p.x)*uFeatures.y*mid*front;
   p.y+=uFeatures.z*(x-.033)*mid*front;
   p.z+=.0035*front*(1.-smoothstep(.0,.036,length(vec2(x-.044,y-1.666))));
   p.y-=uFeatures.w*jaw;
   // Dudaklara profil görünümünde hacim ver.
   p.z+=.002*front*(1.-smoothstep(.0,.013,abs(y-1.619)))*(1.-smoothstep(.01,.03,x));
   if(x>.069)p.x-=sign(p.x)*.006*smoothstep(.069,.091,x)*(1.-smoothstep(-.015,.018,p.z));
   return p;
 }
 if(x>.20 && y>1.32){
   float arm=smoothstep(.20,.28,x)*(1.-smoothstep(.54,.725,x));
   // Paket modelin kolu vücutçu kolu: futbolcununki ince ve uzundur.
   float muscle=uFrame.z*arm*(.75+.25*cos((x-.355)*26.))-.13*smoothstep(.24,.33,x)*(1.-smoothstep(.5,.66,x));
   // Ön kolun en geniş kesitini incelt, dirsekten bileğe doğru geçişi koru.
   float forearm=smoothstep(.415,.505,x)*(1.-smoothstep(.53,.675,x));
   muscle-=.21*forearm+.15*smoothstep(.36,.43,x)*(1.-smoothstep(.46,.56,x));
   float wrist=smoothstep(.55,.685,x)*(1.-smoothstep(.69,.735,x));
   // Deltoid ve dirsek arasında kolun en kalın yeri, bileğe doğru incelme.
   float biceps=smoothstep(.265,.345,x)*(1.-smoothstep(.35,.43,x));
   float triceps=smoothstep(.28,.36,x)*(1.-smoothstep(.365,.441,x));
   float delt=smoothstep(.14,.21,x)*(1.-smoothstep(.22,.32,x));
   muscle+=.19*biceps-.2*wrist+.09*forearm+.12*delt;
   p.y+=.009*delt*smoothstep(1.44,1.52,y);
   p.z-=.009*triceps*(1.-smoothstep(-.09,-.045,p.z));
   p.y+=.006*biceps*smoothstep(1.43,1.5,y);
   p.z+=.005*biceps;
   p.z+=.006*forearm-.005*smoothstep(.32,.4,x)*(1.-smoothstep(.4,.49,x));
   p.y+=(y-1.455)*muscle;
   p.z+=(p.z+.07)*muscle;
 }
 if(y<.9) return vec3(0.,.86,-.03); // Belden aşağısı ayrı yüzeyler: bottoms.ts.
 float taper=smoothstep(.95,1.38,y)*(1.-smoothstep(1.46,1.57,y));
 float trunk=(1.-smoothstep(.18,.28,x))*(1.-smoothstep(1.47,1.57,y));
 p.x+=p.x*trunk*(uFrame.x*taper+uFrame.y*(1.-taper))*1.1;
 p.z+=(p.z+.021)*trunk*(.05+uShape.z);
 // Omuz çizgisi boyundan kola doğru iner: düz ve şişkin omuz zırh gibi duruyordu.
 p.y-=.026*smoothstep(.1,.2,x)*(1.-smoothstep(.27,.35,x))*smoothstep(1.44,1.515,y);
 p.y+=.005*smoothstep(1.48,1.54,y)*smoothstep(.065,.104,x)*(1.-smoothstep(.108,.212,x));
 // Göğüs ve kanat sırtı: paket model süper kahraman kalıbında, futbolcu daha ince.
 float chest=(1.-smoothstep(.2,.26,x))*smoothstep(1.16,1.26,y)*(1.-smoothstep(1.40,1.47,y));
 float waist=smoothstep(.94,1.08,y)*(1.-smoothstep(1.1,1.28,y));
 p.x*=1.+.065*chest-.052*waist;
 float pec=1.-smoothstep(.02,.112,abs(x-.092));
 p.z+=chest*(.006+.016*pec)*smoothstep(.015,.088,p.z);
 p.z-=.009*chest*(1.-smoothstep(-.1,-.02,p.z));
 p.z-=max(p.z-.01,0.)*.085*chest;
 // Etek belin altına iner, kumaş kaburgadan kalçaya düz dökülür.
 p.y-=shirtDrop(y);
 float cloth=hang(rest);
 if(cloth>0.){
   vec3 mould=drape(p.y);
   // Kalıp vücut tipiyle değişir; etek şorttan dar olamaz.
   vec2 cut=vec2(.9*mix(uFrame.y,uFrame.x,smoothstep(1.05,1.36,p.y)),.8*uFrame.y+.5*uShape.z);
   cut=max(cut,vec2(-.1*smoothstep(.98,1.14,p.y)));
   mould*=vec3(1.+cut.x+.056*chest-.045*waist,1.+cut.y+.10*chest,1.+cut.y+.04*chest);
   // Kalın bacakta şort da genişler; etek onun dışında kalır.
   mould+=.09*max(uFrame.w,0.)*(1.-smoothstep(.9,1.1,p.y));
   vec2 q=vec2(p.x/mould.x,(p.z-SPINE)/(p.z>SPINE?mould.y:mould.z));
   float r=pow(pow(abs(q.x),2.3)+pow(abs(q.y),2.3),1./2.3);
   float fit=mix(1.,1./max(r,.2),cloth*(r<1.?.96:.6));
   float rib=smoothstep(1.12,1.32,y)*(1.-smoothstep(1.38,1.47,y));
   float waist=smoothstep(.98,1.075,y)*(1.-smoothstep(1.09,1.26,y));
   p.x*=fit*(1.+.042*rib-.035*waist);
   p.z+=.011*rib*smoothstep(.0,.062,p.z)*smoothstep(.004,.066,x);
   p.z=SPINE+(p.z-SPINE)*fit;
   vec2 radial=vec2(p.x,p.z-SPINE);
   p.xz+=radial/max(.045,length(radial))*.4*clothHeight(rest);
 }
 if(x>.19 && x<.352 && y>1.3){
   // Kol: şişkin omuz iner, kol ağzı bol kalır; kumaş dirseğe doğru açılır.
   vec2 a=vec2(p.y-1.446,p.z+.072);
   float slim=.27*smoothstep(.17,.24,x)*(1.-smoothstep(.27,.345,x));
   float sleeve=.021*smoothstep(.235,.345,x)+.0035*sin(70.*x+uDrape.x)*smoothstep(.25,.3,x);
   p.yz+=a*(-slim)+a/max(.03,length(a))*sleeve;
 }
 return uWear>0 ? garb(p,rest) : p;
}
`;

export const complexion = /* glsl */ `
uniform vec3 uDetail;
uniform float uBlink;
float grain(vec2 uv){
 vec3 p=fract(vec3(uv.xyx)*vec3(.1031,.103,.0973));
 p+=dot(p,p.yzx+33.33);
 return fract((p.x+p.y)*p.z);
}
float ovalShade(vec2 p,vec2 radius){
 vec2 uv=p/radius;
 return exp(-dot(uv,uv));
}
vec3 eyeColor(vec3 p) {
 vec2 q=vec2(p.x-sign(p.x)*.033,p.y-1.6976);
 float r=length(q);
 float radial=sin(37.*atan(q.y,q.x)+r*580.);
 vec3 iris=mix(uIris,vec3(.012,.009,.007),.68*smoothstep(.0048,.0063,r));
 iris*=1.+.2*radial;
 vec3 c=mix(vec3(.49,.46,.43),iris,disk(q,.00635));
 c=mix(c,vec3(.003),disk(q,.00305));
 c*=1.-.62*smoothstep(-.0009,.005,q.y);
 c+=vec3(.82)*disk(q-vec2(.0019,.0022),.00112);
 c+=vec3(.18)*disk(q+vec2(.0018,.0016),.00067);
 // Üst kapak göz küresi üzerinde aşağı kayar, alt kapak hafifçe yükselir.
 float curve=clamp(1.-q.x*q.x/.000225,0.,1.);
 float top=mix(.0055,-.002,uBlink)*curve;
 float lower=mix(-.0056,-.002,uBlink)*curve;
 float edge=max(q.y-top,lower-q.y);
 vec3 lid=uSkin*mix(.46,.78,smoothstep(0.,.002,edge));
 return mix(c,lid,smoothstep(-.0005,.0005,edge))*(1.-.62*band(q.y-top,.00078));
}
vec3 faceColor(vec3 p){
 float x=abs(p.x), y=p.y;
 vec3 c=uSkin*mix(.68,1.,smoothstep(1.52,1.61,y));
 if(y<1.577)return c;
 float detail=1.-smoothstep(.001,.004,fwidth(y));
 float pore=grain(floor(p.xy*1240.))-.5;
 float fuzz=grain(floor(vec2(x*895.+y*164.,y*372.)))-.5;
 float warm=ovalShade(vec2(x-.049,y-1.665),vec2(.025,.018));
 c*=mix(vec3(1.),vec3(.95,.74,.68),smoothstep(.073,.085,x)*smoothstep(1.626,1.658,y));
 if(p.z<.0)return c;
 c*=1.-.14*ovalShade(vec2(x-.048,y-1.647),vec2(.016,.010));
 c*=1.-.135*ovalShade(vec2(x-.023-.5*(1.642-y),y-1.636),vec2(.005,.016));
 c*=1.-.115*ovalShade(vec2(x-.013,y-1.685),vec2(.007,.021));
 c+=uSkin*.17*ovalShade(vec2(x-.038,y-1.674),vec2(.018,.007));
 c+=vec3(.045,.033,.026)*ovalShade(vec2(x,y-1.657),vec2(.006,.006));
 c+=uSkin*.08*ovalShade(vec2(x,y-1.74),vec2(.038,.015));
 c*=vec3(1.+.045*warm,1.-.14*warm,1.-.12*warm)*(1.+.095*pore*detail);
 // Kapak kıvrımları, göz altı gölgesi ve kaşın dışa doğru incelen ucu.
 vec2 eye=vec2(x-.033,y-1.697);
 c*=1.-.42*ovalShade(eye,vec2(.026,.015));
 float q=clamp(eye.x/.017,-1.,1.);
 float lid=.005*(1.-q*q);
 float fade=1.-smoothstep(.010,.018,abs(eye.x));
 c*=1.-fade*(.43*band(eye.y-lid,.0013)+.36*band(eye.y-lid-.0037,.001)+.24*band(eye.y+lid,.0008));
 c+=uSkin*.074*fade*band(eye.y+lid+.0021,.0015);
 float t=clamp((x-.011)/.048,0.,1.);
 float arc=1.7105+uDetail.x+.0075*sin(3.15*t)-.001*t;
 float browY=y-arc-.0014*fuzz*detail;
 float brow=band(browY,(.0033-.0025*t*t)*uDetail.y)*smoothstep(.009,.015,x)*(1.-smoothstep(.052,.062,x));
 c*=1.-.145*ovalShade(vec2(x-.033,y-arc),vec2(.023,.007));
 c=mix(c,uHair*(.48+detail*.37*fuzz),brow*.94);
 // Burun kanatları, dudak yayı ve çene altı gölgesi.
 c*=1.-.3*ovalShade(vec2(x-.014,y-1.652),vec2(.0025,.006));
 c*=1.-.87*ovalShade(vec2(x-.008,y-1.6465+.09*x),vec2(.004,.0019));
 c*=1.-.19*ovalShade(vec2(x,y-1.642),vec2(.014,.004));
 c*=1.-.12*ovalShade(vec2(x,y-1.634),vec2(.004,.007));
 float lipX=x/uDetail.z;
 c*=1.-.19*ovalShade(vec2(lipX-.023,y-1.617),vec2(.004,.0021));
 float line=y-1.619+.0014*smoothstep(.01,.024,lipX)-.00085*sin(220.*lipX);
 float width=(1.-smoothstep(.010,.028,lipX));
 float lips=band(line,(.0068+.001*sin(lipX*350.))*width)*width;
 c=mix(c,c*vec3(.88,.45,.47),lips);
 c*=1.-.71*band(line,.00095)*(1.-smoothstep(.019,.026,lipX));
 c+=.075*vec3(1.,.72,.63)*ovalShade(vec2(lipX,line+.003),vec2(.012,.0012));
 c*=1.-.25*ovalShade(vec2(lipX,line+.011),vec2(.017,.0035));
 c*=1.-.20*ovalShade(vec2(x,y-1.589),vec2(.033,.009))*smoothstep(.021,.058,p.z);
 if(uBeard>.5){
   float boundary=1.612+max(x-.020,0.)*.92+smoothstep(.054,.072,x)*.033;
   float hairY=y+.0022*(pore+fuzz)*detail;
   float jaw=(1.-smoothstep(boundary-.009,boundary+.003,hairY))*smoothstep(.0,.035,p.z)*smoothstep(1.576,1.594,y);
   float moustache=band(hairY-(1.633-.30*x),.004+.001*smoothstep(.003,.009,x))*(1.-smoothstep(.021,.03,x));
   float beard=uBeard>3.5?moustache:max(jaw,moustache);
   if(uBeard>2.5&&uBeard<3.5)beard*=1.-smoothstep(.022,.034,x);
   float fibres=clamp(.89+(.11*pore+.30*fuzz)*detail,0.,1.);
   c=mix(c,uHair*(.39+fibres*.38),beard*mix(.945,.45,1.-step(1.5,uBeard))*fibres);
 }
 return c;
}
`;
