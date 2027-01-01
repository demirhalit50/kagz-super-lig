export const bell = /* glsl */ `float bell(float d,float r){d/=r;return exp(-d*d);}`;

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
 // Üçgen kenarında türev sıfırlanabilir; bölünemeyen normal siyah nokta bırakıyordu.
 if(abs(det)<1e-13)return n;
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
 float corner=smoothstep(.019,.054,x);
 float brow=p.y-uCut.x-(.008+.004*sin(uComb.z*2.))*corner+.0024*sin(p.x*80.+uComb.z)+.0012*sin(x*190.+uComb.z);
 float temple=.034+.011*smoothstep(.080,.125,p.y)+.034*smoothstep(.132,.172,p.y)
              +.0055*bell(p.y-.112,.012)-.0055*bell(p.y-.093,.009)-p.z;
 float low=p.y-(.028+.044*smoothstep(-.058,-.012,p.z));
 // Alın ile şakak köşesi yuvarlak birleşir.
 float k=clamp(.5+.5*(brow-temple)/.020,0.,1.);
 return min(mix(temple,brow,k)+.020*k*(1.-k),low);
}
/** Yanlardaki kademeli kısaltma: 0 deri, 1 tam boy. Ensede sıfır daha aşağıda biter. */
float hairCover(vec3 p){
 return smoothstep(uCut.y,uCut.z,p.y+.020*(1.-smoothstep(-.065,.0,p.z)));
}
float hairLength(vec3 p){
 float edge=hairEdge(p);
 float top=smoothstep(.126,.164,p.y+.010*(1.-smoothstep(-.07,.0,p.z)));
 float len=mix(uComb.x*hairCover(p),uCut.w*(1.+uComb.w*smoothstep(.0,.08,p.z)),top);
 // Kulağın çevresinde saç kısalır; kulak saçın içinden parça parça çıkmasın.
 float ear=length((p.yz-vec2(.086,-.004))/vec2(.044,.030));
 len*=mix(1.,.12+.88*smoothstep(.80,1.25,ear),smoothstep(.050,.064,abs(p.x)));
 return len*smoothstep(-.001,.010,edge)*(1.-earArea(p));
}
`;
