// The web game's own playground page, untouched, on a stand-in page: waterfront/playground/index.js
// attachPlayground, as main.js attaches it, fed what main.js's `get()` would hand it each frame
// (here: the drive core's car after each tick) and the camera where the core's playground looks.
// visionos/tests/playground.spec-node.mjs holds core/playground.mjs to it tick by tick.
//
// The stand-in page is the fare run's (game-fare-run.mjs: elements made, appended, found by id, tag
// and class, their words, classes and style), with nested markup read from innerHTML, a canvas
// whose drawing goes nowhere (the badges', the offer's icon, the small and the city map's), keys
// pressed as the page hears them, a controller whose X the test holds down (loops/hold-stop.js reads
// it), a clock (performance.now) and animation frames that run only when the test moves the clock
// on, and storage. Nothing else of a browser.
import * as T from 'three';
import { Element as PageElement, Text } from './game-fare-run.mjs';
import { attachPlayground } from '../../waterfront/playground/index.js';
import { holding } from '../../waterfront/key-names.mjs';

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

/** The fare run's element with nested markup: innerHTML makes the elements and words it names, as a page reads them. */
class Element extends PageElement {
  set innerHTML(html) {
    this.replaceChildren();
    const stack = [this];
    for (const [, close, tag, attrs, self, text] of String(html).matchAll(/<(\/)?([a-zA-Z][\w-]*)([^>]*?)(\/)?>|([^<]+)/g)) {
      const top = stack.at(-1);
      if (text !== undefined) { top.append(new Text(text)); continue; }
      if (close) { if (stack.length > 1) stack.pop(); continue; }
      const e = this.page.make(tag.toLowerCase());
      for (const [, k, v] of attrs.matchAll(/([\w-:]+)="([^"]*)"/g)) {
        if (k === 'class') e.className = v; else if (k === 'id') e.id = v; else e.setAttribute(k, v);
      }
      top.append(e);
      if (!self) stack.push(e);
    }
  }
  get innerHTML() { return ''; }
  getBoundingClientRect() { return { left: 0, top: 0, width: this.width ?? 0, height: this.height ?? 0, right: this.width ?? 0, bottom: this.height ?? 0 }; }
  addEventListener() {}
  removeEventListener() {}
  get offsetParent() { return null; }
  get offsetHeight() { return 0; }
  closest() { return null; }
  contains(n) { while (n) { if (n === this) return true; n = n.parentNode; } return false; }
}

/**
 * A stand-in page with the game's playground attached. `look()` gives what main.js's `get()` would
 * ({ mode, car, fare, ..., and `raceBusy`, what race/index.js's locked() says, unless a `race` is
 * handed in); `world`, `roads` and `ground` the game's city; `ms` the page clock as it attaches.
 * Returns { frame(ms, eye, main) (`main()` first, as main.js's frame, which reads the controller;
 * then the camera put at `eye` { x, y, z, fx, fz } and the animation frames at that time),
 * press(key), holdX(down) (the controller's X held down or let go; the first call plugs the
 * controller in), api (globalThis.__fogPlayground), places (act.place's poses and options),
 * offer(), card() (the card's words), runBox(), count(), toast(), arrow(), hold(), device(),
 * warnings, storage }.
 */
export function gamePlayground(look, { world, roads, ground, race = null }, ms = 0) {
  const page = {};
  const make = (tag) => {
    const e = new Element(tag, page);
    if (tag === 'canvas') { const ctx = blankContext(); e.width = 300; e.height = 150; e.getContext = () => ctx; }
    return e;
  };
  page.make = make;
  page.root = make('html');
  const head = make('head'), body = make('body');
  page.root.append(head, body);
  const document = {
    head, body, hidden: false, activeElement: null,
    createElement: make, createTextNode: (text) => new Text(text),
    createDocumentFragment: () => make('fragment'),
    getElementById: (id) => [...page.root._all()].find((e) => e.id === id) ?? null,
    querySelector: (selector) => page.root.querySelector(selector),
    querySelectorAll: (selector) => page.root.querySelectorAll(selector),
  };
  let now = ms, frames = [];
  const listeners = { keydown: [] };
  const warnings = [], places = [];
  const kept = new Map();
  const storage = { getItem: (k) => (kept.has(k) ? kept.get(k) : null), setItem: (k, v) => { kept.set(k, String(v)); }, removeItem: (k) => { kept.delete(k); } };
  // (a controller with no buttons down until the test holds X: none plugged in until then)
  let pad = null;
  const stand = {
    document, location: { search: '' }, performance: { now: () => now }, localStorage: storage, devicePixelRatio: 1,
    navigator: { getGamepads: () => (pad ? [pad] : []) },
    matchMedia: () => ({ matches: false, addEventListener() {} }),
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
  const act = { place: (p, opts = {}) => { places.push({ ms: now, p, opts }); return true; }, drive: () => 'no-way', cancelDrive() {}, travel: () => false, callOffPickup() {}, letGo: () => null };
  const api = within(() => attachPlayground({ scene: new T.Scene(), roads, world, ground, camera, race: race ?? { locked: () => Boolean(look().raceBusy) }, get: look, act, geography: { world, roads } }));
  const $ = (id) => document.getElementById(id);
  const words = (el) => (el ? el.textContent : null);
  return {
    api, places, warnings, storage, kept,
    /** One drawn frame at `at` (ms): `main()` first (main.js's frame), then the camera at `eye` looking along (fx, fz) and the animation frames asked for. */
    frame(at, eye, main = null) {
      within(() => {
        now = at;
        // (main.js's frame is the first of the frame's callbacks: what it asks a frame for runs in the next one, before the playground's)
        const run = frames;
        frames = [];
        main?.();
        camera.position.set(eye.x, eye.y ?? 0, eye.z);
        camera.lookAt(eye.x + eye.fx, eye.y ?? 0, eye.z + eye.fz);
        camera.updateMatrixWorld(true);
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
    /** The controller's X held down (true) or let go (false), as loops/hold-stop.js reads it (button 2). */
    holdX(down) {
      pad ??= { connected: true, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
      pad.buttons[2] = { pressed: down, value: down ? 1 : 0 };
    },
    /** What the page names its keys by now (key-names.mjs holding: 'keys', 'pad' or 'touch'), at its clock. */
    device: () => within(() => holding()),
    /** The offer at the edge while it shows: its name, its second line (and whether it is hidden), its key's words, its colour. */
    offer() {
      const o = $('pg-offer');
      if (!o || o.hidden) return null;
      const [, span, key] = o.children, [name, goal] = span.children;
      return { name: words(name), goal: words(goal), goalHidden: goal.hidden, key: words(key), colour: o.style.getPropertyValue('--t') };
    },
    /** The card up now: its words in order (the kick, the score or the headline, the medal, the lines, the buttons' row), or null. */
    card() {
      const c = document.querySelector('.pg-card');
      if (!c) return null;
      return { result: c.classList.contains('pg-result'), colour: c.style.getPropertyValue('--k'), parts: c.children.map((e) => ({ tag: e.tagName.toLowerCase(), cls: e.className, text: words(e) })) };
    },
    /** The run box while it shows: the clock, whether it is urgent, the lines, the gauge (null while hidden), the bar's width, Stop. */
    runBox() {
      const r = $('pg-run');
      if (!r || r.hidden) return null;
      const [clk, lines, gauge, bar, stop] = r.children;
      const [label, mbar] = gauge.children;
      return { clock: words(clk), urgent: clk.classList.contains('urgent'), lines: words(lines),
        meter: gauge.hidden ? null : { label: words(label), width: mbar.children[0].style.width, hot: gauge.classList.contains('hot'), tone: mbar.children[0].style.background || null },
        bar: bar.children[0].style.width, stop: words(stop) };
    },
    /** The count while it shows: the number (or GO!) and what to do (null while hidden). */
    count: () => { const c = $('pg-count'); if (!c || c.hidden) return null; const [no, task] = c.children; return { text: words(no), task: task.hidden ? null : words(task) }; },
    toast: () => { const t = $('pg-toast'); return t && t.style.opacity === '1' ? t.textContent : null; },
    arrow: () => { const a = $('pg-arrow'); return a && !a.hidden ? { words: words(a.querySelector('span')), turn: a.querySelector('svg').style.transform ?? null, way: a.classList.contains('way') } : null; },
    /** loops/hold-stop.js's line while it shows: its words and how full its bar is (scaleX). */
    hold: () => { const h = $('hold-stop'); if (!h || h.hidden) return null; const [fill, line] = h.children; return { words: words(line), part: Number(String(fill.style.transform ?? 'scaleX(0)').match(/scaleX\((.*)\)/)?.[1] ?? 0) }; },
  };
}
