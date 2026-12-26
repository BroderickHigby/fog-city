// Exercise the recorder CLI with a deterministic page and an encoder receipt.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

function capture(t, scenario) {
  const dir = mkdtempSync(join(tmpdir(), 'record-shot-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const playwright = join(dir, 'node_modules/@playwright/test');
  mkdirSync(playwright, { recursive: true });
  writeFileSync(join(playwright, 'index.js'), `
    const page = new (require('node:events').EventEmitter)();
    let mode, frames = 0;
    global.requestAnimationFrame = fn => fn();
    page.goto = url => {
      mode = new URL(url).searchParams.get('case');
      const preload = mode === 'clean-jump' || mode === 'no-preload' ? undefined
        : { unsettled: mode === 'preload-points' ? 1 : 0, back: mode !== 'preload-return' };
      global.window = {
        __waterfront: {
          info: () => ({ mode: 'drive', triangles: 20, draws: 2, cityLoad: { settled: mode !== 'unsettled' } }),
          film() {}, tick() { frames++; },
        },
        __trailer: {
          info: () => ({ phase: 'ready', duration: 1, length: 1, preload, errors: frames && mode === 'shot-error' ? ['camera slipped'] : [] }),
          run() {},
        },
      };
      if (mode !== 'unsettled' && mode !== 'clean-jump') window.__trailer.roll = () => true;
    };
    page.evaluate = (fn, arg) => fn(arg);
    page.waitForFunction = fn => { if (!fn()) throw Error('fixture readiness'); };
    page.screenshot = () => {
      if (mode === 'page-error') page.emit('pageerror', Error('render failed'));
      return Buffer.from('frame');
    };
    for (const method of ['addInitScript', 'waitForSelector', 'click', 'addStyleTag', 'waitForTimeout']) page[method] = () => {};
    exports.chromium = { launch: () => ({ newPage: () => page, close() {} }) };
  `);
  const out = join(dir, 'shot.mp4');
  writeFileSync(join(dir, 'ffmpeg'), '#!/bin/sh\ntouch "$ENCODED"\n', { mode: 0o755 });
  const cli = fileURLToPath(new URL('./record-shot.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [cli, '--url', 'http://localhost/', '--query', 'case=' + scenario,
    '--out', out, '--fps', '1'], { cwd: dir, env: { ...process.env, ENCODED: out, PATH: dir + ':' + process.env.PATH },
    encoding: 'utf8', timeout: 10000 });
  assert.ifError(result.error);
  return { result, encoded: existsSync(out), framesStarted: existsSync(join(dir, 'shot-frames')) };
}

test('a jump that never settles cannot start capturing or encode', t => {
  const { result, encoded, framesStarted } = capture(t, 'unsettled');
  assert.equal(result.status, 1);
  assert.match(result.stderr, /settle/i);
  assert.equal(framesStarted, false);
  assert.equal(encoded, false);
});

for (const [scenario, reason] of [['page-error', 'render failed'], ['shot-error', 'camera slipped']]) {
  test(scenario + ' during the frames fails before encoding', t => {
    const { result, encoded } = capture(t, scenario);
    assert.equal(result.status, 1);
    assert.match(result.stderr, new RegExp(reason));
    assert.equal(encoded, false);
  });
}

for (const scenario of ['preload-points', 'preload-return']) {
  test(scenario + ' timeout overrides a ready phase before recording', t => {
    const { result, encoded, framesStarted } = capture(t, scenario);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /preload did not settle/i);
    assert.equal(framesStarted, false);
    assert.equal(encoded, false);
  });
}

for (const scenario of ['clean-trailer', 'clean-jump', 'no-preload']) {
  test(scenario + ' encodes the completed shot', t => {
    const { result, encoded, framesStarted } = capture(t, scenario);
    assert.equal(result.status, 0, result.stderr);
    assert.ok(framesStarted && encoded);
  });
}
