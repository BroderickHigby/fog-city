import test from 'node:test';
import assert from 'node:assert/strict';
import { createCurtain, CURTAIN, waitsOf } from './curtain.mjs';

/** A curtain with a clock of its own: run(ms, state) steps 60 frames a second and returns the ms at which it opened, or null. */
function rig() {
  let t = 0;
  const curtain = createCurtain({ now: () => t });
  return {
    curtain,
    run(ms, state = {}, frameMs = 1000 / 60) {
      for (const until = t + ms; t < until;) { t += frameMs; if (curtain.step({ frameMs, ...(typeof state === 'function' ? state(t) : state) })) return t; }
      return null;
    },
  };
}

test('no picture, nothing to open', () => {
  const { curtain, run } = rig();
  assert.equal(curtain.closed, false);
  assert.equal(run(500), null);
});

test('it goes once nothing is missing and some frames ran smoothly', () => {
  const { curtain, run } = rig();
  curtain.close();
  assert.equal(run(900, { needs: 'cars' }), null);
  assert.ok(curtain.closed && curtain.building);
  const at = run(1000);
  assert.ok(at > 900 && at < 900 + 1000 / 60 * (CURTAIN.frames + 3), `opened at ${at}`);
  assert.equal(curtain.closed, false);
  assert.deepEqual(curtain.info().log.map(([name]) => name), ['cars', 'smooth', 'open']);
});

test('a stop behind the picture starts the count of smooth frames again', () => {
  const { curtain, run } = rig();
  curtain.close();
  run(17 * 4);
  assert.equal(run(200, {}, 200), null); // one long frame
  assert.ok(curtain.closed);
  assert.ok(run(1000) !== null);
});

test('what the grid needs is waited for longer than the rest of the near city, and nothing for ever', () => {
  const a = rig(); a.curtain.close();
  const city = a.run(30000, { wants: 'city' });
  assert.ok(city >= CURTAIN.wantMs && city < CURTAIN.wantMs + 400, `the city: ${city}`);
  const b = rig(); b.curtain.close();
  const cars = b.run(30000, { needs: 'still', wants: 'city' });
  assert.ok(cars >= CURTAIN.mostMs && cars < CURTAIN.mostMs + 400, `the cars: ${cars}`);
});

test('a computer that draws 5 frames a second is let in too', () => {
  const { curtain, run } = rig();
  curtain.close();
  const at = run(20000, {}, 200);
  assert.ok(at <= CURTAIN.smoothMs + 600, `opened at ${at}`);
});

test('something that comes back while the frames are watched is waited for', () => {
  const { curtain, run } = rig();
  curtain.close();
  run(17 * 3);
  assert.equal(run(500, { needs: 'textures' }), null);
  assert.ok(curtain.building);
  assert.ok(run(1000) !== null);
});

test('it closes again for the next race', () => {
  const { curtain, run } = rig();
  curtain.close(); assert.ok(run(1000) !== null);
  curtain.close();
  assert.ok(curtain.closed);
  assert.equal(run(300, { needs: 'still' }), null);
  assert.ok(run(1000) !== null);
  curtain.close(); curtain.drop();
  assert.equal(curtain.closed, false);
});

test('pictures and programs of what is already here are waited for on any line, files only for a while', () => {
  assert.deepEqual(waitsOf({ grid: 'cars', waitingFor: 'city', frameMs: 16 }), { needs: 'cars', wants: 'city', frameMs: 16 });
  assert.deepEqual(waitsOf({ waitingFor: 'shaders' }), { needs: 'shaders', wants: 'shaders', frameMs: 0 });
  assert.deepEqual(waitsOf({ waitingFor: 'files' }), { needs: null, wants: 'files', frameMs: 0 });
  assert.equal(waitsOf({ waitingFor: null }).wants, 'quiet', 'nothing arrives, but only for a moment so far');
  assert.deepEqual(waitsOf({ ready: true }), { needs: null, wants: null, frameMs: 0 });
});
