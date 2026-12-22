import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

// Her saha yuvasına farklı ana renk, panel ve taban. Oyuncunun kimliği
// çizgi ailesini ve bağcık rengini belirler. Sağ ve sol tek bir takım.
const palettes = [
  [0xff5059, 0x36194e, 0xffdf51],
  [0x16f2be, 0x132547, 0xedff68],
  [0x73cdff, 0x212a6b, 0xff7994],
  [0xff7529, 0xfffbd9, 0x851841],
  [0xd2ff24, 0x162838, 0x19c9ae],
  [0xd99bff, 0x42158c, 0xffffff],
  [0xff347d, 0x331e67, 0x8dffeb],
  [0xfaf8eb, 0xfb3e28, 0x203469],
  [0x186dff, 0xbfff00, 0xc0edff],
  [0xf8cd59, 0x322a35, 0xfffcde],
  [0x062b47, 0x18ffe0, 0xff4d9c],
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
    pattern = { value: 0 };
  const material = new THREE.MeshStandardMaterial({ roughness: 0.39, metalness: 0.08 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uBase = { value: primary };
    shader.uniforms.uAccent = { value: new THREE.Color(accent) };
    shader.uniforms.uTrim = { value: new THREE.Color(trim) };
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
      c=mix(c,uTrim,.38*heel);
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
  };
  return { material, primary, pattern };
}

// Kramponun topuktan buruna kesitleri (mm). Taban, üst yüzey, bağcık ve dişler tek çizim.
export function bootGeometry(side: number) {
  const profile = [
    [-149, 12, 65],
    [-137, 36, 106],
    [-117, 47, 122],
    [-84, 49, 121],
    [-55, 48, 118],
    [-24, 50, 97],
    [12, 58, 74],
    [48, 64, 61],
    [88, 60, 53],
    [116, 48, 46],
    [135, 29, 40],
    [141, 8, 34],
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
  for (const sole of [true, false]) {
    const data: number[] = [],
      indices: number[] = [];
    for (const [row, section] of profile.entries()) {
      const [z, w, h] = section as [number, number, number];
      const bottom = Math.max(0, z - 80) * 0.16;
      for (let j = 0; j < 20; j++) {
        const angle = (j * Math.PI) / 10;
        const y = Math.sin(angle);
        data.push(
          mid(z) + w * Math.cos(angle) * (sole ? 1.02 : 1),
          bottom + (sole ? 6 + 12 * y : 13 + (h - 13) * Math.max(0, y) ** 0.74),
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
      const last = (profile.length - 1) * 20;
      indices.push(0, j + 1, j, last, last + j, last + j + 1);
    }
    const shell = new THREE.BufferGeometry();
    shell.setAttribute("position", new THREE.Float32BufferAttribute(data, 3));
    shell.setIndex(indices);
    shell.computeVertexNormals();
    paint(shell, sole ? 0 : 1);
  }
  for (const z of [-116, -85, 27, 64, 90]) {
    for (const x of [-25, 25])
      paint(new THREE.CylinderGeometry(8, 5, 12, 6).translate(mid(z) + x, -7, z), 2);
  }
  for (let i = 0; i < 5; i++) {
    const z = 4 - i * 12;
    paint(
      new THREE.BoxGeometry(47, 6, 5)
        .rotateY(0.17 * (i % 2 ? 1 : -1))
        .translate(mid(z), 82 + i * 7.3, z),
      3,
    );
  }
  const geometry = mergeGeometries(pieces);
  for (const p of pieces) p.dispose();

  geometry.scale(0.001, 0.001, 0.001);
  return geometry;
}
