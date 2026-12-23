// Ortak düşey kaydırma, sıkıştırılmış yüzün dinlenme koordinatlarını değiştirmez.
export const FACE_OFFSET_Y = -0.016;

const bell = /* glsl */ `float bell(float d,float r){d/=r;return exp(-d*d);}`;

/** Bağlanma pozundaki başı oyuncunun oranlarına getirir; saç kabuğu da aynı işlevi kullanır. */
export const headShape = /* glsl */ `
uniform vec3 uShape;
uniform vec3 uDetail;
uniform vec4 uFeatures,uStructure,uFace,uForm,uTone;
${bell}
// Göz küresi ve kapak aynı eğimi paylaşır.
vec3 shapeHead(vec3 p){
 float x=abs(p.x),y=p.y,side=sign(p.x);
 float front=smoothstep(.005,.061,p.z);
 float jaw=(1.-smoothstep(.018,.086,y))*smoothstep(-.026,.006,y);
 float ramus=(1.-smoothstep(.002,.070,y))*smoothstep(-.035,.006,y)*(1.-smoothstep(.032,.078,p.z));
 float cheek=bell(x-.047,.023)*bell(y-.077,.018)*front;
 float lower=1.-smoothstep(.058,.105,y);
 // Çene yukarıdan aşağı daralır; köşeli ve ince çene arasındaki fark burada.
 p.x*=1.+jaw*(.62*uShape.x-.045)+(.028*uStructure.x-.01)*ramus;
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
 p.y+=orbital*(uFeatures.z+.075)*(x-.031);
 p.y+=.0011*uStructure.w*side*orbital;
 float mouth=(1.-smoothstep(.012,.024,abs(y-.034)))*(1.-smoothstep(.027,.05,x))*front;
 p.x*=1.+mouth*(uDetail.z-1.);
 // Ağın dudak köşeleri aşağı bakar; dinlenen yüz küskün durmasın.
 p.y+=mouth*.0026*smoothstep(.009,.026,x);
 float lips=bell(y-.034,.0105)*(1.-smoothstep(.013,.028,x))*smoothstep(.07,.09,p.z);
 p.z+=lips*(.0008+.0042*uFace.y);
 // Dudak birleşimi yerinde kalır, dolgunluk yalnızca dış kenara gider.
 p.y+=sign(y-.034)*max(abs(y-.034)-.0045,0.)*lips*(.10+.62*uFace.y);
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
${bell}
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

/**
 * Saçın nerede ve ne kadar uzun olduğu. Kafa derisindeki kıl dibi boyası ile saç kabuğu
 * aynı işlevi okur; saç çizgisi ikisinde de aynı yerdedir.
 * `uCut`: alın çizgisi, sıfırın başı, sıfırın sonu, tepe boyu. `uComb`: yan boy, doku türü,
 * tohum, öndeki fazlalık. `uSweep`: tarama yönü ve gücü.
 */
export const hairRegion = /* glsl */ `
uniform vec4 uCut,uComb;
uniform vec3 uSweep;
float earArea(vec3 p){
 return smoothstep(.0745,.0785,abs(p.x))*smoothstep(.048,.058,p.y)*(1.-smoothstep(.115,.124,p.y));
}
// Pozitif değer saçlı derinin içi (metre).
float hairEdge(vec3 p){
 float x=abs(p.x);
 // Alnın ortası biraz önde, şakak köşeleri geride.
 float brow=p.y-uCut.x-.007*smoothstep(.014,.044,x)+.0012*sin(x*190.+uComb.z);
 float temple=.034+.011*smoothstep(.080,.125,p.y)+.034*smoothstep(.132,.172,p.y)
              +.0055*bell(p.y-.112,.012)-.0055*bell(p.y-.093,.009)-p.z;
 float low=p.y-(.028+.044*smoothstep(-.058,-.012,p.z));
 // Alın ile şakak köşesi yuvarlak birleşir.
 float k=clamp(.5+.5*(brow-temple)/.020,0.,1.);
 return min(mix(temple,brow,k)+.020*k*(1.-k),low);
}
/** Yanlardaki kademeli kısaltma: 0 deri, 1 tam boy. Ensede sıfır daha aşağıda biter. */
float hairCover(vec3 p){
 return smoothstep(uCut.y,uCut.z,p.y+.020*smoothstep(.0,-.065,p.z));
}
float hairLength(vec3 p){
 float edge=hairEdge(p);
 float top=smoothstep(.126,.164,p.y+.010*smoothstep(.0,-.07,p.z));
 float len=mix(uComb.x*hairCover(p),uCut.w*(1.+uComb.w*smoothstep(.0,.08,p.z)),top);
 return len*smoothstep(-.001,.010,edge)*(1.-earArea(p));
}
`;
