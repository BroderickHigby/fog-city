// waterfront/streets-driven: every block of San Francisco the player drives for the first time counts toward
// its street, its district and the city. Exploring is progress ("Marina 62% driven", "Every block of Lombard
// St"), the far side of the map has a reason, and each new block is an event that XP and gigs can use.
//
//   blocks.mjs   the road file as blocks: lengths, the gate across each block's middle, names, districts
//   closed.mjs   the few blocks no car can reach (they do not count)
//   detect.mjs   the rule: a block is driven when the car drives through its middle, along the street
//   tally.mjs    the numbers: streets, districts, the city, the milestones
//   tell.mjs     what a new block says (events, HUD notes) and pays
//   store.mjs    the record in localStorage ('fog-city-streets.v1')
//   page.js      the "Streets" page of the Career panel
//
// The HUD has no permanent element of this module: it speaks through the notes only. Nothing counts while the
// autopilot drives, on foot, on a streetcar, riding along or in free flight; a race, a fare and a Playground run
// count like free roam (the player drives). The lookup is built in idle time after attach (about 100 ms of work
// in slices of 3 ms), and the count starts when it is ready.
//
// For the map layer of the next wave (globalThis.__fogLoops.module('streets')):
//   isDriven(id)   true when the block with this edge id (`c<CNN>`, ctx.roads.edges[].id) is driven
//   driven()       the ids of all driven blocks (a new array; call it on a change, not every frame)
//   version()      a counter that goes up on every change: redraw when it differs from the one you drew
//   stats()        { ready, version, city: { percent, metres, driven, blocks, drivenBlocks, reached },
//                    streets: { total, started, done }, districts: { total, done, list: [{ id, name, percent,
//                    metres, driven, blocks, drivenBlocks, done, reached }] } }; metres are street metres
//   counts(id)     false for an edge that is no block of the count (walk-only, or on the closed list)
// Before the lookup is ready isDriven() is false, driven() is [] and stats().ready is false. A `street` event
// ({ id, name, district, metres, newName }) is emitted for every new block, so a layer can also draw as they come
// (`name` is '' for a block with no real name: the road file's "Unnamed 42" counts for the percent only).
import { addStyle, count, el, money } from '../loops/ui.js';
import { createBlocks } from './blocks.mjs';
import { CLOSED } from './closed.mjs';
import { createDetector } from './detect.mjs';
import { cityPercentText } from './rules.mjs';
import { createStreetStore } from './store.mjs';
import { createTally } from './tally.mjs';
import { tellBlock } from './tell.mjs';
import { PAGE_CSS, renderStreetsPage } from './page.js';

/** The longest piece of the build in one go, ms, and the wait for an idle moment before it runs anyway. */
const SLICE_MS = 3, IDLE_WAIT_MS = 120;
/** The record is written at most this often, ms (and when the page is hidden or left). */
const SAVE_MS = 2000;

export function attachStreets(ctx) {
  const roads = ctx.roads ?? ctx.geography?.roads;
  if (!roads?.edges?.length) return null;
  const store = createStreetStore(ctx.storage ?? null);
  const blocks = createBlocks(roads, ctx.geography?.districts ?? null, { closed: CLOSED });
  let tally = null, detector = null, last = null, saves = 0, dirty = false, timer = 0;

  // ---------------------------------------------------------------- the lookup, built in idle slices
  const idle = globalThis.requestIdleCallback ? (fn) => globalThis.requestIdleCallback(fn, { timeout: IDLE_WAIT_MS }) : (fn) => setTimeout(fn, 30);
  function build() {
    const t0 = performance.now();
    try { while (!blocks.ready && performance.now() - t0 < SLICE_MS) blocks.step(); }
    catch (error) { console.warn('[streets] the road lookup failed', error); return; }
    if (!blocks.ready) { idle(build); return; }
    tally = createTally(blocks);
    tally.load(store.read());
    detector = createDetector(blocks, tally.flags);
  }
  idle(build);

  // ---------------------------------------------------------------- the record
  // (a save packs every driven block: up to about 1.4 ms for the whole city, so it waits for an idle moment)
  function save() {
    timer = 0;
    if (!dirty || !tally) return;
    dirty = false;
    if (store.write(tally.snapshot())) saves++;
  }
  function saveNow() { if (timer) clearTimeout(timer); save(); }
  function changed() { dirty = true; if (!timer) timer = setTimeout(() => idle(save), SAVE_MS); }
  globalThis.addEventListener?.('pagehide', saveNow);
  globalThis.document?.addEventListener?.('visibilitychange', () => { if (document.visibilityState === 'hidden') saveNow(); });

  // ---------------------------------------------------------------- a new block
  function counted(index) {
    const news = tally.add(index);
    if (!news) return;
    last = news;
    changed();
    const out = tellBlock(news, tally.stats(), { money, count });
    for (const e of out.events) ctx.emit(e.type, e.detail);
    for (const n of out.notes) ctx.notes.note(n);
    for (const p of out.pay) { try { Promise.resolve(ctx.meter?.adjust?.(p.id, p.cents)).catch(() => {}); } catch { /* no wallet: the milestone still counts */ } }
  }

  function frame(f) {
    if (!detector) return;
    const g = f.g, car = g.car;
    const driving = f.state.driving && !g.autopilot && Boolean(car);
    const n = detector.step(f.ticks, driving, driving ? car.x : 0, driving ? car.z : 0, driving ? car.speed : 0);
    for (let k = 0; k < n; k++) counted(detector.hit(k));
  }

  // ---------------------------------------------------------------- the panel page and the numbers
  addStyle('streets-driven-css', PAGE_CSS);
  const waiting = () => ({ ready: false, version: 0, city: { percent: 0, metres: 0, driven: 0, blocks: 0, drivenBlocks: 0, reached: 0 }, streets: { total: 0, started: 0, done: 0 }, districts: { total: 0, done: 0, list: [] } });
  const stats = () => (tally ? { ready: true, ...tally.stats() } : waiting());
  /** Where the player is: the car, or the walker when on foot. */
  const here = () => { const g = ctx.get(); const p = g.walking ?? g.car; return p ? { x: p.x, z: p.z } : null; };
  const setWaypoint = (x, z) => {
    const set = globalThis.__fogPlayground?.setWaypoint;
    if (typeof set !== 'function') return false;
    try { const went = Boolean(set({ x, z })); if (went) ctx.panel?.close?.(); return went; } catch { return false; }
  };
  const page = {
    id: 'streets', title: 'Streets', order: 40,
    badge: () => (tally && tally.counts().drivenBlocks ? cityPercentText(tally.cityPercent()) : null),
    render(host) {
      const p = here();
      renderStreetsPage(host, {
        el, money, count, stats: stats(),
        here: tally && p ? blocks.districts[blocks.districtIndexAt(p.x, p.z)]?.id ?? null : null,
        close: tally && p ? tally.closeToDone(p.x, p.z) : [],
        waypoint: typeof globalThis.__fogPlayground?.setWaypoint === 'function' ? setWaypoint : null,
        touch: Boolean(ctx.touchScreen?.matches),
      });
    },
  };

  return {
    frame,
    sections: [page],
    /** Rows for the Career panel: the city, the blocks, the streets and the districts. */
    summary() {
      const s = stats();
      return [
        { id: 'city', label: 'City driven', value: cityPercentText(s.city.percent), detail: s.ready ? null : 'Reading the streets' },
        { id: 'blocks', label: 'Blocks driven', value: s.city.drivenBlocks, of: s.city.blocks },
        { id: 'streets', label: 'Streets completed', value: s.streets.done, of: s.streets.total },
        { id: 'districts', label: 'Districts completed', value: s.districts.done, of: s.districts.total },
      ];
    },
    /** For tests and pictures. */
    info() {
      const s = stats();
      return {
        ready: s.ready, version: s.version, percent: s.city.percent, text: cityPercentText(s.city.percent),
        blocks: s.city.drivenBlocks, of: s.city.blocks, metres: Math.round(s.city.driven), streets: s.streets, districts: { total: s.districts.total, done: s.districts.done },
        last: last ? { id: last.id, name: last.name, district: last.district, newName: last.newName } : null,
        persistent: store.persistent(), saves, unsaved: dirty,
      };
    },
    // (the map layer of the next wave: see the header)
    isDriven: (id) => Boolean(tally?.isDriven(id)),
    driven: () => (tally ? tally.driven() : []),
    version: () => (tally ? tally.version() : 0),
    stats,
    counts: (id) => { const i = blocks.ready ? blocks.indexOf(id) : -1; return i >= 0 && blocks.open[i] === 1; },
    /** Write the record now (tests; the page does it by itself when it is hidden or left). */
    save: saveNow,
  };
}
