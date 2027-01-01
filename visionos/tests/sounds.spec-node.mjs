// What the cab strikes, for the ear: the web game's recorded kerb and crash clips in the visionOS drive.
//  - the drive core hears the car's contacts with the game's own impact tracker
//    (waterfront/contact-effects/impacts.mjs) and picks the clips with its own plans (kerb-sounds.mjs,
//    crash-sounds.mjs); the level, the pan inside the cab and the count of strikes are the few lines
//    it mirrors from the game's Web Audio voice (voices.js). Here every impact of a drive is played
//    through voices.js itself, on a context that records what it starts: the same clips at the same
//    gain, rate, delay and pan;
//  - a representative drive sounds as it should: tyres on the promenade's kerb on the side they strike,
//    the wall as the full crash, a jump's landing as the sound bank's own landing with the car's weight
//    under it, a toppled tree as a heavy body, and nothing while the car drives clean;
//  - a rival's panel is a car hit; a palm that stands is a pole; a drive repeats note for note after a reset;
//  - a street sign going over plays the sound bank's own recording, as the game's voice has since the
//    bank (voices.js `direct`); the synthesised recipe the game plays only before the bank has loaded
//    is rendered from the game's own voices too (visionos/tools/capture-contact-synth.mjs);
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
import { createDriveCore, CONTACT_CLIPS, CONTACT_VOICE, CONTACT_SYNTH, SYNTH_CLIPS, RENDERED_CLIPS, SPLASH, GRIND, GRIND_CLIPS, KNOCK_CLIPS, FRAME_FIELDS, DIRECT_SOUND, DIRECT_CLIPS } from '../core/drive-core.mjs';
import { readContactSynth, contactSynthStale, synthInputs, stepSpeed, samplesOf, measure, SAMPLE_RATE, RENDER, GRIND_RENDER, KNOCK_THROWS } from '../tools/capture-contact-synth.mjs';
import { readCabinContact, cabinContactStale, cabinInputs, cabinShade, recordingOf, brightness, DULL, CABIN_FORMAT } from '../tools/capture-cabin-contact.mjs';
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
    out.push({ clip: source.buffer.clip, gain: own.gain.value * sum.gain.value * level.gain.value, rate: source.playbackRate.value, delay: t - when, pan: panner.pan.value, filter: tone.type, frequency: tone.frequency.value, Q: tone.Q.value });
  }
  return out;
}

const near = (a, b, eps, what) => assert.ok(Math.abs(a - b) <= eps, `${what}: ${a} against ${b}`);

test('every impact of a drive is told to the app as the game\'s own voice plays it from inside the cab', () => {
  const core = createDriveCore(json);
  const cabin = readCabinContact().record;
  const { ctx, started } = recordingContext();
  const samples = new Map(CONTACT_CLIPS.map((clip) => [clip, { clip, duration: 0.5 }]));
  const voices = createImpactVoices(ctx, {}, { samples });
  let sounds = 0, layers = 0, when = 0;
  const kinds = {};
  runDrive(core, (f, events) => {
    when += 1 / 60;
    const moved = events.some((e) => e.type === 'recover');
    for (const e of events) {
      // (a knock inside a grind is the scrape's, which grind.spec-node.mjs feeds to voices.js)
      if (e.type !== 'sound' || e.kind === GRIND.knockKind) continue;
      sounds++;
      kinds[e.kind] = (kinds[e.kind] ?? 0) + 1;
      // (the impact as impacts.mjs gave it to street-audio.js: placed from the cabin, the cab where the tick left it)
      const placed = placeSound(e.x, e.z, core.car, null, true);
      const from = started.length;
      voices.hit({ kind: e.kind, sub: e.sub, level: e.level, gain: e.gain, speed: e.speed, jump: e.jump, pan: placed.pan, behind: placed.behind }, when, { inCar: true });
      const played = playedBy(started, from, when);
      assert.equal(e.layers.length, played.length, `${e.kind}: ${e.layers.length} layers, the game's voice starts ${played.length} clips`);
      e.layers.forEach((l, i) => {
        assert.equal(l.clip, played[i].clip);
        near(l.gain, played[i].gain, 1e-12, `${l.clip} gain`);
        near(l.rate, played[i].rate, 1e-12, `${l.clip} rate`);
        near(l.delay, played[i].delay, 1e-9, `${l.clip} delay`);
        // (a real jump's thud plays an octave and more down: kerb-sounds.mjs jumpThud, rates 0.48 to 0.62)
        assert.ok(l.gain > 0 && l.gain <= 1 && l.rate > (e.jump ? 0.45 : 0.6) && l.rate < 1.4 && l.delay >= 0 && l.delay < 0.05, `${l.clip} ${l.gain} ${l.rate} ${l.delay}`);
        if (!moved) near(e.pan, played[i].pan, 1e-12, `${l.clip} pan`);
        assert.equal(played[i].filter, 'lowpass', 'inside the cab the panels muffle it');
        // (and the app's clip was muffled by that very filter: capture-cabin-contact.mjs)
        assert.deepEqual({ type: played[i].filter, frequency: played[i].frequency, Q: played[i].Q }, cabin.shade, `${l.clip}: muffled as the game's voice muffles it`);
        layers++;
      });
      if (!moved) assert.equal(e.behind, placed.behind);
      assert.ok(Math.abs(e.pan) <= CONTACT_VOICE.inCarPan + 1e-12);
    }
  });
  // (today's drive: kerbs, the walls, a jump's landing and a softer one, and the tree the cab topples, a heavy body)
  assert.ok(sounds >= 25 && layers >= sounds, `${sounds} impacts, ${layers} clips`);
  assert.deepEqual(Object.keys(kinds).sort(), ['curb', 'landing', 'vehicle', 'wall']);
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
  // (the first 10 s: Ride Along's driver on the Embarcadero, nothing struck)
  assert.deepEqual(heard.filter((e) => e.t < 10), [], 'a clean road is silent');
  // (then over the kerb onto the promenade on the right: the right front tyre strikes first, then the left, then the rear pair)
  const mount = heard.filter((e) => e.t >= 10 && e.t < 12 && e.kind === 'curb' && e.sub === 'climb');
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
  // (the wall behind the palms, hard: the full crash, its crunch a moment later; no glass on masonry)
  const walls = heard.filter((e) => e.kind === 'wall');
  assert.ok(walls.length >= 1);
  const hardest = walls.reduce((a, b) => (b.speed > a.speed ? b : a));
  assert.ok(hardest.speed > 12 && hardest.level >= CRASH_SOUND.heavy, `a hard hit on the wall (${hardest.speed.toFixed(1)} m/s, level ${hardest.level.toFixed(2)})`);
  assert.deepEqual(hardest.layers.map((l) => [l.clip.replace(/-[12]$/, ''), l.delay]), [['crash-heavy', 0], ['crash-crunch', 0.035]]);
  assert.ok(hardest.layers[0].rate < 0.88, 'masonry plays lower, a hard hit lower still');
  assert.ok(walls.every((e) => e.layers.every((l) => l.clip !== 'crash-glass')));
  // (the jump off the plaza: the sound bank's own landing, a hard one, the whole car's weight an octave
  // and more down under it (voices.js `direct`, kerb-sounds.mjs jumpThud); a softer landing later is a
  // tyre's drop off a step)
  const landings = heard.filter((e) => e.kind === 'landing');
  const jump = landings.find((e) => e.jump);
  assert.ok(jump && jump.level >= DIRECT_SOUND.landing, 'a real jump lands hard');
  assert.deepEqual(jump.layers.map((l) => [l.clip, l.delay]), [['landing', 0], ['kerb-drop', 0.004], ['kerb-clunk', 0.02]]);
  near(jump.layers[0].rate, DIRECT_SOUND.rate - DIRECT_SOUND.fall * jump.level, 1e-12, 'a harder landing a little lower');
  assert.ok(jump.layers[1].rate < 0.62 && jump.layers[2].rate < 0.6, 'the thud well down');
  assert.ok(landings.filter((e) => e.level < DIRECT_SOUND.landing).every((e) => e.layers[0].clip === 'kerb-drop' && !e.layers.some((l) => l.clip === 'landing')), 'a soft landing is a drop');
  // (the tree the cab knocks over: a heavy body, the full crash; impacts.mjs bodyKind gives anything from 60 kg to 6 t a vehicle's sound)
  const tree = heard.filter((e) => e.kind === 'vehicle');
  assert.equal(tree.length, 1);
  assert.deepEqual(tree[0].layers.slice(0, 2).map((l) => l.clip.replace(/-[12]$/, '')), ['crash-heavy', 'crash-crunch']);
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
  // (as hard as the race's start makes it: today's grid has the rival closer, so the touch is softer)
  const clips = panel.layers.map((l) => l.clip.replace(/-[12]$/, ''));
  if (panel.level >= CRASH_SOUND.heavy) assert.deepEqual(clips.slice(0, 2), ['crash-heavy', 'crash-crunch'], 'a hard hit on a car: the full crash');
  else assert.deepEqual(clips, [panel.level >= CRASH_SOUND.crunch ? 'crash-crunch' : 'crash-bump'], 'a lighter hit on a car: a panel\'s crunch, or a bump');
  // (the cars touch again as they part: the solver's contact list says it is still a panel, and how fast)
  // (and the panels grind as they part: grind.spec-node.mjs holds those knocks to the game's voice)
  const early = first.filter((e) => e.type === 'sound' && e.kind !== 'curb' && e.kind !== GRIND.knockKind && e.t < 60 * 9);
  // (today's grid: one touch on the rival, then the cab, swinging back across the field, meets a post; since main 00232d1e's
  // street levels it fells a signal's pole instead, at 8.5 s, the crash of a heavy body, impacts.mjs bodyKind, a vehicle's)
  assert.equal(early[0]?.kind, 'vehicle', 'the first touch is the rival\'s panel');
  assert.ok(early.length >= 2 && early.every((e) => e.kind === 'vehicle' || e.kind === 'post'), `then only cars and posts (${early.map((e) => e.kind)})`);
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
      // (up to the touch: where the car goes after it is another story; coasting in, as today's cab
      // pulls past the palm's 7 m/s on even a light throttle over eight metres)
      for (let t = 0; t < 150 && !heard.length; t++) {
        core.step({ throttle: 0, steer: 0 });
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

test('a street sign going over is the sound bank\'s own recording, as the game\'s voice plays it for the strike', () => {
  const core = createDriveCore(json);
  const { ctx, started } = recordingContext();
  const voices = createImpactVoices(ctx, {}, { samples: new Map(CONTACT_CLIPS.map((clip) => [clip, { clip, duration: 0.5 }])) });
  const start = core.frame();
  const signs = propsNear(core.world, start.x, start.z, 600).filter((p) => p.kind === 'sign').sort((a, b) => (a.id < b.id ? -1 : 1));
  assert.ok(signs.length >= 20, `${signs.length} signs near the grid`);
  const heardSteps = {};
  let tried = 0, when = 0;
  for (const sign of signs) {
    if (tried >= 3) break;
    assert.ok(sign.mass < 60 && sign.breakSpeed <= 2, 'a sign is light and goes over at a touch');
    for (let dir = 0; dir < 8; dir++) {
      const heading = (dir * Math.PI) / 4, hx = Math.sin(heading), hz = -Math.cos(heading);
      let clear = true;
      for (let d = 2; d <= 9; d += 0.5) {
        const x = sign.x - hx * d, z = sign.z - hz * d;
        if (circleBlocked(core.world, x, z, 1.2) || propsNear(core.world, x, z, 1.6).some((q) => q.id !== sign.id)) clear = false;
      }
      if (!clear) continue;
      tried++;
      // (the lightest coasting in: today's cab pulls past a touch's 4.5 m/s on even a light throttle)
      for (const [speed, throttle] of [[3, 0.03], [5, 0.1], [8, 0.2], [11, 0.4]]) {
        core.reset();
        core.placeCar({ x: sign.x - hx * 8, z: sign.z - hz * 8, heading, y: core.ground(sign.x - hx * 8, sign.z - hz * 8), speed });
        let e = null, toppled = 0;
        for (let t = 0; t < 240 && !e; t++) {
          core.step({ throttle, steer: 0 });
          when += 1 / 60;
          for (const event of core.takeEvents()) { if (event.type === 'topple') toppled++; if (event.type === 'sound' && event.kind !== 'curb' && !e) e = event; }
        }
        assert.equal(e?.kind, 'cone', `${sign.id} from ${speed} m/s: a sign is a light thing going over`);
        assert.equal(toppled, 1, 'and it goes over');
        // (the strike's speed in the synthesised recipe's steps: only to see a touch and a full strike both heard)
        const step = CONTACT_SYNTH.step(e.speed);
        assert.deepEqual(e.layers.map((l) => [l.clip, l.delay]), [['cone', 0]], `struck at ${e.speed.toFixed(1)} m/s: the bank's own recording`);
        near(e.layers[0].rate, DIRECT_SOUND.rate - DIRECT_SOUND.fall * e.level, 1e-12, 'a harder strike a little lower');
        // the game's own voice for the same event: the bank's recording (its recipe quietly under it, which the headset leaves out)
        const placed = placeSound(e.x, e.z, core.car, null, true);
        const from = started.length, before = voices.info().recorded.played.cone ?? 0;
        const voice = voices.hit({ kind: e.kind, level: e.level, gain: e.gain, speed: e.speed, pan: placed.pan, behind: placed.behind }, when, { inCar: true });
        const played = playedBy(started, from, when);
        assert.deepEqual(played.map((l) => l.clip), ['cone'], 'the game plays the bank\'s recording for it');
        assert.equal(voices.info().recorded.played.cone, before + 1, 'and counts it');
        near(e.layers[0].gain, played[0].gain, 1e-12, 'at the gain the game plays it');
        near(e.layers[0].rate, played[0].rate, 1e-12, 'and the rate');
        near(voice.level, Math.min(1, e.gain ?? e.level) * CONTACT_VOICE.kindGain.cone, 1e-12, 'the voice\'s level');
        near(e.layers[0].gain, Math.min(1, e.gain ?? e.level) * CONTACT_VOICE.kindGain.cone, 1e-12, 'the level heard');
        assert.ok(e.layers[0].gain > 0.3 && e.layers[0].gain <= 1);
        near(e.pan, placed.pan * CONTACT_VOICE.inCarPan, 1e-12, 'its pan');
        heardSteps[step] = (heardSteps[step] ?? 0) + 1;
      }
      break;
    }
  }
  assert.equal(tried, 3, 'three signs with a clear run-up');
  assert.deepEqual(Object.keys(heardSteps), ['1', '2', '3', '4'], `a touch to a full strike (${JSON.stringify(heardSteps)})`);
  console.log(`signs knocked over: ${Object.entries(heardSteps).map(([step, n]) => `${n} at speed step ${step}`).join(', ')}`);
});

test('the rendered knock is the game\'s voices as they are now, and sounds like one: a hollow knock, then the skitter', () => {
  assert.equal(contactSynthStale(), null, 'run node visionos/tools/capture-contact-synth.mjs');
  const { record, files } = readContactSynth();
  assert.deepEqual(record.inputs, synthInputs());
  assert.deepEqual(Object.keys(record.clips), [...RENDERED_CLIPS]);
  assert.deepEqual(RENDERED_CLIPS, [...SYNTH_CLIPS, SPLASH.clip, ...GRIND_CLIPS, ...KNOCK_CLIPS]);
  assert.deepEqual(SYNTH_CLIPS, ['sign-knock-0', 'sign-knock-1', 'sign-knock-2', 'sign-knock-3', 'sign-knock-4']);
  // (at the voice's full level, inside the cab's muffling as the driver hears it and the recordings are muffled, the master at 1)
  assert.deepEqual(RENDER, { level: 1, inCar: true, makeup: 1 });
  assert.deepEqual(record.rendered, { ...RENDER, channels: 'mono, before the pan' });
  assert.deepEqual(record.grind, { ...GRIND_RENDER, speeds: [...GRIND.speeds], pressure: 1, gain: 1, boost: GRIND.boost, knockThrows: [...KNOCK_THROWS] });
  const skitter = [];
  SYNTH_CLIPS.forEach((clip, step) => {
    const info = record.clips[clip], audio = samplesOf(files.get(clip)), m = measure(audio);
    assert.equal(info.step, step);
    assert.equal(info.speed, stepSpeed(step));
    assert.equal(CONTACT_SYNTH.step(info.speed), step, 'rendered at a speed that names it');
    assert.equal(audio.rate, SAMPLE_RATE);
    assert.equal(files.get(clip).length, 44 + 2 * audio.samples.length, 'a whole WAV file');
    assert.ok(m.seconds > 0.35 && m.seconds < 0.9, `${clip}: ${m.seconds.toFixed(2)} s`);
    // (at full level the recipe peaks near a quarter of full scale: never clipped, never faint)
    assert.ok(m.peak > 0.15 && m.peak < 0.35, `${clip}: peak ${m.peak.toFixed(3)}`);
    assert.ok(m.knockShare > 0.6, `${clip}: most of it is the knock (${m.knockShare.toFixed(2)})`);
    assert.ok(m.skitterShare > 0.03, `${clip}: and the sign skitters after (${m.skitterShare.toFixed(3)})`);
    assert.ok(m.knockHz > 300 && m.knockHz < 800, `${clip}: a hollow knock (${Math.round(m.knockHz)} Hz)`);
    // it starts at once and ends in silence
    const head = audio.samples.slice(0, Math.round(0.01 * audio.rate)), tail = audio.samples.slice(-Math.round(0.015 * audio.rate));
    assert.ok(Math.max(...head.map(Math.abs)) > 0.02, `${clip}: no dead air before the knock`);
    assert.ok(Math.max(...tail.map(Math.abs)) < 0.001, `${clip}: silent at its end`);
    skitter.push(m.skitterShare);
  });
  assert.ok(skitter[4] > skitter[0] * 1.5, `a harder strike skitters more (${skitter.map((v) => v.toFixed(3)).join(', ')})`);
});

test('the rendered splash is the game\'s water burst: its voices\' splash at 12 m/s, a deep thump under a long wash', () => {
  // (main.js streetAudio.waterBurst: voices.hit({kind:'splash',level:.76,speed:12}); the kind has no gain of its own)
  assert.deepEqual({ ...SPLASH }, { kind: 'splash', level: 0.76, speed: 12, clip: 'water-splash' });
  assert.ok(!(SPLASH.kind in CONTACT_VOICE.kindGain));
  const { record, files } = readContactSynth();
  const info = record.clips[SPLASH.clip], audio = samplesOf(files.get(SPLASH.clip)), m = measure(audio);
  assert.deepEqual([info.kind, info.speed, info.file, info.rate], ['splash', 12, 'water-splash.wav', SAMPLE_RATE]);
  assert.equal(audio.rate, SAMPLE_RATE);
  assert.equal(files.get(SPLASH.clip).length, 44 + 2 * audio.samples.length, 'a whole WAV file');
  // (the recipe: a thump of .54 s, a lowpassed wash of .42 s, a hiss of .67 s from .13 s: near two seconds with their tails)
  assert.ok(m.seconds > 1.2 && m.seconds < 2.2, `${m.seconds.toFixed(2)} s`);
  // (at the voice's level with the other kinds' gain, .8: loud, never clipped)
  assert.ok(m.peak > 0.4 && m.peak < 0.99, `peak ${m.peak.toFixed(3)}`);
  assert.ok(m.knockHz < 300, `a deep thump first, not a knock (${Math.round(m.knockHz)} Hz)`);
  assert.ok(m.skitterShare > 0.3, `and most of its sound the water after it (${m.skitterShare.toFixed(2)})`);
  const head = audio.samples.slice(0, Math.round(0.01 * audio.rate)), tail = audio.samples.slice(-Math.round(0.015 * audio.rate));
  assert.ok(Math.max(...head.map(Math.abs)) > 0.02, 'no dead air before the splash');
  assert.ok(Math.max(...tail.map(Math.abs)) < 0.001, 'silent at its end');
  // (louder than a sign going over, as the game levels them)
  assert.ok(m.rms > 2 * measure(samplesOf(files.get(SYNTH_CLIPS[4]))).rms);
});

test('the floor on a kerb plays the game\'s underbody loop: its gain and rate come from kerb-sounds.mjs', () => {
  const scrapeAt = FRAME_FIELDS.indexOf('scrapeGain');
  assert.ok(scrapeAt > 0);
  assert.equal(FRAME_FIELDS[scrapeAt + 1], 'scrapeRate');
  // (the loop the frame carries is underbodyLoop of the tracker's scrape: only the floor on stone, from 0.6 m/s)
  assert.equal(underbodyLoop({ key: 'fixed', material: 'concrete', speed: 6, pressure: 0.6, gain: 1 }), null, 'a wall scrape has no recording');
  assert.equal(underbodyLoop({ key: 'floor', speed: 0.5, pressure: 1, gain: 1 }), null);
  const loop = underbodyLoop({ key: 'floor', speed: 4, pressure: 0.5, gain: 1 });
  assert.ok(loop.gain > 0 && loop.gain <= 0.62 && loop.rate > 0.82 && loop.rate <= 1.27);
});

test('the scene carries every clip the core can name, byte for byte the game\'s', () => {
  assert.deepEqual([...CONTACT_CLIPS], [...KERB_CLIPS, ...CRASH_CLIPS, ...DIRECT_CLIPS]);
  assert.deepEqual([...DIRECT_CLIPS], ['landing', 'cone', 'splash']);
  const scene = JSON.parse(readFileSync(new URL('scene.json', SCENE_DIR('embarcadero')), 'utf8'));
  assert.deepEqual(Object.keys(scene.audio.contact).sort(), [...CONTACT_CLIPS, ...RENDERED_CLIPS].sort());
  // (the game's recordings, as the driver hears them: through the lowpass of the game's voice inside the cab)
  const cabin = readCabinContact();
  assert.deepEqual(scene.audio.contactShade, { ...cabinShade(), source: 'waterfront/contact-effects/voices.js' });
  // (the game's sound bank: one recording, sliced by its table)
  const source = new URL(recordingOf(), root);
  assert.ok(existsSync(source), recordingOf());
  assert.equal(cabin.record.inputs[recordingOf()], createHash('sha256').update(readFileSync(source)).digest('hex'), 'rendered from the game\'s own recording');
  const bank = JSON.parse(readFileSync(new URL('waterfront/sound-bank.json', root), 'utf8'));
  for (const clip of CONTACT_CLIPS) {
    assert.deepEqual(cabin.record.clips[clip].bank, bank.clips[clip], `${clip}: the bank's own slice`);
    const file = scene.audio.contact[clip];
    assert.equal(file, `audio/contact/${clip}.wav`);
    assert.equal(scene.files[file], createHash('sha256').update(cabin.files.get(clip)).digest('hex'), `${clip}: the clip as heard in the cab`);
  }
  // (and the sign's knock, the splash, the grind's loops and its knocks as rendered from the game's voices: the committed clips, whole)
  const synth = readContactSynth();
  for (const clip of RENDERED_CLIPS) {
    const file = scene.audio.contact[clip];
    assert.equal(file, `audio/contact/${clip}.wav`);
    // (the committed clip, not the exported copy: only scene.json is in git, the rest of the
    // scene folder is written by the build, so a fresh checkout has no audio/ there)
    assert.equal(scene.files[file], createHash('sha256').update(synth.files.get(clip)).digest('hex'), `${clip}: the rendered clip`);
    assert.equal(scene.files[file], synth.record.clips[clip].sha256, `${clip}: as its record names it`);
  }
  assert.equal(Object.keys(scene.audio.contact).length, 21 + GRIND_CLIPS.length + KNOCK_CLIPS.length);
});

test('the recordings as the driver hears them: each through the lowpass the game\'s voice sets inside the cab, and duller for it', () => {
  assert.equal(cabinContactStale(), null, 'run node visionos/tools/capture-cabin-contact.mjs');
  const { record, files } = readCabinContact();
  assert.equal(record.format, CABIN_FORMAT);
  assert.deepEqual(record.inputs, cabinInputs());
  // (the game's own filter, as its voice sets it for a strike and for the underbody loop inside the cab: 3 kHz)
  assert.deepEqual(record.shade, cabinShade());
  assert.deepEqual(record.shade, { type: 'lowpass', frequency: 3000, Q: 0.5 });
  assert.deepEqual(Object.keys(record.clips), [...CONTACT_CLIPS]);
  for (const clip of CONTACT_CLIPS) {
    const info = record.clips[clip], audio = samplesOf(files.get(clip));
    assert.equal(audio.rate, SAMPLE_RATE);
    assert.equal(files.get(clip).length, 44 + 2 * audio.samples.length, `${clip}: a whole WAV file`);
    const seconds = audio.samples.length / audio.rate;
    assert.ok(Math.abs(seconds - info.seconds) < 1e-4 && seconds > info.recordingSeconds * 0.5 && seconds < info.recordingSeconds + 0.08, `${clip}: as long as the recording (${seconds} s of ${info.recordingSeconds})`);
    let peak = 0;
    for (const v of audio.samples) peak = Math.max(peak, Math.abs(v));
    assert.ok(Math.abs(peak - info.peak) < 1e-4 && peak > 0.3 && peak < 1, `${clip}: peak ${peak}`);
    // (the browser's filter was the specification's lowpass, sample for sample, when it was rendered)
    assert.ok(info.specWorst < 1e-6, `${clip}: ${info.specWorst}`);
    const heard = brightness(audio.samples);
    assert.ok(Math.abs(heard - info.brightness.heard) < 1e-4, `${clip}: brightness ${heard} against ${info.brightness.heard}`);
    assert.ok(heard < info.brightness.recording || (info.brightness.recording < DULL && heard < info.brightness.recording * 1.1), `${clip}: duller than the recording (${info.brightness.recording} to ${heard})`);
  }
  // (glass and the crunches lose the most: their sound is mostly the high end; the bank's floor scrape is a duller recording, which loses less)
  const kept = (clip) => record.clips[clip].brightness.heard / record.clips[clip].brightness.recording;
  assert.ok(kept('crash-glass') < 0.5 && kept('crash-crunch-1') < 0.5 && kept('underbody-scrape') < 1, `glass ${kept('crash-glass')}, crunch ${kept('crash-crunch-1')}, scrape ${kept('underbody-scrape')}`);
});
