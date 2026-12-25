// The F line's tracks north of the streetcars' own block (track-line.mjs): two tracks in a bed of small stones, the
// paving beside them, and the overhead wires on blue poles between the palms. No streetcar runs here yet.
//
// The bed lies on the raised median and drops to the road at each crossing, where only the rails go on. It has the
// streetcar block's stone shader and colors, so it needs no new program and no picture. Not on Low.
import * as T from 'three';
import { SPEC } from '../streetcar/layout.mjs';
import { paveTrackway } from '../streetcar/cobbles.mjs';
import { TRACK_RGB } from '../streetcar/track-view.js';
import { CURB_BASE_LIFT, CURB_HEIGHT, CURB_WIDTH } from '../curbs.mjs';
import { createTrackLine, EDGE, MIN_WIDTH, STEP } from './track-line.mjs';

/** The stones lie this far above the curb strips they cover, the rails of a crossing this far above the road. */
const LIFT = 0.02, ROAD_RAIL = 0.055;
/** Stations in one mesh (200 m), so that what is behind the camera is not drawn. */
const CHUNK = 80, SEEN_M = 900;
const POLE_EVERY = 14, WIRE_M = 5.6, ARM_M = 6.25;
const paving = (() => { const c = new T.Color('#ada595'); return [c.r, c.g, c.b]; })();

/**
 * Heights and paving of every station. `ground(x, z)`: the drawn ground. `raised(x, z)`: whether the median curb stands
 * there, so the bed stops at each crossing.
 */
export function trackProfile(line, ground, raised) {
  const at = (r, d) => { const [x, z] = line.place(r, d); return ground(x, z) + CURB_BASE_LIFT; };
  const rows = line.stations.map((r) => {
    const [x, z] = line.place(r, 1.2), up = r.width >= MIN_WIDTH && raised(x, z);
    return { ...r, up, y: [at(r, EDGE), at(r, r.bed), at(r, Math.max(r.bed, r.width - CURB_WIDTH))] };
  });
  // A crossing's rounded ends leave a single raised station here and there: the bed starts with the third.
  const long = rows.map((r, i) => r.up && [-2, -1, 1, 2].filter((k) => rows[i + k]?.up).length >= 2);
  // The drawn ground has small dents that a track bed does not have.
  return rows.map((r, i) => ({ ...r, up: long[i], base: r.y.map((y, k) => {
    const near = [rows[i - 1]?.y[k] ?? y, y, rows[i + 1]?.y[k] ?? y];
    return Math.max(y, (near[0] + near[1] + near[2]) / 3);
  }) }));
}

class Buffer {
  p = []; c = []; lane = [];
  quad(a, b, c, d, color, lanes = null) {
    [a, b, c, a, c, d].forEach((v, k) => {
      this.p.push(...v); this.c.push(...color);
      this.lane.push(...(lanes ? lanes[[0, 1, 2, 0, 2, 3][k]] : [0, 0]));
    });
  }
  tube(a, b, radius, color, sides) {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], m = Math.hypot(...u) || 1, [ux, uy, uz] = u.map((v) => v / m);
    const ref = Math.abs(uy) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    let v = [uy * ref[2] - uz * ref[1], uz * ref[0] - ux * ref[2], ux * ref[1] - uy * ref[0]];
    const n = Math.hypot(...v); v = v.map((q) => q / n);
    const w = [uy * v[2] - uz * v[1], uz * v[0] - ux * v[2], ux * v[1] - uy * v[0]];
    const ring = (o, k) => { const t = 2 * Math.PI * k / sides, s = Math.sin(t), c = Math.cos(t); return o.map((q, i) => q + radius * (v[i] * c + w[i] * s)); };
    for (let k = 0; k < sides; k++) this.quad(ring(a, k), ring(a, k + 1), ring(b, k + 1), ring(b, k), color);
  }
  geometry() {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(this.p, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(this.c, 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(this.lane, 2));
    g.computeVertexNormals(); g.computeBoundingSphere();
    return g;
  }
}

/** Height of the drawn bed (or of the road, at a crossing) at `d` of a profile row. */
function topOf(row, d, extra = 0) {
  const [a, b, c] = row.base, end = Math.max(row.bed + 0.01, row.width - CURB_WIDTH);
  const y = d <= row.bed ? a + (b - a) * (d - EDGE) / (row.bed - EDGE) : b + (c - b) * Math.min(1, (d - row.bed) / (end - row.bed));
  return y + (row.up ? CURB_HEIGHT + LIFT : ROAD_RAIL) + extra;
}

export function trackGeometry(line, rows, from, to) {
  const b = new Buffer(), at = (r, d, y = 0) => { const [x, z] = line.place(r, d); return [x, topOf(r, d, y), z]; };
  const strip = (p, q, d0, d1, y, color, lanes = null) => b.quad(at(p, d1(p), y), at(p, d0(p), y), at(q, d0(q), y), at(q, d1(q), y), color, lanes);
  const g = SPEC.gauge / 2;
  for (let i = from; i < to; i++) {
    const p = rows[i], q = rows[i + 1];
    if (p.width < MIN_WIDTH || q.width < MIN_WIDTH) continue;
    if (p.up && q.up) {
      // The shader reads meters across the bed from its bay-side edge, in the streetcar block's own numbers.
      const lane = (r, d) => [SPEC.slabEast - (d - EDGE), r.s];
      strip(p, q, () => EDGE, (r) => r.bed, 0, TRACK_RGB.slab, [lane(p, p.bed), lane(p, EDGE), lane(q, EDGE), lane(q, q.bed)]);
      const inner = (r) => Math.max(r.bed, r.width - CURB_WIDTH + 0.05);
      if (inner(p) - p.bed > 0.05 || inner(q) - q.bed > 0.05) strip(p, q, (r) => r.bed, inner, -0.012, paving);
    } else if (p.up !== q.up) {
      // The end face of the bed.
      const up = p.up ? p : q, low = -CURB_HEIGHT - LIFT;
      b.quad(at(up, EDGE), at(up, up.bed), at(up, up.bed, low), at(up, EDGE, low), TRACK_RGB.slabSide);
    }
    for (const k of [0, 1]) for (const side of [-1, 1]) {
      const head = (r) => r.tracks[k] + side * g, groove = (r) => r.tracks[k] + side * (g - 0.0625);
      strip(p, q, (r) => groove(r) - 0.0225, (r) => groove(r) + 0.0225, 0.004, TRACK_RGB.groove);
      strip(p, q, (r) => head(r) - 0.036, (r) => head(r) + 0.036, 0.006, TRACK_RGB.rail);
    }
  }
  return b;
}

/** Poles stand in the palm row, halfway between two palms where there are some. */
export function polePlaces(rows, palms, line) {
  const taken = palms.map(([x, z]) => line.local(x, z)).filter(Boolean).map((l) => l.station.s);
  const out = [];
  let last = -Infinity;
  rows.forEach((r, i) => {
    if (!r.up || !r.row || i - last < POLE_EVERY || taken.some((s) => Math.abs(s - r.s) < 6)) return;
    last = i; out.push(i);
  });
  return out;
}

export function overheadGeometry(line, rows, poles, from, to) {
  const b = new Buffer(), at = (r, d, y) => { const [x, z] = line.place(r, d); return [x, topOf(r, d) + y, z]; };
  for (const i of poles) {
    if (i < from || i >= to) continue;
    const r = rows[i], foot = at(r, r.row, -0.1), top = [foot[0], foot[1] + ARM_M + 0.45, foot[2]], arm = foot[1] + ARM_M;
    b.tube(foot, top, 0.13, TRACK_RGB.pole, 8);
    b.tube(foot, [foot[0], foot[1] + 0.9, foot[2]], 0.2, TRACK_RGB.pole, 8);
    const end = at(r, r.tracks[0] - 0.6, 0);
    b.tube([foot[0], arm, foot[2]], [end[0], arm, end[2]], 0.05, TRACK_RGB.pole, 6);
    b.tube([foot[0], arm + 0.45, foot[2]], [foot[0] + (end[0] - foot[0]) * 0.5, arm, foot[2] + (end[2] - foot[2]) * 0.5], 0.022, TRACK_RGB.pole, 4);
    for (const d of r.tracks) { const w = at(r, d, WIRE_M); b.tube([w[0], arm, w[2]], w, 0.012, TRACK_RGB.wire, 4); }
  }
  // The wires go straight over the dips at the crossings.
  const last = Math.min(to, rows.length - 1);
  for (let i = from; i < last; i += 2) {
    const p = rows[i], q = rows[Math.min(last, i + 2)];
    for (const k of [0, 1]) {
      const h = (r) => WIRE_M - (r.up ? 0 : ROAD_RAIL - CURB_HEIGHT - LIFT);
      b.tube(at(p, p.tracks[k], h(p)), at(q, q.tracks[k], h(q)), 0.012, TRACK_RGB.wire, 3);
    }
  }
  return b;
}

/** Adds the tracks and gives their height and poles to `streetcars`, as street-row-2 does. */
export function addTrackBed(scene, { streetcars, roads, ground, raised, palms = [], low = false, params = null }) {
  const search = params ?? new URLSearchParams(typeof location === 'undefined' ? '' : location.search);
  const line = low || search.get('trackBed') === '0' ? null : createTrackLine(roads);
  if (!line || !streetcars) return null;
  const rows = trackProfile(line, ground, raised), poles = polePlaces(rows, palms, line);
  const material = paveTrackway(new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0.08, side: T.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
  const wire = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.1, side: T.DoubleSide });
  const group = new T.Group();
  group.name = 'embarcadero-track-bed';
  const parts = [];
  for (let from = 0; from < rows.length - 1; from += CHUNK) {
    const to = Math.min(rows.length - 1, from + CHUNK);
    const bed = new T.Mesh(trackGeometry(line, rows, from, to).geometry(), material);
    bed.name = 'embarcadero-tracks'; bed.receiveShadow = true;
    const over = new T.Mesh(overheadGeometry(line, rows, poles, from, to).geometry(), wire);
    over.name = 'embarcadero-track-wires';
    const r = rows[from + to >> 1];
    parts.push({ x: r.x, z: r.z, meshes: [bed, over] });
    group.add(bed, over);
  }
  scene.add(group);

  /** Height above the road: the bed covers the low paving between the two curb strips. */
  const contact = (x, z) => {
    const l = line.local(x, z);
    if (!l) return 0;
    const r = rows[Math.round(l.i)];
    return r.up && l.d > 0 && l.d < r.width ? CURB_HEIGHT : 0;
  };
  const islands = streetcars.contact, near = streetcars.nearby, view = streetcars.view;
  streetcars.contact = (x, z) => islands(x, z) || contact(x, z);
  const solid = poles.map((i) => { const [x, z] = line.place(rows[i], rows[i].row); return { x, z, r: 0.16, person: false }; });
  if (near) streetcars.nearby = (car) => {
    const c = near(car);
    for (const p of solid) if (Math.abs(car.x - p.x) < 30 && Math.abs(car.z - p.z) < 30) c.push(p);
    return c;
  };
  if (view) streetcars.view = (car, ...rest) => {
    for (const p of parts) { const seen = Math.hypot(car.x - p.x, car.z - p.z) < SEEN_M; for (const m of p.meshes) m.visible = seen; }
    return view(car, ...rest);
  };
  return { group, contact, poles: solid, info: () => ({ meters: rows.filter((r) => r.up).length * STEP, poles: solid.length,
    triangles: parts.reduce((n, p) => n + p.meshes.reduce((m, o) => m + o.geometry.attributes.position.count / 3, 0), 0) }) };
}
