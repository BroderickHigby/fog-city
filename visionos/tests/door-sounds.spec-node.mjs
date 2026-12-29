// The taxi's rear door as the web game sounds it (tools/capture-door-sounds.mjs): street-audio.js
// `passenger(event)` plays its sound bank's door-open recording for the latch giving and its
// door-close for the door shutting, each at a gain, a rate and through a lowpass of its own. The app has no filter to play it
// through, so the clips are those the game's own code rendered in a browser. Here they are held to
// the game: the record to street-audio.js's lines and the recording, the clips to the record, and
// where the scene hears them to the door's panel.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DOOR_EVENTS, PASSENGER_LINES, doorClip, doorSoundsStale, readDoorSounds, measureDoor, bankTable } from '../tools/capture-door-sounds.mjs';
import { samplesOf } from '../tools/capture-contact-synth.mjs';
import { CAB_MODEL, cabJSON, cabCabin, cabDoorNode } from '../tools/cab-model.mjs';

const root = new URL('../../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');

test("the door's clips are the game's street audio's, rendered with the numbers its passenger lines give its player", () => {
  assert.equal(doorSoundsStale(), null, 'run node visionos/tools/capture-door-sounds.mjs');
  const audio = read('waterfront/street-audio.js');
  // (street-audio.js: the door's two sounds, and the player that takes a clip, a gain, a rate, a cutoff and a pan)
  assert.ok(audio.includes(`passenger(event='shut') {\n      ${PASSENGER_LINES.unlatch}\n      ${PASSENGER_LINES.shut}\n    },`));
  assert.ok(audio.includes('function play(id, gain, rate, cutoff = 0, pan = 0) {'));
  assert.ok(audio.includes("filter.type = 'lowpass';"));
  const { record, files } = readDoorSounds();
  assert.deepEqual(Object.keys(record.clips).sort(), DOOR_EVENTS.map(doorClip).sort());
  assert.deepEqual(record.rendered, { channels: 'mono, before the pan', rate: 48000, bus: 1 });
  for (const event of DOOR_EVENTS) {
    const clip = record.clips[doorClip(event)];
    const [, id, gain, rate, cutoff, pan] = PASSENGER_LINES[event].match(/play\('([\w-]+)', ([\d.]+), ([\d.]+), (\d+), ([\d.]+)\)/);
    assert.equal(clip.asked.clip, id);
    assert.equal(clip.event, event);
    // (an AudioParam holds a 32-bit float)
    for (const [k, v] of Object.entries({ gain, rate, cutoff, pan })) assert.ok(Math.abs(clip.asked[k] - Number(v)) <= 1e-6 * Math.max(1, Number(v)), `${event}: ${k} ${clip.asked[k]}, the game's ${v}`);
    assert.equal(clip.asked.filter, 'lowpass');
    const sound = samplesOf(files.get(doorClip(event)));
    assert.equal(sound.rate, 48000);
    const m = measureDoor(sound);
    assert.ok(Math.abs(m.seconds - clip.seconds) < 1e-4 && Math.abs(m.peak - clip.peak) < 1e-4 && Math.abs(m.rms - clip.rms) < 1e-4);
    // (the bank's recording, sliced by the game's own code: its table's length; played at the game's rate it lasts no longer than that)
    assert.ok(Math.abs(clip.asked.clipSeconds - bankTable().clips[id][1] / 48000) < 1e-6, `${event}: the bank's ${id}`);
    const played = clip.asked.clipSeconds / clip.asked.rate;
    assert.ok(m.seconds <= played + 0.03 && m.seconds > 0.8 * played, `${event}: ${m.seconds} s of ${played} s`);
    assert.ok(m.peak > 0.01 && m.peak < 0.5);
  }
  // the latch: its own recording, brighter (through 4,200 Hz) and a little shorter; the door shutting a little louder
  const unlatch = record.clips['door-unlatch'], shut = record.clips['door-shut'];
  assert.ok(unlatch.seconds < shut.seconds && unlatch.asked.cutoff > shut.asked.cutoff, `${unlatch.seconds} s, ${shut.seconds} s`);
  assert.ok(shut.peak / unlatch.peak > 1 && shut.peak / unlatch.peak < 2, `${shut.peak / unlatch.peak}`);
});

test("the scene's door is heard from the middle of its panel, and plays the clips as rendered", () => {
  const scene = JSON.parse(readFileSync(new URL('../FogCityVision/Resources/Scene/embarcadero/scene.json', import.meta.url), 'utf8'));
  const door = scene.cab.door;
  assert.equal(scene.cab.source, CAB_MODEL);
  assert.equal(door.node, cabDoorNode(cabCabin()));
  const { record } = readDoorSounds();
  assert.deepEqual(door.sounds, Object.fromEntries(DOOR_EVENTS.map((event) => [event, `audio/door/${record.clips[doorClip(event)].file}`])));
  // (the panel's bounds as the model's own accessors give them, in the door's frame)
  const j = cabJSON();
  const node = j.nodes.find((n) => n.name === door.node);
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const p of j.meshes[node.mesh].primitives) {
    const a = j.accessors[p.attributes.POSITION];
    assert.ok(!a.normalized && a.componentType === 5126, 'plain float positions');
    for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], a.min[k]); hi[k] = Math.max(hi[k], a.max[k]); }
  }
  assert.ok(door.soundAt.every((v, k) => Math.abs(v - (lo[k] + hi[k]) / 2) < 2e-3), `${door.soundAt} in ${lo} ... ${hi}`);
  // (about 40 cm up the door and half way back along it from the hinge, at the cab's side)
  assert.ok(door.soundAt[1] > 0.3 && door.soundAt[1] < 0.5 && door.soundAt[2] > 0.3 && door.soundAt[2] < 0.6, `${door.soundAt}`);
});
