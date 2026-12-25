import assert from 'node:assert/strict';
import test from 'node:test';
import { Group, PerspectiveCamera, Scene, Vector3 } from 'three';
import { createGunplay } from './index.js';
import { createRayEffects } from './ray-effects.js';
import { TUNE } from './uprising.mjs';
import { GUNS } from './guns.mjs';
import { createTracerSound, loadTracers } from './tracer-sound.mjs';
import cuts from './tracers.json' with { type: 'json' };

const dt = 1 / 60;
const weapon = GUNS[2];

// Use the actual gun and 60 Hz simulation without opening a WebGL renderer.
function street(t) {
  const el = {
    querySelector: () => el, querySelectorAll: () => [], append() {}, setAttribute() {},
    remove() {}, classList: { toggle() {} }, style: {},
  };
  el.ownerDocument = Object.assign(new EventTarget(), {
    createElement: () => ({...el}), getElementById: () => el, body: el,
  });
  const people = [8, 13, 18].map((d, i) => ({ id: i + 1, x: 0, y: 0, z: -d }));
  const game = createGunplay({
    scene: new Scene(), camera: new PerspectiveCamera(), canvas: el, hud: el,
    crowd: { attach() {}, dispose() {} }, busy: () => false, playing: () => true,
    walker: () => null, car: () => ({ x: 0, y: 0, z: 0, heading: 0, speed: 0 }),
    allowed: () => true, carHalf: { hw: 1, hl: 2 }, people: () => people,
    ground: () => 0, solid: () => false, sees: () => true,
  });
  t.after(() => game.dispose());
  const run = (n, held = true) => { for (let i = 0; i < n; ++i) game.tick(dt, {held}); };
  game.key('3');
  run(85, false);
  const robots = [...game.test.state.robots.values()];
  for (const r of robots) Object.assign(r, {phase:'hunt', morph:1, pace:0, t:0});
  return {game, robots, run};
}

test('one held burst breaks the front robot only, even when another crosses the sight', t => {
  const { game, run, robots: [front, crossing, rear] } = street(t);
  run(1);
  assert.equal(game.info().effects.tracers, 1);
  assert.equal(front.hp, TUNE.hp);
  crossing.z = -4;
  run(20);
  assert.equal(front.hp, TUNE.hp - weapon.damage, 'impact stayed on the robot intersected at launch');
  assert.equal(game.info().shots, 1, 'muzzle blocked during crossing');
  crossing.x = 9;
  run(2);
  run(5);
  assert.equal(game.info().effects.burning, 1);
  run(120);
  assert.equal(game.info().shots, 6);
  assert.equal(game.info().effects.lastBlast, front.id);
  assert.equal(game.info().effects.blasts, 1);
  assert.equal(game.info().broken, 1);
  assert.equal(game.info().effects.burning, 0);
  assert.equal(front.phase, 'down');
  assert.deepEqual([crossing.hp, rear.hp], [TUNE.hp, TUNE.hp]);
  run(1, false);
  run(7);
  assert.equal(rear.hp, TUNE.hp - weapon.damage, 'new trigger press can target next robot');
});

test('stowing during flight cancels the hit and a disappearing target never redirects a shot', t => {
  const { game, run, robots } = street(t);
  run(1);
  game.test.state.robots.delete(robots[0].id);
  run(8);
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
  fx.tracer(new Vector3(0,1,0), new Vector3(1,1,-10), weapon.flight, 0);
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
