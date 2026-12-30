// The dashboard's street map: tools/export-map.mjs's record holds all of the game's geography its
// map can show from the drive's streets (the record's sheets are the game's sheets of its whole
// city wherever the dash can show them), the core paints them as the game's street-map.js does
// (whole or 2 ms a call), the core's view is instruments.js drawMap's (the route's line every 3 m
// from 260 m back to 290 m on, the stop's ring), and the bundle paints what the modules paint.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createStreetMap } from '../../waterfront/street-map.js';
import { createCoreStreetMap, recordedStreetMap, recordingCanvas, restoreMapGeography, MAP_OPS, DASH } from '../core/street-map.mjs';
import { createDriveCore } from '../core/drive-core.mjs';
import { createBridge, MODES } from '../core/bridge.mjs';
import { BUNDLE_FILE } from '../tools/build-core.mjs';
import { MAP_FILE, MAP_FORMAT, MAP_REACH_M } from '../tools/export-map.mjs';
import { sliceText, slice, city } from './traffic-city.mjs';

const recordText = readFileSync(MAP_FILE, 'utf8');
const record = JSON.parse(recordText);
// street-map.js: SIZE 768, SCALE 1.12, RADIUS = SIZE / (2 SCALE)
const SIZE = 768, SCALE = 1.12, RADIUS = SIZE / (2 * SCALE);
const OP_NAME = Object.fromEntries(Object.entries(MAP_OPS).map(([k, v]) => [v, k]));
const ARITY = { fillStyle: 1, strokeStyle: 1, lineWidth: 1, lineJoin: 1, lineCap: 1, font: 1, textAlign: 1, textBaseline: 1, rotate: 1,
  save: 0, restore: 0, beginPath: 0, closePath: 0, fill: 0, stroke: 0, translate: 2, scale: 2, moveTo: 2, lineTo: 2, setTransform: 6, fillRect: 4, arc: 5, fillText: 3, strokeText: 3 };

/**
 * A recorded sheet as what it puts on the canvas: each fill and stroke of each sub-path, each rect
 * and each name, with the style it is painted in and its points in the sheet's pixels; then runs
 * of one style as layers (the order of shapes within a run does not change the picture: the atlas
 * groups them into paths of 120, a grouping that depends on what else the query found).
 */
function paintedLayers(ops, words, keep) {
  const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
  const at = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  let st = { fill: '#000000', stroke: '#000000', lw: 1, join: 'miter', cap: 'butt', font: '10px sans-serif', align: 'start', baseline: 'alphabetic', m: [1, 0, 0, 1, 0, 0] };
  const stack = [], items = [];
  let subs = [], sub = null;
  for (let i = 0; i < ops.length;) {
    const name = OP_NAME[ops[i]], a = ops.slice(i + 1, i + 1 + ARITY[name]), w = (k) => words[a[k]];
    switch (name) {
      case 'fillStyle': st.fill = w(0); break;
      case 'strokeStyle': st.stroke = w(0); break;
      case 'lineWidth': st.lw = a[0]; break;
      case 'lineJoin': st.join = w(0); break;
      case 'lineCap': st.cap = w(0); break;
      case 'font': st.font = w(0); break;
      case 'textAlign': st.align = w(0); break;
      case 'textBaseline': st.baseline = w(0); break;
      case 'save': stack.push({ ...st }); break;
      case 'restore': if (stack.length) st = stack.pop(); break;
      case 'translate': st.m = mul(st.m, [1, 0, 0, 1, a[0], a[1]]); break;
      case 'rotate': st.m = mul(st.m, [Math.cos(a[0]), Math.sin(a[0]), -Math.sin(a[0]), Math.cos(a[0]), 0, 0]); break;
      case 'scale': st.m = mul(st.m, [a[0], 0, 0, a[1], 0, 0]); break;
      case 'setTransform': st.m = a.slice(); break;
      case 'beginPath': subs = []; sub = null; break;
      case 'moveTo': sub = [at(st.m, a[0], a[1])]; subs.push(sub); break;
      case 'lineTo': if (!sub) { sub = []; subs.push(sub); } sub.push(at(st.m, a[0], a[1])); break;
      case 'closePath': if (sub) sub.closed = true; sub = null; break;
      case 'arc': throw new Error('a sheet draws no arcs');
      case 'fill': for (const s of subs) items.push({ key: `fill ${st.fill}`, pts: s, area: true }); break;
      case 'stroke': for (const s of subs) items.push({ key: `stroke ${st.stroke} ${st.lw} ${st.join} ${st.cap} ${st.m.slice(0, 4).map((v) => v.toFixed(9))}`, pts: s }); break;
      case 'fillRect': items.push({ key: `fill ${st.fill}`, pts: [at(st.m, a[0], a[1]), at(st.m, a[0] + a[2], a[1]), at(st.m, a[0] + a[2], a[1] + a[3]), at(st.m, a[0], a[1] + a[3])], area: true }); break;
      case 'fillText': case 'strokeText':
        items.push({ key: `${name} ${name === 'fillText' ? st.fill : st.stroke} ${st.font} ${st.align} ${st.baseline} ${st.lw} ${w(0)} ${st.m.slice(0, 4).map((v) => v.toFixed(9))}`, pts: [at(st.m, a[1], a[2])], text: true });
        break;
      default: throw new Error(`no op ${ops[i]}`);
    }
    i += 1 + ARITY[name];
  }
  const layers = [];
  for (const item of items) {
    if (!keep(item)) continue;
    const top = layers.at(-1), shape = JSON.stringify(item.pts.map(([x, y]) => [Math.round(x * 1e6) / 1e6, Math.round(y * 1e6) / 1e6]));
    if (top && top.key === item.key) top.shapes.push(shape); else layers.push({ key: item.key, shapes: [shape] });
  }
  for (const layer of layers) layer.shapes.sort();
  return layers;
}

/** Whether a shape comes within `r` px of the sheet's middle (a name: within r and a name's room). */
function within(r) {
  const c = SIZE / 2;
  return (item) => {
    const pts = item.pts;
    if (item.text) return Math.hypot(pts[0][0] - c, pts[0][1] - c) <= r + 120;
    for (let k = 0; k < pts.length; k++) {
      const [ax, ay] = pts[k], [bx, by] = pts[(k + 1) % pts.length];
      if (k === pts.length - 1 && !(item.area || pts.closed)) { if (Math.hypot(ax - c, ay - c) <= r) return true; continue; }
      const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy, t = l2 ? Math.max(0, Math.min(1, ((c - ax) * dx + (c - ay) * dy) / l2)) : 0;
      if (Math.hypot(ax + dx * t - c, ay + dy * t - c) <= r) return true;
    }
    if (!item.area) return false;
    // (the middle inside the shape: a tile's ground, a park round the sheet)
    let inside = false;
    for (let k = 0, j = pts.length - 1; k < pts.length; j = k++) {
      const [xi, yi] = pts[k], [xj, yj] = pts[j];
      if ((yi > c) !== (yj > c) && c < ((xj - xi) * (c - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  };
}

/** Places along the drive's streets at least 100 m apart, each heading along its street (and a turn more every other). */
function posesAlongTheDrive(count) {
  const out = [];
  let walked = 0;
  for (const edge of slice.roads.edges) for (let i = 1; i < edge.points.length; i++) {
    const [ax, az] = edge.points[i - 1], [bx, bz] = edge.points[i], l = Math.hypot(bx - ax, bz - az);
    walked += l;
    if (walked < 1400) continue;
    walked = 0;
    const x = (ax + bx) / 2, z = (az + bz) / 2, heading = Math.atan2(bx - ax, -(bz - az)) + (out.length % 2 ? 0.7 : 0);
    if (out.length && Math.hypot(x - out.at(-1).x, z - out.at(-1).z) < 100) continue;
    out.push({ x, z, heading });
  }
  // (spread over the whole drive)
  const step = Math.max(1, Math.floor(out.length / count));
  return out.filter((_, k) => k % step === 0).slice(0, count);
}

test('the record holds all of the game city the map can show from the drive: its sheets are the game\'s', async () => {
  assert.equal(record.format, MAP_FORMAT);
  const loaded = await city;
  const game = { world: loaded.world, roads: loaded.roads, boundary: loaded.boundary, districts: loaded.districts };
  const full = recordedStreetMap(game, { whole: true }), mine = recordedStreetMap(restoreMapGeography(record), { whole: true });
  assert.equal(mine.map.info().features <= full.map.info().features, true);
  const poses = posesAlongTheDrive(36);
  assert.ok(poses.length >= 30, `${poses.length} places along the drive`);
  // (what the dash can show of a sheet: the cab is within about 112 m of its centre and the dash
  // shows 231 m round the cab; a sheet's disc of RADIUS 343 m holds that)
  const shown = within(RADIUS * SCALE);
  let shapes = 0, names = 0;
  for (const pose of poses) {
    const a = recordingCanvas(), b = recordingCanvas();
    full.map.draw(a.getContext(), pose);
    mine.map.draw(b.getContext(), pose);
    const fullSheet = a.drawn.image, mySheet = b.drawn.image;
    const theirs = paintedLayers(fullSheet.ops, fullSheet.words, shown), ours = paintedLayers(mySheet.ops, mySheet.words, shown);
    assert.equal(ours.length, theirs.length, `layers at ${pose.x.toFixed(0)}, ${pose.z.toFixed(0)}`);
    for (let k = 0; k < ours.length; k++) {
      assert.equal(ours[k].key, theirs[k].key, `layer ${k} at ${pose.x.toFixed(0)}, ${pose.z.toFixed(0)}`);
      assert.deepEqual(ours[k].shapes, theirs[k].shapes, `layer ${k} (${ours[k].key}) at ${pose.x.toFixed(0)}, ${pose.z.toFixed(0)}`);
      shapes += ours[k].shapes.length;
    }
    // (the main streets' names stand upright on top since Dec 24, street-map.js names over map-names.mjs
    // placeNames: written on the dash, not the sheet; the record's streets give the game's names there)
    const view = { w: DASH.w, h: DASH.h, scale: DASH.scale, cx: DASH.cx, cy: DASH.cy, tall: DASH.tall, keep: [] };
    const c = recordingCanvas(), d = recordingCanvas(), written = c.getContext(), fillText = written.fillText;
    written.fillText = (...args) => { names++; return fillText(...args); };
    full.map.names(written, pose, view, DASH.letters, null, DASH.most);
    mine.map.names(d.getContext(), pose, view, DASH.letters, null, DASH.most);
    assert.deepEqual(d.words, c.words, `the names at ${pose.x.toFixed(0)}, ${pose.z.toFixed(0)}`);
    assert.deepEqual(d.ops, c.ops, `where they stand at ${pose.x.toFixed(0)}, ${pose.z.toFixed(0)}`);
  }
  // (and the sheets are full: streets and buildings; and names over them)
  console.log(`${poses.length} sheets: ${shapes} shapes; ${names} names on the dash`);
  assert.ok(shapes > 1000 * poses.length, `${shapes} shapes`);
  assert.ok(names > poses.length, `${names} names`);
  // (the drive's ride on is the game's to Fort Point since Dec 24, 4.4 km where the park's was 8.8: a smaller city)
  assert.ok(record.counts.buildings > 8000 && record.counts.streets > 1500, JSON.stringify(record.counts));
  assert.equal(record.reach.buildings, MAP_REACH_M);
});

test('a sheet painted 2 ms a call, as the game paints one 2 ms a frame, is the sheet painted whole', () => {
  const geography = restoreMapGeography(record);
  const whole = recordedStreetMap(geography, { whole: true });
  let clock = 0;
  globalThis.fcNow = () => (clock += 1);
  try {
    const sliced = recordedStreetMap(geography);
    const start = { x: -1255, z: -1860, heading: 2.2 }, on = { x: -1215, z: -1910, heading: 2.6 };
    const one = recordingCanvas();
    sliced.map.draw(one.getContext(), start);
    whole.map.draw(recordingCanvas().getContext(), start);
    // (moved on 64 m: a fresh sheet is begun behind the shown one and swapped in when done)
    let calls = 0, drawn;
    for (;;) {
      const view = recordingCanvas();
      sliced.map.draw(view.getContext(), on);
      calls++;
      drawn = view.drawn.image;
      if (drawn !== one.drawn.image || calls > 2000) break;
    }
    assert.ok(calls > 3, `${calls} calls`);
    const two = recordingCanvas();
    whole.map.draw(two.getContext(), on);
    assert.deepEqual(drawn.words, two.drawn.image.words);
    assert.deepEqual(drawn.ops, two.drawn.image.ops);
    assert.equal(sliced.map.info().repaints, 2);
  } finally {
    delete globalThis.fcNow;
  }
});

test('the core\'s map is drawMap\'s: the sheet, the route\'s line every 3 m from 260 m back to 290 m on, and the stop', () => {
  const core = createDriveCore(slice);
  assert.ok(core.useStreetMap(recordText) > 10000);
  const sheets = new Set();
  let views = 0;
  for (let t = 0; t < 1800; t++) {
    core.stepAssist({ cruise: 13.4 });
    if (t % 20) continue;
    const view = core.mapView();
    views++;
    assert.ok(view.sheet.size === SIZE && view.sheet.place.every((v, k) => Math.abs(v - [-RADIUS, -RADIUS, 2 * RADIUS, 2 * RADIUS][k]) < 1e-5));
    // (the sheet is drawn about its own centre: within reach of the cab)
    assert.ok(Math.hypot(view.sheet.centre[0] - view.car[0], view.sheet.centre[1] - view.car[1]) < 100);
    if (view.sheet.fresh) {
      const sheet = core.mapSheet();
      assert.equal(sheet.id, view.sheet.id);
      assert.ok(core.mapSheetOps().length > 1000);
      sheets.add(sheet.id);
      assert.equal(core.mapView().sheet.fresh, false);
    }
    const line = view.route;
    assert.ok(line.length >= 4 && line.length <= 2 * (Math.floor(550 / 3) + 1), `${line.length / 2} points`);
    for (let k = 2; k + 1 < line.length; k += 2) {
      const d = Math.hypot(line[k] - line[k - 2], line[k + 1] - line[k - 1]);
      assert.ok(d <= 3.0001, `a step of ${d} m`);
    }
    let near = Infinity;
    for (let k = 0; k + 1 < line.length; k += 2) near = Math.min(near, Math.hypot(line[k] - view.car[0], line[k + 1] - view.car[1]));
    assert.ok(near < 30, `the cab ${near.toFixed(1)} m from its route`);
    assert.equal(view.target, null);
  }
  assert.ok(views >= 90 && sheets.size >= 3, `${sheets.size} sheets in ${views} views`);
  // (on a shift: the fare's stop, as main.js fareTarget(fare) gives it)
  const shift = createDriveCore(sliceText, { traffic: true });
  shift.useStreetMap(recordText);
  shift.startShift();
  shift.requestFare(false);
  let stops = 0;
  for (let t = 0; t < 1200; t++) {
    shift.stepAssist({ cruise: 9 });
    if (t % 30) continue;
    const view = shift.mapView(), target = shift.shift.target();
    assert.deepEqual(view.target, target ? [target.x, target.z] : null);
    if (target) stops++;
  }
  assert.ok(stops > 0, 'a stop on the map');
});

test('the bridge and the bundle paint the map as the modules do', () => {
  const plain = createBridge(sliceText);
  assert.ok(plain.streetMap(recordText) > 10000);
  const sandbox = { console };
  vm.runInNewContext(readFileSync(BUNDLE_FILE, 'utf8'), sandbox);
  const bundled = sandbox.FogCityDriveCore.createBridge(sliceText);
  assert.equal(bundled.streetMap(recordText), plain.streetMap(recordText));
  // (without the map: no view)
  assert.equal(createBridge(sliceText).mapView(), 'null');
  let fresh = 0;
  for (let t = 0; t < 900; t++) {
    plain.tick(MODES.assist, 13.4, 0, 0, 0, 0);
    bundled.tick(MODES.assist, 13.4, 0, 0, 0, 0);
    if (t % 15) continue;
    const a = plain.mapView(), b = bundled.mapView();
    assert.equal(b, a);
    if (JSON.parse(a).sheet.fresh) {
      fresh++;
      assert.equal(bundled.mapSheet(), plain.mapSheet());
      assert.deepEqual(Array.from(bundled.mapSheetOps()), Array.from(plain.mapSheetOps()));
    }
  }
  assert.ok(fresh >= 2, `${fresh} sheets`);
});
