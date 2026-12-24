import test from 'node:test';
import assert from 'node:assert/strict';
import { createHeldNotes, createQuiet, isQuiet, LINGER_S, MOST_HELD, QUIET_CLASSES, RUNS_QUIET } from './quiet.mjs';
import { loopState } from './state.mjs';

const classes = (...on) => ({ contains: (c) => on.includes(c) });

test('the ten-minute loop\'s clean screen and its results card are quiet; other classes are not', () => {
  assert.deepEqual([...QUIET_CLASSES], ['loop-hud', 'sticky-run-card']);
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

test('the notes made in the quiet come back as one: the most important, and how many more', () => {
  const held = createHeldNotes();
  assert.equal(held.take(), null);
  assert.equal(held.add({ title: '3 new streets', priority: 0 }), null, 'a routine note is dropped');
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
