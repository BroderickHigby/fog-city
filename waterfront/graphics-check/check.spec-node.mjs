import test from 'node:test';
import assert from 'node:assert/strict';
import { findContext, browserFamily, graphicsHelp, CONTEXT_LADDER } from './check.mjs';

// A canvas that gives WebGL 2 only to settings `accept` likes, and WebGL 1 when `v1` is set.
function canvases({ accept = () => false, v1 = false } = {}) {
  const asked = [];
  let lost = 0;
  const make = () => ({ getContext(kind, attrs) {
    asked.push([kind, attrs]);
    if (kind === 'webgl2' && accept(attrs)) return { getExtension: (n) => (n === 'WEBGL_lose_context' ? { loseContext: () => lost++ } : null) };
    if (kind !== 'webgl2' && v1) return {};
    return null;
  } });
  return { make, asked, lost: () => lost };
}

test('the usual settings are used when they work, and the probe context is released', () => {
  const c = canvases({ accept: () => true });
  assert.deepEqual(findContext(c.make), { ok: true, attributes: CONTEXT_LADDER[0], step: 0, manualShadows: false });
  assert.equal(c.lost(), 1);
});

test('a browser that refuses high-performance still gets the game with easier settings', () => {
  const c = canvases({ accept: (a) => a.powerPreference !== 'high-performance' });
  const r = findContext(c.make);
  assert.equal(r.ok, true);
  assert.equal(r.step, 1);
  assert.equal(r.attributes.antialias, false);
  assert.equal(r.attributes.stencil, true); // (the race's tyre smoke needs it)
});

test('no WebGL 2 is told apart from no WebGL at all, and a throwing canvas counts as none', () => {
  assert.deepEqual(findContext(canvases({ v1: true }).make), { ok: false, reason: 'webgl1-only' });
  assert.deepEqual(findContext(canvases().make), { ok: false, reason: 'no-webgl' });
  assert.deepEqual(findContext(() => ({ getContext() { throw Error('blocked'); } })), { ok: false, reason: 'no-webgl' });
});

test('the browser is recognised from its user agent, Chromium cousins first', () => {
  const chrome = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0 Safari/537.36';
  assert.equal(browserFamily(chrome), 'chrome');
  assert.equal(browserFamily(chrome + ' Edg/142.0'), 'edge');
  assert.equal(browserFamily(chrome + ' OPR/120.0'), 'opera');
  assert.equal(browserFamily(chrome, [{ brand: 'Brave' }]), 'brave');
  assert.equal(browserFamily('Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:140.0) Gecko/20100101 Firefox/140.0'), 'firefox');
  assert.equal(browserFamily('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15'), 'safari');
  assert.equal(browserFamily('curl/8'), 'other');
});

test('each browser gets its own walk-through, landing as close to the switch as it allows', () => {
  const chrome = graphicsHelp('chrome', 'no-webgl', { mac: true });
  assert.equal(chrome.address, 'chrome://settings/?search=graphics');
  assert.deepEqual(chrome.toggles, ['Use graphics acceleration when available']);
  assert.equal(chrome.restart, 'Relaunch');
  assert.deepEqual(chrome.keys, ['⌘T', '⌘V', 'Enter']);
  assert.deepEqual(graphicsHelp('chrome').keys, ['Ctrl+T', 'Ctrl+V', 'Enter']);
  assert.equal(graphicsHelp('brave').address, 'brave://settings/?search=graphics');
  assert.equal(graphicsHelp('edge').address, 'edge://settings/system');
  assert.equal(graphicsHelp('firefox').toggles.length, 2);
  assert.match(graphicsHelp('safari').text, /update macOS/i);
  assert.match(graphicsHelp('other').text, /Chrome, Edge, Firefox or Safari/);
  assert.match(graphicsHelp('chrome', 'webgl1-only').title, /too old/);
});

test('the first line says in one plain sentence that the game cannot load and why; a phone gets no keys to press', () => {
  for (const [family, reason, options] of [['chrome'], ['firefox'], ['safari'], ['other'], ['edge', 'webgl1-only'], ['chrome', 'no-webgl', { phone: true }], ['safari', 'no-webgl', { phone: true }]]) {
    const help = graphicsHelp(family, reason, options);
    assert.match(help.title, /^The game can't load, because this browser [^.]+\.$/);
    assert.doesNotMatch([help.title, help.text, ...(help.keys ?? [])].join(' '), /webgl|gpu|context|driver|error/i);
    if (options?.phone) assert.deepEqual(Object.keys(help), ['title', 'text']);
  }
});

test('use manual depth comparison only for a confirmed all-dark shadow sampler', () => {
  // Emulate the one-pixel result of the throwaway context on each device.
  const results = [
    [[0, 255, 128, 255], 0, false], // normal, first texel shaded and second lit
    [[0, 0, 127, 255], 0, true],    // the iPhone simulator failure
    [[0, 0, 0, 255], 0, false],     // no draw
    [[0, 0, 128, 255], 0x0502, false], // WebGL error, inconclusive
  ];
  for (const [rgba, error, expected] of results) {
    let released = false;
    const noop = () => {};
    const gl = {
      NO_ERROR: 0,
      createTexture: noop, bindTexture: noop, texImage2D: noop, texParameteri: noop,
      createProgram: noop, createShader: noop, shaderSource: noop, compileShader: noop,
      attachShader: noop, linkProgram: noop, getProgramParameter: () => true,
      useProgram: noop, viewport: noop, drawArrays: noop,
      readPixels: (_x, _y, _w, _h, _format, _type, pixel) => pixel.set(rgba),
      getError: () => error,
      getExtension: () => ({ loseContext: () => { released = true; } }),
    };
    const result = findContext(() => ({ getContext: () => gl }));
    assert.equal(result.manualShadows, expected);
    assert.equal(result.step, 0);
    assert.ok(released);
  }
});

test('no extra draw on the low setting, and a failed test still releases the context', () => {
  let probes = 0, releases = 0;
  const canvas = () => ({ getContext: () => ({
    createTexture() { probes++; throw Error('unavailable'); },
    getExtension: () => ({ loseContext: () => { releases++; } }),
  }) });
  assert.equal(findContext(canvas, undefined, { shadows: false }).manualShadows, false);
  assert.equal(probes, 0);
  assert.equal(findContext(canvas).manualShadows, false);
  assert.equal(probes, 1);
  assert.equal(releases, 2);
});
