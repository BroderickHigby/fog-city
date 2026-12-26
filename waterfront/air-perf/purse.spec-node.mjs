// All loading work of a drive shares the time that a frame has left (ready.js createPurse).
import test from 'node:test';
import assert from 'node:assert/strict';
import { DEBT_FRAMES, DISPLAY_MS, LEAST_MS, MOST_MS, STRETCH_BASE_MS, createPurse } from './ready.js';

/** What the game asks for in play, in the order of a frame (kind, its own time in ms). */
const ALL = [['pictures', 4], ['far cells', 3], ['streets', 3], ['street detail', 2], ['programs', 3], ['the city', 4], ['models', 8]];

/** A display of 60 pictures a second, a game whose frame takes own(i) ms, and loading work without an end in steps of `piece` ms. */
function drive({ own, asks = ALL, seconds = 6, stretch = 1, piece = () => 0.5, shared = true }) {
  const purse = createPurse(), waits = {}, did = {}, intervals = [];
  let longestWait = 0, time = 0, work = 0, ownMs = 0;
  purse.reset();
  for (let i = 0; time < seconds * 1000; i++) {
    if (i) purse.frame(ownMs, intervals.at(-1), stretch);
    ownMs = own(i);
    let spent = 0;
    for (const [kind, ms] of asks) {
      const may = shared ? purse.take(kind, ms * stretch) : ms * stretch;
      if (!(may > 0)) { waits[kind] = (waits[kind] ?? 0) + 1; longestWait = Math.max(longestWait, waits[kind]); continue; }
      waits[kind] = 0;
      let t = 0;
      do t += piece(kind); while (t < may);
      purse.spend(t); spent += t; did[kind] = (did[kind] ?? 0) + t;
    }
    intervals.push(Math.ceil((ownMs + spent) / DISPLAY_MS - 1e-9) * DISPLAY_MS);
    time += intervals.at(-1); work += spent;
  }
  return { fps: intervals.length / (time / 1000), share: work / time, did, longestWait, intervals, info: purse.info() };
}

test('a computer that draws 60 pictures a second keeps them while the city loads', () => {
  for (const ms of [5, 8, 10]) {
    const before = drive({ own: () => ms, shared: false }), now = drive({ own: () => ms });
    assert.ok(before.fps < 31, `each with a time of its own: ${before.fps}`);
    assert.ok(now.fps > 57, `${ms} ms: ${now.fps} pictures a second`);
    assert.ok(now.share > 0.18, `${ms} ms: ${now.share} of the time goes into loading`);
  }
});

test('where a sixtieth of a second is too short with or without the work, the work fills the picture after it', () => {
  const now = drive({ own: () => 14 });
  assert.ok(now.fps > 28 && now.fps < 32, String(now.fps));
  assert.ok(now.share > 0.3, String(now.share));
  assert.equal(now.info.pictures, 2);
});

test('everybody gets a turn, and what the player drives through next waits less', () => {
  for (const ms of [8, 10, 14, 20, 40]) {
    const { did, longestWait } = drive({ own: () => ms });
    for (const [kind] of ALL) assert.ok(did[kind] > 10, `${ms} ms: ${kind} ${did[kind]}`);
    assert.ok(longestWait <= 14, `${ms} ms: ${longestWait} frames`);
    assert.ok(did.streets >= did['the city'] * 0.7 && did.programs >= did['the city'] * 0.25, `${ms} ms: ${JSON.stringify(did)}`);
  }
});

test('a long piece is paid back by the next frames, but never by more than a few', () => {
  const purse = createPurse();
  purse.reset();
  for (let i = 0; i < 30; i++) purse.frame(8, DISPLAY_MS);
  const { room } = purse.info();
  assert.ok(room > 6 && room <= MOST_MS, String(room));
  assert.ok(purse.take('models', 8) > 0);
  purse.spend(200);
  let frames = 0;
  while (!(purse.take('models', 8) > 0)) { purse.frame(8, frames ? DISPLAY_MS : 13 * DISPLAY_MS); assert.ok(++frames < 20); }
  assert.ok(frames >= 2 && frames <= DEBT_FRAMES + 2, `${frames} frames`);
});

test('time that nobody needs is not kept for anybody', () => {
  const purse = createPurse();
  purse.reset();
  for (let i = 0; i < 30; i++) purse.frame(8, DISPLAY_MS);
  purse.take('streets', 100); purse.spend(purse.info().left); // (all of this frame)
  assert.equal(purse.take('the city', 4), 0);
  purse.frame(8, DISPLAY_MS);
  const { room } = purse.info();
  assert.ok(purse.take('streets', 100) <= room / 2 + 1e-9, 'half is kept for who waits');
  assert.ok(purse.take('the city', 100) > room / 2, 'who waited may have all of it');
  // who waited and has nothing to do any more does not ask again
  purse.spend(purse.info().left);
  assert.equal(purse.take('far cells', 4), 0);
  purse.frame(8, DISPLAY_MS); purse.frame(8, DISPLAY_MS);
  assert.equal(purse.take('streets', 100), purse.info().room);
});

test('three long frames change nothing', () => {
  const calm = drive({ own: () => 8 }), uneven = drive({ own: (i) => (i % 9 === 0 ? 30 : 8) });
  assert.equal(uneven.info.pictures, 1);
  assert.ok(Math.abs(uneven.info.own - calm.info.own) < 1e-9);
});

test('a slow computer still gives a good part of its time to the city, the more the slower it is', () => {
  let before = 0;
  for (const ms of [45, 66, 110, 200]) {
    const slow = drive({ own: () => ms, stretch: ms / STRETCH_BASE_MS, seconds: 30 }), old = drive({ own: () => ms, stretch: ms / STRETCH_BASE_MS, seconds: 30, shared: false });
    assert.ok(slow.share > before && slow.share > 0.15 && slow.share < 0.4, `${ms} ms: ${slow.share}`);
    if (ms > 100) assert.ok(slow.share > old.share * 0.65, `${ms} ms: ${slow.share} of the time, before ${old.share}`);
    assert.ok(slow.fps > old.fps * 1.1, `${ms} ms: ${slow.fps} pictures a second, before ${old.fps}`);
    before = slow.share;
  }
});

test('a frame that is late all the same loads less for a while', () => {
  const purse = createPurse();
  purse.reset();
  for (let i = 0; i < 40; i++) purse.frame(8, DISPLAY_MS);
  const { room } = purse.info();
  for (let i = 0; i < 6; i++) { purse.spend(3); purse.frame(8, 2 * DISPLAY_MS); }
  assert.ok(purse.info().room < room * 0.75 && purse.info().room >= LEAST_MS, String(purse.info().room));
  for (let i = 0; i < 80; i++) { purse.spend(3); purse.frame(8, DISPLAY_MS); }
  assert.ok(Math.abs(purse.info().room - room) < 1e-9);
});
