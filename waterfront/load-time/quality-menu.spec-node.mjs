import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { browserFrame } from '../air-perf/browser-frame.js';
import { arrangeMenu } from '../menu-clean/model.mjs';

// Only expose anchors that really exist in a label on the current page.
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const anchors = new Set([...html.matchAll(/<label\b[^>]*>[\s\S]*?<\/label>/g)]
  .map(([label]) => label.match(/<select\b[^>]*\bid="([^"]+)"/)?.[1]).filter(Boolean));

// Evaluate a fresh page each time so the real startup code writes its automatic
// URL marker. Keep the menu DOM and storage local to this test.
let visit = 0;
async function menus(t, search, storage, state = { other: 1 }) {
  const controls = {};
  const url = new URL('https://example.test/game/' + search + '#drive');
  url.reload = t.mock.fn();
  const globals = {
    window: {}, location: url, localStorage: storage, HTMLCanvasElement: class {},
    history: {
      state,
      replaceState(state, _, path) { this.state = state; if (path) url.href = new URL(path, url).href; },
    },
    Option: class {
      constructor(text, value, _, selected) { Object.assign(this, { text, value, selected }); }
    },
    document: {
      getElementById(id) {
        if (!anchors.has(id)) return controls[id];
        return { closest: () => ({ after({ select }) { controls[select.id] = select; } }) };
      },
      createElement(tag) {
        if (tag === 'label') return { append(_, select) { this.select = select; } };
        return Object.assign(new EventTarget(), {
          setAttribute() {},
          options: [],
          append(option) { this.options.push(option.value); if (option.selected) this.value = option.value; },
        });
      },
    },
  };
  for (const [key, value] of Object.entries(globals)) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key);
    t.after(() => old ? Object.defineProperty(globalThis, key, old) : delete globalThis[key]);
    Object.defineProperty(globalThis, key, { value, configurable: true });
  }
  const quality = await import('./quality.js?visit=' + ++visit);
  quality.installQualityMenu();
  return { ...quality, start: controls['intro-weather-quality'], drive: controls['weather-quality'], url };
}

function choose(control, value) {
  assert.ok(control.options.includes(value));
  control.value = value;
  control.dispatchEvent(new Event('change'));
}

test('the start menu recognizes the quality selector and keeps Cinematic temporary', async t => {
  const storage = { getItem: () => 'low', setItem: t.mock.fn() };
  const { start, drive, url } = await menus(t, '?quality=high', storage);
  assert.ok(arrangeMenu(['intro-location', start.id]).fields.includes(start.id));
  assert.equal(start.value, 'high');
  assert.equal(drive.value, 'high');
  choose(start, 'cinema');
  assert.equal(url.search, '?quality=cinema');
  assert.equal(storage.setItem.mock.callCount(), 0);
});

test('returning to Auto from saved High reloads even without a quality parameter', async t => {
  const saved = new Map([['fogcity.quality', 'high']]);
  const { start, drive, url, qualitySource } = await menus(t, '',
    { getItem: key => saved.get(key), removeItem: key => saved.delete(key) });
  assert.equal(start.value, 'high');
  assert.equal(drive.value, 'high');
  choose(start, 'auto');
  assert.equal(url.search, '');
  assert.equal(url.reload.mock.callCount(), 1);
  assert.equal(qualitySource(), 'auto');
});

for (const [gpu, level] of [['Apple+M2', 'medium'], ['Intel', 'low'], ['NVIDIA', 'high']]) {
  test('Auto to explicit ' + level + ' works even with storage blocked', async t => {
    const blocked = () => { throw new Error('blocked'); };
    const { start, drive, url, pageQuality, qualitySource } = await menus(t, '?mute=1&gpu=' + gpu,
      { getItem: blocked, setItem: blocked });
    assert.equal(start.value, 'auto');
    assert.equal(drive.value, 'auto');
    assert.equal(pageQuality.level, level);
    assert.ok(browserFrame(1, pageQuality, {}));
    choose(start, level);
    assert.equal(url.searchParams.get('quality'), level);
    assert.equal(url.searchParams.get('mute'), '1');
    assert.equal(url.hash, '#drive');
    assert.equal(url.reload.mock.callCount(), level === 'high' ? 0 : 1);
    assert.deepEqual(history.state, { other: 1 });
    assert.equal(qualitySource(), 'flag');
    assert.equal(browserFrame(1, { ...pageQuality, source: qualitySource() }, {}), null);
  });
}

test('the drive menu clears a manual choice but keeps the automatic performance setting', async t => {
  const saved = new Map([['fogcity.quality', 'medium'], ['fogcity.quality.auto', 'low']]);
  const { start, drive, url, qualitySource, qualityLevel } = await menus(t, '?mute=1',
    { getItem: key => saved.get(key), removeItem: key => saved.delete(key) });
  assert.equal(start.value, 'medium');
  assert.equal(drive.value, 'medium');
  choose(drive, 'auto');
  assert.equal(url.search, '?mute=1');
  assert.equal(url.hash, '#drive');
  assert.equal(saved.has('fogcity.quality'), false);
  assert.equal(qualitySource(), 'auto');
  assert.equal(qualityLevel(url.search, 'NVIDIA'), 'low');
});

test('a start after the graphics stopped is lighter: the saved quality stays, and one picked in the menu counts at once', async t => {
  for (const kept of [true, false]) {
    const saved = new Map([['fogcity.quality', 'high']]), refuse = () => { throw new Error('blocked'); };
    const storage = kept ? { getItem: key => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value), removeItem: key => saved.delete(key) }
      : { getItem: refuse, setItem: refuse, removeItem: refuse };
    const first = await menus(t, '?mute=1&gpu=NVIDIA', storage);
    assert.deepEqual([first.pageQuality.level, first.pageQuality.lighter], ['high', false]);
    first.startLighter();
    assert.equal(first.url.search, '?mute=1&gpu=NVIDIA&quality=low');
    assert.equal(first.url.reload.mock.callCount(), 1);
    assert.deepEqual([history.state, saved.get('fogcity.quality')], [{ other: 1, fcLighter: { was: null } }, 'high']);
    const { start, drive, url, pageQuality } = await menus(t, first.url.search, storage, history.state); // (the page loads again)
    assert.deepEqual([pageQuality.level, pageQuality.lighter, start.value], ['low', true, 'low']);
    choose(drive, 'low'); // (the address says Low already: only the mark of the lighter start goes)
    assert.deepEqual([url.search, url.reload.mock.callCount(), history.state], [first.url.search, 1, { other: 1 }]);
    const last = await menus(t, url.search, storage, history.state);
    assert.deepEqual([last.pageQuality.level, last.pageQuality.lighter], ['low', false]);
    choose(last.start, 'high');
    assert.equal(last.url.searchParams.get('quality'), 'high');
  }
});
