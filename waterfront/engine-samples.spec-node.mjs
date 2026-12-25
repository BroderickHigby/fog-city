// Recorded engines (src/audio/sample-engine.ts, public/audio/engine/, waterfront/car-sound.mjs):
// the pure parts (loop choice, crossfade gains, load blend, speed map, engine choice, boost and
// drift) and the shipped loop sets' own records (files present, sizes, seams, measured speeds).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { loopGains, loadBlend, loopRate, mapRpm, v8PlaybackRpm, worstPitchCents } from '../src/audio/sample-engine.ts';
import { ENGINES, RECORDED, chosenEngine, engineFor, powertrainFor, stepPowertrain, TAXI_FOUR } from './car-sound.mjs';
import { referenceDriveSpeed } from '../src/sim/reference-driving.ts';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/audio/engine/manifest.json'), 'utf8'));
const DT = 1 / 60;

test('loop choice: the two loops either side play, at equal power; outside the range the end loop alone', () => {
  const rpms = [1000, 1500, 2250, 3400];
  for (let r = 1000; r <= 3400; r += 37) {
    const g = loopGains(r, rpms);
    assert(Math.abs(g.reduce((s, v) => s + v * v, 0) - 1) < 1e-9, `power at ${r}`);
    assert(g.filter((v) => v > 1e-9).length <= 2, `at most two loops at ${r}`);
  }
  assert.deepEqual(loopGains(600, rpms), [1, 0, 0, 0]);
  assert.deepEqual(loopGains(9000, rpms), [0, 0, 0, 1]);
  assert.deepEqual(loopGains(1500, rpms).map((v) => Math.round(v * 1e9) / 1e9), [0, 1, 0, 0]);
  // Half way on a log scale: both at 1/sqrt(2).
  const mid = loopGains(Math.sqrt(1500 * 2250), rpms);
  assert(Math.abs(mid[1] - Math.SQRT1_2) < 1e-9 && Math.abs(mid[2] - Math.SQRT1_2) < 1e-9);
  // Rising speed hands over from the lower loop to the higher one, never back.
  let last = -1;
  for (let r = 1500; r <= 2250; r += 10) { const g = loopGains(r, rpms)[2]; assert(g >= last - 1e-12); last = g; }
  assert.deepEqual(loopGains(NaN, rpms), [1, 0, 0, 0]);
});

test('load blend: equal power between the closed-throttle and pulling sets; boost pulls at full load', () => {
  for (const l of [0, 0.2, 0.5, 0.8, 1]) { const b = loadBlend(l); assert(Math.abs(b.on ** 2 + b.off ** 2 - 1) < 1e-9); }
  assert.deepEqual(loadBlend(0), { on: 0, off: 1 });
  assert(loadBlend(1).on === 1 && loadBlend(1).off < 1e-9);
  assert(loadBlend(0.1, 1).on === 1);
  assert(loadBlend(0.7).on > loadBlend(0.3).on);
  assert.deepEqual(loadBlend(NaN), { on: 0, off: 1 });
});

test('speed map: a car inside the set plays as it is; a higher-revving car is mapped onto the set', () => {
  const set = { idleRpm: 1000, maxRpm: 5000 };
  assert.equal(mapRpm(3000, 900, 4800, set), 3000);
  assert.equal(mapRpm(1000, 1000, 9000, set), 1000);
  assert.equal(mapRpm(9000, 1000, 9000, set), 5000);
  assert(Math.abs(mapRpm(5000, 1000, 9000, set) - 3000) < 1e-9);
  assert(Math.abs(loopRate(2400, 2000) - 1.2) < 1e-12);
});

test('every shipped set: files present, under 600 kB a format, seamless, loops at their measured speeds', () => {
  assert(Object.keys(manifest.sets).length >= 2);
  for (const [id, set] of Object.entries(manifest.sets)) {
    let ogg = 0, mp3 = 0;
    for (const l of set.loops) {
      for (const f of ['ogg', 'mp3']) {
        const file = path.join(ROOT, 'public', l.files[f]);
        assert(fs.existsSync(file), file);
        assert.equal(fs.statSync(file).size, l.bytes[f], file);
      }
      ogg += l.bytes.ogg; mp3 += l.bytes.mp3;
      assert.equal(l.clicks, 0, `${id} ${l.name} clicks`);
      assert(l.seamStepRatio < 1, `${id} ${l.name}: the wrap jumps more than the loop's own 99th percentile step`);
      assert(Math.abs(1200 * Math.log2(l.measuredRpm / l.rpm)) < 15, `${id} ${l.name}: measured ${l.measuredRpm} rpm`);
      assert(l.loopEndS > l.loopStartS && l.loopStartS > 0.03, `${id} ${l.name} loop points`);
      assert(l.peakDb <= -0.9, `${id} ${l.name} peak`);
    }
    assert(ogg < 600_000 && mp3 < 600_000, `${id}: ${ogg} / ${mp3} bytes`);
    for (const load of ['on', 'off']) {
      const rpms = set.loops.filter((l) => l.load === load).map((l) => l.rpm).sort((a, b) => a - b);
      assert(rpms.length >= 3, `${id} ${load}`);
      // No loop is pitched more than a quarter (386 cents) at a crossfade midpoint.
      assert(worstPitchCents(rpms) <= 386, `${id} ${load}: ${worstPitchCents(rpms)} cents`);
    }
  }
});

test('engine choice: ?engine= picks for the car driven, kept for the session; unknown or not offered falls back to the default', () => {
  const store = new Map();
  const ss = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  assert.equal(chosenEngine('', ss), null);
  assert.equal(chosenEngine('?view=ferry&engine=v8-low', ss), 'v8-low');
  assert.equal(chosenEngine('?view=ferry', ss), 'v8-low');
  assert.equal(chosenEngine('?engine=default', ss), null);
  assert.equal(chosenEngine('', ss), null);
  assert.equal(engineFor('taxi', null), 'synth');
  assert.equal(engineFor('riptide-spider', null), 'v8-high');
  assert.equal(engineFor('longshore-roadster', null), 'v8-low');
  assert.equal(engineFor('longshore-roadster', 'synth'), 'synth');
  assert.equal(engineFor('taxi', 'v8-high'), 'synth');
  for (const list of Object.values(ENGINES)) for (const e of list) if (e !== 'synth') assert(manifest.sets[RECORDED[e].set], `${e}: its set ships`);
});

test('the petrol taxi: a six-speed four that shifts under 7,000 rpm; boost pulls harder and flares the engine', () => {
  assert.equal(powertrainFor(null, 'four'), 'taxi-four');
  let v = 0, s, top = 0, shifts = 0;
  for (let i = 0; i < 12 * 60; i++) {
    v = referenceDriveSpeed(v, 1, 0, DT, false, true, true);
    const g = s?.gear;
    s = stepPowertrain(s, 'taxi-four', v, 1, DT, { load: 1 }, false);
    if (g !== undefined && s.gear > g) shifts++;
    top = Math.max(top, s.rpm);
  }
  assert(top <= TAXI_FOUR.redlineRpm && top > 5500, `top ${top}`);
  assert(shifts >= 3, `shifts ${shifts}`);
  const cruise = (boost, drift = 0) => { let st; for (let i = 0; i < 120; i++) st = stepPowertrain(st, 'taxi-four', 20, 0.4, DT, { load: 1, boost, drift }, false); return st; };
  const plain = cruise(0), boosted = cruise(1), drifting = cruise(0, 1);
  assert(boosted.params.boost === 1 && boosted.params.load > 0.85, 'boost pulls at full load');
  assert(boosted.rpm > plain.rpm * 1.03, `boost flare ${plain.rpm} -> ${boosted.rpm}`);
  assert(drifting.rpm > plain.rpm, 'a drift spins the wheels up');
  assert.equal(plain.params.rpm, plain.rpm);
  assert.equal(plain.params.redlineRpm, TAXI_FOUR.redlineRpm);
});

test('V8 playback climbs beyond the dashboard stop, with headroom for boost and no pitch reversal', () => {
  const set = manifest.sets.v8;
  const top = set.maxRpm;
  assert.equal(v8PlaybackRpm(2700, 12, set), 2700);
  assert.equal(v8PlaybackRpm(top, NaN, set), v8PlaybackRpm(top, 0, set));
  for (const speed of [0, 48, 65, 85, 120]) {
    for (let r = set.idleRpm; r < top; r++)
      assert.ok(v8PlaybackRpm(r + 1, speed, set) > v8PlaybackRpm(r, speed, set));
  }
  assert.ok(v8PlaybackRpm(top, 75, set) > 1.06 * v8PlaybackRpm(top, 55, set));
  assert.ok(v8PlaybackRpm(top, 100, set) < top);
  assert.equal(v8PlaybackRpm(top, 120, set), v8PlaybackRpm(top, 85, set));
});
