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
