import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

// İlk kurulumda saha yuvasını kullan. Kimlik geldiğinde iki ayak da oyuncuyu izler.
const palettes = [
  [0x171a20, 0xeee8d9, 0x9c8157],
  [0xf2f0e9, 0x1b293a, 0xbb4939],
  [0x122339, 0xadbaca, 0xed8732],
  [0x781f30, 0xede8d4, 0x24212a],
  [0x28312d, 0xc8d7b7, 0xabca61],
  [0xe1d6bb, 0x493a2f, 0xb6864c],
  [0x292730, 0xb49d74, 0xeee6d9],
  [0xe5e8ec, 0x263c68, 0x577091],
  [0x172329, 0x61bab0, 0xa4a9a6],
  [0x2c2833, 0xf2f0e8, 0xbc3742],
  [0xeeeeea, 0x25282a, 0xc6a668],
  [0x9bff79, 0x103362, 0xedefff],
  [0x9c54ff, 0xffeffb, 0x21ebff],
  [0xffcf00, 0xeb294f, 0x341243],
  [0x21dfea, 0x4a2199, 0xe6ff64],
  [0xe92038, 0xfff6d4, 0x34233b],
  [0xff967a, 0x7c1147, 0xfff3c0],
  [0xd7f4ff, 0x2559ff, 0xfb318d],
  [0x2ce676, 0x10193f, 0xf9e834],
  [0xf247ff, 0x282064, 0xf4ff63],
  [0xfff459, 0x1865eb, 0xff8468],
  [0x414eff, 0xff9580, 0xe6f8ff],
] as const;
/** `plain`: tek renk ayakkabı (takım elbise). */
export function bootFinish(slot: number, plain?: number) {
  const [base, accent, trim] =
    plain === undefined ? palettes[slot % palettes.length]! : [plain, plain, plain];
  const primary = new THREE.Color(base),
    panel = new THREE.Color(accent),
    sole = new THREE.Color(trim),
    pattern = { value: 0 };
  function setPlayer(seed: number) {
    if (plain !== undefined) return;
    const index = Math.floor(seed * 997) % palettes.length;
    const [upper, side, bottom] = palettes[index]!;
    primary.setHex(upper);
    panel.setHex(side);
    sole.setHex(bottom);
    pattern.value = Math.floor(seed) % 4;
  }
  const material = new THREE.MeshStandardMaterial({ roughness: 0.48, metalness: 0.02 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uBase = { value: primary };
    shader.uniforms.uAccent = { value: panel };
    shader.uniforms.uTrim = { value: sole };
    shader.uniforms.uCut = pattern;
    shader.vertexShader =
      "attribute vec3 panel; varying vec3 vPanel;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvPanel=panel;",
      );
    shader.fragmentShader =
      `
    varying vec3 vPanel;
    uniform vec3 uBase,uAccent,uTrim;
    uniform float uCut;
    vec3 upper(){
      float x=vPanel.x,y=vPanel.y;
      float edge=max(1.,fwidth(x)*.48);
      float a=x+.84*y;
      float mark;
      if(uCut<1.) mark=abs(a-18.-.012*(y-44.)*(y-44.))-14.;
      else if(uCut<2.) mark=min(abs(a-30.)-9.,abs(a+5.)-6.);
      else if(uCut<3.) mark=abs(x-25.+abs(y-49.)*1.8)-12.;
      else mark=abs(y-36.-.14*x-10.*sin(.038*x))-8.;
      vec3 c=mix(uBase,uAccent,smoothstep(50.,130.,x)*.76);
      c=mix(c,uAccent,1.-smoothstep(-edge,edge,mark));
      c=mix(c,uTrim,1.-smoothstep(1.,1.+edge,abs(mark-6.)));
      c=mix(c,uAccent,1.-smoothstep(-104.,-99.,x-.31*y));
      c=mix(c,uTrim,1.-smoothstep(-2.,edge,y-21.));
      // İnce kabartma yalnızca yakından görünür.
      float stitch=abs(y-33.-.14*x-4.*sin(.053*x));
      float close=1.-smoothstep(1.,6.,edge);
      float heel=1.-smoothstep(-96.,-68.,x);
      // Topuk takviyesi, dikiş kanalı ve ön ayakta tutuş kaburgaları.
      float toe=smoothstep(30.,78.,x)*(1.-smoothstep(115.,142.,x));
      float ridges=smoothstep(.15,.87,cos(.53*x+.016*(y-26.)*(y-26.)));
      c=mix(c,uTrim,.49*heel);
      c=mix(c,uTrim,.52*toe*close*ridges);
      c*=1.-.32*close*(1.-smoothstep(1.,3.,abs(y-26.+.05*x)));
      return c*(1.+close*(.07*sin(.64*a)-.24*(1.-smoothstep(.5,2.3,stitch))));
    }
    ` +
      shader.fragmentShader.replace(
        "#include <color_fragment>",
        `
      float part=vPanel.z;
      diffuseColor.rgb=part<.5 ? mix(uTrim,uAccent,smoothstep(-60.,40.,vPanel.x)) :
        part<1.5 ? upper() : part<2.5 ? mix(uTrim,vec3(.94),.5) : (uCut<2.?uTrim:uAccent);
    `,
      );
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <roughnessmap_fragment>",
      `#include <roughnessmap_fragment>
      roughnessFactor=vPanel.z<.5?.64:vPanel.z<1.5?.43:vPanel.z<2.5?.82:.36;`,
    );
  };
  return { material, primary, pattern, setPlayer };
}

// Kramponun topuktan buruna kesitleri (mm): yer, yarı en, yükseklik. 43 numara, dar kalıp:
// topuk ince, bel çekik, tarak geniş, burun alçak; boğaz bileğin altında biter.
const LAST = [
  [-143, 9, 52],
  [-135, 25, 84],
  [-119, 34, 97],
  [-96, 36.5, 97],
  [-72, 36, 94],
  [-48, 35.5, 90],
  [-22, 37, 81],
  [8, 41, 69],
  [38, 46, 58],
  [66, 47.5, 50],
  [92, 44, 44],
  [113, 35, 39],
  [128, 22, 34],
  [136, 7, 28],
] as const;
/** Kalıbın bir yerdeki yarı eni ve yüksekliği; satırların arası yumuşak eğri. */
function last(z: number): [number, number] {
  let i = 0;
  while (i < LAST.length - 2 && z > LAST[i + 1]![0]) i++;
  const [p0, p1, p2, p3] = [
    LAST[Math.max(0, i - 1)]!,
    LAST[i]!,
    LAST[i + 1]!,
    LAST[Math.min(LAST.length - 1, i + 2)]!,
  ];
  const span = p2[0] - p1[0];
  const u = Math.max(0, Math.min(1, (z - p1[0]) / span));
  const at = (k: 1 | 2) => {
    const m1 = ((p2[k] - p0[k]) / (p2[0] - p0[0])) * span;
    const m2 = ((p3[k] - p1[k]) / (p3[0] - p1[0])) * span;
    const [v, w] = [u * u, u * u * u];
    return (
      (2 * w - 3 * v + 1) * p1[k] + (w - 2 * v + u) * m1 + (3 * v - 2 * w) * p2[k] + (w - v) * m2
    );
  };
  return [at(1), at(2)];
}
// Taban, üst yüzey, bağcık ve dişler tek çizim.
export function bootGeometry(side: number) {
  const rows = [
    -143, -140, -135, -128, -119, -108, -96, -80, -64, -48, -32, -14, 6, 26, 46, 66, 84, 100, 113,
    122, 129, 134, 136,
  ];
  const pieces: THREE.BufferGeometry[] = [];
  function paint(g: THREE.BufferGeometry, part: number) {
    const attr = g.getAttribute("position");
    const panel = new THREE.BufferAttribute(new Float32Array(attr.count * 3), 3);
    for (let i = 0; i < attr.count; i++) panel.setXYZ(i, attr.getZ(i), attr.getY(i), part);
    g.deleteAttribute("uv");
    g.setAttribute("panel", panel);
    pieces.push(g);
  }
  const mid = (z: number) => side * (127 + 6 * Math.cos(z * 0.025));
  // Üst yüzey ilk çizilir: uzakta yalnızca o yeter (`distantCount`).
  for (const sole of [false, true]) {
    const data: number[] = [],
      indices: number[] = [];
    for (const [row, z] of rows.entries()) {
      const [w, h] = last(z);
      const bottom = Math.max(0, z - 80) * 0.16;
      for (let j = 0; j < 20; j++) {
        const angle = (j * Math.PI) / 10;
        const y = Math.sin(angle);
        data.push(
          mid(z) + w * Math.cos(angle) * (sole ? 1.03 : 1),
          bottom + (sole ? 6 + 12 * y : 13 + (h - 13) * Math.max(0, y) ** 0.8),
          z,
        );
        if (row > 0) {
          const a = (row - 1) * 20 + j,
            b = (row - 1) * 20 + ((j + 1) % 20);
          indices.push(a, b, a + 20, b, b + 20, a + 20);
        }
      }
    }
    for (let j = 1; j < 19; j++) {
      const tip = (rows.length - 1) * 20;
      indices.push(0, j + 1, j, tip, tip + j, tip + j + 1);
    }
    const shell = new THREE.BufferGeometry();
    shell.setAttribute("position", new THREE.Float32BufferAttribute(data, 3));
    shell.setIndex(indices);
    shell.computeVertexNormals();
    paint(shell, sole ? 0 : 1);
  }
  for (const [z, x0] of [
    [-116, 20],
    [-85, 20],
    [22, 25],
    [56, 29],
    [88, 25],
  ] as const) {
    for (const x of [-x0, x0])
      paint(new THREE.CylinderGeometry(6.5, 4, 12, 6).translate(mid(z) + x, -7, z), 2);
  }
  for (let i = 0; i < 6; i++) {
    const z = 24 - i * 10.5;
    // Bağcık ayağın üstündeki eğime yatar.
    const slope = Math.atan2(last(z - 6)[1] - last(z + 6)[1], 12);
    paint(
      new THREE.BoxGeometry(27 + i, 3.4, 4.2)
        .rotateY(0.2 * (i % 2 ? 1 : -1))
        .rotateX(slope)
        .translate(mid(z), last(z)[1] - 0.6, z),
      3,
    );
  }
  const geometry = mergeGeometries(pieces);
  geometry.userData.distantCount = pieces[0]!.index!.count;
  for (const p of pieces) p.dispose();

  geometry.scale(0.001, 0.001, 0.001);
  return geometry;
}
