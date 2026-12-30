// The ramp from Merchant Rd up to the Golden Gate Bridge as it is drawn: a plain road on a wall, rails on both sides,
// arrows on it. Only there during the last stage of the heist. (The bridge itself is the city's: gg-air.)
import * as T from 'three';
import { RAMP_HALF, DECK, FINISH, fromBridge, modelHeight } from './deck.mjs';
import { ROUTE } from './plan.mjs';

const LANE = 2.1; // metres right of a street's middle
const LIFT = .16; // over the simulated road, as the city's own streets are drawn

export function createDeckView(deck, ground) {
  const pos = [], color = [], index = [], c = new T.Color();
  const point = (x, y, z, hex) => { c.set(hex); pos.push(x, y, z); color.push(c.r, c.g, c.b); return pos.length / 3 - 1; };
  const quad = (a, b, d, e) => index.push(a, b, d, d, b, e);
  const ribbon = (row) => { for (let i = 0; i < deck.ramp.length - 1; i++) { const a = row(deck.ramp[i], i), b = row(deck.ramp[i + 1], i + 1); if (a && b) quad(a[0], b[0], a[1], b[1]); } };
  const at = (p, side, y, hex) => point(p.x + Math.cos(p.heading) * side, y, p.z + Math.sin(p.heading) * side, hex);
  const band = (from, to, hex, up = LIFT, only = () => true) => ribbon((p, i) => (only(i) ? [at(p, from, p.y + up, hex), at(p, to, p.y + up, hex)] : null));
  band(-RAMP_HALF - .3, RAMP_HALF + .3, '#4a4c4f');
  for (const s of [-1, 1]) band(s * (RAMP_HALF - .7), s * (RAMP_HALF - .55), '#d8d4c8', LIFT + .02);
  band(-.09, .09, '#d9a52a', LIFT + .02, (i) => i % 4 < 2);
  // the walls it stands on, and a rail in the bridge's own color
  for (const s of [-1, 1]) {
    const e = s * (RAMP_HALF + .3), open = (p) => p.s < 30;
    ribbon((p) => { const x = p.x + Math.cos(p.heading) * e, z = p.z + Math.sin(p.heading) * e; return [at(p, e, Math.min(p.y, ground(x, z)) - .8, '#8d8779'), at(p, e, p.y + LIFT, '#a49d8d')]; });
    ribbon((p) => (open(p) ? null : [at(p, e, p.y + LIFT, '#b0472f'), at(p, e, p.y + LIFT + .34, '#b0472f')]));
    ribbon((p) => (open(p) ? null : [at(p, e, p.y + LIFT + .8, '#c04a30'), at(p, e, p.y + LIFT + 1.05, '#c04a30')]));
    for (const p of deck.ramp) if (!open(p)) { const a = at(p, e - .08, p.y + LIFT, '#b0472f'), b = at(p, e + .08, p.y + LIFT, '#b0472f'), d = at(p, e - .08, p.y + LIFT + 1.05, '#b0472f'), f = at(p, e + .08, p.y + LIFT + 1.05, '#b0472f'); quad(a, b, d, f); }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new T.Float32BufferAttribute(color, 3));
  g.setIndex(index); g.computeVertexNormals();
  const mesh = new T.Mesh(g, new T.MeshStandardMaterial({ vertexColors: true, roughness: .9, metalness: 0, side: T.DoubleSide }));
  mesh.name = 'heist-bridge-ramp'; mesh.receiveShadow = true;
  const group = new T.Group(); group.name = 'heist-bridge'; group.add(mesh);
  // the way there from the waiting car: arrows of light in the right lane
  const trail = [], way = [];
  ROUTE.forEach((p, i) => { const q = ROUTE[i + 1]; if (!q) { trail.push(p); return; } const n = Math.max(1, Math.round(Math.hypot(q.x - p.x, q.z - p.z) / 3)); for (let k = 0; k < n; k++) trail.push({ x: p.x + (q.x - p.x) * k / n, z: p.z + (q.z - p.z) * k / n }); });
  // (corners cut twice, so the line runs like a car and not like the map)
  for (let pass = 0; pass < 8; pass++) for (let i = 1; i < trail.length - 1; i++) trail[i] = { x: (trail[i - 1].x + 2 * trail[i].x + trail[i + 1].x) / 4, z: (trail[i - 1].z + 2 * trail[i].z + trail[i + 1].z) / 4 };
  const arrow = (a, heading, height) => {
    const fx = Math.sin(heading), fz = -Math.cos(heading);
    const v = (along, side) => { const x = a.x + fx * along - fz * (LANE + side), z = a.z + fz * along + fx * (LANE + side); return [x, height(x, z), z]; };
    for (const s of [-1, 1]) way.push(...v(1.5, 0), ...v(0, s * 1.05), ...v(-.9, s * 1.05), ...v(1.5, 0), ...v(-.9, s * 1.05), ...v(.6, 0));
  };
  for (let i = 2; i < trail.length - 1; i += 3) arrow(trail[i], Math.atan2(trail[i + 1].x - trail[i].x, trail[i].z - trail[i + 1].z), (x, z) => ground(x, z) + .3);
  for (let i = 3; i < deck.ramp.length - 2; i += 3) arrow(deck.ramp[i], deck.ramp[i].heading, (x, z) => (deck.height(x, z) ?? deck.ramp[i].y) + LIFT + .05);
  const shape = new T.BufferGeometry(); shape.setAttribute('position', new T.Float32BufferAttribute(way, 3));
  const lit = new T.Mesh(shape, new T.MeshBasicMaterial({ color: '#ffb52e', transparent: true, opacity: .8, depthWrite: false, side: T.DoubleSide }));
  lit.renderOrder = 4; lit.name = 'heist-way';
  group.add(lit);
  // the end of the run: a checkered line right across the road
  const squares = [], cell = DECK.half * 2 / 14, line = new T.Object3D();
  const flag = new T.InstancedMesh(new T.PlaneGeometry(cell, cell).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ vertexColors: false }), 14 * 3);
  for (let r = 0; r < 3; r++) for (let k = 0; k < 14; k++) squares.push([FINISH + (r - 1) * cell, -DECK.half + (k + .5) * cell, (r + k) % 2]);
  squares.forEach(([t, s, white], i) => { const p = fromBridge(t, s); line.position.set(p.x, modelHeight(t) + .12, p.z); line.rotation.y = -DECK.heading; line.updateMatrix(); flag.setMatrixAt(i, line.matrix); flag.setColorAt(i, c.set(white ? '#f2f0ea' : '#17181a')); });
  flag.computeBoundingSphere();
  group.add(flag);
  group.visible = false;
  return group;
}
