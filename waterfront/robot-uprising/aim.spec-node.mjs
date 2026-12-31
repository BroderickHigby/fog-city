// The owner, 2026-12-25: "I should be able to aim better with right trigger." A half press of the trigger raises the gun:
// the stick turns less, and the aim finds the robot nearest to it. Played here by a robot player with the hand of an
// average player: they see what is wrong a fifth of a second late, push the stick too far or not far enough, and shake a little.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createAim } from './aim.js';

const DT = 1 / 60, REACH = .34;
const quiet = { addEventListener() {}, removeEventListener() {} };
const make = () => createAim({ ownerDocument: { ...quiet, pointerLockElement: null } }, { armed: () => true, playing: () => true });
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
function random(seed) { return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), seed | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
/** The share of the rounds of a second and a half that meet a robot which runs across or at him, `far` m away. */
function share(far, held, seeds = 60) {
  let hits = 0, shots = 0;
  for (let seed = 1; seed <= seeds; seed++) {
    const rnd = random(seed * 7919), aim = make(), pad = { axes: [0, 0, 0, 0], buttons: [] }, side = rnd() < .5 ? -1 : 1, pace = (2 + rnd() * 5) * side;
    const seen = []; let x = (rnd() - .5) * far * .5, skill = .65 + rnd() * .7, shakeX = 0, shakeY = 0;
    aim.set(0, 0);
    for (let i = 0; i < 90; i++) {
      x += pace * DT; const yaw = Math.atan2(x, far), pitch = -.02, off = { yaw: wrap(yaw - aim.aim.yaw), pitch: pitch - aim.aim.pitch };
      seen.push(off); const late = seen[Math.max(0, i - 12)];
      if (i % 6 === 0) { shakeX = (rnd() - .5) * .34; shakeY = (rnd() - .5) * .3; }
      const push = (e, shake) => Math.max(-1, Math.min(1, Math.sign(e) * Math.min(1, Math.sqrt(Math.abs(e) * 2.2)) * skill + shake));
      pad.axes[2] = push(late.yaw, shakeX); pad.axes[3] = -push(late.pitch, shakeY);
      const on = Math.abs(off.yaw) < .3 / far + .02 && Math.abs(off.pitch) < .7 / far + .02;
      aim.step(DT, pad, on, held ? 1 : 0, held && Math.hypot(off.yaw, off.pitch) < REACH ? off : null, held && i * DT <= .24);
      if (i >= 15 && i % 10 === 0) { shots++; if (Math.abs(wrap(yaw - aim.aim.yaw)) < .3 / far + .012 && Math.abs(pitch - aim.aim.pitch) < .7 / far + .012) hits++; }
    }
  }
  return hits / shots;
}
test('an average hand hits at least twice as often with the trigger half pressed, at 30 and at 100 feet', (t) => {
  for (const feet of [30, 100]) {
    const plain = share(feet / 3.281, false), held = share(feet / 3.281, true);
    t.diagnostic(`${feet} feet: ${(plain * 100).toFixed(0)}% of the rounds before, ${(held * 100).toFixed(0)}% now`);
    assert.ok(held >= plain * 2, `${feet} feet: ${plain.toFixed(2)} and ${held.toFixed(2)}`);
  }
});
test('the view turns by itself only for a raised gun, and never against the stick', () => {
  const a = make(), pad = { axes: [0, 0, 0, 0], buttons: [] };
  for (let i = 0; i < 60; i++) a.step(DT, pad, false, 0, null, false);
  assert.equal(a.aim.yaw, 0);
  pad.axes[2] = -1; for (let i = 0; i < 20; i++) a.step(DT, pad, false, 1, { yaw: .1, pitch: 0 }, false);
  assert.ok(a.aim.yaw < -.1, 'he looks away from the robot and it lets him');
});
test('a small push is fine, a full push turns round in a second and a half at most', () => {
  const turned = (push, seconds) => { const a = make(), pad = { axes: [0, 0, push, 0], buttons: [] }; let sum = 0, last = 0; for (let i = 0; i < seconds * 60; i++) { a.step(DT, pad); sum += wrap(a.aim.yaw - last); last = a.aim.yaw; } return sum; };
  assert.ok(turned(1, 1.5) >= Math.PI, `${turned(1, 1.5)}`); assert.ok(turned(.3, 1) < .3 && turned(.3, 1) > .02, `${turned(.3, 1)}`);
});
/** The page's own button of the mouse, and a gun that hangs in the hand. */
function mouse(about) {
  const on = {}, doc = { addEventListener: (k, f) => { on[k] = f; }, removeEventListener() {}, pointerLockElement: null }, canvas = { ownerDocument: doc }, it = { armed: false, about };
  const a = createAim(canvas, { armed: () => it.armed, ready: () => !it.armed, now: () => it.about, playing: () => true });
  return Object.assign(it, { a, down: (at) => on.pointerdown({ button: 0, target: canvas, clientX: 5, clientY: 5, timeStamp: at }), up: (at) => on.pointerup({ button: 0, clientX: 5, clientY: 5, timeStamp: at }) });
}
test('among robots the press itself raises the hanging gun and fires until the button is let go; in peace only a short click raises it (issue 469)', () => {
  const m = mouse(true); m.down(0); assert.equal(m.a.click(), true, 'raised at the press');
  m.armed = true; m.a.set(1); m.a.raised(); assert.equal(m.a.aim.button, true, 'and the held button is the trigger'); assert.equal(m.a.click(), false, 'once');
  m.up(3000); assert.equal(m.a.aim.button, false, 'let go: it stops'); assert.equal(m.a.click(), false);
  // (he holds the button to look round, and then robots come: his next press raises the gun, not this one)
  const later = mouse(false); later.down(0); assert.equal(later.a.click(), false, 'in peace a held button turns the camera'); later.about = true; assert.equal(later.a.click(), false);
  const peace = mouse(false); peace.down(0); peace.up(900); assert.equal(peace.a.click(), false, 'long: the camera'); peace.down(1000); peace.up(1100); assert.equal(peace.a.click(), true, 'short: the gun');
  peace.armed = true; peace.a.set(1); peace.a.raised(); assert.equal(peace.a.aim.button, false, 'that click fires nothing');
  // (a press that began with the gun up, and the gun is put away under it: it raises nothing)
  const away = mouse(true); away.armed = true; away.down(0); away.armed = false; assert.equal(away.a.click(), false);
});

test('the map or the menu opens right after a gun is pulled: the mouse that the browser gives a moment later is let go at once (issue 469)', () => {
  const doc = Object.assign(new EventTarget(), { pointerLockElement: null, exitPointerLock() { doc.pointerLockElement = null; doc.dispatchEvent(new Event('pointerlockchange')); } });
  let asked = 0; const canvas = { ownerDocument: doc, requestPointerLock() { asked++; } }, give = () => { doc.pointerLockElement = canvas; doc.dispatchEvent(new Event('pointerlockchange')); };
  const aim = createAim(canvas, { armed: () => true, playing: () => true });
  aim.hold(); assert.equal(asked, 1); aim.free(); give(); assert.equal(aim.locked(), false, 'the map has the mouse');
  aim.hold(); give(); assert.equal(aim.locked(), true, 'back in the game the gun has it again'); aim.free(); assert.equal(aim.locked(), false);
  aim.hold(); give(); assert.equal(aim.locked(), true); aim.dispose(); assert.equal(aim.locked(), false);
});

test('a browser that misses the request to let go when the map opens: every frame without play asks again, and play never loses the mouse', () => {
  let ignore = 1;
  const doc = Object.assign(new EventTarget(), { pointerLockElement: null, exitPointerLock() { if (ignore-- > 0) return; doc.pointerLockElement = null; doc.dispatchEvent(new Event('pointerlockchange')); } });
  const canvas = { ownerDocument: doc, requestPointerLock() { doc.pointerLockElement = canvas; doc.dispatchEvent(new Event('pointerlockchange')); } };
  let playing = true; const aim = createAim(canvas, { armed: () => true, playing: () => playing });
  aim.hold(); assert.equal(aim.locked(), true, 'a gun out in play holds the mouse');
  for (let i = 0; i < 5; i++) aim.settle(); assert.equal(aim.locked(), true, 'in play the frames leave it held');
  playing = false; aim.settle(); assert.equal(aim.locked(), true, 'the first request to let go was missed');
  aim.settle(); assert.equal(aim.locked(), false, 'the next frame on the map lets go');
  aim.dispose();
});
