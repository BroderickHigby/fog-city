// Parts that a big crash tears off a car (owner, 2026-12-24: "the wrecking physics and stuff should be cooler"): a
// bumper, a hood, a side panel, a wheel cover, a mirror. Each is one box of the street objects' solver
// (knockables/body.mjs): it flies with the car's speed, tumbles, slides on the real road and lies there for a while.
// For show only: no car meets them, the sim never sees them, and they stop short of people.
// Pure and deterministic: no three.js, no DOM, no clock, no random. parts-view.js draws them.
import { makeBody, moveBody } from '../knockables/body.mjs';
import { makeWheel, moveWheel } from './wheel.mjs';

export const PARTS = Object.freeze({
  from: 13, // m/s of closing speed: about 29 mph
  each: 5, // m/s more for one more part
  perCrash: 5, most: 32,
  shards: 9, // bits of glass from a window that breaks
  life: 14, fade: .6, // s on the road, and to go
  clear: .9, // m it keeps from a person
  wall: 1, // m: a floor that much higher than the one it was over is the wall of a tunnel, or of a cut
});

/** Size [across, up, along] (m), weight (kg) and height on the car (m) of each part. */
export const KINDS = Object.freeze({
  bumper: { size: [1.72, .24, .2], kg: 9, high: .45 },
  hood: { size: [1.3, .08, 1.02], kg: 15, high: .85 },
  panel: { size: [.62, .07, 1.05], kg: 12, high: .6 },
  cover: { size: [.5, .06, .5], kg: 2.2, high: .35 },
  mirror: { size: [.22, .15, .13], kg: 1.2, high: 1 },
  // From a real wreck only: `real` (index.js) draws the car's own wheel or door; a car without them loses these.
  wheel: { size: [.22, .68, .68], kg: 20, high: .4 },
  door: { size: [.14, .62, 1.1], kg: 26, high: .75 },
  glass: { size: [.16, .02, .13], kg: .3, high: 1.05 },
});
const FROM_END = ['bumper', 'hood', 'cover', 'mirror', 'panel'], FROM_REAR = ['bumper', 'panel', 'cover', 'mirror', 'cover'], FROM_SIDE = ['panel', 'cover', 'mirror', 'bumper', 'panel'];

/**
 * `floor(x, z, y)`: the road's height there for a thing that was over a road at height y (in a tunnel the ground is the
 * hill above); `blocked(x, z, r, y)`: a wall there at height y; `people(point)`: [{ x, z, r }] near a point.
 */
export function createParts({ floor, blocked = () => false, people = () => [] }) {
  let list = [], n = 0, changes = 0;
  const rand = () => { const v = Math.sin(++n * 12.9898) * 43758.5453; return v - Math.floor(v); };
  // (`road`: the floor it was over last. A fast part goes through a tunnel's thin wall in one step: the hill behind it stops it)
  const walled = (b, { x, z }) => blocked(x, z, b.r ?? .15, b.y) || floor(x, z, b.road) - b.road > PARTS.wall;
  function keepOff(b, was) {
    if (b.rest) return;
    if (walled(b, b)) {
      if (walled(b, was)) { // (it came off inside a wall: out toward the car)
        const dx = b.from.x - b.x, dz = b.from.z - b.z, d = Math.hypot(dx, dz) || 1;
        b.x = was.x + dx / d * .12; b.z = was.z + dz / d * .12;
      } else { b.x = was.x; b.z = was.z; }
      b.vx *= -.25; b.vz *= -.25;
    }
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
        b.from = { x, z }; b.road = y;
        keepOff(b, b.from);
        list.push({ id: n, kind, body: b, color, age: 0 });
      }
      if (list.length > PARTS.most) list = list.slice(-PARTS.most);
      changes++;
      return count;
    },
    /**
     * One part of a wreck leaves the car (at x, y, z on `heading`, going vx, vz) from `at` [right, up, back]: a wheel rolls
     * away, a door and the glass tumble. `real`: the car's own piece, which its view draws.
     */
    shed(kind, { x, y, z, heading, vx = 0, vz = 0, at, color = '#c8cdd0', real = null }) {
      const k = KINDS[kind], s = Math.sin(heading), c = Math.cos(heading), side = Math.sign(at[0]) || 1;
      const px = x + c * at[0] - s * at[2], pz = z + s * at[0] + c * at[2];
      const out = kind === 'glass' ? (rand() - .5) * 5 : side * (1.6 + 1.8 * rand()), keep = kind === 'glass' ? .3 + .6 * rand() : .65 + .3 * rand();
      const go = Math.hypot(vx, vz) * keep, on = go > 4 ? 0 : (5 - go) * (at[2] > 0 ? 1 : -1); // (off a car that stopped dead it still rolls: along the car)
      const fast = { vx: vx * keep + c * out - s * on, vz: vz * keep + s * out + c * on, vy: 1.8 + 1.8 * rand() };
      let b;
      if (kind === 'wheel') b = makeWheel({ x: px, y: y + at[1], z: pz, ...fast, lean: side * (.05 + .06 * rand()) });
      else {
        b = Object.assign(makeBody({ x: px, y: y + at[1] - k.size[1] / 2, z: pz, yaw: -heading, kg: k.kg, size: k.size, low: .5 }), fast);
        b.wx = (rand() - .5) * 9; b.wy = (rand() - .5) * 9; b.wz = -side * (2 + 4 * rand());
      }
      b.from = { x, z }; b.road = y;
      keepOff(b, b.from); // (from the first moment: someone may stand right beside the car)
      list.push({ id: ++n, kind, body: b, color, real, age: 0 });
      if (list.length > PARTS.most) list = list.slice(-PARTS.most);
      changes++;
    },
    step(dt) {
      if (!list.length) return;
      for (const p of list) {
        const was = { x: p.body.x, z: p.body.z };
        p.age += dt;
        // (someone walks up to a part that lies there: it goes)
        if (p.body.rest && p.age < PARTS.life && Math.floor(p.age * 6) !== Math.floor((p.age - dt) * 6)
          && people(p.body).some((q) => Math.hypot(p.body.x - q.x, p.body.z - q.z) < (q.r ?? .3) + PARTS.clear + .4)) p.age = PARTS.life;
        (p.kind === 'wheel' ? moveWheel : moveBody)(p.body, dt, floor(was.x, was.z, p.body.road));
        keepOff(p.body, was);
        p.body.road = floor(p.body.x, p.body.z, p.body.road);
        // (on a hill the solver's corners stand on the middle's height: lift what is left under the road)
        const under = p.body.road - p.body.y;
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
