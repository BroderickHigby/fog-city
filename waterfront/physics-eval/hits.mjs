// Collision measurements: walls, cars, street objects, thin things at top speed.
import { bodyAfter } from '../../src/sim/car.ts';
import { createKnocks } from '../knockables/knocks.mjs';
import { receiveVehicleImpulse, streetVehicles, vehicleBody, vehicleCircles } from '../street-vehicles.mjs';
import { daxBody, daxCircles, receiveHit } from '../race/rival-driver.mjs';
import { CAR, DT, FT, G, HZ, MPH, buildWorld, createRig, mph, speedOf, startAt, velocity } from './rig.mjs';
import { restingSuspension } from '../suspension.mjs';

const wall = (thick) => buildWorld([{ tileId: 'wall', buildings: [{ id: 'wall', footprint: [[0, -900], [thick, -900], [thick, 300], [0, 300]], baseY: 0, topY: 8 }], ground: null }]);
const thickWall = wall(2);

/** Into a wall at `at` mph and `deg` degrees to it: speed kept, the bounce off it (restitution). */
export function wallHit(setup, at, deg = 90) {
  const a = deg * Math.PI / 180, v = mph(at);
  const half = CAR.halfLength * Math.sin(a) + CAR.halfWidth * Math.cos(a);
  const rig = createRig({ setup, world: thickWall, car: { ...startAt(v), x: -half - v * .1, heading: a } });
  let hit = null;
  for (let i = 0; i < HZ; i++) {
    const before = velocity(rig.car); rig.step({}); const after = velocity(rig.car);
    if (hit === null && rig.car.sinceContact === 0) { hit = { i, vn: before.x, v: Math.hypot(before.x, before.z), rebound: 0, kept: 1 }; }
    if (hit && rig.car && i - hit.i < 6) { hit.rebound = Math.max(hit.rebound, -after.x / hit.vn); hit.kept = Math.min(hit.kept, speedOf(rig.car) / hit.v); }
  }
  return hit && { restitution: hit.rebound, kept: hit.kept, tumble: Boolean(rig.suspension.tumble) };
}

/** The other car as the game holds it: a street car (`kind` a model id) or a race rival. */
function otherCar(kind, x, z, heading, speed, mass) {
  if (kind === 'rival') {
    let d = { car: { ...startAt(speed), x, z, heading }, susp: restingSuspension(), clock: 0, hits: 0, spins: 0, flips: 0, push: 0, rc: { boost: {} }, progress: {} };
    return { mass: daxBody(d).mass, get c() { return d.car; }, circles: () => daxCircles(d, 'other'), take(k) { d = receiveHit(d, k, { spin: false }).dax; }, move() { const w = velocity(d.car); d = { ...d, car: { ...d.car, x: d.car.x + w.x * DT, z: d.car.z + w.z * DT, heading: d.car.heading + d.car.yawRate * DT } }; keep(d, w); } };
  }
  const base = streetVehicles.find((m) => m.id === kind) ?? streetVehicles[0], model = { ...base, mass: mass ?? base.mass };
  const v = { id: 'other', model, state: { ...startAt(speed), x, z, heading } };
  const refresh = () => { v.body = vehicleBody(v); };
  refresh();
  return { mass: model.mass, get c() { return v.state; }, circles: () => vehicleCircles(v).map((c) => ({ ...c, body: v.body })), take(k) { v.state = receiveVehicleImpulse(v, k); refresh(); },
    move() { const w = velocity(v.state), s = v.state; v.state = { ...s, x: s.x + w.x * DT, z: s.z + w.z * DT, heading: s.heading + s.yawRate * DT }; keep(v, w, 'state'); refresh(); } };
}
/** A free body keeps its velocity over the ground while it turns. */
function keep(o, w, key = 'car') {
  const c = o[key], s = Math.sin(c.heading), k = Math.cos(c.heading);
  o[key] = { ...c, speed: s * w.x - k * w.z, lateral: k * w.x + s * w.z };
}

/**
 * The player's car into another one, which rolls free, for 0.5 s; tire and air drag taken out with the same
 * drive alone. Along the player's way: momentum made or lost as a share of all
 * there was (0 = exact), the energy left,
 * restitution, each car's speed change (mph) and spin (rad/s).
 */
export function carHit(setup, { at = 45, other = 0, heading = 0, offset = 0, kind = 'rival', mass, gap = 6 } = {}) {
  const v0 = mph(at), rig = createRig({ setup, car: startAt(v0) }), alone = createRig({ setup, car: startAt(v0) });
  const o = otherCar(kind, offset, -gap, heading, mph(other), mass);
  const M = CAR.mass, m = o.mass, start = velocity(o.c), before = { p: -M * v0 + m * start.z, all: M * v0 + m * Math.hypot(start.x, start.z), e: M * v0 ** 2 + m * (start.x ** 2 + start.z ** 2) };
  let met = null, after = null, spin = 0, theirs = 0, n = 0, given = 0;
  for (let i = 0; i < 3 * HZ && !after; i++) {
    const contacts = [];
    rig.step({}, { obstacles: o.circles(), contacts }); alone.step({});
    for (const k of contacts) { met ??= i; o.take(k); n++; given += k.j; }
    o.move();
    if (met !== null) { spin = Math.max(spin, Math.abs(rig.car.yawRate)); theirs = Math.max(theirs, Math.abs(o.c.yawRate)); if (i - met >= HZ / 2) after = [velocity(rig.car), velocity(o.c)]; }
  }
  if (!after) return null;
  const drag = v0 - alone.car.speed, me = { x: after[0].x, z: after[0].z - drag }, it = after[1];
  return { momentum: (M * me.z + m * it.z - before.p) / before.all, energy: (M * (me.x ** 2 + me.z ** 2) + m * (it.x ** 2 + it.z ** 2)) / before.e, restitution: (me.z - it.z) / (v0 + start.z),
    myDvMph: (v0 + me.z) * MPH, theirDvMph: Math.hypot(it.x - start.x, it.z - start.z) * MPH, spin, theirSpin: theirs, tumble: Boolean(rig.suspension.tumble), ticks: n };
}

/** carHit from 12 starting distances 2 in apart (which part of a tick the cars meet in): the most momentum made or lost. */
export function momentumError(setup, at, other = 0) {
  let most = 0;
  for (let k = 0; k < 12; k++) most = Math.max(most, Math.abs(carHit(setup, { at, other, gap: 4.7 + k * .055 }).momentum));
  return most;
}

/**
 * A rigid-body T-bone, the plain textbook answer: car M at v m/s into the side of a standing car (m, k2)
 * `r` m off its middle, restitution e. The struck car's speed change (m/s) and spin (rad/s).
 */
export function rigidTbone({ v, r, m, k2, e = .15, M = CAR.mass }) {
  const j = (1 + e) * v / (1 / M + (1 + r * r / k2) / m);
  return { dv: j / m, spin: j * r / (m * k2) };
}

/** An object of `mass` kg that the car knocks loose (knockables) at `at` mph: against (1 + e) momentum exchange. */
export function knock(setup, mass, at = 40) {
  const v = mph(at), knocks = createKnocks();
  knocks.add({ near: (p) => (Math.abs(p.z + 8) < 8 ? [{ key: 'thing', kind: 'bench', x: .1, z: -8, y: 0, r: .4, mass, kg: mass, size: [.8, .9, .8], yaw: 0 }] : []) });
  const rig = createRig({ setup, car: startAt(v), knocks }), alone = createRig({ setup, car: startAt(v) });
  let first = null, lost = 0;
  for (let i = 0; i < 8 * HZ; i++) {
    rig.step({}); alone.step({});
    const p = knocks.pose('thing');
    if (p && !first) { first = { v: Math.hypot(p.vx, p.vz), forward: -p.vz, x: p.x, z: p.z, car: rig.car.speed }; lost = alone.car.speed - rig.car.speed; }
  }
  const p = knocks.pose('thing'), e = .3, M = CAR.mass;
  const real = { loss: (1 + e) * mass / (M + mass), object: (1 + e) * M / (M + mass) };
  const slid = Math.hypot(p.x - first.x, p.z - first.z);
  return { lossPct: 100 * lost / v, realLossPct: 100 * real.loss, objectShare: first.v / v, realObjectShare: real.object, momentum: (M * (v - lost) + mass * first.forward) / (M * v), slideFt: slid * FT, slideG: first.v ** 2 / (2 * G * slid) };
}

/** A post or sign that breaks (props.ts): `mass` kg at `at` mph, against the momentum exchange (e = .25). */
export function breakable(setup, { mass = 180, breakSpeed = 6, at = 40 } = {}) {
  const v = mph(at), rig = createRig({ setup, car: startAt(v) }), alone = createRig({ setup, car: startAt(v) });
  const prop = { x: 0, z: -8, r: .16, person: false };
  for (let i = 0; i < 2 * HZ; i++) {
    alone.step({});
    const contacts = [], fast = speedOf(rig.car) >= breakSpeed;
    rig.step({}, { contacts, obstacles: [{ ...prop, body: fast ? { key: 'p', x: 0, z: -8, vx: 0, vz: 0, mass, breakSpeed } : undefined }] });
    if (contacts.length) { const b = bodyAfter({ key: 'p', x: 0, z: -8, vx: 0, vz: 0, mass, breakSpeed }, contacts[0]); const now = -velocity(rig.car).z + v - alone.car.speed; return { lossPct: 100 * (1 - now / v), realLossPct: 100 * 1.25 * mass / (CAR.mass + mass), momentum: (CAR.mass * now - mass * b.vz) / (CAR.mass * v) }; }
  }
  return null;
}
/**
 * The table side of a farmers market stall (promenade/ferry-stalls.js): the speed the car keeps 1.5 s after
 * driving into it, and how far the table went (ft). A game without `stallSource` holds the stall as fixed circles.
 */
export async function marketStall(setup, at = 30) {
  const { ferryStallContacts, stallSource } = await import('../promenade/ferry-stalls.js');
  const tents = [{ x: 0, z: -8, heading: Math.PI }], knocks = createKnocks(), car = startAt(mph(at));
  const source = stallSource?.(tents, () => 0);
  if (source) knocks.add(source);
  const rig = createRig({ setup, car, knocks }), alone = createRig({ setup, car });
  for (let i = 0; i < 1.5 * HZ; i++) {
    const circles = ferryStallContacts(tents, rig.car, source ? knocks : null);
    rig.step({}, { obstacles: source ? knocks.filter(circles) : circles });
    alone.step({});
  }
  const table = source && source.near({ x: 0, z: -8 }, 5).find((i) => i.kind === 'stall-table'), now = table && knocks.pose(table.key);
  return { kept: speedOf(rig.car) / speedOf(alone.car), movedFt: now ? Math.hypot(now.x - table.x, now.z - table.z) * FT : 0 };
}

/** Thin things at `speed` m/s, 40 starting places each: how often the car passed without touching. */
export function tunneling(setup = 'race', speed = CAR.speedCap) {
  const count = { wall: 0, car: 0, post: 0, bin: 0, tries: 40 };
  const thin = buildWorld([{ tileId: 't', buildings: [{ id: 'w', footprint: [[-20, -31.3], [20, -31.3], [20, -31], [-20, -31]], baseY: 0, topY: 4 }], ground: null }]);
  for (let k = 0; k < 40; k++) {
    const car = { ...startAt(speed), z: -k * speed * DT / 40 };
    const drive = (options, things) => { const rig = createRig({ setup, car, ...options }); let hit = false; for (let i = 0; i < HZ; i++) { const contacts = []; rig.step({ throttle: 1 }, { obstacles: things ?? [], contacts }); hit ||= contacts.length > 0 || rig.car.sinceContact === 0; } return { hit, z: rig.car.z }; };
    if (drive({ world: thin }).z < -31) count.wall++;
    const o = otherCar('sedan', 0, -30, Math.PI / 2, 0);
    if (!drive({}, o.circles()).hit) count.car++;
    if (!drive({}, [{ x: .3, z: -30, r: .06, person: false }]).hit) count.post++;
    const knocks = createKnocks(); knocks.add({ near: () => [{ key: 'b', kind: 'litter-bin', x: .9, z: -30, y: 0, r: .1, yaw: 0 }] });
    drive({ knocks }); if (!knocks.knocked('b')) count.bin++;
  }
  return count;
}
