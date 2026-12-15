// The loops' three layers on the city map (playground/map.js addLayer): the streets driven, the relics' search
// circles and the gigs that point to a place. This file draws them and builds their part of the side list; the
// rules are in the .mjs files beside it. Nothing here runs while the map is shut: the map calls a layer only
// while it is open (base() on a pan or a zoom, top() each map frame, the rest when it opens).
//
//   streets driven  the driven blocks in aqua over the streets, drawn into the ground picture from typed arrays
//                   made once per version() of the streets module, only the blocks in view; each district's share
//                   under its name once zoomed in; the side list: the city's share, the nearest new street (a click
//                   sets the waypoint there) and the districts, the one the player is in first
//   relics          a dashed circle in the set's color for each relic with a reason (relic-circles.mjs: its set is
//                   started, or the radar has woken near it), never centered on the relic; a "?" at the middle
//                   (its hint on hover, a click sets the waypoint into the circle); a small mark on each relic found
//   gigs            a ring on every Playground pin that counts for an open gig and a tag with the pay on the nearest;
//                   a district gig's outline and a tag at its point; a click on a tag sets the waypoint
//   on touch        a finger has no hover: a tap on a relic's "?", a found relic or a gig's tag shows the hint that the
//                   mouse shows on hover, in a bubble of its own, until the next tap (the same mark again, or anywhere
//                   else, hides it; so do a pan and a pinch). The map's own tap and double tap go on as before.
import { addStyle, count, el, money, TONES } from '../loops/ui.js';
import { RELICS, SETS } from '../relics/relics.mjs';
import { RELIC_LIGHT } from '../relics/rules.mjs';
import { districtOf } from '../gigs/places.mjs';
import { SIZE_NAME } from '../gigs/templates.mjs';
import { awayText, cityPercentText } from '../streets-driven/rules.mjs';
import { STREET, blockMiddles, createDrivenCache, districtAt, districtPlaces, districtRows, nearestUndriven, sideOrder } from './driven.mjs';
import { relicMarks } from './relic-circles.mjs';
import { gigPlaces, placesKey } from './gig-places.mjs';

export const LAYER_IDS = Object.freeze({ streets: 'loops-streets', relics: 'loops-relics', gigs: 'loops-gigs' });
/** The driven blocks' color: none of the map's own (grey and white streets, gold freeways, the purple way, blue drivers online). */
export const DRIVEN_INK = '#4fe3c6';
const DONE_INK = TONES.gold;
const SIZE_TONE = Object.freeze({ S: TONES.blue, M: TONES.gold, L: TONES.violet });
/** Pixels a metre from which each district's share stands under its name (the whole city is about 0.03 to 0.07). */
export const SUB_K = 0.085;
/** Pixels a metre under which the driven side streets are hairlines (the whole city on a screen). */
const HAIR_K = 0.2;
/** The side list shows this many districts before "All 41 districts". */
const SIDE_ROWS = 6;
const DARK = '#12171c';

const CSS = `
#pg-map .lm-line{margin:0 4px 6px;color:#9fb0bd;font-size:12.5px}#pg-map .lm-line b{color:#eef2f5;font-weight:700}
#pg-map .lm-note{margin:0 4px 8px;color:#8fa1ae;font-size:12px;line-height:1.35}
#pg-map button.lm-go{display:block;width:100%;margin:2px 0 6px;padding:7px 10px!important;border-radius:9px!important;border:1px solid #2b5a52!important;background:#132a27!important;color:#e6fff9!important;font:600 13px/1.3 system-ui,sans-serif!important;text-align:left;cursor:pointer}
#pg-map button.lm-go:hover{border-color:${DRIVEN_INK}!important}
#pg-map button.lm-go small{display:block;color:#8fdccb;font-size:10.5px;font-weight:700;letter-spacing:.09em;text-transform:uppercase}
#pg-map .lm-row .lm-n{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#pg-map .lm-row .lm-here{color:#8fa1ae;font-size:11px;margin-left:5px}
#pg-map .lm-bar{flex:0 0 46px;height:5px;border-radius:3px;background:#26303a;overflow:hidden}#pg-map .lm-bar i{display:block;height:100%;background:${DRIVEN_INK}}
#pg-map .lm-row.lm-done .s{color:${DONE_INK}}#pg-map .lm-row.lm-done .lm-bar i{background:${DONE_INK}}
#pg-map .lm-sec:not(.lm-all) .lm-extra{display:none}
#pg-map button.lm-more{display:block;width:100%;margin:3px 0 2px;padding:6px 8px!important;border-radius:8px!important;border:1px solid #26303a!important;background:transparent!important;color:#9fb0bd!important;font-size:12.5px!important}
#pg-map .lm-dot{width:10px;height:10px;border-radius:50%;flex:none;box-shadow:0 0 0 2px ${DARK}}
#pg-map:has(.legend button[data-kind="${LAYER_IDS.streets}"][aria-pressed="false"]) .lm-sec[data-layer="${LAYER_IDS.streets}"],
#pg-map:has(.legend button[data-kind="${LAYER_IDS.relics}"][aria-pressed="false"]) .lm-sec[data-layer="${LAYER_IDS.relics}"],
#pg-map:has(.legend button[data-kind="${LAYER_IDS.gigs}"][aria-pressed="false"]) .lm-sec[data-layer="${LAYER_IDS.gigs}"]{display:none}
@media (pointer:coarse){#pg-map .lm-row{min-height:44px}#pg-map button.lm-go,#pg-map button.lm-more{min-height:44px}}
#pg-map .tip.lm-tip{z-index:3;margin-top:-20px}#pg-map .tip.lm-tip.lm-below{transform:translate(-50%,0);margin-top:20px}
/* (a touch screen: the map's own buttons and the rows of its side list, 119 things to do and the loops' rows among them, are
   44 px tall for a finger; this belongs in playground/map.js, kept here while open pull requests change that file) */
@media (pointer:coarse){#pg-map .bar button.close{min-height:44px}#pg-map .stage .tools button{width:44px;height:44px}#pg-map .side .item{min-height:44px}}
/* (a touch screen: the hint bar under the map speaks of the mouse (click, scroll, right-click), and on a phone held sideways
   it took 55 of 390 px; on a phone the waypoint card no longer sticks over the side list, where it left a finger 56 px
   of the list to scroll) */
@media (pointer:coarse){#pg-map>.hints{display:none}}
@media (pointer:coarse) and (max-height:480px),(pointer:coarse) and (max-width:460px){#pg-map .side .sel{position:static;box-shadow:none}}
`;

// ------------------------------------------------------------ small pictures, made once (the browser only)
const sprites = new Map();
/** A picture `n` px square drawn at twice the size, kept by key (top() draws them with drawImage: no paths, no text). */
function sprite(key, n, draw) {
  let s = sprites.get(key);
  if (s) return s;
  s = document.createElement('canvas');
  s.width = s.height = n * 2;
  const g = s.getContext('2d');
  g.scale(2, 2);
  draw(g, n / 2);
  sprites.set(key, s);
  return s;
}
/** The legend's picture: a 22 px canvas in an <i>. */
function swatch(draw) {
  const c = document.createElement('canvas');
  c.width = c.height = 44; c.style.width = c.style.height = '22px';
  const g = c.getContext('2d');
  g.scale(2, 2); g.lineCap = g.lineJoin = 'round';
  draw(g);
  return el('i', null, c);
}
const widths = new Map();
/** A text's width in the pill font, measured once. */
function textWidth(ink, text) {
  let w = widths.get(text);
  if (w === undefined) { ink.font = '800 11px system-ui,sans-serif'; w = ink.measureText(text).width; widths.set(text, w); }
  return w;
}
/** The stem under a tag that has climbed over another, from its foot (y1) down to `tip`. */
function stem(ink, cx, y1, tip, tone) {
  ink.beginPath(); ink.moveTo(cx, y1); ink.lineTo(cx, tip);
  ink.lineWidth = 4; ink.strokeStyle = DARK; ink.stroke();
  ink.lineWidth = 1.6; ink.strokeStyle = tone; ink.stroke();
}
/** A tag: a pill from (x0, y0), w by 18, its text in the middle, and a short point down to `tip` when it is just under it. */
function pill(ink, x0, y0, w, text, tone, hot, cx, tip) {
  const h = 18, y1 = y0 + h;
  ink.beginPath();
  if (tip > y1 && tip - y1 <= 7) { ink.moveTo(cx - 5, y1 - 1); ink.lineTo(cx, tip); ink.lineTo(cx + 5, y1 - 1); ink.closePath(); }
  ink.roundRect(x0, y0, w, h, 9);
  // (stroked first, then filled: no seam between the tag and its point)
  ink.lineWidth = hot ? 5 : 3; ink.strokeStyle = hot ? '#fff' : DARK; ink.stroke();
  ink.fillStyle = tone; ink.fill();
  ink.font = '800 11px system-ui,sans-serif'; ink.textAlign = 'center'; ink.textBaseline = 'middle';
  ink.fillStyle = DARK; ink.fillText(text, x0 + w / 2, y0 + h / 2 + 0.5);
}
const pinRadius = (k) => Math.max(7.5, Math.min(13, 6 + k * 22)); // (the map's own pins: playground/map.js paint)
const call = (fn, fallback = null) => { try { return fn() ?? fallback; } catch { return fallback; } };

/**
 * The three layers. src: { streets(), relics(), gigs() (the loops' modules or null), playground() (__fogPlayground),
 * roads ({ edges }), districts (districts.json), store (store.mjs), here() ({ x, z } of the player, or null),
 * touch() (a touch screen: bigger targets), relicsVersion(), medalsVersion(), gigsDirty(), gigsClean() }.
 * Returns { streets, relics, gigs, info() }.
 */
export function createLayers(src) {
  addStyle('loops-map-css', CSS);
  const stats = { streets: { ms: 0, max: 0 }, relics: { ms: 0, max: 0 }, gigs: { ms: 0, max: 0 }, top: 0 };
  const timed = (part, t0) => { const ms = performance.now() - t0; part.ms = ms; if (ms > part.max) part.max = ms; };
  const topTimed = (t0) => { stats.top += (performance.now() - t0 - stats.top) * 0.1; };
  const reach = () => (src.touch() ? 22 : 11);

  // ------------------------------------------------------------ touch: a tap shows a mark's hint
  // The map shows a layer's hint (its hit()) under the mouse; a finger has no hover, so on a touch screen the tap does it.
  // The layers listen to the map's canvas themselves (added once per canvas, from top()), after the map's own listeners:
  // the map's tap has then asked the layers' hit() for what lies under the finger (it asks only when none of its own
  // pins is there, and only for a tap, not a drag or a pinch), and the answer it got is the mark to show.
  let wired = null, bubble = null, pinned = null, asking = null;
  const fingers = new Set();
  /** A layer's hit(), told to the tap being handled: the first mark found is the one the map's tap went to. */
  const told = (layer, h) => { if (asking && h && !asking.hit) asking.hit = { ...h, layer }; return h; };
  function unpin() { pinned = null; bubble?.remove(); bubble = null; }
  function pin(h, lv, stage) {
    unpin();
    pinned = { layer: h.layer, id: h.id, x: lv.x, z: lv.z, k: lv.k };
    bubble = el('div', { class: 'tip wrap lm-tip', attrs: { role: 'status' } }, el('small', { text: h.kick ?? '' }), h.name ?? '');
    stage.append(bubble);
    // (inside the stage: a bubble over a mark near an edge is moved in, and under the mark when there is no room over it)
    const w = bubble.offsetWidth, hgt = bubble.offsetHeight, W = stage.clientWidth;
    bubble.style.left = Math.max(w / 2 + 6, Math.min(W - w / 2 - 6, h.px)) + 'px';
    bubble.style.top = h.py + 'px';
    if (h.py - hgt - 20 < 4) bubble.classList.add('lm-below');
  }
  function wire(canvas, lv) {
    if (canvas === wired || !canvas) return;
    wired = canvas; bubble = null; pinned = null; asking = null; fingers.clear();
    const stage = canvas.parentNode, sheet = canvas.closest?.('#pg-map');
    canvas.addEventListener('pointerdown', (ev) => {
      if (ev.pointerType === 'mouse') return;
      fingers.add(ev.pointerId);
      asking = fingers.size === 1 ? { hit: null } : null;
    });
    const up = (ev) => {
      if (ev.pointerType === 'mouse') return;
      fingers.delete(ev.pointerId);
      const ask = asking; asking = null;
      if (ev.type !== 'pointerup' || !ask) return;
      const h = ask.hit;
      if (h && pinned && h.layer === pinned.layer && h.id === pinned.id) unpin();
      else if (h && stage) pin(h, lv, stage);
      else unpin();
    };
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    // (a tap anywhere else on the map, the legend, the side list or a tool, hides it too)
    sheet?.addEventListener('pointerdown', (ev) => { if (ev.target !== canvas) unpin(); }, true);
  }
  /** Each map frame, from a layer's top(): wire a new canvas; a pan or a zoom hides the bubble (it would float off its mark). */
  function touchFrame(ink, lv) {
    if (ink.canvas !== wired) wire(ink.canvas, lv);
    if (pinned && (lv.x !== pinned.x || lv.z !== pinned.z || lv.k !== pinned.k)) unpin();
  }
  /** The mark the bubble shows, drawn as under the mouse. */
  const hotOf = (lv, layer) => (lv.hover?.layer === layer ? lv.hover.id : pinned?.layer === layer ? pinned.id : null);

  // ------------------------------------------------------------ streets driven
  let edgeOf = null, cache = null, mids = null, places = null;
  let rows = new Map(), lines = new Map(), city = null, rowsAt = null;
  function ensureCache() {
    if (cache) return cache;
    const byId = new Map();
    for (const e of src.roads?.edges ?? []) if (e && typeof e.id === 'string') byId.set(e.id, e);
    edgeOf = (id) => byId.get(id) ?? null;
    return (cache = createDrivenCache(edgeOf));
  }
  /** The districts' rows, read again only when the streets module's version moved. */
  function readRows(s) {
    const v = call(() => s.version(), 0);
    if (v === rowsAt) return;
    rowsAt = v;
    const st = call(() => s.stats());
    rows = districtRows(st);
    city = st?.ready ? st.city ?? null : null;
    lines = new Map();
    for (const r of rows.values()) lines.set(r.id, { text: r.line, colour: r.done ? DONE_INK : DRIVEN_INK });
  }
  const WIDTH = [(k) => Math.max(1.4, 4.2 * k), (k) => Math.max(2, 6.6 * k), (k) => Math.max(2.4, 7.8 * k)]; // (STREET, MAIN, FREEWAY: 60 % of the map's own)

  /** The nearest block not driven yet to the player: { x, z, name, m } or null. */
  function nearestNew(s, here) {
    if (!here) return null;
    if (!mids) mids = blockMiddles(src.roads?.edges ?? [], (id) => Boolean(call(() => s.counts(id), false)));
    const i = nearestUndriven(mids, (id) => Boolean(call(() => s.isDriven(id), false)), here.x, here.z);
    if (i < 0) return null;
    return { x: mids.xs[i], z: mids.zs[i], name: mids.names[i] || 'Unnamed street', m: Math.hypot(mids.xs[i] - here.x, mids.zs[i] - here.z) };
  }

  const streets = {
    id: LAYER_IDS.streets,
    label: 'Streets driven',
    title: 'Show or hide the blocks you have driven, and each district\'s share of them',
    swatch: () => swatch((g) => {
      g.strokeStyle = '#8a949c'; g.lineWidth = 3; g.beginPath(); g.moveTo(3, 15); g.lineTo(19, 15); g.moveTo(11, 3); g.lineTo(11, 19); g.stroke();
      g.strokeStyle = DRIVEN_INK; g.lineWidth = 4; g.beginPath(); g.moveTo(3, 15); g.lineTo(11, 15); g.lineTo(11, 3); g.stroke();
    }),
    count() {
      const s = src.streets();
      if (!s) return null;
      readRows(s);
      return city ? cityPercentText(city.percent ?? 0) : null;
    },
    version: () => call(() => src.streets()?.version(), 0),
    base(c, { k, box }) {
      const s = src.streets();
      if (!s) return;
      const t0 = performance.now();
      const d = ensureCache(), v = call(() => s.version(), 0);
      if (d.version !== v) d.update(v, call(() => s.driven(), []));
      const n = d.count;
      if (n) {
        const { xs, zs, start, cls } = d;
        // (thin lines need no round ends: a butt end and a bevel join are a third of the work to fill)
        if (k < 0.3) { c.lineCap = 'butt'; c.lineJoin = 'bevel'; } else c.lineCap = c.lineJoin = 'round';
        c.strokeStyle = DRIVEN_INK;
        // (a block under 4 px across is one straight line from end to end, and a block that starts where the last
        // one ended goes on from it: the whole city driven is then a third of the points to fill)
        const small = 4 / k, bx = d.box;
        for (let want = 0; want < 3; want++) {
          let any = false, lx = NaN, lz = NaN;
          c.beginPath();
          for (let i = 0; i < n; i++) {
            if (cls[i] !== want || !d.seen(i, box[0], box[1], box[2], box[3])) continue;
            const a = start[i], b = start[i + 1];
            if (xs[a] !== lx || zs[a] !== lz) c.moveTo(xs[a], zs[a]);
            if (bx[4 * i + 2] - bx[4 * i] < small && bx[4 * i + 3] - bx[4 * i + 1] < small) c.lineTo(xs[b - 1], zs[b - 1]);
            else for (let p = a + 1; p < b; p++) c.lineTo(xs[p], zs[p]);
            lx = xs[b - 1]; lz = zs[b - 1];
            any = true;
          }
          // (the whole city: the side streets one device pixel wide, which the canvas draws as hairlines, many
          // times faster than a wider line; the main streets and freeways keep their width)
          const dpr = c.getTransform().a / k;
          if (any) { c.lineWidth = want === STREET && k < HAIR_K ? 1 / (k * dpr) : WIDTH[want](k) / k; c.stroke(); }
        }
      }
      timed(stats.streets, t0);
    },
    district(id, k) {
      if (k < SUB_K) return null;
      const s = src.streets();
      if (!s) return null;
      readRows(s);
      return lines.get(id) ?? null;
    },
    side(api) {
      const s = src.streets();
      if (!s) return null;
      readRows(s);
      if (!rows.size || !city) return null;
      places ??= districtPlaces(src.districts);
      const here = call(() => api.player()) ?? src.here();
      const hereId = here ? districtAt(src.districts, here.x, here.z) : null;
      const sec = el('div', { class: 'lm-sec', data: { layer: LAYER_IDS.streets } }, el('h3', { text: 'Streets driven' }));
      const all = (city.percent ?? 0) >= 100;
      sec.append(el('p', { class: 'lm-line' }, all ? 'Every block in the city driven.' : [el('b', { text: cityPercentText(city.percent ?? 0) }), ' of the city · ' + count(city.drivenBlocks) + ' of ' + count(city.blocks) + ' blocks']));
      // (the "go here": the nearest block not driven yet, one click from a waypoint)
      const near = nearestNew(s, here);
      if (near) {
        const label = el('span', { text: near.name + ' · ' + awayText(near.m) });
        const go = el('button', { class: 'lm-go', title: 'Set the waypoint to the nearest block you have not driven yet' }, el('small', { text: 'Nearest new street' }), label);
        go.onclick = () => {
          const now = nearestNew(s, call(() => api.player()) ?? src.here()) ?? near;
          label.textContent = now.name + ' · ' + awayText(now.m);
          api.pick({ x: now.x, z: now.z });
          api.look(now.x, now.z, 0.5);
        };
        sec.append(go);
      }
      const order = sideOrder([...rows.values()], places, here, hereId);
      order.forEach((r, i) => {
        const p = places.get(r.id), pct = Math.max(0, Math.min(100, r.percent));
        const row = el('div', {
          class: 'item lm-row' + (r.done ? ' lm-done' : '') + (i >= SIDE_ROWS ? ' lm-extra' : ''),
          title: 'Show ' + r.name + ' on the map: ' + r.line.toLowerCase() + ', ' + count(r.driven) + ' of ' + count(r.blocks) + ' blocks',
          data: { kind: LAYER_IDS.streets },
        }, el('span', { class: 'lm-n' }, r.name, r.id === hereId ? el('span', { class: 'lm-here', text: 'here' }) : null),
        el('span', { class: 'lm-bar' }, el('i', { style: { width: pct.toFixed(1) + '%' } })), el('span', { class: 's', text: r.text }));
        if (p) row.onclick = () => api.fit(p.box);
        sec.append(row);
      });
      if (order.length > SIDE_ROWS) {
        const more = el('button', { class: 'lm-more', text: 'All ' + count(order.length) + ' districts' });
        more.onclick = () => { sec.classList.add('lm-all'); more.remove(); };
        sec.append(more);
      }
      return sec;
    },
  };

  // ------------------------------------------------------------ relics
  const setOf = new Map(SETS.map((x) => [x.id, x]));
  const relicOf = new Map(RELICS.map((r) => [r.id, r]));
  const toneOf = (set) => TONES[setOf.get(set)?.tone] ?? RELIC_LIGHT;
  let marks = { circles: [], found: [], started: [] }, marksAt = null;
  function readMarks() {
    const v = src.relicsVersion();
    if (v === marksAt) return marks;
    marksAt = v;
    const list = call(() => src.relics()?.list());
    const found = new Set();
    if (Array.isArray(list)) for (const r of list) if (r?.found) found.add(r.id);
    marks = relicMarks(RELICS, (id) => found.has(id), (id) => src.store.woke(id));
    return marks;
  }
  const badge = (set) => sprite('badge:' + set, 20, (g, c) => {
    g.beginPath(); g.arc(c, c, 8, 0, Math.PI * 2); g.fillStyle = DARK; g.fill();
    g.beginPath(); g.arc(c, c, 6.3, 0, Math.PI * 2); g.fillStyle = toneOf(set); g.fill();
    g.fillStyle = DARK; g.font = '900 10px system-ui,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('?', c, c + 0.6);
  });
  const foundMark = (set) => sprite('found:' + set, 16, (g, c) => {
    const diamond = (r) => { g.beginPath(); g.moveTo(c, c - r); g.lineTo(c + r, c); g.lineTo(c, c + r); g.lineTo(c - r, c); g.closePath(); };
    diamond(6.4); g.fillStyle = DARK; g.fill();
    diamond(4.4); g.fillStyle = toneOf(set); g.fill();
  });

  /** What lies under the pointer: a found relic's mark first, then the nearest circle's "?" (its hint, a waypoint into it). */
  function relicHit(px, py, lv) {
    const { circles, found } = readMarks(), { k, W, H } = lv, ox = W / 2 - lv.x * k, oz = H / 2 - lv.z * k, r = reach();
    let best = null, bd = r;
    for (const ci of circles) { const d = Math.hypot(ci.x * k + ox - px, ci.z * k + oz - py); if (d < bd) { bd = d; best = ci; } }
    let bestFound = null;
    for (const f of found) { const d = Math.hypot(f.x * k + ox - px, f.z * k + oz - py); if (d < bd) { bd = d; bestFound = f; } }
    if (bestFound) {
      const r0 = relicOf.get(bestFound.id), set = setOf.get(bestFound.set);
      return { id: bestFound.id, px: bestFound.x * k + ox, py: bestFound.z * k + oz - 4, kick: 'Found · ' + (set?.name ?? 'Relic'), name: r0?.name ?? bestFound.id };
    }
    if (!best) return null;
    const r0 = relicOf.get(best.id), set = setOf.get(best.set);
    return { id: best.id, px: best.x * k + ox, py: best.z * k + oz - 6, kick: 'Relic · ' + (set?.name ?? '') + ' · somewhere in this circle', name: r0?.hint ?? '', pick: { x: best.x, z: best.z } };
  }
  const relics = {
    id: LAYER_IDS.relics,
    label: 'Relics',
    title: 'Show or hide the relics: a dashed circle hides one, and shows once you have found one of its set or the radar has woken near it',
    swatch: () => swatch((g) => {
      g.strokeStyle = RELIC_LIGHT; g.lineWidth = 1.6; g.setLineDash([3, 2.4]); g.beginPath(); g.arc(11, 11, 8.5, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
      g.fillStyle = RELIC_LIGHT; g.font = '900 10px system-ui,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('?', 11, 11.5);
    }),
    count: () => count(readMarks().found.length) + ' of ' + count(RELICS.length),
    version: () => src.relicsVersion(),
    base(c, { k, box }) {
      const t0 = performance.now();
      const { circles } = readMarks();
      c.lineWidth = 1.6 / k; c.setLineDash([9 / k, 6 / k]);
      for (const ci of circles) {
        if (ci.x + ci.r < box[0] || ci.x - ci.r > box[2] || ci.z + ci.r < box[1] || ci.z - ci.r > box[3]) continue;
        const tone = toneOf(ci.set);
        c.beginPath(); c.arc(ci.x, ci.z, ci.r, 0, Math.PI * 2);
        c.globalAlpha = 0.09; c.fillStyle = tone; c.fill();
        c.globalAlpha = 0.9; c.strokeStyle = tone; c.stroke();
      }
      c.setLineDash([]); c.globalAlpha = 1;
      timed(stats.relics, t0);
    },
    top(ink, lv) {
      const t0 = performance.now();
      touchFrame(ink, lv);
      const { circles, found } = readMarks(), { k, W, H } = lv, ox = W / 2 - lv.x * k, oz = H / 2 - lv.z * k;
      const hot = hotOf(lv, LAYER_IDS.relics);
      // (smaller when the whole city is small: on a phone a badge is no bigger than its circle)
      const size = Math.max(10, Math.min(16, k * 300));
      for (const ci of circles) {
        const px = ci.x * k + ox, py = ci.z * k + oz;
        if (px < -12 || py < -12 || px > W + 12 || py > H + 12) continue;
        const n = ci.id === hot ? size + 6 : size;
        if (ci.id === hot) { ink.beginPath(); ink.arc(px, py, ci.r * k, 0, Math.PI * 2); ink.lineWidth = 2; ink.strokeStyle = toneOf(ci.set); ink.stroke(); }
        ink.drawImage(badge(ci.set), px - n / 2, py - n / 2, n, n);
      }
      for (const f of found) {
        const px = f.x * k + ox, py = f.z * k + oz;
        if (px < -10 || py < -10 || px > W + 10 || py > H + 10) continue;
        const n = (f.id === hot ? 6 : 0) + size - 2;
        ink.drawImage(foundMark(f.set), px - n / 2, py - n / 2, n, n);
      }
      topTimed(t0);
    },
    hit: (px, py, lv) => told(LAYER_IDS.relics, relicHit(px, py, lv)),
    side() {
      const m = readMarks();
      const sec = el('div', { class: 'lm-sec', data: { layer: LAYER_IDS.relics } }, el('h3', { text: 'Relics' }));
      const circles = m.circles.length;
      sec.append(el('p', { class: 'lm-line' }, el('b', { text: count(m.found.length) + ' of ' + count(RELICS.length) }), ' found' + (circles ? ' · ' + count(circles) + (circles === 1 ? ' search circle' : ' search circles') : '')));
      sec.append(el('p', { class: 'lm-note', text: m.found.length >= RELICS.length ? 'Every relic found. The city has nothing left to hide.'
        : 'A dashed circle hides one relic, somewhere inside. Circles show for every set you have started, and where the radar has woken.' }));
      return sec;
    },
  };

  // ------------------------------------------------------------ gigs
  let gigsAt = -Infinity, challenges = null, medals = {}, medalsAt = null, spots = [], key = '';
  const outlines = new Map();
  function refreshGigs(force = false) {
    const now = performance.now();
    if (!force && !src.gigsDirty() && now - gigsAt < 1000) return spots;
    gigsAt = now; src.gigsClean();
    const pg = src.playground();
    if (!challenges) {
      const list = call(() => pg?.list());
      if (Array.isArray(list)) challenges = list.filter((c) => c?.start).map((c) => ({ id: c.id, kind: c.kind, name: c.name, district: c.district, x: c.start.x, z: c.start.z }));
    }
    if (medalsAt !== src.medalsVersion()) {
      medalsAt = src.medalsVersion();
      const bests = call(() => pg?.state?.().bests, {});
      medals = {};
      for (const [id, b] of Object.entries(bests ?? {})) if (typeof b?.medal === 'string' && b.medal) medals[id] = b.medal;
    }
    const slots = call(() => src.gigs()?.info().slots, []);
    spots = gigPlaces(slots, { challenges: challenges ?? [], medals, here: src.here(), district: districtOf });
    key = placesKey(spots);
    return spots;
  }
  function outline(id) {
    if (outlines.has(id)) return outlines.get(id);
    const d = (src.districts?.districts ?? []).find((x) => x?.id === id);
    let path = null;
    if (Array.isArray(d?.polygons)) {
      path = new Path2D();
      for (const poly of d.polygons) for (const ring of poly) { ring.forEach(([x, z], i) => (i ? path.lineTo(x, z) : path.moveTo(x, z))); path.closePath(); }
    }
    outlines.set(id, path);
    return path;
  }
  const payText = (p) => 'Gig ' + money(p.gig.cents);
  const kickOf = (p) => 'Gig · ' + (SIZE_NAME[p.gig.size] ?? '') + ' · ' + money(p.gig.cents);
  // Each frame's tags, where top() drew them (hit() reads them): a challenge gig's over its nearest pin, a district
  // gig's over the district's name (where the map writes it) until the names fade, then at its point.
  const NAME_K = 0.6, RING_DASH = [5, 4], NO_DASH = [];
  const tags = [];
  const tagOf = (i) => (tags[i] ??= { on: false, cx: 0, x0: 0, y0: 0, w: 0, tip: -1 });
  function layoutTags(ink, lv) {
    const { k, W, H } = lv, ox = W / 2 - lv.x * k, oz = H / 2 - lv.z * k;
    places ??= districtPlaces(src.districts);
    for (let i = 0; i < spots.length; i++) {
      const p = spots[i], t = tagOf(i), w = textWidth(ink, payText(p)) + 14;
      let cx = p.x * k + ox, tip = p.kind === 'challenge' ? p.z * k + oz - pinRadius(k) - 3 : p.z * k + oz - 5, y1 = tip - 5;
      const name = p.kind === 'district' && k < NAME_K ? places.get(p.district.id) : null;
      if (name) { cx = name.x * k + ox; y1 = name.z * k + oz - (k < 0.07 ? 10 : k < 0.14 ? 11.5 : 13) / 2 - 5; tip = -1; }
      let y0 = y1 - 18;
      // (a tag never covers another: it climbs over it)
      for (let tries = 0; tries < 4; tries++) {
        let moved = false;
        for (let j = 0; j < i; j++) {
          const o = tags[j];
          if (o.on && cx - w / 2 < o.x0 + o.w + 2 && cx + w / 2 > o.x0 - 2 && y0 < o.y0 + 20 && y0 + 18 > o.y0 - 2) { y0 = o.y0 - 21; moved = true; }
        }
        if (!moved) break;
      }
      t.cx = cx; t.x0 = cx - w / 2; t.y0 = y0; t.w = w; t.tip = tip;
      t.on = cx > -60 && cx < W + 60 && y0 + 18 > -10 && y0 < H + 10;
    }
  }

  const gigs = {
    id: LAYER_IDS.gigs,
    label: 'Gigs',
    title: 'Show or hide the open gigs that point to a place: a click on a tag sets the waypoint',
    swatch: () => swatch((g) => {
      g.beginPath(); g.moveTo(8, 15); g.lineTo(11, 19); g.lineTo(14, 15); g.closePath(); g.roundRect(3, 4, 16, 11, 5.5);
      g.lineWidth = 2; g.strokeStyle = DARK; g.stroke(); g.fillStyle = TONES.gold; g.fill();
      g.fillStyle = DARK; g.font = '900 8.5px system-ui,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('$', 11, 10);
    }),
    count: () => String(refreshGigs(true).length),
    version() { refreshGigs(); return key; },
    base(c, { k }) {
      const t0 = performance.now();
      c.lineWidth = 2.2 / k; c.setLineDash([10 / k, 7 / k]);
      for (const p of spots) {
        if (p.kind !== 'district') continue;
        const path = outline(p.district.id);
        if (!path) continue;
        const tone = SIZE_TONE[p.gig.size] ?? TONES.gold;
        c.globalAlpha = 0.08; c.fillStyle = tone; c.fill(path, 'evenodd');
        c.globalAlpha = 0.95; c.strokeStyle = tone; c.stroke(path);
      }
      c.setLineDash([]); c.globalAlpha = 1;
      timed(stats.gigs, t0);
    },
    top(ink, lv) {
      const t0 = performance.now();
      touchFrame(ink, lv);
      const { k, W, H } = lv, ox = W / 2 - lv.x * k, oz = H / 2 - lv.z * k, r = pinRadius(k) + 5;
      const hot = hotOf(lv, LAYER_IDS.gigs);
      layoutTags(ink, lv);
      // (a turning dashed ring on every pin that counts: not the solid ring of a medal won)
      ink.lineDashOffset = -(lv.now / 70) % 9;
      for (const p of spots) {
        const tone = SIZE_TONE[p.gig.size] ?? TONES.gold, on = p.gig.id === hot;
        for (const t of p.targets) {
          const px = t.x * k + ox, py = t.z * k + oz;
          if (px < -20 || py < -20 || px > W + 20 || py > H + 20) continue;
          ink.beginPath(); ink.arc(px, py, r, 0, Math.PI * 2);
          ink.setLineDash(NO_DASH); ink.lineWidth = on ? 6.5 : 5.5; ink.strokeStyle = 'rgba(18,23,28,.85)'; ink.stroke();
          ink.setLineDash(RING_DASH); ink.lineWidth = on ? 3.2 : 2.4; ink.strokeStyle = tone; ink.stroke();
        }
      }
      ink.setLineDash(NO_DASH); ink.lineDashOffset = 0;
      // (the stems and points first, then the tags: a tag is never crossed by another's stem)
      for (let i = 0; i < spots.length; i++) {
        const p = spots[i], t = tags[i];
        if (!t?.on) continue;
        const tone = SIZE_TONE[p.gig.size] ?? TONES.gold;
        if (t.tip > t.y0 + 25) stem(ink, t.cx, t.y0 + 18, t.tip, tone);
        if (p.kind === 'district' && t.tip >= 0) { ink.beginPath(); ink.arc(p.x * k + ox, p.z * k + oz, 4.5, 0, Math.PI * 2); ink.fillStyle = tone; ink.fill(); ink.lineWidth = 2; ink.strokeStyle = DARK; ink.stroke(); }
      }
      for (let i = 0; i < spots.length; i++) {
        const p = spots[i], t = tags[i];
        if (t?.on) pill(ink, t.x0, t.y0, t.w, payText(p), SIZE_TONE[p.gig.size] ?? TONES.gold, p.gig.id === hot, t.cx, t.tip);
      }
      topTimed(t0);
    },
    hit(px, py) {
      const pad = Math.max(0, reach() - 11);
      for (let i = spots.length - 1; i >= 0; i--) {
        const t = tags[i];
        if (!t?.on || px < t.x0 - pad || px > t.x0 + t.w + pad || py < t.y0 - pad || py > t.y0 + 18 + pad) continue;
        const p = spots[i];
        return told(LAYER_IDS.gigs, { id: p.gig.id, px: t.cx, py: t.y0, kick: kickOf(p), name: p.gig.title, pick: p.pick });
      }
      return null;
    },
    side(api) {
      if (!spots.length) return null;
      places ??= districtPlaces(src.districts);
      const sec = el('div', { class: 'lm-sec', data: { layer: LAYER_IDS.gigs } }, el('h3', { text: 'Gigs on the map' }));
      for (const p of spots) {
        const tone = SIZE_TONE[p.gig.size] ?? TONES.gold;
        const row = el('div', { class: 'item lm-row', title: 'Set the waypoint for this gig' + (p.kind === 'district' ? ': ' + p.district.name : p.targets[0]?.name ? ': ' + p.targets[0].name : ''), data: { kind: LAYER_IDS.gigs } },
          el('span', { class: 'lm-dot', style: { background: tone } }), el('span', { class: 'lm-n', text: p.gig.title }), el('span', { class: 's', text: money(p.gig.cents) }));
        if (p.pick.id) row.dataset.id = p.pick.id;
        row.onclick = () => {
          api.pick(p.pick);
          const box = p.kind === 'district' ? places.get(p.district.id)?.box : null;
          if (box) api.fit(box); else api.look(p.x, p.z, 0.5);
        };
        sec.append(row);
      }
      return sec;
    },
  };

  return {
    streets, relics, gigs,
    info: () => ({
      driven: { blocks: cache?.count ?? 0, points: cache?.points ?? 0, builds: cache?.builds ?? 0, version: cache?.version ?? null, missing: cache?.missing ?? 0, ms: +stats.streets.ms.toFixed(2), max: +stats.streets.max.toFixed(2) },
      relics: { circles: marks.circles.length, found: marks.found.length, sets: marks.started, ms: +stats.relics.ms.toFixed(2) },
      gigs: { places: spots.length, key, ms: +stats.gigs.ms.toFixed(2), tags: spots.map((p, i) => (tags[i]?.on ? { id: p.gig.id, pick: p.pick, x: Math.round(tags[i].cx), y: Math.round(tags[i].y0 + 9) } : null)).filter(Boolean) },
      topMs: +stats.top.toFixed(3),
      tip: pinned ? { layer: pinned.layer, id: pinned.id, text: bubble?.textContent ?? '' } : null,
    }),
  };
}
