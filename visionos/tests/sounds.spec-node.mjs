// What the cab strikes, for the ear: the web game's recorded kerb and crash clips in the visionOS drive.
//  - the drive core hears the car's contacts with the game's own impact tracker
//    (waterfront/contact-effects/impacts.mjs) and picks the clips with its own plans (kerb-sounds.mjs,
//    crash-sounds.mjs); the level, the pan inside the cab and the count of strikes are the few lines
//    it mirrors from the game's Web Audio voice (voices.js). Here every impact of a drive is played
//    through voices.js itself, on a context that records what it starts: the same clips at the same
//    gain, rate, delay and pan;
//  - a representative drive sounds as it should: tyres on the promenade kerb on the side they strike,
//    the wall as the full crash, a palm as a crunch, and nothing while the car drives clean;
//  - a rival's panel is a car hit; a palm that stands is a pole; a drive repeats note for note after a reset;
//  - the scene carries every clip the core can name, byte for byte the game's.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { createImpactVoices } from '../../waterfront/contact-effects/voices.js';
import { placeSound } from '../../waterfront/contact-effects/impacts.mjs';
import { KERB_CLIPS, underbodyLoop, KERB_SOUND } from '../../waterfront/contact-effects/kerb-sounds.mjs';
import { CRASH_CLIPS, CRASH_SOUND } from '../../waterfront/contact-effects/crash-sounds.mjs';
import { propsNear } from '../../src/sim/props.ts';
import { circleBlocked } from '../../src/sim/world.ts';
import { createDriveCore, CONTACT_CLIPS, CONTACT_VOICE, FRAME_FIELDS } from '../core/drive-core.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { SCENE_DIR } from '../tools/export-scene.mjs';
import { runDrive } from './representative-drive.mjs';

const json = readFileSync(SLICE_FILE('embarcadero'), 'utf8');
const root = new URL('../../', import.meta.url);

/** A Web Audio context that makes no sound: every node takes the calls voices.js makes and remembers what it feeds. */
function recordingContext() {
  const started = [];
  const param = (v = 0) => ({ value: v, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {} });
  const node = (extra = {}) => {
    const n = { out: null, connect(to) { n.out = to; }, disconnect() {}, ...extra };
    return n;
  };
  const ctx = {
    sampleRate: 48000,
    currentTime: 0,
    createBuffer: (ch, n) => ({ duration: n / 48000, getChannelData: () => new Float32Array(n) }),
    createGain: () => node({ gain: param(1) }),
    createDynamicsCompressor: () => node({ threshold: param(), knee: param(), ratio: param(), attack: param(), release: param() }),
    createBiquadFilter: () => node({ type: '', frequency: param(), Q: param(), gain: param() }),
    createStereoPanner: () => node({ pan: param() }),
    createOscillator: () => node({ type: '', frequency: param(), start() {}, stop() {} }),
    createBufferSource: () => {
      const s = node({ buffer: null, loop: false, playbackRate: param(1), start(t) { started.push({ source: s, t }); }, stop() {} });
      return s;
    },
  };
  return { ctx, started };
}

/** The recorded clips one voices.js hit started: each as the listener hears it before the master (clip, gain, rate, delay, pan). */
function playedBy(started, from, when) {
  const out = [];
  for (const { source, t } of started.slice(from)) {
    if (!source.buffer?.clip) continue;
    // (voices.js voice: the clip's gain -> sum -> tone -> level -> panner -> master)
    const own = source.out, sum = own.out, tone = sum.out, level = tone.out, panner = level.out;
    out.push({ clip: source.buffer.clip, gain: own.gain.value * sum.gain.value * level.gain.value, rate: source.playbackRate.value, delay: t - when, pan: panner.pan.value, filter: tone.type });
  }
  return out;
}

const near = (a, b, eps, what) => assert.ok(Math.abs(a - b) <= eps, `${what}: ${a} against ${b}`);

test('every impact of a drive is told to the app as the game\'s own voice plays it from inside the cab', () => {
  const core = createDriveCore(json);
  const { ctx, started } = recordingContext();
  const samples = new Map(CONTACT_CLIPS.map((clip) => [clip, { clip, duration: 0.5 }]));
  const voices = createImpactVoices(ctx, {}, { samples });
  let sounds = 0, layers = 0, when = 0;
  const kinds = {};
  runDrive(core, (f, events) => {
    when += 1 / 60;
    const moved = events.some((e) => e.type === 'recover');
    for (const e of events) {
      if (e.type !== 'sound') continue;
      sounds++;
      kinds[e.kind] = (kinds[e.kind] ?? 0) + 1;
      // (the impact as impacts.mjs gave it to street-audio.js: placed from the cabin, the cab where the tick left it)
      const placed = placeSound(e.x, e.z, core.car, null, true);
      const from = started.length;
      voices.hit({ kind: e.kind, sub: e.sub, level: e.level, gain: e.gain, speed: e.speed, pan: placed.pan, behind: placed.behind }, when, { inCar: true });
      const played = playedBy(started, from, when);
      assert.equal(e.layers.length, played.length, `${e.kind}: ${e.layers.length} layers, the game's voice starts ${played.length} clips`);
      e.layers.forEach((l, i) => {
        assert.equal(l.clip, played[i].clip);
        near(l.gain, played[i].gain, 1e-12, `${l.clip} gain`);
        near(l.rate, played[i].rate, 1e-12, `${l.clip} rate`);
        near(l.delay, played[i].delay, 1e-9, `${l.clip} delay`);
        assert.ok(l.gain > 0 && l.gain <= 1 && l.rate > 0.6 && l.rate < 1.4 && l.delay >= 0 && l.delay < 0.05, `${l.clip} ${l.gain} ${l.rate} ${l.delay}`);
        if (!moved) near(e.pan, played[i].pan, 1e-12, `${l.clip} pan`);
        assert.equal(played[i].filter, 'lowpass', 'inside the cab the panels muffle it');
        layers++;
      });
      if (!moved) assert.equal(e.behind, placed.behind);
      assert.ok(Math.abs(e.pan) <= CONTACT_VOICE.inCarPan + 1e-12);
    }
  });
  assert.ok(sounds >= 40 && layers >= sounds, `${sounds} impacts, ${layers} clips`);
  assert.deepEqual(Object.keys(kinds).sort(), ['curb', 'vehicle', 'wall']);
  assert.equal(voices.info().recorded.synthOnly, 0, 'every clip was there to play');
  assert.equal(Object.values(voices.info().recorded.played).reduce((a, b) => a + b, 0), layers);
  console.log(`contact sounds on the representative drive: ${sounds} impacts (${Object.entries(kinds).map(([k, n]) => `${n} ${k}`).join(', ')}), ${layers} clips, each as voices.js plays it`);
});

test('the drive sounds as it should: the kerb under the tyre that strikes it, the wall as the full crash, a palm as a crunch, and silence on a clean road', () => {
  const core = createDriveCore(json);
  const heard = [];
  let scrapeTicks = 0;
  runDrive(core, (f, events, t) => {
    for (const e of events) if (e.type === 'sound') heard.push({ t: t / 60, ...e });
    if (f.scrapeGain > 0) {
      scrapeTicks++;
      assert.ok(f.scrapeGain <= 0.62 && f.scrapeRate >= 0.82 && f.scrapeRate <= 1.27, `the floor's scrape ${f.scrapeGain} ${f.scrapeRate}`);
    } else assert.deepEqual([f.scrapeGain, f.scrapeRate], [0, 1]);
  });
  // (the first 14 s: Ride Along's driver on the Embarcadero, nothing struck)
  assert.deepEqual(heard.filter((e) => e.t < 14), [], 'a clean road is silent');
  // (then onto the promenade kerb on the right: the right front tyre strikes first, then the left, then the rear pair)
  const mount = heard.filter((e) => e.t >= 14 && e.t < 16 && e.kind === 'curb' && e.sub === 'climb');
  assert.ok(mount.length >= 4, `the four tyres climb the kerb (${mount.length})`);
  assert.ok(mount[0].pan > 0.2 && !mount[0].behind, 'the right front tyre first');
  assert.ok(mount.some((e) => e.pan < -0.2) && mount.some((e) => e.behind), 'the left and the rear tyres too');
  for (const e of mount) {
    assert.ok(e.speed >= 0.6, 'a strike sounds from a 0.6 m/s rise');
    assert.match(e.layers[0].clip, e.level < KERB_SOUND.tap ? /^kerb-tap$/ : /^kerb-climb-[12]$/);
    assert.equal(e.layers.length, e.level >= KERB_SOUND.clunk ? 2 : 1, 'a hard strike bottoms the suspension out a beat later');
    if (e.layers[1]) assert.deepEqual([e.layers[1].clip, e.layers[1].delay], ['kerb-clunk', 0.015]);
  }
  const drops = heard.filter((e) => e.kind === 'curb' && e.sub === 'drop');
  assert.ok(drops.length >= 10 && drops.every((e) => e.layers[0].clip === 'kerb-drop'), 'tyres dropping off the kerb');
  // (the wall behind the palms at 15 m/s: the full crash, its crunch a moment later; no glass on masonry)
  const walls = heard.filter((e) => e.kind === 'wall');
  assert.ok(walls.length >= 2);
  const hardest = walls.reduce((a, b) => (b.speed > a.speed ? b : a));
  assert.ok(hardest.speed > 12 && hardest.level >= CRASH_SOUND.heavy, `a hard hit on the wall (${hardest.speed.toFixed(1)} m/s, level ${hardest.level.toFixed(2)})`);
  assert.deepEqual(hardest.layers.map((l) => [l.clip.replace(/-[12]$/, ''), l.delay]), [['crash-heavy', 0], ['crash-crunch', 0.035]]);
  assert.ok(hardest.layers[0].rate < 0.88, 'masonry plays lower, a hard hit lower still');
  assert.ok(walls.every((e) => e.layers.every((l) => l.clip !== 'crash-glass')));
  // (a palm knocked over: a body the car carries away, a panel's crunch)
  const palm = heard.filter((e) => e.kind === 'vehicle');
  assert.equal(palm.length, 1);
  assert.match(palm[0].layers[0].clip, /^crash-(bump|crunch)-[12]$/);
  // (the rest of the course with Ride Along's driver: six corners and the hill, nothing struck but the odd kerb)
  const late = heard.filter((e) => e.t > 60);
  assert.ok(late.every((e) => e.kind === 'curb'), `after the first minute only tyres on kerbs (${[...new Set(late.map((e) => e.kind))]})`);
  assert.ok(late.length <= 20, `${late.length} kerb strikes over the rest of the course`);
  console.log(`  kerb strikes ${heard.filter((e) => e.kind === 'curb').length} (${late.length} after the first minute), walls ${walls.length} (hardest ${hardest.speed.toFixed(1)} m/s), the floor scraping for ${scrapeTicks} ticks`);
});

test('a rival\'s panel sounds as a car, and a drive repeats note for note after a reset', () => {
  const core = createDriveCore(json);
  const run = () => {
    core.startRace({ rivals: 7, seed: 7 });
    const out = [];
    for (let t = 0; t < 60 * 16; t++) {
      // (from the grid: hard on the gas, then left across the field and back)
      core.step({ throttle: 1, steer: t > 60 * 5 && t < 60 * 6.5 ? -0.8 : t >= 60 * 6.5 && t < 60 * 8.5 ? 0.8 : 0 });
      for (const e of core.takeEvents()) if (e.type === 'sound' || e.type === 'rival-hit') out.push({ t, ...e });
    }
    return out;
  };
  const first = run();
  const hit = first.find((e) => e.type === 'rival-hit');
  assert.ok(hit, 'the race counted a hit on a rival');
  const cars = first.filter((e) => e.type === 'sound' && e.kind === 'vehicle');
  const panel = cars.find((e) => e.t === hit.t);
  assert.ok(panel, 'and on that tick it sounded as a car');
  near(panel.speed, hit.speed, 1e-9, 'the closing speed the race counted');
  assert.ok(panel.pan < 0, 'from the left, where the rival was');
  assert.deepEqual(panel.layers.map((l) => l.clip.replace(/-[12]$/, '')), ['crash-heavy', 'crash-crunch', 'crash-glass'], 'a hard, fast hit on a car: the full crash and its glass');
  // (the cars touch again as they part: the solver's contact list says it is still a panel, and how fast)
  const early = first.filter((e) => e.type === 'sound' && e.kind !== 'curb' && e.t < 60 * 8.5);
  assert.deepEqual(early.map((e) => e.kind), ['vehicle', 'vehicle'], 'two touches on the rival, both a car\'s panel');
  assert.match(early[1].layers[0].clip, /^crash-bump-[12]$/, 'the second a low-speed knock');
  for (const e of cars) {
    assert.match(e.layers[0].clip, /^crash-(bump|crunch)-[12]$|^crash-heavy$/);
    assert.equal(e.layers.some((l) => l.clip === 'crash-glass'), e.level >= CRASH_SOUND.glassLevel && e.speed >= CRASH_SOUND.glassSpeed, 'glass only on a hard, fast hit');
  }
  assert.deepEqual(run(), first, 'the same race again: the same sounds, variant for variant');
  console.log(`  a race across the field: ${cars.length} hits on cars (${cars.map((e) => `${e.speed.toFixed(1)} m/s ${e.layers.map((l) => l.clip).join('+')}`).join('; ')})`);
});

test('a palm struck too slowly to fall is a pole: a light, higher knock, from the obstacles the car was given', () => {
  const core = createDriveCore(json);
  const start = core.frame();
  // (a palm that falls from 7 m/s, with eight clear metres before it)
  const palms = propsNear(core.world, start.x, start.z, 400).filter((p) => p.kind === 'tree' && p.breakSpeed === 7)
    .sort((a, b) => Math.hypot(a.x - start.x, a.z - start.z) - Math.hypot(b.x - start.x, b.z - start.z));
  let tried = 0;
  for (const palm of palms) {
    for (let dir = 0; dir < 8 && tried < 4; dir++) {
      const heading = (dir * Math.PI) / 4, hx = Math.sin(heading), hz = -Math.cos(heading);
      let clear = true;
      for (let d = 2; d <= 9; d += 0.5) {
        const x = palm.x - hx * d, z = palm.z - hz * d;
        if (circleBlocked(core.world, x, z, 1.2) || propsNear(core.world, x, z, 1.6).some((q) => q.id !== palm.id)) clear = false;
      }
      if (!clear) continue;
      tried++;
      core.reset();
      core.placeCar({ x: palm.x - hx * 8, z: palm.z - hz * 8, heading, y: core.ground(palm.x - hx * 8, palm.z - hz * 8), speed: 5.6 });
      const heard = [];
      let toppled = 0;
      // (up to the touch: where the car goes after it is another story)
      for (let t = 0; t < 150 && !heard.length; t++) {
        core.step({ throttle: 0.12, steer: 0 });
        for (const e of core.takeEvents()) { if (e.type === 'sound' && e.kind !== 'curb') heard.push(e); if (e.type === 'topple') toppled++; }
      }
      assert.equal(toppled, 0, 'the palm stands');
      assert.equal(heard[0]?.kind, 'post', `a standing palm is a pole (${palm.id}, heard ${heard.map((e) => e.kind)})`);
      assert.ok(heard[0].speed > 4 && heard[0].speed < 7 && Math.abs(heard[0].pan) < 0.1, `struck head on at ${heard[0].speed.toFixed(1)} m/s`);
      assert.match(heard[0].layers[0].clip, /^crash-bump-[12]$/, 'a pole never folds like a car: a knock however hard');
      assert.equal(heard[0].layers.length, 1);
      assert.ok(heard[0].layers[0].rate > 1.1, 'higher than a panel');
    }
  }
  assert.ok(tried >= 2, `palms with a clear run-up: ${tried}`);
});

test('the floor on a kerb plays the game\'s underbody loop: its gain and rate come from kerb-sounds.mjs', () => {
  assert.deepEqual(FRAME_FIELDS.slice(-2), ['scrapeGain', 'scrapeRate']);
  // (the loop the frame carries is underbodyLoop of the tracker's scrape: only the floor on stone, from 0.6 m/s)
  assert.equal(underbodyLoop({ key: 'fixed', material: 'concrete', speed: 6, pressure: 0.6, gain: 1 }), null, 'a wall scrape has no recording');
  assert.equal(underbodyLoop({ key: 'floor', speed: 0.5, pressure: 1, gain: 1 }), null);
  const loop = underbodyLoop({ key: 'floor', speed: 4, pressure: 0.5, gain: 1 });
  assert.ok(loop.gain > 0 && loop.gain <= 0.62 && loop.rate > 0.82 && loop.rate <= 1.27);
});

test('the scene carries every clip the core can name, byte for byte the game\'s', () => {
  assert.deepEqual([...CONTACT_CLIPS], [...KERB_CLIPS, ...CRASH_CLIPS]);
  const scene = JSON.parse(readFileSync(new URL('scene.json', SCENE_DIR('embarcadero')), 'utf8'));
  assert.deepEqual(Object.keys(scene.audio.contact).sort(), [...CONTACT_CLIPS].sort());
  for (const clip of CONTACT_CLIPS) {
    const source = new URL(`public/audio/${clip}.mp3`, root);
    assert.ok(existsSync(source), `public/audio/${clip}.mp3`);
    const file = scene.audio.contact[clip];
    assert.equal(file, `audio/contact/${clip}.mp3`);
    assert.equal(scene.files[file], createHash('sha256').update(readFileSync(source)).digest('hex'), `${clip}: the game's own recording`);
  }
});
