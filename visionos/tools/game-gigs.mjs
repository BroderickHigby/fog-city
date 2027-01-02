// The game's own gigs (waterfront/gigs/index.js attachGigs) with their own tracker line (tracker.js createTracker) in Node, for
// the tests to run beside the drive core's gigs-session.mjs: the same modules under the same glue, on a page small enough to
// read back what the line shows (tools/game-page.mjs), with the page's hooks (`__fogLoops`, `__fogPlayground`) standing for
// what the drive offers. The lights are counted where tracker.js plays them (its idle animations' play()).
import { attachGigs } from '../../waterfront/gigs/index.js';
import { SIZE_NAME } from '../../waterfront/gigs/templates.mjs';
import { TONES } from '../../waterfront/loops/ui.js';
import { createPage } from './game-page.mjs';

/**
 * The game's gigs, made as loops/index.js attaches them. `host`: { storage, meter ({ adjust }), on(fn, types) (the drive's bus),
 * modules() (the loops attached), playground ({ list(), state() } or null), car() ({ x, z }), roads, shows(cls) (hud.js
 * shows(tracker.node, cls)) }. Returns { gigs (its API), node (the tracker's button), line() (what the line shows, as the core's
 * tracker text(), but `scale` as the fill's transform, 'scaleX(0.500)': { size, name, word, title, count, done, single, scale, tone,
 * glows, pops, rises, up, came } or null), paid (the wallet's
 * lines: [id, cents]), said (its notes), emitted (its 'gig' events), frame(f, behind) (behind: the column's data-behind on the
 * line's node, set before the frame), leave() (the page hidden: the record written) }.
 */
export function gameGigs(host) {
  const page = createPage();
  const paid = [], said = [], emitted = [];
  // (tracker.js makes each light once, `node.animate(frames, options)` then `a.cancel()`, and plays it with `a.cancel(); a.play();`)
  const make = page.document.createElement;
  page.document.createElement = (tag) => {
    const node = make(tag);
    node.plays = 0;
    node.animate = () => ({ cancel() {}, play() { node.plays++; } });
    return node;
  };
  let leaving = null;
  page.define('__fogLoops', { modules: () => host.modules?.() ?? [] });
  page.define('__fogPlayground', host.playground ?? undefined);
  page.define('addEventListener', (type, fn) => { if (type === 'pagehide') leaving = fn; });
  const hudNode = { hidden: false };
  const made = page.run(() => {
    let node = null;
    const ctx = {
      storage: host.storage ?? null, roads: host.roads ?? null,
      get: () => ({ car: host.car?.() ?? null }),
      on: (fn, types) => host.on((e) => page.run(() => fn(e)), types),
      emit: (type, detail) => emitted.push({ type, ...detail }),
      notes: { note: (n) => said.push(n) },
      meter: { adjust: (id, cents) => { paid.push([id, cents]); return host.meter?.adjust?.(id, cents); } },
      hud: { slot: (where, n) => { node = n; }, shows: (n, cls) => Boolean(host.shows?.(cls)) },
      $: (id) => (id === 'hud' ? hudNode : null),
    };
    const gigs = attachGigs(ctx);
    return { gigs, node: () => node };
  });
  const node = made.node();
  // (each time a line comes up, read off the page as a frame brings up a row (`.one` with another `.on`, or `.one` where there was
  // none), and the plays of that row's lights as that frame began)
  let ups = 0, came = { glows: 0, pops: 0, rises: 0 };
  const onRow = () => (node.classList.contains('one') ? node.children.find((c) => c.classList.contains('on')) ?? null : null);
  const plays = (row) => ({ glows: row.children[0].plays, pops: row.children[4].plays, rises: row.children[3].plays });
  // (tracker.js: button#gigs-tracker > span.gt-line[data-size] > [i.gt-glow, em.gt-name, em.gt-tag, span.gt-title, b.gt-count, span.gt-bar > i])
  const line = () => {
    if (!node.classList.contains('one')) return null;
    const row = node.children.find((c) => c.classList.contains('on'));
    if (!row) return null;
    const [glow, name, tag, title, count, bar] = row.children;
    const fill = bar.children[0];
    const done = row.classList.contains('done');
    // (the name the core gives is the size's: the page's em says "Gig" on every row)
    void name;
    return { size: row.dataset.size, name: SIZE_NAME[row.dataset.size], word: tag.textContent, title: title.textContent, count: count.textContent, done, single: row.classList.contains('single'),
      scale: fill.style.transform, tone: done ? TONES.mint : row.style['--size'], glows: glow.plays, pops: count.plays, rises: title.plays, up: ups, came: { ...came } };
  };
  return {
    gigs: made.gigs,
    node,
    line,
    paid, said, emitted,
    /** index.js offer(): what the next deal would see, read from the page's hooks. */
    offer: () => page.run(() => made.gigs.offer()),
    /** index.js info(), without the tracker's click (clickable, phone: the headset has no Gigs page to open). */
    info: () => page.run(() => { const i = made.gigs.info(); const { clickable, phone, ...tracker } = i.tracker; void clickable; void phone; return { ...i, tracker }; }),
    frame(f, behind = false) {
      node.toggleAttribute('data-behind', Boolean(behind));
      const before = onRow(), began = node.children.map(plays);
      page.run(() => made.gigs.frame(f));
      const after = onRow();
      if (after && after !== before) { ups++; came = began[node.children.indexOf(after)]; }
    },
    leave() { page.run(() => leaving?.()); },
  };
}
