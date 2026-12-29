// The cab's street map as the web game's dashboard paints it, for the visionOS app. The game's
// waterfront/street-map.js keeps two 768 px sheets of the streets round the cab, heading up, and
// paints a fresh one (src/ui/map-atlas.ts paintAtlasSteps without names, then the coast's meadows,
// wetlands and sand) once the cab has gone 45 m or turned 0.85 rad from the last; instruments.js
// drawMap then draws the sheet under the route's line, the stop's ring, the main streets' names
// upright on top (street-map.js names, map-names.mjs placeNames: since Dec 24, the names stay level
// as the map turns) and the cab's arrow each frame.
//
// Here the game's own createStreetMap runs on the geography tools/export-map.mjs keeps round the
// drive's streets, its sheets painted into a canvas that writes down what it is told (a list of
// operations: the colours, the transforms, the paths and their fills and strokes, the names and
// where they go) for the app to paint with CoreGraphics (FogCityDriveKit StreetMap). A sheet is
// painted whole in one call (the game spreads one over frames, 2 ms a frame: the picture is the
// same). How wide a name is the app's fonts say (globalThis.fcMeasureText, set by the app); without
// them, a fixed share of the type's size a letter.
import { createStreetMap } from '../../waterfront/street-map.js';

/**
 * The op codes of a recorded canvas: each code is followed by its arguments, numbers as they are
 * and words (colours, fonts, names) as their place in the sheet's list of words (StreetMap.swift
 * reads them).
 */
export const MAP_OPS = Object.freeze({
  fillStyle: 1, strokeStyle: 2, lineWidth: 3, lineJoin: 4, lineCap: 5, font: 6, textAlign: 7, textBaseline: 8,
  save: 9, restore: 10, translate: 11, rotate: 12, scale: 13, setTransform: 14,
  fillRect: 15, beginPath: 16, moveTo: 17, lineTo: 18, closePath: 19, arc: 20, fill: 21, stroke: 22, fillText: 23, strokeText: 24,
});
const OP = MAP_OPS;
/** The fallback width of a letter, as a share of the type's size (no fonts to ask). */
export const LETTER_EM = 0.56;

const r6 = (v) => Math.round(v * 1e6) / 1e6, r3 = (v) => Math.round(v * 1e3) / 1e3;

/**
 * The dashboard's canvas and how the desktop page shows it (index.html `<canvas id="map" width="384" height="248">`,
 * style.css #navcard width 190px, #map height 118px), and what instruments.js sizeLetters makes of that for the
 * names: letters 12 px on the screen (`letters = 12 * canvas.width / shown`), drawn taller as the page shows the
 * canvas flatter (`tall`), at most four names on a card over 150 px wide. No button stands on the headset's map
 * (the game keeps its Map button's box free of names: `keep`).
 */
export const DASH = (() => {
  const w = 384, h = 248, shownW = 190, shownH = 118;
  return Object.freeze({ w, h, shownW, shownH, scale: 1.12, cx: w * 0.5, cy: h * 0.7, letters: 12 * w / shownW, tall: (h / shownH) / (w / shownW), most: shownW > 150 ? 4 : 2 });
})();

function textWidth(font, text) {
  const measure = globalThis.fcMeasureText;
  if (typeof measure === 'function') {
    const width = Number(measure(font, text));
    if (Number.isFinite(width)) return width;
  }
  const px = Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] ?? 10);
  return text.length * px * LETTER_EM;
}

/**
 * A canvas whose 2D context writes down what it is told (`ops`, with its `words`). A fill of the
 * whole canvas at the canvas's own transform starts the picture over (a sheet's paint begins so),
 * and counts a new `generation`. `labels: false` gives a context without fillText, as map-atlas.ts
 * paints for a context that cannot write (no names).
 */
export function recordingCanvas({ labels = true } = {}) {
  const canvas = { width: 300, height: 150, ops: [], words: [], generation: 0 };
  // (whether the transform is the canvas's own, kept with each save)
  let moved = false, fill = '#000000', font = '10px sans-serif', index = new Map();
  const saved = [];
  const word = (v) => {
    let k = index.get(v);
    if (k === undefined) { k = canvas.words.length; canvas.words.push(v); index.set(v, k); }
    return k;
  };
  const push = (...args) => { for (const a of args) canvas.ops.push(a); };
  const ctx = {
    canvas,
    set fillStyle(v) { fill = String(v); push(OP.fillStyle, word(fill)); }, get fillStyle() { return fill; },
    set strokeStyle(v) { push(OP.strokeStyle, word(String(v))); },
    set lineWidth(v) { push(OP.lineWidth, r6(v)); },
    set lineJoin(v) { push(OP.lineJoin, word(String(v))); },
    set lineCap(v) { push(OP.lineCap, word(String(v))); },
    set font(v) { font = String(v); push(OP.font, word(font)); }, get font() { return font; },
    set textAlign(v) { push(OP.textAlign, word(String(v))); },
    set textBaseline(v) { push(OP.textBaseline, word(String(v))); },
    save() { saved.push(moved); push(OP.save); },
    restore() { if (saved.length) moved = saved.pop(); push(OP.restore); },
    translate(x, y) { moved = true; push(OP.translate, r6(x), r6(y)); },
    rotate(a) { moved = true; push(OP.rotate, r6(a)); },
    scale(x, y) { moved = true; push(OP.scale, r6(x), r6(y)); },
    setTransform(a, b, c, d, e, f) { moved = !(a === 1 && b === 0 && c === 0 && d === 1 && e === 0 && f === 0); push(OP.setTransform, r6(a), r6(b), r6(c), r6(d), r6(e), r6(f)); },
    fillRect(x, y, w, h) {
      if (!moved && x <= 0 && y <= 0 && x + w >= canvas.width && y + h >= canvas.height) {
        canvas.ops = [];
        canvas.words = [];
        index = new Map();
        canvas.generation++;
        push(OP.fillStyle, word(fill));
      }
      push(OP.fillRect, r3(x), r3(y), r3(w), r3(h));
    },
    beginPath() { push(OP.beginPath); },
    moveTo(x, y) { push(OP.moveTo, r3(x), r3(y)); },
    lineTo(x, y) { push(OP.lineTo, r3(x), r3(y)); },
    closePath() { push(OP.closePath); },
    arc(x, y, radius, from, to) { push(OP.arc, r3(x), r3(y), r3(radius), r6(from), r6(to)); },
    fill() { push(OP.fill); },
    stroke() { push(OP.stroke); },
    measureText(text) { return { width: textWidth(font, String(text)) }; },
    strokeText(text, x, y) { push(OP.strokeText, word(String(text)), r3(x), r3(y)); },
    drawImage(image, ...args) { canvas.drawn = { image, args }; },
  };
  if (labels) ctx.fillText = (text, x, y) => push(OP.fillText, word(String(text)), r3(x), r3(y));
  canvas.getContext = () => ctx;
  return canvas;
}

/** The export's runs of a 0/1 mask back as the mask. */
function unrun(rle, length) {
  if (!rle) return undefined;
  const out = new Array(length);
  let at = 0, value = rle[0];
  for (let i = 1; i < rle.length; i++) { out.fill(value, at, at + rle[i]); at += rle[i]; value = value ? 0 : 1; }
  if (at !== length) throw new Error(`street map: a water mask of ${at} cells for a ground of ${length}`);
  return out;
}
const pairs = (flat) => { const out = []; for (let i = 0; i + 1 < flat.length; i += 2) out.push([flat[i], flat[i + 1]]); return out; };
function footprintOf(b) {
  if (!Array.isArray(b)) return { height: b.height, footprint: b.footprint };
  const footprint = [];
  let x = 0, z = 0;
  for (let i = 1; i + 1 < b.length; i += 2) { x += b[i]; z += b[i + 1]; footprint.push([x / 100, z / 100]); }
  return { height: b[0], footprint };
}

/** The geography createStreetMap takes ({ world, roads, boundary, districts }), from the export's record. */
export function restoreMapGeography(record) {
  if (record?.format !== 'fog-city-vision-street-map') throw new Error('street map: not a street map record');
  const tiles = record.tiles.map((t) => ({
    tileId: t.id, ix: t.ix, iz: t.iz,
    ground: t.ground ? { ...t.ground, water: unrun(t.ground.water, t.ground.nx * t.ground.nz) } : null,
    buildings: t.buildings.map((b, k) => {
      const { height, footprint } = footprintOf(b);
      return { id: `${t.id}#${k}`, footprint, baseY: 0, topY: height };
    }),
  }));
  return {
    world: { tiles },
    roads: { edges: record.streets.map((s) => ({ name: s.name, kind: s.kind, ...(s.widthM != null ? { widthM: s.widthM } : {}), lanes: s.lanes, points: pairs(s.points) })) },
    boundary: { shore: record.shore.map((s) => ({ closed: s.closed, points: pairs(s.points) })) },
    districts: { districts: record.parks },
  };
}

/**
 * The game's street-map.js painting into recorded canvases, with a document that makes them. Its
 * clock is the app's (globalThis.fcNow, ms), so a sheet is painted 2 ms a call as the game paints
 * one 2 ms a frame; with none (or `whole`), a sheet is painted whole in the call that starts it.
 */
export function recordedStreetMap(geography, { labels = true, whole = false } = {}) {
  const had = Object.prototype.hasOwnProperty.call(globalThis, 'document'), before = globalThis.document;
  const sheets = [];
  globalThis.document = { createElement: () => { const c = recordingCanvas({ labels }); sheets.push(c); return c; } };
  try {
    const now = () => (!whole && typeof globalThis.fcNow === 'function' ? Number(globalThis.fcNow()) || 0 : 0);
    const map = createStreetMap(geography, { now });
    return { map, sheets };
  } finally {
    if (had) globalThis.document = before; else delete globalThis.document;
  }
}

/**
 * The street map as the dashboard draws it: `view(car)` runs street-map.js draw for the cab (x, z,
 * heading) as instruments.js drawMap does, and says which sheet it drew and where: the sheet's
 * centre and heading (street-map.js `cached`), and the square it is drawn in about that centre in
 * the map's metres. `fresh` is true when that sheet is one `sheet()` has not handed out yet;
 * `sheet()` hands out the drawn sheet's operations and words.
 */
export function createCoreStreetMap(record, { labels = true, whole = false } = {}) {
  const { map, sheets } = recordedStreetMap(restoreMapGeography(record), { labels, whole });
  let delivered = null, drawn = null;
  return {
    view(car) {
      const view = recordingCanvas();
      map.draw(view.getContext(), car);
      const at = view.drawn, sheet = at ? sheets.indexOf(at.image) : -1;
      if (sheet < 0) return null;
      // (draw: save, translate(cached.x - car.x, cached.z - car.z), rotate(cached.heading), drawImage(-R, -R, 2R, 2R), restore)
      const ops = view.ops, tr = ops.indexOf(OP.translate), ro = ops.indexOf(OP.rotate);
      drawn = sheets[sheet];
      const id = `${sheet}:${drawn.generation}`;
      return {
        id, size: drawn.width, fresh: id !== delivered,
        centre: [r6(car.x + ops[tr + 1]), r6(car.z + ops[tr + 2])], heading: ops[ro + 1],
        place: at.args.map(r6),
      };
    },
    sheet() {
      if (!drawn) return null;
      delivered = `${sheets.indexOf(drawn)}:${drawn.generation}`;
      return { id: delivered, words: drawn.words.slice(), ops: drawn.ops };
    },
    /**
     * The main streets' names on the dash for the cab (x, z, heading), as instruments.js drawMap has street-map.js
     * names write them (`map.names(ctx, car, { w, h, scale, cx: w * 0.5, cy: h * 0.7, tall, keep }, letters, street,
     * namesMost)`, `street` the one the card names large, left off the map): the operations and words, in the
     * canvas's pixels. Names shown last time stay where they are (placeNames `before`).
     */
    names(car, street = null) {
      const canvas = recordingCanvas();
      map.names(canvas.getContext(), car, { w: DASH.w, h: DASH.h, scale: DASH.scale, cx: DASH.cx, cy: DASH.cy, tall: DASH.tall, keep: [] }, DASH.letters, street, DASH.most);
      return { words: canvas.words, ops: canvas.ops };
    },
    /** street-map.js streets: the street the car is on (the last one while it is off the road, a block at most) and the next across it. */
    streets: (car, look = true) => map.streets(car, look),
    /** street-map.js placeAt: the district here in the words people use, else 'San Francisco'. */
    placeAt: (car) => map.placeAt(car),
    info: () => map.info(),
  };
}
