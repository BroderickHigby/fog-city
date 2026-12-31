// node --test waterfront/promenade/tumble.spec-node.mjs
// A person can never hold the player: they step aside, leap, or are knocked over and get up again.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CAR, makeCar } from '../../src/sim/car.ts';
import { DT } from '../../src/sim/contract.ts';
import { meshGroundHeight } from '../../src/sim/world.ts';
import { propsFromStreetDetail } from '../../src/sim/props.ts';
import { prepareWorld, prepareStreetDetail } from '../world.mjs';
import { makeCurbs } from '../curbs.mjs';
import { trimJunctionCurbs } from '../embarcadero/curbs.mjs';
import { advanceCab, tourInput } from '../journey.mjs';
import { createCrowd, stepCrowd } from './crowd.mjs';
import { framePoint } from './places.mjs';
import { clearOfCar, createStandIns, standing } from './tumble.mjs';

const read = (f) => fs.readFileSync(new URL('../../public/tiles/sf/' + f, import.meta.url)), json = (f) => JSON.parse(read(f));
const { world, route, roads } = prepareWorld(read('world.colliders.bin'), json('roads.json'), json('boundary.json'));
const { markings, furniture, signs } = prepareStreetDetail({ markings: json('street-markings.json'), furniture: json('street-furniture.json'), signs: json('street-signs.json') });
world.props = propsFromStreetDetail({ furniture, signs, trees: json('street-trees.json') });
const curbs = trimJunctionCurbs(makeCurbs(route, roads, world), { roads, world });

/** A straight, open piece of the road, and one walker of another street who stands on it, `ahead` metres past the bumper. */
function scene(speed, ahead, across = 0, id = 10_000_123) {
  const state = createCrowd(route, world, curbs, { tumble: true });
  state.people.length = 0;
  const at = route.at(1700, 0), h = at.heading, x = at.x, z = at.z, f = [Math.sin(h), -Math.cos(h)];
  const car = { ...makeCar(x, z, h, meshGroundHeight(world, x, z)), speed }, d = CAR.halfLength + ahead;
  const w = { id, x: x + f[0] * d - f[1] * across, z: z + f[1] * d + f[0] * across, heading: h + Math.PI, v: 0, knockable: true, visible: true };
  const home = { x: w.x, z: w.z };
  const run = (seconds, pace, each = () => {}) => {
    for (let i = 0; i < seconds / DT; i++) {
      car.speed = typeof pace === 'function' ? pace(i * DT) : pace;
      car.x += f[0] * car.speed * DT; car.z += f[1] * car.speed * DT;
      stepCrowd(state, car, null, 1, undefined, [w]);
      each(i);
    }
  };
  return { state, car, w, home, run, f };
}
const finite = (w) => assert.ok([w.x, w.z, w.heading].every(Number.isFinite) && (!w.fall?.points || w.fall.points.flat().every(Number.isFinite)));

test('from a standstill and at walking speed: they step aside, the car goes through, and they go back', () => {
  for (const pace of [.6, 1.4, 2.6]) for (const across of [0, .5, -.8]) {
    const s = scene(0, .3, across), tag = pace + ' ' + across;
    let into = 0;
    s.run(12, (t) => Math.min(pace, t * 2), () => { finite(s.w); if (clearOfCar(s.w, s.car) < .02) into++; });
    assert.equal(s.state.stats.knocked, 0, tag);
    assert.ok(into < 40, 'out of the way of the car within a moment: ' + tag + ' ' + into);
    s.run(8, 6);
    assert.equal(s.w.fall, null, 'done: ' + tag);
    assert.ok(Math.hypot(s.w.x - s.home.x, s.w.z - s.home.z) < .1, 'back where they were: ' + tag);
  }
});

test('knocked over: thrown ahead of the car, rolls, gets up, says so, and walks back', () => {
  for (const speed of [4, 12, 25, 45]) for (const id of [10_000_123, 10_000_124, 10_000_200]) {
    const s = scene(speed, .2, .3, id), tag = speed + ' ' + id, moods = new Set();
    let far = 0, high = 0, lying = 0;
    s.run(14, speed, () => {
      finite(s.w);
      far = Math.max(far, Math.hypot(s.w.x - s.home.x, s.w.z - s.home.z));
      const P = s.w.fall?.points;
      if (P) { const y = s.w.fall.y0; high = Math.max(high, P[4][1] - y); if (P[0][1] - y < .6) lying++; assert.ok(Math.min(...P.map((q) => q[1])) > y - .5, 'in the ground: ' + tag); }
      if (s.w.thrill) moods.add(s.w.thrill.kind);
    });
    assert.equal(s.state.stats.knocked, 1, tag);
    assert.ok(far > 1 && far < 16, 'a throw of a few car lengths: ' + tag + ' ' + far.toFixed(1));
    assert.ok(lying > 20, 'down on the street: ' + tag); assert.ok(high < 3, tag + ' ' + high);
    assert.ok([...moods].some((m) => ['fist', 'hands', 'laugh'].includes(m)), tag);
    s.run(16, speed);
    assert.equal(s.w.fall, null, 'gets on with the day: ' + tag);
    assert.ok(Math.hypot(s.w.x - s.home.x, s.w.z - s.home.z) < .1, tag);
  }
});

test('a fast car from down the street: they leap clear of it', () => {
  let leapt = 0, hit = 0;
  for (let k = 0; k < 24; k++) {
    const speed = 12 + (k % 4) * 5, s = scene(speed, speed * 2.4, (k % 7 - 3) * .3, 10_000_300 + k);
    s.run(5, speed, () => finite(s.w));
    leapt += s.state.stats.leaps; hit += s.state.stats.knocked;
  }
  assert.ok(leapt >= 20, 'leaps: ' + leapt); assert.ok(hit <= 4, 'too slow: ' + hit);
});

test('a player on foot walks through a person who stands in the way: they step aside', () => {
  const s = scene(0, 30), player = { x: s.w.x - s.f[0] * 3, z: s.w.z - s.f[1] * 3, heading: Math.atan2(s.f[0], -s.f[1]), speed: 3 };
  let closest = 9, aside = 0;
  for (let i = 0; i < 180; i++) {
    player.x += s.f[0] * 3 * DT; player.z += s.f[1] * 3 * DT;
    stepCrowd(s.state, s.car, null, 1, undefined, [s.w], player);
    aside = Math.max(aside, Math.hypot(s.w.x - s.home.x, s.w.z - s.home.z));
    closest = Math.min(closest, Math.hypot(player.x - s.w.x, player.z - s.w.z));
  }
  assert.ok(aside > .3, 'stepped aside: ' + aside);
  assert.ok(closest > .15, String(closest));
});

test('a player who runs (16 mph) or sprints (25 mph) does not go through a person: they are aside before he is there', () => {
  for (const speed of [7.2, 11.2]) {
    const s = scene(0, 30), player = { x: s.w.x - s.f[0] * 12, z: s.w.z - s.f[1] * 12, heading: Math.atan2(s.f[0], -s.f[1]), speed };
    let closest = 9;
    for (let i = 0; i < 150; i++) {
      player.x += s.f[0] * speed * DT; player.z += s.f[1] * speed * DT;
      stepCrowd(s.state, s.car, null, 1, undefined, [s.w], player);
      closest = Math.min(closest, Math.hypot(player.x - s.w.x, player.z - s.w.z));
    }
    assert.ok(closest > .5, speed + ' m/s: ' + closest);
  }
});

test('a person who is a robot now (robot-uprising/) is left alone: the car and the player meet the robot, not the person', () => {
  const s = scene(20, .2); s.state.taken = (id) => id === s.w.id;
  s.run(2, 20);
  assert.equal(s.w.fall ?? null, null); assert.equal(s.state.stats.knocked + s.state.stats.leaps, 0);
});

test('a cyclist: a bump at a crawl or a hit at speed throws the rider off, who comes back to the bicycle', () => {
  for (const speed of [1.2, 20]) {
    const s = scene(speed, .2); s.w.rides = true; s.w.y = 0;
    s.run(6, speed);
    assert.equal(s.state.stats.knocked, 1, String(speed)); assert.equal(s.state.stats.leaps, 0);
    s.run(24, Math.max(speed, 4));
    assert.equal(s.w.fall, null); assert.ok(Math.hypot(s.w.x - s.home.x, s.w.z - s.home.z) < .1);
  }
});

test('the car stops on the place of a person who was knocked over: they wait beside it', () => {
  const s = scene(8, .2);
  s.run(2.2, (t) => Math.max(0, 8 - t * 9));
  s.run(20, 0);
  assert.ok(s.w.fall, 'still waiting'); assert.ok(clearOfCar(s.w, s.car) > .1, 'not inside the car');
  s.run(16, 5);
  assert.equal(s.w.fall, null);
});

test('the car stops on top of a person who lies there: they crawl out beside it and stand within nine seconds', () => {
  for (const speed of [5, 13, 36]) for (const [ahead, across] of [[-1.6, -.7], [0, -.1], [1.2, .5]]) {
    const s = scene(speed, .2, .2), tag = [speed, ahead, across].join(' ');
    let from = null, up = null, inside = 0, i = 0, last = null, jump = 0, stood = false;
    s.run(14, () => {
      // (the car comes back and stands there, its middle this far from them)
      if (!stood && s.w.fall?.phase === 'lie') { stood = true; s.car.x = s.w.x - s.f[0] * ahead + s.f[1] * across; s.car.z = s.w.z - s.f[1] * ahead - s.f[0] * across; }
      return stood ? 0 : speed;
    }, () => {
      i++; finite(s.w);
      const f = s.w.fall;
      if (f && !/mood|back|wait/.test(f.phase)) from ??= i; else if (from !== null) up ??= i;
      if (f?.phase === 'up' && f.t > .8 && clearOfCar(s.w, s.car) < .1) inside++;
      if (f?.phase === 'lie' && last) jump = Math.max(jump, Math.hypot(s.w.x - last[0], s.w.z - last[1]) / DT);
      last = f?.phase === 'lie' && f.t > .6 ? [s.w.x, s.w.z] : null;
    });
    assert.ok(stood && up !== null && (up - from) * DT <= 9, 'on their feet: ' + tag + ' ' + ((up ?? Infinity) - from) * DT);
    assert.equal(inside, 0, 'nobody stands up through the car: ' + tag); assert.ok(jump < 3, 'crawls, does not jump: ' + tag + ' ' + jump.toFixed(1));
  }
});

test('stand-ins: a rider who is made anew each tick keeps the tumble', () => {
  const keep = createStandIns(), at = (x) => [{ id: 7, x, z: 0, heading: 0, visible: true }];
  const [w] = keep(at(0)); assert.ok(w.knockable);
  w.fall = { home: { x: 0, z: 0, heading: 0 } }; w.x = 5;
  const [v] = keep(at(1)); assert.equal(v, w); assert.equal(v.x, 5); assert.equal(v.fall.home.x, 1);
  v.fall = null; assert.equal(keep(at(2))[0].x, 2);
});

test('the crowd: two drives along the sidewalk make people leap or tumble, and all of them walk on', () => {
  let down = 0;
  for (const s of [1950, 2050]) {
    const state = createCrowd(route, world, curbs, { tumble: true, lively: true, busy: true });
    const track = state.tracks.find((t) => t.area === 'north-piers' && t.kind === 'strip');
    const p = framePoint(track.frame, s, 1.2, {}), lane = route.street(s).width / 2 + 1.2;
    let car = { ...makeCar(p.x, p.z, Math.atan2(p.tx, -p.tz), meshGroundHeight(world, p.x, p.z)), speed: 14 };
    for (let t = 0; t < 60 * 9; t++) { car = advanceCab(world, car, tourInput(route, car, route.nearest(car.x, car.z), null, 14, lane)); stepCrowd(state, car, null); state.people.forEach(finite); }
    down += state.stats.leaps + state.stats.knocked;
    car = { ...car, x: car.x + 400, speed: 0 }; // (whoever is next to a parked car waits there)
    for (let t = 0; t < 60 * 20; t++) stepCrowd(state, car, null);
    assert.equal(state.people.filter((w) => w.fall).length, 0);
  }
  assert.ok(down >= 12, `${down} people`);
});

test('standing joints: feet on the ground, as tall as a person, and thrown forward in a leap', () => {
  const P = standing(0, 0, 0, 0), L = standing(0, 0, 0, 0, 1);
  assert.ok(P[0][1] > 1.6 && P[0][1] < 1.95 && Math.abs(P[11][1] - .1) < .02 && Math.abs(P[13][1] - .1) < .02);
  assert.ok(L[0][2] < -.5 && L[7][2] < L[0][2] + .1, 'head and hands ahead');
});

test('the crowd: whoever is far away moves in some ticks only, at the same pace and without a jump', () => {
  const state = createCrowd(route, world, curbs, { tumble: true, lively: true, busy: true }), p = route.at(2000, 2);
  const car = { ...makeCar(p.x, p.z, p.heading, meshGroundHeight(world, p.x, p.z)), speed: 0 };
  for (let t = 0; t < 60; t++) stepCrowd(state, car, null);
  const walkers = state.people.filter((w) => w.far && w.mode === 'walk' && !w.jog && w.v > 0.9 && Math.hypot(w.x - car.x, w.z - car.z) < 170);
  assert.ok(walkers.length > 20, `${walkers.length} walkers`);
  const was = walkers.map((w) => ({ x: w.x, z: w.z, gone: 0, v: 0 }));
  for (let t = 0; t < 120; t++) {
    stepCrowd(state, car, null);
    walkers.forEach((w, i) => { const a = was[i], d = Math.hypot(w.x - a.x, w.z - a.z); assert.ok(d < 0.4, `${w.id} jumps ${d} m`); a.gone += d; a.v += w.v / 60; a.x = w.x; a.z = w.z; });
  }
  const gone = was.reduce((n, a) => n + a.gone, 0), pace = was.reduce((n, a) => n + a.v, 0);
  assert.ok(Math.abs(gone / pace - 1) < 0.08, `${gone.toFixed(0)} m walked, ${pace.toFixed(0)} m at their pace`);
});

test('a body lies on the curb, not in it: the ground under a joint is the high side of a cell that straddles a step (#835)', async () => {
  const { bodyGround } = await import('./tumble.mjs');
  // A 15 cm curb whose edge runs at x = 0.1, inside the cell around x = 0 (cells are 25 cm).
  const curb = (x) => (x >= .1 ? .15 : 0);
  const g = bodyGround({}, 0, (x) => curb(x), () => false);
  for (const x of [.1, .12, .2, .3, .6]) assert.ok(g.height(x, 0) >= curb(x) - 1e-9, `at x ${x} the floor is ${g.height(x, 0)}, under the curb top ${curb(x)}`);
  // The road beyond the cell stays the road: no lift far from the step.
  assert.equal(g.height(-.6, 0), 0);
});

test('on a carriageway a knocked-over person with no base height lies on the asphalt, not the bare ground under it (#835)', async () => {
  const { fallFloor } = await import('./crowd.mjs');
  const { ROAD_TOP } = await import('./places.mjs');
  const state = { surface: (x, z, base) => 10 + base, onRoad: (x) => x > 0 };
  assert.equal(fallFloor(state, 5, 0), 10 + ROAD_TOP, 'on the road: the asphalt');
  assert.equal(fallFloor(state, -5, 0), 10, 'off the road (a plaza): its own ground');
  assert.equal(fallFloor({ surface: state.surface }, 5, 0), 10, 'without the road graph: as before');
});

test('getting up, every joint stays its body thickness over the street: no hip or knee in the asphalt (#835)', async () => {
  const { gettingUp } = await import('./fall-moves.mjs');
  const { THICK } = await import('../skateboard/ragdoll.mjs');
  const ground = (x, z) => .3 * z;
  // Lying face up across a slope, every joint at its thickness over the ground.
  for (const lying of [[0, 1, 0], [0, -1, 0]]) {
    const P = THICK.map((t, i) => { const x = (i % 3) * .15 - .15, z = Math.floor(i / 3) * .35 - .7; return [x, ground(x, z) + t + (lying[1] < 0 ? .01 : 0), z]; });
    const rise = gettingUp(P, ground);
    for (let u = .05; u <= 1; u += .05) rise.at(u).forEach((p, j) => assert.ok(p[1] - THICK[j] >= ground(p[0], p[2]) - 1e-9, `u ${u.toFixed(2)} joint ${j}: ${(p[1] - THICK[j] - ground(p[0], p[2])).toFixed(3)} m`));
  }
});

test('on a side-street sidewalk a knocked-over person lies on its curb stone, not the bare ground under it (#894)', async () => {
  const { fallFloor } = await import('./crowd.mjs');
  const { ROAD_TOP } = await import('./places.mjs');
  // The side streets' sidewalk (curbs.stream.stoneTop) stands 18 cm over the bare ground at x < 0; the road is x > 2.
  const state = { surface: (x, z, base) => 10 + base, onRoad: (x) => x > 2, stoneTop: (x) => (x < 0 ? 10.18 : null) };
  assert.equal(fallFloor(state, -1, 0), 10.18, 'on the sidewalk: its stone top');
  assert.equal(fallFloor(state, 5, 0), 10 + ROAD_TOP, 'on the road: the asphalt, as before');
  assert.equal(fallFloor(state, 1, 0), 10, 'between them: the ground, as before');
});

test('the crowd reads the side streets\' sidewalk from the curbs: the stone and the paving behind it up to the buildings (#894)', async () => {
  const { fallFloor } = await import('./crowd.mjs');
  const state = createCrowd(route, world, { ...curbs, stream: { stoneTop: (x) => (x === 1 ? 500 : null) }, backTop: (x) => (x === 2 ? 600 : null) }, { density: .0001 });
  assert.equal(fallFloor(state, 1, 0), 500, 'on the stone');
  assert.equal(fallFloor(state, 2, 0), 600, 'on the paving behind it');
  assert.ok(fallFloor(state, 3, 0) < 100, 'elsewhere: the ground, as before');
});

test('thrown at a steep bank beside Hyde Street, no joint goes into it (#899)', () => {
  // The starts and throws of falls seen on Hyde's west side (the MacBook's 68 cm one first): the bank rises about 0.8 m
  // from where they stood. A joint the body dragged into a cell marked as wall lay at the height the fall began.
  const THICK = [0.1, 0.12, 0.13, 0.13, 0.13, 0.13, 0.06, 0.06, 0.06, 0.06, 0.08, 0.09, 0.08, 0.09];
  for (const [sx, sz, ex, ez, speed] of [[-2282.2, -674.2, -2284.7, -671.1, 11], [-2283.0, -679.3, -2284.9, -678.7, 8], [-2340.0, -704.4, -2341.3, -702.6, 11]]) {
    const state = createCrowd(route, world, curbs, { tumble: true }); state.people.length = 0;
    const dx = ex - sx, dz = ez - sz, l = Math.hypot(dx, dz), f = [dx / l, dz / l], h = Math.atan2(f[0], -f[1]);
    const w = { id: 10_975_850, x: sx, z: sz, y: meshGroundHeight(world, sx, sz), heading: h + Math.PI, v: 0, knockable: true, visible: true };
    const d = CAR.halfLength + 4, car = { ...makeCar(sx - f[0] * d, sz - f[1] * d, h, meshGroundHeight(world, sx - f[0] * d, sz - f[1] * d)), speed };
    let worst = Infinity, fell = false;
    for (let i = 0; i < 10 / DT; i++) {
      car.x += f[0] * car.speed * DT; car.z += f[1] * car.speed * DT; if (i > 60) car.speed = 0;
      stepCrowd(state, car, null, 1, undefined, [w]);
      const P = w.fall?.points; if (!P) continue;
      fell = true; finite(w);
      P.forEach((p, j) => { worst = Math.min(worst, p[1] - THICK[j] - meshGroundHeight(world, p[0], p[2])); });
    }
    assert.ok(fell, `knocked over at ${sx} ${sz}`);
    assert.ok(worst > -.15, `at ${sx} ${sz} a joint went ${(-worst * 100).toFixed(0)} cm into the ground`);
  }
});
