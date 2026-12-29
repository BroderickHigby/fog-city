// Street objects a car moves (owner, 2026-11-29: "I should be able to knock over trash cans and stuff
// like that"; 2026-12-24: "when you run into a food cart, the food cart should move"). Pure and
// deterministic: no three.js, no clock.
//
// Every object is a solid box with a real weight and size from one table (weights.mjs) that slides,
// tips and tumbles (body.mjs). When the car's body reaches one, the two trade momentum at the bumper:
//   - a cone or a crate flies and the car hardly feels it;
//   - a loaded cart shoves back: the car loses what the cart gains, off `speed` and `lateral` only
//     (grip, springs and the car's weight belong to race/car-step.mjs and suspension.mjs);
//   - a tall object struck low tips back over the hood, a low one slides;
//   - an object made of parts (a market table and its fruit trays) comes apart.
// Loose objects bounce off walls, knock on the lighter things they run into, and stop short of people:
// this is objects only, nobody is ever hit. Planters, cabinets, bus shelters and hydrants break off their
// bolts and go too, at a price by their weight (2026-12-25); bollards still stop the car.
//
// Sources (the furniture kit, the furniture layer, the patio layer, the market stalls) register a
// `near(point, reach)` that lists their items:
//   { key, kind, x, z, y, yaw }     its place: the middle of its base, its turn about +y
//   size, kg                        when they are not the table's
//   feet: [{ x, z, r }]             the circles the car must reach, when it is not its whole outline (a
//                                   canopy stands on four legs)
//   parts: [{ key, kind, x, y, z, yaw, size }]  what comes off it when it is struck (y: the part's base)
// and draw a loose item at pose(key) instead of its place (pose.js).
import { CAR } from '../../src/sim/car.ts';
import { makeBody, moveBody, push, give, velocityAt, reach as halfReach, middle, span, tiltOf, wake } from './body.mjs';
import { weightOf, footprint, HEAVY_KG } from './weights.mjs';

export const KNOCK = Object.freeze({
  /** Restitution of a slow hit; a fast one crushes instead of bouncing (full up to `crush` m/s). */
  restitution: 0.3, crush: 14,
  /** The bumper's height over the road, and how high the car's body reaches (m). */
  bumper: 0.5, hood: 1.3,
  /** The most speed one hit gives an object (m/s): past it the energy goes into bending it. */
  fastest: 24,
  /** The nose sheds light things to the side it struck them on, so the car does not run them down again:
   * the push to the side, as a share of the push ahead, for a light (`lightKg`) and a heavy (`heavyKg`) object. */
  shed: 0.6, shedHeavy: 0.3, lightKg: 60, heavyKg: 220, sideLeast: 0.6,
  /** Upward speed a light object takes from the sloped nose, per m/s of the hit, and its cap. */
  hop: 0.07, hopMost: 2.4,
  /** The car's next blow to the same loose object, s; heavier than this, it never sinks into the car. */
  again: 0.12, pushedKg: 12,
  /** Loose objects further than this from the car (m) and still moving come to rest at once: this many ticks of their fall at most. */
  forget: 150, fallTicks: 240,
  /** At most this many objects move at once; the oldest stops first. */
  most: 40,
});
/** What spills from a struck litter bin: the kinds, in order, and the most pieces that lie about at once. */
export const SPILL = Object.freeze({ kinds: Object.freeze(['spill-bag', 'spill-cup', 'spill-paper', 'spill-box', 'spill-cup', 'spill-paper', 'spill-cup']), most: 56 });
const spills = (kind) => kind.startsWith('spill-');
/** The trash in a bin, stacked up to its mouth: parts that come off it like a stall's trays. */
const spillOf = (it) => it.kind !== 'litter-bin' ? [] : SPILL.kinds.map((kind, i) => ({
  key: it.key + '/spill' + i, kind, x: it.x + 0.12 * scatter(it.key, 20 + i), z: it.z + 0.12 * scatter(it.key, 40 + i),
  y: (it.y ?? 0) + 0.5 + 0.08 * i, yaw: 3 * scatter(it.key, 60 + i),
}));
/** The kinds the knockables take over (from the furniture kit and the furniture layer). */
export const KNOCKABLE_KINDS = Object.freeze(['litter-bin', 'bench', 'bench-city', 'bench-promenade', 'news-rack', 'news-rack-row', 'bike-rack', 'bike-rack-u', 'bike-rack-ring',
  'planter-concrete', 'utility-cabinet', 'signal-cabinet', 'bus-shelter', 'hydrant']);
export const knockMass = (kind) => weightOf(kind).kg;

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
/** A steady number in [-1, 1) from a key: how one part scatters differently from the next. */
function scatter(key, n) {
  let h = 2166136261 ^ n;
  for (let i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 16777619); }
  h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); h ^= h >>> 15;
  return (h >>> 0) / 2147483648 - 1;
}

/**
 * floor(x, z): the ground under a loose object (default: the height it stood on);
 * blocked(x, z, r): a wall there; people(point): circles { x, z, r } nobody may be hit in.
 */
export function createKnocks({ floor = null, blocked = null, people = null } = {}) {
  const sources = [];
  const loose = new Map();
  let knocked = 0, clock = 0, changes = 0;

  const feetOf = (it) => it.feet ?? footprint(it.x, it.z, it.yaw ?? 0, it.size ?? weightOf(it.kind).size);
  const axes = (car) => { const fx = Math.sin(car.heading), fz = -Math.cos(car.heading); return { fx, fz, rx: -fz, rz: fx }; };

  /** Set an item loose: its body and, where it has parts, theirs. Returns its state. */
  function free(it) {
    const row = weightOf(it.kind);
    const s = Object.assign(makeBody({ x: it.x, y: it.y ?? 0, z: it.z, yaw: it.yaw ?? 0, kg: it.kg ?? row.kg, size: it.size ?? row.size, low: row.low }), { kind: it.kind, struck: -1 });
    loose.set(it.key, s);
    if (!spills(it.kind)) knocked++;
    changes++;
    // (settled objects cost nothing; only the moving ones count)
    let moving = 0, oldest = null;
    for (const b of loose.values()) if (!b.rest) { moving++; oldest ??= b; }
    if (moving > KNOCK.most) { oldest.rest = true; oldest.vx = oldest.vy = oldest.vz = oldest.wx = oldest.wy = oldest.wz = 0; }
    return s;
  }
  /** The parts of a struck item fly on with it, each a little its own way. */
  function shedParts(it, s) {
    const trash = it.parts ? [] : spillOf(it);
    if (trash.length) {
      // (old trash is cleared away first)
      let over = trash.length - SPILL.most;
      for (const b of loose.values()) if (spills(b.kind)) over++;
      for (const [key, b] of loose) { if (over <= 0) break; if (spills(b.kind)) { loose.delete(key); over--; } }
    }
    for (const part of it.parts ?? trash) {
      if (loose.has(part.key)) continue;
      const p = free(part);
      p.floor = s.floor; // (it falls to the ground its parent stands on)
      const v = velocityAt(s, p.x - s.x, p.y - s.y, p.z - s.z), hit = Math.hypot(s.vx, s.vz), loosely = 0.1 * Math.min(hit, 14);
      p.vx = v[0] * 0.85 + scatter(part.key, 1) * loosely;
      p.vz = v[2] * 0.85 + scatter(part.key, 2) * loosely;
      p.vy = Math.min(3, 0.12 * hit * (1 + 0.6 * scatter(part.key, 3)));
      p.wx = scatter(part.key, 4) * Math.min(8, hit * 0.5); p.wz = scatter(part.key, 5) * Math.min(8, hit * 0.5);
    }
  }

  /**
   * The blow between the car's body and an object: `along`, `across` where the object is in the car's
   * frame, `ef`, `er` its half reach there. Changes `s`; returns the car's velocity change and contact.
   */
  function blow(car, s, key, { along, across, ef, er }) {
    const { fx, fz, rx, rz } = axes(car);
    const lateral = car.lateral ?? 0;
    const cvx = fx * car.speed + rx * lateral, cvz = fz * car.speed + rz * lateral;
    // Which face met it: the one it has sunk through for the shortest time.
    const vf = (cvx - s.vx) * fx + (cvz - s.vz) * fz, vr = (cvx - s.vx) * rx + (cvz - s.vz) * rz;
    const df = CAR.halfLength + ef - Math.abs(along), dr = CAR.halfWidth + er - Math.abs(across);
    const sf = along < 0 ? -1 : 1, sr = across < 0 ? -1 : 1;
    const tf = vf * sf > 0.02 ? df / (vf * sf) : Infinity, tr = vr * sr > 0.02 ? dr / (vr * sr) : Infinity;
    if (tf === Infinity && tr === Infinity) return null;
    let nx, nz, aside = 0;
    if (tf <= tr) {
      const heavy = clamp((s.kg - KNOCK.lightKg) / (KNOCK.heavyKg - KNOCK.lightKg), 0, 1);
      const off = clamp(across / CAR.halfWidth, -1, 1);
      nx = fx * sf; nz = fz * sf;
      aside = sr * Math.max(KNOCK.sideLeast * (1 - 0.35 * heavy), Math.abs(off)) * (KNOCK.shed + (KNOCK.shedHeavy - KNOCK.shed) * heavy);
    } else { nx = rx * sr; nz = rz * sr; }
    // Where they touch: at the bumper, or as near to it as the object reaches.
    const [low, high] = span(s);
    const height = clamp(s.floor + KNOCK.bumper, low + 0.02, Math.max(low + 0.02, high - 0.02));
    const pa = clamp(along, -CAR.halfLength, CAR.halfLength), pc = clamp(across, -CAR.halfWidth, CAR.halfWidth);
    const px = car.x + fx * pa + rx * pc, pz = car.z + fz * pa + rz * pc;
    const ax = px - s.x, ay = height - s.y, az = pz - s.z;
    const [ux, , uz] = velocityAt(s, ax, ay, az);
    const vn = (cvx - ux) * nx + (cvz - uz) * nz;
    if (!(vn > 0.05)) return null;
    const e = KNOCK.restitution * Math.min(1, KNOCK.crush / vn);
    let j = (1 + e) * vn / (1 / CAR.mass + give(s, ax, ay, az, nx, 0, nz));
    const room = Math.max(0, KNOCK.fastest - (s.vx * nx + s.vz * nz));
    j = Math.min(j, room * s.kg);
    if (!(j > 0)) return null;
    // (the full push along the car, and a share of it to the side: the nose sheds it)
    nx += rx * aside; nz += rz * aside;
    const l = Math.hypot(nx, nz);
    nx /= l; nz /= l; j *= l;
    push(s, ax, ay, az, j * nx, 0, j * nz);
    if (s.kg < KNOCK.heavyKg) s.vy = Math.max(s.vy, Math.min(KNOCK.hopMost, KNOCK.hop * vn) * (1 - s.kg / KNOCK.heavyKg));
    wake(s);
    s.struck = clock;
    return { dx: -j * nx / CAR.mass, dz: -j * nz / CAR.mass, contact: { key: 'knock:' + key, j, nx: -nx, nz: -nz, jt: 0, tx: -nz, tz: nx, x: px, z: pz, speed: vn } };
  }

  /** Where a circle or a loose body is in the car's frame when the two overlap, else null. */
  function meets(car, x, z, ef, er) {
    const { fx, fz, rx, rz } = axes(car), dx = x - car.x, dz = z - car.z;
    const along = dx * fx + dz * fz, across = dx * rx + dz * rz;
    return Math.abs(along) <= CAR.halfLength + ef && Math.abs(across) <= CAR.halfWidth + er ? { along, across, ef, er } : null;
  }

  /** A standing object as a box in the car's frame: its middle and half reach along and across. */
  function whole(car, it) {
    const { fx, fz, rx, rz } = axes(car), [w, , d] = it.size ?? weightOf(it.kind).size, c = Math.cos(it.yaw ?? 0), n = Math.sin(it.yaw ?? 0);
    const dx = it.x - car.x, dz = it.z - car.z;
    const over = (x, z) => Math.abs(x * c - z * n) * w / 2 + Math.abs(x * n + z * c) * d / 2;
    return { along: dx * fx + dz * fz, across: dx * rx + dz * rz, ef: over(fx, fz), er: over(rx, rz) };
  }
  const wallReach = (s) => Math.min(...s.half) + 0.05;
  /** True when a body moved to (x, z) would come within a step of someone it is moving toward. */
  const reaches = (s, x, z) => Boolean(people?.(s).some((p) => {
    const dx = p.x - x, dz = p.z - z, d = Math.hypot(dx, dz) || 1;
    return d - (p.r ?? 0.35) - halfReach(s, dx / d, dz / d) < 0.3 && d < Math.hypot(p.x - s.x, p.z - s.z);
  }));

  /** One tick of a loose body: ground, walls, people, and the standing things in its way. */
  function carry(key, s, dt) {
    const ox = s.x, oz = s.z;
    const v = Math.hypot(s.vx, s.vz);
    if (people && v > 0.05) for (const p of people(s)) {
      const dx = p.x - s.x, dz = p.z - s.z, d = Math.hypot(dx, dz) || 1, nx = dx / d, nz = dz / d;
      const toward = s.vx * nx + s.vz * nz;
      // (it stops a step short of anyone, whatever it was doing)
      if (toward > 0 && d - (p.r ?? 0.35) - halfReach(s, nx, nz) < 0.35 + toward * 0.12) { s.vx -= toward * nx; s.vz -= toward * nz; s.wx *= 0.5; s.wz *= 0.5; }
    }
    let ground = s.floor;
    if (floor) {
      const y = floor(s.x, s.z);
      // (what it stood on can be a little off the driving surface, a paved plaza: it keeps that until it leaves the level)
      s.home ??= y;
      if (Math.abs(y - s.home) > 0.07) s.over = 0; else s.over ??= clamp(s.floor - y, -0.4, 0.4);
      if (Number.isFinite(y) && y + s.over < s.floor + 0.35) ground = y + s.over;
    }
    moveBody(s, dt, ground);
    if (blocked && v > 0.05) {
      const r = wallReach(s);
      if (blocked(s.x, s.z, r) && !blocked(ox, oz, r)) {
        // The wall takes the part of the motion that runs into it.
        if (!blocked(ox, s.z, r)) { s.x = ox; s.vx *= -0.2; }
        else if (!blocked(s.x, oz, r)) { s.z = oz; s.vz *= -0.2; }
        else { s.x = ox; s.z = oz; s.vx *= -0.2; s.vz *= -0.2; }
        s.wx *= 0.6; s.wy *= 0.6; s.wz *= 0.6;
      }
    }
    if (v < 1.5) return;
    for (const source of sources) for (const it of source.near(s, 1.5)) {
      if (loose.has(it.key) || (it.kg ?? knockMass(it.kind)) > 3 * s.kg) continue;
      for (const f of feetOf(it)) {
        const dx = f.x - s.x, dz = f.z - s.z, d = Math.hypot(dx, dz) || 1, nx = dx / d, nz = dz / d;
        const vn = s.vx * nx + s.vz * nz;
        if (vn < 1 || d > f.r + halfReach(s, nx, nz) || span(s)[0] > (it.y ?? 0) + 1) continue;
        const other = free(it), ay = clamp(s.y, other.floor + 0.1, other.floor + 2 * other.half[1]) - other.y;
        const j = 1.1 * vn / (1 / s.kg + give(other, 0, ay, 0, nx, 0, nz));
        push(other, 0, ay, 0, j * nx, 0, j * nz);
        s.vx -= j * nx / s.kg; s.vz -= j * nz / s.kg;
        shedParts(it, other);
        break;
      }
    }
  }

  return {
    /** A source: { near(point, reach) => items }. */
    add(source) { sources.push(source); return source; },
    remove(source) { const i = sources.indexOf(source); if (i >= 0) sources.splice(i, 1); },
    knocked: (key) => loose.has(key),
    /** A loose item's body (body.mjs: center of mass x, y, z, turn q, cy its height over the base), or null. */
    pose: (key) => loose.get(key) ?? null,
    /** The trash that lies about: spilled(fn) calls fn(kind, body) for each piece. */
    spilled(fn) { for (const s of loose.values()) if (spills(s.kind)) fn(s.kind, s); },
    moving() { for (const s of loose.values()) if (!s.rest) return true; return false; },
    /** Goes up each time something comes loose or everything is put back. */
    changes: () => changes,
    /** The car's obstacles without the knockable objects (the step below meets those). */
    filter: (obstacles) => obstacles.filter((o) => !o.knock),
    /**
     * One tick after the car step: the objects the car's body reached are struck, the loose ones move.
     * Returns the car with the momentum the hits took (the car itself when nothing was hit). `contacts`,
     * when given, gains the heavy hits, as the car step lists its own: the springs, the crash sound.
     */
    step(car, dt, contacts = null) {
      clock += dt;
      let fell = false;
      for (const [key, s] of loose) if (!s.rest) {
        carry(key, s, dt);
        if (fell || s.rest || !(Math.abs(s.x - car.x) > KNOCK.forget || Math.abs(s.z - car.z) > KNOCK.forget)) continue;
        // (out of sight it falls to the end at once, one object a tick: nobody comes back to a thing that hangs in the air)
        fell = true;
        for (let i = 0; i < KNOCK.fallTicks && !s.rest; i++) carry(key, s, dt);
        s.rest = true; s.vx = s.vy = s.vz = s.wx = s.wy = s.wz = 0;
      }
      if (Math.hypot(car.speed, car.lateral ?? 0) < 0.3) return car;
      let now = car;
      const lose = (hit) => {
        if (!hit) return;
        const { fx, fz, rx, rz } = axes(car);
        now = { ...now, speed: now.speed + hit.dx * fx + hit.dz * fz, lateral: (now.lateral ?? 0) + hit.dx * rx + hit.dz * rz };
        if (contacts && hit.contact.j >= HEAVY_KG * 1.5) contacts.push(hit.contact);
      };
      // (the body sweeps up to 0.9 m a tick at top speed: also check half a tick back)
      const { fx, fz, rx, rz } = axes(car), lat = car.lateral ?? 0;
      const half = { ...car, x: car.x - (fx * car.speed + rx * lat) * dt * 0.5, z: car.z - (fz * car.speed + rz * lat) * dt * 0.5 };
      const around = Math.abs(car.speed) * dt + CAR.halfLength + 2;
      for (const source of sources) for (const it of source.near(car, around)) {
        if (loose.has(it.key)) continue;
        let at = null;
        for (const f of feetOf(it)) if ((at = meets(car, f.x, f.z, f.r, f.r) ?? meets(half, f.x, f.z, f.r, f.r))) break;
        if (!at) continue;
        // (struck on its outline the blow lands on the object as a whole; on a leg, at that leg)
        if (!it.feet) at = whole(car, it);
        const s = free(it), hit = blow(now, s, it.key, at);
        if (!hit) { loose.delete(it.key); knocked--; continue; }
        lose(hit);
        shedParts(it, s);
      }
      // A loose object still in the car's way is shoved on, and one lying in the road is struck again.
      for (const [key, s] of loose) {
        if (Math.abs(s.x - car.x) > around + 2 || Math.abs(s.z - car.z) > around + 2) continue;
        const [mx, , mz] = middle(s), ef = halfReach(s, fx, fz), er = halfReach(s, rx, rz);
        const at = meets(car, mx, mz, ef, er) ?? (s.rest ? meets(half, mx, mz, ef, er) : null);
        if (!at) continue;
        // (under the floor pan, or up over the hood: the car passes)
        const [low, high] = span(s);
        if (high < s.floor + 0.16 || low > s.floor + KNOCK.hood) continue;
        if (clock - s.struck >= KNOCK.again) lose(blow(now, s, key, at));
        // Never inside the car: it is moved out of the face it is in, as fast as the car closes on it.
        if (s.kg > KNOCK.pushedKg) {
          const df = CAR.halfLength + ef - Math.abs(at.along), dr = CAR.halfWidth + er - Math.abs(at.across);
          const front = df < dr, by = clamp(front ? df : dr, 0, 0.05 + Math.abs(now.speed - (s.vx * fx + s.vz * fz)) * dt) * Math.sign(front ? at.along : at.across);
          const x = s.x + (front ? fx : rx) * by, z = s.z + (front ? fz : rz) * by;
          if (!blocked?.(x, z, wallReach(s)) && !reaches(s, x, z)) { s.x = x; s.z = z; }
        }
      }
      return now;
    },
    /** Counts and the last knocked objects; with a point, also the standing knockables within 40 m of it. */
    info(point = null) {
      let moving = 0;
      for (const s of loose.values()) if (!s.rest) moving++;
      const standing = point ? sources.flatMap((source) => source.near(point, 40)).filter((it) => !loose.has(it.key))
        .map((it) => ({ key: it.key, kind: it.kind, x: +it.x.toFixed(2), z: +it.z.toFixed(2), d: +Math.hypot(it.x - point.x, it.z - point.z).toFixed(1) }))
        .sort((a, b) => a.d - b.d).slice(0, 12) : undefined;
      return { knocked, moving, standing, loose: [...loose].slice(-16).map(([key, s]) => ({ key, kind: s.kind, kg: s.kg, x: +s.x.toFixed(2), z: +s.z.toFixed(2), y: +(span(s)[0] - s.floor).toFixed(2), tilt: +tiltOf(s).toFixed(2), v: +Math.hypot(s.vx, s.vy, s.vz).toFixed(1), rest: s.rest })) };
    },
    /** These are no longer in the street (a street event is over and takes its things along). */
    forget(keys) { for (const key of keys) loose.delete(key); changes++; },
    reset() { loose.clear(); knocked = 0; changes++; },
  };
}
