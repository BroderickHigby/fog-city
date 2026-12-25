import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CRASH, WHOLE, betweenRails, createCrash, curve, dented, placeOn } from './crash.mjs';
import { FILES, readPhoneRace } from './data/read.mjs';
import { createPhoneRace, DT, HZ, RULES } from './race.mjs';
import { restingSuspension } from '../suspension.mjs';
import { crashPlan } from '../contact-effects/crash-sounds.mjs';

const [pack, boundary, street, raceFile] = FILES.map((name, i) => { const b = fs.readFileSync(new URL(`./data/${name}`, import.meta.url)); return i ? JSON.parse(b) : new Uint8Array(b); });
const data = readPhoneRace({ pack, boundary, street, race: raceFile }), MPH = 1 / 2.237, ROAD = .205;
const deep = (it) => Math.hypot(...it.push), flat = () => 0;

/** A race that meets a wall: the car drives north (heading 0) into something that pushes it along (nx, nz), at `speed` m/s. */
function hit(speed, [nx, nz], { crash = createCrash({ ground: flat }), key = null, rivals = [] } = {}) {
  const way = [nx * -speed, nz * -speed], heading = 0, before = { x: 0, y: 0, z: 0, heading, speed: -way[1], lateral: way[0], hits: 0, sinceContact: 99, impactSpeed: 0, personBumps: 0, grounded: true, landingSpeed: 0 };
  const car = { ...before, speed: before.speed * -.05, lateral: before.lateral * -.05, hits: 1, sinceContact: 0, impactSpeed: speed }, susp = { ...restingSuspension([0, 0, 0, 0]) };
  const contacts = key ? [{ key, x: 0 - nx, z: 0 - nz * 2.1, nx, nz, tx: nz, tz: -nx, speed, j: 800 * speed, jt: 0 }] : [], race = { touch: { before, car, contacts, obstacles: [], prevSusp: susp, susp }, rivals, springs: susp, car };
  return { crash, out: crash.step(race, { x: 0, z: 6, fx: 0, fz: -1 }, DT) };
}
const FRONT = [0, 1], LEFT = [1, 0]; // (the way the car is pushed: back, or to the right)

test('at 60 mph into a wall the front is bent and at least two parts come off', () => {
  const { crash, out } = hit(60 * MPH, FRONT), [dent, ...rest] = crash.dents('player');
  assert.ok(deep(dent) >= .15 && dent.z < -2 && Math.abs(dent.x) < .1 && dent.push[2] > 0 && !rest.length, JSON.stringify(dent)); // (pushed in from the front, to the back)
  assert.ok(crash.parts.length >= 8 && crash.parts.some((it) => it.kind === 'bumper') && crash.parts.filter((it) => it.color === 'car').length >= 2);
  assert.equal(out.events.length, 1); assert.equal(out.events[0].kind, 'wall'); assert.ok(out.events[0].level > .9);
});
test('a hit of 22 mph leaves a dent where it was: front, corner, side or tail; a light one only scratches', () => {
  const place = (way) => crashAt(9.9, way), crashAt = (v, way) => hit(v, way).crash.dents('player')[0], { wide, long } = CRASH.body, d = Math.SQRT1_2;
  assert.ok(place(FRONT).z === -long && Math.abs(place(FRONT).x) < .01); assert.ok(place([0, -1]).z === long);
  assert.ok(place(LEFT).x === -wide && Math.abs(place(LEFT).z) < .01); assert.ok(place([-1, 0]).x === wide);
  assert.ok(place([d, d]).x === -wide && place([d, d]).z === -long); // (into a wall on the left: the front left corner)
  for (const way of [FRONT, LEFT, [d, d]]) assert.ok(deep(place(way)) >= .07, `${deep(place(way))}`);
  const light = crashAt(4, LEFT); assert.ok(deep(light) === 0 && light.bare > .2); assert.equal(crashAt(1.5, LEFT), undefined);
  // the same place on the body, wherever the car stands
  const car = { x: 50, z: -20, heading: 2 }, s = Math.sin(2), k = Math.cos(2), at = { x: 50 + k * .97 + s * 1, z: -20 + s * .97 - k * 1 }, there = placeOn(car, -k, -s, at); // (touched on the right side, 1 m before the middle)
  assert.ok(Math.abs(there.x - .97) < 1e-9 && Math.abs(there.z + 1) < 1e-9, JSON.stringify(there));
});
test('a harder or a second hit goes deeper, up to a limit, and there are never more dents than the shader has places', () => {
  const at = { x: 0, z: -2.1, right: 0, forward: -1 }; let list = dented(WHOLE, { ...at, speed: 11 }), before = deep(list[0]);
  assert.ok(deep(dented(WHOLE, { ...at, speed: 20 })[0]) > before);
  for (let i = 0; i < 9; i++) { list = dented(list, { ...at, speed: 11 }); assert.equal(list.length, 1); assert.ok(deep(list[0]) >= before - 1e-9 && deep(list[0]) <= CRASH.dent.limit + 1e-9); before = deep(list[0]); }
  assert.ok(before > deep(dented(WHOLE, { ...at, speed: 11 })[0]) * 1.5);
  for (let i = 0; i < 40; i++) { list = dented(list, { x: i % 2 ? .97 : -.97, z: (i * .7) % 4 - 2, right: i % 2 ? -1 : 1, forward: 0, speed: 6 + i % 20 }); assert.ok(list.length <= CRASH.dent.most); for (const it of list) assert.ok(deep(it) <= CRASH.dent.limit + 1e-9 && it.bare <= 1 && [it.x, it.z, it.wide, ...it.push].every(Number.isFinite)); }
  assert.equal(dented(list, { ...at, speed: 1 }), list); // (nothing new: the same list)
});
test('a hit between two cars bends both, and parts of both fly', () => {
  const rival = { key: 'race:dax', d: { car: { x: 0, z: -4.2, heading: 0, speed: 0, lateral: 0 }, susp: { tumble: null } } }, { crash, out } = hit(12, FRONT, { key: 'race:dax', rivals: [rival] });
  assert.equal(out.events[0].kind, 'vehicle'); const [mine] = crash.dents('player'), [his] = crash.dents('race:dax');
  assert.ok(mine.z < -2 && mine.push[2] > 0); assert.ok(his.z > 2 && his.push[2] < 0, JSON.stringify(his)); // (his tail, pushed to the front)
  assert.deepEqual([...new Set(crash.parts.map((it) => it.whose))].sort(), ['player', 'race:dax']); assert.equal(crash.dents('race:kit'), WHOLE);
});
test('the parts of a 22 mph hit fall, bounce, and lie on the road for three seconds, between the rails', () => {
  const side = (x, z) => ({ d: x, room: 4, x: 1, z: 0 }), hill = (x, z) => z * .05, crash = createCrash({ ground: hill, side }); hit(9.9, LEFT, { crash });
  assert.ok(crash.parts.length >= 8); const all = [...crash.parts], up = new Set(), lay = new Map(); let t = 0;
  for (; t < CRASH.parts.life; t += DT) {
    crash.fly(DT);
    for (const it of all) { const over = it.y - hill(it.x, it.z); assert.ok(over > -.001 && over < 4, `${it.kind} ${over} m`); assert.ok(Math.abs(it.x) <= 4 + 1e-6); if (over > .4) up.add(it); if (over < .05 && !lay.has(it)) lay.set(it, t); if (lay.has(it) && t > lay.get(it) + 2.2) assert.ok(over < .05, `${it.kind} hangs ${over} m`); }
  }
  assert.ok(up.size >= 5 && lay.size === all.length); for (const it of all) assert.ok(it.rests && CRASH.parts.life - lay.get(it) > 3 && Math.abs(Math.sin(it.tip)) < .03 && Math.abs(Math.sin(it.roll)) < .03);
  assert.equal(crash.fly(DT), true); for (t = 0; t < 1; t += DT) crash.fly(DT); assert.equal(crash.parts.length, 0); assert.equal(crash.fly(DT), false);
});
test('sparks fly at a hit, and as long as the car slides along a barrier at more than 25 mph', () => {
  const { crash } = hit(8, LEFT); assert.ok(crash.take().sparks.length > 15); assert.equal(crash.take().sparks.length, 0);
  const slide = (mph) => { // (one second along a wall on the left)
    const crash = createCrash({ ground: flat }), susp = restingSuspension([0, 0, 0, 0]); let car = { x: 0, y: 0, z: 0, heading: 0, speed: mph * MPH, lateral: 0, hits: 0, sinceContact: 99, impactSpeed: 0, personBumps: 0, grounded: true, landingSpeed: 0 }, n = 0, left = 0;
    for (let i = 0; i < HZ; i++) { const before = { ...car, lateral: -.6 }; car = { ...car, z: car.z - car.speed * DT, sinceContact: 0 }; const { scrape } = crash.step({ touch: { before, car, contacts: [], obstacles: [], prevSusp: susp, susp }, rivals: [], springs: susp, car }, { x: 0, z: car.z + 6, fx: 0, fz: -1 }, DT), { sparks } = crash.take(); n += sparks.length; left += sparks.filter((it) => it.x < 0).length; if (i > 5) assert.ok(scrape?.pan < 0); }
    return { n, left };
  };
  const fast = slide(60); assert.ok(fast.n > 40 && fast.left > fast.n * .9, JSON.stringify(fast)); assert.equal(slide(20).n, 0);
});
test('one hears a hit from 4 mph on, a recorded one, louder when it is harder, from its side', () => {
  let loud = 0;
  for (const mph of [4, 8, 16, 24, 32]) { const [e] = hit(mph * MPH, LEFT).out.events; assert.ok(e && e.gain > loud, `${mph} mph: ${e?.gain}`); loud = e.gain; assert.ok(e.pan < -.05); assert.ok(crashPlan(e, 1).layers.length); }
  assert.ok(hit(64 * MPH, LEFT).out.events[0].gain >= loud); // (from 32 mph on it is as loud as a crash gets; the car then bangs on the road as well)
  assert.ok(hit(20 * MPH, [-1, 0]).out.events[0].pan > .05);
});

/** Drives a whole race. */
function drive({ seed = 1, brake = true, watch = true } = {}) {
  const race = createPhoneRace(data, { seed }), ground = (x, z) => race.ground(x, z) + ROAD, crash = createCrash({ ground, side: betweenRails(race) }), seen = { events: [], parts: 0, high: 0, out: 0, road: 0, deep: 0, ms: 0, rolls: 0, long: 0 }; race.start(); let rolled = 0;
  for (let i = 0; i < 200 * HZ && race.phase !== 'done'; i++) {
    const a = race.autopilot(); race.step(brake ? a : { ...a, brake: 0, throttle: 1 });
    if (race.springs.tumble) { if (!rolled) seen.rolls++; rolled++; seen.long = Math.max(seen.long, rolled * DT); } else rolled = 0;
    if (!watch) continue;
    const { x, z, heading } = race.car, fx = Math.sin(heading), fz = -Math.cos(heading), t = performance.now(), { events } = crash.step(race, { x: x - fx * 6, z: z - fz * 6, fx, fz }, DT); crash.fly(DT); seen.ms += performance.now() - t; crash.take(); seen.events.push(...events);
    seen.parts = Math.max(seen.parts, crash.parts.length);
    for (const it of crash.parts) { const near = race.course.route.nearest(it.x, it.z, it.s ?? race.progress.s); if (it.rests && Math.abs(near.d) > race.course.route.street(near.s).width / 2) seen.out++; if (it.rests && Math.abs(it.y - ground(it.x, it.z)) > .06) seen.road++; }
    for (const key of ['player', ...race.rivals.map((r) => r.key)]) for (const it of crash.dents(key)) seen.deep = Math.max(seen.deep, deep(it));
  }
  return { race, crash, seen };
}
test('a race of a driver who never brakes: a rain of parts that stays on the road, and never too many', () => {
  const { crash, seen, race } = drive({ brake: false });
  assert.ok(seen.rolls >= 3 && seen.events.some((e) => e.key === 'road'), 'a rolling car bangs on the road'); assert.ok(seen.parts >= 20 && seen.parts <= CRASH.parts.most); assert.equal(seen.out, 0); assert.equal(seen.road, 0);
  assert.ok(seen.deep > .15 && seen.deep <= CRASH.dent.limit + 1e-9); assert.ok(seen.long <= RULES.roll + .6); assert.ok(seen.ms / race.tick < .4, `${seen.ms / race.tick} ms a tick`);
  crash.clear(); assert.equal(crash.parts.length, 0); assert.equal(crash.dents('player'), WHOLE); // (the next race starts with whole cars)
});
test('it only looks: the race is the same without it', () => {
  const at = ({ race }) => [race.tick, race.car.x, race.car.z, race.car.speed, race.place, ...race.rivals.map((it) => it.d.progress.s)];
  assert.deepEqual(at(drive({ seed: 3 })), at(drive({ seed: 3, watch: false })));
});
test('the table is read straight between its lines', () => { assert.equal(curve([[1, 0], [3, 4]], 2), 2); assert.equal(curve([[1, 0], [3, 4]], 0), 0); assert.equal(curve([[1, 0], [3, 4]], 9), 4); });
