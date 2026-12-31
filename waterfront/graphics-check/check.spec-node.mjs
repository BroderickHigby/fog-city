import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { findContext, browserFamily, graphicsHelp, openGraphics, CONTEXT_LADDER } from './check.mjs';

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

/** A browser whose graphics process has given up (Safari 27 on two of GitHub's Macs): it hands out contexts that are lost from their first moment on. */
function givenUp({ working = Infinity, plainly = true } = {}) {
  let asked = 0;
  return { asked: () => asked, make: () => ({ getContext(kind) {
    if (kind !== 'webgl2') return null;
    const lost = ++asked < working;
    return { VERTEX_SHADER: 35633, HIGH_FLOAT: 36338, getExtension: () => null, ...(plainly && { isContextLost: () => lost }), getShaderPrecisionFormat: () => (lost ? null : { precision: 23 }) };
  } }) };
}

test('graphics that are lost from the first moment on are none: the easier settings are asked, and the reason is named', () => {
  for (const plainly of [true, false]) { // (whether the context says so itself, or only answers with nothing)
    const never = givenUp({ plainly });
    assert.deepEqual(findContext(never.make, undefined, { shadows: false }), { ok: false, reason: 'lost' });
    assert.equal(never.asked(), CONTEXT_LADDER.length);
    const second = findContext(givenUp({ working: 2, plainly }).make, undefined, { shadows: false });
    assert.deepEqual([second.ok, second.step], [true, 1]);
  }
});

/** three.js's own renderer as far as it matters here: it asks its canvas for a context, and the context its first question. */
class Renderer {
  constructor({ canvas, ...attributes }) {
    const gl = canvas.getContext('webgl2', attributes);
    if (!gl) throw new Error('Error creating WebGL context.');
    this.precision = gl.getShaderPrecisionFormat(gl.VERTEX_SHADER, gl.HIGH_FLOAT).precision;
    Object.assign(this, { canvas, attributes });
  }
}
/** The start of main.js, from its first look for graphics to its renderer, in this browser. */
async function begin(browser, { early = null, stopped = false, low = false } = {}) {
  const main = readFileSync(new URL('../main.js', import.meta.url), 'utf8');
  const from = main.indexOf('const look = () => findContext('), to = main.indexOf('withoutShaderLogs(renderer);', from);
  assert.ok(from > 0 && to > from);
  const waits = [], notes = [], wait = async (ms) => { waits.push(ms); }, make = browser.make;
  const run = new Function('scope', `const { T, document, findContext, openGraphics, takeEarly, stoppedHere, noteStopped, pageQuality, track, low } = scope; return (async () => { ${main.slice(from, to)} return { graphics, renderer, early }; })();`);
  const scope = { T: { WebGLRenderer: class extends Renderer { constructor({ canvas = make(), ...attributes }) { super({ canvas, ...attributes }); } } }, document: { createElement: make }, findContext: (canvas, ladder) => findContext(canvas, ladder, { shadows: false }),
    openGraphics: (its) => openGraphics({ ...its, wait }), takeEarly: () => early, stoppedHere: () => stopped, noteStopped: (yes) => notes.push(yes), pageQuality: {}, track() {}, low };
  try { return { ...(await run(scope)), waits, notes }; } catch (error) { return { error, waits, notes }; }
}
const none = { asked: () => 0, make: () => ({ getContext: () => null }) }, old = { asked: () => 0, make: () => ({ getContext: (kind) => (kind === 'webgl2' ? null : {}) }) };

test('a start with working graphics looks once, makes its renderer and waits for nothing', async () => {
  const browser = givenUp({ working: 1 }), { graphics, renderer, early, waits, notes } = await begin(browser);
  assert.deepEqual([browser.asked(), graphics.step, early, waits, notes], [2, 0, null, [], [false]], 'one look and one renderer');
  assert.deepEqual(renderer.attributes, CONTEXT_LADDER[0]);
  assert.equal((await begin(givenUp({ working: 1 }), { low: true })).renderer.attributes.antialias, false);
  // (what the first page has begun: its settings and its canvas, and nobody looks again)
  const its = { graphics: { ok: true, step: 0, attributes: CONTEXT_LADDER[0], manualShadows: false }, canvas: givenUp({ working: 1 }).make() }, unasked = givenUp({ working: 1 }), goesOn = await begin(unasked, { early: its });
  assert.deepEqual([unasked.asked(), goesOn.renderer.canvas === its.canvas, goesOn.early === its], [0, true, true]);
});

test('lost graphics are asked for again after a moment, twice, and the game starts as soon as they work', async () => {
  const never = await begin(givenUp());
  assert.deepEqual([never.error?.name, never.error?.reason, never.waits, never.notes], ['NoWebGL', 'lost', [1000, 1000], [true, true, true]], 'the next page of this tab knows it too');
  for (const [working, waits, step] of [[3, [], 2], [4, [1000], 0], [8, [1000, 1000], 1]]) {
    const it = await begin(givenUp({ working }));
    assert.deepEqual([it.error, it.waits, it.graphics?.step], [undefined, waits, step], `from the ${working}. context on`);
  }
});

test('a renderer that fails after a good look is tried again, and says what happened when it fails for good', async () => {
  let asked = 0; // (every second context is lost: the look is good, the renderer is not)
  const everySecond = { make: () => ({ getContext: (kind) => { const it = givenUp({ working: ++asked % 2 ? 1 : 2 }); return it.make().getContext(kind); } }) };
  const it = await begin(everySecond);
  assert.deepEqual([it.error?.reason, it.waits.length, asked], ['lost', 2, 6]);
  assert.match(it.error.message, /precision/, 'the report has the words of three.js');
  // (the canvas of the first page is lost: the next look gets one of its own, and nobody goes on with what the first page began)
  const its = { graphics: { ok: true, step: 0, attributes: CONTEXT_LADDER[0], manualShadows: false }, canvas: givenUp().make() }, second = await begin(givenUp({ working: 1 }), { early: its });
  assert.deepEqual([second.error, second.waits, second.early, second.renderer.canvas === its.canvas], [undefined, [1000], null, false]);
});

test('a browser that gives none has lost them only when the graphics of this tab have stopped; else its settings are the reason', async () => {
  for (const [browser, stopped, reason, waits] of [[none, true, 'lost', 2], [none, false, 'no-webgl', 0], [old, true, 'lost', 2], [old, false, 'webgl1-only', 0]]) {
    const it = await begin(browser, { stopped });
    assert.deepEqual([it.error?.name, it.error?.reason, it.waits.length, it.notes], ['NoWebGL', reason, waits, []], 'and that is no new sign of a stop');
  }
});

test('graphics that were lost a moment ago and are not given at all now are lost, not turned off', async () => {
  for (const first of [givenUp(), givenUp({ working: 1 })]) { // (its contexts are lost, or its look is good and the renderer gets none)
    let asked = 0;
    const kept = first.asked() === 0 && first.make().getContext('webgl2').isContextLost() ? CONTEXT_LADDER.length : 1; // (so many answers it still gives)
    const dies = { make: () => ({ getContext: (kind) => (kind === 'webgl2' && asked++ < kept ? first.make().getContext(kind) : null) }) };
    const it = await begin(dies);
    assert.deepEqual([it.error?.reason, it.waits.length], ['lost', 2]);
  }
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
