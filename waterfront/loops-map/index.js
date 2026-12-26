// waterfront/loops-map: the loops on the city map (L). Attached by waterfront/loops after the five (career, gigs,
// flow, streets, relics): it reads their accessors through __fogLoops.module(id) and their events, and adds three
// layers to the Playground's map (__fogPlayground.addMapLayer, playground/map.js addLayer).
//
//   driven.mjs         the driven blocks as typed arrays made once per version(), the districts' lines, the side order,
//                      the nearest block not driven yet
//   relic-circles.mjs  which relics get a search circle, and where (never on the relic), and the radar's memory
//   gig-places.mjs     which open gigs point to a place, and where
//   store.mjs          the map's own record, fog-city-map.v1: the relics the radar has woken for
//   layers.js          the drawing and the side list
//
// Each frame (while the map is shut too) it only notes where the player is and, every half second, which relics
// are within the radar's reach: a few dozen subtractions. The map's own drawing runs only while the map is open.
import { RELICS } from '../relics/relics.mjs';
import { playerSpot } from '../relics/rules.mjs';
import { createWaker } from './relic-circles.mjs';
import { createMapStore } from './store.mjs';
import { createLayers } from './layers.js';

/** The loops' module that each layer reads (a layer is added only when its module is attached). */
const NEEDS = Object.freeze([['streets', 'streets'], ['relics', 'relics'], ['gigs', 'gigs']]);

export function attachLoopsMap(ctx) {
  const store = createMapStore(ctx.storage ?? null);
  let relicsV = 0, medalsV = 0, gigsDirty = true, woken = 0;
  const waker = createWaker(RELICS, { woke: (id) => store.woke(id), wake: (id) => { const fresh = store.wake(id); if (fresh) { relicsV++; woken++; } return fresh; } });
  ctx.on?.((e) => {
    if (e.type === 'relic') relicsV++;
    else if (e.type === 'challenge') { medalsV++; gigsDirty = true; }
    else gigsDirty = true;
  }, ['relic', 'gig', 'challenge']);

  // (the others' modules: __fogLoops is there once all the loops are attached, so they are looked up when needed)
  const found = new Map();
  const module = (id) => {
    const had = found.get(id);
    if (had) return had;
    let m = null;
    try { m = globalThis.__fogLoops?.module?.(id) ?? null; } catch { m = null; }
    if (m) found.set(id, m);
    return m;
  };
  const spot = { x: 0, z: 0, reach: 0, onFoot: false }, here = { x: 0, z: 0 };
  let seen = false;
  const layers = createLayers({
    streets: () => module('streets'), relics: () => module('relics'), gigs: () => module('gigs'),
    playground: () => globalThis.__fogPlayground ?? null,
    roads: ctx.roads ?? ctx.geography?.roads ?? null,
    districts: ctx.geography?.districts ?? null,
    store,
    here: () => (seen ? here : null),
    touch: () => Boolean(ctx.touchScreen?.matches),
    relicsVersion: () => relicsV,
    medalsVersion: () => medalsV,
    gigsDirty: () => gigsDirty,
    gigsClean: () => { gigsDirty = false; },
  });

  // The layers go on the map once the loops are all attached and the Playground is there (tried every 2 s).
  let added = null, nextTry = 0;
  const removers = [];
  function addLayers() {
    const loops = globalThis.__fogLoops, pg = globalThis.__fogPlayground;
    if (!loops?.modules || !pg?.addMapLayer) return null;
    const have = new Set(loops.modules());
    const ids = [];
    for (const [part, needs] of NEEDS) {
      if (!have.has(needs)) continue;
      const remove = pg.addMapLayer(layers[part]);
      if (typeof remove === 'function') removers.push(remove);
      ids.push(layers[part].id);
    }
    return ids;
  }

  function frame(f) {
    if (!added && f.t >= nextTry) { nextTry = f.t + 2; try { added = addLayers(); } catch (error) { console.warn('[loops-map] layers', error); } }
    const p = playerSpot(f.g, f.state, spot);
    if (p) { here.x = p.x; here.z = p.z; seen = true; }
    waker.step(f.ticks, p ? p.x : NaN, p ? p.z : NaN);
  }

  return {
    frame,
    /** For tests and pictures: the layers on the map, the record, what each layer holds and its paint times (ms). */
    info: () => ({ layers: added ?? [], store: store.info(), woken, ...layers.info() }),
    /** The three layer objects as the map gets them (tests: their paint time on a canvas of their own). */
    layers: () => ({ streets: layers.streets, relics: layers.relics, gigs: layers.gigs }),
    /** Take the layers off the map (tests). */
    detach() { while (removers.length) removers.pop()(); added = null; nextTry = Infinity; },
  };
}
