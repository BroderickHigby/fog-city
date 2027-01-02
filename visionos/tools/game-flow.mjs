// The game's own free-roam flow (waterfront/flow/index.js attachFlow) in Node, for the tests and the kit's
// reference to run beside the drive core's flow-session.mjs: the same modules under the same glue, on a page
// small enough to read back what its card shows.
//
// The page: elements that keep their text, class names, dataset, style and children, a document that makes them
// and keeps the stylesheet, and an idle callback that is always idle (so the street index is whole at once, as
// the drive builds it). These globals stand only while attachFlow is made: after that the flow touches only its
// own elements, and other modules in the same process (the sound bank asks `typeof document`) see Node as it was.
import { attachFlow } from '../../waterfront/flow/index.js';

/** An element as view.js and loops/ui.js el() use one. `adds` counts each class name added (the card's pops). */
function element(tag) {
  const names = new Set();
  const adds = new Map();
  const node = {
    tagName: tag.toUpperCase(), id: '', textContent: '', hidden: false, children: [], dataset: {}, attributes: {}, adds,
    style: { transform: '', cssText: '', setProperty(k, v) { this[k] = v; } },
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
    setAttribute(k, v) { this.attributes[k] = String(v); },
    addEventListener() {},
    append(...kids) { for (const k of kids) this.children.push(k); },
  };
  return node;
}

/**
 * The game's flow, made as main.js attaches it: `host` { roads (the slice's street graph), storage (getItem,
 * setItem), meter ({ adjust(id, cents) }: the wallet) }. Returns { flow (attachFlow's API: frame, info, chain,
 * ...), card() (what its card shows, as the core's card() reads its own: view.info() and the multiplier's x1,
 * the pops and the moves' slide-ins), emitted (its `flow` events) }.
 */
export function gameFlow(host) {
  const kept = {
    document: Object.getOwnPropertyDescriptor(globalThis, 'document'),
    addEventListener: Object.getOwnPropertyDescriptor(globalThis, 'addEventListener'),
    requestIdleCallback: Object.getOwnPropertyDescriptor(globalThis, 'requestIdleCallback'),
  };
  const styles = new Map();
  let card = null;
  const emitted = [];
  const define = (k, v) => Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
  define('document', {
    hidden: false, head: { append: (s) => styles.set(s.id, s) },
    createElement: element, getElementById: (id) => styles.get(id) ?? null, addEventListener() {},
  });
  define('addEventListener', () => {});
  define('requestIdleCallback', (fn) => { fn({ didTimeout: false, timeRemaining: () => 1e9 }); return 0; });
  let flow;
  try {
    flow = attachFlow({
      roads: host.roads, storage: host.storage ?? null, meter: host.meter ?? null,
      hud: { slot: (side, node) => { card = node; }, shows: (node) => !node.hidden },
      notes: { note() {} }, emit: (kind, r) => emitted.push([kind, r]),
      get: () => { throw new Error('the test steps the flow with frame()'); }, state: () => null,
    });
  } finally {
    for (const [k, d] of Object.entries(kept)) { if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k]; }
  }
  // (view.js: node > [live > [top > [mult, pts span], bar, move], msg])
  const live = card.children[0], mult = live.children[0].children[0], move = live.children[2];
  const count = (n, names) => names.reduce((s, k) => s + (n.adds.get(k) ?? 0), 0);
  return {
    flow,
    emitted,
    card: () => ({ ...flow.info().view, x1: mult.classList.contains('x1'), pops: count(mult, ['pa', 'pb']), moves: count(move, ['ma', 'mb']) }),
  };
}
