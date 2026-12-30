// The reset prompt (reset-hint.mjs): when it shows and when it goes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RESET_HINT, createResetHint, readResetHint, resetHintText, stepResetHint, writeResetHint } from './reset-hint.mjs';
import { createResetHintView } from './reset-hint-view.js';

const DT = 1 / 60;
const store = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), m }; };
/** A driver: `seconds` of ticks; each tick `at(t, car)` gives { speed, throttle, tumble, race, ... }. The car moves along +x at its speed. */
function drive(h, seconds, at, car = { x: 0, z: 0, speed: 0, lateral: 0, grounded: true }) {
  const log = [];
  for (let t = 0; t < seconds - 1e-9; t += DT) {
    const s = at(t, car) ?? {};
    car = { ...car, speed: s.speed ?? car.speed, ...(s.car ?? {}) };
    car = { ...car, x: car.x + car.speed * DT };
    const r = stepResetHint(h, { car, throttle: 0, driving: true, dt: DT, ...s, car });
    h = r.hint;
    log.push({ t, ...r });
  }
  return { h, car, log, last: log.at(-1) };
}
const firstShown = (log) => log.find((r) => r.show)?.t ?? null;

test('a big crash never shows the prompt: a hit is not a reason to reset', () => {
  // 20 m/s, a wall or a car at 1 s stops the car in 0.1 s, it waits, then drives off at 2.5 s.
  assert.equal(RESET_HINT.crashPrompt, false);
  const { log } = drive(createResetHint(), 5, (t) => ({
    speed: t < 1 ? 20 : t < 1.1 ? 20 - (t - 1) * 200 : t < 2.5 ? 0 : Math.min(10, (t - 2.5) * 5),
    throttle: t >= 2.5 ? 1 : 0 }));
  assert.equal(firstShown(log), null);
});

test('small hits never show it: a smaller drop, or a car that rolls on', () => {
  // A 6 m/s knock at 15 m/s; a 12 m/s drop that leaves the car at 8 m/s; hard braking 25 to 0.
  for (const at of [
    (t) => ({ speed: t < 1 ? 15 : 9, throttle: 1 }),
    (t) => ({ speed: t < 1 ? 20 : 8, throttle: 1 }),
    (t) => ({ speed: Math.max(0, 25 - 17 * t), throttle: 0 }),
  ]) assert.equal(firstShown(drive(createResetHint(), 4, at).log), null);
});

test('a flip the game will put back shows it with the count, and the reset hides it', () => {
  const tumble = (t) => ({ flipped: t > .6, settled: t > 1.2, still: Math.max(0, t - 1.2), t, reset: false });
  const { log } = drive(createResetHint(), 4, (t) => (t < .5 ? { speed: 25 }
    : t < 3.5 ? { speed: 0, tumble: tumble(t - .5), resetIn: t - .5 > 1.2 ? Math.max(0, 2 - (t - 1.7)) : null }
      : { speed: 0, car: { x: 500 } }));
  assert.ok(log.filter((r) => r.t < 1.6).every((r) => !r.show), 'nothing while it rolls');
  assert.ok(Math.abs(firstShown(log) - 1.7) < .05, 'when the put-back starts to count: ' + firstShown(log));
  const counting = log.filter((r) => r.t > 1.8 && r.t < 3.4).map((r) => r.countdown);
  assert.ok(counting.every((c, i) => c !== null && (i === 0 || c <= counting[i - 1])), 'counts down');
  assert.equal(resetHintText('flip', { countdown: 1.43 }).detail, 'Flipped · auto reset in 1.4 s');
  const after = log.filter((r) => r.t >= 3.5);
  assert.ok(after.every((r) => !r.show), 'gone once the game puts the car back (it moves in one tick)');
});

test('a roll that rights itself never shows it; a car still on its roof after 2.5 s does', () => {
  const quick = drive(createResetHint(), 4, (t) => (t < 1.4 ? { speed: 5, tumble: { flipped: t > .3, settled: t > .6, t, still: 0 } }
    : { speed: 12, throttle: 1 }));
  assert.equal(firstShown(quick.log), null);
  const long = drive(createResetHint(), 4, (t) => ({ speed: 0, tumble: { flipped: true, settled: true, t, still: t } }));
  assert.ok(Math.abs(firstShown(long.log) - RESET_HINT.flipAfter) < .05);
  assert.equal(long.last.reason, 'flip');
});

test('stuck: throttle held with no progress for 2 s shows it; moving on hides it', () => {
  // Pinned on a kerb or a wall: throttle on, under 0.2 m/s; then a nudge frees it at 4 s.
  const { log } = drive(createResetHint(), 6.5, (t) => ({ speed: t < 4 ? 0.1 : 6, throttle: 1 }));
  const on = firstShown(log);
  assert.ok(on > 1.9 && on < 2.2, `shows after about 2 s (${on})`);
  assert.equal(log.find((r) => r.show).reason, 'stuck');
  assert.equal(log.at(-1).show, false, 'gone once it drives on');
  // Boxed in: to and fro between two cars, never 4 m away. (owner, 2026-12-24: "it's hard to get back on track")
  const boxed = drive(createResetHint(), 9, (t) => ({ speed: Math.floor(t) % 2 ? -1.8 : 1.8, throttle: Math.floor(t) % 2 ? -1 : 1 }));
  assert.ok(firstShown(boxed.log) > 5 && firstShown(boxed.log) < 7, 'boxed in: ' + firstShown(boxed.log));
  // No throttle: a parked car is never stuck.
  assert.equal(firstShown(drive(createResetHint(), 6, () => ({ speed: 0, throttle: 0 })).log), null);
  // Throttle held while the race holds the brakes (the grid, the count): never stuck.
  assert.equal(firstShown(drive(createResetHint(), 6, () => ({ speed: 0, throttle: 1, held: true })).log), null);
  // Creeping forward slowly (a jam) is progress: not stuck.
  assert.equal(firstShown(drive(createResetHint(), 8, () => ({ speed: 0.8, throttle: 1 })).log), null);
});

test('a stuck prompt goes after 4 s with no throttle (no nag on a parked car)', () => {
  const { log } = drive(createResetHint(), 10, (t) => ({ speed: 0, throttle: t < 4 ? 1 : 0 }));
  assert.ok(log.find((r) => r.t > 3.5 && r.t < 4).show);
  const off = log.find((r) => r.t > 4 && !r.show).t;
  assert.ok(off > 7.9 && off < 8.2, `goes 4 s after the pedal lifts (${off})`);
});

test('boxed in, then parked: the prompt goes after 4 s with no pedal and stays away', () => {
  // To and fro at the curb beside a rider, then the car stands while the rider gets in (a robot's evening, 2026-12-25).
  const { log } = drive(createResetHint(), 20, (t) => (t < 9 ? { speed: Math.floor(t) % 2 ? -1.8 : 1.8, throttle: Math.floor(t) % 2 ? -1 : 1 } : { speed: 0, throttle: 0 }));
  assert.ok(log.find((r) => r.t > 8 && r.t < 9).show, 'boxed in');
  const off = log.find((r) => r.t > 9 && !r.show).t;
  assert.ok(off > 12.8 && off < 13.2, `goes 4 s after the pedal lifts (${off})`);
  assert.ok(log.filter((r) => r.t > off).every((r) => !r.show), 'stays away');
});

test('race help: off the course and stuck show the race words; the prompt goes with the help', () => {
  const { log } = drive(createResetHint(), 4, (t) => ({ speed: 12, throttle: 1, race: t > 1 && t < 3 ? 'off' : null }));
  assert.equal(log.find((r) => r.show).reason, 'off');
  assert.ok(log.filter((r) => r.t > 3.05).every((r) => !r.show));
  const words = resetHintText('off', { racing: true });
  assert.equal(words.title, 'Press R to rejoin the race');
  assert.equal(words.detail, 'Off the course');
  assert.equal(drive(createResetHint(), 1, () => ({ speed: 0, race: 'stuck' })).last.reason, 'stuck');
});

test('nothing shows while the player is not driving (walking, menu, intro)', () => {
  const r = stepResetHint(createResetHint(), { car: { x: 0, z: 0, speed: 0 }, tumble: { flipped: true }, driving: false, dt: DT });
  assert.equal(r.show, false);
});

test('the tip rides on the first 3 prompts in this browser, then never', () => {
  const s = store();
  let saved = readResetHint(s), tips = [];
  for (let i = 0; i < 5; i++) {
    let h = createResetHint(saved);
    const { log } = drive(h, 1.5, (t) => ({ speed: 0, tumble: t < 1 ? { flipped: true, settled: true, t, still: t } : null, resetIn: 1 }));
    tips.push(log[0].tip);
    for (const r of log) if (r.save) { writeResetHint(s, r.save); saved = r.save; }
    saved = readResetHint(s);
  }
  assert.deepEqual(tips, [true, true, true, false, false]);
  assert.equal(readResetHint(s).shown, RESET_HINT.times);
  assert.deepEqual(readResetHint({ getItem: () => '{bad' }), { shown: 0 });
});

test('the words per device: R, the d-pad on a gamepad, a Reset button on a touch screen', () => {
  assert.equal(resetHintText('crash', { device: 'keys' }).title, 'Press R to reset');
  assert.equal(resetHintText('crash', { device: 'pad' }).title, 'Press D-pad ↑ to reset');
  assert.equal(resetHintText('stuck', { device: 'touch' }).title, 'Tap Reset to reset');
  assert.match(resetHintText('stuck', { device: 'keys' }).tip, /^Tip: R puts the car back upright on the nearest road/);
  assert.match(resetHintText('off', { device: 'keys', racing: true }).tip, /on the course, rolling/);
  assert.equal(resetHintText(null), null);
});

test('the gamepad reset is d-pad up, which nothing else reads while driving; R stays the reset key', () => {
  const here = new URL('../', import.meta.url);
  const main = readFileSync(new URL('main.js', here), 'utf8');
  assert.match(main, /if \(k === 'r'\) recover\(\);/);
  assert.equal(RESET_HINT.padButton, 12);
  // (d-pad up is read only by the menu's own pad code, while the menu is open)
  assert.equal((main.match(/edge\(12\)/g) ?? []).length, 1);
  assert.doesNotMatch(main, /buttons\[12\]/);
  for (const f of ['camera-input.js', 'race/start-hint-view.js']) assert.doesNotMatch(readFileSync(new URL(f, here), 'utf8'), /buttons\[12\]/);
});

test('the view: one element, the pad edge resets once, nothing when not driving or in the menu', () => {
  const pressed = { v: false };
  const env = { navigator: { getGamepads: () => [{ connected: true, buttons: Array.from({ length: 16 }, (_, i) => ({ get pressed() { return i === 12 && pressed.v; } })) }] } };
  let resets = 0;
  const view = createResetHintView({ parent: null, env, onReset: () => resets++ });
  const tick = (s) => view.update({ car: { x: 0, z: 0, speed: 0 }, driving: true, dt: DT, ...s });
  tick({});
  pressed.v = true; tick({}); tick({}); pressed.v = false; tick({});
  assert.equal(resets, 1, 'one press, one reset');
  pressed.v = true; tick({ menuOpen: true }); pressed.v = false; tick({});
  pressed.v = true; tick({ driving: false }); pressed.v = false; tick({});
  assert.equal(resets, 1, 'not with the menu open, and not while nobody drives (the first screen, a ride along)');
  pressed.v = true; tick({ kinds: true }); pressed.v = false; tick({});
  assert.equal(resets, 1, 'with the ray gun out the press changes the shot');
  pressed.v = true; tick({ driving: false, onFoot: true }); pressed.v = false; tick({ driving: false, onFoot: true });
  assert.equal(resets, 2, 'on foot it puts the player back at the wheel, as key R does (issue 518)');
  pressed.v = true; tick({ driving: false, onFoot: true, menuOpen: true }); pressed.v = false; tick({ driving: false, onFoot: true });
  assert.equal(resets, 2, 'on foot, but not with the menu open');
  pressed.v = true; tick({ gears: true }); pressed.v = false; tick({});
  assert.equal(resets, 2, 'a riding trainer has the button for its gears');
  // (nobody pedals on foot, and the trainer reads no D-pad there: main.js says so, and the press brings the car back)
  const main = readFileSync(new URL('../main.js', import.meta.url), 'utf8');
  assert.match(main, /resetHint\.update\(\{.*gears: trainer\.dpad\(\) && !walking\.player && /);
  // (under the city map, too: its "Where to?" list moves with the same press. pageUp: the Menu, the map and the Career page)
  // (and so does the mark on the shift's total, a run's results and the day's sheet. padInMenu: a card has the controller. While the reset
  // prompt shows, the press is the reset, as it says)
  assert.match(main, /resetHint\.update\(\{.*menuOpen: pageUp\(\) \|\| race\.listOpen\(\) \|\| \(padInMenu && !resetHint\.shown\), /);
  assert.match(main, /const pageUp = \(\) => !\$\('options'\)\.hidden \|\| .*career-panel-open.* \|\| .*mapOpen/);
  assert.equal(view.info().device, 'pad');
  tick({ tumble: { flipped: true, settled: true, t: 1, still: 1 }, resetIn: 1 });
  assert.equal(view.info().shown, true);
  assert.equal(view.info().text.title, 'Press D-pad ↑ to reset');
  assert.equal(view.shown, true);
  pressed.v = true; tick({ kinds: true, tumble: { flipped: true, settled: true, t: 1, still: 1 }, resetIn: 1 }); pressed.v = false;
  assert.equal(resets, 3, 'the screen asks for the button: it puts the car back, with a gun out too');
});
