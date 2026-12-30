// Issue 462, test 11: "a sound from its side, and at a hit a kick and a flash at the edge of the screen from the right direction".
import assert from 'node:assert/strict';
import test from 'node:test';
import { PerspectiveCamera, Scene } from 'three';
import { fakeAudio } from '../loop-sounds/test-audio.mjs';
import { edgeOf, panOf, turnTo } from './from-side.mjs';
import { createGunplay } from './index.js';
import { TUNE } from './uprising.mjs';

const dt = 1 / 60, turn = Math.PI / 2;
/** Eight places around him: how he is told of each. [name, dx, dz (north is -z), ear (-1 left, 0 middle, 1 right), the edge of the screen in percent] */
const AROUND = [
  ['ahead', 0, -8, 0, [50, 0]], ['ahead on the right', 8, -8, 1, [100, 0]], ['on the right', 8, 0, 1, [100, 50]], ['behind on the right', 8, 8, 1, [100, 100]],
  ['behind', 0, 8, 0, [50, 100]], ['behind on the left', -8, 8, -1, [0, 100]], ['on the left', -8, 0, -1, [0, 50]], ['ahead on the left', -8, -8, -1, [0, 0]],
];
const near = (a, b, e, text) => assert.ok(Math.abs(a - b) <= e, `${text}: ${a}, not ${b}`);

test('from each side the ear and the edge of the screen are the right ones, whichever way he looks', () => {
  for (const view of [0, 1, turn, 3, -2.2]) for (const [name, dx, dz, ear, [x, y]] of AROUND) {
    // (the same place, turned with him)
    const c = Math.cos(view), s = Math.sin(view), a = turnTo(dx * c - dz * s, dx * s + dz * c, view), p = panOf(a), e = edgeOf(a);
    assert.equal(Math.sign(Math.round(p * 100)) || 0, ear, `${name}, view ${view}: pan ${p}`); assert.ok(Math.abs(p) <= .8, 'never one ear alone');
    near(e[0], x, 1e-6, `${name}, view ${view}, across`); near(e[1], y, 1e-6, `${name}, view ${view}, down`);
  }
});

/** The game in Node, he sits in a standing car that looks north, and one robot stands where it is put. */
function street(t) {
  const made = [], el = (tag) => {
    const e = { tag, id: '', kids: [], style: {}, hidden: false, className: '', dataset: {}, textContent: '', classList: { toggle() {}, add() {}, remove() {}, contains: () => false },
      querySelector: () => el('b'), querySelectorAll: () => [], append(...k) { e.kids.push(...k); }, prepend(...k) { e.kids.unshift(...k); }, replaceChildren() {}, setAttribute() {}, remove() {}, addEventListener() {}, removeEventListener() {} };
    made.push(e); return e;
  };
  const hud = el('div'), doc = Object.assign(new EventTarget(), { createElement: el, getElementById: () => null, head: el('head'), body: el('body') });
  hud.ownerDocument = doc;
  const audio = fakeAudio(), bus = audio.createGain(), source = audio.createBufferSource;
  audio.createBufferSource = () => Object.assign(source(), { playbackRate: { value: 1 } });
  audio.createStereoPanner = () => ({ kind: 'panner', pan: { value: 0 }, to: [], connect(x) { this.to.push(x); return x; } });
  const people = [8, 13, 18].map((d, i) => ({ id: i + 1, x: 0, y: 0, z: -d })), camera = new PerspectiveCamera();
  const game = createGunplay({
    scene: new Scene(), camera, canvas: hud, hud, crowd: { attach() {}, dispose() {} }, busy: () => false, playing: () => true, sound: () => ({ ctx: audio, bus }),
    walker: () => null, car: () => ({ x: 0, y: 0, z: 0, heading: 0, speed: 0 }), allowed: () => true, carHalf: { hw: 1, hl: 2 }, people: () => people, strollers: () => [],
    ground: () => 0, solid: () => false, sees: () => true, wallAt: () => false, spot: () => null, driverRoot: () => null, footRoot: () => null, eyeLevel: () => false,
  });
  t.after(() => game.dispose());
  let now = 0; const tick = () => { audio.run(now += dt); game.tick(dt, { held: false }); }; // (sounds end in their time)
  game.key('3'); for (let i = 0; i < 85; i++) tick();
  // (the warning is over and they come: until then none of them shoots)
  const state = game.test.state; for (let i = 0, warned = false; i < 900 && !(warned && !state.warning); i++) { tick(); warned ||= state.warning; state.health = TUNE.health; }
  const [r, ...rest] = state.robots.values(); for (const o of rest) state.robots.delete(o.id); state.bolts.length = 0; audio.run(now += 9);
  Object.assign(r, { morph: 1, hp: TUNE.hp });
  /** The side of every sound that began after `from` sounds: what the way to the speakers passes. */
  const ears = (from) => audio.made.filter((n) => n.startAt !== undefined).slice(from).map((n) => { for (let x = n, k = 0; x && k < 9; x = x.to?.[0], k++) if (x.pan) return Math.sign(x.pan.value); return 0; });
  return { game, tick, state, hud, robot: r, ears, count: () => audio.made.filter((n) => n.startAt !== undefined).length, side: () => made.find((e) => e.id === 'gun-side') };
}

test('a robot that aims, shoots and hits is heard from its side, also from behind; and that edge of the screen turns red', (t) => {
  for (const [name, dx, dz, ear, edge] of AROUND) {
    const { game, tick, state, robot, ears, count, side } = street(t), k = 14 / Math.hypot(dx, dz);
    // (it has aimed for all but the last tick, and stands still)
    Object.assign(robot, { x: dx * k, z: dz * k, vx: 0, vz: 0, phase: 'aim', t: TUNE.aim - dt / 2, fired: 0, salvo: 1, pace: 0, heading: 0 });
    const from = count(), health = state.health; let shot = null, hit = null;
    for (let i = 0; i < 90 && hit === null; i++) {
      const n = count(); tick();
      if (state.bolts.length && shot === null) shot = ears(n); else if (state.health < health) hit = ears(n);
      if (robot.phase !== 'aim') Object.assign(robot, { phase: 'strike', struck: true, t: 0 }); // (it only stands there)
    }
    assert.ok(count() > from, `${name}: it makes a sound`);
    assert.ok(shot?.length && shot.every((s) => s === ear), `${name}: its shot is heard at ${shot}`);
    assert.ok(hit?.length && hit.every((s) => s === ear), `${name}: the hit is heard at ${hit}`);
    game.frame(dt);
    const s = side()?.style; assert.ok(s, 'the screen has an edge that turns red');
    near(parseFloat(s.left), edge[0], 5, `${name}, across`); near(parseFloat(s.top), edge[1], 5, `${name}, down`); // (a shot goes a little wide)
    assert.ok(Number(s.opacity) > .4, `${name}: ${s.opacity}`);
    for (let i = 0; i < 40; i++) game.frame(dt); assert.equal(Number(s.opacity), 0, 'and it is gone within 0.7 seconds');
  }
});

test('the red edge lies under all words of the screen, never on them', (t) => {
  // (seen on Dec 30: at a hit from ahead the money, the menu and the guns were under the red for a moment)
  assert.equal(street(t).hud.kids[0]?.id, 'gun-side');
});
