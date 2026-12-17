// The web game's own playground page, untouched, on a stand-in page: waterfront/playground/index.js
// attachPlayground, as main.js attaches it, fed what main.js's `get()` would hand it each frame
// (here: the drive core's car after each tick) and the camera where the core's playground looks.
// visionos/tests/playground.spec-node.mjs holds core/playground.mjs to it tick by tick.
//
// The stand-in page is the fare run's (game-fare-run.mjs: elements made, appended, found by id, tag
// and class, their words, classes and style), with a canvas whose drawing goes nowhere (the badges'
// and the map's), keys pressed as the page hears them, a clock (performance.now) and animation
// frames that run only when the test moves the clock on, and storage. Nothing else of a browser.
import * as T from 'three';
import { Element, Text } from './game-fare-run.mjs';
import { attachPlayground } from '../../waterfront/playground/index.js';

/** A 2D context that takes every call and draws nothing; text is 20 px a letter wide. */
function blankContext() {
  return new Proxy({}, {
    get(target, key) {
      if (key in target) return target[key];
      if (key === 'measureText') return (s) => ({ width: String(s).length * 20 });
      if (key === 'getImageData' || key === 'createImageData') return (x, y, w = 1, h = 1) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) });
      if (key === 'createLinearGradient' || key === 'createRadialGradient' || key === 'createPattern') return () => ({ addColorStop() {} });
      return () => {};
    },
    set(target, key, value) { target[key] = value; return true; },
  });
}

/**
 * A stand-in page with the game's playground attached. `look()` gives what main.js's `get()` would
 * ({ mode, car, fare, ..., and `raceBusy`, what race/index.js's locked() says, unless a `race` is
 * handed in); `world`, `roads` and `ground` the game's city; `ms` the page clock as
 * it attaches. Returns { frame(ms, eye) (the camera put at `eye` { x, y, z, fx, fz }, then the
 * animation frames at that time), press(key), api (globalThis.__fogPlayground), places (act.place's
 * poses), card() (the card's words), runBox(), count(), toast(), arrow(), warnings, storage }.
 */
export function gamePlayground(look, { world, roads, ground, race = null }, ms = 0) {
  const page = {};
  const make = (tag) => {
    const e = new Element(tag, page);
    if (tag === 'canvas') { const ctx = blankContext(); e.width = 300; e.height = 150; e.getContext = () => ctx; e.getBoundingClientRect = () => ({ left: 0, top: 0, width: e.width, height: e.height }); e.addEventListener = () => {}; }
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
  const listeners = { keydown: [] };
  const warnings = [], places = [];
  const kept = new Map();
  const storage = { getItem: (k) => (kept.has(k) ? kept.get(k) : null), setItem: (k, v) => { kept.set(k, String(v)); }, removeItem: (k) => { kept.delete(k); } };
  const stand = {
    document, location: { search: '' }, performance: { now: () => now }, localStorage: storage, devicePixelRatio: 1,
    requestAnimationFrame: (cb) => { frames.push(cb); return frames.length; },
    addEventListener: (type, fn) => { (listeners[type] ??= []).push(fn); },
  };
  const within = (fn) => {
    const saved = {}, warn = console.warn, error = console.error;
    for (const k of Object.keys(stand)) { saved[k] = Object.getOwnPropertyDescriptor(globalThis, k); Object.defineProperty(globalThis, k, { value: stand[k], configurable: true, writable: true }); }
    console.warn = (...args) => { warnings.push(args.map((a) => (a instanceof Error ? a.stack : String(a))).join(' ')); };
    console.error = console.warn;
    try { return fn(); } finally {
      for (const k of Object.keys(stand)) { if (saved[k]) Object.defineProperty(globalThis, k, saved[k]); else delete globalThis[k]; }
      console.warn = warn; console.error = error;
    }
  };
  const camera = new T.PerspectiveCamera(56, 16 / 9, 0.1, 5000);
  const act = { place: (p) => { places.push({ ms: now, p }); return true; }, drive: () => ({ ok: false, message: '' }), cancelDrive() {}, travel: () => false };
  const api = within(() => attachPlayground({ scene: new T.Scene(), roads, world, ground, camera, race: race ?? { locked: () => Boolean(look().raceBusy) }, get: look, act, geography: { world, roads } }));
  const $ = (id) => document.getElementById(id);
  const words = (el) => (el ? el.textContent : null);
  const shownText = (el) => (el && !el.hidden ? el.textContent : null);
  return {
    api, places, warnings, storage, kept,
    /** One drawn frame at `at` (ms): the camera at `eye` looking along (fx, fz), then the animation frames asked for. */
    frame(at, eye) {
      within(() => {
        now = at;
        camera.position.set(eye.x, eye.y ?? 0, eye.z);
        camera.lookAt(eye.x + eye.fx, eye.y ?? 0, eye.z + eye.fz);
        camera.updateMatrixWorld(true);
        const run = frames;
        frames = [];
        for (const cb of run) cb(now);
      });
    },
    /** A key pressed as the page hears it (index.js's keydown listeners, in the order they were added). */
    press(key) {
      within(() => {
        const event = { key, repeat: false, target: { tagName: 'BODY' }, stopImmediatePropagation() { this.stopped = true; }, preventDefault() {} };
        for (const fn of listeners.keydown) { fn(event); if (event.stopped) break; }
      });
    },
    /** The card up now: its words in order (kick, title, line, meta, the medal, the buttons), or null. */
    card() {
      const c = document.querySelector('.pg-card');
      if (!c) return null;
      return { result: c.classList.contains('pg-result'), parts: c.children.map((e) => ({ tag: e.tagName.toLowerCase(), cls: e.className, text: words(e) })) };
    },
    /** The run box while it shows: its pieces' words in order, whether the clock is urgent, the bar's width. */
    runBox() {
      const r = $('pg-run');
      if (!r || r.hidden) return null;
      const [small, name, clk, lines, bar] = r.children;
      return { label: words(small), name: words(name), clock: words(clk), urgent: clk.classList.contains('urgent'), lines: words(lines), bar: bar?.children[0]?.style ?? null, stop: words(r.children[5]) };
    },
    count: () => shownText($('pg-count')),
    toast: () => { const t = $('pg-toast'); return t && t.style.opacity === '1' ? t.textContent : null; },
    arrow: () => { const a = $('pg-arrow'); return a && !a.hidden ? { words: words(a.querySelector('span')), turn: a.querySelector('svg').style.transform ?? null, way: a.classList.contains('way') } : null; },
  };
}
