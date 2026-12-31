// A race with the other drivers of a room (multiplayer/) has the car as the game's own race has it. Two drivers who meet are put into one by
// themselves (multiplayer/near-race.mjs), and the loops and the challenges at their markers knew nothing of it: their columns stood under the
// race's table, and a car that stood on the grid beside a marker was offered its challenge.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { driveFront } from '../menu-layers/model.mjs';
import { onlineRace } from '../multiplayer/online-store.mjs';
import { loopState } from './state.mjs';

/** The game's own words for "a race has the car", from the text of `file`. */
function asks(file, from, to, names = ['race', 'onlineRace']) {
  const text = readFileSync(new URL(file, import.meta.url), 'utf8'), a = text.indexOf(from), b = text.indexOf(to, a);
  assert.ok(a > 0 && b > a, `${file}: ${from}`);
  return new Function(...names, `return ${text.slice(a + from.length, b)};`);
}

test('in a race with other online drivers the loops and the challenges at their markers wait, as in every race', () => {
  const loops = asks('./index.js', 'racing: ', ', run: runNow()'), markers = asks('../playground/index.js', 'const raceBusy = () => ', ';'), had = globalThis.__fogMultiplayer;
  try {
    for (const [online, own] of [[true, false], [false, true], [false, false]]) {
      globalThis.__fogMultiplayer = { racing: () => online };
      const on = online || own, race = { locked: () => own };
      assert.equal(markers(race, onlineRace), on, 'the markers');
      const s = loopState({ mode: 'driver', car: {} }, { racing: loops(race, onlineRace) });
      assert.deepEqual([s.racing, s.hold, s.free, s.loose], [on, on, !on, !on], 'the loops');
    }
    globalThis.__fogMultiplayer = undefined;
    assert.equal(onlineRace(), false, 'a page without a room');
  } finally { globalThis.__fogMultiplayer = had; }
});

test('nor does the screen name a next chapter or a free race there, and the pause menu opens on "Leave race"', () => {
  const chapter = asks('../sticky/index.js', 'function nextThing(g, info) {\n    if (', ') return null;', ['info', 'g', 'card', 'onlineRace']);
  const freeRace = asks('../sticky/index.js', '=== openingRace.id;\n    raceBtn.hidden = ', ';\n    runFrame(', ['opening', 'g', 'riderUsingCab', 'info', 'card', 'shift', 'mission', 'onlineRace']);
  const front = asks('../menu-layers/index.js', 'const racing = ', ';', ['$', 'onlineRace']);
  const buttons = ['menu-story', 'menu-race', 'where-to', 'fare', 'progress-garage'].map((id) => ({ id, shown: true, disabled: false }));
  for (const [online, phase] of [[true, 'idle'], [false, 'racing'], [false, 'idle']]) {
    const on = online || phase !== 'idle', g = { mode: 'driver', walking: null, target: null, rider: null }, room = () => online;
    assert.equal(Boolean(chapter({ phase }, g, null, room)), on, 'the line "Next: ..."');
    assert.equal(freeRace({ wanted: true, grid: {}, raced: false }, g, new Set(), { phase }, null, { on: false }, false, room), on, 'the button "Free race"');
    const first = driveFront(buttons, { racing: front(() => ({ hidden: phase === 'idle' }), room) }).front;
    assert.deepEqual(first, on ? ['fare', 'where-to'] : ['menu-race', 'menu-story', 'where-to', 'progress-garage', 'fare']);
  }
});
