// The gate of Presidio Terrace: two tall rusticated stone piers either side of the roadway with iron lanterns on
// their caps, smaller piers past the sidewalk openings, low walls out toward the lots, black iron gate leaves standing
// open along the curbs, and the guard's booth (white panelled wood, glazed all round, a copper hip roof) inside the
// gate on the north side. Original stylised architecture after photographs of the entrance (see README.md).
// Three materials: stone and painted parts (vertex colours), the booth's glass, the lanterns' glass (lit at night).
import * as T from 'three';
import { fcUniforms } from '../../src/render/materials.ts';
import { BOOTH, GATE_TURN, LEAVES, MAIN_PIERS, MOUTH, SIDE_PIERS, WALLS, gatePoint } from './site.mjs';

const lin = (hex) => { const c = new T.Color(hex); return [c.r, c.g, c.b]; };
const STONE = lin(0xb9b0a0), STONE_DARK = lin(0x8f8778), STONE_CAP = lin(0xc9c1b2);
const IRON = lin(0x16171a), GILT = lin(0x8a7240);
const PAINT = lin(0xece7dc), PAINT_SHADE = lin(0xcfc9bc), COPPER = lin(0x5f8f7f), DOOR = lin(0x23412f), FLOOR = lin(0x6f6a62);

/** Flat-shaded triangles with a colour, in the gate's frame (x along the road, z to its north side). */
class Builder {
  constructor() { this.p = []; this.n = []; this.c = []; }
  tri(a, b, c, col) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    for (const p of [a, b, c]) { this.p.push(...p); this.n.push(nx, ny, nz); this.c.push(...col); }
  }
  quad(a, b, c, d, col) { this.tri(a, b, c, col); this.tri(a, c, d, col); }
  /** An upright box [x0, x1] x [y0, y1] x [z0, z1]; `skip` leaves out faces ('b' bottom, 't' top). */
  box(x0, x1, y0, y1, z0, z1, col, top = col, skip = 'b') {
    const P = (x, y, z) => [x, y, z];
    if (!skip.includes('t')) this.quad(P(x0, y1, z0), P(x0, y1, z1), P(x1, y1, z1), P(x1, y1, z0), top);
    if (!skip.includes('b')) this.quad(P(x0, y0, z0), P(x1, y0, z0), P(x1, y0, z1), P(x0, y0, z1), col);
    this.quad(P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1), col);
    this.quad(P(x1, y0, z0), P(x0, y0, z0), P(x0, y1, z0), P(x1, y1, z0), col);
    this.quad(P(x1, y0, z1), P(x1, y0, z0), P(x1, y1, z0), P(x1, y1, z1), col);
    this.quad(P(x0, y0, z0), P(x0, y0, z1), P(x0, y1, z1), P(x0, y1, z0), col);
  }
  /** A box centred at (x, z), w along x, d along z. */
  block(x, z, w, d, y0, y1, col, top = col, skip = 'b') { this.box(x - w / 2, x + w / 2, y0, y1, z - d / 2, z + d / 2, col, top, skip); }
  /** A four-sided pyramid (hip roof or pier cap) over [x0, x1] x [z0, z1] from y0 to an apex ridge at y1. */
  hip(x0, x1, z0, z1, y0, y1, col, ridge = 0) {
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, a = [cx - ridge, y1, cz], b = [cx + ridge, y1, cz];
    this.quad([x0, y0, z1], [x1, y0, z1], b, a, col);
    this.quad([x1, y0, z0], [x0, y0, z0], a, b, col);
    this.tri([x1, y0, z1], [x1, y0, z0], b, col);
    this.tri([x0, y0, z0], [x0, y0, z1], a, col);
  }
  geometry() {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new T.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(this.c, 3));
    g.computeBoundingSphere();
    return g;
  }
  get triangles() { return this.p.length / 9; }
}

/** The lanterns' glass gives light at night (the shared fcNight of src/render/materials.ts). */
function glowAtNight(material, k) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.fcNight = fcUniforms.fcNight;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float fcNight;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n  totalEmissiveRadiance += vec3(1.0, 0.84, 0.6) * (0.04 + fcNight * ${k.toFixed(2)});`);
  };
  material.customProgramCacheKey = () => 'presidio-terrace-lantern:' + k;
  return material;
}

/** A rusticated pier: plinth, shaft with sunk joints every course, a moulded cap. Returns the cap's top. */
function pier(B, [u0, u1, t0, t1], y, height, big) {
  const cx = (u0 + u1) / 2, cz = (t0 + t1) / 2, w = u1 - u0, d = t1 - t0;
  B.block(cx, cz, w + 0.16, d + 0.16, y - 0.3, y + 0.42, STONE_DARK, STONE_CAP);
  B.block(cx, cz, w + 0.06, d + 0.06, y + 0.42, y + 0.52, STONE_CAP);
  const course = big ? 0.42 : 0.38;
  let at = y + 0.52;
  while (at < y + height - 0.05) {
    const top = Math.min(y + height, at + course);
    B.block(cx, cz, w, d, at, top - 0.035, STONE, STONE, 'bt');
    B.block(cx, cz, w - 0.05, d - 0.05, top - 0.035, top, STONE_DARK, STONE_DARK, 'bt'); // the sunk joint
    at = top;
  }
  const y1 = y + height;
  B.block(cx, cz, w + 0.1, d + 0.1, y1, y1 + 0.1, STONE_CAP);
  B.block(cx, cz, w + 0.26, d + 0.26, y1 + 0.1, y1 + 0.3, STONE_CAP);
  B.hip(cx - (w + 0.2) / 2, cx + (w + 0.2) / 2, cz - (d + 0.2) / 2, cz + (d + 0.2) / 2, y1 + 0.3, y1 + (big ? 0.62 : 0.5), STONE_CAP);
  return y1 + (big ? 0.62 : 0.5);
}

/** An iron lantern on a pier: a short post, a cage, the glass (its own mesh), a finial. */
function lantern(B, glass, cx, cz, y) {
  B.block(cx, cz, 0.16, 0.16, y - 0.1, y + 0.38, IRON);
  B.block(cx, cz, 0.42, 0.42, y + 0.38, y + 0.45, IRON);
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) B.block(cx + sx * 0.19, cz + sz * 0.19, 0.04, 0.04, y + 0.45, y + 1.0, IRON);
  glass.block(cx, cz, 0.34, 0.34, y + 0.45, y + 1.0, [1, 0.96, 0.86], [1, 0.96, 0.86], 'bt');
  B.hip(cx - 0.27, cx + 0.27, cz - 0.27, cz + 0.27, y + 1.0, y + 1.22, IRON);
  B.block(cx, cz, 0.05, 0.05, y + 1.2, y + 1.36, GILT);
}

/** An open gate leaf of bars and rails, standing along the curb: from u0 to u1 at t. */
function leaf(B, { u0, u1, t, height }, y) {
  const z = t, top = y + height;
  B.block((u0 + u1) / 2, z, u1 - u0, 0.06, y + 0.12, y + 0.2, IRON);
  B.block((u0 + u1) / 2, z, u1 - u0, 0.06, y + 0.95, y + 1.02, IRON);
  B.block((u0 + u1) / 2, z, u1 - u0, 0.06, top - 0.45, top - 0.38, IRON);
  for (let u = u0 + 0.06; u <= u1 - 0.03; u += 0.14) {
    const crest = top - 0.12 + 0.18 * Math.sin(Math.PI * (u - u0) / (u1 - u0)); // the arched top
    B.block(u, z, 0.025, 0.025, y + 0.12, crest, IRON);
    B.block(u, z, 0.05, 0.05, crest, crest + 0.06, GILT); // the spear points
  }
  for (const u of [u0 + 0.03, u1 - 0.03]) B.block(u, z, 0.07, 0.07, y + 0.05, top + 0.12, IRON);
}

/** The booth: a plinth, panelled base, glass on every side between posts, a cornice and a copper hip roof. */
function booth(B, glass, [u0, u1, t0, t1], y, height) {
  const w = u1 - u0, d = t1 - t0, cx = (u0 + u1) / 2, cz = (t0 + t1) / 2;
  B.block(cx, cz, w + 0.12, d + 0.12, y - 0.3, y + 0.15, STONE_DARK, STONE_CAP);
  B.block(cx, cz, w, d, y + 0.15, y + 1.05, PAINT, PAINT, 'b');
  // raised panels on the base, round the booth
  for (const s of [-1, 1]) {
    for (let k = 0; k < 3; k++) {
      const u = u0 + w * (k + 0.5) / 3;
      B.block(u, cz + s * (d / 2 + 0.012), w / 3 - 0.18, 0.025, y + 0.32, y + 0.88, PAINT_SHADE);
    }
    const t = t0 + d / 2 + s * d * 0.25;
    B.block(cx + s * (w / 2 + 0.012), t, 0.025, d / 2 - 0.18, y + 0.32, y + 0.88, PAINT_SHADE);
  }
  // the glass band and its posts
  const g0 = y + 1.05, g1 = y + height - 0.32;
  glass.block(cx, cz, w - 0.04, d - 0.04, g0, g1, [0.3, 0.36, 0.38], [0.3, 0.36, 0.38], 'bt');
  for (const [px, pz] of [[u0, t0], [u1, t0], [u1, t1], [u0, t1], [cx, t0], [cx, t1], [u0, cz], [u1, cz]]) B.block(px, pz, 0.09, 0.09, g0, g1, PAINT);
  B.block(cx, cz, w + 0.04, d + 0.04, g0 - 0.06, g0 + 0.02, PAINT); // the sill
  // the door on the east face, toward Arguello (the guard stands beside it)
  B.block(u0 - 0.012, cz - 0.1, 0.03, 0.78, y + 0.15, g1 - 0.02, DOOR);
  // cornice, eaves and roof
  B.block(cx, cz, w + 0.08, d + 0.08, g1, g1 + 0.2, PAINT);
  B.block(cx, cz, w + 0.34, d + 0.34, g1 + 0.2, g1 + 0.3, PAINT_SHADE);
  B.hip(cx - (w + 0.34) / 2, cx + (w + 0.34) / 2, cz - (d + 0.34) / 2, cz + (d + 0.34) / 2, g1 + 0.3, g1 + 1.0, COPPER, 0.25);
  B.block(cx, cz, 0.08, 0.08, g1 + 0.95, g1 + 1.22, GILT);
  // a lamp over the door and the floor inside
  glass.block(u0 - 0.1, cz + 0.5, 0.14, 0.14, g1 - 0.35, g1 - 0.12, [1, 0.95, 0.82], [1, 0.95, 0.82], 'b');
  B.block(cx, cz, w - 0.1, d - 0.1, y + 0.15, y + 0.17, FLOOR);
}

/** The gate, in a group set on the road's frame. `ground(x, z)` is the drawn ground. */
export function buildGate({ ground, shadows = true }) {
  const B = new Builder(), glass = new Builder(), lamps = new Builder();
  const at = (u, t) => { const [x, z] = gatePoint(u, t); return ground(x, z); };
  const low = (plan) => Math.min(at(plan[0], plan[2]), at(plan[1], plan[2]), at(plan[1], plan[3]), at(plan[0], plan[3]));
  for (const p of MAIN_PIERS) {
    const y = low(p.plan), top = pier(B, p.plan, y, p.height, true);
    lantern(B, lamps, (p.plan[0] + p.plan[1]) / 2, (p.plan[2] + p.plan[3]) / 2, top);
  }
  for (const p of SIDE_PIERS) {
    const y = low(p.plan), top = pier(B, p.plan, y, p.height, false);
    B.block((p.plan[0] + p.plan[1]) / 2, (p.plan[2] + p.plan[3]) / 2, 0.36, 0.36, top - 0.02, top + 0.12, STONE_CAP);
  }
  for (const w of WALLS) {
    const [u0, u1, t0, t1] = w.plan, y = low(w.plan);
    B.box(u0 - 0.06, u1 + 0.06, y - 0.3, y + 0.25, t0, t1, STONE_DARK, STONE_CAP);
    B.box(u0, u1, y + 0.25, y + w.height - 0.12, t0, t1, STONE);
    B.box(u0 - 0.08, u1 + 0.08, y + w.height - 0.12, y + w.height, t0, t1, STONE_CAP);
  }
  for (const l of LEAVES) leaf(B, l, at((l.u0 + l.u1) / 2, l.t));
  booth(B, glass, BOOTH.plan, low(BOOTH.plan), BOOTH.height);

  const group = new T.Group();
  group.name = 'presidio terrace gate';
  group.position.set(MOUTH.x, 0, MOUTH.z);
  group.rotation.y = GATE_TURN;
  const solid = new T.MeshStandardMaterial({ name: 'presidio-terrace:stone', vertexColors: true, roughness: 0.82, metalness: 0 });
  const pane = new T.MeshStandardMaterial({ name: 'presidio-terrace:glass', vertexColors: true, roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.4, depthWrite: false });
  const light = glowAtNight(new T.MeshStandardMaterial({ name: 'presidio-terrace:lantern', vertexColors: true, roughness: 0.2, metalness: 0 }), 2.4);
  const meshes = [[B, solid, 'stone'], [glass, pane, 'glass'], [lamps, light, 'lanterns']].map(([b, m, name]) => {
    const mesh = new T.Mesh(b.geometry(), m);
    mesh.name = 'presidio-terrace:' + name;
    mesh.castShadow = shadows && name === 'stone';
    mesh.receiveShadow = name === 'stone';
    group.add(mesh);
    return mesh;
  });
  // (local coordinates are the gate's frame; heights are already world heights)
  return { group, triangles: B.triangles + glass.triangles + lamps.triangles, meshes, materials: [solid, pane, light] };
}
