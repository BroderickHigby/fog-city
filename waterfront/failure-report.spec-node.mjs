import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createGate } from './menu-starts/asked.mjs';
import { describeError, failureReport, startFailureMessage, GRAPHICS_LOST, NO_WEBGL, START_FAILED } from './failure-report.mjs';

test('an error is reported by name, message and stack frames, without hosts or queries', () => {
  const error = new TypeError('Failed to fetch https://fogcity.fun/assets/x.glb?driver=Sam');
  error.stack = 'TypeError: Failed to fetch https://fogcity.fun/assets/x.glb?driver=Sam\n    at load (https://fogcity.fun/assets/main-abc.js:1:200)\n    at start (https://fogcity.fun/assets/main-abc.js:9:10)';
  const d = describeError(error);
  assert.equal(d.error_name, 'TypeError');
  assert.equal(d.error_message, 'Failed to fetch /assets/x.glb');
  assert.equal(d.error_stack, 'at load (/assets/main-abc.js:1:200) | at start (/assets/main-abc.js:9:10)');
  assert(!JSON.stringify(d).includes('Sam') && !JSON.stringify(d).includes('fogcity.fun'));
});

test('anything thrown, not only an Error, gives a report', () => {
  assert.equal(describeError('plain words').error_message, 'plain words');
  assert.equal(describeError({ reason: 'gone' }).error_message, 'gone');
  assert.equal(describeError(null).error_message, 'null');
  assert(describeError(new Error('x'.repeat(5000))).error_message.length <= 300);
});

test('the failure report carries the load stage and browser facts', () => {
  const r = failureReport('load_failed', new Error('boom'), { stage: 'got-world', env: { webgl2: false, gpu: 'Apple M1', deviceMemory: 8, cores: 8, screen: '1440x900', ms: 12400 } });
  assert.deepEqual(r, { kind: 'load_failed', stage: 'got-world', error_name: 'Error', error_message: 'boom', error_stack: r.error_stack,
    webgl2: false, gpu: 'Apple M1', device_memory_gb: 8, cores: 8, screen: '1440x900', seconds: 12 });
  assert.equal(failureReport('x', new Error('y')).webgl2, null);
});

test('a browser without WebGL is told how to turn it on; any other start failure says reload', () => {
  // (three.js throws these two when no WebGL context can be made: hardware acceleration off, a blocked GPU, a VM)
  assert.equal(startFailureMessage(new Error('Error creating WebGL context.')), NO_WEBGL);
  assert.equal(startFailureMessage(Object.assign(new Error('no context'), { name: 'NoWebGL' })), NO_WEBGL);
  assert.equal(startFailureMessage(new TypeError('Failed to fetch')), START_FAILED);
  assert.equal(startFailureMessage(undefined), START_FAILED);
});

test('graphics that never started are not blamed on the internet connection, nor on the settings of the browser (issue 929)', () => {
  assert.equal(startFailureMessage(Object.assign(new Error('This browser has no working WebGL 2 context (lost)'), { name: 'NoWebGL', reason: 'lost' })), GRAPHICS_LOST);
  assert.equal(GRAPHICS_LOST, 'The graphics did not start. Quit the browser and open it again.');
  assert.doesNotMatch(GRAPHICS_LOST, /internet|settings|webgl|gpu|context|driver|error/i);
  for (const reason of ['no-webgl', 'webgl1-only']) assert.equal(startFailureMessage(Object.assign(new Error('no context'), { name: 'NoWebGL', reason })), NO_WEBGL, reason);
});

test('a query after a bracket in a URL is dropped too, and a bare object without a prototype is read', () => {
  assert.equal(describeError(new Error('bad https://fogcity.fun/assets/model(1).glb?driver=Sam here')).error_message, 'bad /assets/model(1).glb here');
  assert.equal(describeError(Object.assign(Object.create(null), { message: 'gone' })).error_message, 'gone');
  assert.equal(describeError(new Error('Failed to fetch /assets/x.glb?driver=Sam')).error_message, 'Failed to fetch /assets/x.glb');
});

test('a start that fails behind the start menu is reported at once, for the player may leave without a press; the player reads it at the press', () => {
  const main = readFileSync(new URL('./main.js', import.meta.url), 'utf8');
  const cut = (from, to) => { const a = main.indexOf(from), b = main.indexOf(to, a); assert.ok(a > 0 && b > a, `${from} is no longer in main.js`); return main.slice(a, b); };
  const code = cut('function showRecovery(message) {', '// (2026-12-05: a failed start') + cut('function failGame(error, message) {', '/** A fault the game carries on through');
  const gate = createGate((run) => run()), page = {}, sent = [], shown = [];
  gate.shut();
  const start = () => new Function('scope', `let needsReload, failureReported = false; const startDone = false, earlyGrid = null; const { window, whenAsked, isAsked, showGraphicsHelp, browserFamily, navigator, recovery, console, lastLoadMark, browserFacts, failureReport, track, startAnalytics, GRAPHICS_LOST, NO_WEBGL } = scope; ${code}; return failGame;`)({
    window: Object.assign(page, { __fcShowFailure: (message) => shown.push(message) }), whenAsked: gate.whenOpen, isAsked: gate.isOpen, showGraphicsHelp: (dialog, reason) => shown.push(`help: ${reason}`), browserFamily: () => 'chrome',
    navigator: { userAgent: '' }, recovery: {}, console: { error() {} }, lastLoadMark: () => 'got-world', browserFacts: () => ({ ms: 9000 }), failureReport, GRAPHICS_LOST, NO_WEBGL,
    track: (kind, report) => sent.push([kind, report.stage, report.seconds, report.graphics ?? null, report.browser_family ?? null, report.pressed]), startAnalytics: ({ soon }) => sent.push(soon ? 'sent at once' : 'later') });
  const failGame = start();
  failGame(Object.assign(new Error('no context'), { reason: 'blocked' }), NO_WEBGL);
  assert.deepEqual(sent, [['load_failed', 'got-world', 9, 'blocked', 'chrome', false], 'sent at once']);
  assert.equal(page.__waterfrontFailure.message, NO_WEBGL);
  assert.deepEqual(shown, [], 'nothing disturbs somebody who only looks');
  gate.open();
  assert.deepEqual(shown, [NO_WEBGL, 'help: blocked']);
  failGame(new Error('another one'), START_FAILED);
  assert.deepEqual([sent.length, shown.at(-1)], [2, START_FAILED], 'one report a page');
  // (graphics that never started: one sentence and what helps; the steps through the settings of the browser would not)
  sent.length = shown.length = 0;
  start()(Object.assign(new Error('no context'), { name: 'NoWebGL', reason: 'lost' }), GRAPHICS_LOST);
  assert.deepEqual([shown, sent[0].slice(3, 5)], [[GRAPHICS_LOST], ['lost', 'chrome']]);
});

test('graphics that stop for good send one short report: how far the city was, which chip, how light the game was, and no new context', () => {
  const main = readFileSync(new URL('./main.js', import.meta.url), 'utf8'), from = main.indexOf('function reportGraphicsStopped(message, gpu) {'), to = main.indexOf("addEventListener('error', (event) => {", from);
  assert.ok(from > 0 && to > from, 'reportGraphicsStopped is no longer in main.js');
  assert.ok(!/browserFacts\(|createElement|getContext/.test(main.slice(from, to).replace(/\/\/.*/g, '')), 'a context that is made now may be lost with the others');
  const sent = [], scope = { navigator: { hardwareConcurrency: 8 }, innerWidth: 1440, innerHeight: 900, performance: { now: () => 110_400 }, isAsked: () => true,
    lastLoadMark: () => 'full-world', failureReport, runQuality: 'low', pageQuality: { lighter: true }, track: (kind, report) => sent.push([kind, report]), startAnalytics: ({ soon }) => sent.push(soon ? 'sent at once' : 'later') };
  const say = (more) => new Function('scope', `const { ${Object.keys(scope)} } = scope; ${main.slice(from, to)}; reportGraphicsStopped('The graphics stopped again.', 'Apple GPU');`)({ ...scope, ...more });
  say();
  assert.deepEqual(sent, [['graphics_stopped', { kind: 'graphics_stopped', stage: 'full-world', error_name: 'Error', error_message: 'The graphics stopped again.', error_stack: '', webgl2: null, gpu: 'Apple GPU',
    device_memory_gb: null, cores: 8, screen: '1440x900', seconds: 110, quality: 'low', lighter: true, pressed: true }], 'sent at once']);
  say({ track() { throw new Error('refused'); } }); // (never in the way of the window)
});
