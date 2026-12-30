import assert from 'node:assert/strict';
import test from 'node:test';
import { Group, PerspectiveCamera, Scene, Vector3 } from 'three';
import { createGunplay } from './index.js';
import { createRayEffects } from './ray-effects.js';
import { TUNE } from './uprising.mjs';
import { GUNS, shotOf } from './guns.mjs';
import { createTracerSound, loadTracers } from './tracer-sound.mjs';
import cuts from './tracers.json' with { type: 'json' };

const dt = 1 / 60;
const weapon = shotOf(GUNS.find((g) => g.id === 'ray'), 0);

// Use the actual gun and 60 Hz simulation without opening a WebGL renderer.
function street(t, more = {}) {
  const el = {
    querySelector: () => el, querySelectorAll: () => [], append() {}, prepend() {}, setAttribute() {},
    remove() {}, classList: { toggle() {} }, style: {},
  };
  el.ownerDocument = Object.assign(new EventTarget(), {
    createElement: () => ({...el}), getElementById: () => el, body: el,
  });
  let robots = null;
  const people = [8, 13, 18].map((d, i) => ({ id: i + 1, x: 0, y: 0, z: -d }));
  const game = createGunplay({
    scene: new Scene(), camera: new PerspectiveCamera(), canvas: el, hud: el,
    crowd: { attach() {}, dispose() {} }, busy: () => false, playing: () => true,
    walker: () => null, car: () => ({ x: 0, y: 0, z: 0, heading: 0, speed: 0 }),
    allowed: () => true, carHalf: { hw: 1, hl: 2 }, people: () => people, strollers: () => [],
    ground: () => 0, solid: () => false, sees: () => true, wallAt: () => false, spot: () => null, ...more,
  });
  t.after(() => game.dispose());
  const run = (n, held = true) => { for (let i = 0; i < n; ++i) { if (robots) hold(); game.tick(dt, {held}); } };
  game.key('3');
  run(85, false);
  robots = [...game.test.state.robots.values()];
  // (they stand where they are put: no wave, no warning, no walk)
  const hold = () => { for (const [i, r] of robots.entries()) if (r.phase !== 'down') Object.assign(r, {phase:'hunt', pace:0, t:0, wait:99, vx:0, vz:0, x:r.at?.x ?? 0, z:r.at?.z ?? people[i].z}); };
  for (const r of robots) Object.assign(r, {morph:1, hp:TUNE.hp}); hold();
  return {game, robots, run};
}

test('a round hurts the robot it was shot at, that one alone, whoever crosses its way', t => {
  const { game, run, robots: [front, crossing, rear] } = street(t);
  run(1);
  assert.equal(game.info().inFlight, 1);
  assert.equal(front.hp, TUNE.hp);
  crossing.at = { x: 0, z: -4 };
  run(6, false);
  assert.ok(Math.abs(front.hp - (TUNE.hp - weapon.damage)) < 1e-9, 'the hit stayed on the robot intersected at launch');
  assert.equal(crossing.hp, TUNE.hp);
  crossing.at = { x: 9, z: -4 };
  run(42);
  assert.equal(front.phase, 'down');
  assert.equal(game.info().effects.lastBlast, front.id);
  assert.equal(game.info().effects.blasts, 1);
  assert.equal(game.info().broken, 1);
  assert.equal(crossing.hp, TUNE.hp);
  assert.ok(rear.hp < TUNE.hp, 'an automatic goes on to the next robot in the sight');
});

test('stowing during flight cancels the hit and a disappearing target never redirects a shot', t => {
  const { game, run, robots } = street(t);
  run(1);
  game.test.state.robots.delete(robots[0].id);
  run(8, false);
  assert.equal(game.info().hits, 0);
  run(1, false);
  run(2);
  assert.equal(game.info().shots, 2);
  game.stow();
  run(15, false);
  assert.equal(game.info().hits, 0);
  assert.equal(game.info().effects.blasts, 0);
});

test('a tracer leaves clear air before the next shot, and the plume dissipates', () => {
  const group = new Group(), fx = createRayEffects(group);
  const r = { id: 9, x: 1, y: 0, z: -10, hits: 2, phase: 'stagger' };
  fx.tracer(new Vector3(0,1,0), new Vector3(1,1,-10), weapon.look.flight, 0);
  fx.frame(dt);
  assert.equal(fx.info().tracers, 1);
  for (let i = 0; i < 6; i++) fx.frame(dt);
  assert.equal(fx.active(), false);
  assert.ok(7 * dt < weapon.every);
  assert.equal(fx.impact(r,true), true);
  assert.equal(fx.impact(r,true), false);
  fx.explode(r);
  r.x = 100;
  fx.frame(dt);
  const cloud = group.getObjectByName('uprising:combustion');
  assert.ok(cloud.visible && cloud.geometry.attributes.center.getX(0) < 3, 'blast stays at the impact site');
  for (let i = 0; i < 165; i++) fx.frame(dt);
  assert.equal(fx.active(), false);
  assert.ok(group.children.every(mesh => !mesh.visible));
  fx.dispose();
});

test('the movie recordings decode once per context, respect mute and finish on disposal', async t => {
  const played = [], ended = new Set();
  const node = {connect(to) {return to;}, disconnect() {}};
  const ctx = {
    state: 'running', currentTime: 0, decodeAudioData: async () => ({ duration: 9.99 }),
    createBufferSource: () => ({...node, playbackRate:{}, start(_,at) {played.push(Math.round(at*48000));}, stop(time) {if(time === undefined) ended.add(this);} }),
    createGain: () => ({...node, gain: {setTargetAtTime() {}}}),
    createStereoPanner: () => ({...node, pan:{}}),
  };
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(new Uint8Array(1)));
  let muted = true;
  const fx = createTracerSound(ctx, node, () => !muted);
  assert.equal(await loadTracers(ctx).ready, true);
  assert.equal(fetch.mock.callCount(), 1);
  fx.fire(); fx.impact(5,0,true); fx.explosion(5,0);
  assert.equal(played.length, 0);
  muted = false;
  for (let i = 0; i < 5; i++) fx.fire();
  assert.deepEqual([...played].sort((a,b)=>a-b), Array.from({length:5}, (_,i) => cuts['fire'+i][0]));
  fx.impact(5,0,true); fx.explosion(5,0); fx.charge();
  assert.deepEqual(played.slice(5), [cuts.metal[0], cuts.burn[0], cuts.break[0], cuts.charge[0]]);
  fx.dispose();
  assert.equal(ended.size, played.length);
});

test('a gun put away in the pause between two waves ends the count: the next attack begins with wave 1', t => {
  const { game, run } = street(t);
  assert.equal(game.info().wave, 1);
  game.stow(true); game.test.state.robots.clear(); run(3, false);
  assert.deepEqual([game.info().wave, game.info().phase], [0, 'off']);
});

test('the key for a new drum shows once: from when it is needed until the first new drum is in, also when the gun changes it by itself (issue 554, test 3)', t => {
  const kept = new Map(), storage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => { kept.set(k, v); } }, KEY = 'fogcity-gun-reloaded';
  const { game, robots, run } = street(t, { storage }), { cell } = GUNS.find((g) => g.id === 'ray'), tip = () => game.info().tip === 'reload';
  for (const r of robots) r.at = { x: 60, z: 60 }; // (nobody in the way: he empties the drum into the air)
  /** Until the drum is changed: how long (s) the line showed, and if it did in between. */
  const drum = () => { let shown = 0, n = 0; while (n++ < 60 * 9 && game.info().reload === null) { run(1); shown += tip() ? dt : 0; } while (n++ < 60 * 9 && game.info().reload !== null) { run(1); shown += tip() ? dt : 0; } assert.ok(n < 60 * 9, 'the drum was changed'); return shown; };
  run(Math.round(cell / 2 * weapon.every / dt)); assert.equal(tip(), false, 'half the drum is left: no line yet'); assert.equal(kept.has(KEY), false);
  const first = drum(); assert.ok(first > 1.5, `long enough to read it: ${first.toFixed(1)} s`); assert.ok(first < 4, `${first.toFixed(1)} s`);
  assert.equal(kept.has(KEY), true); assert.equal(tip(), false, 'the new drum is in: it goes away');
  for (let i = 0; i < 3; i++) assert.equal(drum(), 0, 'and never comes again');
});

test('whoever changes the drum with the key has learned it: the line is gone at the press', t => {
  const kept = new Map(), storage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => { kept.set(k, v); } };
  const { game, robots, run } = street(t, { storage }), { cell } = GUNS.find((g) => g.id === 'ray');
  for (const r of robots) r.at = { x: 60, z: 60 };
  run(Math.round((cell - 3) * weapon.every / dt)); assert.equal(game.info().tip, 'reload');
  game.reload(); run(1, false); assert.notEqual(game.info().reload, null); assert.notEqual(game.info().tip, 'reload');
  assert.equal(kept.has('fogcity-gun-reloaded'), true);
});
