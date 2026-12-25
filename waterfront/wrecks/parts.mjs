// Parts that a big crash tears off a car (owner, 2026-12-24: "the wrecking physics and stuff should be cooler"): a
// bumper, a hood, a side panel, a wheel cover, a mirror. Each is one box of the street objects' solver
// (knockables/body.mjs): it flies with the car's speed, tumbles, slides on the real road and lies there for a while.
// For show only: no car meets them, the sim never sees them, and they stop short of people.
// Pure and deterministic: no three.js, no DOM, no clock, no random. parts-view.js draws them.
import { makeBody, moveBody } from '../knockables/body.mjs';

export const PARTS = Object.freeze({
  from: 13, // m/s of closing speed: about 29 mph
  each: 5, // m/s more for one more part
  perCrash: 5, most: 20,
  life: 14, fade: .6, // s on the road, and to go
  clear: .9, // m it keeps from a person
});

/** Size [across, up, along] (m), weight (kg) and height on the car (m) of each part. */
export const KINDS = Object.freeze({
  bumper: { size: [1.72, .24, .2], kg: 9, high: .45 },
  hood: { size: [1.3, .08, 1.02], kg: 15, high: .85 },
  panel: { size: [.62, .07, 1.05], kg: 12, high: .6 },
  cover: { size: [.5, .06, .5], kg: 2.2, high: .35 },
  mirror: { size: [.22, .15, .13], kg: 1.2, high: 1 },
});
const FROM_END = ['bumper', 'hood', 'cover', 'mirror', 'panel'], FROM_REAR = ['bumper', 'panel', 'cover', 'mirror', 'cover'], FROM_SIDE = ['panel', 'cover', 'mirror', 'bumper', 'panel'];

/** `floor(x, z)`: the road's height; `blocked(x, z, r)`: a building there; `people(point)`: [{ x, z, r }] near a point. */
export function createParts({ floor, blocked = () => false, people = () => [] }) {
  let list = [], n = 0, changes = 0;
  const rand = () => { const v = Math.sin(++n * 12.9898) * 43758.5453; return v - Math.floor(v); };
  function keepOff(b, was) {
    if (b.rest) return;
    if (blocked(b.x, b.z, .15)) { b.x = was.x; b.z = was.z; b.vx *= -.25; b.vz *= -.25; }
    for (const p of people(b)) {
      const dx = b.x - p.x, dz = b.z - p.z, d = Math.hypot(dx, dz), near = (p.r ?? .3) + PARTS.clear;
      if (d >= near || d < 1e-6) continue;
      b.x = p.x + dx / d * near; b.z = p.z + dz / d * near;
      const into = (b.vx * dx + b.vz * dz) / d;
      if (into < 0) { b.vx -= into * dx / d; b.vz -= into * dz / d; }
    }
  }
  return {
    /**
     * A crash of a car at (x, y, z) on `heading`: `speed` how hard (m/s closing), `at` the place on the body that met it (car
     * frame, x right, z back), vx, vz the car's speed over the ground, `color` its paint. Returns how many parts came off.
     */
    crash({ x, y, z, heading, vx = 0, vz = 0, speed, at, color = '#c8cdd0' }) {
      if (!(speed >= PARTS.from)) return 0;
      const count = Math.min(PARTS.perCrash, 2 + Math.floor((speed - PARTS.from) / PARTS.each));
      const kinds = Math.abs(at.z) > 1.5 && Math.abs(at.z) / 2.25 >= Math.abs(at.x) / .96 ? (at.z < 0 ? FROM_END : FROM_REAR) : FROM_SIDE;
      const s = Math.sin(heading), c = Math.cos(heading), l = Math.hypot(at.x, at.z) || 1;
      const world = (right, back) => [c * right - s * back, s * right + c * back];
      const [ox, oz] = world(-at.x / l, -at.z / l); // (away from what it hit)
      for (let i = 0; i < count; i++) {
        const kind = kinds[i], k = KINDS[kind], wide = rand() - .5;
        const [px, pz] = world(at.x * .95 + (Math.abs(at.z) > 1.5 ? wide * 1.2 : 0), at.z * .95 + (Math.abs(at.z) > 1.5 ? 0 : wide * 1.6));
        const b = makeBody({ x: x + px, y: y + k.high, z: z + pz, yaw: -heading, kg: k.kg, size: k.size, low: .5 });
        const [ax, az] = world(...(Math.abs(at.z) > 1.5 ? [Math.sign(wide) || 1, 0] : [0, Math.sign(wide) || 1])), hard = Math.min(35, speed);
        const aside = hard * (.06 + .16 * rand()), away = hard * (.04 + .12 * rand()), keep = .5 + .5 * rand();
        b.vx = vx * keep + ox * away + ax * aside; b.vz = vz * keep + oz * away + az * aside;
        b.vy = 2.6 + Math.min(3, hard * .1) * (.5 + rand());
        b.wx = (rand() - .5) * 15; b.wy = (rand() - .5) * 12; b.wz = (rand() - .5) * 15;
        list.push({ id: n, kind, body: b, color, age: 0 });
      }
      if (list.length > PARTS.most) list = list.slice(-PARTS.most);
      changes++;
      return count;
    },
    step(dt) {
      if (!list.length) return;
      for (const p of list) {
        const was = { x: p.body.x, z: p.body.z };
        p.age += dt;
        moveBody(p.body, dt, floor(p.body.x, p.body.z));
        keepOff(p.body, was);
        // (on a hill the solver's corners stand on the middle's height: lift what is left under the road)
        const under = floor(p.body.x, p.body.z) - p.body.y;
        if (under > 0) { p.body.y += under; p.body.vy = Math.max(0, p.body.vy); }
      }
      const live = list.filter((p) => p.age < PARTS.life + PARTS.fade);
      if (live.length !== list.length || live.some((p) => !p.body.rest || p.age > PARTS.life)) changes++;
      list = live;
    },
    /** fn({ kind, body, color, size }): `size` goes to 0 as it leaves. */
    each(fn) { for (const p of list) fn({ ...p, size: Math.min(1, Math.max(0, (PARTS.life + PARTS.fade - p.age) / PARTS.fade)) }); },
    clear() { if (list.length) { list = []; changes++; } },
    count: () => list.length,
    changes: () => changes,
  };
}
