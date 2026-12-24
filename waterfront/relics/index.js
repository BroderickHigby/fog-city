// waterfront/relics: fifty hidden things to find round the city, the junk the tech booms left behind.
//
//   relics.mjs   the fifty: name, museum label, hint, set and place (proven on the real city by its spec)
//   rules.mjs    the radar's bands, the reach, the pool of the nearest four, the pay
//   store.mjs    the save record, fog-city-relics.v1
//   game.mjs     the hunt, each frame: the pool, the radar's band, a pick-up and what it pays and says
//   view.js      the relics in the world: at most four drawn, each on a base under a soft white light
//   radar.js     the HUD line in the left column (order 20)
//   page.js      the Relics page of the Career panel
//
// attachRelics(ctx) (waterfront/loops/index.js) returns { frame, info, summary, sections, list, nearest }.
// list() and nearest(x, z) are for the next wave's map layer. With ?relics=show the beams are seen from any
// distance and the radar shows the metres to the nearest relic (for checks and pictures).
import { RELICS, SETS } from './relics.mjs';
import { createRelicStore } from './store.mjs';
import { createHunt } from './game.mjs';
import { createRadar } from './radar.js';
import { renderCollection } from './page.js';
import { createRelicView } from './view.js';

export function attachRelics(ctx) {
  const showAll = ctx.params?.get?.('relics') === 'show';
  const known = new Set(RELICS.map((r) => r.id));
  const store = createRelicStore(ctx.storage ?? null, { known: (id) => known.has(id) });
  const hunt = createHunt({
    relics: RELICS, sets: SETS, store, showAll,
    pay: (id, cents) => ctx.meter?.adjust?.(id, cents),
    emit: (type, detail) => ctx.emit?.(type, detail),
    note: (n) => ctx.notes?.note?.(n),
    mayTeach: () => ctx.notes?.mayIntroduce?.() ?? true,
    hints: () => ({ touch: Boolean(ctx.touchScreen?.matches), panel: Boolean(globalThis.__fogLoops?.modules?.().includes('career')) }),
  });

  let view = null;
  try {
    if (ctx.scene) view = createRelicView({ scene: ctx.scene, camera: ctx.camera, renderer: ctx.renderer, ground: ctx.ground ?? (() => 0), relics: RELICS, showAll });
  } catch (error) { console.warn('[relics] the world view did not start', error); }

  const radar = createRadar({ showAll });
  ctx.hud?.slot?.('left', radar.node, { order: 20 });

  const cam = ctx.camera?.position ?? null;
  let frames = 0, picks = 0;
  function frame(f) {
    frames++;
    const cx = cam?.x ?? 0, cz = cam?.z ?? 0;
    const s = hunt.frame(f.g, f.state, cx, cz);
    if (view) {
      // (the burst first: it keeps its place while the pool moves on)
      if (s.picked >= 0) view.found(s.picked);
      view.sync(s.live);
      view.frame(f.dt, cx, cz);
    }
    if (s.picked >= 0) picks++;
    radar.update(s.band, s.distance, f.ticks);
  }

  const book = { relics: RELICS, sets: SETS, has: (id) => store.has(id), at: (id) => store.at(id), bonusPaid: (key) => store.bonusPaid(key), where: () => hunt.where() };
  return {
    frame,
    info() {
      const s = hunt.status, p = hunt.progress();
      const near = s.band > 0 && s.nearest >= 0 ? { id: RELICS[s.nearest].id, band: s.band } : null;
      const live = [];
      for (const i of s.live) if (i >= 0) live.push(RELICS[i].id);
      return {
        found: p.found, total: p.total, near, live, sets: p.setsDone,
        bySet: Object.fromEntries(p.sets.map((x) => [x.id, x.found])),
        show: showAll, frames, picks, radar: radar.info(), view: view?.info() ?? null, store: store.info(),
        nearest: s.nearest >= 0 ? { id: RELICS[s.nearest].id, m: Math.round(s.distance) } : null,
      };
    },
    summary() {
      const p = hunt.progress();
      return [
        { id: 'relics', label: 'Relics found', value: p.found, of: p.total },
        { id: 'relic-sets', label: 'Relic sets complete', value: p.setsDone, of: SETS.length },
      ];
    },
    sections: [{
      id: 'relics', title: 'Relics', order: 50,
      badge: () => hunt.count() + ' of ' + RELICS.length,
      render: (host) => { renderCollection(host, book); },
    }],
    list: () => hunt.list(),
    nearest: (x, z) => hunt.nearest(x, z),
    /** The hunt's status (the same object every frame; read only): waterfront/loop-sounds paces the radar's ping by its band and distance. */
    radar: () => hunt.status,
  };
}
