// What the heist puts on the water: the player's speedboat, the patrol boats with their robot guards, the gold barge,
// the crates that float, the ramps. All shapes are made here (original designs), colored per corner, one material, so
// each thing is one draw. Bows face -z; the origin is on the water line.
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RAMP } from './boat.mjs';

const tint = new T.Color();
function paint(g, color) {
  const n = g.attributes.position.count, c = new Float32Array(n * 3);
  tint.set(color); for (let i = 0; i < n; i++) tint.toArray(c, i * 3);
  g.setAttribute('color', new T.BufferAttribute(c, 3));
  g.deleteAttribute('uv');
  return g.index ? g.toNonIndexed() : g;
}
const box = (w, h, d, x, y, z, color, rx = 0, ry = 0, rz = 0) => paint(new T.BoxGeometry(w, h, d).rotateX(rx).rotateZ(rz).rotateY(ry).translate(x, y, z), color);
const tube = (r0, r1, h, x, y, z, color, rx = 0, sides = 12) => paint(new T.CylinderGeometry(r0, r1, h, sides).rotateX(rx).translate(x, y, z), color);
const ball = (r, x, y, z, color, sy = 1) => paint(new T.SphereGeometry(r, 14, 10).scale(1, sy, 1).translate(x, y, z), color);

/** A strip of quads between two lines of points ([x, y, z][]), smooth along its length. */
function strip(a, b, color, flip = false) {
  const g = new T.BufferGeometry(), pos = [...a, ...b].flat(), index = [], n = a.length;
  for (let i = 0; i < n - 1; i++) { const q = [i, i + 1, n + i, n + i, i + 1, n + i + 1]; index.push(...(flip ? [q[0], q[2], q[1], q[3], q[5], q[4]] : q)); }
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setIndex(index); g.computeVertexNormals();
  return paint(g, color);
}

/** A planing hull: a deep V at the bow, flat at the stern. colors: { bottom, side, stripe, deck }. */
function hull({ length, beam, side = 1.05, colors }) {
  const parts = [], n = 18, lines = { keel: [], chine: [], band: [], sheer: [] };
  for (let i = 0; i <= n; i++) {
    const u = i / n, z = length / 2 - u * length, full = Math.pow(1 - Math.pow(u, 3.2), .62), rise = Math.pow(u, 3);
    const half = beam / 2 * (.94 + .06 * Math.sin(u * Math.PI)) * full;
    lines.keel.push([0, -.5 + 1.15 * rise, z + (u === 1 ? .25 : 0)]);
    lines.chine.push([half * .8, -.12 + .85 * rise, z]);
    lines.band.push([half * .95, side * .62 + .35 * rise, z]);
    lines.sheer.push([half, side + .22 * rise, z]);
  }
  const other = (l) => l.map(([x, y, z]) => [-x, y, z]);
  for (const [a, b, c] of [['keel', 'chine', colors.bottom], ['chine', 'band', colors.side], ['band', 'sheer', colors.stripe]]) {
    parts.push(strip(lines[a], lines[b], c), strip(other(lines[a]), other(lines[b]), c, true));
  }
  const crown = lines.sheer.map(([x, y, z]) => [0, y + .1 * Math.min(1, x), z]);
  parts.push(strip(lines.sheer, crown, colors.deck), strip(other(lines.sheer), crown, colors.deck, true));
  parts.push(box(beam * .92, side + .15, .12, 0, side / 2 - .04, length / 2 - .02, colors.side)); // the transom
  return parts;
}
const motor = (x, z, cowl) => [box(.42, .62, .62, x, 1.22, z + .3, cowl), box(.3, .2, .5, x, 1.6, z + .28, '#1c1f24'), box(.16, 1.3, .3, x, .35, z + .36, '#1c1f24')];

export function speedboatGeometry() {
  const L = 9.4, parts = hull({ length: L, beam: 2.7, colors: { bottom: '#8f1a1c', side: '#101826', stripe: '#e06a1b', deck: '#e9e2d2' } });
  parts.push(box(1.9, .1, 3.2, 0, 1.17, 1.6, '#7c5230'), box(2.1, .5, .14, 0, 1.35, -.15, '#101826')); // the cockpit floor and the dash
  parts.push(paint(new T.CylinderGeometry(1.15, 1.32, .62, 20, 1, true, Math.PI * .68, Math.PI * .64).translate(0, 1.68, .72), '#22303c')); // the windshield
  for (const x of [-.5, .5]) parts.push(box(.62, .5, .6, x, 1.45, 1.3, '#c9402a'), box(.62, .72, .16, x, 1.82, 1.66, '#c9402a', -.12));
  parts.push(box(1.8, .42, .62, 0, 1.4, 2.9, '#c9402a'), box(1.8, .6, .16, 0, 1.7, 3.2, '#c9402a', -.12));
  parts.push(...motor(-.62, L / 2, '#e06a1b'), ...motor(.62, L / 2, '#e06a1b'));
  // the driver, in the left seat
  parts.push(box(.44, .62, .28, -.5, 2.02, 1.32, '#2b2f3a', .1), ball(.15, -.5, 2.52, 1.28, '#b98260', 1.18), ball(.165, -.5, 2.59, 1.31, '#241a14', .9));
  for (const x of [-.74, -.26]) parts.push(box(.12, .12, .62, x, 2.06, .98, '#2b2f3a', -.35));
  parts.push(tube(.2, .2, .04, -.5, 1.86, .62, '#15181c', 1.1));
  return mergeGeometries(parts);
}
/** The gold on the back seat, once it is aboard. */
export const cargoGeometry = () => mergeGeometries([0, 1, 2, 3, 4, 5].map((i) => box(.5, .2, .3, (i % 3 - 1) * .54, 1.74 + .21 * (i > 2 ? 1 : 0), 2.75, '#f0b429')));

export function patrolGeometry() {
  const L = 9.8, white = '#e8ecef', blue = '#1d4f91', parts = hull({ length: L, beam: 3.1, side: 1.15, colors: { bottom: '#2a3038', side: white, stripe: blue, deck: '#c4cad0' } });
  parts.push(box(1.9, 1.05, 2, 0, 1.75, .3, white), box(1.94, .5, 1.7, 0, 1.92, .2, '#1b2630'), box(1.7, .5, .1, 0, 1.92, -.7, '#1b2630'), box(2.2, .1, 2.5, 0, 2.32, .35, blue));
  parts.push(box(1.5, .16, .3, 0, 2.46, .1, '#15181c'), tube(.03, .03, 1.5, .8, 3.1, 1.2, '#30363d'));
  parts.push(...motor(-.7, L / 2, blue), ...motor(.7, L / 2, blue));
  // the guard: a round robot with one eye, holding on at the back
  parts.push(tube(.36, .28, .75, 0, 1.72, 2.6, '#d9dde1', 0, 16), ball(.36, 0, 2.12, 2.6, '#d9dde1', .8), tube(.13, .13, .1, 0, 2.2, 2.27, '#15181c', Math.PI / 2), tube(.42, .42, .06, 0, 2.38, 2.6, blue, 0, 16), tube(.28, .3, .2, 0, 2.48, 2.6, blue, 0, 16));
  for (const x of [-.44, .44]) parts.push(box(.12, .5, .12, x, 1.8, 2.45, '#8e979f', -.5));
  return mergeGeometries(parts);
}
/** The lamps of a patrol boat, one side: they take turns. */
export const lampGeometry = (side) => box(.62, .24, .34, side * .42, 2.62, .1, '#ffffff');

const crateParts = (x, y, z, s = 1, turn = 0) => {
  const parts = [box(1.7 * s, .95 * s, 1.15 * s, 0, .3 * s, 0, '#8a6034')];
  for (const cx of [-.7, .7]) parts.push(box(.16 * s, 1.02 * s, 1.22 * s, cx * s, .3 * s, 0, '#3a2c1d'));
  for (let i = 0; i < 6; i++) parts.push(box(.46 * s, .2 * s, .3 * s, (i % 3 - 1) * .47 * s, (.86 + (i > 2 ? .0 : .02)) * s, (i > 2 ? .22 : -.18) * s, '#ffc33d', 0, .06 * i));
  return parts.map((g) => g.rotateY(turn).translate(x, y, z));
};
export const crateGeometry = () => mergeGeometries(crateParts(0, 0, 0, 1.5));

export function bargeGeometry() {
  const parts = [box(10, 2.2, 26, 0, .1, 0, '#3b4148'), box(9.4, .12, 25.4, 0, 1.24, 0, '#6e6a60')];
  for (const s of [-1, 1]) for (let i = -4; i <= 4; i++) parts.push(tube(.42, .42, .3, s * 5.1, .7, i * 2.9, '#15181c', 0, 10));
  for (let k = 0; k < 9; k++) parts.push(...crateParts((k % 3 - 1) * 2.5, 1.3, -6 + Math.floor(k / 3) * 2.2, 1.25, .1 * (k % 2)));
  parts.push(...crateParts(-1.2, 2.55, -5, 1.25, .2), ...crateParts(1.1, 2.55, -3.6, 1.25, -.15));
  parts.push(box(3.4, 2.6, 3.6, 0, 2.6, 9, '#d9d3c2'), box(3.46, .9, 2.6, 0, 3.1, 8.8, '#1b2630'), box(3.9, .16, 4.2, 0, 3.98, 9, '#b23a2b'));
  parts.push(tube(.24, .3, 9, 2.8, 5.6, 3.6, '#e0a11b', 0, 8), box(.3, .3, 8.4, 2.8, 9.4, -.4, '#e0a11b', .14), tube(.03, .03, 5, 2.8, 7.4, -4.2, '#15181c'));
  return mergeGeometries(parts);
}

/** A floating ramp: its low end is toward +z, so a boat that heads along it climbs. */
export function rampGeometry() {
  const { length: L, beam: B, height: H } = RAMP, parts = [], n = 8;
  for (let i = 0; i < n; i++) { // stripes across, so its slope reads from afar
    const z0 = L / 2 - i * L / n, z1 = z0 - L / n, y0 = i / n * H + .06, y1 = (i + 1) / n * H + .06;
    parts.push(strip([[B / 2, y0, z0], [B / 2, y1, z1]], [[-B / 2, y0, z0], [-B / 2, y1, z1]], i % 2 ? '#f4f1e8' : '#f0701f'));
  }
  for (const s of [-1, 1]) {
    parts.push(strip([[s * B / 2, -.6, L / 2], [s * B / 2, -.6, -L / 2]], [[s * B / 2, .06, L / 2], [s * B / 2, H + .06, -L / 2]], '#2b3138', s < 0));
    parts.push(tube(.55, .55, L, s * (B / 2 + .3), 0, 0, '#f0701f', Math.PI / 2));
  }
  parts.push(strip([[-B / 2, -.6, -L / 2], [B / 2, -.6, -L / 2]], [[-B / 2, H + .06, -L / 2], [B / 2, H + .06, -L / 2]], '#2b3138', true));
  return mergeGeometries(parts);
}

export function createFleet() {
  const group = new T.Group(); group.name = 'heist-water';
  const material = new T.MeshStandardMaterial({ vertexColors: true, roughness: .42, metalness: .08, side: T.DoubleSide });
  const mesh = (g, m = material) => { const o = new T.Mesh(g, m); o.castShadow = false; o.receiveShadow = true; return o; };
  const player = new T.Group(); player.name = 'heist-boat';
  const cargo = mesh(cargoGeometry());
  player.add(mesh(speedboatGeometry()), cargo);
  const lamp = [new T.MeshBasicMaterial({ color: '#ff2a2a' }), new T.MeshBasicMaterial({ color: '#2f6bff' })], dark = new T.Color('#1b1e24');
  const bright = [lamp[0].color.clone(), lamp[1].color.clone()], patrolShape = patrolGeometry(), lamps = [lampGeometry(-1), lampGeometry(1)];
  const patrols = [0, 1, 2].map(() => { const g = new T.Group(); g.add(mesh(patrolShape), mesh(lamps[0], lamp[0]), mesh(lamps[1], lamp[1])); return g; });
  const barge = mesh(bargeGeometry()), rampShape = rampGeometry(), crateShape = crateGeometry();
  group.add(player, ...patrols, barge);
  group.visible = false;
  return {
    group, player, cargo, patrols, barge,
    ramp: () => { const o = mesh(rampShape); group.add(o); return o; },
    crate: () => { const o = mesh(crateShape); group.add(o); return o; },
    /** Put a hull where its boat is. */
    pose(o, b) { o.position.set(b.x, b.y ?? 0, b.z); o.rotation.set(b.pitch ?? 0, -b.heading, -(b.roll ?? 0), 'YXZ'); },
    blink(t) { const on = Math.floor(t * 5) % 2; lamp.forEach((m, i) => m.color.copy(i === on ? bright[i] : dark)); },
  };
}
