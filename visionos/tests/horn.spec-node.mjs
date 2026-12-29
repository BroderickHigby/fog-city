// The taxi's horn. How it sounds is the web game's street-audio.js `horn(held)` (its stock recording
// looped while held, at its level, attack and release: drive-core.mjs HORN, which the scene hands
// the app; drift-guard.spec-node.mjs holds the numbers to the game's lines). What a honk does is
// the game's own code: main.js `if(horn&&!hornHeld)promenade?.horn(car);`, the crowd's noticeHorn,
// and stepCrowd turning those who noticed toward where the cab stood. Here that is held to the game.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createDriveCore, HORN } from '../core/drive-core.mjs';
import { createBridge, MODES } from '../core/bridge.mjs';
import { BUNDLE_FILE } from '../tools/build-core.mjs';
import { PEOPLE_FILE } from '../tools/export-people.mjs';
import { SCENE_DIR } from '../tools/export-scene.mjs';
import { cabJSON } from '../tools/cab-model.mjs';
import { readSoundBank, soundBankStale } from '../tools/capture-sound-bank.mjs';

const sliceText = readFileSync(new URL('../FogCityVision/Resources/embarcadero.slice.json', import.meta.url), 'utf8');
const recordText = readFileSync(PEOPLE_FILE('embarcadero'), 'utf8');
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
/** crowd.mjs turnToward's heading toward (x, z) from a person. */
const facing = (w, x, z) => Math.atan2(x - w.x, w.z - z);

test('a honk turns the few people near the cab who stand about to look at it, as the game\'s crowd does, and no one twice in quick succession', () => {
  const core = createDriveCore(sliceText, { traffic: true });
  core.populate(recordText);
  core.stepAssist({ cruise: 0 });
  core.takeEvents();
  const car = { x: core.car.x, z: core.car.z };
  const turned = core.horn();
  const crowd = core.crowd, honked = crowd.tick;
  const lookers = crowd.people.filter((w) => w.lastHorn === honked);
  assert.equal(turned, lookers.length);
  assert.ok(turned >= 3 && turned <= 12, `${turned} turned to look at the start`);
  // (crowd.mjs noticeHorn: within 18 m, standing, not jogging, waiting or crossing, and one in four never looks)
  for (const w of lookers) {
    assert.ok(Math.hypot(w.x - car.x, w.z - car.z) <= 18 && w.v <= 0.2 && !w.jog && w.id % 4 !== 1, `person ${w.id}`);
    assert.deepEqual([w.attention.x, w.attention.z], [car.x, car.z]);
    assert.ok(w.attention.start >= honked + 6 && w.attention.start < honked + 24 && w.attention.end > w.attention.start + 64);
  }
  const before = new Map(lookers.map((w) => [w.id, Math.abs(wrap(w.heading - facing(w, car.x, car.z)))]));
  // the same honk again at once: no one who looked looks again (270 ticks, 4.5 s)
  assert.equal(core.horn(), 0);
  assert.ok(lookers.every((w) => w.attention && w.lastHorn === honked));
  // the cab waits; those who looked turn to face where it stood, while their attention lasts
  for (let tick = 0; tick < 60; tick++) { core.stepAssist({ cruise: 0 }); core.takeEvents(); }
  // (a walker only looks while standing: at the start the walkers are just setting off, so it is
  // those talking who turn, as in the game when it has loaded)
  let standing = 0, faced = 0;
  for (const w of lookers) {
    if (w.v > 0.2 || !w.attention) continue;
    standing++;
    const now = Math.abs(wrap(w.heading - facing(w, car.x, car.z)));
    assert.ok(now <= before.get(w.id) + 1e-9, `person ${w.id} turned away: ${before.get(w.id)} then ${now}`);
    if (now < 1e-6) faced++;
  }
  assert.ok(standing >= 2 && faced === standing, `${faced} of the ${standing} still standing of ${lookers.length} face the cab a second after the honk`);
  // and what the app draws says so: the people in sight carry those headings
  assert.ok(core.peoplePacked().length > 0);
  // empty pavements: a honk turns no one
  const empty = createDriveCore(sliceText, { traffic: true });
  empty.stepAssist({ cruise: 0 });
  assert.equal(empty.horn(), 0);
});

test('the bundle honks through the bridge in a bare JavaScript context exactly as the module does', () => {
  const context = vm.createContext(Object.create(null));
  vm.runInContext(readFileSync(BUNDLE_FILE, 'utf8'), context, { filename: 'DriveCore.js' });
  context.sliceText = sliceText;
  context.peopleText = recordText;
  const bundled = vm.runInContext('var bridge = FogCityDriveCore.createBridge(sliceText, { traffic: true }); bridge', context);
  const module = createBridge(sliceText, { traffic: true });
  assert.equal(vm.runInContext('bridge.populate(peopleText)', context), module.populate(recordText));
  const call = [MODES.assist, 8, 0, 0, 0, 0];
  let honks = 0, looked = 0;
  for (let tick = 0; tick < 1200; tick++) {
    if (tick % 30 === 0) {
      const n = module.horn();
      assert.equal(bundled.horn(), n, `horn at tick ${tick}`);
      honks++;
      looked += n;
    }
    assert.deepEqual([...bundled.tick(...call)], module.tick(...call), `frame at tick ${tick}`);
    assert.equal(bundled.events(), module.events());
    assert.equal(vm.runInContext('bridge.peopleDigest()', context), module.peopleDigest(), `people at tick ${tick}`);
  }
  assert.ok(looked > 10, `${looked} looked over ${honks} honks`);
});

test("the scene's horn is the game's sound bank's recording, played as street-audio.js plays it, from the cab's nose", () => {
  const scene = JSON.parse(readFileSync(new URL('scene.json', SCENE_DIR('embarcadero')), 'utf8'));
  const horn = scene.audio.horn;
  assert.deepEqual({ ...horn, at: undefined }, { file: `audio/bank/${HORN.clip}.wav`, gain: HORN.gain, attack: HORN.attack, release: HORN.release, stop: HORN.stop, loop: HORN.loop, at: undefined, source: 'waterfront/street-audio.js' });
  // (the street audio plays the sound bank's horn: the bank sliced as the game slices it, byte for byte the committed clip)
  const bank = readSoundBank(), table = JSON.parse(readFileSync(new URL('../../waterfront/sound-bank.json', import.meta.url), 'utf8'));
  assert.equal(soundBankStale(), null, 'run node visionos/tools/capture-sound-bank.mjs');
  assert.deepEqual(bank.record.clips[HORN.clip].bank, table.clips[HORN.clip]);
  assert.equal(scene.files[horn.file], bank.record.clips[HORN.clip].sha256);
  // behind the nose of the body, over the front wheels, on the middle line
  const j = cabJSON();
  const body = j.nodes.find((n) => n.name === 'body'), wheel = j.nodes.find((n) => n.name === 'wheel_FL');
  const front = Math.min(...j.meshes[body.mesh].primitives.map((p) => j.accessors[p.attributes.POSITION].min[2]));
  assert.equal(horn.at[0], 0);
  assert.ok(Math.abs(horn.at[2] - (front + 0.2)) < 2e-3 && horn.at[2] < wheel.translation[2], `${horn.at} for a nose at ${front}`);
  assert.ok(Math.abs(horn.at[1] - (wheel.translation[1] + 0.2)) < 2e-3);
});
