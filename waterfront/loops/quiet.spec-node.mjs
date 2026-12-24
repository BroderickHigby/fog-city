import test from 'node:test';
import assert from 'node:assert/strict';
import { CALM_CLASSES, createHeldNotes, createQuiet, isCalm, isQuiet, LINGER_S, MOST_HELD, QUIET_CLASSES, RUNS_QUIET, runsNow } from './quiet.mjs';
import { loopState } from './state.mjs';

const classes = (...on) => ({ contains: (c) => on.includes(c) });

test('the ten-minute loop\'s clean screen, its results card and the note of one that ended early are quiet; other classes are not', () => {
  assert.deepEqual([...QUIET_CLASSES], ['loop-hud', 'sticky-run-card', 'loop-again']);
  assert.equal(isQuiet(classes('loop-again', 'sticky-shift')), true);
  assert.equal(isQuiet(classes('loop-hud')), true);
  assert.equal(isQuiet(classes('sticky-run-card')), true);
  assert.equal(isQuiet(classes('sticky-shift', 'daily-on', 'album-photo')), false);
  assert.equal(isQuiet(null), false, 'no body yet: not quiet');
});

test('the quiet lasts a second after the classes go, so "Race again" on the card opens no gap', () => {
  const quiet = createQuiet();
  assert.equal(quiet(classes(), 0.016), false);
  assert.equal(quiet(classes('sticky-run-card'), 0.016), true);
  assert.equal(quiet(classes(), 0.016), true, 'the card closed, the clean screen is a frame away');
  assert.equal(quiet(classes('loop-hud'), 0.016), true);
  assert.equal(quiet(classes(), LINGER_S / 2), true);
  assert.equal(quiet(classes(), LINGER_S / 2), false, 'then the loops may speak again');
  assert.equal(quiet(classes(), 0.016), false);
});

test('in the quiet nothing is free to start and the HUD holds; driving still counts streets', () => {
  const g = { mode: 'driver', car: {}, fare: null, menuOpen: false };
  const s = loopState(g, { quiet: true });
  assert.equal(s.quiet, true);
  assert.equal(s.free, false);
  assert.equal(s.roam, false);
  assert.equal(s.hold, true);
  assert.equal(s.driving, true);
  assert.equal(loopState(g).quiet, false);
  assert.ok(RUNS_QUIET.includes('streets') && RUNS_QUIET.includes('sounds'));
  assert.ok(!RUNS_QUIET.includes('requests') && !RUNS_QUIET.includes('regulars') && !RUNS_QUIET.includes('gigs') && !RUNS_QUIET.includes('happenings'));
});

test('an ordinary fare or shift is calm, not quiet: the loops go on and only the HUD and the notes hold back', () => {
  assert.deepEqual([...CALM_CLASSES], ['drive-hud', 'sticky-shift-card']);
  assert.equal(isCalm(classes('drive-hud')), true);
  assert.equal(isCalm(classes('sticky-shift-card')), true, 'the shift\'s result card has the screen');
  assert.equal(isCalm(classes('sticky-shift', 'loop-hud')), false);
  assert.equal(isQuiet(classes('drive-hud')), false);
  const calm = createQuiet({ is: isCalm });
  assert.equal(calm(classes('drive-hud'), 0.016), true);
  assert.equal(calm(classes(), LINGER_S / 2), true, 'the drop-off: the receipt comes first');
  assert.equal(calm(classes(), LINGER_S / 2), false);
  const g = { mode: 'driver', car: {}, fare: { phase: 'pickup', tripId: 't1' }, menuOpen: false };
  const plain = loopState(g), s = loopState(g, { calm: true });
  assert.deepEqual({ ...s, calm: false }, plain, 'nothing else of the state changes');
  assert.equal(s.roam, true);
  assert.equal(s.hold, false);
  assert.equal(loopState(g, { calm: true, quiet: true }).calm, false, 'the quiet of the ten-minute loop goes first');
  assert.equal(loopState({ ...g, riding: 'tram' }, { calm: true }).calm, false, 'at the grip of the cable car its card is the game');
});

test('the notes made in the quiet come back as one: the most important, and how many more', () => {
  const held = createHeldNotes();
  assert.equal(held.take(), null);
  assert.equal(held.add({ title: '3 new streets', priority: 0 }), null, 'a routine note is dropped');
  assert.equal(held.add({ title: 'Over 15 mph', priority: 1, moment: true }), null, 'so is one that was only good at its moment');
  held.add({ title: 'Gig done', line: '+$20', priority: 1 });
  held.add({ title: 'New rank: Night Owl', line: 'Horn unlocked', priority: 2 });
  held.add({ title: 'Podium', priority: 1 });
  const one = held.take();
  assert.equal(one.title, 'New rank: Night Owl');
  assert.equal(one.line, '+2 more in Career');
  assert.equal(held.size(), 0);
  // (a loop can earn two ranks: the last one is where the driver stands)
  held.add({ title: 'New rank 3', priority: 2 });
  held.add({ title: 'Podium', priority: 1 });
  held.add({ title: 'New rank 4', priority: 2 });
  assert.equal(held.take().title, 'New rank 4');
  held.add({ title: 'Podium', line: 'A top three finish' });
  assert.deepEqual(held.take(), { title: 'Podium', line: 'A top three finish' }, 'one note stays as it was');
  for (let i = 0; i < MOST_HELD + 5; i++) held.add({ title: 'n' + i });
  assert.equal(held.size(), MOST_HELD);
  assert.equal(held.take().line, '+' + (MOST_HELD - 1) + ' more in Career');
});

test('as the quiet starts each module runs once more, to take down what it offers; then only those that count run', () => {
  assert.equal(runsNow('happenings', false), true);
  assert.equal(runsNow('happenings', true, true), true, 'its last frame was outside the quiet');
  assert.equal(runsNow('happenings', true, false), false);
  assert.equal(runsNow('viewers', true), false, 'a module that never ran waits for the end of the quiet');
  for (const id of RUNS_QUIET) assert.equal(runsNow(id, true, false), true, id);
});
