// Session.picture() and close(): the game is let go also when a call for a picture times out, a picture that takes too
// long does not end the run, a page that does not answer the release stops the session, and the last look at close
// takes no pictures (CodeRabbit on PR 249).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { mkdtempSync } from 'node:fs';
import { Session, StepFailed, brief, findingNote, playWindow } from './session.mjs';

/**
 * A page that runs each call on a fake `pt` (hold counts as the real one does). `fails(n)` says whether call n
 * (from 1) ends as a call that ran out of time does: the page did the work, the answer did not come.
 */
function fakePage(fails) {
  const calls = [];
  const pt = {
    held: 0, drawn: false, found: [],
    hold(on) { this.held = Math.max(0, this.held + (on ? 1 : -1)); }, drawing() { return this.drawn; }, draw(on) { this.drawn = on; }, frames: () => Promise.resolve(),
    t: 1, view() { return { ready: true, t: this.t }; }, takeFindings() { const f = this.found; this.found = []; return f; }, takeTrace: () => [], takeCovered: () => [],
  };
  let n = 0;
  return {
    calls, pt,
    evaluate(fn, arg) {
      calls.push('evaluate');
      n++;
      const was = globalThis.window;
      globalThis.window = { __pt: pt };
      try {
        const out = fn(arg);
        if (fails(n)) return Promise.resolve(out).then(() => { throw new Error('The page did not answer for 60 s'); });
        return Promise.resolve(out);
      } finally { globalThis.window = was; }
    },
    screenshot() { calls.push('screenshot'); return Promise.resolve(); },
  };
}

function session(page) {
  const s = new Session(null, { out: mkdtempSync(path.join(os.tmpdir(), 'pt-session-')), name: 't' });
  s.page = page;
  s.gone = new Promise(() => {});
  s.closed = 0;
  s.context = { close: () => { s.closed++; return Promise.resolve(); } };
  return s;
}

test('a picture whose hold times out lets the game go, and the error reaches the caller', async () => {
  const page = fakePage((n) => n === 1);
  const s = session(page);
  await assert.rejects(() => s.picture('x'), /did not answer/);
  assert.deepEqual(page.calls, ['evaluate', 'evaluate'], 'no picture, but the second call lets go');
  assert.equal(page.pt.held, 0, 'the game is no longer held');
  assert.equal(page.pt.drawn, false, 'drawing is back as it was');
  assert.equal(s.pictures.length, 0);
  assert.equal(s.stopped, null, 'the release worked: the session goes on');
});

test('a picture that takes too long is noted, and the run plays on; any other fault of a picture reaches the caller', async () => {
  const page = fakePage(() => false);
  const s = session(page);
  page.screenshot = () => Promise.reject(new Error('page.screenshot: Timeout 30000ms exceeded.\nCall log:\n  - taking page screenshot'));
  const step = await s.step('wait for green', async () => { await s.picture('grid'); return { green: true }; });
  assert.equal(step.ok, true, 'the step goes on without the picture');
  assert.equal(page.pt.held, 0, 'the game is no longer held');
  assert.equal(page.pt.drawn, false, 'drawing is back as it was');
  assert.deepEqual(s.pictures, []);
  assert.deepEqual(s.errors.map((e) => [e.kind, e.text]), [['picture', 'No picture "grid": page.screenshot: Timeout 30000ms exceeded.']]);
  page.screenshot = () => Promise.reject(new Error('page.screenshot: Target page, context or browser has been closed'));
  await assert.rejects(() => s.picture('grid'), /has been closed/);
  assert.equal(page.pt.held, 0);
});

test('two pictures asked for at one moment are taken one after the other, and the game draws nothing any more when both are done', async () => {
  // (the thumbs of a touch player look at the page beside the step, and either may find something. Two at once left the drawing on: each
  // night four or five touch races took ten times as long as they should, and ran out of their 45 minutes)
  const page = fakePage(() => false), s = session(page);
  page.screenshot = () => { page.calls.push('screenshot'); return new Promise((done) => setTimeout(done, 5)); };
  assert.deepEqual(await Promise.all([s.picture('a'), s.picture('b')]), ['t-a.jpg', 't-b.jpg']);
  assert.equal(page.pt.drawn, false, 'drawing is back as it was');
  assert.equal(page.pt.held, 0, 'the game is no longer held');
  assert.deepEqual(page.calls, ['evaluate', 'screenshot', 'evaluate', 'evaluate', 'screenshot', 'evaluate']);
  let n = 0;
  page.screenshot = () => (++n === 1 ? Promise.reject(new Error('page.screenshot: Target page, context or browser has been closed')) : Promise.resolve());
  const both = await Promise.allSettled([s.picture('c'), s.picture('d')]);
  assert.deepEqual(both.map((p) => p.status), ['rejected', 'fulfilled'], 'a fault of one is its own');
  assert.equal(page.pt.drawn, false);
});

test('--film: a picture every so many seconds of game time while the bot waits, and none without it', async () => {
  const film = async (seconds) => {
    const page = fakePage(() => false), s = session(page);
    s.o.film = seconds;
    page.pt.view = () => ({ ready: true, t: (page.pt.t += .5), car: { x: 0, z: 0, speed: 0 }, race: { phase: 'racing', s: 0 }, fare: {} });
    await s.until('ten seconds', (v) => v.t > 11, { every: 1 });
    return s.pictures;
  };
  assert.deepEqual((await film(4)).map((p) => /film-\d+-\d+s/.exec(String(p.file ?? p))?.[0]), ['film-001-2s', 'film-002-6s', 'film-003-10s']);
  assert.deepEqual(await film(undefined), []);
});

test('a picture whose release gets no answer stops the session: later calls fail at once', async () => {
  const page = fakePage((n) => n >= 2);
  const s = session(page);
  assert.equal(await s.picture('x'), 't-x.jpg', 'the picture itself was taken');
  assert.match(String(s.stopped), /still held after a picture/);
  assert.equal(s.closed, 1, 'the browser context is closed');
  const asked = page.calls.length;
  await assert.rejects(() => s.view(), (e) => e.detail?.hang === true && /still held/.test(e.message));
  assert.equal(await s.picture('y'), null, 'no more pictures');
  const step = await s.step('a later step', () => s.view());
  assert.equal(step.ok, false);
  assert.match(step.error, /still held/);
  assert.equal(page.calls.length, asked, 'the page is not asked again');
});

test('a page without the robot in it, visit(), is held for no picture: one that is busy for a minute does not end the run', async () => {
  const page = fakePage(() => true), s = session(page); // (it answers nothing)
  s.plain = true;
  assert.equal(await s.picture('x'), 't-x.jpg');
  assert.deepEqual([page.calls, s.stopped ?? null], [['screenshot'], null]);
});

test('the last look at close keeps the findings but takes no pictures', async () => {
  const page = fakePage(() => false);
  const s = session(page);
  page.pt.found = [{ type: 'softlock', x: 1, z: 2 }];
  await s.view();
  assert.equal(s.findings[0].picture, 't-finding-1-softlock.jpg', 'a look while the run plays takes a picture');
  assert.deepEqual(page.calls, ['evaluate', 'evaluate', 'screenshot', 'evaluate']);
  page.calls.length = 0;
  page.pt.found = [{ type: 'softlock', x: 3, z: 4 }];
  await s.close();
  assert.equal(s.findings.length, 2, 'the last finding is in the record');
  assert.equal(s.findings[1].picture, undefined);
  assert.deepEqual(page.calls, ['evaluate'], 'one look, no picture');
  assert.equal(s.closed, 1);
});

test('game time adds up over page loads: a reload starts the page clock at 0, the run and step times go on', async () => {
  const page = fakePage(() => false);
  const s = session(page);
  page.pt.t = 10; await s.view();
  const step = await s.step('a step over a reload', async () => {
    page.pt.t = 20; await s.view();
    page.pt.t = 2; await s.view(); // (the new page)
    page.pt.t = 5; await s.view();
  });
  assert.equal(s.simNow(), 25);
  assert.equal(step.simSeconds, 15, '10 s before the reload and 5 after');
  assert.equal(step.simStart, 10, 'simStart stays on the page clock (scenarios compare it with view.t)');
  assert.equal(s.report().simSeconds, 25);
  page.pt.t = 4.5; await s.view(); // (half a second back is not a new page)
  assert.equal(s.simNow(), 24.5);
});

test('a stop in a step whose last look was enough fails that step, and a stopped run is never a pass', async () => {
  // (a wait whose last look took a finding picture, and the release of that picture got no answer: the step had
  // its answer, but the session is gone. CodeRabbit on PR 249)
  const page = fakePage((n) => n >= 4); // (1 the step name, 2 the look, 3 the hold, 4 the release)
  const s = session(page);
  page.pt.found = [{ type: 'softlock', x: 1, z: 2 }];
  const step = await s.step('a wait', async () => ({ t: (await s.view()).t }));
  assert.match(String(s.stopped), /still held after a picture/);
  assert.equal(step.ok, false);
  assert.match(step.error, /still held/);
  assert.equal(step.detail?.stopped, true);
  const r = s.report();
  assert.equal(r.result, 'fail');
  assert.deepEqual(r.failedSteps, ['a wait'], 'the step says it, no second entry');
  assert.match(String(r.stopped), /still held/);
});

test('a stop between steps is a failed entry of its own; a run with no stop and no failed step passes', async () => {
  const page = fakePage((n) => n >= 3); // (1 the look, 2 the hold, 3 the release)
  const s = session(page);
  page.pt.found = [{ type: 'softlock', x: 1, z: 2 }];
  await s.view();
  assert.ok(s.stopped);
  const r = s.report();
  assert.equal(r.result, 'fail');
  assert.deepEqual(r.failedSteps, ['The session stopped']);
  assert.match(r.steps.at(-1).error, /still held/);
  assert.equal(s.steps.length, 0, 'the run record gets the entry, the session keeps its own steps');
  const fine = session(fakePage(() => false));
  await fine.step('a look', () => fine.view());
  assert.equal(fine.report().result, 'pass');
  assert.equal(fine.report().stopped, null);
});

test('a run in which the car lost a number fails, although the game went on', async () => {
  const s = session(fakePage(() => false));
  await s.step('Drive', async () => {});
  assert.equal(s.report().result, 'pass');
  s.findings.push({ type: 'not-a-number', t: 12.5, step: 'Drive' });
  const run = s.report();
  assert.equal(run.result, 'fail');
  assert.deepEqual(run.failedSteps, ['The car keeps its numbers']);
  assert.match(run.steps.at(-1).error, /12.5 s \(Drive\)/);
  assert.equal(s.steps.length, 1); // (the record only: the run's own steps stay as they were)
});

test('a run in which a race counted behind the loading photo fails, although every step went well', async () => {
  const s = session(fakePage(() => false));
  await s.step('Start race', async () => {});
  s.findings.push({ type: 'race-respawn', t: 3, step: 'Start race' });
  assert.equal(s.report().result, 'pass');
  s.findings.push({ type: 'race-behind-photo', t: 0.4, racePhase: 'countdown', step: 'Start race' });
  const run = s.report();
  assert.equal(run.result, 'fail');
  assert.deepEqual(run.failedSteps, ['A race counts when the player sees the game']);
  assert.match(run.steps.at(-1).error, /"countdown" behind the loading photo at 0.4 s \(Start race\)/);
});

test('the start-up calls go through call(): a tab that crashes while the start menu is checked ends open() at once', { timeout: 5000 }, async () => {
  // (open() asked the page directly before: a page that stopped answering there held the run to its whole budget)
  const page = {
    goto: () => Promise.resolve(),
    // (the look answers, the start menu check does not)
    evaluate: (fn) => (String(fn).includes('takeFindings') ? Promise.resolve({ view: { ready: true, mode: 'intro', t: 0 }, findings: [], trace: [], covered: [] }) : new Promise(() => {})),
  };
  const s = session(page);
  s.o.url = 'http://127.0.0.1:9/waterfront/';
  s.gone = Promise.reject(new Error('The browser tab crashed'));
  s.gone.catch(() => {});
  await assert.rejects(() => s.open({}, 60000), /tab crashed/);
  await assert.rejects(() => s.warp(true), /tab crashed/);
});

test('a failed step writes its last look and the end of the step before it into the log: a cloud session reads CI runs only from their job logs', async () => {
  const lines = [];
  const s = session(fakePage(() => false));
  s.o.log = (...words) => lines.push(words.join(' '));
  await s.step('a drive', async () => ({ at: { x: 1, z: 2 }, placed: true }));
  await s.step('a wait', async () => {
    throw new StepFailed('the taxi to move: not within 10 s of game time', { view: { t: 3, car: { x: 1, z: 2, speed: 0 } }, timeout: 'sim' });
  });
  const at = lines.findIndex((l) => /FAILED a wait/.test(l));
  assert.ok(at > 0, lines.join('\n'));
  assert.match(lines[at + 1], /detail \{"view":.*"speed":0.*"timeout":"sim"\}/);
  assert.match(lines[at + 2], /after a drive · \{"at":\{"x":1,"z":2\},"placed":true\}/);
  await s.step('a big one', async () => { throw new StepFailed('too much', { list: 'y'.repeat(5000) }); });
  const big = lines.find((l) => /detail/.test(l) && l.includes('yyy'));
  assert.ok(big.length < 800 && big.endsWith('…'), 'a long detail is cut');
  await s.step('a broken one', async () => { const none = null; return none.x; });
  assert.ok(lines.some((l) => /stack TypeError/.test(l)), 'an error of the runner itself logs its stack');
  const passed = lines.length;
  await s.step('a fine one', async () => ({ ok: 1 }));
  assert.equal(lines.length, passed + 1, 'a step that passes logs only its name');
});

test('brief() carries the touch sticks and a reverse input, so a touch step that fails shows what the thumbs held', () => {
  const v = { ready: true, t: 5, mode: 'driver', car: { x: 1.04, z: 2, speed: -.04, heading: 1.5708 }, route: null, fare: {}, race: { phase: 'idle', s: 0, finish: 0, seconds: 0 },
    bot: { input: { throttle: 0, brake: 0, steer: 0, reverse: 1 } }, extra: { touch: { steer: 0, drive: -1, interact: null, resetHint: 'Stuck? Reset', holds: 3 } } };
  const b = brief(v);
  assert.deepEqual(b.car, { x: 1, z: 2, speed: -0, heading: 1.57 });
  assert.equal(b.bot.reverse, 1);
  assert.deepEqual(b.touch, { steer: 0, drive: -1, interact: null, hint: 'Stuck? Reset' });
  assert.equal(brief({ ...v, bot: { input: { throttle: 1 } }, extra: {} }).touch, undefined);
  assert.equal(JSON.stringify(brief({ ...v, bot: { input: { throttle: 1 } } }).bot).includes('reverse'), false, 'no reverse key when the bot does not reverse');
  // (a car that makes no progress: what the bot waits behind)
  const lead = { id: 'p-12', kind: 'parked', along: 6.1, lat: .2, speed: 0 };
  assert.deepEqual(brief({ ...v, bot: { input: { throttle: 0, brake: 1, limit: 0 }, plan: { why: 'no way round', lead } } }).bot, { throttle: 0, brake: 1, steer: 0, reverse: undefined, limit: 0, why: 'no way round', lead });
  assert.equal(JSON.stringify(brief({ ...v, bot: { input: { throttle: 1 }, plan: { why: null, lead: null } } }).bot).includes('why'), false, 'no plan words when the way is free');
});

test('findingNote() ends a finding\'s log line with what the car touched and why the bot held back', () => {
  assert.equal(findingNote({ type: 'stuck', contact: { key: 'tram-3', x: 1, z: 2 }, plan: { why: 'in a queue' } }), '· touched tram-3, bot: in a queue');
  assert.equal(findingNote({ type: 'moved', contact: null, why: 'race-respawn' }), '· why: race-respawn');
  assert.equal(findingNote({ type: 'rolled', by: 'traffic-14', mph: 62, closing: 48 }), '· by traffic-14, from 62 mph, closing at 48 mph');
  assert.equal(findingNote({ type: 'rolled', by: 'rocket', mph: 30, closing: 0 }), '· by rocket, from 30 mph');
  assert.equal(findingNote({ type: 'stuck', contact: null, plan: { why: null } }), '', 'nothing to add: no words');
  assert.equal(findingNote(null), '');
});

test('a run plays in a small window, or in the one that PT_WINDOW names', () => {
  assert.deepEqual(playWindow({}), { width: 480, height: 300 });
  assert.deepEqual(playWindow({ PT_WINDOW: '1280x720' }), { width: 1280, height: 720 });
  assert.throws(() => playWindow({ PT_WINDOW: 'mac' }), /1280x720, not "mac"/);
});
