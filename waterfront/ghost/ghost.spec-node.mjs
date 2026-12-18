// node --test waterfront/ghost/ghost.spec-node.mjs
// Ghost races: the packed run, the recorder, the runs kept on this device, and a whole race
// through the controller with a stand-in race clock, view and board.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { GHOST, decodeGhost, encodeGhost, ghostGap, ghostPoseAt } from './codec.mjs';
import { createGhostRace } from './race.mjs';
import { GHOST_KEY, HZ, createGhostRecorder, createGhostShelf } from './run.mjs';
import { OPENING_RECORD } from '../sticky/board.mjs';

const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
/** A car going north at `v` m/s from x: at second t it is at z = -v t. */
const carAt = (t, v = 20, x = 5) => ({ x, z: -v * t, y: 3 + t / 10, heading: 0 });
const drive = (seconds, v = 20, x = 5) => Array.from({ length: Math.round(seconds * GHOST.rate) + 1 }, (_, i) => carAt(i / GHOST.rate, v, x));

describe('the packed run', () => {
  test('a run comes back within a centimetre', () => {
    const samples = Array.from({ length: 300 }, (_, i) => ({ x: 1200 + Math.sin(i / 20) * 80, z: -3400 + i * 2.7, y: 40 + Math.cos(i / 30) * 12, heading: (i / 37) % (2 * Math.PI) }));
    const text = encodeGhost(samples);
    assert.match(text, /^[A-Za-z0-9_-]+$/);
    assert.equal(Buffer.from(text, 'base64url').length, GHOST.header + 300 * GHOST.sample);
    const g = decodeGhost(text);
    assert.equal(g.count, 300);
    assert.equal(g.seconds, 29.9);
    for (let i = 0; i < 300; i++) {
      assert.ok(Math.abs(g.x[i] - samples[i].x) <= .0051 && Math.abs(g.z[i] - samples[i].z) <= .0051, 'place ' + i);
      assert.ok(Math.abs(g.y[i] - samples[i].y) <= .0051 && Math.abs(g.heading[i] - samples[i].heading) < 2e-4, 'height and heading ' + i);
    }
  });

  test('a step too long for 16 bits catches up, it does not drift', () => {
    const samples = [{ x: 0, z: 0, y: 0, heading: 0 }, { x: 900, z: 0, y: 0, heading: 0 }, { x: 901, z: 0, y: 0, heading: 0 }, { x: 902, z: 0, y: 0, heading: 0 }, { x: 903, z: 0, y: 0, heading: 0 }];
    const g = decodeGhost(encodeGhost(samples));
    assert.ok(Math.abs(g.x[1] - 327.67) < .01);
    assert.ok(Math.abs(g.x[4] - 903) < .01);
  });

  test('what is not a run decodes to null', () => {
    const good = encodeGhost(drive(5));
    for (const bad of [null, 42, '', 'a b', 'AAAA', good.slice(0, -4), 'X' + good.slice(1)]) assert.equal(decodeGhost(bad), null, String(bad));
    assert.equal(encodeGhost([]), null);
    assert.equal(encodeGhost(Array.from({ length: GHOST.maxSamples + 1 }, () => carAt(0))), null);
  });

  test('the ghost is blended between samples, waits before the start and is done at the end', () => {
    const g = decodeGhost(encodeGhost(drive(10)));
    const p = ghostPoseAt(g, 4.25);
    assert.ok(Math.abs(p.z - -85) < .02 && Math.abs(p.x - 5) < .01);
    assert.equal(p.done, false);
    assert.ok(p.pitch > 0 && p.pitch < .02); // (the road climbs 0.1 m a second)
    assert.ok(Math.abs(ghostPoseAt(g, -3).z) < .01);
    const end = ghostPoseAt(g, 99);
    assert.ok(Math.abs(end.z - -200) < .02);
    assert.equal(end.done, true);
  });

  test('over a reset the ghost jumps, and its heading turns the short way', () => {
    const g = decodeGhost(encodeGhost([{ x: 0, z: 0, y: 0, heading: 6.2 }, { x: 100, z: 0, y: 0, heading: .1 }]));
    assert.equal(ghostPoseAt(g, .04).x, 0);
    assert.equal(ghostPoseAt(g, .06).x, 100);
    const h = ghostPoseAt(g, .05).heading;
    assert.ok(h > 6.2 && h < 6.2 + .2);
  });

  test('the gap is the time since the ghost was at the player\'s place', () => {
    const g = decodeGhost(encodeGhost(drive(30, 20)));
    const cursor = { i: 0 };
    // (the player is 1 s slower to the 100 m mark: the ghost was there at 5 s)
    assert.ok(Math.abs(ghostGap(g, cursor, 5, -100, 6) - 1) < .02);
    assert.ok(Math.abs(ghostGap(g, cursor, 5, -203, 9.5) - -.65) < .02); // (now ahead)
    assert.equal(ghostGap(g, cursor, 400, -203, 9.5), null); // (off its line)
  });
});

describe('recording and keeping', () => {
  test('the recorder takes a sample every sixth tick and ends on the line', () => {
    const r = createGhostRecorder();
    for (let tick = 0; tick <= 12.34 * HZ; tick++) r.tick(tick, carAt(tick / HZ));
    const g = decodeGhost(r.finish(12_340));
    assert.equal(g.count, 124); // (0.0 to 12.3 s: the last sample before the line, the car crossed before the next)
    assert.ok(Math.abs(g.z[123] - -246) < .02);
    const onTheSample = createGhostRecorder();
    for (let tick = 0; tick <= 12.5 * HZ; tick++) onTheSample.tick(tick, carAt(tick / HZ));
    assert.equal(decodeGhost(onTheSample.finish(12_340)).count, 125); // (recorded on past the line: cut at the first sample after it)
  });

  test('a recording that began late or lost a sample gives no run', () => {
    const late = createGhostRecorder();
    for (let tick = 60; tick <= 600; tick++) late.tick(tick, carAt(tick / HZ));
    assert.equal(late.finish(10_000), null);
    const short = createGhostRecorder();
    for (let tick = 0; tick <= 300; tick++) short.tick(tick, carAt(tick / HZ));
    assert.equal(short.finish(10_000), null);
  });

  test('the shelf keeps the best run per course and the choice of ghost', () => {
    const storage = memory(), shelf = createGhostShelf(storage);
    assert.equal(shelf.choice, 'ahead');
    assert.equal(shelf.best('north'), null);
    assert.equal(shelf.keep('north', 80_000, 'run-a'), true);
    assert.equal(shelf.keep('north', 81_000, 'run-b'), false);
    assert.equal(shelf.keep('north', 79_000, 'run-c'), true);
    assert.equal(shelf.keep('wharf', 40_000, null), false);
    assert.deepEqual(shelf.best('north'), { ms: 79_000, data: 'run-c' });
    shelf.choice = 'leader';
    shelf.choice = 'nonsense';
    assert.equal(createGhostShelf(storage).choice, 'leader');
    storage.removeItem(GHOST_KEY); // ("Delete my data")
    assert.equal(shelf.best('north'), null);
    assert.equal(createGhostShelf(null).keep('north', 1, 'x'), false);
    storage.setItem(GHOST_KEY, '{broken');
    assert.equal(shelf.best('north'), null);
  });
});

describe('a race with a ghost', () => {
  function setup({ choice = 'ahead', board = null } = {}) {
    const clock = { phase: 'idle', raceId: 0, courseId: 'north', ticks: 0, crossed: null };
    const shelf = createGhostShelf(memory());
    shelf.choice = choice;
    const seen = { label: null, poses: [], hidden: 0, loads: 0, line: null };
    const view = { load: () => { seen.loads++; }, setLabel: (t) => { seen.label = t; }, update: (p) => { seen.poses.push({ ...p }); }, hide: () => { seen.hidden++; } };
    const line = { show: (text, tone) => { seen.line = { text, tone }; }, hide: () => { seen.line = null; } };
    const ghosts = createGhostRace({ race: { clock: () => clock }, shelf, view, line, board: () => board });
    /** One race at `v` m/s over 400 m; returns the time in ms. */
    async function race(v, each = () => {}) {
      clock.raceId++; clock.phase = 'grid'; clock.ticks = 0; clock.crossed = null;
      ghosts.tick(carAt(0, v));
      await new Promise((r) => setTimeout(r, 0)); // (the ghost is chosen in the background)
      clock.phase = 'countdown';
      ghosts.tick(carAt(0, v)); ghosts.frame(0, { x: 0, z: 0 });
      each('countdown');
      clock.phase = 'racing';
      for (let tick = 0; ; tick++) {
        clock.ticks = tick;
        const car = carAt(tick / HZ, v);
        // (as the game: the race leaves 'racing' on the tick the player crosses)
        if (car.z <= -400 && clock.crossed === null) { clock.crossed = tick / HZ; clock.phase = 'banner'; clock.ticks = 0; }
        ghosts.tick(car); ghosts.frame(.5, { x: 0, z: 0 });
        each('racing', tick);
        if (clock.crossed !== null) break;
      }
      return Math.round(clock.crossed * 1000);
    }
    return { clock, shelf, seen, ghosts, race };
  }

  test('the opening rematch races only the new direction, even with a quicker old ghost', async () => {
    const requests = [];
    const s = setup({ choice: 'leader', board: { ghost: async id => { requests.push(id); return { offline: true }; } } });
    const old = encodeGhost(drive(16, 25));
    s.shelf.keep('opening', 16_000, old);
    s.clock.courseId = 'opening';
    await s.race(20);
    assert.equal(s.seen.loads, 0);
    assert.equal(s.shelf.best(OPENING_RECORD.id).ms, 20_000);
    await s.race(20, phase => {
      if (phase === 'countdown') assert.equal(s.seen.label, 'Your best · 0:20.00');
    });
    assert.deepEqual(requests, []);
    assert.deepEqual(s.shelf.best('opening'), { ms: 16_000, data: old });
    assert.equal(s.ghosts.info().courseId, 'opening');
  });

  test('the first race has no ghost; the second races the first', async () => {
    const s = setup({ choice: 'best' });
    const first = await s.race(20);
    assert.equal(first, 20_000);
    assert.equal(s.seen.poses.length, 0);
    assert.deepEqual(s.ghosts.recorded(1)?.ms, 20_000);
    assert.equal(s.shelf.best('north').ms, 20_000);

    let mid = null;
    const second = await s.race(25, (phase, tick) => {
      if (phase === 'countdown') assert.deepEqual(s.seen.line, { text: 'Ghost: Your best 0:20.00', tone: null });
      if (tick === 8 * HZ) mid = { pose: s.seen.poses.at(-1), line: s.seen.line };
    });
    assert.equal(second, 16_000);
    assert.equal(s.seen.label, 'Your best · 0:20.00');
    assert.equal(s.seen.loads, 1);
    // (8 s in, half a tick on: the ghost at 20 m/s is at 160 m; the player at 25 m/s is 2 s up on it)
    assert.ok(Math.abs(mid.pose.z - -(8 + .5 / HZ) * 20) < .05);
    assert.deepEqual(mid.line, { text: 'Ghost −2.0 s', tone: 'ahead' });
    assert.equal(s.shelf.best('north').ms, 16_000);
    assert.equal(s.ghosts.recorded(1), null);
    assert.equal(decodeGhost(s.ghosts.recorded(2).data).count, 160); // (0.0 to 15.9 s: the last sample before the line)
  });

  test('a slower race shows the gap behind and keeps the faster run', async () => {
    const s = setup({ choice: 'best' });
    await s.race(25);
    let line = null;
    await s.race(20, (phase, tick) => { if (tick === 10 * HZ) line = s.seen.line; });
    assert.deepEqual(line, { text: 'Ghost +2.0 s', tone: 'behind' });
    assert.equal(s.shelf.best('north').ms, 16_000);
    // (the ghost was home at 16 s: it left the street)
    assert.ok(s.seen.hidden > 0);
  });

  test('the board\'s ghost is raced by name; with none, or the board away, the player\'s own', async () => {
    const asked = [];
    let answer = { ok: true, data: { ghost: { name: 'BayCruiser', ms: 18_000, data: encodeGhost(drive(18, 400 / 18)), me: false } } };
    const s = setup({ choice: 'leader', board: { ghost: async (courseId, who) => { asked.push([courseId, who]); return answer; } } });
    await s.race(20);
    assert.deepEqual(asked, [['north', 'leader']]);
    assert.equal(s.seen.label, 'BayCruiser · 0:18.00');
    assert.equal(s.ghosts.info().ghost.own, false);
    answer = { ok: true, data: { ghost: null } };
    await s.race(20);
    assert.equal(s.seen.label, 'Your best · 0:20.00');
    answer = { offline: true };
    await s.race(20);
    assert.equal(s.ghosts.info().ghost.own, true);
    answer = { ok: true, data: { ghost: { name: 'Me', ms: 20_000, data: s.shelf.best('north').data, me: true } } };
    await s.race(20);
    assert.equal(s.seen.label, 'Your best · 0:20.00');
  });

  test('"No ghost" asks nobody and shows nothing, and still records', async () => {
    const asked = [];
    const s = setup({ choice: 'off', board: { ghost: async () => { asked.push(1); return { offline: true }; } } });
    await s.race(20);
    await s.race(20);
    assert.equal(asked.length, 0);
    assert.equal(s.seen.poses.length, 0);
    assert.equal(s.shelf.best('north').ms, 20_000);
  });

  test('back in the street the ghost is gone', async () => {
    const s = setup({ choice: 'best' });
    await s.race(20);
    await s.race(20);
    s.clock.phase = 'idle';
    const hidden = s.seen.hidden;
    s.ghosts.tick(carAt(0));
    assert.equal(s.seen.hidden, hidden + 1);
    assert.equal(s.seen.line, null);
    assert.equal(s.ghosts.info(), null);
  });
});
