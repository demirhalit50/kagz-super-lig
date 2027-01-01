import * as THREE from "three";
import { DEBRIS_SECONDS, type Impact } from "./ball-impacts";
import { ATMOSPHERE } from "./daylight";

/**
 * Topun çevresindeki ağırlık işaretleri: altındaki temas gölgesi ve yere düşen gölgesi, hızlıyken
 * arkasındaki hareket bulanıklığı, çime çarpınca kalkan yaprak ya da su damlaları. Üç küçük çizim;
 * hepsi o anki saatten hesaplanır, geçmişe bakmaz.
 */
const PIECES = 14;
const IMPACTS = 2;
/** Yayın kamerasının açık kaldığı süre (maç sn) ve izin en uzun boyu (m). */
const SHUTTER = 0.021;
const LONGEST = 0.95;

function shadowMesh() {
  // İki kare: topun tam altındaki koyu temas, ışığın yana düşürdüğü yumuşak gölge.
  const corners = [-1, -1, 1, -1, 1, 1, -1, 1];
  const spots: number[] = [];
  for (const layer of [0, 1])
    for (let i = 0; i < 4; i++) spots.push(corners[i * 2]!, layer, corners[i * 2 + 1]!);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(spots, 3));
  geometry.setIndex([0, 2, 1, 0, 3, 2, 4, 6, 5, 4, 7, 6]);
  const uniforms = { uGround: { value: new THREE.Vector3() }, uSize: { value: 1 } };
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      vertexShader: `
        uniform vec3 uGround;uniform float uSize;
        varying vec2 vAt;varying float vDark;
        void main(){
          float h=uGround.y;
          bool castShadow=position.y>.5;
          float r=castShadow?(.225+.077*h)*uSize:(.181+.33*h)*uSize;
          vec2 off=castShadow?vec2(.97,-.67)*h:vec2(0.);
          vDark=castShadow?.84/(1.+.31*h):.94*exp(-h*8.);
          vAt=position.xz;
          vec3 w=vec3(uGround.x+off.x+position.x*r,castShadow?.013:.015,uGround.z+off.y+position.z*r);
          gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);
        }`,
      fragmentShader: `
        varying vec2 vAt;varying float vDark;
        void main(){
          float d=dot(vAt,vAt);
          if(d>1.)discard;
          float a=(1.-d);
          gl_FragColor=vec4(.0,.012,.006,vDark*a*a);
        }`,
    }),
  );
  mesh.frustumCulled = false;
  return { mesh, uniforms };
}

function streakMesh() {
  const geometry = new THREE.BufferGeometry();
  // x: topa göre geriye yol (0–1), y: iki kenar.
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute([0, -1, 0, 0, 1, 0, 1, -1, 0, 1, 1, 0], 3),
  );
  geometry.setIndex([0, 1, 2, 2, 1, 3]);
  const uniforms = {
    uHead: { value: new THREE.Vector3() },
    uTrail: { value: new THREE.Vector3() },
    uRadius: { value: 0.11 },
    uAlpha: { value: 0 },
  };
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: `
        uniform vec3 uHead;uniform vec3 uTrail;uniform float uRadius;
        varying vec2 vAt;
        void main(){
          vAt=position.xy;
          vec3 w=uHead+uTrail*position.x;
          vec3 side=normalize(cross(uTrail,cameraPosition-w)+vec3(0.,1e-5,0.));
          w+=side*position.y*uRadius*(1.-.35*position.x);
          gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);
        }`,
      fragmentShader: `
        uniform float uAlpha;
        varying vec2 vAt;
        void main(){
          float edge=1.-vAt.y*vAt.y;
          float a=uAlpha*edge*(1.-vAt.x)*(1.-vAt.x*.4);
          gl_FragColor=vec4(.90,.93,.97,a);
          #include <colorspace_fragment>
        }`,
    }),
  );
  mesh.frustumCulled = false;
  return { mesh, uniforms };
}

function debrisMesh() {
  const count = PIECES * IMPACTS;
  const points = new Float32Array(count * 3);
  const looks = new Float32Array(count * 2);
  const geometry = new THREE.BufferGeometry();
  const position = new THREE.BufferAttribute(points, 3);
  const look = new THREE.BufferAttribute(looks, 2);
  geometry.setAttribute("position", position);
  geometry.setAttribute("look", look);
  const uniforms = { uScale: { value: 500 }, uDrops: ATMOSPHERE.wet };
  const mesh = new THREE.Points(
    geometry,
    new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      vertexShader: `
        attribute vec2 look;uniform float uScale;
        varying vec2 vLook;
        void main(){
          vLook=look;
          vec4 v=viewMatrix*vec4(position,1.);
          gl_Position=projectionMatrix*v;
          gl_PointSize=clamp(uScale*.034*(.6+.8*look.y)/max(.1,-v.z),1.,26.);
        }`,
      fragmentShader: `
        varying vec2 vLook;uniform float uDrops;
        void main(){
          vec2 p=gl_PointCoord*2.-1.;
          float turn=vLook.y*19.;
          p=mat2(cos(turn),-sin(turn),sin(turn),cos(turn))*p;
          float blade=1.-smoothstep(.55,1.,length(p*vec2(3.2,1.)));
          float drop=1.-smoothstep(.25,.8,length(p));
          vec3 green=mix(vec3(.10,.26,.035),vec3(.27,.45,.10),fract(vLook.y*7.));
          gl_FragColor=vec4(mix(green,vec3(.82,.90,.96),uDrops),
            vLook.x*mix(blade,drop*.62,uDrops));
          #include <colorspace_fragment>
        }`,
    }),
  );
  mesh.frustumCulled = false;
  return { mesh, points, looks, position, look, uniforms };
}

export function createBallFx() {
  const group = new THREE.Group();
  const shadow = shadowMesh();
  const streak = streakMesh();
  const debris = debrisMesh();
  shadow.mesh.renderOrder = 1;
  group.add(shadow.mesh, streak.mesh, debris.mesh);

  function scatter(t: number, impacts: readonly Impact[]) {
    let n = 0;
    const wet = ATMOSPHERE.wet.value;
    for (const hit of impacts) {
      const age = t - hit.t;
      const life = DEBRIS_SECONDS * (0.55 + 0.45 * hit.force);
      if (age >= life) continue;
      for (let i = 0; i < PIECES; i++, n++) {
        // Saat ve sıradan türeyen dağılım: aynı an hep aynı parçalar.
        const seed = (Math.sin((hit.t * 31.7 + i * 12.9898) % 6283) * 43758.5453) % 1;
        const a = Math.abs(seed),
          b = (a * 57.31) % 1,
          c = (a * 211.7) % 1;
        const turn = (b - 0.5) * (wet ? 2.2 : 2.9);
        const out = hit.force * (0.6 + 2.3 * c) * (wet ? 1.5 : 1);
        const up = hit.force * (0.9 + 2.2 * a) * (wet ? 0.8 : 1);
        // Hafif yaprak havada çabuk yavaşlar, damla topun gittiği yöne savrulur.
        const drag = wet ? 1.2 : 3.4;
        const run = (out * (1 - Math.exp(-drag * age))) / drag;
        const x = hit.dx * Math.cos(turn) - hit.dz * Math.sin(turn),
          z = hit.dz * Math.cos(turn) + hit.dx * Math.sin(turn);
        const y = 0.02 + up * age - (wet ? 4.9 : 3.3) * age * age;
        debris.points[n * 3] = hit.x + x * (0.05 + run);
        debris.points[n * 3 + 1] = Math.max(0.01, y);
        debris.points[n * 3 + 2] = hit.z + z * (0.05 + run);
        debris.looks[n * 2] = 1 - THREE.MathUtils.smoothstep(age, life * 0.5, life);
        debris.looks[n * 2 + 1] = a;
      }
    }
    debris.mesh.visible = n > 0;
    if (!n) return;
    debris.mesh.geometry.setDrawRange(0, n);
    debris.position.needsUpdate = true;
    debris.look.needsUpdate = true;
  }

  return {
    group,
    /** `velocity`: topun çizilen hızı (m/maç sn). `scale`: kadrajda 1 m'nin 1 m uzaklıktaki pikseli. */
    update(
      ball: THREE.Mesh,
      height: number,
      radius: number,
      velocity: THREE.Vector3,
      t: number,
      impacts: readonly Impact[],
      scale: number,
    ) {
      group.visible = ball.visible;
      if (!ball.visible) return;
      shadow.uniforms.uGround.value.set(ball.position.x, height, ball.position.z);
      shadow.uniforms.uSize.value = radius / 0.11;
      const speed = velocity.length();
      const alpha = 0.5 * THREE.MathUtils.smoothstep(speed, 12, 24);
      streak.mesh.visible = alpha > 0.01;
      streak.uniforms.uAlpha.value = alpha;
      streak.uniforms.uRadius.value = radius * 0.94;
      streak.uniforms.uHead.value.copy(ball.position);
      streak.uniforms.uTrail.value
        .copy(velocity)
        .multiplyScalar(-(radius + Math.min(LONGEST, speed * SHUTTER)) / Math.max(1, speed));
      debris.uniforms.uScale.value = scale;
      scatter(t, impacts);
    },
  };
}
