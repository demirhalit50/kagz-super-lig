import * as THREE from "three";

// Tutamlar baş kemiğine bağlı tek ağda. Her kesitte uç yönüne dik bir çerçeve
// taşıyarak dalgalı saçta da liflerin kökten uca aynı yönde kalmasını sağla.
export function haircut(style: number, seed: number) {
  if (style === 0 || style === 6) return null;
  const pos: number[] = [],
    color: number[] = [],
    indices: number[] = [],
    uv: number[] = [];
  const V = THREE.Vector3;
  let distantCount = 0;
  // Her model kendi üreticisini kullanır, maçın rastgele sayı dizisine dokunmaz.
  let state = 1 + Math.floor(seed * 100000);
  const rand = () => ((state = (Math.imul(state, 1664525) + 1013904223) | 0) >>> 0) / 4294967296;
  function strand(path: (t: number) => THREE.Vector3, width: number, flat: number, steps: number) {
    const start = pos.length / 3,
      sides = 5;
    const tint = 0.52 + rand() * 0.87,
      phase = rand();
    const lateral = new V(1, 0, 0);
    let prev = path(0);
    for (let j = 0; j <= steps; j++) {
      const t = j / steps,
        center = path(t);
      const direction = path(Math.min(1, t + 1 / steps))
        .sub(prev)
        .normalize();
      if (Math.abs(direction.dot(lateral)) > 0.98) lateral.set(0, 1, 0);
      const up = direction.clone().cross(lateral).normalize();
      lateral.crossVectors(up, direction).normalize();
      const r = width * (0.035 + 0.965 * Math.pow(1 - t * t, 0.72));
      const value = tint * (0.52 + 0.6 * t);
      for (let k = 0; k < sides; k++) {
        const a = (k * 2 * Math.PI) / sides;
        const p = center
          .clone()
          .addScaledVector(lateral, r * Math.cos(a))
          .addScaledVector(up, r * flat * Math.sin(a));
        pos.push(p.x, p.y, p.z);
        color.push(value, value, value);
        uv.push(phase + k / sides, t);
        if (j > 0) {
          const a = start + (j - 1) * sides + k,
            b = start + (j - 1) * sides + ((k + 1) % sides);
          indices.push(a, b, a + sides, b, b + sides, a + sides);
        }
      }
      prev = center;
    }
  }
  if (style === 2 || style === 3) {
    // Opak dip katmanı, kıvrımların arasında derinin ve arka planın görünmesini önler.
    const base = new THREE.SphereGeometry(1, 26, 14, 0, 2 * Math.PI, 0, Math.PI * 0.56);
    const xyz = base.getAttribute("position");
    const outer = style === 3;
    for (let i = 0; i < xyz.count; i++) {
      // Kıvırcık saçın alt sırasını şakaklara yatır.
      const root = THREE.MathUtils.smoothstep(xyz.getY(i), -0.19, 0.35);
      const t = (1 + rand() * 0.026) * (0.86 + 0.14 * root);
      pos.push(
        xyz.getX(i) * (outer ? 0.076 : 0.069) * t,
        0.154 + xyz.getY(i) * (outer ? 0.065 : 0.057) * t,
        0.006 + xyz.getZ(i) * (outer ? 0.091 : 0.084) * t,
      );
      uv.push(0, 0);
      color.push(0.45, 0.45, 0.45);
    }
    for (const i of base.index!.array) indices.push(i);
    base.dispose();
    distantCount = indices.length;
    const long = style === 3;
    // Tutamların kökleri elipsoit üzerinde eşit aralıklarla dağılır.
    const count = long ? 174 : 147;
    for (let i = 0; i < count; i++) {
      const az = i * 2.39996,
        y = (i + 0.3) / count,
        rad = Math.sqrt(1 - y * y);
      const axis = new V(rad * Math.sin(az), y, rad * Math.cos(az));
      const anchor = new V(axis.x * 0.063, 0.151 + y * 0.048, 0.006 + axis.z * 0.077);
      const right = new V(Math.cos(az), 0, -Math.sin(az));
      const curl = axis.clone().cross(right);
      const phase = rand() * 6.28,
        length = (long ? 0.034 : 0.022) * (0.68 + 0.4 * rand()) * (0.62 + 0.38 * y);
      const loop = (long ? 0.008 : 0.005) * (0.6 + rand() * 0.7);
      const coil = (t: number) => {
        const angle = phase + t * 7.8;
        return anchor
          .clone()
          .addScaledVector(axis, length * (2.8 * t - 2.0 * t * t))
          .addScaledVector(right, Math.cos(angle) * loop + 0.005 * t)
          .addScaledVector(curl, Math.sin(angle) * loop + 0.004 * t * t);
      };
      const width = (long ? 0.012 : 0.009) * (0.61 + 0.45 * rand());
      strand(coil, width, 0.9, 8);
      if (i % 2 === 0) {
        strand(
          (t) =>
            coil(t)
              .addScaledVector(right, width * 0.55)
              .addScaledVector(axis, width * t * 0.42),
          width * 0.18,
          0.8,
          7,
        );
      }
    }
  } else if (style === 4) {
    for (let i = 0; i < 64; i++) {
      const a = i * 2.39996;
      const r = 0.028 + 0.014 * rand();
      strand(
        (t) =>
          new V(
            r * Math.sin(a + t * 3) * Math.sin(t * Math.PI),
            0.171 + 0.052 * t + r * Math.cos(a + t * 3) * Math.sin(Math.PI * t),
            -0.061 - 0.075 * Math.sin(t * Math.PI),
          ),
        0.01,
        0.65,
        10,
      );
    }
  } else {
    // Kısa, dağınık üst kesim. Her tutamın kökü aynı elipsoidin yüzeyinde.
    if (style === 5 || seed % 3 < 1) {
      for (let i = 0; i < 326; i++) {
        if (i === 110) distantCount = indices.length;
        const az = i * 2.39996;
        const y = ((i % 109) + 0.45) / 109;
        const r = Math.sqrt(1 - y * y);
        const axis = new V(Math.sin(az) * r, y, Math.cos(az) * r);
        const root = new V(axis.x * 0.071, 0.143 + y * 0.063, axis.z * 0.088 + 0.005);
        const lift = (0.009 + 0.01 * rand()) * (0.48 + 0.52 * y);
        const side = (rand() - 0.28) * 0.015;
        const height = rand() * 0.007;
        strand(
          (t) =>
            root
              .clone()
              .addScaledVector(axis, lift * t)
              .add(new V(side * t, (height + 0.006) * Math.sin(t * 2.2), (0.016 * t - 0.004) * y)),
          i < 110 ? 0.008 : 0.005,
          0.7,
          5,
        );
      }
    } else {
      // Düz saç köklerini şakak çizgisine dağıt, tepede ayırıp geriye tara.

      const side = seed % 2 < 1 ? 1 : -1;
      for (let i = 0; i < 206; i++) {
        if (i === 75) distantCount = indices.length;
        const row = i % 37;
        const s = (row + rand()) / 18.5 - 1;
        const offset = rand();
        const v = i < 75 ? 0.055 * rand() : 0.25 * rand();
        const sweep = s < -0.54 ? 0.045 : 0.2;
        const lift = 0.009 * (0.6 + 0.62 * offset);
        const curl = rand() * 6.28;
        const path = (t: number) => {
          const a = (v + t * (1 - v)) * 2.48;
          const angle = s * 1.14 + sweep * Math.sin(t * 3.7);
          const tuft = Math.sin(Math.PI * Math.pow(t, 0.69));
          const spread = Math.sin(angle);
          const width = Math.cos(angle);
          const x = 0.077 * spread * (1 - 0.27 * t) + 0.003 * tuft * Math.cos(5 * t + curl);
          const y =
            0.143 +
            0.069 * width * Math.sin(a) +
            lift * tuft -
            0.014 * spread * spread +
            0.005 * tuft * Math.sin(13 * t + curl);
          const z =
            0.009 + 0.091 * width * Math.cos(a) + 0.006 * tuft - 0.009 * (1 - Math.min(1, t * 10));
          return new V(x * side, y, z);
        };
        strand(path, i < 75 ? 0.0082 : i < 142 ? 0.0038 : 0.00145, 0.66, 11);
      }
      // Alna doğru taranmış kısa katman. Uçların boyu ve yönü kesim boyunca değişir.
      for (let i = 0; i < 84; i++) {
        const s = (2 * (i + rand())) / 84 - 1;
        const x = 0.059 * s;
        const angle = Math.asin(0.77 * s);
        const peak = 0.009 * rand();
        const sweep = 0.006 + rand() * 0.012;
        const wave = rand() * 6.28;
        strand(
          (t) => {
            const a = 1.06 * (1 - t) + 0.06;
            const arc = Math.sin(t * Math.PI);
            return new V(
              (x + sweep * arc + 0.003 * Math.sin(t * 6 + wave) * t) * side,
              0.146 + Math.sin(a) * 0.073 * Math.cos(angle) + 0.01 * arc - 0.012 * s * s - peak * t,
              0.01 +
                Math.cos(a) * 0.092 * Math.cos(angle) +
                0.008 * arc +
                0.004 * Math.sin(wave) * t,
            );
          },
          0.003 + rand() * 0.002,
          0.54,
          8,
        );
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(color, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  // Topuzun dış hatları için ilk tutamların üçte biri yeterli.
  g.userData.distantCount = distantCount || 20 * 10 * 5 * 6;
  return g;
}

// Yakından görünen lifler uzakta piksel genişliğine göre yumuşar.
export function hairMaterial(hair: number) {
  const mat = new THREE.MeshStandardMaterial({ color: hair, roughness: 0.76, vertexColors: true });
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
     float a=vFibre.x*43.9823+sin(vFibre.y*4.);
     float strands=(.26*sin(a)+.18*cos(a*2.))* (1.-smoothstep(.3,2.5,fwidth(a)));
     float root=smoothstep(.0,.47,vFibre.y);
     diffuseColor.rgb*=(.72+.39*root)*(1.+strands);
   `,
      );
  };
  return mat;
}
