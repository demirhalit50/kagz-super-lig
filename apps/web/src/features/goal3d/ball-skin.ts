import * as THREE from "three";
import { ATMOSPHERE } from "./daylight";

/**
 * Maç topunun yüzeyi: küpün altı yüzü gibi altı büyük panel, S biçiminde kıvrılan dikişler, her
 * dikişin bir yanında incelen renkli şerit. Özgün desendir, marka taşımaz. Desen dokudan değil
 * topun kendi yönünden hesaplanır: yakında dikiş ve pütür keskin, uzakta kendiliğinden yumuşar.
 */
const SKIN = `
varying vec3 vBall;
uniform float uSpin;
uniform float uBallWet;
const float EDGE=.57735;
float hash(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float noise(vec3 x){
  vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);
  return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
    mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z);
}
// En yakın dikişe işaretli uzaklık, dikiş boyunca yer (-1..1) ve dikişin ekseni.
vec3 seamAt(vec3 p,out vec3 across){
  vec3 a=abs(p),s=vec3(p.x<0.?-1.:1.,p.y<0.?-1.:1.,p.z<0.?-1.:1.);
  vec3 c1,c2;float axis;
  float m=max(a.x,max(a.y,a.z)),l=min(a.x,min(a.y,a.z));
  if(a.x==m)c1=vec3(s.x,0,0);else if(a.y==m)c1=vec3(0,s.y,0);else c1=vec3(0,0,s.z);
  if(a.x==l){axis=0.;}else if(a.y==l){axis=1.;}else axis=2.;
  c2=vec3(s.x,s.y,s.z)*(1.-abs(c1));
  if(axis==0.)c2.x=0.;else if(axis==1.)c2.y=0.;else c2.z=0.;
  vec3 along=cross(c1,c2);
  float t=clamp(dot(p,along)/EDGE,-1.,1.);
  across=c1-c2;
  float d=(dot(p,across)-.27*sin(3.14159*t))*.7071;
  // Kıvrımın taştığı yer komşu panelindir: onun gözünden ölç.
  if(d<0.){across=-across;return vec3(-d,-t,axis);}
  return vec3(d,t,axis);
}
`;

const PAINT = `
{
  vec3 p=normalize(vBall),across;
  vec3 seam=seamAt(p,across);
  float px=max(length(fwidth(vBall)),.0008);
  float taper=1.-seam.y*seam.y;
  // Kıvrımın bir yanında kalın şerit, içinde ince parlak çizgi.
  float band=taper*(.018+.32*(1.-smoothstep(-.4,.62,seam.y)));
  float d=seam.x;
  // Şeridin ekrandaki eğimini izle. Uzakta ince renklerin titreşmesini önle.
  float aa=clamp(.65*fwidth(d-band),px*.38,px);
  aa=mix(aa,px,smoothstep(.04,.13,px));
  float inside=1.-smoothstep(band-aa,band+aa,d);
  float line=smoothstep(-aa,aa,d-band-.028)*(1.-smoothstep(-aa,aa,d-band-.028-.034*taper));
  vec3 navy=vec3(.012,.030,.105);
  vec3 tone=seam.z<.5?navy:seam.z<1.5?vec3(.80,.045,.055):vec3(.0,.30,.46);
  vec3 trim=seam.z<.5?vec3(.0,.56,.66):seam.z<1.5?navy:vec3(.95,.52,.03);
  vec3 skin=vec3(.90,.92,.94);
  skin=mix(skin,tone,inside);
  skin=mix(skin,trim,line);
  float groove=1.-smoothstep(.007,.016+px,d);
  skin*=1.-.62*groove*(1.-smoothstep(.02,.12,px));
  // Küçük görüntüde hızlı dönen dar şeritler titreşmesin.
  // Yakında panel renklerini koru, uzakta beyaz yüzeyi belirginleştir.
  float distant=smoothstep(.14,.48,px);
  skin=mix(skin,vec3(.88,.91,.95),mix(.17,.38,distant)*uSpin+.20*distant);
  diffuseColor.rgb=skin;
}
`;

const RELIEF = `
{
  vec3 p=normalize(vBall),across;
  float px=length(fwidth(vBall));
  float near=1.-smoothstep(.006,.035,px);
  if(near>0.){
    vec3 seam=seamAt(p,across);
    // Dikişte panel kenarı içe kıvrılır; yüzeyde küçük pütür var.
    vec3 dir=normalize(across-p*dot(across,p));
    float e=(seam.x+.004)/.024;
    vec3 bend=dir*(-1.15)*e*exp(-e*e)*step(abs(e),3.);
    vec3 q=p*46.;float n=noise(q);
    vec3 grain=vec3(noise(q+vec3(.35,0,0))-n,noise(q+vec3(0,.35,0))-n,noise(q+vec3(0,0,.35))-n);
    float drop=smoothstep(.66,.74,noise(p*21.+4.))*uBallWet;
    vec3 o=normalize(p+near*(1.-uSpin)*(-bend-grain*mix(.42,1.1,drop)));
    normal=normalize(ballNormal*o);
  }
}
`;

export function ballSkin() {
  const spin = { value: 0 };
  // Ezilme: topun kendi ekseninde yön × pay. Artı değer o yönde kısaltır, yanlara şişirir.
  const press = { value: new THREE.Vector3() };
  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.36,
    emissive: 0x303640,
    envMapIntensity: 0.9,
  });
  material.customProgramCacheKey = () => "ball-skin";
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSpin = spin;
    shader.uniforms.uPress = press;
    shader.uniforms.uBallWet = ATMOSPHERE.wet;
    shader.vertexShader = shader.vertexShader
      .replace("void main() {", "varying vec3 vBall;\nuniform vec3 uPress;\nvoid main() {")
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vBall=normalize(position);
        float press=length(uPress);
        if(press>.001){
          vec3 way=uPress/press;
          float lie=dot(transformed,way);
          transformed=(transformed-way*lie)*(1.+press*.42)+way*(lie*(1.-press)-length(position)*press);
        }`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("void main() {", SKIN + "uniform mat3 normalMatrix;\nvoid main() {")
      .replace("#include <color_fragment>", PAINT)
      .replace(
        "#include <roughnessmap_fragment>",
        "float roughnessFactor=mix(roughness,.24,uBallWet);",
      )
      .replace("#include <normal_fragment_maps>", RELIEF.replace("ballNormal", "normalMatrix"))
      .replace(
        "#include <opaque_fragment>",
        `// Çime bakan alt yarım küre daha az dolgu alır. Uzakta top beyaz kalır.
        float vertical=(vec4(normal,0.)*viewMatrix).y;
        float nearby=1.-smoothstep(.18,.48,length(fwidth(vBall)));
        outgoingLight*=mix(1.,mix(.52,1.08,smoothstep(-.85,.65,vertical)),nearby);
        #include <opaque_fragment>`,
      );
  };
  return { material, spin, press };
}
