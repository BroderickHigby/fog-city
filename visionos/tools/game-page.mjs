// A page small enough for the game's loops to run in Node (tools/game-career.mjs and the like): elements that keep
// their text, class names, dataset, style, attributes and children; a document that makes them, finds them by id and
// keeps the stylesheets; the page's clock, animation frames and idle callbacks under the test's hand. The globals stand
// only while the game's code runs (page.run(fn)): other modules in the same process (the sound bank asks
// `typeof document`) see Node as it was.

/** An element as loops/ui.js el(), chip.js, panel.js and hud-notes/index.js use one. */
export function element(tag, owner = null) {
  const names = new Set();
  const adds = new Map();
  const node = {
    tagName: String(tag).toUpperCase(), id: '', textContent: '', hidden: false, children: [], dataset: {}, attributes: {}, adds, parent: null,
    scrollTop: 0, tabIndex: 0, ownerDocument: owner,
    style: { transform: '', cssText: '', setProperty(k, v) { this[k] = v; }, getPropertyValue(k) { return this[k] ?? ''; } },
    get className() { return [...names].join(' '); },
    set className(v) { names.clear(); for (const n of String(v).split(/\s+/)) if (n) names.add(n); },
    classList: {
      add(...ns) { for (const n of ns) { names.add(n); adds.set(n, (adds.get(n) ?? 0) + 1); } },
      remove(...ns) { for (const n of ns) names.delete(n); },
      toggle(n, force) {
        const on = force === undefined ? !names.has(n) : Boolean(force);
        if (on) { if (!names.has(n)) adds.set(n, (adds.get(n) ?? 0) + 1); names.add(n); } else names.delete(n);
        return on;
      },
      contains: (n) => names.has(n),
    },
    get parentElement() { return this.parent; },
    get isConnected() { let n = this; while (n.parent) n = n.parent; return Boolean(n.root); },
    get firstChild() { return this.children[0] ?? null; },
    setAttribute(k, v) { this.attributes[k] = String(v); },
    getAttribute(k) { return this.attributes[k] ?? null; },
    removeAttribute(k) { delete this.attributes[k]; },
    hasAttribute(k) { return k in this.attributes; },
    toggleAttribute(k, force) { const on = force === undefined ? !(k in this.attributes) : Boolean(force); if (on) this.attributes[k] = ''; else delete this.attributes[k]; return on; },
    addEventListener() {}, removeEventListener() {},
    append(...kids) { for (const k of kids) { if (k === null || k === undefined) continue; if (typeof k === 'object') { k.parent?.children && k.remove(); k.parent = this; } this.children.push(k); } },
    prepend(...kids) { for (const k of kids.reverse()) { if (typeof k === 'object') { k.parent?.children && k.remove(); k.parent = this; } this.children.unshift(k); } },
    replaceChildren(...kids) { for (const k of this.children) if (typeof k === 'object') k.parent = null; this.children = []; this.append(...kids); },
    insertBefore(k, ref) { if (!ref || !this.children.includes(ref)) { this.append(k); return k; } k.parent?.children && k.remove(); k.parent = this; this.children.splice(this.children.indexOf(ref), 0, k); return k; },
    remove() { if (!this.parent) return; const at = this.parent.children.indexOf(this); if (at >= 0) this.parent.children.splice(at, 1); this.parent = null; },
    after(...kids) { if (!this.parent) return; const list = this.parent.children, at = list.indexOf(this); for (const k of kids) { k.parent = this.parent; } list.splice(at + 1, 0, ...kids); },
    before(...kids) { if (!this.parent) return; const list = this.parent.children, at = list.indexOf(this); for (const k of kids) { k.parent = this.parent; } list.splice(at, 0, ...kids); },
    contains(other) { for (let n = other; n; n = n.parent) if (n === this) return true; return false; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    closest() { return null; },
    focus() {}, blur() {}, click() {},
    scrollBy() {}, scrollTo() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }),
    getClientRects: () => [],
  };
  return node;
}

/** Every element under `node` (itself first). */
export function* under(node) {
  if (!node || typeof node !== 'object') return;
  yield node;
  for (const k of node.children ?? []) yield* under(k);
}

/**
 * A page: `page.document` (head, body, createElement, getElementById), `page.now` (ms, the page's performance.now(), set by
 * the test), `page.frame(ms)` (the animation frames asked for, run once each at `ms`, inside the page), and
 * `page.run(fn)`, which runs `fn` with the page's globals standing (document, performance, requestAnimationFrame,
 * cancelAnimationFrame, requestIdleCallback, addEventListener, matchMedia, navigator's gamepads, HTMLElement).
 */
export function createPage() {
  const page = { now: 0, frames: [], document: null };
  const doc = {
    hidden: false, activeElement: null,
    createElement: (tag) => element(tag, doc),
    createElementNS: (ns, tag) => element(tag, doc),
    createTextNode: (text) => ({ textContent: String(text) }),
    getElementById(id) {
      for (const root of [doc.head, doc.body]) for (const n of under(root)) if (n.id === id) return n;
      return null;
    },
    querySelector: () => null, querySelectorAll: () => [],
    addEventListener() {}, removeEventListener() {},
  };
  doc.head = element('head', doc); doc.head.root = true;
  doc.body = element('body', doc); doc.body.root = true;
  doc.activeElement = doc.body;
  page.document = doc;
  const globals = {
    document: doc,
    performance: { now: () => page.now },
    requestAnimationFrame: (fn) => { page.frames.push(fn); return page.frames.length; },
    cancelAnimationFrame: () => {},
    requestIdleCallback: (fn) => { fn({ didTimeout: false, timeRemaining: () => 1e9 }); return 0; },
    addEventListener: () => {}, removeEventListener: () => {},
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    HTMLElement: function HTMLElement() {},
  };
  /** Another global for the game's code (its hooks: fogCityProgress, __fogPlayground ...). */
  page.define = (k, v) => { globals[k] = v; };
  page.run = (fn) => {
    const kept = Object.fromEntries(Object.keys(globals).map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
    for (const [k, v] of Object.entries(globals)) Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
    try { return fn(); } finally {
      for (const [k, d] of Object.entries(kept)) { if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k]; }
    }
  };
  /** Run the animation frames asked for so far, once each, at `ms` (a frame asks again for the next). */
  page.frame = (ms) => {
    page.now = ms;
    const due = page.frames;
    page.frames = [];
    page.run(() => { for (const fn of due) fn(ms); });
  };
  return page;
}
