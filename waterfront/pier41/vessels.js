// Static berth occupancy matched between NAIP and San Francisco's 2025 8 cm orthophoto.
// Stern and bow are in Fog City's metre grid; +Z points toward the bow in each model.
import * as T from 'three';
import { Builder, rgb } from '../marina-landmarks/geometry.js';

const berths = [
  { name: 'west', stern: [-1678.06, -1546.38], bow: [-1652.0, -1513.88], beam: 8.45, dockSide: 1 },
  { name: 'east', stern: [-1635.12, -1574.94], bow: [-1612.88, -1541.5], beam: 9.0, dockSide: -1 },
];
const stations = [
  [0, 0.93],
  [0.07, 0.97],
  [0.22, 1],
  [0.57, 1],
  [0.72, 0.97],
  [0.84, 0.82],
  [0.92, 0.59],
  [0.97, 0.32],
  [1, 0.018],
];
const paint = rgb(0xe8e9e0),
  roof = rgb(0xe9e8de),
  trim = rgb(0xd0d4ca),
  deck = rgb(0x8b8980);
const rubber = rgb(0x273136),
  keel = rgb(0x24364a),
  navy = rgb(0x1e334b),
  gold = rgb(0xe4a834);
const metal = rgb(0xbac2bf),
  benches = rgb(0x555e61),
  dark = rgb(0x3a4247);
const glassRows = [0x2e4856, 0x3d5561, 0x314b57, 0x485c65].map(rgb);

function widthAt(t) {
  let index = 1;
  while (index < stations.length - 1 && t > stations[index][0]) index++;
  const [a, wa] = stations[index - 1],
    [b, wb] = stations[index];
  return T.MathUtils.lerp(wa, wb, (t - a) / (b - a));
}

function vesselGeometry(berth, length, detailed) {
  const b = new Builder(),
    half = berth.beam / 2;
  const patches = [];
  const z = (t) => (t - 0.5) * length;
  const x = (t, side, scale) => widthAt(t) * half * side * scale;
  const at = (t, side, scale, y) => [x(t, side, scale), y, z(t)];
  function outline(a, c, scale, nose = 0) {
    const cuts = [a, ...stations.map(([t]) => t).filter((t) => t > a && t < c), c];
    const front = nose ? [-0.68, -0.31, 0, 0.31, 0.68].map((k) => [x(c, k, scale), z(c) + nose * (1 - k * k)]) : [];
    return [...cuts.map((t) => [x(t, -1, scale), z(t)]), ...front, ...cuts.reverse().map((t) => [x(t, 1, scale), z(t)])];
  }
  function shell(a, c, width0, width1, y0, y1, col, cap, nose = 0) {
    const low = outline(a, c, width0, nose),
      high = outline(a, c, width1, nose);
    for (let i = 0; i < low.length; i++) {
      const j = (i + 1) % low.length;
      const f = (p, y) => [p[0], y, p[1]];
      const d = [high[j][1] - high[i][1], 0, high[i][0] - high[j][0]];
      b.quadFacing(
        f(low[i], y0),
        f(low[j], y0),
        f(high[j], y1),
        f(high[i], y1),
        col,
        d.map((n) => -n),
      );
    }
    if (cap) b.prism(high, y1, y1, cap, { walls: false, top: cap });
  }
  shell(0, 1, 0.79, 0.94, -1.3, 0.56, keel);
  shell(0, 1, 0.94, 0.985, 0.56, 1.42, gold);
  shell(0, 1, 0.985, 1, 1.42, 1.52, rubber);
  shell(0, 1, 1, 0.99, 1.52, 3.63, paint, deck);
  shell(0, 1, 1, 1, 3.6, 3.72, trim, deck);

  // Lower saloon windows follow the hull flare. Separate dark gaskets leave a white
  // pillar between successive panes. A short rubbing strake remains visible at the sill.
  function pane(ta, tb, side, width, y0, y1, index, framed) {
    const q = (a, c, scale, ylo, yhi, color) => {
      const pts = [at(a, side, scale, ylo), at(c, side, scale, ylo), at(c, side, scale, yhi), at(a, side, scale, yhi)];
      if (color !== rubber) patches.push({ start: b.p.length / 3, axis: 2, min: z(a), max: z(c), ylo, yhi, kind: 1 });
      b.quadFacing(...pts, color, [side, 0, a + c > 0.95 ? 0.42 : 0]);
    };
    if (framed) q(ta - 0.0018, tb + 0.0018, width, y0 - 0.07, y1 + 0.075, rubber);
    q(ta, tb, width + 0.0018, y0, y1, glassRows[index % glassRows.length]);
  }
  for (const side of [-1, 1]) {
    const count = detailed ? 14 : 7;
    for (let j = 0; j < count; j++) {
      const ta = 0.035 + (j * 0.885) / count,
        tb = 0.035 + ((j + 0.84) * 0.885) / count;
      // The sheltered passenger door is aligned to the pier side.
      if (detailed && side === berth.dockSide && j === 6) {
        pane(ta, tb, side, 1.005, 1.64, 3.34, j, true);
        b.rod(at((ta + tb) / 2, side, 1.012, 1.65), at((ta + tb) / 2, side, 1.012, 3.35), 0.027, metal, 4);
      } else pane(ta, tb, side, 1.005, 1.75, 2.99, j, detailed);
    }
  }
  // The main upper saloon steps back from the open stern. Its forward windshield
  // turns around the curved front, below the small pilothouse.
  const saloonA = 0.19,
    saloonB = berth.name === 'west' ? 0.835 : 0.81;
  shell(saloonA, saloonB, 0.905, 0.888, 3.72, 5.85, paint, deck, 0.68);
  shell(saloonA - 0.005, saloonB + 0.005, 0.935, 0.93, 5.81, 5.99, trim, deck, 0.68);
  for (const side of [-1, 1]) {
    const count = detailed ? 10 : 5;
    for (let j = 0; j < count; j++) {
      const ta = saloonA + 0.01 + (j * (saloonB - saloonA - 0.02)) / count;
      const tb = saloonA + 0.01 + ((j + 0.94) * (saloonB - saloonA - 0.02)) / count;
      pane(ta, tb, side, 0.912, 4.04, 5.43, 2 * j + 1, detailed);
    }
  }
  function endGlass(t, width, ylo, yhi, forward, panes, nose = 0) {
    const span = half * widthAt(t) * width;
    const profile = (u) => z(t) + forward * (0.045 + nose * (1 - u * u));
    for (let i = 0; i < panes; i++) {
      const a = -1 + ((i + 0.035) * 2) / panes,
        c = -1 + ((i + 0.96) * 2) / panes;
      const xa = a * span,
        xb = c * span;
      patches.push({ start: b.p.length / 3, axis: 0, min: xa, max: xb, ylo, yhi, kind: 1 });
      b.quadFacing(
        [xa, ylo, profile(a)],
        [xb, ylo, profile(c)],
        [xb, yhi, profile(c)],
        [xa, yhi, profile(a)],
        glassRows[i % 4],
        [0, 0, forward],
      );
    }
  }
  endGlass(saloonA, 0.87, 4.04, 5.43, -1, 7);
  endGlass(saloonB, 0.86, 4.04, 5.43, 1, 7, 0.74);
  const pilotA = berth.name === 'west' ? 0.69 : 0.61,
    pilotB = pilotA + 0.105;
  shell(pilotA, pilotB, 0.68, 0.74, 5.99, 7.7, paint, roof, 0.94);
  shell(pilotA - 0.006, pilotB + 0.008, 0.8, 0.79, 7.7, 7.83, trim, roof, 0.94);
  for (const side of [-1, 1]) pane(pilotA + 0.007, pilotB - 0.008, side, 0.75, 6.5, 7.42, 1, detailed);
  endGlass(pilotB, 0.72, 6.5, 7.42, 1, 5, 1.0);
  endGlass(pilotA, 0.65, 6.52, 7.4, -1, 3);

  const rail = (a, c, scale, h) => {
    const outlinePts = outline(a, c, scale);
    for (let i = 0; i < outlinePts.length; i++) {
      const [ax, az] = outlinePts[i],
        [bx, bz] = outlinePts[(i + 1) % outlinePts.length];
      const p = (u, y) => [ax + u * (bx - ax), y, az + u * (bz - az)];
      b.rod(p(0, h + 0.95), p(1, h + 0.95), 0.042, metal, 4);
      if (!detailed) continue;
      b.rod(p(0, h + 0.48), p(1, h + 0.48), 0.027, metal, 4);
      const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 1.55);
      for (let k = 0; k < n; k++) b.rod(p(k / n, h), p(k / n, h + 0.95), 0.027, metal, 4);
    }
  };
  rail(0.012, saloonA - 0.012, 0.95, 3.72);
  rail(saloonA + 0.016, pilotA - 0.014, 0.879, 5.99);
  rail(saloonB + 0.012, 0.985, 0.955, 3.72);

  // Longitudinal bench backs are resolved as dark strips in both aerial captures.
  const seat = (px, t, len, rotation = 0) => {
    b.box(px, 6.2, z(t), len, 0.36, 0.11, rotation, benches);
    b.box(px + 0.115, 6.28, z(t), len, 0.09, 0.24, rotation, dark);
    if (detailed)
      for (const d of [-0.3, 0.3]) {
        b.box(px, 5.99, z(t) + d * len, 0.19, 0.24, 0.24, 0, metal);
      }
  };
  const rows = berth.name === 'west' ? [-2.1, 0, 2.1] : [-2.24, 0, 2.24];
  const seatA = saloonA + 0.08,
    seatB = pilotA - 0.055;
  for (const px of rows) seat(px, (seatA + seatB) / 2, (seatB - seatA) * length);
  for (let row = 0; row < 3; row++)
    for (const side of [-1, 1]) {
      const t = 0.042 + row * 0.046,
        px = side * half * 0.46;
      b.box(px, 3.98, z(t), 0.35, half * 0.65, 0.12, 0, benches);
      if (detailed) b.box(px, 4.1, z(t) - 0.12, 0.09, half * 0.65, 0.23, 0, dark);
    }
  if (berth.name === 'east')
    for (const side of [-1, 1]) {
      b.box(x(0.86, side, 0.36), 4.03, z(0.858), 2.9, 0.37, 0.22, 0, benches);
    }
  // Small navigation hardware sits on the pilothouse; no wake is drawn for a moored boat.
  const mastZ = z((pilotA + pilotB) * 0.5);
  b.rod([0, 7.83, mastZ], [0, 9.55, mastZ - 0.32], detailed ? 0.074 : 0.13, metal, 6);
  b.rod([-0.74, 9.05, mastZ - 0.2], [0.74, 9.05, mastZ - 0.2], 0.061, trim, 5);
  if (detailed) {
    b.cylinder(-0.72, 7.83, mastZ + 0.72, 0.2, 0.23, paint, 8);
    b.ball(-0.72, 8.14, mastZ + 0.72, 0.2, trim, 0.75, 1);
    b.rod([0.8, 7.83, mastZ], [0.8, 9.04, mastZ], 0.024, metal, 4);
    // Lettering and life rings on the bridge wings appear in the Pier 41 dockside photo.
    for (const side of [-1, 1]) {
      const qa = pilotA + 0.006,
        qb = pilotB - 0.006;
      patches.push({
        start: b.p.length / 3,
        axis: 2,
        min: side > 0 ? z(qb) : z(qa),
        max: side > 0 ? z(qa) : z(qb),
        ylo: 6.04,
        yhi: 6.43,
        kind: 2,
      });
      b.quadFacing(
        at(qa, side, 0.725, 6.04),
        at(qb, side, 0.725, 6.04),
        at(qb, side, 0.725, 6.43),
        at(qa, side, 0.725, 6.43),
        paint,
        [side, 0, 0],
      );
      const ringX = x(saloonA + 0.08, side, 0.932);
      for (let j = 0; j < 16; j++) {
        const k = (j * Math.PI) / 8,
          l = ((j + 1) * Math.PI) / 8;
        const v = (a, r) => [ringX, 5.52 + r * Math.sin(a), z(saloonA + 0.08) + r * Math.cos(a)];
        b.quadFacing(v(k, 0.27), v(l, 0.27), v(l, 0.16), v(k, 0.16), j % 4 === 0 ? trim : rgb(0xce5a31), [side, 0, 0]);
      }
      for (let j = 0; j < 7; j++) {
        const a = 0.1 + j * 0.11;
        b.rod(at(a, side, 1.005, 1.43), at(a + 0.07, side, 1.005, 1.43), 0.047, navy, 5);
      }
      for (const t of [0.25, 0.53, 0.72]) {
        const f = at(t, side, 1.014, 1.43);
        b.cylinder(f[0], f[1] - 0.32, f[2], 0.11, 0.56, rubber, 7);
      }
    }
  }
  const geom = b.geometry(),
    positions = geom.attributes.position;
  const surface = new Float32Array(positions.count * 3);
  for (const { start, axis, min, max, ylo, yhi, kind } of patches)
    for (let i = start; i < start + 6; i++) {
      surface[i * 3] = (positions.getComponent(i, axis) - min) / (max - min);
      surface[i * 3 + 1] = (positions.getY(i) - ylo) / (yhi - ylo);
      surface[i * 3 + 2] = kind;
    }
  geom.setAttribute('ferrySurface', new T.BufferAttribute(surface, 3));
  // Raise the sheer at the foredeck and rake the stem aft below it, preserving the
  // measured upper silhouette. This deformation also keeps railings and trim seated.
  for (let i = 0; i < positions.count; i++) {
    const y = positions.getY(i),
      reach = positions.getZ(i),
      t = reach / length + 0.5;
    const bow = T.MathUtils.clamp((t - 0.73) / 0.27, 0, 1) ** 2;
    positions.setY(i, y + 0.36 * bow);
    positions.setZ(i, reach - 1.42 * bow * T.MathUtils.clamp((3.72 - y) / 4.9, 0, 1));
  }
  geom.computeVertexNormals();
  geom.computeBoundingSphere();
  return geom;
}

/** Permanently moored excursion vessels. The boats switch mesh by camera range and never animate. */
export function addPier41Vessels(scene, waterY) {
  const group = new T.Group();
  group.name = 'Pier 41 moored excursion ferries';
  const material = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.63 });
  if (typeof document !== 'undefined') {
    const lettering = new T.TextureLoader().load(new URL('./vessel-lettering.webp', import.meta.url).href);
    lettering.colorSpace = T.SRGBColorSpace;
    material.onBeforeCompile = (shader) => {
      shader.uniforms.ferryMark = { value: lettering };
      shader.vertexShader =
        'attribute vec3 ferrySurface; varying vec3 vFerry;\n' +
        shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvFerry=ferrySurface;');
      shader.fragmentShader =
        'varying vec3 vFerry; uniform sampler2D ferryMark;\n' +
        shader.fragmentShader
          .replace(
            '#include <color_fragment>',
            `#include <color_fragment>
          bool glazing=vFerry.z>.5 && vFerry.z<1.5;
          if(glazing){
            float upper=smoothstep(.12,.96,vFerry.y);
            float pane=.5+.5*sin(vFerry.x*7.+vFerry.y*3.);
            diffuseColor.rgb=diffuseColor.rgb*(.63+.53*upper)+vec3(.018,.029,.037)*(upper+.30*pane);
          } else if(vFerry.z>1.5) diffuseColor.rgb=texture2D(ferryMark,clamp(vFerry.xy,0.,1.)).rgb;`,
          )
          .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nif(glazing)roughnessFactor=.19;')
          .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nif(glazing)metalnessFactor=.24;');
    };
    material.addEventListener('dispose', () => lettering.dispose());
  }
  for (const berth of berths) {
    const [sx, sz] = berth.stern,
      [bx, bz] = berth.bow;
    const length = Math.hypot(bx - sx, bz - sz);
    const lod = new T.LOD();
    lod.name = 'Pier 41 ' + berth.name + ' berth ferry';
    lod.position.set((sx + bx) / 2, waterY, (sz + bz) / 2);
    lod.rotation.y = Math.atan2(bx - sx, bz - sz);
    for (const [detailed, distance] of [
      [true, 0],
      [false, 220],
    ]) {
      const mesh = new T.Mesh(vesselGeometry(berth, length, detailed), material);
      mesh.name = lod.name + (detailed ? ' close' : ' distant');
      mesh.receiveShadow = detailed;
      lod.addLevel(mesh, distance, 0.12);
    }
    lod.addLevel(new T.Group(), 2400, 0.1);
    group.add(lod);
  }
  scene.add(group);
  return group;
}
