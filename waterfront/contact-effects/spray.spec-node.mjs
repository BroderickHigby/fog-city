// Water spray (vehicle-effects, 2026-12-15): the Bay splash and the tyre droplets (spray.mjs), their one
// lit draw (spray-view.js) and the splash view (water-crash-view.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { SPLASH, SPLASH_COUNT, DROPLET, flight, splashParticles, dropletParticle, splashDemo, sequence } from './spray.mjs';
import { createSprayView, SPRAY_VIEW } from './spray-view.js';
import { createWaterCrashView } from '../water-crash-view.js';

const hit = { x: 168, y: 0, z: 168, heading: Math.PI / 2 }; // (going east, into the Bay off the seawall)
const balls = (list) => list.filter((p) => !p.flat);

test('a thrown bit of water: the closed form matches small steps of gravity and drag', () => {
  const k = .7, g = SPLASH.gravity;
  let x = 0, y = 0, vx = 3, vy = 8;
  const dt = 1e-4;
  for (let t = 0; t < 1.2; t += dt) { vx -= k * vx * dt; vy -= (g + k * vy) * dt; x += vx * dt; y += vy * dt; }
  const f = flight(1.2, k, 3, 8, 0);
  assert.ok(Math.abs(f.dx - x) < 2e-3 && Math.abs(f.dy - y) < 2e-3, `${f.dx} ${f.dy} vs ${x} ${y}`);
  assert.ok(Math.abs(f.vy - vy) < 2e-3);
  assert.deepEqual(flight(0, k, 3, 8, 1), { dx: 0, dy: 0, dz: 0, vx: 3, vy: 8, vz: 1 });
});

test('the splash: a crown climbs to 3 to 5 m, higher in front of the car, and falls back by its end', () => {
  const tops = [.3, .7, 1.1, 1.6].map((age) => {
    const crown = splashParticles(hit, age).slice(0, SPLASH.crown.count).filter((p) => !p.flat);
    return Math.max(...crown.map((p) => p.y));
  });
  assert.ok(tops[1] > 2.5 && tops[1] < 5.5, `crown at 0.7 s: ${tops[1]}`);
  // (front: east of the hit, the way the car was going)
  const at = splashParticles(hit, .6).slice(0, SPLASH.crown.count);
  const front = at.filter((p) => p.x > hit.x + 1), back = at.filter((p) => p.x < hit.x - 1);
  const high = (l) => l.reduce((s, p) => s + p.y, 0) / l.length;
  assert.ok(front.length && back.length && high(front) > high(back) + .5, `front ${high(front)} back ${high(back)}`);
  // (it falls back into the water: by 1.75 s only a little of the crown is left)
  const late = balls(splashParticles(hit, 1.75)).reduce((s, p) => s + p.alpha * p.size * p.size, 0);
  const peak = balls(splashParticles(hit, .8)).reduce((s, p) => s + p.alpha * p.size * p.size, 0);
  assert.ok(late < .35 * peak, `${late} vs ${peak}`);
  // (and every ball is at or above the water while it can be seen)
  for (const age of [.1, .5, 1, 1.5]) for (const p of balls(splashParticles(hit, age))) assert.ok(p.y > hit.y - .3 * p.size || p.alpha < .05);
});

test('the splash is white water, deterministic, inside its draw, and gone at its end', () => {
  for (const age of [0, .02, .3, .9, 1.4, 1.9, 1.97]) {
    const list = splashParticles(hit, age);
    assert.ok(list.length <= SPLASH_COUNT);
    for (const p of list) {
      for (const k of ['x', 'y', 'z', 'size', 'stretch', 'ax', 'ay', 'az', 'alpha', 'hole', 'seed', 'floor']) assert.ok(Number.isFinite(p[k]), `${k} at ${age}`);
      assert.ok(p.alpha > 0 && p.alpha <= 1 && p.size > 0 && p.stretch >= 1);
      assert.ok(Math.abs(Math.hypot(p.ax, p.ay, p.az) - 1) < 1e-6);
      // (no colour of its own: the view lights it; the fireball's orange is gone)
      assert.equal(p.color, undefined);
    }
    assert.deepEqual(list, splashParticles({ ...hit }, age));
  }
  assert.equal(splashParticles(hit, SPLASH.end).length, 0);
  assert.equal(splashParticles(hit, -1).length, 0);
  assert.equal(splashParticles(null, .5).length, 0);
  // (foam lies on the water and opens into a ring)
  const foam = (age) => splashParticles(hit, age).filter((p) => p.flat);
  assert.equal(foam(.5).length, 2);
  for (const p of foam(.5)) assert.ok(Math.abs(p.y - hit.y) < .1);
  assert.ok(foam(1.5)[0].hole > foam(.2)[0].hole + .2);
  assert.ok(foam(1.5)[1].size > foam(.3)[1].size * 1.8, 'the ring wave runs out');
  // (another place: another splash, as deterministic)
  assert.notDeepEqual(splashParticles({ ...hit, x: 400 }, .5).map((p) => p.seed), splashParticles(hit, .5).map((p) => p.seed));
  // (reversed in: the curtain is highest on the other side)
  const back = splashParticles({ ...hit, direction: -1 }, .6).slice(0, SPLASH.crown.count);
  const mean = (l) => l.reduce((s, p) => s + p.y, 0) / Math.max(1, l.length);
  assert.ok(mean(back.filter((p) => p.x < hit.x - 1)) > mean(back.filter((p) => p.x > hit.x + 1)));
});

test('tyre droplets: small streaks along their flight that fade out over their life', () => {
  const p = { x: 1, y: 3.3, z: 2, vx: 6, vy: 1, vz: 0, age: .01, life: .4, seed: .5 };
  const a = dropletParticle(p, 3.2), b = dropletParticle({ ...p, age: .38 }, 3.2);
  assert.ok(a.size >= DROPLET.size[0] && a.size <= DROPLET.size[1]);
  assert.ok(a.stretch > 1.5 && a.stretch <= DROPLET.stretchMost);
  assert.ok(Math.abs(Math.hypot(a.ax, a.ay, a.az) - 1) < 1e-9 && a.ax > .9);
  assert.ok(b.alpha < .2 * DROPLET.alpha && a.alpha > 0);
  const reuse = {};
  assert.equal(dropletParticle(p, 3.2, reuse), reuse);
  assert.equal(dropletParticle({ ...p, vx: 0, vy: 0, vz: 0 }, 0).stretch, 1);
});

test('the splash review hook needs ?perf and five numbers', () => {
  assert.equal(splashDemo(''), null);
  assert.equal(splashDemo('?splashDemo=1,0,2,0,.5'), null);
  assert.equal(splashDemo('?perf=1&splashDemo=1,0,2,0'), null);
  assert.equal(splashDemo('?perf=1&splashDemo=1,0,x,0,.5'), null);
  assert.deepEqual(splashDemo('?perf=1&splashDemo=168,0,168,1.5708,0.5'), { hit: { x: 168, y: 0, z: 168, heading: 1.5708 }, age: .5 });
  assert.ok(splashDemo('?perf&splashDemo=0,0,0,0,9').age < SPLASH.end);
  const r = sequence(5), s = sequence(5);
  assert.equal(r(), s());
});

/** The spray program's source as the standard material gives it, patched. */
function patched() {
  const view = createSprayView(null, { capacity: 8 });
  const shader = { uniforms: {}, vertexShader: T.ShaderLib.standard.vertexShader, fragmentShader: T.ShaderLib.standard.fragmentShader };
  view.mesh.material.onBeforeCompile(shader);
  return { view, shader };
}

test('the spray shader: every patch lands, nothing WebKit finds hard, one fixed program key', () => {
  const { view, shader } = patched();
  const added = (a, b) => b.split('\n').filter((l) => !a.includes(l)).join('\n');
  const vert = added(T.ShaderLib.standard.vertexShader, shader.vertexShader), frag = added(T.ShaderLib.standard.fragmentShader, shader.fragmentShader);
  for (const s of ['attribute vec4 sprPos', 'transformed = sprWorld', 'objectNormal = sprF', 'vSprAbove =']) assert.ok(vert.includes(s), s);
  for (const s of ['float sprDepth', 'normal = normalize((viewMatrix', 'totalEmissiveRadiance += fcSprSun', 'lateSoft(vViewPosition.z)']) assert.ok(frag.includes(s), s);
  // (no derivatives, no discard, no loops, no division by a value that can reach 0)
  for (const src of [vert, frag]) {
    assert.ok(!/dFdx|dFdy|fwidth|discard|\bfor\s*\(|\bwhile\s*\(/.test(src));
    assert.ok(!/normalize\(\s*cross\(vec3\(0\.0, 1\.0, 0\.0\), sprF\)\s*\)/.test(src), 'the fallback axis never normalises a zero vector');
  }
  assert.ok(/max\(length\(sprF\), 1e-4\)/.test(vert));
  assert.equal(view.mesh.material.customProgramCacheKey(), SPRAY_VIEW.key);
  assert.equal(createSprayView(null).mesh.material.customProgramCacheKey(), SPRAY_VIEW.key, 'the splash and the droplets share one program');
  for (const k of ['fcSprSunDir', 'fcSprSun', 'fcSprPower', 'fcSprSoft', 'fcLateOn']) assert.ok(shader.uniforms[k], k);
  assert.equal(view.mesh.receiveShadow, false);
  assert.equal(view.mesh.material.transparent, true);
  assert.equal(view.mesh.material.depthWrite, false);
});

test('the spray draw: hidden when empty, never past its capacity, lit by the scene it is in', () => {
  const scene = new T.Scene();
  const sun = new T.DirectionalLight('#ffeedd', 3);
  sun.position.set(0, 10, 10);
  const sky = new T.HemisphereLight('#aaccff', '#334455', 1.5);
  scene.add(sun, sun.target, sky);
  const view = createSprayView(scene, { capacity: 10 });
  assert.equal(view.mesh.visible, false);
  const list = splashParticles(hit, .5);
  assert.equal(view.write(list), 10);
  assert.equal(view.mesh.geometry.instanceCount, 10);
  assert.equal(view.mesh.visible, true);
  assert.equal(view.write([{ ...list[0], alpha: 0 }]), 0, 'a spent particle is not drawn');
  assert.equal(view.mesh.visible, false);
  view.write(list, 3);
  assert.equal(view.mesh.geometry.instanceCount, 3);
  const u = view.mesh.material;
  assert.ok(u.emissive.b > u.emissive.r, 'the shaded side takes the blue sky');
  view.write(null);
  assert.equal(view.mesh.visible, false);
});

test('the Bay splash view: nothing until a crash, one draw while it plays, nothing after', () => {
  const scene = new T.Scene();
  const draw = createWaterCrashView(scene);
  const mesh = scene.getObjectByName('Water impact');
  assert.ok(mesh?.isMesh);
  assert.equal(scene.children.length, 1, 'one mesh, where the fireball had thirteen');
  draw({ event: null, age: 0 });
  assert.equal(mesh.visible, false);
  draw({ event: { hit: { x: 0, y: 0, z: 0, heading: 0 } }, age: .4 });
  assert.equal(mesh.visible, true);
  assert.ok(mesh.geometry.instanceCount > 40 && mesh.geometry.instanceCount <= SPLASH_COUNT);
  draw({ event: { hit: { x: 0, y: 0, z: 0, heading: 0 } }, age: 1.99 });
  assert.equal(mesh.visible, false);
});
