// Aquatic Park cove life drawn as plain geometry in the site's detail kit: open-water swimmers (bright caps,
// orange tow floats), the swim-course buoys, three wooden rowing boats of the Dolphin and South End clubs with
// their oars, and beach towels. The people in the boats and on the beach are park-life figures (life.js) placed
// on the spots exported here. Photographs: Commons "Dolphin Club and South End Rowing Club 20170906-8513",
// "San Francisco Maritime National Historical Park ... (39716169811)" (reference only).
import { rgb } from '../marina-landmarks/geometry.js';
import { STEPS, beachY as beachHeight, shoreAt } from './site.mjs';

/** Deterministic 0..1 stream. */
export function stream(seed) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}
/** The water's edge on the beach at x: the z where the sand meets the drawn water. */
export const waterEdge = (x) => { const s = shoreAt(x); return s.z - STEPS.count * STEPS.run - s.sand; };

const CAPS = [0xff6a13, 0xf2d21b, 0xe8336b, 0xf7f4ec, 0xd81f26, 0x2fb6e8, 0xff8a00, 0x9be22d].map(rgb);
/** Swimmers out from the beach, parallel to it, as they swim the cove's length (x, z, heading). */
export const SWIMMERS = (() => {
  const r = stream(4111), list = [];
  for (let i = 0; i < 8; i++) {
    const x = -2730 + i * 26 + r() * 12, out = 22 + r() * 70;
    list.push({ x, z: waterEdge(x) - out, heading: (r() < .7 ? 1 : -1) * (Math.PI / 2) + (r() - .5) * .4, stroke: r(), cap: CAPS[i % CAPS.length] });
  }
  return list;
})();
/** The rowing boats: centre, heading (direction of travel), rowers (seats from the stern, metres). */
export const BOATS = Object.freeze([
  { x: -2668, z: -1395, heading: 1.35, length: 6.6, beam: 1.22, hull: 0x7c4f2b, top: 0x8a5a33, rowers: [-.2] },
  { x: -2560, z: -1430, heading: -1.9, length: 7.4, beam: 1.3, hull: 0xf0ede4, top: 0x7a4c29, rowers: [-.9, .7] },
  { x: -2770, z: -1360, heading: .9, length: 6.2, beam: 1.18, hull: 0x2f5a46, top: 0x8a5a33, rowers: [0] },
]);
/** Beach towels (x, offset into the sand 0..1 from the walk to the water, turn, colour). */
export const TOWELS = Object.freeze([
  [-2700, .32, .3, 0xd8483b], [-2676, .45, -.2, 0x2f6fb3], [-2650, .28, .1, 0xf2c14e], [-2622, .4, .5, 0x3f9b6b],
  [-2604, .36, -.4, 0xe57aa1], [-2574, .3, .2, 0xffffff], [-2548, .42, -.1, 0x5fb8c6],
]);
export function towelSpot([x, t, turn]) {
  const s = shoreAt(x), stair = STEPS.count * STEPS.run;
  const d = -stair - s.lower - (s.sand - s.lower) * t;
  return { x, z: s.z + d, turn, d, section: s };
}

const up = [0, 1, 0];
function boat(detail, b) {
  const hx = Math.sin(b.heading), hz = -Math.cos(b.heading), sx = -hz, sz = hx;
  const at = (along, across, y) => [b.x + hx * along + sx * across, y, b.z + hz * along + sz * across];
  const half = b.length / 2, n = 8;
  const hull = rgb(b.hull), top = rgb(b.top), inside = rgb(0x9b6e44), stripe = rgb(0x1b1b1b);
  // Half-width and keel depth along the hull; the bow is fine, the transom stern square.
  const station = (k) => {
    const u = k / n;
    const w = b.beam / 2 * Math.min(1, .7 + .6 * u) * (u > .6 ? Math.cos((u - .6) / .4 * Math.PI / 2) : 1);
    return { a: -half + u * b.length, w, keel: -.26 * Math.sin(Math.PI * (.15 + .85 * u)) };
  };
  for (let k = 0; k < n; k++) {
    const p = station(k), q = station(k + 1);
    for (const side of [-1, 1]) {
      const gun = .34, out = [sx * side, 0, sz * side];
      detail.matte.quadFacing(at(p.a, p.w * side, gun), at(q.a, q.w * side, gun), at(q.a, 0, q.keel), at(p.a, 0, p.keel), hull, out);
      detail.matte.quadFacing(at(p.a, p.w * side, gun), at(q.a, q.w * side, gun), at(q.a, q.w * side, gun - .05), at(p.a, p.w * side, gun - .05), stripe, out);
      // The varnished inside of the hull and the gunwale.
      detail.matte.quadFacing(at(p.a, p.w * side * .92, gun), at(q.a, q.w * side * .92, gun), at(q.a, 0, q.keel + .14), at(p.a, 0, p.keel + .14), inside, [0, 1, 0]);
      detail.metal.rod(at(p.a, p.w * side, gun + .02), at(q.a, q.w * side, gun + .02), .03, top, 4);
    }
  }
  const s0 = station(0);
  detail.matte.triFacing(at(s0.a, -s0.w, .34), at(s0.a, s0.w, .34), at(s0.a, 0, s0.keel), hull, [-hx, 0, -hz]);
  // Thwarts and oars: the oars sweep out at the rowers' stroke.
  for (const seat of b.rowers) {
    const w = b.beam / 2 * .9;
    detail.matte.quadFacing(at(seat - .14, -w, .2), at(seat + .14, -w, .2), at(seat + .14, w, .2), at(seat - .14, w, .2), top, up);
    for (const side of [-1, 1]) {
      const lock = at(seat + .45, side * (w + .06), .38), blade = at(seat + .1, side * (w + 2.55), -.02);
      detail.metal.rod(lock, blade, .025, rgb(0xc9a878), 4);
      detail.matte.quadFacing(at(seat + .02, side * (w + 2.2), .0), at(seat + .22, side * (w + 2.2), .0), at(seat + .22, side * (w + 2.75), -.03), at(seat + .02, side * (w + 2.75), -.03), rgb(0xe8e2d0), up);
      detail.matte.ball(...at(seat + .1, side * (w + 2.5), 0), .45, rgb(0xeef2f0), .04, 1);
    }
  }
  // A short white wake.
  detail.matte.quadFacing(at(-half - 3, -.6, .015), at(-half, -.4, .015), at(-half, .4, .015), at(-half - 3, .6, .015), rgb(0xd9e2e2), up);
}

function swimmer(detail, w) {
  const hx = Math.sin(w.heading), hz = -Math.cos(w.heading), sx = -hz, sz = hx;
  const at = (along, across, y) => [w.x + hx * along + sx * across, y, w.z + hz * along + sz * across];
  const skin = rgb(0xd9a07a);
  detail.matte.ball(...at(0, 0, .03), .115, skin, .95, 1);
  detail.matte.ball(...at(-.01, 0, .07), .125, w.cap, .7, 1);
  // One arm out of the water mid-stroke, the other a pale shape under the surface.
  const side = w.stroke < .5 ? -1 : 1, lift = .25 + w.stroke * .35;
  detail.metal.rod(at(-.05, side * .22, .02), at(.25, side * .3, lift), .045, skin, 5);
  detail.metal.rod(at(.25, side * .3, lift), at(.62, side * .26, .1 + lift * .4), .04, skin, 5);
  detail.matte.ball(...at(-.8, 0, -.03), .32, rgb(0xb8cbcf), .08, 1);
  // The orange tow float on its leash, and the foam round the swimmer.
  detail.matte.ball(...at(-1.45, -.15, .1), .2, rgb(0xff6a13), .8, 1);
  detail.matte.ball(...at(-1.15, -.15, .1), .17, rgb(0xff6a13), .8, 1);
  detail.matte.ball(...at(-.2, 0, .01), .55, rgb(0xe8eeec), .04, 1);
}

export function buildCoveLife(kit, detail) {
  for (const w of SWIMMERS) swimmer(detail, w);
  for (const b of BOATS) boat(detail, b);
  // The swim course: big orange marker buoys on the cove's long axis.
  for (const [x, z] of [[-2735, -1345], [-2640, -1380], [-2540, -1395]]) {
    kit.matte.ball(x, .35, z, .7, rgb(0xff7a1a), 1.0, 1);
    kit.matte.cylinder(x, .9, z, .05, .8, rgb(0x3b3b3b), 5);
  }
  for (const t of TOWELS) {
    const { x, z, turn, section } = towelSpot(t);
    const c = Math.cos(turn), s = Math.sin(turn);
    const p = (a, b) => { const px = x + a * c - b * s, pz = z + a * s + b * c; return [px, beachHeight(section, pz - section.z) + .03, pz]; };
    detail.matte.quadFacing(p(-.85, -.45), p(.85, -.45), p(.85, .45), p(-.85, .45), rgb(t[3]), up);
  }
  return { swimmers: SWIMMERS.length, boats: BOATS.length, towels: TOWELS.length };
}
