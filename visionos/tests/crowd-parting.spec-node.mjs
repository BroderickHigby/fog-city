// Nobody walks through anybody, nor through a car. In the web game each street's people keep their own
// paths and look only at their own kind, so two could share a spot on a pavement and one stepping off
// the kerb could stand inside a passing car; main.js's last pass of each tick, after the crowd's step,
// takes the overlap out (promenade/personal-space.mjs keepApart, over the crowd, the people at the
// crosswalks, the lagoon walk's walkers and West Bluff's visitor, the side streets' walkers and the
// crowd's others, and the cars round the player). Since CORE_VERSION 87 the drive runs that pass (off by
// default in 87 and 88, until main 3dd5611e mended the game's own wait at a crosswalk that it brought on), the
// game's own module, over the same people and cars (drive-core.mjs partPeople), the crowd's walkers
// moved along their lanes by crowd.mjs's own nudge (core/people.mjs crowdNudge; people.spec holds it
// to the game's, the drift guard to its lines). Here: along the drive, people no longer stand inside
// one another, the crowd's pushed walkers stay on their lanes, one standing where a car is put steps
// out of it, and the bundle parts them as the module does.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createDriveCore } from '../core/drive-core.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { PEOPLE_FILE } from '../tools/export-people.mjs';
import { BUNDLE_FILE } from '../tools/build-core.mjs';
import { skip, PERSON_GAP, INSIDE, CAR_ROOM, outOfCar } from '../../waterfront/promenade/personal-space.mjs';
import { framePoint } from '../../waterfront/promenade/places.mjs';

const sliceText = readFileSync(SLICE_FILE('embarcadero'), 'utf8'), peopleText = readFileSync(PEOPLE_FILE('embarcadero'), 'utf8');
const DRIVE = { gas: 1 };

/** Everyone the pass looks at round the cab (main.js peopleToPart's groups), less those it leaves alone. */
function partedNear(core) {
  const car = core.frame(), near = (p) => Math.abs(p.x - car.x) < 80 && Math.abs(p.z - car.z) < 80;
  const all = core.crowd.people.filter(near).concat(core.crossings?.people ?? [], core.placeContacts?.visitors?.() ?? [], Array.isArray(core.residents) ? core.residents : [], core.crowd.others ?? []);
  return all.filter((p) => near(p) && !skip(p) && Number.isFinite(p.x) && Number.isFinite(p.z));
}
/** Pairs of them closer than `gap` on the same level (personal-space.mjs levelApart). */
function closePairs(list, gap) {
  let n = 0;
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const a = list[i], b = list[j];
    if (Number.isFinite(a.y) && Number.isFinite(b.y) && Math.abs(a.y - b.y) > 1.5) continue;
    if (Math.hypot(a.x - b.x, a.z - b.z) < gap) n++;
  }
  return n;
}

test('along the drive the pavements\' people no longer stand inside one another, and the crowd\'s pushed walkers stay on their lanes', { timeout: 900_000 }, () => {
  const parted = createDriveCore(sliceText, { traffic: true, apart: true }), plain = createDriveCore(sliceText, { traffic: true, apart: false });
  parted.populate(peopleText); plain.populate(peopleText);
  let inside = [0, 0], under = [0, 0], seen = 0, onLane = 0, sampled = 0, inCars = 0;
  const p = {};
  for (let t = 0; t < 3000; t++) {
    for (const c of [parted, plain]) { c.stepAssist(DRIVE); c.takeEvents(); }
    if (t % 10) continue;
    sampled++;
    [parted, plain].forEach((c, i) => {
      const list = partedNear(c);
      if (!i) seen += list.length;
      inside[i] += closePairs(list, INSIDE);
      under[i] += closePairs(list, PERSON_GAP);
    });
    // (a walker of the crowd stands where its spot on its lane puts it, pushed or not: the push went into the spot)
    for (const w of parted.crowd.people) {
      if (w.mode === 'cross' || w.dodge || w.fall || !(w.track >= 0) || !Number.isFinite(w.s) || !Number.isFinite(w.u)) continue;
      const track = parted.crowd.tracks[w.track];
      if (!track?.frame) continue;
      framePoint(track.frame, w.s, w.u, p);
      if (Math.abs(p.x - w.x) < 1e-9 && Math.abs(p.z - w.z) < 1e-9) onLane++;
      else assert.fail(`walker ${w.id} off its lane's spot at tick ${t} (${(Math.hypot(p.x - w.x, p.z - w.z)).toFixed(3)} m, mode ${w.mode})`);
    }
    // (and nobody stands inside a moving car once the pass is done)
    for (const v of parted.traffic.vehicles) {
      if (!v.state || v.taken || v.gone || v.active === false || !v.model?.dimensions) continue;
      const box = { x: v.state.x, z: v.state.z, heading: v.state.heading, hl: v.model.dimensions.halfLength, hw: v.model.dimensions.halfWidth };
      for (const q of partedNear(parted)) if (outOfCar(box, q.x, q.z, 0) && !(Number.isFinite(q.y) && Math.abs(q.y - v.state.y) > 1.5)) inCars++;
    }
  }
  console.log(`# ${(seen / sampled).toFixed(0)} people round the cab on average; shoulders inside shoulders (< ${INSIDE} m): ${inside[0]} parted, ${inside[1]} without the pass; closer than ${PERSON_GAP} m: ${under[0]} and ${under[1]}; ${onLane} walker samples on their lanes' spots; ${inCars} inside a car`);
  assert.ok(seen / sampled > 50, 'people round the cab');
  // (133 samples on main 7cab5438's crowd, 43 since main 00232d1e's: the crowd's own dodges keep more of them apart)
  assert.ok(inside[1] > 20, 'without the pass, people stand inside one another');
  assert.ok(inside[0] <= inside[1] / 20, 'with it, hardly ever');
  assert.ok(under[0] < under[1], 'and fewer brush shoulders');
  assert.ok(onLane > 10000);
  assert.equal(inCars, 0);
});

test('one standing where a car is put steps out of it, as far as the game\'s room round a car', { timeout: 900_000 }, () => {
  const core = createDriveCore(sliceText, { traffic: true, apart: true });
  core.populate(peopleText);
  for (let t = 0; t < 600; t++) { core.stepAssist(DRIVE); core.takeEvents(); }
  // (a car of the traffic set down on someone standing near the cab, and held there)
  const car = core.frame();
  const stander = core.crowd.people.find((w) => w.mode === 'stand' && !w.fall && Math.hypot(w.x - car.x, w.z - car.z) < 60 && Math.hypot(w.x - car.x, w.z - car.z) > 12);
  assert.ok(stander, 'someone standing near the cab');
  const v = core.traffic.vehicles.find((it) => it.state && !it.taken && !it.gone && it.active !== false && it.model?.dimensions);
  const held = { ...v.state, x: stander.x, z: stander.z, y: stander.y ?? v.state.y, speed: 0, lateral: 0, yawRate: 0 };
  const box = () => ({ x: held.x, z: held.z, heading: held.heading, hl: v.model.dimensions.halfLength, hw: v.model.dimensions.halfWidth });
  // (a walker of the crowd steps out along its lane, through its frame's curve: to the room round the car within a millimetre)
  const ROOM = CAR_ROOM - 1e-3;
  let out = -1;
  for (let t = 0; t < 30; t++) {
    v.state = { ...held };
    core.stepAssist({ gas: 0, brake: 1 }); core.takeEvents();
    if (out < 0 && !outOfCar(box(), stander.x, stander.z, ROOM)) out = t;
  }
  console.log(`# person ${stander.id} out of the car set down on them at tick ${out}`);
  assert.ok(out >= 0 && out <= 3, 'out within a few ticks');
  assert.equal(outOfCar(box(), stander.x, stander.z, ROOM), null, 'and stays out');
});

test('the bundle parts the people as the module does', { timeout: 900_000 }, () => {
  const module = createDriveCore(sliceText, { apart: true });
  module.populate(peopleText);
  const context = vm.createContext(Object.create(null));
  vm.runInContext(readFileSync(BUNDLE_FILE, 'utf8'), context, { filename: 'DriveCore.js' });
  context.sliceText = sliceText;
  const bridge = vm.runInContext('FogCityDriveCore.createBridge(sliceText, { apart: true })', context);
  bridge.populate(peopleText);
  const where = (c) => JSON.stringify(partedNear(c).map((q) => [q.id, q.x, q.z, q.s ?? null, q.u ?? null]));
  let compared = 0;
  for (let t = 0; t < 900; t++) {
    for (const c of [module, bridge.core]) { c.stepAssist(DRIVE); c.takeEvents(); }
    if (t % 15) continue;
    assert.equal(where(bridge.core), where(module), `tick ${t}: everyone where the module has them`);
    compared++;
  }
  assert.ok(compared >= 60);
});
