// Offline wheel faces for the authored fleet. Radius, bead and offset are read
// from the donor tyre so the rolling radius and four animation pivots stay put.
import { Vector3 } from 'three';

// Pairs, angular spread at the rim, sweep, half-width, extra bead radius (m).
const designs = {
  sedan: [5, 0.2, 0.035, 0.066, 0.016],
  'compact-hatch': [4, 0.23, 0.155, 0.09, 0.014],
  'utility-suv': [6, 0.15, 0.0, 0.075, 0.014],
  'short-pickup': [5, 0.125, 0.0, 0.099, 0.01],
  'cargo-van': [4, 0.17, 0.015, 0.115, 0.008],
  'cargo-van-rack': [4, 0.17, 0.015, 0.115, 0.008],
};

// The fastback has ten swept turbine vanes. The crossover has five broad
// shields with two polished edges. Each cover is 96 + 120 = 216 triangles.
const aero = {
  'bay-fastback': { lift: 0.019, vanes: 10, sweep: 0.39 },
  'bay-crossover': { lift: 0.014, vanes: 5, sweep: 0.12 },
};

function aeroFace({ vanes, sweep }, point, face, ring) {
  ring(20, 0, 0.93, -0.012, -0.014, 5); // recessed disc behind the cut-outs
  ring(20, 0.93, 1, -0.014, 0.003, 73);
  ring(12, 0, 0.16, 0.004, 0.004, 12);
  ring(12, 0.16, 0.21, 0.004, 0.002, 158);

  const turbine = vanes === 10;
  const pitch = (2 * Math.PI) / vanes;
  const shades = turbine ? [25, 224, 47] : [58, 232, 22, 29, 157, 15];
  for (let i = 0; i < vanes; i++) {
    // Follow each vane from the hub, over the camber of the disc, into the lip.
    // Fractions are measured across one pitch, so the open sectors never overlap.
    function row(radius, turn, depth, spread) {
      const at = (fraction, bevel) => point(radius, pitch * (i + spread * fraction) + turn, depth + bevel);
      return turbine
        ? [at(0, -0.003), at(0.51, 0), at(0.65, 0.001), at(0.8, -0.008)]
        : [at(0, -0.009), at(0.05, -0.001), at(0.15, 0), at(0.43, 0), at(0.69, 0), at(0.74, 0.001), at(0.82, -0.009)];
    }
    const rows = [
      row(0.18, 0, 0, 1.12),
      row(0.58, sweep * 0.43, 0.004, 1),
      row(0.974, sweep, -0.002, turbine ? 0.78 : 0.9),
    ];
    for (let k = 1; k < rows.length; k++) {
      const a = rows[k - 1],
        b = rows[k];
      shades.forEach((shade, j) => face(shade, a[j], b[j], b[j + 1], a[j + 1]));
    }
  }
}

function pairedFace([pairs, spread, sweep, width], near, point, face, ring) {
  if (near) {
    ring(48, 0, 0.88, -0.058, -0.058, 13); // brake disc behind the spokes
    ring(48, 0.88, 0.91, -0.058, -0.009, 22); // dark barrel
    ring(48, 0.91, 0.935, -0.009, -0.001, 110);
    ring(48, 0.935, 0.985, -0.001, 0, 235);
    ring(48, 0.985, 1, 0, -0.005, 150);
    ring(24, 0, 0.125, -0.002, -0.002, 55);
    ring(24, 0.125, 0.148, -0.002, 0.002, 238);
    ring(24, 0.148, 0.242, 0.002, -0.001, 83);
    ring(24, 0.242, 0.261, -0.001, -0.015, 25);
    for (let i = 0; i < 5; i++) {
      const offset = point(0.197, (i * 2 * Math.PI) / 5, 0);
      offset.x = 0;
      for (let j = 0; j < 6; j++) {
        const bolt = (k) => point(0.028, (k * Math.PI) / 3, 0.002).add(offset);
        face(14, point(0, 0, 0.003).add(offset), bolt(j), bolt(j + 1));
      }
    }
  } else {
    ring(22, 0, 0.9, -0.065, -0.065, 13);
    ring(22, 0.9, 0.9, -0.065, -0.002, 24);
    ring(22, 0.9, 1, -0.002, 0, 225);
    ring(12, 0, 0.265, -0.001, 0, 140);
  }
  // Paired blades, each with a diamond-cut face, angled shoulders and black returns.
  for (let i = 0; i < pairs; i++)
    for (const branch of [-1, 1]) {
      const origin = (i * 2 * Math.PI) / pairs;
      function section(r, angle, half, depth) {
        const at = (w, z) => point(r, origin + angle + w * half, depth + z);
        return near
          ? [at(-1.25, -0.031), at(-1.25, -0.005), at(-1, 0), at(1, 0), at(1.25, -0.005), at(1.25, -0.031)]
          : [at(-1, -0.028), at(-1, 0), at(1, 0), at(1, -0.028)];
      }
      const rows = [section(0.225, branch * 0.155, 0.145, -0.004)];
      if (near) rows.push(section(0.55, branch * spread * 0.7 + sweep * 0.3, width * 1.1, 0.004));
      rows.push(section(0.954, branch * spread + sweep, width * 0.74, -0.003));
      const shades = near ? [16, 109, 249, 165, 16] : [25, 240, 25];
      for (let k = 1; k < rows.length; k++) {
        const a = rows[k - 1],
          b = rows[k];
        shades.forEach((shade, j) => face(shade, a[j], b[j], b[j + 1], a[j + 1]));
      }
    }
}

function wheelFace(rim, tyre, side, family, near) {
  const lift = aero[family]?.lift ?? designs[family][4];
  const rubber = tyre.getAttribute('POSITION').getArray();
  let bore = Infinity,
    edge = 0,
    radius = 0;
  for (let i = 0; i < rubber.length; i += 3) {
    const r = Math.hypot(rubber[i + 1], rubber[i + 2]);
    if (side * rubber[i] > 0 && r < bore) {
      bore = r;
      edge = side * rubber[i];
    }
    radius = Math.max(radius, r);
  }
  // Ease the bead out to the new lip, keeping the shoulder and tread intact.
  for (let i = 0; i < rubber.length; i += 3) {
    const r = Math.hypot(rubber[i + 1], rubber[i + 2]);
    const scale = 1 + (lift * Math.max(0, (radius - r) / (radius - bore))) / r;
    rubber[i + 1] *= scale;
    rubber[i + 2] *= scale;
  }
  const R = bore + lift + 0.005,
    x = edge + 0.004;
  const positions = [],
    normals = [],
    colors = [],
    indices = [];
  const point = (r, angle, depth) => new Vector3(side * (x + depth), R * r * Math.cos(angle), R * r * Math.sin(angle));
  function face(shade, a, b, c, d) {
    const n = new Vector3().subVectors(b, a).cross(new Vector3().subVectors(c, a)).normalize().multiplyScalar(side);
    const i = positions.length / 3;
    for (const v of d ? [a, b, c, d] : [a, b, c]) {
      positions.push(v.x, v.y, v.z);
      normals.push(...n.toArray().map((k) => Math.round(k * 32767)));
      colors.push(shade, shade, shade);
    }
    if (side > 0) {
      indices.push(i, i + 1, i + 2);
      if (d) indices.push(i, i + 2, i + 3);
    } else {
      indices.push(i, i + 2, i + 1);
      if (d) indices.push(i, i + 3, i + 2);
    }
  }
  // Lathe in the wheel's local YZ plane. Increasing radius faces outwards.
  function ring(n, inner, outer, depth, end, shade) {
    for (let i = 0; i < n; i++) {
      const a = (2 * Math.PI * i) / n,
        b = (2 * Math.PI * (i + 1)) / n;
      face(
        shade,
        point(inner, a, depth),
        point(outer, a, end),
        point(outer, b, end),
        inner ? point(inner, b, depth) : null,
      );
    }
  }
  if (aero[family]) aeroFace(aero[family], point, face, ring);
  else pairedFace(designs[family], near, point, face, ring);

  // The two axles share one mesh per side. Reuse its accessors and draw call.
  rim.getAttribute('POSITION').setArray(new Float32Array(positions));
  rim.getAttribute('NORMAL').setArray(new Int16Array(normals)).setNormalized(true);
  rim.getIndices().setArray(new Uint16Array(indices));
  const color = rim.getAttribute('TEXCOORD_0');
  rim.setAttribute('TEXCOORD_0', null);
  color.setType('VEC3').setArray(new Uint8Array(colors)).setNormalized(true);
  rim.setAttribute('COLOR_0', color);
  rim.getAttribute('TANGENT').dispose();
  rim
    .getMaterial()
    .setBaseColorTexture(null)
    .setMetallicRoughnessTexture(null)
    .setNormalTexture(null)
    .setOcclusionTexture(null)
    .setBaseColorFactor([0.87, 0.9, 0.94, 1])
    .setMetallicFactor(0.5)
    .setRoughnessFactor(0.27);
}

export function modernWheels(doc, family, tier) {
  if ((!designs[family] && !aero[family]) || !['near', 'mid'].includes(tier)) return;
  for (const hub of doc
    .getRoot()
    .listNodes()
    .filter((node) => /^wheel_F[LR]$/.test(node.getName()))) {
    const part = (name) =>
      hub
        .listChildren()
        .find((n) => n.getName() === name)
        .getMesh()
        .listPrimitives()[0];
    wheelFace(part('wheel_rim'), part('wheel_tyre'), Math.sign(hub.getTranslation()[0]), family, tier === 'near');
  }
}
