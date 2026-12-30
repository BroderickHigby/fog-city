// What a hit does to the cars, for the eye and the ear: dents and bare metal, parts that fly off, sparks, dust, and the sounds.
// It looks at the race (race.touch) and changes nothing in it. Pure: no three.js, no DOM, no clock. crash-view.js draws it,
// dents.js bends the cars, sound.js plays the events. Nobody is hurt: only cars are touched, and all parts stay between the rails.
//
//   const crash = createCrash({ ground: race.ground });
//   const { events, scrape } = crash.step(race, viewer, DT);   // after each race.step
//   crash.dents('player')   // [{ x, y, z, wide, push: [x, y, z], bare }] in the car's own space: x to the right, z to the back
import { createImpactTracker, distanceGain, placeSound } from '../contact-effects/impacts.mjs';

export const CRASH = Object.freeze({
  /** The body that is dented, m: half its width and length, and the heights in which a car is touched. */
  body: Object.freeze({ wide: .97, long: 2.12, low: .42, high: .62 }),
  /**
   * A dent. `deep`: [m/s of the hit, m deep]; `wide`: [m/s, m from its middle to its rim]; `most`: so many in one car, and no
   * deeper than `limit` after many hits. A hit less than `near` m from an old dent makes that one deeper. `bare`: [m/s, how much paint is gone].
   */
  dent: Object.freeze({
    deep: Object.freeze([[5, 0], [9.8, .075], [16, .13], [27, .2]]), wide: Object.freeze([[5, .34], [9.8, .5], [27, .95]]),
    bare: Object.freeze([[2, 0], [2.5, .3], [14, 1]]), most: 3, limit: .24, near: .6,
  }),
  /**
   * Parts that fly off: [m/s, how many]. From `hard` m/s on there are panels in the color of the car among them, and from `bumper` a piece of
   * the bumper. They lie on the road for `life` s, then they shrink away in `gone` s. At most `most` of them are there at once.
   */
  parts: Object.freeze({ count: Object.freeze([[4.5, 0], [5, 3], [9.7, 5], [9.8, 10], [27, 26]]), hard: 9.8, bumper: 14, life: 9, gone: .5, most: 80 }),
  /** Sparks of a hit: [m/s, how many]; and of a car that slides along a barrier or on its roof: `each` a second from `slide` m/s on. */
  sparks: Object.freeze({ count: Object.freeze([[2.5, 0], [4, 14], [12, 40], [27, 70]]), slide: 11.2, roof: 3, each: 95 }),
  /** Dust of a hit against something of stone: [m/s, puffs]. */
  dust: Object.freeze([[8, 0], [9.8, 4], [27, 12]]),
  /** A rival who rolls over counts as such a hit (m/s): one hears it, and sees it. A rocket is the hardest: it comes from behind, and the parts fly `burst` times as far. */
  others: 17, rocket: 27, burst: 1.7,
});

/** A car without a dent. */
export const WHOLE = Object.freeze([]);

/** Read a table of [from, value] pairs, straight between them. */
export function curve(table, v) {
  if (v <= table[0][0]) return table[0][1];
  for (let i = 1; i < table.length; i++) { const [b, y] = table[i], [a, x] = table[i - 1]; if (v <= b) return x + (y - x) * (v - a) / (b - a); }
  return table.at(-1)[1];
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
/** A way in the world as [to the right, forward] of a car. */
const inCar = (heading, x, z) => { const s = Math.sin(heading), k = Math.cos(heading); return [x * k + z * s, x * s - z * k]; };
/**
 * Where a car was touched, on its body: { x, z } in its own space. (nx, nz): the way it was pushed, in the world; `at`: the point in the
 * world where the two met, or null for a wall. A wall touches the corner that stands farthest into it, or the whole front.
 */
export function placeOn(car, nx, nz, at = null) {
  const { wide, long } = CRASH.body, [right, forward] = inCar(car.heading, nx, nz);
  if (!at) return { x: -wide * clamp(right / .4, -1, 1), z: long * clamp(forward / .4, -1, 1) };
  const [r, f] = inCar(car.heading, at.x - car.x, at.z - car.z), x = clamp(r, -wide, wide), z = clamp(-f, -long, long);
  // (from the inside out to the side that was pushed)
  return Math.abs(right) * long > Math.abs(forward) * wide ? { x: -Math.sign(right) * wide, z } : { x, z: Math.sign(forward) * long };
}

/** The dents of one car after a hit of `speed` m/s at (x, z), pushed along (nx, nz) in the car's own space. Gives a new list. */
export function dented(list, { x, z, right, forward, speed, height = .5 }) {
  const D = CRASH.dent, deep = curve(D.deep, speed), bare = curve(D.bare, speed);
  if (!bare) return list;
  // (a hit on the whole front or tail is as wide as the car)
  const wide = curve(D.wide, speed) * (Math.abs(forward) > .8 ? 1.25 : 1), one = { x, y: CRASH.body.low + (CRASH.body.high - CRASH.body.low) * height, z, wide, push: [right * deep, 0, -forward * deep], bare };
  const size = (it) => Math.hypot(...it.push), far = (it) => Math.hypot(it.x - x, it.z - z), near = list.reduce((best, it) => (best && far(best) <= far(it) ? best : it), null);
  if (near && (far(near) < D.near || list.length >= D.most)) {
    const all = size(near) + deep, most = Math.min(D.limit, Math.max(size(near), deep) + .4 * Math.min(size(near), deep)), k = all > 0 ? most / Math.max(1e-6, Math.hypot(near.push[0] + one.push[0], near.push[2] + one.push[2])) : 0;
    const mine = far(near) < D.near ? 0 : clamp(deep / Math.max(1e-6, all), 0, 1); // (no room for one more: the nearest moves over)
    const both = { x: near.x + (x - near.x) * mine, y: near.y, z: near.z + (z - near.z) * mine, wide: Math.max(near.wide, wide), push: all > 0 ? [0, 1, 2].map((i) => (near.push[i] + one.push[i]) * Math.min(k, 1)) : near.push, bare: Math.min(1, Math.max(near.bare, bare) + .1) };
    return list.map((it) => (it === near ? both : it));
  }
  return [...list, one];
}

/** What flies off, first to last: a hit takes as many of them as it is hard. Sizes in m: long, thick, wide. */
const KINDS = Object.freeze({
  bumper: { size: [1.15, .045, .25], color: 'car', drag: .25 }, panel: { size: [.46, .025, .32], color: 'car', drag: .6 },
  trim: { size: [.26, .02, .07], color: 'black', drag: .3 }, lamp: { size: [.13, .016, .08], color: 'lamp', drag: .3 }, glass: { size: [.05, .007, .04], color: 'glass', drag: .2 },
});
const HARD = ['panel', 'trim', 'glass', 'lamp', 'glass', 'trim', 'glass', 'panel', 'glass', 'trim', 'glass', 'glass'], LIGHT = ['trim', 'glass', 'glass', 'lamp', 'glass'];

/** For `side` below: where a part is between the rails of a race. */
export const betweenRails = (race) => (x, z, part) => {
  const { route } = race.course, near = route.nearest(x, z, part.s ?? race.progress.s), { heading } = route.at(near.s); part.s = near.s;
  return { d: near.d, room: route.street(near.s).width / 2 - .3, x: Math.cos(heading), z: Math.sin(heading) };
};

/**
 * ground(x, z): the drawn road's height. side(x, z, part): { d, room, x, z }, how far (m) a place is beside the middle of the
 * street, how far it may be, and the way to that side: parts turn back there, so none of them comes to the people on the sidewalk.
 */
export function createCrash({ ground, side = null, seed = 7 } = {}) {
  const tracker = createImpactTracker(), C = CRASH;
  let rng = seed >>> 0 || 7, dents = new Map(), rolling = new Map(), debt = 0, sparks = [], dust = [], corner = -1, air = false, changes = 0;
  const parts = [], rand = () => { rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0; return rng / 4294967296; }, around = (n) => (rand() - .5) * 2 * n;

  /** Sparks at (x, y, z): they go on with `v` (m/s) of the car, and away along `n`. */
  function spark(n, x, y, z, v, away, spread = 2.4) {
    for (let i = 0; i < n; i++) {
      const keep = .12 + .6 * rand(), out = rand() * 2.6;
      sparks.push({ x: x + around(.12), y: y + around(.1), z: z + around(.12), vx: v[0] * keep + away[0] * out + around(spread), vy: .6 + rand() * 4.2, vz: v[1] * keep + away[1] * out + around(spread) });
    }
  }
  /** Parts that fly off at (x, z). `v`: the car's way, m/s; `away`: from the thing that was hit; `whose`: the cars whose color they have; `far`: how much farther they fly than after a hit. */
  function shed(speed, x, z, v, away, whose, far = 1) {
    const P = C.parts, n = Math.round(curve(P.count, speed)), order = speed >= P.hard ? HARD : LIGHT, y = ground(x, z);
    for (let i = 0; i < n; i++) {
      const kind = i === 0 && speed >= P.bumper ? 'bumper' : order[i % order.length], { size, color, drag } = KINDS[kind], big = kind === 'bumper' || kind === 'panel', k = big ? .8 + rand() * .4 : .7 + rand() * .8;
      const keep = .2 + rand() * .5, out = (big ? .5 + rand() * 1.8 : rand() * 3) + speed * .06;
      if (parts.length >= P.most) parts.shift();
      parts.push({ kind, color, whose: whose[i % whose.length], size: size.map((s) => s * k), drag, x: x + around(.25), y: y + .3 + rand() * .4, z: z + around(.25),
        vx: v[0] * keep + away[0] * out + around(1.5) * far, vy: (1.4 + rand() * Math.min(4.2, 1 + speed * .16)) * far, vz: v[1] * keep + away[1] * out + around(1.5) * far,
        turn: rand() * 6.28, tip: around(1.5), roll: around(1.5), vt: around(5), vp: around(14), vr: around(14), age: 0, rests: false });
    }
  }
  const mark = (key, car, e, at, nx, nz) => {
    const on = placeOn(car, nx, nz, at), [right, forward] = inCar(car.heading, nx, nz), old = dents.get(key) ?? [], now = dented(old, { ...on, right, forward, speed: e.speed, height: rand() });
    if (now !== old) { dents.set(key, now); changes++; }
  };
  /** Dust at the place of event `e`: it keeps a share of the car's way `v`. */
  function puff(n, e, keep, v, wide, spread) {
    for (let i = 0; i < n; i++) dust.push({ x: e.x + around(wide), y: rand() * wide, z: e.z + around(wide), vx: v[0] * keep + e.nx * rand() * 2.4 + around(spread), vz: v[1] * keep + e.nz * rand() * 2.4 + around(spread), r: rand() });
  }
  /** All that one sees of a hit at the place of event `e`. */
  function show(e, v, whose, stone, far = 1) {
    const y = ground(e.x, e.z), away = [e.nx, e.nz];
    spark(Math.round(curve(C.sparks.count, e.speed)), e.x, y + .45, e.z, v, away);
    shed(e.speed, e.x, e.z, v, away, whose, far);
    if (stone) puff(Math.round(curve(C.dust, e.speed)), e, .12, v, .6, .8);
  }
  const velocity = (c) => { const s = Math.sin(c.heading), k = Math.cos(c.heading), w = c.lateral ?? 0; return [s * c.speed + k * w, -k * c.speed + s * w]; };

  return {
    parts,
    /** Counts up when a car has a new dent. */
    get changes() { return changes; },
    /** The dents of a car: the same list as long as nothing changes. */
    dents: (key) => dents.get(key) ?? WHOLE,
    /** The new sparks and the new dust since the last call: [{ x, y, z, vx, vy, vz }], and { x, y, z, vx, vz, r } for the dust (effects.js). */
    take() { const out = { sparks, dust }; if (sparks.length) sparks = []; if (dust.length) dust = []; return out; },
    /** A new race: whole cars and a clean road. */
    clear() { tracker.reset(); dents = new Map(); rolling = new Map(); parts.length = 0; sparks = []; dust = []; debt = 0; corner = -1; air = false; changes++; },
    /**
     * One tick after race.step. viewer: { x, z, fx, fz }, the camera. Gives { events, scrape } for the ear, as the tracker of the full game does
     * (contact-effects/impacts.mjs); events have { kind, key, speed, level, gain, pan, x, z, ... }.
     */
    step(race, viewer, dt) {
      const { touch, rivals } = race;
      if (!touch) return { events: [], scrape: null };
      const { car } = touch, v = velocity(touch.before), out = tracker.update({ ...touch, viewer, dt }), { events } = out; let { scrape } = out;
      const heard = (e) => { const at = placeSound(e.x, e.z, car, viewer, false), it = { ...e, ...at }; it.gain = it.level * distanceGain(at.distance); events.push(it); return it; };
      for (const e of [...events]) {
        if (e.kind === 'curb' || e.kind === 'landing' || !(e.speed > 1)) continue;
        const other = rivals.find((it) => it.key === e.key);
        mark('player', touch.before, e, other ? e : null, e.nx, e.nz);
        if (other) mark(other.key, other.d.car, e, e, -e.nx, -e.nz);
        show(e, v, other ? ['player', other.key] : ['player'], !other);
      }
      // A car that rolls: it bangs on the road where it comes down and with each side that follows, and slides on its side in a rain of sparks.
      const roll = race.springs.tumble, y = ground(car.x, car.z), pace = Math.hypot(...velocity(race.car)), flies = race.car.grounded === false, down = Boolean(roll) && air && !flies;
      if (roll) for (let i = events.length - 1; i >= 0; i--) if (events[i].kind === 'landing') events.splice(i, 1); // (it does not land on its springs)
      if (roll && !flies && (down || (corner >= 0 && roll.corner !== corner)) && (down || Math.abs(roll.rate) > 1)) {
        const speed = Math.min(12, 2.2 * Math.abs(roll.rate) + (down ? race.car.landingSpeed ?? 0 : 0)), e = heard({ kind: 'vehicle', key: 'road', speed, level: clamp(.25 + speed / 14, 0, 1), x: car.x, z: car.z, nx: 0, nz: 0 });
        spark(Math.round(curve(C.sparks.count, speed)), car.x, y + .15, car.z, v, [0, 0], 3.4); shed(Math.min(9, speed), car.x, car.z, v, [0, 0], ['player']);
        puff(4, e, .15, v, 1.2, 1.5);
      }
      corner = roll ? roll.corner : -1; air = flies;
      const slides = roll && !flies && !roll.righting && pace > C.sparks.roof && Math.cos(roll.angle) < .95;
      if (slides) { const at = placeSound(car.x, car.z, car, viewer, false); scrape = { material: 'panel', key: 'road', speed: pace, pressure: .9, pulse: 0, x: car.x, z: car.z, ...at, gain: distanceGain(at.distance) }; }
      if (scrape && (slides || scrape.speed > C.sparks.slide)) {
        debt += C.sparks.each * (slides ? 1.3 : clamp(.5 + .7 * scrape.pressure, .5, 1.2)) * dt; const n = Math.floor(debt); debt -= n;
        const away = [car.x - scrape.x, car.z - scrape.z], far = Math.hypot(...away) || 1;
        spark(n, scrape.x + around(slides ? .7 : .2), y + (slides ? .08 : .25 + rand() * .35), scrape.z + around(slides ? .7 : .2), velocity(race.car), slides ? [0, 0] : [away[0] / far, away[1] / far], 1.3);
      } else debt = 0;
      // The others: who rolls over had a hard hit.
      for (const it of rivals) {
        const { car: c, susp } = it.d, was = rolling.get(it.key), now = Boolean(susp.tumble); rolling.set(it.key, now);
        if (!now || was !== false || events.some((e) => e.key === it.key)) continue;
        const rocket = race.events.some((e) => e.type === 'blast' && e.key === it.key), to = rocket ? 1 : -1, w = velocity(c), len = Math.hypot(...w) || 1, n = [to * w[0] / len, to * w[1] / len], end = -to * C.body.long, at = { x: c.x + Math.sin(c.heading) * end, z: c.z - Math.cos(c.heading) * end };
        const e = heard({ kind: 'wall', key: `${it.key}:wall`, speed: rocket ? C.rocket : C.others, level: .85, x: at.x, z: at.z, nx: n[0], nz: n[1] });
        mark(it.key, c, e, null, ...n); show(e, w, [it.key], true, rocket ? C.burst : 1);
      }
      return { events, scrape };
    },
    /** The flight of the parts, once a drawn frame. Gives true while one of them moves. */
    fly(dt) {
      const P = C.parts; let moves = false;
      for (let i = parts.length - 1; i >= 0; i--) {
        const p = parts[i]; p.age += dt;
        if (p.age > P.life + P.gone) { parts.splice(i, 1); moves = true; continue; }
        if (p.age > P.life) moves = true;
        if (p.rests) continue;
        moves = true;
        const air = Math.exp(-dt * p.drag);
        p.vx *= air; p.vz *= air; p.vy -= 9.81 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.turn += p.vt * dt; p.tip += p.vp * dt; p.roll += p.vr * dt;
        const edge = side?.(p.x, p.z, p);
        if (edge && Math.abs(edge.d) > edge.room) { // (the rail: back to the street)
          const to = Math.sign(edge.d), out = (p.vx * edge.x + p.vz * edge.z) * to, over = Math.abs(edge.d) - edge.room;
          p.x -= edge.x * to * over; p.z -= edge.z * to * over; if (out > 0) { p.vx -= 1.4 * out * edge.x * to; p.vz -= 1.4 * out * edge.z * to; }
        }
        const floor = ground(p.x, p.z) + .012 + p.size[1] / 2;
        if (p.y > floor) continue;
        p.y = floor;
        if (p.vy < -.9) { p.vy *= -.34; p.vx *= .62; p.vz *= .62; p.vp *= .5; p.vr *= .5; p.vt *= .7; } else p.vy = 0;
        // (it falls over flat, with either face up, and slides to a stop)
        const flat = Math.exp(-dt * 16), level = (a) => { const to = Math.PI * Math.round(a / Math.PI); return to + (a - to) * flat; }, drags = Math.max(0, 1 - 5.5 * dt / Math.max(.05, Math.hypot(p.vx, p.vz)));
        p.tip = level(p.tip); p.roll = level(p.roll); p.vp *= flat; p.vr *= flat; p.vt *= flat; p.vx *= drags; p.vz *= drags;
        if (!p.vy && Math.hypot(p.vx, p.vz) < .05 && Math.abs(Math.sin(p.tip)) + Math.abs(Math.sin(p.roll)) < .02) { p.rests = true; p.vx = p.vz = 0; }
      }
      return moves;
    },
    info: () => ({ ...tracker.info().counts, parts: parts.length, dents: [...dents].map(([key, list]) => [key, list.map((it) => +Math.hypot(...it.push).toFixed(3))]) }),
  };
}
