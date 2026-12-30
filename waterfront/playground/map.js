// The city map (M, L, or a press on the small map): the pause map of an open-world game (owner, 2026-12-03: "this should look like Grand Theft
// Auto ... and you should be able to click to make your car go exactly where you need to or where things are").
// The whole city from the game's own data (land and water, parks, blocks, every street by class, street names up
// close), district names, landmarks, an icon for each thing to do, the player as an arrow that turns with the car,
// and a waypoint with its way along the streets. Drag pans, the wheel or a pinch zooms, a click sets the waypoint.
// The art is the game's own: drawn here, nothing taken from another game.
//
// The side says little (owner, 2026-12-24: "Way too much text ... Remove whatever we don't need. Esp for a mobile game"):
// the place picked with its buttons, what is on now, the few things nearest to the player. Every list is folded.
import { MapAtlas } from '../../src/ui/map-atlas.ts';
import coastSites from '../landscape/surfaces.json' with { type: 'json' };
import fortMason from '../landscape/fort-mason/surfaces.json' with { type: 'json' };
import { FOOT, MILE, distanceText } from '../units.mjs';
import { ONLINE_INK, onlineCount, onlineDrivers } from '../multiplayer/online-store.mjs';
import { SMALL, firstView, medalsWon, nearby } from './brief.mjs';
import { holding } from '../key-names.mjs';
import { MAP_GROUPS, chipOn, toggleGroup } from './map-groups.mjs';

export const MAP_INK = Object.freeze({
  water: '#1c3347', shallows: '#223d54', land: '#39414a', block: '#4a545e', blockEdge: '#2f363e', park: '#3d5a41', sand: '#6d6a52', wetland: '#2f5560',
  street: '#8a949c', main: '#d7dce0', freeway: '#f0b24a', casing: '#22282e', shore: '#5d7f9a',
  label: '#e9eef2', district: '#f4f6f8', route: '#a56bff', routeCore: '#e9dcff', me: '#ffffff',
});
const MEDAL = { gold: '#f7c774', silver: '#cfd8dc', bronze: '#c98a4b' };
const coast = [...coastSites, ...fortMason];
/** The scale bar's lengths [m, words]: the one nearest to 110 px on the page is drawn. */
const SCALE = [[100 * FOOT, '100 ft'], [250 * FOOT, '250 ft'], [500 * FOOT, '500 ft'], [1000 * FOOT, '1,000 ft'], [MILE / 4, '¼ mi'], [MILE / 2, '½ mi'], [MILE, '1 mi'], [2 * MILE, '2 mi'], [5 * MILE, '5 mi']];
const MAIN = new Set(['arterial', 'collector']), FREE = new Set(['freeway', 'ramp']), WALK = new Set(['stairs', 'path']);
/** So many things "near you". */
const NEAR = 4;
/** Pixels a metre under which a pin is a dot of its kind's colour: the whole city on a phone. */
const DOTS_K = 0.05;

/** Icons drawn in a box from -1 to 1. Each kind brings its own (kinds/<kind>.mjs `icon`): the pin, the legend and the list all use it. */
export const ICONS = {
  landmark(g) { // a four-point star
    g.beginPath();
    for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4 - Math.PI / 2, r = i % 2 ? 0.26 : 0.7; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
    g.closePath(); g.fill();
  },
};

/** A round pin with the kind's icon, r px, at (x, y). `ring`: a medal colour round it; `dim`: filtered out. Too small for an icon: a dot. */
function pin(g, x, y, r, colour, icon, { ring = null, dim = false, lift = false } = {}) {
  g.save();
  g.translate(x, y);
  g.globalAlpha = dim ? 0.22 : 1;
  if (lift) { g.shadowColor = colour; g.shadowBlur = r * 1.4; }
  g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2);
  g.fillStyle = colour; g.fill();
  g.shadowBlur = 0;
  g.lineWidth = Math.max(1.5, r * 0.2); g.strokeStyle = ring ?? '#12171c'; g.stroke();
  if (r < 6) { g.restore(); return; }
  g.scale(r * 0.82, r * 0.82);
  g.fillStyle = g.strokeStyle = '#12171c'; g.lineWidth = 0.2; g.lineCap = g.lineJoin = 'round';
  icon(g);
  g.restore();
}

/** A small canvas with a kind's pin on it, for the legend and the list. `kind`: { colour, icon }. */
export function pinCanvas(kind, px = 22) {
  const c = document.createElement('canvas'), dpr = Math.min(2, globalThis.devicePixelRatio || 1);
  c.width = c.height = px * dpr; c.style.width = c.style.height = px + 'px'; c.className = 'pin';
  const g = c.getContext('2d'); g.scale(dpr, dpr);
  pin(g, px / 2, px / 2, px / 2 - 1.5, kind.colour, kind.icon);
  return c;
}

export const MAP_CSS = `
#pg-map{position:absolute;inset:0;background:#0d1217;pointer-events:auto;display:grid;grid-template:auto 1fr auto/1fr minmax(260px,320px);font:500 14px/1.35 system-ui,-apple-system,"Segoe UI",sans-serif;color:#eef2f5;user-select:none;-webkit-user-select:none}
#pg-map .bar{grid-column:1/-1;display:flex;align-items:center;gap:18px;padding:12px 18px;background:linear-gradient(#161d24,#10161c);border-bottom:1px solid #26303a}
#pg-map .bar h2{margin:0;font:800 20px/1 system-ui;letter-spacing:.16em;text-transform:uppercase}
#pg-map .bar .tally{color:#9fb0bd;font-size:13px;flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#pg-map .stage{position:relative;min-width:0;min-height:0;overflow:hidden;background:${MAP_INK.water}}
#pg-map .stage canvas{position:absolute;inset:0;width:100%;height:100%;touch-action:none;cursor:crosshair}
#pg-map .stage canvas.drag{cursor:grabbing}#pg-map .stage canvas.over{cursor:pointer}
#pg-map .tools{position:absolute;right:14px;bottom:14px;display:flex;flex-direction:column;gap:6px}
#pg-map .tools button{width:40px;height:40px;padding:0!important;border-radius:10px!important;border:1px solid #3a4651!important;background:rgba(13,18,23,.88)!important;font:700 18px/1 system-ui!important;color:#eef2f5!important}
#pg-map .tools button.wide{font-size:11px!important;letter-spacing:.06em;text-transform:uppercase}
#pg-map .tools button:hover{border-color:#f7c774!important}
/* (the chips: four groups over the map's top left, each shown or hidden in one press) */
#pg-map .chips{position:absolute;left:12px;top:12px;right:64px;display:flex;flex-wrap:wrap;gap:6px;pointer-events:none}
#pg-map .chips button{pointer-events:auto;display:flex;align-items:center;gap:7px;height:32px;padding:0 12px!important;border-radius:16px!important;border:1px solid #3a4651!important;background:rgba(13,18,23,.88)!important;font:600 13px/1 system-ui!important;color:#eef2f5!important}
#pg-map .chips button i{width:9px;height:9px;border-radius:50%;background:var(--c)}
#pg-map .chips button[aria-pressed=false]{color:#8fa1ae!important;background:rgba(13,18,23,.6)!important}
#pg-map .chips button[aria-pressed=false] i{background:none;box-shadow:inset 0 0 0 1.5px var(--c)}
#pg-map .chips button:hover{border-color:#f7c774!important}
#pg-map .tip{position:absolute;pointer-events:none;background:rgba(13,18,23,.94);border:1px solid #3a4651;border-radius:8px;padding:5px 10px;font-size:13px;white-space:nowrap;transform:translate(-50%,-100%);margin-top:-18px}
#pg-map .tip small{display:block;color:#9fb0bd;font-size:11px;text-transform:uppercase;letter-spacing:.08em}
#pg-map .side{overflow:auto;background:#10161c;border-left:1px solid #26303a;padding:12px 12px 20px}
#pg-map h3{margin:14px 4px 5px;font:700 11px system-ui;color:#8fa1ae;text-transform:uppercase;letter-spacing:.16em}
#pg-map .legend{display:grid;grid-template-columns:1fr 1fr;gap:4px}
#pg-map .legend button{display:flex;align-items:center;gap:7px;padding:5px 8px!important;border-radius:8px!important;border:1px solid transparent!important;background:#18212a!important;font-size:12.5px!important;line-height:1.2;text-align:left;color:#eef2f5!important}
#pg-map .legend button[aria-pressed=false]{opacity:.42}
#pg-map .legend button>i{width:22px;height:22px;flex:none}
#pg-map .legend .key{display:flex;align-items:center;gap:7px;padding:5px 8px;font-size:12.5px;line-height:1.2;color:#c8d2da}
#pg-map .legend .key i{width:22px;height:22px;display:grid;place-items:center;flex:none}
#pg-map .pin{flex:none;display:block}
#pg-map .sel{position:sticky;top:-12px;z-index:2;box-shadow:0 10px 18px -8px #0b1015;margin:0 0 6px;padding:12px 14px;border-radius:12px;background:#18212a;border-left:4px solid var(--k,${MAP_INK.route})}
#pg-map .sel .kick{color:var(--k,${MAP_INK.route});font:700 11px system-ui;text-transform:uppercase;letter-spacing:.14em}
#pg-map .sel .name{font:800 19px/1.15 system-ui;margin:2px 26px 4px 0}#pg-map .sel p{margin:0 0 6px;color:#c8d2da;font-size:13px}
#pg-map .sel .meta{display:flex;flex-wrap:wrap;gap:2px 12px;color:#9fb0bd;font-size:12.5px;margin-bottom:10px}#pg-map .sel .meta b{color:#eef2f5}
/* (one big button that begins, two equal smaller ones below it; a place with nothing to begin: "Jump there" is the big one) */
#pg-map .sel .row{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
#pg-map .sel .row button{display:flex;align-items:center;justify-content:center;gap:7px;min-height:42px;padding:5px 6px;border-color:#465360;background:#232f3a;font-weight:600;white-space:nowrap}
#pg-map .sel .row button:hover{border-color:#f7c774}
#pg-map .sel .row button.main{grid-column:1/-1;min-height:52px;gap:10px;border-color:#f7c774;background:#f7c774;color:#16272b;font-size:18px;font-weight:800}
#pg-map .sel .row button.main:hover{background:#ffdb9a}
#pg-map .sel .row button.main + button:last-child{grid-column:1/-1}
#pg-map .sel .row svg{flex:none;width:19px;height:19px}
#pg-map .sel button.clear{position:absolute;right:0;top:0;width:40px;height:40px;padding:0!important;border:0!important;background:none!important;color:#9fb0bd!important;font:700 19px/1 system-ui!important}
#pg-map .sel button.clear:hover{color:#fff!important}
#pg-map .item{display:flex;align-items:center;gap:8px;padding:4px 6px;border-radius:8px;font-size:13px;cursor:pointer}
#pg-map .item:hover,#pg-map .item.on{background:#1d2832}#pg-map .item.on{box-shadow:inset 3px 0 0 ${MAP_INK.route}}
#pg-map .item.off{display:none}
#pg-map .item.mission{padding:5px 8px;margin-bottom:4px;background:#18212a;font-size:14.5px;font-weight:700}#pg-map .item.mission:hover{background:#232f3a}#pg-map .item.mission .s{color:#ffd36b;font-weight:600}
#pg-map .item .s{margin-left:auto;color:#9fb0bd;font-variant-numeric:tabular-nums;white-space:nowrap}
#pg-map details{margin-top:8px;border-top:1px solid #26303a}
#pg-map .places summary small{margin-left:8px;font-weight:500;color:#9fb0bd}
#pg-map .item.place{padding:6px 8px;align-items:flex-start}#pg-map .item.place i{flex:none;font-style:normal;color:#ffe9a8;font-size:15px;line-height:1.2}
#pg-map .item.place span:nth-child(2){flex:1;min-width:0}#pg-map .item.place em{display:block;font-style:normal;font-size:11.5px;color:#9fb0bd;margin-top:1px}
#pg-map .item.place.at{background:#2a2140;box-shadow:inset 0 0 0 2px #a56bff}
#pg-map .sel ol.turns{margin:10px 0 0;padding:0;list-style:none;font-size:13px;color:#dfe6ec;max-height:40vh;overflow:auto}
#pg-map .sel ol.turns li{display:flex;gap:8px;padding:4px 0;border-top:1px solid #26303a}#pg-map .sel ol.turns b{flex:none;width:20px;text-align:center;color:#cbb0ff}
#pg-map .sel ol.turns span{flex:1}#pg-map .sel ol.turns small{color:#9fb0bd;white-space:nowrap}
#pg-map summary{padding:11px 4px 9px;font-weight:700;font-size:13px;color:#c8d2da;cursor:pointer}#pg-map summary:hover{color:#fff}
#pg-map .hints{grid-column:1/-1;display:flex;flex-wrap:wrap;gap:4px 20px;padding:8px 18px;background:#10161c;border-top:1px solid #26303a;color:#9fb0bd;font-size:12.5px}
#pg-map .hints b{color:#eef2f5;font-weight:700;margin-right:5px}
#pg-map .tip.wrap{white-space:normal;width:max-content;max-width:min(280px,70vw)}
#pg-layer:has(#pg-map){z-index:32}
@media (max-width:760px){#pg-map{grid-template:auto 52% 1fr/1fr}#pg-map .side{border-left:0;border-top:1px solid #26303a}#pg-map .hints{display:none}#pg-map .bar .tally{display:none}#pg-map .bar h2{flex:1}}
/* A touch screen: 44 px for a finger, clear of the notch and the home bar, no line about the mouse; two fingers or a double tap
   zoom, so no buttons for it. */
@media (pointer:coarse){
  #pg-map .bar{padding:max(4px,env(safe-area-inset-top)) max(10px,env(safe-area-inset-right)) 4px max(16px,env(safe-area-inset-left))}
  #pg-map .side{padding:10px max(10px,env(safe-area-inset-right)) max(12px,env(safe-area-inset-bottom)) 10px}
  #pg-map .bar .close,#pg-map .side .item,#pg-map .legend button,#pg-map .sel .row button,#pg-map summary{min-height:44px}
  #pg-map summary{line-height:22px}
  #pg-map .sel button.clear{width:44px;height:44px}
  #pg-map .sel .row button:not(.main){gap:5px;padding:5px 2px;font-size:13px}
  #pg-map .chips button{height:40px}
  #pg-map .stage .tools button{width:44px;height:44px}#pg-map .tools .zoom,#pg-map>.hints{display:none}
}
@media (pointer:coarse) and (max-height:480px),(pointer:coarse) and (max-width:460px){#pg-map .sel{position:relative;top:0;box-shadow:none}}
@media (pointer:coarse) and (max-height:480px){#pg-map{grid-template-columns:1fr minmax(240px,290px)}}
`;

const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
/** The signs on the picked place's buttons: begin, land there, a steering wheel. */
const sign = (inner) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
const SIGNS = {
  start: sign('<path d="M7 4.5v15l12-7.5z" fill="currentColor"/>'),
  jump: sign('<path d="M3 15C4 3 16 2 17.5 13.5"/><path d="M12.8 10.2l4.8 4.6 3.6-5.6"/><path d="M12 21h10"/>'),
  drive: sign('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.2"/><path d="M3.4 10.5l6.5 1M20.6 10.5l-6.5 1M12 14.2V21"/>'),
};

/**
 * opts: host (the element the map goes in), geography { world, roads, boundary, districts }, list (the challenges), more() (the
 * missions: the same with a look { label, colour, icon } of their own, what they pay and the stars won, drawn over the rest),
 * kinds, districts (the playground's, with their sights), landmarks [{ name, x, z }], bests,
 * player() -> { x, z, heading } | null, waypoint() -> { x, z, name, id, route, s } | null,
 * describe(challenge) -> the goal line, pick({ id } | { x, z }) (set the waypoint), clear(), and the picked place's buttons: start(id) (Start now),
 * jump() (Jump there), drive() (Drive there); closed(). The "Where to?" list (issue 716): places() -> [{ id, name, line, x, z, metres }]
 * nearest first, directions(id) (the waypoint there, with its turns), steps() -> [{ glyph, text, after }] | null (the turns, for the card).
 */
export function createCityMap(opts) {
  const { host, geography, list, kinds, landmarks, bests } = opts;
  const more = () => opts.more?.() ?? [], lookOf = (c) => c.look ?? kinds[c.kind], find = (id) => list.find((o) => o.id === id) ?? more().find((o) => o.id === id) ?? null;
  const roads = geography.roads;
  let chipsBox = null, atlas = null, atlasStart = false, panel = null, canvas = null, g = null, side = null, tip = null, selBox = null, missionBox = null, nearBox = null, placeBox = null, raf = 0;
  let placeAt = -1; // (the row of the "Where to?" list the keys or the controller are on; -1: none)
  let W = 0, H = 0, dpr = 1;
  // the view: the world point at the middle of the canvas and the pixels per metre
  const view = { x: 0, z: 0, k: 0.1 };
  let minK = 0.03;
  const MAX_K = 3.2;
  let base = null, baseView = null, baseDirty = true, lastPaintMs = 0, paintAt = 0;
  const filter = new Set([...Object.keys(kinds), 'mission']);
  let hover = null, selected = null, clock = 0;
  const finger = globalThis.matchMedia?.('(pointer: coarse)') ?? null; // (a touch screen)
  const unfolded = new Set(); // (the folded lists the player has opened: they stay open)
  const PLACES_FOLD = 'Where to?';

  // ------------------------------------------------------------ layers from outside the Playground (addLayer)
  // The loops' map layer (waterfront/loops-map) draws its own things here. A layer, every part optional but id and label:
  //   { id, label, title, on (shown at first; default true), swatch() (the legend's picture, a node), count() (how many
  //     things it shows, or how far the player is; '0': nothing to show now, so no place in the legend), now() (true:
  //     its part of the side is about something on at this moment and stands in sight; the others are in the folded list),
  //     version() (the ground picture is painted again when it changes),
  //     base(c, { k, box }) (drawn into the ground picture after the streets, in metres),
  //     top(ink, lv) (drawn each map frame over the pins, in pixels), district(id, k) (a line under a district's
  //     name: { text, colour } or null), hit(px, py, lv) (what lies under the pointer: { px, py, kick, name, pick? }),
  //     side(api) (its own part of the side list, a node: api = { fit(box), look(x, z, k), pick(target), player() }) }
  // Its id is a key of `filter` like a kind's: its legend button shows and hides it. Nothing of it runs while the map is shut.
  const layers = [], painted = new Map();
  const lv = { x: 0, z: 0, k: 0.1, W: 0, H: 0, now: 0, hover: null, toScreen: (x, z) => toScreen(x, z), toWorld: (px, py) => toWorld(px, py) };
  const layerCall = (l, fn, ...args) => { try { return l[fn]?.(...args) ?? null; } catch (error) { console.warn('map layer ' + l.id, error); return null; } };
  const districtLine = (id, k) => { for (const l of layers) if (l.district && filter.has(l.id)) { const s = layerCall(l, 'district', id, k); if (s) return s; } return null; };
  function layerHit(x, y) {
    for (let i = layers.length - 1; i >= 0; i--) {
      const l = layers[i];
      if (!l.hit || !filter.has(l.id)) continue;
      const h = layerCall(l, 'hit', x, y, lv);
      if (h) return { ...h, layer: l.id };
    }
    return null;
  }
  let focusAt = null; // (where the map opens next: focus())

  // ------------------------------------------------------------ the street lists, once
  const classes = { street: [], main: [], freeway: [] };
  const bounds = { x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity };
  for (const e of roads.edges) {
    if (!e.points || e.points.length < 2 || WALK.has(e.kind)) continue;
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity, len = 0;
    for (let i = 0; i < e.points.length; i++) {
      const [x, z] = e.points[i];
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
      if (i) len += Math.hypot(x - e.points[i - 1][0], z - e.points[i - 1][1]);
    }
    const cls = FREE.has(e.kind) ? 'freeway' : MAIN.has(e.kind) ? 'main' : 'street';
    classes[cls].push({ points: e.points, name: e.name ?? '', width: Math.max(5, Math.min(30, e.widthM ?? 8)), x0, z0, x1, z1, len, cls });
    bounds.x0 = Math.min(bounds.x0, x0); bounds.x1 = Math.max(bounds.x1, x1); bounds.z0 = Math.min(bounds.z0, z0); bounds.z1 = Math.max(bounds.z1, z1);
  }
  // the district names, each at the middle of its largest piece
  const places = [];
  for (const d of geography.districts?.districts ?? []) {
    let best = null;
    for (const [outer] of d.polygons ?? []) {
      let a = 0, cx = 0, cz = 0;
      for (let i = 0; i < outer.length; i++) { const p = outer[i], q = outer[(i + 1) % outer.length], w = p[0] * q[1] - q[0] * p[1]; a += w; cx += (p[0] + q[0]) * w; cz += (p[1] + q[1]) * w; }
      if (Math.abs(a) > (best?.a ?? 0)) best = { a: Math.abs(a), x: cx / (3 * a), z: cz / (3 * a) };
    }
    if (best) places.push({ id: d.id, name: String(d.name).split('/')[0].toUpperCase(), x: best.x, z: best.z, area: best.a / 2 });
  }
  places.sort((p, q) => q.area - p.area);

  const toScreen = (x, z) => [(x - view.x) * view.k + W / 2, (z - view.z) * view.k + H / 2];
  const toWorld = (px, py) => ({ x: (px - W / 2) / view.k + view.x, z: (py - H / 2) / view.k + view.z });
  function clampView() {
    view.k = Math.max(minK, Math.min(MAX_K, view.k));
    view.x = Math.max(bounds.x0 - 600, Math.min(bounds.x1 + 600, view.x));
    view.z = Math.max(bounds.z0 - 600, Math.min(bounds.z1 + 600, view.z));
  }
  function fit(x0, z0, x1, z1, pad = 60) {
    view.x = (x0 + x1) / 2; view.z = (z0 + z1) / 2;
    view.k = Math.min((W - pad * 2) / Math.max(1, x1 - x0), (H - pad * 2) / Math.max(1, z1 - z0));
    clampView(); baseDirty = true;
  }
  function fitThings() {
    const all = [...list, ...more()], xs = all.map((c) => c.start.x), zs = all.map((c) => c.start.z), me = opts.player();
    if (me) { xs.push(me.x); zs.push(me.z); }
    fit(Math.min(...xs) - 300, Math.min(...zs) - 300, Math.max(...xs) + 300, Math.max(...zs) + 300);
  }
  /** On a phone the map opens on the streets round the player, or on the way to the waypoint. False on a bigger one. */
  function lookNear() {
    const at = firstView({ W, H, me: opts.player(), points: opts.waypoint()?.route?.points });
    if (!at) return false;
    Object.assign(view, at); clampView(); baseDirty = true;
    return true;
  }
  function zoomAt(px, py, factor) {
    const before = toWorld(px, py);
    view.k = Math.max(minK, Math.min(MAX_K, view.k * factor));
    view.x = before.x - (px - W / 2) / view.k; view.z = before.z - (py - H / 2) / view.k;
    clampView(); baseDirty = true;
  }

  // ------------------------------------------------------------ the ground picture (land, water, parks, blocks, streets, street names)
  function paintBase() {
    const t0 = performance.now();
    if (!base) base = document.createElement('canvas');
    if (base.width !== canvas.width || base.height !== canvas.height) { base.width = canvas.width; base.height = canvas.height; }
    const c = base.getContext('2d'), k = view.k;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.fillStyle = MAP_INK.water; c.fillRect(0, 0, base.width, base.height);
    c.setTransform(dpr * k, 0, 0, dpr * k, dpr * (W / 2 - view.x * k), dpr * (H / 2 - view.z * k));
    const half = { x: W / 2 / k, z: H / 2 / k }, box = [view.x - half.x, view.z - half.z, view.x + half.x, view.z + half.z];
    const seen = (f) => f.x1 >= box[0] && f.x0 <= box[2] && f.z1 >= box[1] && f.z0 <= box[3];
    const features = atlas.query(box, k >= 0.3); // (the blocks below)
    c.lineJoin = c.lineCap = 'round';
    // land: the ground cells that are not water (a hair wider than a cell, so no seams show)
    c.fillStyle = MAP_INK.land;
    for (const f of features) if (f.kind === 'ground') {
      const fd = f.field, s = fd.cellSizeM, e = 0.6 / k;
      if (!fd.water) { c.fillRect(fd.x0, fd.z0, (fd.nx - 1) * s + e, (fd.nz - 1) * s + e); continue; }
      const z0 = Math.max(0, Math.floor((box[1] - fd.z0) / s)), z1 = Math.min(fd.nz - 1, Math.ceil((box[3] - fd.z0) / s));
      for (let z = z0; z < z1; z++) {
        let run = -1;
        for (let x = 0; x < fd.nx; x++) {
          const land = x < fd.nx - 1 && fd.water[z * fd.nx + x] !== 1;
          if (land && run < 0) run = x;
          if (!land && run >= 0) { c.fillRect(fd.x0 + run * s, fd.z0 + z * s, (x - run) * s + e, s + e); run = -1; }
        }
      }
    }
    const fillRings = (rows, colour, edge = null) => {
      if (!rows.length) return;
      const path = new Path2D();
      for (const f of rows) for (const ring of f.rings) { ring.forEach(([x, z], i) => (i ? path.lineTo(x, z) : path.moveTo(x, z))); path.closePath(); }
      c.fillStyle = colour; c.fill(path, 'evenodd');
      if (edge) { c.strokeStyle = edge; c.lineWidth = 1 / k; c.stroke(path); }
    };
    fillRings(features.filter((f) => f.kind === 'park'), MAP_INK.park);
    for (const site of coast) {
      const [x0, z0, x1, z1] = site.bounds;
      if (x1 < box[0] || x0 > box[2] || z1 < box[1] || z0 > box[3]) continue;
      for (const kind of ['meadow', 'sand', 'wetland']) fillRings(site.areas.filter((a) => a.kind === kind).map((a) => ({ rings: [a.ring] })), kind === 'meadow' ? MAP_INK.park : MAP_INK[kind]);
    }
    fillRings(features.filter((f) => f.kind === 'water'), MAP_INK.shallows);
    // the blocks: buildings once they are a few pixels across
    if (k >= 0.3) fillRings(features.filter((f) => f.kind === 'building' && (f.bounds[2] - f.bounds[0]) * k >= 1.5), MAP_INK.block, k >= 0.9 ? MAP_INK.blockEdge : null);
    c.strokeStyle = MAP_INK.shore; c.lineWidth = 1.4 / k; c.beginPath();
    for (const f of features) if (f.kind === 'shore') f.points.forEach(([x, z], i) => (i ? c.lineTo(x, z) : c.moveTo(x, z)));
    c.stroke();
    // the streets: a dark casing under each class, then the class's colour; never thinner than a hairline
    const widths = { street: Math.max(0.55, 7 * k), main: Math.max(1.5, 11 * k), freeway: Math.max(2.2, 13 * k) };
    const paths = {};
    for (const cls of ['street', 'main', 'freeway']) {
      const path = new Path2D();
      for (const r of classes[cls]) { if (!seen(r)) continue; r.points.forEach(([x, z], i) => (i ? path.lineTo(x, z) : path.moveTo(x, z))); }
      paths[cls] = path;
    }
    for (const cls of ['street', 'main', 'freeway']) {
      if (cls !== 'street' || k > 0.25) { c.strokeStyle = MAP_INK.casing; c.lineWidth = (widths[cls] + 2) / k; c.stroke(paths[cls]); }
      c.globalAlpha = cls === 'street' ? Math.min(1, 0.45 + k * 1.4) : 1;
      c.strokeStyle = MAP_INK[cls]; c.lineWidth = widths[cls] / k; c.stroke(paths[cls]);
      c.globalAlpha = 1;
    }
    // (the layers from outside, over the streets and under their names: the loops' streets driven, relic circles)
    for (const l of layers) {
      painted.set(l, layerCall(l, 'version'));
      if (l.base && filter.has(l.id)) { c.save(); layerCall(l, 'base', c, { k, box }); c.restore(); }
    }
    // street names: the main streets from a middle zoom, every street up close
    if (k >= 0.22) {
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.font = '600 11px system-ui,sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineWidth = 3; c.lineJoin = 'round';
      const used = new Map(), placed = [];
      for (const cls of k >= 0.75 ? ['freeway', 'main', 'street'] : ['freeway', 'main']) for (const r of classes[cls]) {
        if (!r.name || !seen(r)) continue;
        const w = c.measureText(r.name).width;
        if (r.len * k < w + 14) continue;
        // (the middle of the edge, and its direction there)
        let left = r.len / 2, mx = 0, mz = 0, ang = 0;
        for (let i = 1; i < r.points.length; i++) {
          const a = r.points[i - 1], b = r.points[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
          if (left <= l && l > 0) { mx = a[0] + (b[0] - a[0]) * left / l; mz = a[1] + (b[1] - a[1]) * left / l; ang = Math.atan2(b[1] - a[1], b[0] - a[0]); break; }
          left -= l;
        }
        const [px, py] = toScreen(mx, mz);
        if (px < 30 || py < 14 || px > W - 30 || py > H - 14) continue;
        // (the same name again only a good way along; no two names on top of each other)
        const prior = used.get(r.name);
        if (prior && prior.some(([qx, qy]) => Math.hypot(qx - px, qy - py) < 320)) continue;
        if (placed.some(([qx, qy, qw]) => Math.abs(qx - px) < (qw + w) / 2 + 6 && Math.abs(qy - py) < 15)) continue;
        if (Math.cos(ang) < 0) ang += Math.PI;
        c.save(); c.translate(px, py); c.rotate(ang);
        // (dark between the words too: the light street showed there as an apostrophe, "Pine'St")
        c.fillStyle = c.strokeStyle = 'rgba(18,23,28,.9)'; c.fillRect(-w / 2, -4.5, w, 9);
        c.fillStyle = cls === 'street' ? '#c3ccd3' : '#f1f4f6';
        c.strokeText(r.name, 0, 0); c.fillText(r.name, 0, 0); c.restore();
        placed.push([px, py, w]); if (prior) prior.push([px, py]); else used.set(r.name, [[px, py]]);
      }
    }
    baseView = { ...view };
    baseDirty = false;
    lastPaintMs = performance.now() - t0;
  }

  // ------------------------------------------------------------ what lies on top: names, landmarks, the way, the pins, the player
  let hits = [];
  function paint(now) {
    const ink = g;
    ink.setTransform(1, 0, 0, 1, 0, 0);
    // (a layer from outside that changed, a new driven block, paints the ground picture again)
    for (const l of layers) if (l.version && filter.has(l.id) && layerCall(l, 'version') !== painted.get(l)) baseDirty = true;
    // (a slow ground picture waits for the hand to stop; meanwhile the last one is shown moved and scaled)
    if (baseDirty && (!baseView || lastPaintMs < 28 || now >= paintAt)) paintBase();
    ink.fillStyle = MAP_INK.water; ink.fillRect(0, 0, canvas.width, canvas.height);
    if (baseView) {
      const s = view.k / baseView.k, [ox, oy] = toScreen(baseView.x, baseView.z);
      ink.imageSmoothingEnabled = true;
      ink.drawImage(base, (ox - (W / 2) * s) * dpr, (oy - (H / 2) * s) * dpr, base.width * s, base.height * s);
    }
    ink.setTransform(dpr, 0, 0, dpr, 0, 0);
    ink.lineJoin = ink.lineCap = 'round';
    const k = view.k, placed = [];
    lv.x = view.x; lv.z = view.z; lv.k = k; lv.W = W; lv.H = H; lv.now = now;
    const clear = (x, y, w, h) => !placed.some(([qx, qy, qw, qh]) => Math.abs(qx - x) < (qw + w) / 2 && Math.abs(qy - y) < (qh + h) / 2);

    // the way to the waypoint
    const wp = opts.waypoint();
    if (wp?.route) {
      const pts = wp.route.points, from = Math.max(1, wp.i ?? 1);
      const trace = () => {
        ink.beginPath();
        const me = opts.player();
        if (me) ink.moveTo(...toScreen(me.x, me.z)); else ink.moveTo(...toScreen(pts[from - 1][0], pts[from - 1][1]));
        for (let i = from; i < pts.length; i++) ink.lineTo(...toScreen(pts[i][0], pts[i][1]));
      };
      trace(); ink.strokeStyle = 'rgba(18,12,30,.85)'; ink.lineWidth = 8; ink.stroke();
      trace(); ink.strokeStyle = MAP_INK.route; ink.lineWidth = 5; ink.stroke();
      ink.setLineDash([2, 12]); ink.lineDashOffset = -(now / 40) % 14;
      trace(); ink.strokeStyle = MAP_INK.routeCore; ink.lineWidth = 2; ink.stroke();
      ink.setLineDash([]);
    }

    // district names: big and spaced, fading as the streets take over
    const dAlpha = Math.max(0, Math.min(1, (0.75 - k) / 0.3));
    if (dAlpha > 0.02) {
      const size = k < 0.07 ? 10 : k < 0.14 ? 11.5 : 13;
      ink.font = `800 ${size}px system-ui,sans-serif`; ink.textAlign = 'center'; ink.textBaseline = 'middle';
      try { ink.letterSpacing = '2px'; } catch { /* older browsers: no spacing */ }
      for (const p of places) {
        const [cx, py] = toScreen(p.x, p.z);
        if (cx < -40 || py < -10 || cx > W + 40 || py > H + 10) continue;
        const w = ink.measureText(p.name).width + 14;
        // (a name near the edge moves in, so that it is whole: "BAYVIEW HUNTERS POINT" on a phone held upright)
        const px = cx > 0 && cx < W && w < W ? Math.max(w / 2, Math.min(W - w / 2, cx)) : cx;
        // (a line under the name from a layer: the loops' share of the district driven)
        const sub = districtLine(p.id, k);
        let sw = 0;
        if (sub) { ink.save(); try { ink.letterSpacing = '0px'; } catch { /* as below */ } ink.font = '700 10.5px system-ui,sans-serif'; sw = ink.measureText(sub.text).width + 10; ink.restore(); }
        const bw = Math.max(w, sw), bh = size + 8 + (sub ? 14 : 0), by = py + (sub ? 7 : 0);
        if (Math.sqrt(p.area) * k < w * 0.45 || !clear(px, by, bw, bh)) continue;
        placed.push([px, by, bw, bh]);
        ink.globalAlpha = dAlpha * 0.92;
        ink.lineWidth = 3.5; ink.strokeStyle = 'rgba(18,23,28,.8)'; ink.strokeText(p.name, px, py);
        ink.fillStyle = MAP_INK.district; ink.fillText(p.name, px, py);
        if (sub) {
          ink.save(); try { ink.letterSpacing = '0px'; } catch { /* as below */ }
          ink.font = '700 10.5px system-ui,sans-serif'; ink.lineWidth = 3; ink.strokeStyle = 'rgba(18,23,28,.85)'; ink.strokeText(sub.text, px, py + size / 2 + 9);
          ink.fillStyle = sub.colour ?? MAP_INK.label; ink.fillText(sub.text, px, py + size / 2 + 9);
          ink.restore();
        }
      }
      ink.globalAlpha = 1;
      try { ink.letterSpacing = '0px'; } catch { /* as above */ }
    }

    // landmarks: a star and the name
    if (k >= 0.085) {
      ink.font = '700 11.5px system-ui,sans-serif'; ink.textAlign = 'left'; ink.textBaseline = 'middle';
      for (const m of landmarks) {
        const [px, py] = toScreen(m.x, m.z);
        if (px < -20 || py < -20 || px > W + 20 || py > H + 20) continue;
        ink.save(); ink.translate(px, py); ink.scale(7, 7); ink.fillStyle = '#12171c'; ink.globalAlpha = 0.9; ICONS.landmark(ink);
        ink.scale(0.72, 0.72); ink.globalAlpha = 1; ink.fillStyle = '#ffe9a8'; ICONS.landmark(ink); ink.restore();
        const w = ink.measureText(m.name).width;
        if (k >= 0.16 && clear(px + 10 + w / 2, py, w + 10, 15)) {
          placed.push([px + 10 + w / 2, py, w + 10, 15]);
          ink.lineWidth = 3; ink.strokeStyle = 'rgba(18,23,28,.85)'; ink.strokeText(m.name, px + 10, py);
          ink.fillStyle = '#ffe9a8'; ink.fillText(m.name, px + 10, py);
        }
      }
    }

    // the things to do
    hits = [];
    const r = k < DOTS_K ? 4 : Math.max(7.5, Math.min(13, 6 + k * 22)), reach = finger?.matches ? 18 : r + 5;
    for (const set of [list, more()]) for (const c of set) {
      const [px, py] = toScreen(c.start.x, c.start.z);
      if (px < -20 || py < -20 || px > W + 20 || py > H + 20) continue;
      // (a mission stands out: twice as big, never a dot)
      const on = filter.has(c.kind);
      if (!on && selected !== c.id) continue; // (a group hidden from the chips or the key is gone from the map, not dimmed)
      const best = bests.get(c.id), hot = hover === c || selected === c.id, big = c.look ? Math.max(12, r * 1.6) : r;
      pin(ink, px, py, hot ? Math.max(9, big + 2.5) : big, lookOf(c).colour, lookOf(c).icon, { ring: best?.medal ? MEDAL[best.medal] : c.stars ? MEDAL.gold : hot || c.look ? '#fff' : null, dim: !on, lift: hot || Boolean(c.look) });
      if (on) hits.push({ c, px, py, r: Math.max(reach, big + 4), big });
    }
    // (names beside the pins once there is room)
    // (a mission's from a far zoom on: "it needs to be easy to understand", owner, 2026-12-24)
    if (k >= DOTS_K) {
      ink.textAlign = 'left'; ink.textBaseline = 'middle';
      for (const { c, px, py, big } of [...hits].reverse()) {
        if (!c.look && k < 0.55) continue;
        ink.font = c.look ? '800 13px system-ui,sans-serif' : '600 11.5px system-ui,sans-serif';
        const w = ink.measureText(c.name).width, x = px + big + 6;
        if (!clear(x + w / 2, py, w + 10, 15)) continue;
        placed.push([x + w / 2, py, w + 10, 15]);
        ink.lineWidth = 3.5; ink.strokeStyle = 'rgba(18,23,28,.9)'; ink.strokeText(c.name, x, py);
        ink.fillStyle = '#fff'; ink.fillText(c.name, x, py);
      }
    }
    // (the layers from outside, over the pins: the loops' relic marks and gig tags)
    for (const l of layers) if (l.top && filter.has(l.id)) { ink.save(); layerCall(l, 'top', ink, lv); ink.restore(); }

    // the waypoint: a ring that breathes, and a flag
    if (wp) {
      const [px, py] = toScreen(wp.x, wp.z), beat = 0.5 + 0.5 * Math.sin(now / 260);
      ink.beginPath(); ink.arc(px, py, 13 + beat * 7, 0, Math.PI * 2); ink.strokeStyle = MAP_INK.route; ink.globalAlpha = 0.75 - beat * 0.5; ink.lineWidth = 3; ink.stroke();
      ink.globalAlpha = 1;
      if (!wp.id) {
        ink.beginPath(); ink.arc(px, py, 7, 0, Math.PI * 2); ink.fillStyle = MAP_INK.route; ink.fill(); ink.lineWidth = 2.5; ink.strokeStyle = '#fff'; ink.stroke();
        ink.beginPath(); ink.arc(px, py, 2.4, 0, Math.PI * 2); ink.fillStyle = '#fff'; ink.fill();
      }
    }

    // everyone else with the game open (multiplayer/online-store.mjs): a blue arrow each, named where there is room
    const others = onlineDrivers();
    for (const o of others) {
      const [px, py] = toScreen(o.x, o.z);
      if (px < -20 || py < -20 || px > W + 20 || py > H + 20) continue;
      ink.save(); ink.translate(px, py); ink.rotate(o.heading ?? 0);
      ink.beginPath(); ink.moveTo(0, -9); ink.lineTo(6.5, 7); ink.lineTo(0, 3.5); ink.lineTo(-6.5, 7); ink.closePath();
      ink.fillStyle = ONLINE_INK; ink.strokeStyle = '#0d1a22'; ink.lineWidth = 2; ink.stroke(); ink.fill();
      ink.restore();
      // (a driver the player hid has no name here: online-safety/hidden.mjs)
      if (o.name && (others.length <= 40 || k > 0.3)) {
        ink.font = '700 11px system-ui,sans-serif';
        const w = ink.measureText(o.name).width;
        if (clear(px, py - 17, w + 8, 14)) {
          placed.push([px, py - 17, w + 8, 14]);
          ink.textAlign = 'center'; ink.textBaseline = 'middle'; ink.lineWidth = 3; ink.strokeStyle = 'rgba(10,16,22,.9)';
          ink.strokeText(o.name, px, py - 17); ink.fillStyle = '#c9ecff'; ink.fillText(o.name, px, py - 17);
        }
      }
    }
    const count = onlineCount();
    if (count > 1) {
      ink.font = '700 12px system-ui,sans-serif'; ink.textAlign = 'right'; ink.textBaseline = 'middle';
      const text = count + ' drivers online', w = ink.measureText(text).width;
      ink.fillStyle = 'rgba(13,18,23,.82)'; ink.beginPath(); ink.roundRect(W - 30 - w, 62, w + 24, 22, 11); ink.fill();
      ink.beginPath(); ink.arc(W - 22 - w, 73, 4, 0, Math.PI * 2); ink.fillStyle = ONLINE_INK; ink.fill();
      ink.fillStyle = '#eef2f5'; ink.fillText(text, W - 14, 73);
    }

    // the player: an arrow that turns with the car, in a soft halo
    const me = opts.player();
    if (me) {
      const [px, py] = toScreen(me.x, me.z), beat = (now / 1400) % 1;
      ink.beginPath(); ink.arc(px, py, 10 + beat * 16, 0, Math.PI * 2); ink.strokeStyle = MAP_INK.me; ink.globalAlpha = 0.5 * (1 - beat); ink.lineWidth = 2; ink.stroke();
      ink.globalAlpha = 1;
      ink.save(); ink.translate(px, py); ink.rotate(me.heading ?? 0);
      ink.beginPath(); ink.moveTo(0, -13); ink.lineTo(9, 10); ink.lineTo(0, 5); ink.lineTo(-9, 10); ink.closePath();
      ink.fillStyle = MAP_INK.me; ink.strokeStyle = '#12171c'; ink.lineWidth = 2.5; ink.stroke(); ink.fill();
      ink.restore();
    }

    // north (a small map does without: it is always up), and a scale bar
    if (W >= SMALL.width) {
      ink.save(); ink.translate(W - 34, 34);
      ink.beginPath(); ink.arc(0, 0, 19, 0, Math.PI * 2); ink.fillStyle = 'rgba(13,18,23,.82)'; ink.fill(); ink.strokeStyle = '#3a4651'; ink.lineWidth = 1; ink.stroke();
      ink.beginPath(); ink.moveTo(0, -14); ink.lineTo(5, -2); ink.lineTo(-5, -2); ink.closePath(); ink.fillStyle = '#ff6b5a'; ink.fill();
      ink.font = '800 10px system-ui,sans-serif'; ink.textAlign = 'center'; ink.textBaseline = 'middle'; ink.fillStyle = '#eef2f5'; ink.fillText('N', 0, 8);
      ink.restore();
    }
    const want = 110 / k, [step, label] = SCALE.reduce((a, b) => (Math.abs(b[0] - want) < Math.abs(a[0] - want) ? b : a));
    ink.fillStyle = 'rgba(13,18,23,.82)'; ink.fillRect(12, H - 34, step * k + 16, 24);
    ink.strokeStyle = '#eef2f5'; ink.lineWidth = 2; ink.beginPath(); ink.moveTo(20, H - 20); ink.lineTo(20, H - 15); ink.lineTo(20 + step * k, H - 15); ink.lineTo(20 + step * k, H - 20); ink.stroke();
    ink.font = '600 10.5px system-ui,sans-serif'; ink.textAlign = 'left'; ink.fillStyle = '#eef2f5'; ink.fillText(label, 24, H - 25);
  }

  function frame(now) {
    if (!panel) return;
    raf = requestAnimationFrame(frame);
    clock = now;
    // (the full world came in while the map is open: draw from it now, not at the next opening)
    if (atlasStart && !geography.world?.startArea) {
      atlas = new MapAtlas({ tiles: geography.world?.tiles ?? [], roads: null, boundary: geography.boundary, districts: geography.districts });
      atlasStart = false; base = null; baseView = null; baseDirty = true;
    }
    const r = canvas.getBoundingClientRect(), d = Math.min(2, globalThis.devicePixelRatio || 1);
    if (r.width < 2 || r.height < 2) return;
    if (Math.round(r.width) !== W || Math.round(r.height) !== H || d !== dpr) {
      const first = !W;
      W = Math.round(r.width); H = Math.round(r.height); dpr = d;
      canvas.width = W * dpr; canvas.height = H * dpr;
      minK = Math.min(W / (bounds.x1 - bounds.x0 + 1400), H / (bounds.z1 - bounds.z0 + 1400));
      if (first) { if (!takeFocus() && !lookNear()) fitThings(); } else { clampView(); baseDirty = true; }
    }
    try { paint(now); } catch (error) { console.error('playground map', error); }
  }

  // ------------------------------------------------------------ the side: the place picked, what is on, what is near, the folded lists
  function refreshSide() {
    if (!side) return;
    fillMissions(); fillNear();
    for (const row of side.querySelectorAll('.item')) {
      row.classList.toggle('on', row.dataset.id === selected);
      row.classList.toggle('off', !filter.has(row.dataset.kind));
    }
    for (const b of side.querySelectorAll('.legend button')) b.setAttribute('aria-pressed', String(filter.has(b.dataset.kind)));
    fillChips();
    const wp = opts.waypoint();
    selBox.replaceChildren();
    selBox.hidden = !wp;
    fillPlaces();
    if (!wp) return;
    const c = wp.id ? find(wp.id) : null, best = c && bests.get(c.id);
    selBox.style.setProperty('--k', c ? lookOf(c).colour : MAP_INK.route);
    const meta = el('div', { className: 'meta' });
    if (wp.route) meta.append(el('b', { textContent: distanceText(Math.max(0, wp.route.length - (wp.s ?? 0))) }));
    if (c) meta.append(el('span', { textContent: opts.describe(c) }));
    if (best) meta.append(el('span', { textContent: `Best ${best.score}${best.medal ? ' · ' + best.medal : ''}` }));
    const row = el('div', { className: 'row' });
    const button = (kind, className, text, title, fn) => { const b = el('button', { className, title }); b.innerHTML = SIGNS[kind]; b.append(text); b.onclick = fn; row.append(b); };
    if (c) button('start', 'go main', 'Start now', 'Go there and start it', () => opts.start(c.id));
    button('jump', c ? 'jump' : 'jump main', 'Jump there', 'Put your car there now', () => opts.jump?.());
    if (opts.drive) button('drive', 'drive', 'Drive there', 'The car drives itself there. Steer or brake to take over.', () => opts.drive());
    const clear = el('button', { className: 'clear', textContent: '×', title: 'Clear the waypoint', ariaLabel: 'Clear the waypoint' }); clear.onclick = () => opts.clear();
    selBox.append(el('div', { className: 'kick', textContent: c ? lookOf(c).label : 'Your goal' }), el('div', { className: 'name', textContent: c ? c.name : wp.name }));
    if (c) selBox.append(el('p', { textContent: c.line }));
    else if (wp.line) selBox.append(el('p', { textContent: wp.line }));
    selBox.append(meta, row, clear);
    // (directions to a famous place: every turn, in order)
    const turns = opts.steps?.();
    if (turns?.length) selBox.append(el('ol', { className: 'turns', ariaLabel: 'Directions' }, ...turns.map((t) => el('li', {}, el('b', { textContent: t.glyph }), el('span', { textContent: t.text }), el('small', { textContent: t.after })))));
  }
  /** "Where to?": the famous places, nearest first, each with how far it is; a click asks for directions there (issue 716). */
  function fillPlaces() {
    if (!placeBox || !opts.places) return;
    const rows = opts.places().map((p, i) => {
      const row = el('div', { className: 'item place' + (i === placeAt ? ' at' : ''), title: 'Directions to ' + p.name, role: 'button', tabIndex: -1 },
        el('i', { textContent: '★' }), el('span', {}, p.name, el('em', { textContent: p.line })), el('span', { className: 's', textContent: p.metres === null ? '' : distanceText(p.metres) }));
      row.dataset.place = p.id;
      row.onclick = () => { placeAt = i; opts.directions?.(p.id); };
      return row;
    });
    // (folded, as "All places": the map opens with few words. The keys, the controller and the Menu's button open it)
    const d = el('details', { open: placeAt >= 0 || unfolded.has(PLACES_FOLD) }, el('summary', {}, 'Where to?', el('small', { textContent: 'directions to the sights' })), ...rows);
    d.ontoggle = () => { if (d.open) unfolded.add(PLACES_FOLD); else unfolded.delete(PLACES_FOLD); };
    placeBox.replaceChildren(d);
    placeBox.querySelector('.at')?.scrollIntoView?.({ block: 'nearest' });
  }
  /** The things nearest to the player, of the kinds the map shows. */
  function fillNear() {
    const rows = nearby(list, opts.player(), (c) => filter.has(c.kind), NEAR).map(({ c, d }) => thing(c, distanceText(d)));
    nearBox.replaceChildren(...(rows.length ? [el('h3', { textContent: 'Near you' }), ...rows] : []));
  }
  /** Every mission once, where it is nearest to the player: its stars once it is done, else how far. */
  function fillMissions() {
    const best = new Map(), me = opts.player();
    for (const c of filter.has('mission') ? more() : []) { const d = me ? Math.hypot(c.start.x - me.x, c.start.z - me.z) : 0, was = best.get(c.mission); if (!was || d < was.d) best.set(c.mission, { c, d }); }
    const rows = [...best.values()].map(({ c, d }) => { const row = thing(c, c.stars ? '★'.repeat(c.stars) + '☆'.repeat(3 - c.stars) : me ? distanceText(d) : ''); row.classList.add('mission'); return row; });
    missionBox.replaceChildren(...(rows.length ? [el('h3', { textContent: 'Missions' }), ...rows] : []));
  }
  /** A row for a thing to do: its pin, its name and `right` (words or a node). */
  function thing(c, right) {
    const row = el('div', { className: 'item', title: 'Set a waypoint to ' + c.name }, pinCanvas(lookOf(c), c.look ? 28 : 20), el('span', { textContent: c.name }), el('span', { className: 's' }, right));
    row.dataset.id = c.id; row.dataset.kind = c.kind;
    row.onclick = () => choose(c, true);
    return row;
  }
  /** A folded list; one the player opened stays open. */
  function fold(title, ...kids) {
    const d = el('details', { open: unfolded.has(title) }, el('summary', { textContent: title }), ...kids);
    d.ontoggle = () => { if (d.open) unfolded.add(title); else unfolded.delete(title); };
    return d;
  }

  function build() {
    panel = el('div', { id: 'pg-map', role: 'dialog', ariaLabel: 'City map' });
    const close = el('button', { className: 'close' }); close.append('Close', el('kbd', { textContent: 'M' })); close.onclick = () => api.close();
    const bar = el('div', { className: 'bar' }, el('h2', { textContent: 'Map' }), el('div', { className: 'tally', textContent: medalsWon(bests.tally()) }), close);
    canvas = el('canvas', { ariaLabel: 'Map of the city: click to set a waypoint' });
    g = canvas.getContext('2d');
    tip = el('div', { className: 'tip', hidden: true });
    const tools = el('div', { className: 'tools' });
    const tool = (text, title, fn, className) => { const b = el('button', { textContent: text, title, className }); b.onclick = fn; tools.append(b); };
    tool('+', 'Zoom in', () => zoomAt(W / 2, H / 2, 1.6), 'zoom');
    tool('−', 'Zoom out', () => zoomAt(W / 2, H / 2, 1 / 1.6), 'zoom');
    tool('Me', 'Center on your car', () => { const me = opts.player(); if (me) { view.x = me.x; view.z = me.z; view.k = Math.max(view.k, 0.45); clampView(); baseDirty = true; } }, 'wide');
    tool('City', 'The whole city', () => fit(bounds.x0, bounds.z0, bounds.x1, bounds.z1, 20), 'wide');
    chipsBox = el('div', { className: 'chips', role: 'group', ariaLabel: 'Show on the map' });
    const stage = el('div', { className: 'stage' }, canvas, tip, tools, chipsBox);

    side = el('div', { className: 'side' });
    selBox = el('div', { className: 'sel', hidden: true });
    missionBox = el('div', { className: 'missions' }); nearBox = el('div', { className: 'near' }); placeBox = el('div', { className: 'places' });
    // (what the layers from outside have for the side: what is on now stands in sight, the rest goes in the folded list)
    const now = [], rest = [];
    for (const l of layers) { const part = layerCall(l, 'side', sideApi); if (part) (layerCall(l, 'now') ? now : rest).push(part); }
    const districts = opts.districts.flatMap((d) => {
      const items = list.filter((c) => c.district === d.id);
      return items.length ? [el('h3', { textContent: d.name }), ...items.map((c) => thing(c, score(bests.get(c.id))))] : [];
    });
    side.append(selBox, placeBox, missionBox, ...now, nearBox, fold('All places', ...rest, ...districts), fold('Map key', legendBox()));
    const hints = el('div', { className: 'hints' });
    // (what moves in the "Where to?" list, named for what the player holds: a controller has no mouse, a touch screen no keys)
    const device = holding();
    const lines = device === 'pad' ? [['D-pad ↑ ↓', 'choose a sight'], ['A', 'directions'], ['B', 'close']]
      : [['Click', 'set your goal'], ['Double-click', 'jump there'], ['Right-click', 'clear'], ...(device === 'keys' ? [['↑ ↓', 'choose a sight'], ['Enter', 'directions'], ['Esc', 'close']] : [])];
    for (const [k2, text] of lines) hints.append(el('span', {}, el('b', { textContent: k2 }), text));
    panel.append(bar, stage, side, hints);
    host.append(panel);
    wire();
  }
  /** The best on a row of the list: the medal's dot and the score; nothing before the first run. */
  function score(best) {
    const node = document.createDocumentFragment();
    if (best?.medal) node.append(el('span', { className: 'pg-dot', style: 'background:' + MEDAL[best.medal] }));
    if (best) node.append(String(best.score));
    return node;
  }
  /** The ids a chip or a key button can show or hide on this map: the layers with something to show, the missions, the kinds. */
  function shownIds() {
    const ids = layers.filter((l) => String(layerCall(l, 'count')) !== '0').map((l) => l.id);
    if (more()[0]?.look) ids.push('mission');
    return [...ids, ...Object.keys(kinds)];
  }
  /** The chips over the map: one for each group that has something on it, pressed while all of its group shows. */
  function fillChips() {
    if (!chipsBox) return;
    const ids = shownIds();
    if (!chipsBox.childElementCount) for (const gr of MAP_GROUPS) {
      const b = el('button', { title: 'Show or hide ' + gr.label.toLowerCase() }, el('i'), gr.label);
      b.dataset.group = gr.id; b.style.setProperty('--c', gr.colour);
      b.onclick = () => { toggleGroup(gr.id, filter, shownIds()); lv.hover = null; hover = null; baseDirty = true; refreshSide(); };
      chipsBox.append(b);
    }
    for (const b of chipsBox.children) { const on = chipOn(b.dataset.group, filter, ids); b.hidden = on === null; b.setAttribute('aria-pressed', String(Boolean(on))); }
  }
  /** What each mark is, and which are shown: a button for each kind and layer, then the marks that always show. */
  function legendBox() {
    const legend = el('div', { className: 'legend' });
    const toggle = (id, title, swatch, label, changed) => {
      const b = el('button', { title }, swatch, label); b.dataset.kind = id;
      b.onclick = () => { if (filter.has(id)) filter.delete(id); else filter.add(id); changed?.(); refreshSide(); };
      legend.append(b);
    };
    for (const l of layers) {
      if (String(layerCall(l, 'count')) === '0') continue;
      toggle(l.id, l.title ?? 'Show or hide ' + String(l.label).toLowerCase(), layerCall(l, 'swatch') ?? el('i'), l.label, () => { lv.hover = null; baseDirty = true; });
    }
    const mission = more()[0]?.look;
    if (mission) toggle('mission', 'Show or hide missions', pinCanvas(mission), 'Mission');
    for (const [kind, kd] of Object.entries(kinds)) toggle(kind, 'Show or hide ' + (kd.plural ?? kd.label.toLowerCase() + 's'), pinCanvas(kd), kd.label);
    const key = (draw, text) => { const c = el('canvas'), i = el('i', {}, c); c.width = c.height = 44; c.style.width = c.style.height = '22px'; const k2 = c.getContext('2d'); k2.translate(22, 22); draw(k2); legend.append(el('div', { className: 'key' }, i, text)); };
    key((c) => { c.beginPath(); c.moveTo(0, -16); c.lineTo(11, 12); c.lineTo(0, 6); c.lineTo(-11, 12); c.closePath(); c.fillStyle = '#fff'; c.fill(); }, 'You');
    key((c) => { c.beginPath(); c.arc(0, 0, 11, 0, Math.PI * 2); c.fillStyle = MAP_INK.route; c.fill(); c.lineWidth = 4; c.strokeStyle = '#fff'; c.stroke(); }, 'Your goal');
    key((c) => { c.beginPath(); c.moveTo(0, -14); c.lineTo(10, 11); c.lineTo(0, 5); c.lineTo(-10, 11); c.closePath(); c.fillStyle = ONLINE_INK; c.fill(); }, 'Other drivers online');
    key((c) => { c.scale(15, 15); c.fillStyle = '#ffe9a8'; ICONS.landmark(c); }, 'Landmark');
    key((c) => { c.beginPath(); c.arc(0, 0, 12, 0, Math.PI * 2); c.fillStyle = '#39414a'; c.fill(); c.lineWidth = 5; c.strokeStyle = MEDAL.gold; c.stroke(); }, 'Medal won');
    return legend;
  }

  /** Set the waypoint. Its card is at the top of the side: where it does not stick there (a phone), the side goes to it. */
  function pick(target) {
    selected = target?.id ?? null;
    opts.pick(target);
    refreshSide();
    if (getComputedStyle(selBox).position !== 'sticky') side.scrollTop = 0;
  }
  function choose(c, focus) {
    pick({ id: c.id });
    if (focus) { view.x = c.start.x; view.z = c.start.z; view.k = Math.max(view.k, 0.5); clampView(); baseDirty = true; }
  }
  // (what a layer's part of the side list may do: show a place, set the waypoint)
  const sideApi = Object.freeze({
    fit: (b) => fit(b[0], b[1], b[2], b[3]),
    look: (x, z, k) => api.look(x, z, k),
    pick: (target) => pick(target),
    player: () => opts.player(),
  });
  /** Show the place focus() asked for, once: { x, z, k? } or { box }. False when none was asked. */
  function takeFocus() {
    const at = focusAt;
    focusAt = null;
    if (Array.isArray(at?.box)) { fit(at.box[0], at.box[1], at.box[2], at.box[3]); return true; }
    if (!Number.isFinite(at?.x) || !Number.isFinite(at?.z)) return false;
    view.x = at.x; view.z = at.z; view.k = Number.isFinite(at.k) ? at.k : Math.max(view.k, 0.45); clampView(); baseDirty = true;
    return true;
  }

  // ------------------------------------------------------------ the hand: drag, pinch, wheel, click
  function wire() {
    const pointers = new Map();
    // (a left click on the waypoint clears it, but only once the browser's click says it was a single click: the
    // second click of a double-click lands on the waypoint the first one set, and the dblclick then jumps there)
    let moved = 0, pinch = null, clearAsked = false;
    const local = (ev) => { const r = canvas.getBoundingClientRect(); return [ev.clientX - r.left, ev.clientY - r.top]; };
    const hitAt = (x, y) => { let best = null, bd = Infinity; for (const h of hits) { const d = Math.hypot(h.px - x, h.py - y); if (d < h.r && d < bd) { bd = d; best = h; } } return best ?? layerHit(x, y); };
    canvas.addEventListener('pointerdown', (ev) => {
      if (ev.button === 2) return;
      canvas.setPointerCapture(ev.pointerId);
      pointers.set(ev.pointerId, local(ev));
      if (pointers.size === 1) moved = 0;
      if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]) }; moved = 99; }
    });
    canvas.addEventListener('pointermove', (ev) => {
      const p = local(ev), was = pointers.get(ev.pointerId);
      if (!was) {
        const h = hitAt(p[0], p[1]);
        hover = h?.c ?? null;
        lv.hover = h && !h.c ? h : null;
        canvas.classList.toggle('over', Boolean(h?.c || h?.pick));
        tip.hidden = !h;
        if (h) {
          const best = h.c && bests.get(h.c.id);
          if (h.c) tip.replaceChildren(el('small', { textContent: lookOf(h.c).label + (best ? ' · best ' + best.score : '') }), h.c.name);
          else tip.replaceChildren(el('small', { textContent: h.kick ?? '' }), h.name ?? '');
          tip.classList.toggle('wrap', !h.c && String(h.name ?? '').length > 40);
          tip.style.left = h.px + 'px'; tip.style.top = h.py + 'px';
        }
        return;
      }
      pointers.set(ev.pointerId, p);
      if (pointers.size === 2 && pinch) {
        const [a, b] = [...pointers.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (pinch.d > 0 && d > 0) zoomAt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, d / pinch.d);
        pinch.d = d;
        paintAt = performance.now() + 140;
        return;
      }
      const dx = p[0] - was[0], dy = p[1] - was[1];
      moved += Math.abs(dx) + Math.abs(dy);
      if (moved > 6) {
        canvas.classList.add('drag'); tip.hidden = true;
        view.x -= dx / view.k; view.z -= dy / view.k; clampView(); baseDirty = true; paintAt = performance.now() + 140;
      }
    });
    const up = (ev) => {
      const was = pointers.get(ev.pointerId);
      pointers.delete(ev.pointerId);
      if (pointers.size < 2) pinch = null;
      canvas.classList.remove('drag');
      if (!was || ev.type === 'pointercancel' || moved > 6 || pointers.size) return;
      const [x, y] = local(ev), h = hitAt(x, y);
      if (h?.c) { choose(h.c, false); return; }
      if (h?.pick) { pick(h.pick); return; }
      const wp = opts.waypoint();
      if (wp) { const [wx, wy] = toScreen(wp.x, wp.z); if (Math.hypot(wx - x, wy - y) < 14) { clearAsked = true; return; } }
      pick(toWorld(x, y));
    };
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('pointerleave', () => { hover = null; lv.hover = null; tip.hidden = true; canvas.classList.remove('over'); });
    canvas.addEventListener('wheel', (ev) => {
      ev.preventDefault();
      const [x, y] = local(ev);
      zoomAt(x, y, Math.exp(-Math.max(-120, Math.min(120, ev.deltaY)) * (ev.ctrlKey ? 0.012 : 0.0028)));
      paintAt = performance.now() + 140;
    }, { passive: false });
    // (earthonline's map: a double-click goes there at once. The first click of the pair has set the waypoint. On a touch
    // screen two taps zoom in, as on every map there: "Jump there" is a button.)
    canvas.addEventListener('click', (ev) => { if (clearAsked && ev.detail <= 1) opts.clear(); clearAsked = false; });
    canvas.addEventListener('dblclick', (ev) => {
      ev.preventDefault();
      if (finger?.matches) zoomAt(...local(ev), 2);
      else if (opts.waypoint()) opts.jump?.();
    });
    canvas.addEventListener('contextmenu', (ev) => { ev.preventDefault(); opts.clear(); });
  }

  const api = {
    get isOpen() { return Boolean(panel); },
    open() {
      if (panel) return;
      // (a map drawn from a start-area world is drawn again once the full world is in: load-time/start-area.mjs)
      if (atlasStart && !geography.world?.startArea) atlas = null;
      atlas ??= new MapAtlas({ tiles: geography.world?.tiles ?? [], roads: null, boundary: geography.boundary, districts: geography.districts });
      atlasStart = Boolean(geography.world?.startArea);
      W = H = 0; base = null; baseView = null; baseDirty = true;
      selected = opts.waypoint()?.id ?? null;
      build(); refreshSide();
      raf = requestAnimationFrame(frame);
    },
    close() {
      if (!panel) return;
      cancelAnimationFrame(raf);
      panel.remove(); panel = canvas = g = side = tip = selBox = missionBox = nearBox = placeBox = null; base = null; hover = null; placeAt = -1;
      opts.closed?.();
    },
    /** The waypoint changed (set, cleared, rerouted): the side card follows. */
    refresh() { selected = opts.waypoint()?.id ?? null; refreshSide(); },
    zoom(factor) { if (panel) zoomAt(W / 2, H / 2, factor); },
    /** Move in the "Where to?" list by `step` rows (0: to the first, the nearest); the map shows the place. */
    places(step) {
      const n = opts.places?.().length ?? 0;
      if (!panel || !n) return null;
      placeAt = step === 0 || placeAt < 0 ? 0 : Math.max(0, Math.min(n - 1, placeAt + step));
      fillPlaces();
      const p = opts.places()[placeAt];
      focusAt = { x: p.x, z: p.z, k: Math.max(view.k, 0.25) }; if (W) takeFocus();
      return p.id;
    },
    /** The place the keys or the controller are on, or null. */
    placeChosen() { return placeAt >= 0 ? opts.places?.()[placeAt]?.id ?? null : null; },
    /** A layer from outside the Playground (see `layers` above), from the next open on. Returns a function that takes it off. */
    addLayer(layer) {
      if (!layer?.id || !layer.label || kinds[layer.id] || layers.some((l) => l.id === layer.id)) return () => false;
      layers.push(layer);
      if (layer.on === false) filter.delete(layer.id); else filter.add(layer.id);
      baseDirty = true;
      return () => { const i = layers.indexOf(layer); if (i < 0) return false; layers.splice(i, 1); painted.delete(layer); filter.delete(layer.id); baseDirty = true; return true; };
    },
    /** Show a place: now when the map is open, else when it opens next. { x, z, k? } (k pixels a metre) or { box: [x0, z0, x1, z1] }. */
    focus(at) { focusAt = at ?? null; if (panel && W) takeFocus(); },
    // (tests and pictures)
    project(x, z) { if (!canvas) return null; const r = canvas.getBoundingClientRect(), [px, py] = toScreen(x, z); return { x: r.left + px, y: r.top + py }; },
    look(x, z, k) { view.x = x; view.z = z; if (k) view.k = k; clampView(); baseDirty = true; },
    info: () => ({ open: Boolean(panel), view: { ...view }, size: [W, H], paintMs: +lastPaintMs.toFixed(1), pins: hits.length, hidden: Object.keys(kinds).filter((k2) => !filter.has(k2)), clock,
      layers: layers.map((l) => ({ id: l.id, on: filter.has(l.id) })) }),
  };
  return api;
}
