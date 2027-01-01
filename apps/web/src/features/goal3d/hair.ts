import * as THREE from "three";
import { HAIRCUTS, type Haircut } from "./face-look";
import { HEAD_GLSL, headLibrary } from "./head-bake";
import { bell, hairRegion, softNoise } from "./head-shape";

/** Kabuk katmanları. İlk `FAR_LAYERS` katman uzakta tek başına yeter. */
const LAYERS = 14;
const FAR_LAYERS = 3;

type Cut = {
  /** Yanlardaki sıfırın başladığı ve bittiği yükseklik, metre. */
  fade: [number, number];
  top: number;
  side: number;
  /** Doku: 0 kısa kıl, 1 taranmış, 2 kıvırcık, 3 örgü sırası. */
  texture: 0 | 1 | 2 | 3;
  /** Öndeki saçın tepeye göre fazlalığı. */
  front: number;
  sweep: [number, number, number];
};
const CUTS: Record<Haircut, Cut> = {
  buzz: { fade: [0.066, 0.142], top: 0.0036, side: 0.0016, texture: 0, front: 0, sweep: [0, 0, 0] },
  sidePart: {
    fade: [0.045, 0.115],
    top: 0.026,
    side: 0.0065,
    texture: 1,
    front: 0.25,
    sweep: [1.05, 0.1, -0.45],
  },
  curlyFade: {
    fade: [0.076, 0.145],
    top: 0.029,
    side: 0.004,
    texture: 2,
    front: 0.1,
    sweep: [0, 0, 0.1],
  },
  afro: { fade: [0.02, 0.07], top: 0.029, side: 0.017, texture: 2, front: 0, sweep: [0, 0, 0] },
  bun: { fade: [0.055, 0.125], top: 0.006, side: 0.004, texture: 1, front: 0, sweep: [0, 0.3, -1] },
  crop: {
    fade: [0.07, 0.142],
    top: 0.018,
    side: 0.0035,
    texture: 1,
    front: 0.3,
    sweep: [0.3, -0.1, 0.75],
  },
  shaved: { fade: [0.03, 0.12], top: 0, side: 0, texture: 0, front: 0, sweep: [0, 0, 0] },
  braids: {
    fade: [0.055, 0.115],
    top: 0.0075,
    side: 0.005,
    texture: 3,
    front: 0,
    sweep: [0, 0, -0.2],
  },
  twists: { fade: [0.07, 0.138], top: 0.01, side: 0.003, texture: 2, front: 0, sweep: [0, 0, 0] },
  slick: {
    fade: [0.01, 0.05],
    top: 0.016,
    side: 0.011,
    texture: 1,
    front: 0.1,
    sweep: [0.12, 0.1, -1.3],
  },
};

export function hairUniforms() {
  return {
    uCut: { value: new THREE.Vector4() },
    uComb: { value: new THREE.Vector4() },
    uSweep: { value: new THREE.Vector3() },
  };
}

/** Kesimin ölçülerini oyuncunun tohumuyla biraz oynatarak yazar. Saç kabuğu yoksa `false`. */
export function applyHaircut(
  uniforms: ReturnType<typeof hairUniforms>,
  style: number,
  seed: number,
  hairline: number,
) {
  const cut = CUTS[HAIRCUTS[style] ?? "buzz"];
  const vary = (k: number) => Math.sin(seed * k);
  const lift = 0.011 * vary(3.1);
  uniforms.uCut.value.set(
    hairline,
    cut.fade[0] + lift + 0.005,
    cut.fade[1] + lift * 0.6 + 0.002,
    cut.top * (1.1 + 0.33 * vary(7.7)),
  );
  uniforms.uComb.value.set(cut.side * (1 + 0.25 * vary(5.3)), cut.texture, seed, cut.front);
  // Ayrığın hangi yandan başlayacağı oyuncuya göre değişir.
  uniforms.uSweep.value.set(cut.sweep[0] * (vary(11.9) < 0 ? -1 : 1), cut.sweep[1], cut.sweep[2]);
  return cut.top > 0;
}

/** Aynı köşeleri paylaşan iki dizin: yakında bütün katmanlar, uzakta ilk birkaçı. */
export type HairShell = { near: THREE.BufferGeometry; far: THREE.BufferGeometry };
const shells = new WeakMap<THREE.BufferGeometry, HairShell>();

/**
 * Saç kabuğu: kafa derisinin üst üste kopyaları. Boy, kesim ve doku gölgelendiricide
 * uygulanır; bu yüzden tek geometri bütün oyuncularda ortaktır ve başa tam oturur.
 */
export function hairShell(face: THREE.Mesh): HairShell {
  const known = shells.get(face.geometry);
  if (known) return known;
  const { rest, index, far: sparse } = headLibrary(face);
  const source = face.geometry;
  const region = source.getAttribute("uv");
  const roots: number[] = [];
  const slot = new Map<number, number>();
  // Alın ve yanaktan bir sıra fazlası alınır; asıl sınırı gölgelendirici çizer.
  function scalp(list: ArrayLike<number>) {
    const triangles: number[] = [];
    for (let i = 0; i < list.length; i += 3) {
      const ids = [list[i]!, list[i + 1]!, list[i + 2]!];
      if (region.getX(ids[0]!) > 0.16) continue;
      const inside = ids.some((id) => {
        const x = Math.abs(rest[id * 3]!),
          y = rest[id * 3 + 1]!,
          z = rest[id * 3 + 2]!;
        return y > (z > 0.052 ? 0.142 : z > -0.02 ? 0.062 : 0.022) && (x < 0.0775 || y > 0.118);
      });
      if (!inside) continue;
      for (const id of ids) {
        if (!slot.has(id)) {
          slot.set(id, roots.length);
          roots.push(id);
        }
        triangles.push(slot.get(id)!);
      }
    }
    return triangles;
  }
  const triangles = scalp(index);
  const coarseTriangles = scalp(sparse);
  const coarse = Array.from({ length: FAR_LAYERS }, (_, i) =>
    Math.round(((i + 1) * LAYERS) / FAR_LAYERS),
  );
  const fine = Array.from({ length: LAYERS }, (_, i) => i + 1).filter((k) => !coarse.includes(k));
  const layers = [...coarse, ...fine];
  const count = roots.length;
  const near = new THREE.BufferGeometry();
  near.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(
      layers.flatMap(() => roots.flatMap((id) => [...rest.subarray(id * 3, id * 3 + 3)])),
      3,
    ),
  );
  // Biçimlenmiş konum ve normal baş dokusundan, yüzdeki köşe numarasıyla okunur.
  near.setAttribute(
    "root",
    new THREE.Float32BufferAttribute(
      layers.flatMap(() => roots),
      1,
    ),
  );
  near.setAttribute(
    "layer",
    new THREE.Float32BufferAttribute(
      layers.flatMap((k) => new Array<number>(count).fill(k / LAYERS)),
      1,
    ),
  );
  const far = new THREE.BufferGeometry();
  for (const name of ["position", "root", "layer"]) far.setAttribute(name, near.getAttribute(name));
  const stacked = (list: number[], height: number) =>
    layers.slice(0, height).flatMap((_, k) => list.map((i) => i + k * count));
  near.setIndex(stacked(triangles, layers.length));
  far.setIndex(stacked(coarseTriangles, FAR_LAYERS));
  const shell = { near, far };
  shells.set(source, shell);
  return shell;
}

/** Kabuğun rengi, telleri ve boyu. Uç katmanlar seyrelir, kenar yumuşak biter. */
export function shellMaterial(profile: Record<string, THREE.IUniform>) {
  const mat = new THREE.MeshStandardMaterial({
    roughness: 0.6,
    side: THREE.DoubleSide,
    alphaToCoverage: true,
    // Yarı kaplı pikseller saydam tuvalde (kadro portresi) arkayı göstermesin.
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.ZeroFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneFactor,
  });
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, profile);
    s.vertexShader =
      HEAD_GLSL +
      bell +
      hairRegion +
      "attribute float layer,root;varying vec3 vRoot,vCurl;varying float vTip;\n" +
      s.vertexShader
        .replace(
          "#include <beginnormal_vertex>",
          "int id=int(root+.5);\nvec3 objectNormal=shapedNormal(id);\nvec3 grow=objectNormal;",
        )
        .replace(
          "#include <begin_vertex>",
          `
    vRoot=position;vTip=layer;
    float len=hairLength(position);
    float ridge=sin(380.*position.x+62.*position.z+uComb.z)*sin(241.*position.z+uComb.z);
    // Ayrım hattında hacmi indir, iki yana taranan tutamları yükselt.
    float part=position.x-sign(uSweep.x)*(.031+.09*position.z);
    float split=step(.9,abs(uSweep.x))*smoothstep(.132,.173,position.y);
    len*=1.+.14*ridge*layer-.52*split*(1.-smoothstep(.001,.007,abs(part)));
    float tuftLift=sin(position.x*133.+uComb.z)*cos(position.z*156.);
    len*=1.+.17*tuftLift*smoothstep(.012,.024,len);
    vCurl=position+grow*len*layer;
    vec3 lay=uSweep-grow*dot(uSweep,grow);
    // Kökte dik çıkan tel, ucuna doğru tarandığı yöne yatar.
    vec3 transformed=shapedHead(id)+grow*(len*layer*(1.-.18*dot(lay,lay)*layer)+.0004)+lay*len*layer*layer;
    `,
        );
    s.fragmentShader =
      softNoise +
      hairRegion +
      "varying vec3 vRoot,vCurl;varying float vTip;uniform vec3 uHair;\n" +
      s.fragmentShader
        .replace(
          "#include <color_fragment>",
          `
    #include <color_fragment>
    vec3 p=vRoot;
    float len=hairLength(p);
    float px=length(fwidth(p));
    float close=1.-smoothstep(.0009,.0030,px);
    float kind=uComb.y,height,tel,lump;
    vec3 tuft=p*300.;
    if(kind<.5){
      tel=soft(p*1250.);lump=soft(p*300.);
      height=.45+.8*mix(.6,tel,close);
    }else if(kind<1.5){
      // Tarama yönünde uzatılmış gürültü: kalın tutam ve ince tel.
      vec3 dir=normalize(uSweep+vec3(0.,0.,1e-4));
      vec3 q=p+.0035*vec3(soft(p*85.+uComb.z)-.5,0.,soft(p*85.-uComb.z)-.5);
      q-=.91*dir*dot(q,dir);
      tuft=q*420.;lump=soft(q*230.+uComb.z);tel=soft(q*1050.);
      height=.34+.72*lump+.34*(mix(.5,tel,close)-.5);
    }else if(kind<2.5){
      // Kıvrım hacimdedir: gürültü telin ucundaki konumdan okunur, sütun gibi durmaz.
      vec3 q=vCurl+.006*vec3(soft(p*150.+uComb.z),soft(p*150.+9.),soft(p*150.+31.));
      float a=1.-abs(2.*soft(q*135.)-1.),b=1.-abs(2.*soft(q*290.+5.)-1.);
      tuft=q*330.;lump=.62*a+.38*b;tel=soft(p*1000.);
      height=.42+.98*lump;
    }else{
      // Alından enseye uzanan örgü sıraları, aralarında deri görünür.
      float a=atan(p.x,p.y-.092)*4.15+.5;
      float u=abs(fract(a)-.5)*2.;
      float knot=.5+.5*sin((p.z-p.y*.35)*560.+u*2.6*sign(fract(a)-.5));
      lump=(1.-u*u)*(.72+.28*knot);tel=soft(p*900.);
      height=1.12*lump-.16;
    }
    // Öndeki ve yandaki uçlar tek çizgide bitmez.
    float edge=hairEdge(p)-(.0050*(1.-lump)+.0020*(1.-tel)*close)*smoothstep(.002,.008,uCut.w);
    // Sıfıra inen yanda tel sayısı da azalır, deri boyası görünür.
    float cover=mix(hairCover(p),1.,smoothstep(.128,.150,p.y));
    height*=smoothstep(.40,.90,cover);
    float a2=clamp((height-vTip)/.16+.5,0.,1.)*smoothstep(.0,.0030,edge)*smoothstep(.0003,.0012,len);
    if(a2<.32)discard;
    diffuseColor.a=clamp((a2-.32)/.4,0.,1.);
    float depth=mix(vTip,1.,1.-smoothstep(.001,.012,len));
    float fibre=mix(.5,tel,close);
    float sheen=smoothstep(.48,.91,.56*lump+.44*fibre)*depth;
    diffuseColor.rgb=uHair*(.24+1.08*depth)*(.54+.54*lump+.50*fibre);
    float comb=soft(vec3(1460.*p.x+380.*p.z,185.*p.y,290.*p.z));
    float glint=mix(.5,comb,close)*smoothstep(.18,.92,depth);
    diffuseColor.rgb*=.79+.38*fibre;
    diffuseColor.rgb+=vec3(.056,.052,.048)*sheen*(.52+1.55*glint);
    // Tutamın ışığı türevden değil gürültüden: katmanlar arasında türev kopar, siyah saç kumlanır.
    vec3 bend=(vec3(soft(tuft),soft(tuft+17.),soft(tuft+41.))-.5)*smoothstep(.001,.010,len);
    `,
        )
        .replace(
          "#include <roughnessmap_fragment>",
          "#include <roughnessmap_fragment>\nroughnessFactor=mix(kind>1.5?.84:.73,.51,sheen);",
        )
        .replace(
          "#include <lights_physical_fragment>",
          // Sıyıran açıda saçın kenarı aynalaşıp gece gri parlıyordu; kıl ışığı kendi rengiyle yayar.
          "#include <lights_physical_fragment>\nmaterial.specularF90=.2;material.specularColor=vec3(.026)+.14*uHair;",
        )
        .replace(
          "#include <normal_fragment_maps>",
          `normal=normalize(normalize(vNormal)+(viewMatrix*vec4(bend,0.)).xyz*(kind>1.5&&kind<2.5?.45:.55));`,
        );
  };
  return mat;
}

type Path = (t: number) => THREE.Vector3;

/** Kabuğun anlatamadığı parçalar: topuz ve sarkan tutamlar. Baş kemiğinde tek ağ. */
export function hairPiece(style: number, seed: number) {
  const name = HAIRCUTS[style];
  if (name !== "bun" && name !== "twists") return null;
  const V = THREE.Vector3;
  const pos: number[] = [],
    color: number[] = [],
    uv: number[] = [],
    indices: number[] = [];
  // Her model kendi üreticisini kullanır, maçın rastgele sayı dizisine dokunmaz.
  let state = 1 + Math.floor(seed * 100000);
  const rand = () => ((state = (Math.imul(state, 1664525) + 1013904223) | 0) >>> 0) / 4294967296;
  let distantCount = 0;
  function tube(path: Path, width: (t: number) => number, sides: number, steps: number) {
    const start = pos.length / 3;
    const tint = 0.75 + rand() * 0.4,
      phase = rand();
    const lateral = new V(1, 0, 0);
    for (let j = 0; j <= steps; j++) {
      const t = j / steps,
        center = path(t);
      const along = path(Math.min(1, t + 0.02))
        .sub(path(Math.max(0, t - 0.02)))
        .normalize();
      if (Math.abs(along.dot(lateral)) > 0.98) lateral.set(0, 1, 0);
      const up = along.clone().cross(lateral).normalize();
      lateral.crossVectors(up, along).normalize();
      const r = width(t);
      for (let k = 0; k < sides; k++) {
        const a = (k * 2 * Math.PI) / sides;
        const p = center
          .clone()
          .addScaledVector(lateral, r * Math.cos(a))
          .addScaledVector(up, r * Math.sin(a));
        pos.push(p.x, p.y, p.z);
        color.push(tint, tint, tint);
        uv.push(phase + k / sides, t);
        if (j > 0) {
          const from = start + (j - 1) * sides + k,
            next = start + (j - 1) * sides + ((k + 1) % sides);
          indices.push(from, next, from + sides, next, next + sides, from + sides);
        }
      }
    }
  }
  if (name === "bun") {
    // Arkaya bakan eksene sarılmış halkalar.
    const axis = new V(0, 0.74, -0.67).normalize(),
      e1 = new V(1, 0, 0),
      e2 = axis.clone().cross(e1);
    const middle = new V(0, 0.206, -0.066);
    const R = 0.0195;
    for (let i = 0; i < 9; i++) {
      const lat = -0.75 + (i / 8) * 2.1,
        tilt = (rand() - 0.5) * 0.35,
        from = rand() * 6.28;
      tube(
        (t) => {
          const a = from + t * 6.6;
          const ring = R * Math.cos(lat) * (1 + 0.05 * Math.sin(a * 3 + from));
          return middle
            .clone()
            .addScaledVector(axis, R * 0.95 * Math.sin(lat) + tilt * ring * Math.sin(a) * 0.5)
            .addScaledVector(e1, ring * Math.cos(a))
            .addScaledVector(e2, ring * Math.sin(a));
        },
        (t) => 0.0068 * (0.5 + 0.5 * Math.min(1, 9 * t * (1 - t))),
        6,
        20,
      );
      if (i === 4) distantCount = indices.length;
    }
  } else {
    // Kısa burgular: tepeden çıkar, ağırlıkla yana ve öne devrilir.
    const count = 150;
    for (let i = 0; i < count; i++) {
      const az = i * 2.39996,
        h = 1 - ((i + 0.5) / count) * 0.62,
        r = Math.sqrt(1 - h * h);
      const out = new V(Math.sin(az) * r, h, Math.cos(az) * r);
      const root = new V(out.x * 0.07, 0.123 + out.y * 0.08, 0.004 + out.z * 0.086);
      const length = 0.026 + 0.02 * rand(),
        lean = new V(rand() - 0.5, 0, rand() - 0.4).multiplyScalar(0.02),
        wave = rand() * 6.28;
      const drop = 0.014 + 0.012 * rand();
      tube(
        (t) =>
          root
            .clone()
            .addScaledVector(out, length * (t - 0.35 * t * t))
            .addScaledVector(lean, t * t)
            .add(
              new V(
                0.0016 * Math.sin(t * 9 + wave),
                -drop * t * t,
                0.0016 * Math.cos(t * 9 + wave),
              ),
            ),
        (t) => (0.0036 + 0.0005 * Math.sin(t * 34 + wave)) * (1 - 0.6 * Math.pow(t, 8)) + 0.0002,
        5,
        9,
      );
      if (i === 74) distantCount = indices.length;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(color, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  g.userData.distantCount = distantCount;
  return g;
}

/** Topuz ve burguların teli: boyuna çizgi, uzakta piksele göre yumuşar. */
export function hairMaterial(hair: number) {
  const mat = new THREE.MeshStandardMaterial({ color: hair, roughness: 0.62, vertexColors: true });
  mat.onBeforeCompile = (s) => {
    s.vertexShader =
      "varying vec2 vFibre;\n" +
      s.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nvFibre=uv;");
    s.fragmentShader =
      "varying vec2 vFibre;\n" +
      s.fragmentShader.replace(
        "#include <color_fragment>",
        `
     #include <color_fragment>
     float a=vFibre.x*25.13+vFibre.y*26.;
     float strands=(.20*sin(a)+.14*sin(a*2.7))*(1.-smoothstep(.3,2.5,fwidth(a)));
     diffuseColor.rgb*=(.55+.45*smoothstep(.0,.4,vFibre.y))*(1.+strands);
   `,
      );
  };
  return mat;
}
