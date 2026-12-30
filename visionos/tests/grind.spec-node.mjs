// The grind of the cab sliding along a wall, a car, a streetcar or a post, for the ear. The web game
// only synthesises it (waterfront/contact-effects/voices.js synthScrape, fed each tick the scrape the
// impact tracker hears): the drive core names the loop rendered from that voice for the material and
// speed (capture-contact-synth.mjs), its gain and rate against the render, where on the body it
// slides, and the knock of a touch inside it. Here:
//  - drives along the course's walls, kerb cars, streetcars and posts, each tick's scrape fed to
//    voices.js itself on a context that remembers what the voice is told: the loop's level and
//    rate are exactly the voice's, its band within a few per cent, and every knock the voice
//    plays is a knock event at the voice's level and pan;
//  - the loops are the voice's grind at full gain and pressure, settled, and repeat without a seam;
//  - the scene carries them (sounds.spec-node.mjs), and a drive repeats note for note after a reset.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createImpactVoices } from '../../waterfront/contact-effects/voices.js';
import { createDriveCore, GRIND, GRIND_CLIPS, KNOCK_CLIPS, CONTACT_VOICE, RENDERED_CLIPS, FRAME_FIELDS } from '../core/drive-core.mjs';
import { readContactSynth, samplesOf, measure, crossingHz, SAMPLE_RATE, GRIND_RENDER, KNOCK_THROWS } from '../tools/capture-contact-synth.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';

const json = readFileSync(SLICE_FILE('embarcadero'), 'utf8');
const near = (a, b, eps, what) => assert.ok(Math.abs(a - b) <= eps, `${what}: ${a} against ${b}`);

/**
 * Places along the course where a cab steered into the side grinds (route metre, side: 1 right,
 * -1 left), chosen so every material sounds: the seawall's concrete, other cars' panels, the
 * streetcars' steel and the posts. (Today's cab glances off a wall more than it slides along it, so
 * most places grind for a fifth of a second: these are where it grinds longest, found by
 * visionos/.scratch/grind-search.mjs along the whole course, Dec 30.)
 */
export const GRIND_DRIVES = Object.freeze([[2150, -1], [2200, -1], [0, 1], [1200, -1], [2400, -1], [2450, -1], [4900, 1], [1500, -1], [650, 1]]);

/** A cab put down on the line at route metre `s`, turned half a radian to `side`, at 12 m/s. */
function intoTheSide(core, s, side) {
  const p = core.route.at(s, 0), q = core.route.at(s + 1, 0);
  const along = Math.atan2(q.x - p.x, -(q.z - p.z));
  core.placeCar({ x: p.x, y: core.ground(p.x, p.z), z: p.z, heading: along + side * 0.5, speed: 12 });
  core.takeEvents();
}

/** Drive each of GRIND_DRIVES for 6 s, throttle .7 and steered into the side, until the cab is put back; `record(frame, events, drive)` sees every tick. */
function grindDrives(core, record) {
  GRIND_DRIVES.forEach(([s, side], drive) => {
    intoTheSide(core, s, side);
    for (let t = 0; t < 360; t++) {
      const frame = core.step({ throttle: 0.7, steer: side * 0.35 });
      const events = core.takeEvents();
      if (events.some((e) => e.type === 'recover')) break;
      record(frame, events, drive);
    }
  });
}

/** A Web Audio context that makes no sound: every node takes the calls voices.js makes and remembers its value, the target it is set to, and what it feeds. */
function listeningContext() {
  const made = [];
  let grit = null;
  const param = (v = 0) => ({
    value: v, target: undefined,
    setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, cancelScheduledValues() {},
    setTargetAtTime(to) { this.target = to; },
  });
  const node = (kind, extra = {}) => {
    const n = { kind, out: null, connect(to) { n.out = to; }, disconnect() {}, ...extra };
    made.push(n);
    return n;
  };
  const ctx = {
    sampleRate: 48000,
    currentTime: 0,
    createBuffer: (ch, n) => {
      const b = { duration: n / 48000, getChannelData: () => new Float32Array(n) };
      // (voices.js sharedBuffers: the grit is the two-second buffer)
      if (Math.abs(b.duration - 2) < 1e-9) grit = b;
      return b;
    },
    createGain: () => node('gain', { gain: param(1) }),
    createDynamicsCompressor: () => node('compressor', { threshold: param(), knee: param(), ratio: param(), attack: param(), release: param() }),
    createBiquadFilter: () => node('filter', { type: '', frequency: param(), Q: param(), gain: param() }),
    createStereoPanner: () => node('panner', { pan: param() }),
    createOscillator: () => node('oscillator', { type: '', frequency: param(), start() {}, stop() {} }),
    createBufferSource: () => node('source', { buffer: null, loop: false, playbackRate: param(1), start() {}, stop() {} }),
  };
  return {
    ctx,
    made,
    /** The grind the voice plays now: its grit source and the chain after it (voices.js startScrape). */
    grind() {
      const source = made.findLast((n) => n.kind === 'source' && n.buffer === grit);
      if (!source) return null;
      const band = source.out, squeal = band.out, tone = squeal.out, level = tone.out, panner = level.out;
      return { source, band, squeal, tone, level, panner };
    },
  };
}

test('a cab ground along the course\'s walls, cars, streetcars and posts plays the game\'s own grind: each tick\'s loop at the voice\'s level and rate, and its knocks', () => {
  const core = createDriveCore(json, { traffic: false });
  const { ctx, made, grind } = listeningContext();
  // (the app has the recorded underbody loop, so the floor on a kerb plays it, as in the game once it has loaded)
  const voices = createImpactVoices(ctx, {}, { samples: new Map([['underbody-scrape', { clip: 'underbody-scrape', duration: 3 }]]) });
  const steps = GRIND.speeds.length;
  const rendered = (material, step) => GRIND.boost * GRIND.level({ material, speed: GRIND.speeds[step], pressure: 1, gain: 1 });
  let when = 0, ticks = 0, knocks = 0, worstBand = 0, changes = 0, last = 0;
  const materials = {}, clips = new Set(), perDrive = GRIND_DRIVES.map(() => 0);
  grindDrives(core, (f, events, drive) => {
    when += 1 / 60;
    const state = core.heardScrape;
    const from = made.length, started = voices.info().started;
    voices.scrape(state, when, { inCar: true });
    const info = voices.info();
    const knockEvents = events.filter((e) => e.type === 'sound' && e.kind === GRIND.knockKind);
    if (f.grindClip) {
      ticks++;
      perDrive[drive]++;
      const index = f.grindClip - 1, material = GRIND.materials[Math.floor(index / steps)], step = index % steps;
      assert.equal(GRIND_CLIPS[index], GRIND.clip(material, step));
      assert.equal(info.scraping, material, `the voice grinds ${info.scraping}, the core names ${GRIND_CLIPS[index]}`);
      assert.equal(state.material, material);
      const g = grind();
      // (the voice's level and the grit's rate, exactly: the loop's own times the frame's)
      near(f.grindGain * rendered(material, step), g.level.gain.target, 1e-12, `${GRIND_CLIPS[index]} level`);
      near(f.grindRate * GRIND.rate(GRIND.speeds[step]), g.source.playbackRate.target, 1e-12, `${GRIND_CLIPS[index]} rate`);
      assert.ok(f.grindGain > 0 && f.grindGain <= 1 + 1e-12, `never louder than the loop as rendered (${f.grindGain})`);
      // (the loop nearest the speed's rate, or the one before it a little past halfway: within half the step to the next
      // loop's rate and `keep` more; past the fastest loop, a cab sliding at up to 45 m/s)
      const r = GRIND.speeds.map(GRIND.rate);
      const hi = step < steps - 1 ? Math.sqrt(r[step + 1] / r[step]) * Math.exp(GRIND.keep) : GRIND.rate(45) / r[step];
      const lo = step > 0 ? Math.sqrt(r[step - 1] / r[step]) * Math.exp(-GRIND.keep) : GRIND.rate(0) / r[step];
      assert.ok(f.grindRate >= lo - 1e-9 && f.grindRate <= hi + 1e-9, `rate ${f.grindRate} of ${GRIND_CLIPS[index]} (${lo.toFixed(3)} to ${hi.toFixed(3)})`);
      // (the band follows the rate: within a few per cent of where the voice puts it)
      const band = GRIND.band(material, GRIND.speeds[step]) * f.grindRate;
      worstBand = Math.max(worstBand, Math.abs(band / g.band.frequency.target - 1));
      assert.equal(g.band.frequency.target, GRIND.band(material, state.speed));
      // (inside the cab, muffled as the loops were rendered)
      assert.equal(g.tone.type, 'lowpass');
      // (where on the body it slides: the scrape's own place, carried with the cab)
      const sin = Math.sin(f.heading), cos = Math.cos(f.heading);
      near(f.x + sin * f.grindAhead + cos * f.grindRight, state.x, 1e-9, 'the grind\'s x');
      near(f.z - cos * f.grindAhead + sin * f.grindRight, state.z, 1e-9, 'the grind\'s z');
      materials[material] = (materials[material] ?? 0) + 1;
      clips.add(GRIND_CLIPS[index]);
      if (last && last !== f.grindClip) changes++;
    } else {
      assert.ok(info.scraping === null || info.scraping === 'underbody', `the voice grinds ${info.scraping}, the core is silent`);
      assert.deepEqual([f.grindGain, f.grindRate, f.grindAhead, f.grindRight], [0, 1, 0, 0]);
    }
    last = f.grindClip;
    // Each knock the voice plays (a new voice, its level, its pan) is a knock event at that level, from that place.
    const voiced = info.started - started;
    assert.equal(knockEvents.length, voiced, `the voice knocked ${voiced} times, the core ${knockEvents.length}`);
    if (voiced) {
      const panner = made.slice(from).findLast((n) => n.kind === 'panner');
      const level = made.slice(from).find((n) => n.kind === 'gain' && n.out === panner);
      const [e] = knockEvents;
      assert.equal(e.layers.length, 1);
      assert.equal(e.layers[0].clip, KNOCK_CLIPS[knocks % KNOCK_CLIPS.length]);
      near(e.layers[0].gain * CONTACT_VOICE.otherGain, level.gain.value, 1e-12, 'the knock\'s level');
      near(e.pan, panner.pan.value, 1e-12, 'the knock\'s pan');
      assert.deepEqual([e.x, e.z, e.speed], [state.x, state.z, state.pulse]);
      assert.deepEqual([e.layers[0].rate, e.layers[0].delay], [1, 0]);
      knocks++;
    }
  });
  console.log(`grinds on ${GRIND_DRIVES.length} drives: ${ticks} ticks (${perDrive.join(', ')}), ${JSON.stringify(materials)}, ${clips.size} loops, ${changes} changes of loop, ${knocks} knocks; the band within ${(100 * worstBand).toFixed(1)}% of the voice's`);
  assert.deepEqual(Object.keys(materials).sort(), [...GRIND.materials].sort(), 'every material ground');
  assert.ok(perDrive.every((n) => n > 0), `every drive grinds (${perDrive})`);
  // (545 ticks and 39 knocks on Dec 30: today's cab glances off more than it slides)
  assert.ok(ticks > 400 && knocks > 25, `${ticks} ticks, ${knocks} knocks`);
  assert.ok(worstBand < 0.1, `the band within 10% (${(100 * worstBand).toFixed(1)}%)`);
  // (two loops do not take turns: a change is a new material or a speed that crossed a step)
  assert.ok(changes < ticks / 10, `${changes} changes of loop in ${ticks} ticks`);
});

test('the grind repeats note for note after a reset', () => {
  const core = createDriveCore(json, { traffic: false });
  const run = () => {
    core.reset();
    const out = [];
    grindDrives(core, (f, events) => out.push([f.grindClip, f.grindGain, f.grindRate, f.grindAhead, f.grindRight, events.filter((e) => e.type === 'sound').map((e) => e.layers)]));
    return out;
  };
  const first = run();
  assert.ok(first.some(([clip]) => clip > 0));
  assert.deepEqual(run(), first);
});

test('the grind\'s loops are the game\'s voice grinding at full gain and pressure inside the cab, settled, and repeat without a seam', () => {
  const { record, files } = readContactSynth();
  assert.deepEqual(RENDERED_CLIPS.slice(-GRIND_CLIPS.length - KNOCK_CLIPS.length), [...GRIND_CLIPS, ...KNOCK_CLIPS]);
  assert.equal(GRIND_CLIPS.length, GRIND.materials.length * GRIND.speeds.length);
  // (the voice's level settles at a time constant of .03 s: half a second is over sixteen of them)
  assert.ok(GRIND_RENDER.settle > 15 * 0.03);
  const hz = {};
  for (const material of GRIND.materials) {
    hz[material] = [];
    GRIND.speeds.forEach((speed, step) => {
      const clip = GRIND.clip(material, step), info = record.clips[clip], audio = samplesOf(files.get(clip)), m = measure(audio);
      assert.deepEqual([info.material, info.step, info.speed, info.loop, info.rate], [material, step, speed, true, SAMPLE_RATE]);
      near(info.level, GRIND.boost * GRIND.level({ material, speed, pressure: 1, gain: 1 }), 1e-6, `${clip}: the voice's level, made GRIND.boost louder`);
      assert.equal(audio.rate, SAMPLE_RATE);
      assert.equal(audio.samples.length, Math.round(GRIND_RENDER.loop * SAMPLE_RATE), `${clip}: a loop of ${GRIND_RENDER.loop} s`);
      assert.ok(m.peak > 0.05 && m.peak < 0.8, `${clip}: peak ${m.peak.toFixed(3)}`);
      // (sound all through: the level had settled, nothing fades in or out)
      const quarter = audio.samples.length / 4, rms = [0, 1, 2, 3].map((q) => Math.sqrt(audio.samples.slice(q * quarter, (q + 1) * quarter).reduce((a, v) => a + v * v, 0) / quarter));
      assert.ok(Math.max(...rms) < 1.6 * Math.min(...rms), `${clip}: steady (${rms.map((v) => v.toFixed(4)).join(', ')})`);
      // (the end runs on into the start: no bigger step than the grind's own)
      let step0 = 0;
      for (let i = 1; i < audio.samples.length; i++) step0 += Math.abs(audio.samples[i] - audio.samples[i - 1]);
      step0 /= audio.samples.length - 1;
      const seam = Math.abs(audio.samples[0] - audio.samples.at(-1));
      assert.ok(seam < 4 * step0, `${clip}: seam ${seam.toFixed(4)} against ${step0.toFixed(4)} a sample`);
      hz[material].push(crossingHz(audio));
    });
    // (faster, higher: the grit runs faster through a band that rises with the speed)
    assert.ok(hz[material].every((v, i) => i === 0 || v > hz[material][i - 1]), `${material}: ${hz[material].map(Math.round).join(', ')}`);
  }
  // (metal sings higher than concrete at the same speed: its band starts higher and rises faster)
  for (let step = 0; step < GRIND.speeds.length; step++) for (const metal of ['panel', 'steel', 'post']) assert.ok(hz[metal][step] > hz.concrete[step], `${metal} over concrete at ${GRIND.speeds[step]} m/s`);
  // The knock inside a grind, at four throws of its dice: short, a thump under a band of noise.
  KNOCK_CLIPS.forEach((clip, n) => {
    const info = record.clips[clip], audio = samplesOf(files.get(clip)), m = measure(audio);
    assert.deepEqual([info.kind, info.throw, info.speed], [GRIND.knockKind, n, KNOCK_THROWS[n]]);
    assert.ok(m.seconds > 0.05 && m.seconds < 0.25, `${clip}: ${m.seconds.toFixed(3)} s`);
    assert.ok(m.peak > 0.05 && m.peak < 0.5, `${clip}: peak ${m.peak.toFixed(3)}`);
    const tail = audio.samples.slice(-Math.round(0.015 * audio.rate));
    assert.ok(Math.max(...tail.map(Math.abs)) < 0.001, `${clip}: silent at its end`);
  });
  assert.ok(!(GRIND.knockKind in CONTACT_VOICE.kindGain), 'the knock has no gain of its own: the clip carries the other kinds\'');
});

test('the frame carries the grind, before the ghost race', () => {
  const at = FRAME_FIELDS.indexOf('grindClip');
  assert.deepEqual(FRAME_FIELDS.slice(at, at + 5), ['grindClip', 'grindGain', 'grindRate', 'grindAhead', 'grindRight']);
  assert.equal(FRAME_FIELDS[at + 5], 'ghostOn');
});
