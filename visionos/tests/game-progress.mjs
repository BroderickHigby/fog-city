// The web game's own garage glue, untouched, on a stand-in page: waterfront/progress/index.js
// startProgress, as main.js starts it once the taximeter and the race are there, fed the drive
// core's car after each tick. visionos/tests/progress.spec-node.mjs holds core/progress-session.mjs
// to it: the garage marker's opening, the race's upgraded tune, the stories at the line and the
// result card's rows.
//
// The stand-in page is the fare run's (game-fare-run.mjs: elements made, appended and found), with
// a canvas whose drawing goes nowhere (the marker's tag), a clock (performance.now) and animation
// frames that run only when the test moves the clock on, and storage. The garage screen itself
// (garage-view.js) draws its turntable with WebGL, which Node has not: a stand-in garage records
// each time the page opens it, and is open until the test closes it.
import * as T from 'three';
import { Element, Text } from './game-fare-run.mjs';

let pages = 0;
import { createTaximeter } from '../../waterfront/taximeter.mjs';

/** A 2D context that takes every call and draws nothing. */
function blankContext() {
  return new Proxy({}, {
    get(target, key) {
      if (key in target) return target[key];
      if (key === 'measureText') return (s) => ({ width: String(s).length * 20 });
      return () => {};
    },
    set(target, key, value) { target[key] = value; return true; },
  });
}

/**
 * The game's progress on a stand-in page. `car()` gives the player's car (the drive core's), `busy()`
 * whether the race is on (race/index.js active()), `ground(x, z)` the ground. Returns { frame(ms) (the
 * animation frames at that time), api (globalThis.fogCityProgress), hook (globalThis.__fogCityProgress),
 * garage (the stand-in screen: opens, open, close()), storage, kept, warnings }.
 */
export async function gameProgress({ car, busy, ground, ms = 0 }) {
  // (index.js keeps one core a page, `let core = null`: each stand-in page loads the module afresh)
  const { startProgress, progressCore } = await import('../../waterfront/progress/index.js?page=' + ++pages);
  const page = {};
  const make = (tag) => {
    const e = new Element(tag, page);
    if (tag === 'canvas') { const ctx = blankContext(); e.width = 300; e.height = 150; e.getContext = () => ctx; }
    return e;
  };
  page.root = make('html');
  const head = make('head'), body = make('body');
  page.root.append(head, body);
  const document = {
    head, body, hidden: false,
    createElement: make, createTextNode: (text) => new Text(text),
    getElementById: (id) => [...page.root._all()].find((e) => e.id === id) ?? null,
    querySelector: (selector) => page.root.querySelector(selector),
  };
  let now = ms, frames = [];
  const warnings = [];
  const kept = new Map();
  const storage = { getItem: (k) => (kept.has(k) ? kept.get(k) : null), setItem: (k, v) => { kept.set(k, String(v)); }, removeItem: (k) => { kept.delete(k); } };
  const stand = {
    document, location: { search: '' }, performance: { now: () => now }, localStorage: storage,
    requestAnimationFrame: (cb) => { frames.push(cb); return frames.length; },
  };
  const within = (fn) => {
    const saved = {}, warn = console.warn;
    for (const k of Object.keys(stand)) { saved[k] = Object.getOwnPropertyDescriptor(globalThis, k); Object.defineProperty(globalThis, k, { value: stand[k], configurable: true, writable: true }); }
    console.warn = (...args) => { warnings.push(args.map((a) => (a instanceof Error ? a.stack : String(a))).join(' ')); };
    try { return fn(); } finally {
      for (const k of Object.keys(stand)) { if (saved[k]) Object.defineProperty(globalThis, k, saved[k]); else delete globalThis[k]; }
      console.warn = warn;
    }
  };
  // (the screen: progress/index.js openGarage makes it once, `c.garage ??= createGarage(...)`)
  const garage = { opens: 0, shown: false, tabs: [], open(tab) { this.opens++; this.shown = true; this.tabs.push(tab); }, close() { this.shown = false; }, isOpen() { return this.shown; }, setContext() {} };
  const meter = within(() => createTaximeter(storage, () => 'trip'));
  within(() => { progressCore(meter).garage = garage; });
  const race = { active: () => Boolean(busy()), courses: () => [] };
  const api = within(() => startProgress({ meter, race, car, scene: new T.Scene(), ground, params: new URLSearchParams(''), vehicle: () => 'taxi' }));
  const hook = globalThis.__fogCityProgress;
  return {
    api, hook, garage, storage, kept, warnings,
    /** The animation frames asked for, at `at` (ms). */
    frame(at) {
      within(() => {
        now = at;
        const run = frames;
        frames = [];
        for (const cb of run) cb(now);
      });
    },
    within,
  };
}
