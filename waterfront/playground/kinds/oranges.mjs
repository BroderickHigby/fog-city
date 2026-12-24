// Hill spill: a delivery robot's crate tips at the top of a steep block and the cargo rolls down the hill;
// catch it with the cab before it crosses the street at the bottom. Oranges down Filbert first (docs/design.md,
// side activities: "catch them before they reach the bottom"), then tomatoes down 22nd St and a startup's cans
// down Fillmore St. The skill no other challenge asks for: controlling the car down a wall.
//
// The cargo rolls in the street's own frame: s metres down the block from the top crossing, u metres across
// (+ right, looking downhill), y metres over the road. Gravity pulls along the grade sampled from the game's
// ground every metre; the pieces roll like balls (5/7 g sin), lose a little to rolling and air, drift toward the
// gutters on the street's crown, wobble, bounce off the curbs and hop at the gutter pan of the bottom crossing.
// A piece is caught when the car's body (its box, a little grown) passes over it at its height; lost when it
// crosses the middle of the bottom street, or lies still for good. Everything is seeded by the challenge, so
// the same block spills the same way every try: a line can be learned.
// Pure: no DOM, no three.js, no clock (the frame's dt comes in the sample).
import { clock, medalFor } from './shared.mjs';

const G = 9.81;
const RULES = Object.freeze({
  seconds: 40, // the run's backstop: whatever is still on the street then is lost
  falseStart: 8, // m: the car may have crept this far from its start by GO
  substep: 1 / 120, // s: the cargo's physics step (and the catch test's)
  frameCap: 0.16, // s: main.js advances the sim at most this far a frame; the cargo keeps step with it
  reachLong: 0.35, reachSide: 0.4, // m: the catch box is the car's (2.2 by 0.95 half) grown by these
  under: 0.25, over: 1.65, // m: a piece counts from this far under the car's floor to this far over it
  restSpeed: 0.08, restSeconds: 4, // a piece slower than this for this long has stopped for good
  crown: 0.012, // the street's crown: the road falls this much toward each gutter
  lipHop: 0.15, lipHopMax: 2.4, lipShare: 0.6, // the gutter pan at the bottom crossing throws this share of the pieces up at this times their speed (m/s)
  nearMiss: 3, // m: a piece lost this close to the car's box was a near miss
  saySpacing: 1.3, // s: the least time between two of the run's lines
  targetFar: 9, targetNear: 6, // m: the run box points at the nearest piece only when it is not at the bumper
});

/** What spills: how a piece looks and rolls. `roll` rolling resistance (share of g), `drag` air (1/m), `bounce` off curbs. */
export const CARGO = Object.freeze({
  orange: Object.freeze({ noun: 'orange', plural: 'oranges', shape: 'ball', radius: 0.09, colour: '#ff9a1f', roll: 0.012, drag: 0.0045, bounce: 0.38, wobble: 0.5, spill: 1 }),
  tomato: Object.freeze({ noun: 'tomato', plural: 'tomatoes', shape: 'ball', radius: 0.085, colour: '#e5432d', roll: 0.02, drag: 0.005, bounce: 0.22, wobble: 0.7, spill: 0.9 }),
  can: Object.freeze({ noun: 'can', plural: 'cans', shape: 'can', radius: 0.05, length: 0.17, colour: '#66e0ff', roll: 0.009, drag: 0.006, bounce: 0.3, wobble: 1.1, spill: 1.2 }),
});

/** The run's lines, by cargo: the robot's apologies as the crate spills, and the one for the last piece lost. */
export const LINES = Object.freeze({
  orange: Object.freeze({
    bursts: ['Crate down! The robot apologizes in eleven languages.', 'It tries to stand the crate up. More oranges.',
      'The robot files a bug report against gravity.', 'That was the whole crate. The robot updates its status to "learning".'],
    lastLost: 'The last orange got away. It has places to be.',
  }),
  tomato: Object.freeze({
    bursts: ['Heirloom tomatoes, loose. Each one has a name.', '"Please respect their journey," says the robot.',
      'The robot apologizes to each tomato by name.', 'That was the whole crate. The robot writes a thoughtful post about loss.'],
    lastLost: 'The last tomato got away. It was always going to be sauce.',
  }),
  can: Object.freeze({
    bursts: ['A case of Exit Strategy energy drink, loose. The startup calls it momentum.', 'More cans. The founder calls it scaling.',
      'The robot reports zero cans lost in its investor update.', 'That was the whole case. The startup announces a pivot to stairs.'],
    lastLost: 'The last can got away. It found its exit.',
  }),
});
const NEAR = ['So close.', 'Missed by a hair.', 'Right past the bumper.', 'That one had places to be.'];
const HOP = ['Caught on the hop!', 'Out of the air!', 'Nice grab!'];
const LAST = 'Last one!';

/**
 * The challenges this kind brings (kinds/index.mjs adds them to the Playground's list). Each is one real block,
 * found steep in the game's own ground and driven down in the game: `edge` the road graph's id (its a end is the
 * top), `bottom` the street at the foot (where the cargo is lost), `crateAt` and `startAt` m down from the top
 * crossing, `bursts` [seconds after GO, pieces], `medals` the counts for [bronze, silver, gold], `par` the
 * seconds a clean sweep is measured against.
 */
export const SPILL_CHALLENGES = Object.freeze([
  { id: 'spill-filbert', kind: 'oranges', district: 'russian', name: 'Oranges down Filbert', street: 'Filbert St',
    line: 'Catch the oranges before they reach Leavenworth.', edge: 'c5511000', bottom: 'Leavenworth St', cargo: 'orange',
    crateAt: 58, startAt: 14, bursts: [[0, 8], [1.5, 6], [3, 6], [4.5, 4]], medals: [10, 16, 21], par: 18 },
  { id: 'spill-22nd', kind: 'oranges', district: 'noe-valley', name: 'Tomatoes down 22nd St', street: '22nd St',
    line: 'Catch the heirloom tomatoes before they reach Church St.', edge: 'c1201000', bottom: 'Church St', cargo: 'tomato',
    crateAt: 16, startAt: 4, bursts: [[0, 6], [1.3, 6], [2.7, 6], [4, 4]], medals: [11, 16, 21], par: 13 },
  { id: 'spill-fillmore', kind: 'oranges', district: 'marina', name: 'Cans down Fillmore', street: 'Fillmore St',
    line: 'Catch the energy-drink cans before they reach Green St. Mind the uphill lane.', edge: 'c5560000', bottom: 'Green St', cargo: 'can',
    crateAt: 18, startAt: 5, startU: 2.8, bursts: [[0, 8], [1.4, 6], [2.8, 6], [4.2, 4]], medals: [8, 13, 18], par: 15 },
].map((c) => Object.freeze({ ...c, bursts: Object.freeze(c.bursts.map((b) => Object.freeze(b))), medals: Object.freeze(c.medals) })));

// ------------------------------------------------------------ the street

/** A seeded random generator (mulberry32): the same challenge spills the same way every try. */
export function seeded(text) {
  let a = 2166136261;
  for (const ch of String(text)) a = Math.imul(a ^ ch.charCodeAt(0), 16777619);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A polyline as a path: `at(s)` the point and its direction s metres along (straight on past either end). */
export function makePath(points) {
  const cum = [0];
  for (let i = 1; i < points.length; i++) cum.push(cum[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  const length = cum[cum.length - 1];
  const out = { x: 0, z: 0, fx: 0, fz: -1 };
  /** The point s metres along (into `into`, reused: no allocation in the hot path). */
  function at(s, into = out) {
    let i = 1;
    while (i < points.length - 1 && cum[i] < s) i++;
    const a = points[i - 1], b = points[i], seg = cum[i] - cum[i - 1] || 1;
    const fx = (b[0] - a[0]) / seg, fz = (b[1] - a[1]) / seg, d = s - cum[i - 1];
    into.x = a[0] + fx * d; into.z = a[1] + fz * d; into.fx = fx; into.fz = fz;
    return into;
  }
  /** Along and across of a world point (across + to the right of the way down). */
  function frameOf(x, z) {
    let best = null;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i], seg = cum[i] - cum[i - 1] || 1;
      const fx = (b[0] - a[0]) / seg, fz = (b[1] - a[1]) / seg, dx = x - a[0], dz = z - a[1];
      const t = Math.max(i === 1 ? -Infinity : 0, Math.min(i === points.length - 1 ? Infinity : seg, dx * fx + dz * fz));
      const u = -dx * fz + dz * fx, px = a[0] + fx * t - x, pz = a[1] + fz * t - z, d = px * px + pz * pz;
      if (!best || d < best.d) best = { d, s: cum[i - 1] + t, u };
    }
    return { s: best.s, u: best.u };
  }
  return { points, cum, length, at, frameOf };
}

/** Heights every metre along a path (from `ground`, or straight between the end heights), and the grade there. */
export function makeProfile(path, ground, ends = null, before = 24, after = 60) {
  const n = Math.ceil(path.length + before + after) + 1, h = new Float64Array(n), p = { x: 0, z: 0, fx: 0, fz: 0 };
  for (let i = 0; i < n; i++) {
    const s = i - before;
    path.at(s, p);
    h[i] = ground ? ground(p.x, p.z) : ends[0] + (ends[1] - ends[0]) * Math.max(0, Math.min(1, s / path.length));
  }
  /** Height at s (linear between the samples). */
  const height = (s) => {
    const f = Math.max(0, Math.min(n - 1.000001, s + before)), i = Math.floor(f);
    return h[i] + (h[i + 1] - h[i]) * (f - i);
  };
  /** Grade at s: rise per metre over 2 m (negative going down the block). */
  const grade = (s) => (height(s + 1) - height(s - 1)) / 2;
  return { h, before, height, grade };
}

// ------------------------------------------------------------ the cargo

const WAIT = 0, ROLL = 1, AIR = 2, CAUGHT = 3, LOST = 4;
/** A piece's state, as the view reads it (kinds/oranges.view.js). */
export const PIECE = Object.freeze({ WAIT, ROLL, AIR, CAUGHT, LOST });

/**
 * The crate's pieces for a run: plain typed arrays the view reads without copying. Each piece has its spill time
 * (its burst, spread over a short pour) and its throw out of the crate, all drawn from the seeded generator.
 */
export function makeCargo(ch, random = seeded(ch.id)) {
  const kind = CARGO[ch.cargo] ?? CARGO.orange;
  const total = ch.bursts.reduce((a, [, n]) => a + n, 0);
  const f = (n) => new Float64Array(n);
  const c = { n: total, kind, s: f(total), u: f(total), y: f(total), vs: f(total), vu: f(total), vy: f(total), spin: f(total), rest: f(total),
    at: f(total), // when it spills (s after GO)
    wob: f(total), wobAt: f(total), // its wobble (m/s^2 across) and when that changes
    since: f(total), // when it was caught or lost (s after GO): the view's squash and fade
    near: f(total), // the closest it came to the car's box while live, m (0: not yet): a near miss when lost
    burst: new Uint8Array(total), state: new Uint8Array(total), how: new Uint8Array(total) }; // how: 1 caught in the air, 2 lost near the car
  let i = 0;
  ch.bursts.forEach(([t, n], b) => {
    for (let k = 0; k < n; k++, i++) {
      c.burst[i] = b;
      c.at[i] = t + random() * 0.45; // (a pour, not a single drop)
      c.s[i] = ch.crate.s + (random() - 0.5) * 0.5;
      c.u[i] = ch.crate.u + (random() - 0.5) * 0.4;
      c.y[i] = 0.35 + random() * 0.25;
      // (out of the crate toward the middle of the street and down the hill)
      c.vs[i] = (0.6 + random() * 2.2) * kind.spill;
      c.vu[i] = -Math.sign(ch.crate.u || 1) * (0.4 + random() * 2.6) * kind.spill;
      c.vy[i] = random() * 1.2;
      c.wob[i] = (random() - 0.5) * 2 * kind.wobble;
      c.wobAt[i] = c.at[i] + 0.3 + random() * 0.4;
    }
  });
  c.random = random;
  return c;
}

/** The car's catch box at a pose, for the test (the box is the sim's: src/sim/car.ts CAR.halfLength, halfWidth). */
const BOX = { hl: 2.2 + RULES.reachLong, hw: 0.95 + RULES.reachSide };

/**
 * Step the cargo by `dt` seconds (from `t0` after GO) with the car moving from pose `from` to `to` ({ x, z, heading,
 * lift } , lift = the car's floor over the road). Fills `out` with what happened ({ caught: [i], lost: [i] }).
 */
export function stepCargo(c, ch, t0, dt, from, to, out, R = RULES) {
  const k = c.kind, r = k.radius, half = ch.halfWidth - r, lip = ch.lipAt, lost = ch.lostAt, path = ch.path, prof = ch.profile;
  const steps = Math.max(1, Math.ceil(dt / R.substep - 1e-9)), h = dt / steps;
  const p = { x: 0, z: 0, fx: 0, fz: 0 };
  for (let n = 0; n < steps; n++) {
    const t = t0 + (n + 1) * h, w = (n + 1) / steps;
    // (the car between the two drawn frames: no piece slips through it at a low frame rate)
    let cx = 0, cz = 0, cfx = 0, cfz = 0, lift = 0, carOn = false;
    if (from && to) {
      cx = from.x + (to.x - from.x) * w; cz = from.z + (to.z - from.z) * w;
      const hd = from.heading + Math.atan2(Math.sin(to.heading - from.heading), Math.cos(to.heading - from.heading)) * w;
      cfx = Math.sin(hd); cfz = -Math.cos(hd); lift = from.lift + (to.lift - from.lift) * w; carOn = true;
    }
    for (let i = 0; i < c.n; i++) {
      let st = c.state[i];
      if (st === CAUGHT || st === LOST) continue;
      if (st === WAIT) { if (t < c.at[i]) continue; st = c.state[i] = AIR; }
      const gr = prof.grade(c.s[i]), cosA = 1 / Math.sqrt(1 + gr * gr);
      let vs = c.vs[i], vu = c.vu[i];
      const speed = Math.hypot(vs, vu);
      if (st === ROLL) {
        // gravity down the grade (a rolling ball keeps 5/7 of it), the crown toward the gutters, the wobble
        let as = (5 / 7) * G * -gr * cosA, au = 0;
        if (c.s[i] < lip && Math.abs(c.u[i]) > 0.3) au += (5 / 7) * G * R.crown * Math.sign(c.u[i]);
        if (t >= c.wobAt[i]) { c.wob[i] = (c.random() - 0.5) * 2 * k.wobble; c.wobAt[i] = t + 0.35 + c.random() * 0.35; }
        au += c.wob[i] * Math.min(1, speed / 5);
        vs += as * h; vu += au * h;
        // rolling resistance and air, against the motion
        const v = Math.hypot(vs, vu);
        if (v > 1e-9) {
          const slow = Math.min(v, (k.roll * G * cosA + k.drag * v * v) * h) / v;
          vs -= vs * slow; vu -= vu * slow;
        }
        // the gutter pan at the bottom crossing throws it up
        const sNext = c.s[i] + vs * h;
        if (c.s[i] < lip && sNext >= lip && vs > 3 && c.random() < R.lipShare) {
          c.vy[i] = Math.min(R.lipHopMax, R.lipHop * vs) * (0.7 + 0.6 * c.random());
          st = c.state[i] = AIR;
        }
      } else {
        // in the air: gravity, a little air, and the road coming up under it
        c.vy[i] -= G * h;
        const v = Math.hypot(vs, vu), slow = Math.min(v, k.drag * v * v * h) / (v || 1);
        vs -= vs * slow; vu -= vu * slow;
      }
      // the road under it moves up or down with the grade: its height is kept over the road (y), its speed along the road (vs)
      let s = c.s[i] + vs * h, u = c.u[i] + vu * h;
      if (st === AIR) {
        const dropHere = prof.height(s) - prof.height(c.s[i]);
        c.y[i] += c.vy[i] * h - dropHere;
        if (c.y[i] <= r) {
          // landing: a bounce while it comes down hard, then it rolls
          const into = -c.vy[i] + vs * prof.grade(s);
          c.y[i] = r;
          if (into > 1.2) { c.vy[i] = vs * prof.grade(s) + into * 0.35; vs *= 0.94; vu *= 0.94; } else { c.vy[i] = 0; st = c.state[i] = ROLL; }
        }
      }
      // curbs: along the block, not in the crossings
      if (s > 0 && s < lip && Math.abs(u) > half) {
        u = Math.sign(u) * half;
        if (u * vu > 0) {
          // (into the curb: a bounce that costs a little of the speed down the hill; resting along the gutter costs nothing)
          const hard = Math.abs(vu);
          vu = -vu * k.bounce; vs *= 1 - Math.min(0.1, 0.03 * hard);
          if (hard > 2.5 && st === ROLL) { c.vy[i] = 0.25 * hard; st = c.state[i] = AIR; }
        }
      }
      c.s[i] = s; c.u[i] = u; c.vs[i] = vs; c.vu[i] = vu;
      c.spin[i] += Math.hypot(vs, vu) * h / r;
      // caught: inside the car's box at its height
      if (carOn) {
        path.at(s, p);
        const ox = p.x - p.fz * u, oz = p.z + p.fx * u; // (right of the way down: (-fz, fx))
        const dx = ox - cx, dz = oz - cz, along = dx * cfx + dz * cfz, across = -dx * cfz + dz * cfx, rel = c.y[i] - r - lift;
        if (Math.abs(along) <= BOX.hl + r && Math.abs(across) <= BOX.hw + r && rel >= -R.under && rel <= R.over) {
          c.state[i] = CAUGHT; c.since[i] = t; c.how[i] = st === AIR ? 1 : 0; out.caught.push(i);
          continue;
        }
        const gap = Math.max(0, Math.abs(along) - BOX.hl, Math.abs(across) - BOX.hw);
        if (!(c.near[i] > 0) || gap < c.near[i]) c.near[i] = Math.max(1e-6, gap); // (the closest it came: a near miss when lost)
      }
      // lost: across the bottom street, or still for good
      if (s >= lost || s < -12) { c.state[i] = LOST; c.since[i] = t; out.lost.push(i); continue; }
      if (st === ROLL && Math.hypot(vs, vu) < R.restSpeed) {
        if ((c.rest[i] += h) >= R.restSeconds) { c.state[i] = LOST; c.since[i] = t; out.lost.push(i); }
      } else c.rest[i] = 0;
    }
  }
  return out;
}

// ------------------------------------------------------------ the score

/** 100 a piece; a clean sweep (every piece) adds 300 and 20 a second under par. Medals by the count caught. */
export function spillScore(caught, total, seconds, ch) {
  const sweep = caught === total;
  const bonus = sweep ? 300 + Math.max(0, Math.round((ch.par - seconds) * 20)) : 0;
  const kind = CARGO[ch.cargo] ?? CARGO.orange, noun = total === 1 ? kind.noun : kind.plural;
  return {
    score: caught * 100 + bonus,
    medal: medalFor(caught, ch.medals),
    detail: `${caught} of ${total} ${noun}` + (sweep ? ` · all in ${clock(seconds)}` : ` · ${total - caught} got away`),
  };
}

// ------------------------------------------------------------ the kind

const cap = (w) => w[0].toUpperCase() + w.slice(1);

export const oranges = Object.freeze({
  id: 'oranges', label: 'Hill spill', plural: 'hill spills', colour: '#e070ff', glyph: 'O',
  rules: RULES,
  placed: true,
  countsUp: true,
  challenges: SPILL_CHALLENGES,
  icon(g) { // two oranges bouncing down a hill, the first with its leaf
    g.beginPath(); g.moveTo(-0.72, -0.08); g.lineTo(0.72, 0.56); g.lineTo(-0.72, 0.56); g.closePath(); g.fill();
    g.beginPath(); g.arc(-0.16, -0.2, 0.25, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.arc(0.47, 0.08, 0.17, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.ellipse(-0.02, -0.52, 0.15, 0.06, -0.6, 0, Math.PI * 2); g.fill();
  },
  /**
   * The block from `env.roads` (the edge's a end is the top; turned round when the ground says otherwise), its
   * heights from `env.ground` (the game's; a spec may pass its own). Null without roads: it cannot be placed.
   */
  resolve(c, { roads = null, ground = null } = {}) {
    const edge = roads?.edges?.find((e) => e.id === c.edge);
    if (!edge) return null;
    let points = edge.points.map((p) => [p[0], p[1]]), bottomNode = edge.b;
    const nodeY = (id) => roads.nodes?.find?.((n) => n.id === id)?.y;
    let ends = [nodeY(edge.a) ?? 0, nodeY(edge.b) ?? 0];
    const hi = (p) => ground(p[0], p[1]);
    if (ground ? hi(points[0]) < hi(points[points.length - 1]) : ends[0] < ends[1]) { points = points.reverse(); ends = ends.reverse(); bottomNode = edge.a; }
    const path = makePath(points), profile = makeProfile(path, ground, ends);
    const halfWidth = (edge.widthM ?? 8) / 2;
    // (the bottom street's half width puts the gutter pan where its crossing starts)
    const across = roads.edges.filter((e) => (e.a === bottomNode || e.b === bottomNode) && e.name !== edge.name);
    const crossHalf = (across.length ? Math.max(...across.map((e) => e.widthM ?? 11)) : 11) / 2;
    const p = path.at(c.startAt, { x: 0, z: 0, fx: 0, fz: 0 }), su = c.startU ?? 0;
    const start = { x: p.x - p.fz * su, z: p.z + p.fx * su, heading: Math.atan2(p.fx, -p.fz) };
    const crateU = halfWidth - 0.7, q = path.at(c.crateAt, { x: 0, z: 0, fx: 0, fz: 0 });
    return { ...c, path, profile, halfWidth, length: path.length, lostAt: path.length, lipAt: path.length - crossHalf, start,
      crate: { s: c.crateAt, u: crateU, x: q.x - q.fz * crateU, z: q.z + q.fx * crateU, heading: start.heading },
      total: c.bursts.reduce((a, [, n]) => a + n, 0) };
  },
  goal: (c) => `${c.total} ${CARGO[c.cargo]?.plural ?? 'pieces'} · gold ${c.medals[2]}`,
  /** `extra.ground`: the road's height under the car (the game's; else the block's profile); `extra.seed`: another spill (specs). */
  createRun(ch, extra = {}) {
    const cargo = makeCargo(ch, seeded(extra.seed ?? ch.id));
    const kind = cargo.kind, lines = LINES[ch.cargo] ?? LINES.orange, total = cargo.n;
    const st = { hud: { clock: 0, lines: [], target: null, progress: 0 }, time: 0, cargo, caught: 0, lost: 0, burst: -1, prev: null,
      sayAt: -9, said: { first: false, last: false }, near: 0, aim: -1, hits: null, finish: null };
    const out = { caught: [], lost: [] };
    const ahead = { x: 0, z: 0, fx: 0, fz: 0 };
    const under = extra.ground ?? ((x, z) => ch.profile.height(ch.path.frameOf(x, z).s));
    // (the car's pose at the last two frames, two objects swapped: the view reads `prev` for the car)
    let spare = { x: 0, z: 0, heading: 0, lift: 0 };
    const pose = (car, into) => {
      into.x = car.x; into.z = car.z; into.heading = car.heading;
      into.lift = car.y === undefined ? 0 : car.y - under(car.x, car.z); // (the car's floor over the road)
      return into;
    };
    function step(s) {
      const events = [], car = s.car;
      const say = (text, seconds = 1.6, force = false) => {
        if (!force && st.time - st.sayAt < RULES.saySpacing) return;
        st.sayAt = st.time; events.push({ type: 'say', text, seconds });
      };
      if (!st.prev) {
        // (the first step after GO: a car that left its start during the countdown jumped the gun)
        if (Math.hypot(car.x - ch.start.x, car.z - ch.start.z) > RULES.falseStart) return { status: 'failed', reason: 'False start: wait for GO.', hud: st.hud, events };
        st.prev = pose(car, { x: 0, z: 0, heading: 0, lift: 0 });
      }
      const dt = Math.min(RULES.frameCap, Math.max(0, s.dt ?? 0));
      const now = pose(car, spare);
      out.caught.length = 0; out.lost.length = 0;
      stepCargo(cargo, ch, st.time, dt, st.prev, now, out);
      spare = st.prev; st.prev = now; st.time += dt;
      // the robot's lines as each burst spills
      const b = ch.bursts.findLastIndex(([t]) => st.time >= t);
      // (the first one shows over "GO!": it stays longer)
      if (b > st.burst) { st.burst = b; say(lines.bursts[Math.min(b, lines.bursts.length - 1)], b ? 1.8 : 2.8, true); events.push({ type: 'burst', n: b }); }
      for (const i of out.caught) {
        st.caught++;
        events.push({ type: 'catch', i, air: cargo.how[i] === 1 });
        if (cargo.how[i] === 1) say(HOP[st.caught % HOP.length]);
      }
      for (const i of out.lost) {
        st.lost++;
        const near = cargo.near[i] > 0 && cargo.near[i] <= RULES.nearMiss;
        if (near) cargo.how[i] = 2;
        events.push({ type: 'lost', i, near });
        if (st.caught + st.lost >= total) say(lines.lastLost, 2.2, true);
        else if (near) { st.near++; say(NEAR[st.near % NEAR.length]); } else if (!st.said.first) { st.said.first = true; say(`One got away. ${ch.bottom} has it now.`); }
      }
      const live = total - st.caught - st.lost;
      if (live === 1 && !st.said.last && st.time >= ch.bursts[ch.bursts.length - 1][0] + 0.5) { st.said.last = true; say(LAST, 1.4, true); }
      if (st.hits === null || (car.hits ?? 0) < st.hits) st.hits = car.hits ?? 0;
      // done: every piece caught or lost, or the clock ran out
      if (live === 0 || st.time >= RULES.seconds) {
        if (live) { for (let i = 0; i < total; i++) if (cargo.state[i] !== CAUGHT && cargo.state[i] !== LOST) { cargo.state[i] = LOST; cargo.since[i] = st.time; st.lost++; } }
        st.finish = st.time;
        return { status: 'done', result: { ...spillScore(st.caught, total, st.time, ch), caught: st.caught, total, seconds: st.time }, hud: st.hud, events };
      }
      // the run box: the count, the gauge of what is still on the street, and the nearest piece
      let inCrate = 0, best = -1, bd = Infinity;
      for (let i = 0; i < total; i++) {
        const state = cargo.state[i];
        if (state === WAIT) { inCrate++; continue; }
        if (state !== ROLL && state !== AIR) continue;
        ch.path.at(cargo.s[i], ahead);
        const d = Math.hypot(ahead.x - ahead.fz * cargo.u[i] - car.x, ahead.z + ahead.fx * cargo.u[i] - car.z);
        if (d < bd) { bd = d; best = i; }
      }
      const rolling = live - inCrate;
      // (the arrow and the gold column only when the nearest piece is not already at the bumper)
      if (best < 0 || bd < RULES.targetNear) st.aim = -1;
      else if (bd > RULES.targetFar || st.aim >= 0) st.aim = best;
      let target = null;
      if (st.aim >= 0) { ch.path.at(cargo.s[st.aim], ahead); target = { x: ahead.x - ahead.fz * cargo.u[st.aim], z: ahead.z + ahead.fx * cargo.u[st.aim], label: cap(kind.noun) }; }
      else if (best < 0 && inCrate) target = { x: ch.crate.x, z: ch.crate.z, label: 'Crate' };
      const second = inCrate ? `${inCrate} more in the crate` : st.lost ? `${st.lost} got away` : `Before ${ch.bottom}`;
      st.hud = { clock: st.time, progress: (st.caught + st.lost) / total, target,
        lines: [`Caught ${st.caught} · ${rolling} still rolling`, second],
        // (the gauge fills as the crate spills and drains as the street is cleared; never red: a full street is the chance, not the danger)
        meter: { label: 'On the street', value: rolling / total, tone: kind.colour, warn: 2 } };
      return { status: 'running', hud: st.hud, events };
    }
    return { step, state: st };
  },
  notify: (e) => (e.type === 'say' ? { toast: e.text, seconds: e.seconds } : null),
});
