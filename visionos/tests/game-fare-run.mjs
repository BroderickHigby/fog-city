// The web game's own fare run pages, untouched, on a stand-in page: waterfront/sticky/index.js
// attachSticky and waterfront/lively-fares/index.js attachLivelyFares, as main.js attaches them,
// fed what main.js's `get()` would hand them each frame (here: the drive core's state after each
// tick). visionos/tests/fare-run.spec-node.mjs holds core/fare-run.mjs to them tick by tick.
//
// The stand-in page has just what the two modules touch: elements made, appended, found by id, tag
// and class, their words, classes, style and data; a clock (performance.now), timers and animation
// frames that run only when the test moves the clock on; and storage. Nothing else of a browser.
// What main.js puts on the page beside them stands in too: the bump meter the sticky reads a ride's
// bumps and tip from at its pay (`globalThis.__fogBumps`, waterfront/bumps: here the drive core's
// own, held to the page's by its own test), and main.js's calls into the sticky (`stopShift` when
// the player lets a rider out: `page.run`).
import { attachSticky } from '../../waterfront/sticky/index.js';
import { attachLivelyFares } from '../../waterfront/lively-fares/index.js';

export class Text {
  constructor(text) { this.data = String(text); this.parentNode = null; }
  get textContent() { return this.data; }
  set textContent(v) { this.data = String(v); }
  remove() { this.parentNode?._take(this); }
}

export class Element {
  constructor(tag, page) {
    this.tagName = tag.toUpperCase(); this.page = page; this.parentNode = null; this.childNodes = [];
    this.id = ''; this.className = ''; this.hidden = false; this.dataset = {}; this.attributes = {};
    const props = {};
    this.style = { setProperty: (k, v) => { props[k] = v; }, getPropertyValue: (k) => props[k] ?? '', removeProperty: (k) => { delete props[k]; } };
  }
  get classList() {
    const list = () => this.className.split(/\s+/).filter(Boolean);
    return {
      add: (...names) => { this.className = [...new Set([...list(), ...names])].join(' '); },
      remove: (...names) => { this.className = list().filter((n) => !names.includes(n)).join(' '); },
      contains: (name) => list().includes(name),
      toggle: (name, on) => { const has = list().includes(name), want = on ?? !has; if (want && !has) this.classList.add(name); if (!want && has) this.classList.remove(name); return want; },
    };
  }
  get children() { return this.childNodes.filter((n) => n instanceof Element); }
  get firstElementChild() { return this.children[0] ?? null; }
  get lastElementChild() { return this.children.at(-1) ?? null; }
  get offsetWidth() { return 0; }
  get isConnected() { let n = this; while (n.parentNode) n = n.parentNode; return n === this.page.root; }
  get textContent() { return this.childNodes.map((n) => n.textContent).join(''); }
  set textContent(v) { this.replaceChildren(new Text(v)); }
  set innerHTML(html) {
    // (only what the sticky's arrow sets: its top-level elements, by tag)
    this.replaceChildren();
    for (const [, tag] of String(html).matchAll(/<([a-z]+)[^>]*>(?:[\s\S]*?)<\/\1>/g)) this.append(new Element(tag, this.page));
  }
  _wrap(n) { return n instanceof Element || n instanceof Text ? n : new Text(n); }
  _take(n) { const i = this.childNodes.indexOf(n); if (i >= 0) this.childNodes.splice(i, 1); n.parentNode = null; }
  _put(nodes, at) {
    const list = nodes.map((n) => this._wrap(n));
    for (const n of list) n.parentNode?._take(n);
    this.childNodes.splice(at, 0, ...list);
    for (const n of list) n.parentNode = this;
  }
  append(...nodes) { this._put(nodes, this.childNodes.length); }
  prepend(...nodes) { this._put(nodes, 0); }
  before(...nodes) { const p = this.parentNode; if (p) p._put(nodes, p.childNodes.indexOf(this)); }
  remove() { this.parentNode?._take(this); }
  replaceChildren(...nodes) { for (const n of [...this.childNodes]) this._take(n); this.append(...nodes); }
  setAttribute(k, v) { this.attributes[k] = String(v); }
  getAttribute(k) { return this.attributes[k] ?? null; }
  focus() {}
  *_all() { for (const n of this.children) { yield n; yield* n._all(); } }
  _matches(simple) {
    return simple.split(/(?=[#.])/).every((part) => part.startsWith('#') ? this.id === part.slice(1)
      : part.startsWith('.') ? this.classList.contains(part.slice(1)) : this.tagName === part.toUpperCase());
  }
  querySelectorAll(selector) {
    const steps = selector.trim().split(/\s+/);
    let found = [this];
    for (const step of steps) found = [...new Set(found.flatMap((n) => [...n._all()].filter((e) => e._matches(step))))];
    return found;
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
}

/**
 * A stand-in page with the two fare run modules attached. `look()` gives what main.js's `get()`
 * would ({ mode, car, fare, target, receipt, hail, waiting, rider, vehicles }); `ms` the page clock
 * as they attach; `bumps` the bump meter main.js attaches ({ count(trip), tip(trip) }, or null).
 * Returns { frame(ms) (timers due, then the animation frames, at that time), run(fn) (main.js's
 * own call into the page, at the page's clock), sticky, lively (their APIs), panel() (the fare
 * panel's words, null while hidden), shown() (the lively layer's caption, tip, rating and next
 * fare's tag while each shows), card() (the shift's card's words), note() (the note at the top a
 * shift ends with when no card fits), asks and nexts (the frames' ms when act.requestRider and
 * act.nextRider were called), adjusts (meter.adjust's calls), nudges, warnings (anything either
 * module caught), storage }.
 */
export function gameFareRun(look, ms = 0, bumps = null) {
  const page = {};
  const make = (tag) => new Element(tag, page);
  page.root = make('html');
  const head = make('head'), body = make('body');
  page.root.append(head, body);
  // (main.js's page: the take-the-wheel button the sticky's ride along shows, and the caption line the lively layer speaks in)
  const take = make('button'); take.id = 'sticky-take'; take.hidden = true;
  const caption = make('div'); caption.id = 'lively-caption';
  body.append(take, caption);
  const document = {
    head, body, hidden: false,
    createElement: make, createTextNode: (text) => new Text(text),
    getElementById: (id) => [...page.root._all()].find((e) => e.id === id) ?? null,
    querySelector: (selector) => page.root.querySelector(selector),
  };
  let now = ms, seq = 0, frames = [];
  const timers = new Map();
  const warnings = [], asks = [], nexts = [], adjusts = [], nudges = [];
  const kept = new Map();
  const storage = { getItem: (k) => (kept.has(k) ? kept.get(k) : null), setItem: (k, v) => { kept.set(k, String(v)); }, removeItem: (k) => { kept.delete(k); } };
  const stand = {
    document, location: { search: '' }, performance: { now: () => now },
    requestAnimationFrame: (cb) => { frames.push(cb); return frames.length; },
    setTimeout: (fn, wait = 0) => { const id = ++seq; timers.set(id, { fn, due: now + (Number(wait) || 0), seq: id }); return id; },
    clearTimeout: (id) => { timers.delete(id); },
    __fogBumps: bumps ?? undefined,
    // (a headset is no phone: the shift's note shows, sticky/index.js showFinishNote)
    matchMedia: () => ({ matches: false }),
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
  const $ = (id) => document.getElementById(id);
  const race = { info: () => ({ phase: 'idle' }) };
  const meter = { adjust: (id, cents) => { adjusts.push({ ms: now, id, cents }); return Promise.resolve(); } };
  const get = () => ({ ...look(), walking: null, touringBaths: false, menuOpen: false });
  const act = {
    chooseMode() {}, closeMenu() {}, launchByTouch() {}, reserveParkRide() {}, startParkRide: () => false,
    requestRider: () => { asks.push(now); },
    nextRider: () => { nexts.push(now); },
    place: (p) => { nudges.push({ ms: now, p }); return false; },
    along: (d) => { nudges.push({ ms: now, d }); return null; },
  };
  const { sticky, lively } = within(() => ({
    sticky: attachSticky({ $, race, meter, roads: null, params: new URLSearchParams('opening=0'), touch: null, storage, get, act }),
    lively: attachLivelyFares({ params: new URLSearchParams(''), get: () => { const g = look(); return { mode: g.mode, fare: g.fare, rider: g.rider, target: g.target }; } }),
  }));
  const words = (el) => (el ? el.textContent : null);
  return {
    sticky, lively, asks, nexts, adjusts, nudges, warnings, storage, kept,
    /** main.js's own call into the page at the page's clock (its letRiderOut: `globalThis.__sticky?.stopShift?.()`). */
    run: (fn) => within(fn),
    /** One drawn frame at `ms`: the timers due by then, in order, then the animation frames asked for. */
    frame(at) {
      within(() => {
        now = at;
        for (;;) {
          const due = [...timers.values()].filter((t) => t.due <= now).sort((a, b) => a.due - b.due || a.seq - b.seq)[0];
          if (!due) break;
          timers.delete(due.seq);
          due.fn();
        }
        const run = frames;
        frames = [];
        for (const cb of run) cb(now);
      });
    },
    /**
     * The fare panel as the sticky's hud last wrote it, or null while it is hidden: with a rider in
     * the car its ride box (ride-box.mjs: the money, the combo and its times, the clock, the bar's
     * level and share, the move just made) and the rider's mood under it; with none, the move just
     * made and its combo.
     */
    panel() {
      const p = $('sticky-fare');
      if (!p || p.hidden) return null;
      const box = p.querySelector('.ride');
      if (box && box.parentNode === p) {
        const [row, bar, moves] = box.children, [cash, combo, clock] = row.children;
        const scale = /^scaleX\(([0-9.]+)\)$/.exec(bar.children[0].style.transform ?? '');
        return { ride: true, cash: words(cash), combo: words(combo), times: Number(combo.dataset.times), clock: words(clock), level: box.dataset.level,
          share: scale ? Number(scale[1]) : null, move: words(moves), mood: words(p.querySelector('.mood')) };
      }
      return { ride: false, combo: words(p.querySelector('.combo')), move: words(p.querySelector('.moves')) ?? '' };
    },
    /** What the lively layer shows: the caption (who, words), the tip pop, the rating and the next fare's tag, each while it is up. */
    shown() {
      const tip = $('lively-tip'), rating = $('lively-rating'), next = $('lively-next');
      const [who, said] = caption.children;
      const face = tip.children[0]?.querySelector('i');
      return {
        caption: who ? { who: words(who), text: words(said) } : null,
        tip: tip.classList.contains('on') ? { text: tip.childNodes[0]?.textContent ?? '', small: words(tip.children[0]), colour: face?.style.color ?? null } : null,
        rating: rating.classList.contains('on') ? { stars: words(rating.children[0]), word: rating.childNodes[1]?.textContent.trim() } : null,
        next: next.classList.contains('on') ? words(next) : null,
        bills: [...body._all()].filter((e) => e.classList.contains('lively-bill')).length,
      };
    },
    /** The shift's end card: its words in order, or null. */
    card() {
      const c = document.querySelector('.sticky-card');
      if (!c) return null;
      const [line, title] = c.children;
      return { line: words(line), title: title?.childNodes[0]?.textContent ?? null, best: words(title?.children[0]), fares: words(c.querySelector('.fares')) };
    },
    /** The note at the top a shift ends with when its card does not fit (sticky/index.js showFinishNote), or null. */
    note() {
      const n = $('sticky-finish-note');
      if (!n || !n.isConnected) return null;
      const [kicker, title, line] = n.children;
      return { kicker: kicker.hidden ? null : words(kicker), title: words(title), line: words(line) };
    },
  };
}
