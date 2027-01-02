// The game's own riders' requests (waterfront/fare-requests/index.js attachFareRequests) run in Node beside the drive
// core's (core/request-session.mjs), on the same fares, the same frames and the same fare run: a small page
// (tools/game-page.mjs) for its card, the page's `sticky-shift` and `sticky-shift-card` classes and `__sticky` set from
// the drive's fare run each frame, the drive's bus heard for the drop-off, its horn as the page's H key. What it emits,
// pays and says is kept here, not told to the drive, so the drive's career hears only the core's.
import { attachFareRequests } from '../../waterfront/fare-requests/index.js';
import { createPage } from './game-page.mjs';

/**
 * `host`: { storage, meter ({ read() }: the drive's wallet, read), on(fn, types) (the drive's bus), ground(x, z), get()
 * ({ fare }), state() (the loops' state), sticky(), current(), shiftCard() }.
 */
export function gameRequests(host) {
  const page = createPage();
  const listeners = {};
  page.define('Element', function Element() {});
  page.define('addEventListener', (type, fn) => { (listeners[type] ??= []).push(fn); });
  page.define('__sticky', { info: () => ({ shift: { current: host.current() } }) });
  const emitted = [], paid = [], said = [];
  let node = null, pops = 0;
  const ctx = {
    storage: host.storage,
    hud: { slot: (side, el) => { node = el; } },
    meter: { adjust: (id, cents) => { paid.push([id, cents]); return Promise.resolve(true); }, read: () => host.meter.read() },
    ground: host.ground,
    get: () => host.get(),
    state: () => host.state(),
    on: (fn, types) => host.on((e) => page.run(() => fn(e)), types),
    emit: (type, detail) => { emitted.push({ ...detail, type }); },
    notes: { note: (n) => { said.push(n); } },
    claimed: () => false,
  };
  const requests = page.run(() => attachFareRequests(ctx));
  node.animate = () => { pops++; };
  const classes = () => {
    page.document.body.classList.toggle('sticky-shift', Boolean(host.sticky()));
    page.document.body.classList.toggle('sticky-shift-card', Boolean(host.shiftCard()));
  };
  return {
    requests, emitted, paid, said,
    /** One loops frame (`f` as the drive's loops hand it). */
    frame(f) { page.run(() => { classes(); requests.frame(f); }); },
    /** The horn pressed: the page's H (index.js's keydown listener). */
    horn() { page.run(() => { for (const fn of listeners.keydown ?? []) fn({ key: 'h', repeat: false, altKey: false, ctrlKey: false, metaKey: false, target: page.document.body }); }); },
    /** The card as the page shows it: its words, tone (`--t`), glyph, met or missed, and its pops. */
    card() {
      const [top, goal] = node.children, [glyph, title, value] = top.children;
      return node.hidden ? null : { title: title.textContent, value: value.textContent, goal: goal.textContent, glyph: glyph.textContent, tone: node.style['--t'],
        met: node.classList.contains('met'), missed: node.classList.contains('missed'), pops };
    },
  };
}
