import test from 'node:test';
import assert from 'node:assert/strict';
import { sanFranciscoTimePreset } from './art/presets.js';

test('automatic scene starts follow San Francisco local time through daylight saving changes', () => {
  for (const [utc, expected] of [
    ['2026-01-02T07:30Z','night'], ['2026-01-02T15:00Z','morning'],
    ['2026-07-02T13:00Z','morning'], ['2026-07-02T20:30Z','clear'],
    ['2026-07-03T02:00Z','blue-hour'], ['2026-07-03T03:00Z','night'],
  ]) assert.equal(sanFranciscoTimePreset(new Date(utc)), expected);
});

test('the guide offers guns only on the desktop site and in its Mac app; the controller rows are the owner\'s of 2026-12-25', async (t) => {
  const coarse = {matches:false};
  globalThis.matchMedia = () => coarse;
  t.after(() => { delete globalThis.matchMedia; delete globalThis.location; delete globalThis.document; });
  const { gunControlsAvailable, fillControlGuide } = await import('./start-menu.js');
  const node = () => ({ children: [], append(...items) { this.children.push(...items); } });
  const root = {dataset:{}};
  globalThis.document = {createDocumentFragment: node, createElement: node, documentElement: root};
  const container = {dataset:{}, replaceChildren(fragment) { this.sections = fragment.children; }};
  for (const [url, touch, expected, shell] of [
    ['https://fogcity.fun/', false, true],
    ['https://fogcity.fun/?guns=0', false, false],
    ['https://fogcity.fun/', true, false],
    ['fogcity-game://app/', false, false],
    ['fogcity-game://app/', false, false, 'ios'],
    ['fogcity-game://app/', false, false, 'mac-store'],
    // (the Mac app of fogcity.fun plays the same game as the website)
    ['fogcity-game://app/', false, true, 'mac'],
    ['fogcity-game://app/?guns=0', false, false, 'mac'],
  ]) {
    globalThis.location = new URL(url);
    root.dataset = shell ? {fogCityShell:shell} : {};
    coarse.matches = touch;
    const enabled = gunControlsAvailable(location.searchParams);
    assert.equal(enabled, expected, `${url} ${shell ?? ''}`);
    // (the controller's part shows with one plugged in)
    fillControlGuide(container, true, enabled, true);
    const sections = new Map(container.sections.map(({children:[title, list]}) => [title.textContent, list.children]));
    assert.equal(sections.has('Guns'), expected);
    const pad = new Map(sections.get('Controller').map(({children:[label, keys]}) => [label.textContent, keys.children[0].textContent]));
    // (A boosts, B drifts, Y is the door, with guns or without: pad-buttons.mjs)
    for (const [action, button] of [['Boost', 'A'], ['Drift', 'B'], ['Get out, or in', 'Y'], ['Sound horn', 'R3'], ['Find a fare', 'X'], ['Jump on foot', 'A']]) assert.equal(pad.get(action), button, action);
    for (const action of ['Pull or change a gun', 'Put it away', 'Aim', 'Shoot', 'Reload', 'Change the shot']) assert.equal(pad.has(action), expected, action);
  }
});

test('the start menu shows the controller\'s buttons once the browser names it, and drops them when it goes', async (t) => {
  let pads = [];
  const had = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { getGamepads: () => pads } });
  globalThis.matchMedia = () => ({ matches: false });
  t.after(() => { Object.defineProperty(globalThis, 'navigator', had); delete globalThis.matchMedia; delete globalThis.document; });
  const { fillControlGuide, keepControlGuide } = await import('./start-menu.js');
  const node = () => ({ children: [], append(...items) { this.children.push(...items); } });
  globalThis.document = { createDocumentFragment: node, createElement: node, documentElement: { dataset: {} } };
  const container = { dataset: {}, replaceChildren(fragment) { this.sections = fragment.children; } }, page = new EventTarget();
  const titles = () => container.sections.map(({ children: [title] }) => title.textContent);
  keepControlGuide(() => fillControlGuide(container, true), page);
  assert.ok(!titles().includes('Controller'), 'nothing is plugged in as the page opens');
  pads = [{ connected: true, buttons: [], axes: [] }];
  page.dispatchEvent(new Event('gamepadconnected'));
  assert.ok(titles().includes('Controller'));
  pads = [];
  page.dispatchEvent(new Event('gamepaddisconnected'));
  assert.ok(!titles().includes('Controller'));
});
