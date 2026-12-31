// The people on a drive's pavements: the web game's promenade crowd (waterfront/promenade/crowd.mjs).
//
// The game makes its crowd once, at load, from the whole city and from parts of its page (its
// kerbs with the decks and the harbour's grade, its roadside). visionos/tools/export-people.mjs
// makes it the same way from the game's own code and writes the crowd's state as it stands before
// the first tick; this module puts that state back for the game's own step (crowd.mjs stepCrowd),
// over the slice's world. Nothing of the crowd's rules is written here.
//
// The state is plain data but for the things it holds by reference and two each track holds
// (ATTACHED, TRACK_ATTACHED). The record leaves a marker in their places and restorePeople puts the
// drive's own there, each made as the game makes it:
//   route     the slice's route (the game's whole north route)
//   world     the slice's world, with the record's few buildings past the slice's reach
//   curbs     the route's kerbs, a deck's top counting as kerb (main.js `curbs`)
//   surface   promenade/places.mjs makeSurface over those, the kerb stones' tops
//             (streetcar/riders/platforms.mjs stoneTop) and the Ferry forecourt's apron
//             (street-fixes/forecourt.mjs createForecourt)
//   traffic   the drive's moving traffic (the list the game's own crowd reads)
//   stoneTop  the side streets' kerb stone and the paving behind each strip (since Dec 30, a body knocked over)
//   nudge     main.js's crowd parting's move along a lane (since CORE_VERSION 87): crowd.mjs's own
//             lines, word for word under the drift guard, over the restored state's tracks
//   frame     places.mjs makeFrame for the track's stretch and side (crowd.mjs buildTracks)
//   band      the walking band at a metre of the track (crowd.mjs buildTracks)
// Pure: no three.js, no DOM.
import { buildWorld, meshGroundHeight } from '../../src/sim/world.ts';
import { AREAS, makeFrame, makeSurface, framePoint } from '../../waterfront/promenade/places.mjs';
import { CURB_BASE_LIFT, CURB_CELL, CURB_BEVEL, CURB_ALONG_SLACK, CURB_HEIGHT, binHeight } from '../../waterfront/curbs.mjs';
import { stoneTop } from '../../waterfront/streetcar/riders/platforms.mjs';
import { createForecourt } from '../../waterfront/street-fixes/forecourt.mjs';
import { roadGround } from '../../waterfront/crossings/streets.mjs';
import { createCrosswalks } from '../../waterfront/promenade/crosswalks.mjs';
import { createStreetWalkers } from './walkers.mjs';

export const PEOPLE_FORMAT = 'fog-city-vision-people';
export const PEOPLE_FORMAT_VERSION = 1;

/**
 * What the crowd's state holds by reference (crowd.mjs createCrowd's `state`). `standing(car)`: the
 * cars at the kerb a rider walks round (main.js createPromenade's `standing`), which the drive gives.
 * `onRoad(x, z)`: is that point on a carriageway (main.js gives its driving surface's: a body knocked
 * over there lies on the asphalt, crowd.mjs fallFloor), which the drive gives too.
 */
export const ATTACHED = Object.freeze(['surface', 'route', 'world', 'curbs', 'traffic', 'standing', 'onRoad', 'stoneTop', 'nudge']);
/**
 * Since Dec 30 the crowd's `stoneTop(x, z)`: the side streets' kerb stone and the paving behind each strip, on which a body
 * knocked over lies (crowd.mjs fallFloor, #894), made of main.js's curbs (their stream, roadside.js `backTop`): the drive
 * gives its own, drive-core.mjs crowdStoneTop. And its `nudge(walker, dx, dz)`, which moves a walker along its lane for
 * main.js's crowd parting (keepApart's partShift, #874), which the drive runs since CORE_VERSION 87 (drive-core.mjs
 * partPeople): crowdNudge below.
 */
// (crowd.mjs's own scratch point for the nudge: `const tmp={},tmp2={};`)
const tmp2 = {};
/**
 * crowd.mjs createCrowd's `state.nudge=(w,dx,dz)=>{ ... }` over the state's `tracks`, its lines word for word (the drift
 * guard holds them to crowd.mjs's): a walker's place is its spot along its lane (s) and across it (u), which every tick
 * sets x and z from, so the push goes into those; on a crossing or in a dodge it does nothing (false).
 */
export function crowdNudge(tracks, w, dx, dz) {
    const track=w.track>=0?tracks[w.track]:null;
    if(!track||w.dodge||w.mode==='cross'||!Number.isFinite(w.s)||!Number.isFinite(w.u))return false;
    framePoint(track.frame,w.s,w.u,tmp2);
    const du=dx*tmp2.nx+dz*tmp2.nz;
    // (the line it steers to moves with it: else it steers straight back into whoever it was moved off,
    // a tug of war seen as a wobble; the next pick of a line still sees everyone near)
    w.u+=du;w.s+=dx*tmp2.tx+dz*tmp2.tz;if(w.uLine!==undefined)w.uLine+=du;
    framePoint(track.frame,w.s,w.u,tmp2);w.x=tmp2.x;w.z=tmp2.z;
    return true;
}
/** And what each of its tracks does (crowd.mjs buildTracks). */
export const TRACK_ATTACHED = Object.freeze(['frame', 'band']);

/**
 * How far before and past a stretch its frame runs (crowd.mjs buildTracks:
 * `makeFrame(route,area.s[0]-30,area.s[1]+30,side)`; a drift guard holds the line).
 */
export const FRAME_MARGIN_M = 30;

const SPECIAL = Object.freeze({ undefined, NaN, Infinity, '-Infinity': -Infinity, '-0': -0 });

/**
 * Plain data as JSON that keeps what JSON alone loses: undefined, -0 and the numbers that are not
 * finite ({ $v: name }), and an object or array held in two places ({ $def: n, $: it } where it is
 * first met, { $ref: n } after). `special(value, key, parent)` may answer for a value with a marker
 * (an object of one `$name` key), which the decoder hands to its `attach`. Anything else that is
 * not plain data stops the encoding, with its path.
 */
export function encodeGraph(root, special = () => undefined) {
  const uses = new Map();
  (function count(v, key, parent) {
    if (v === null || typeof v !== 'object' || special(v, key, parent) !== undefined) return;
    uses.set(v, (uses.get(v) ?? 0) + 1);
    if (uses.get(v) > 1) return;
    if (Array.isArray(v)) v.forEach((e, i) => count(e, i, v));
    else for (const k of Object.keys(v)) count(v[k], k, v);
  })(root, null, null);
  const ids = new Map();
  const walk = (v, key, parent, path) => {
    const marker = special(v, key, parent);
    if (marker !== undefined) return marker;
    if (v === undefined) return { $v: 'undefined' };
    if (typeof v === 'number') return Number.isFinite(v) && !Object.is(v, -0) ? v : { $v: Object.is(v, -0) ? '-0' : String(v) };
    if (v === null || typeof v === 'string' || typeof v === 'boolean') return v;
    const proto = typeof v === 'object' ? Object.getPrototypeOf(v) : undefined;
    if (!Array.isArray(v) && proto !== Object.prototype && proto !== null) throw Error(`not plain data at ${path}`);
    if (ids.has(v)) return { $ref: ids.get(v) };
    const shared = uses.get(v) > 1;
    if (shared) ids.set(v, ids.size);
    let out;
    if (Array.isArray(v)) out = v.map((e, i) => walk(e, i, v, `${path}[${i}]`));
    else {
      out = {};
      for (const k of Object.keys(v)) {
        if (k.startsWith('$')) throw Error(`a key that begins with $ at ${path}.${k}`);
        out[k] = walk(v[k], k, v, `${path}.${k}`);
      }
    }
    return shared ? { $def: ids.get(v), $: out } : out;
  };
  return walk(root, null, null, 'state');
}

/** The data encodeGraph wrote, made anew; `attach(name, argument)` gives what stands at a marker. */
export function decodeGraph(doc, attach = () => undefined) {
  const defs = new Map();
  const fill = (body, out) => {
    if (Array.isArray(body)) for (const e of body) out.push(walk(e));
    else for (const k of Object.keys(body)) out[k] = walk(body[k]);
    return out;
  };
  const walk = (v) => {
    if (v === null || typeof v !== 'object') return v;
    if (Array.isArray(v)) return fill(v, []);
    if ('$v' in v) return SPECIAL[v.$v];
    if ('$ref' in v) return defs.get(v.$ref);
    if ('$def' in v) {
      const out = Array.isArray(v.$) ? [] : {};
      defs.set(v.$def, out);
      return fill(v.$, out);
    }
    for (const k of Object.keys(v)) if (k.startsWith('$')) return attach(k, v[k]);
    return fill(v, {});
  };
  return walk(doc);
}

/**
 * The tops of the decks people walk on, where the record gives them: its lattice's nearest point
 * (rows of [iz, ix, top, count, top, count, ...] at `cell` m: from ix on, `count` points in a row
 * at each top), else null. The game asks its south waterfront (south-waterfront/index.js
 * deckHeight), which is part of its page; the exporter read that every `cell` m.
 */
export function deckLattice(decks) {
  const rows = new Map(), cell = decks?.cell ?? 1;
  for (const [iz, ix, ...runs] of decks?.rows ?? []) {
    let length = 0;
    for (let k = 1; k < runs.length; k += 2) length += runs[k];
    if (!rows.has(iz)) rows.set(iz, []);
    rows.get(iz).push({ from: ix, to: ix + length, runs });
  }
  return (x, z) => {
    const row = rows.get(Math.round(z / cell));
    if (!row) return null;
    const ix = Math.round(x / cell);
    for (const { from, to, runs } of row) {
      if (ix < from || ix >= to) continue;
      for (let k = 0, at = from; k < runs.length; k += 2) { at += runs[k + 1]; if (ix < at) return runs[k]; }
    }
    return null;
  };
}

/** A track's walking band from the record: a strip's one band, or a plaza's band at each whole metre from `from`. */
export function bandOf(entry) {
  if (entry.strip) { const band = entry.strip; return () => band; }
  const { from, table } = entry.plaza;
  // (crowd.mjs buildTracks: `bands[Math.max(0,Math.min(bands.length-1,Math.round(s)-Math.ceil(p0)))]`; the
  // record's table has the game's answer at each of those metres)
  return (s) => table[Math.max(0, Math.min(table.length - 1, Math.round(s) - from))];
}

export function checkPeople(source, slice) {
  const record = typeof source === 'string' ? JSON.parse(source) : source;
  if (record?.format !== PEOPLE_FORMAT) throw Error('not a Fog City vision people record');
  if (record.formatVersion !== PEOPLE_FORMAT_VERSION) throw Error(`people format ${record.formatVersion}, this core reads ${PEOPLE_FORMAT_VERSION}`);
  if (slice && record.slice !== slice.sliceId) throw Error(`the people are those of ${record.slice}, the drive is ${slice.sliceId}`);
  return record;
}

/** A finer cell's side: this many to a side of the kerbs' own contact cell (curbs.mjs CURB_CELL, 16 m). */
export const KERB_FINE = 8;
const FINE_M = CURB_CELL / KERB_FINE, FINE_OFF = 1 << 15;
const fineKey = (ix, iz) => (ix + FINE_OFF) * (FINE_OFF * 2) + iz + FINE_OFF;
/** Smaller still: this many to a side of a small cell (a power of two, as the cell's side is), each known to lie wholly on some strip's top or not. */
export const KERB_TOP_SPLIT = 4;
/** How far inside a strip's top (its faces' bevels and its ends' slack) such a piece must lie (m). */
const TOP_MARGIN_M = 1e-3;

/**
 * Whether the box x0..x1, z0..z1 lies wholly on the top of a strip, where curbs.mjs segmentHeight
 * gives CURB_HEIGHT itself: along it from -slack to 1 + slack, and across it from one bevel's
 * inner edge to the other's. `across` there is q * lean(along), q the distance square to the strip
 * and lean the normal between the ends' (as segmentHeight takes it) on that square; the box's
 * corners bound both, and the product of their bounds bounds `across`, with a millimetre to spare.
 */
function onStripTop(seg, x0, z0, x1, z1) {
  const { a, b, dx, dz, len } = seg;
  const mx = -dz / len, mz = dx / len, l0 = a.nx * mx + a.nz * mz, l1 = b.nx * mx + b.nz * mz;
  let t0 = Infinity, t1 = -Infinity, q0 = Infinity, q1 = -Infinity;
  for (const x of [x0, x1]) for (const z of [z0, z1]) {
    const t = ((x - a.x) * dx + (z - a.z) * dz) / (len * len), q = (x - a.x) * mx + (z - a.z) * mz;
    t0 = Math.min(t0, t); t1 = Math.max(t1, t); q0 = Math.min(q0, q); q1 = Math.max(q1, q);
  }
  const slack = CURB_ALONG_SLACK - TOP_MARGIN_M / len;
  if (!(t0 >= -slack && t1 <= 1 + slack)) return false;
  let la = l0 + (l1 - l0) * t0, lb = l0 + (l1 - l0) * t1;
  if (la < 0 && lb < 0) { la = -la; lb = -lb; [q0, q1] = [-q1, -q0]; }
  if (!(la > 0 && lb > 0 && q0 > 0)) return false;
  return q0 * Math.min(la, lb) >= CURB_BEVEL + TOP_MARGIN_M && q1 * Math.max(la, lb) <= seg.width - CURB_BEVEL - TOP_MARGIN_M;
}

/**
 * The route kerbs' contact (street-fixes trimJunctionCurbs: the highest strip, by curbs.mjs
 * binHeight, among those the point's 16 m cell holds), answered from 2 m cells. A walker's step
 * asks it some two thousand times a tick on Marina Blvd (crowd.mjs stripEnds), and without a JIT
 * most of that went on strips of the cell that lie nowhere near the point.
 *
 * The answer is the game's own number: a small cell holds the strips of its 16 m cell (put there
 * by the game's own rule, which a drift guard holds) that can be above the road anywhere in it,
 * and the game's binHeight reads them. A strip is above the road only within its two faces'
 * bevels and its ends' slack (curbs.mjs segmentHeight): the box taken for it here is that reach,
 * measured square to the strip with its mitred normals allowed for, and a little more.
 */
export function quickContact(segments) {
  const bins = new Map();
  const floor = Math.floor;
  let tops = 0;
  for (const seg of segments) {
    const { a, b, dx, dz, len } = seg;
    // (trimJunctionCurbs: `const reach=seg.width+.12;` and the box it hands insertCurbCell)
    const reach = seg.width + CURB_BEVEL;
    const x0 = floor((Math.min(a.x, b.x) - reach) / CURB_CELL), x1 = floor((Math.max(a.x, b.x) + reach) / CURB_CELL);
    const z0 = floor((Math.min(a.z, b.z) - reach) / CURB_CELL), z1 = floor((Math.max(a.z, b.z) + reach) / CURB_CELL);
    // Where the strip can be above the road: along it from -slack to 1 + slack, and square to
    // it as far as its far face's bevel lies when the normal there leans (segmentHeight's
    // `across` is measured along the normal between the two ends').
    const mx = -dz / len, mz = dx / len, slack = CURB_ALONG_SLACK + 1e-3;
    const lean0 = (a.nx + (b.nx - a.nx) * -slack) * mx + (a.nz + (b.nz - a.nz) * -slack) * mz;
    const lean1 = (a.nx + (b.nx - a.nx) * (1 + slack)) * mx + (a.nz + (b.nz - a.nz) * (1 + slack)) * mz;
    const lean = Math.min(Math.abs(lean0), Math.abs(lean1));
    // (a strip whose normal turns over along its length, which no kerb has, is kept in every small cell of its cells)
    const everywhere = !(lean0 * lean1 > 0) || !(lean > 0.2) || !Number.isFinite(lean);
    const side = (seg.width + CURB_BEVEL) / lean + 0.05;
    let bx0 = -Infinity, bx1 = Infinity, bz0 = -Infinity, bz1 = Infinity;
    if (!everywhere) {
      bx0 = bz0 = Infinity; bx1 = bz1 = -Infinity;
      for (const t of [-slack, 1 + slack]) for (const q of [-side, side]) {
        const x = a.x + dx * t + mx * q, z = a.z + dz * t + mz * q;
        bx0 = Math.min(bx0, x); bx1 = Math.max(bx1, x); bz0 = Math.min(bz0, z); bz1 = Math.max(bz1, z);
      }
      bx0 -= 0.05; bx1 += 0.05; bz0 -= 0.05; bz1 += 0.05;
    }
    for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) {
      const fx0 = Math.max(cx * KERB_FINE, floor(bx0 / FINE_M)), fx1 = Math.min(cx * KERB_FINE + KERB_FINE - 1, floor(bx1 / FINE_M));
      const fz0 = Math.max(cz * KERB_FINE, floor(bz0 / FINE_M)), fz1 = Math.min(cz * KERB_FINE + KERB_FINE - 1, floor(bz1 / FINE_M));
      for (let ix = fx0; ix <= fx1; ix++) for (let iz = fz0; iz <= fz1; iz++) {
        const key = fineKey(ix, iz);
        let bin = bins.get(key);
        if (!bin) bins.set(key, bin = { segs: [], top: null });
        bin.segs.push(seg);
        if (everywhere) continue;
        // (the pieces of this small cell wholly on this strip's top)
        const piece = FINE_M / KERB_TOP_SPLIT;
        for (let i = 0; i < KERB_TOP_SPLIT; i++) for (let j = 0; j < KERB_TOP_SPLIT; j++) {
          if (bin.top?.[i * KERB_TOP_SPLIT + j]) continue;
          const px = ix * FINE_M + i * piece, pz = iz * FINE_M + j * piece;
          if (!onStripTop(seg, px - TOP_MARGIN_M, pz - TOP_MARGIN_M, px + piece + TOP_MARGIN_M, pz + piece + TOP_MARGIN_M)) continue;
          (bin.top ??= new Uint8Array(KERB_TOP_SPLIT * KERB_TOP_SPLIT))[i * KERB_TOP_SPLIT + j] = 1;
          tops++;
        }
      }
    }
  }
  // (on a strip's top the highest strip is that one: no strip is higher than CURB_HEIGHT)
  // (without a JIT every call counts, so the lookup makes none it can do without: floor by
  // truncation, the same for any coordinate under 2^31 cells; and a piece's index from the
  // point's own coordinate in pieces, which is the cell's times KERB_TOP_SPLIT exactly, both being
  // the coordinate over a power of two, so the piece is always one of the cell's own)
  const contact = (x, z) => {
    const fx = x / FINE_M, fz = z / FINE_M;
    // (no strip lies out there, nor at NaN: the kerbs' own cells answer 0)
    if (!(fx > -FINE_OFF && fx < FINE_OFF && fz > -FINE_OFF && fz < FINE_OFF)) return 0;
    let ix = fx | 0, iz = fz | 0;
    if (ix > fx) ix--;
    if (iz > fz) iz--;
    const bin = bins.get((ix + FINE_OFF) * (FINE_OFF * 2) + iz + FINE_OFF);
    if (bin === undefined) return 0;
    const top = bin.top;
    if (top !== null) {
      const px = fx * KERB_TOP_SPLIT, pz = fz * KERB_TOP_SPLIT;
      let i = px | 0, j = pz | 0;
      if (i > px) i--;
      if (j > pz) j--;
      if (top[(i - ix * KERB_TOP_SPLIT) * KERB_TOP_SPLIT + j - iz * KERB_TOP_SPLIT] === 1) return CURB_HEIGHT;
    }
    return binHeight(bin.segs, x, z);
  };
  contact.cells = bins.size;
  contact.tops = tops;
  return contact;
}

/**
 * The crowd of a record over a drive's own world, route and route kerbs. Returns
 * { record, fresh(traffic): the game's crowd state as it stood before its first tick, made anew at
 * each call; surface, world, curbs: what that state holds; deckAt }.
 * `onRoad`: the drive's driving surface's (driving-surface.mjs), which the crowd asks where a body falls.
 * `stoneTop`: the side streets' kerb stone and the sidewalks' backs (ATTACHED), on which it lies.
 * `whole`: the world is the game's whole city (a test), which needs none of the record's buildings.
 */
export function restorePeople(source, { slice, world, route, curbs, onRoad = null, stoneTop: stoneTopAt = null, whole = false }) {
  const record = checkPeople(source, slice);
  if (Math.abs(record.route.length - route.length) > 1e-6) throw Error('the people were made for another route');
  // The buildings a person can come within reach of out past the slice's own, in their tiles.
  const more = new Map(whole ? [] : (record.buildings ?? []).map((entry) => [entry.tile, entry.buildings]));
  let crowdWorld = world;
  if (more.size) {
    const tiles = world.tiles.map((t) => (more.has(t.tileId) ? { ...t, buildings: [...t.buildings, ...more.get(t.tileId)] } : t));
    if (tiles.filter((t) => more.has(t.tileId)).length !== more.size) throw Error('the people record names a tile the slice does not have');
    const built = buildWorld(tiles);
    crowdWorld = { ...world, tiles: built.tiles, groundIndex: built.groundIndex, cells: built.cells, cellBoxes: built.cellBoxes, tileGround: built.tileGround };
  }
  const deckAt = deckLattice(record.decks);
  const ground = (x, z) => roadGround(world, x, z);
  // (main.js `curbs`, its contact: a deck's top over the kerb base is kerb to a tyre and to a walker)
  // (the slice's own kerbs are trimJunctionCurbs's, which quickContact answers for; a test's
  // whole city brings kerbs of its own making, asked as they are)
  const kerb = whole ? curbs.contact : quickContact(curbs.segments);
  const composite = {
    ...curbs,
    contact(x, z) {
      const curb = kerb(x, z);
      const deck = deckAt(x, z);
      return deck === null ? curb : Math.max(curb, deck - ground(x, z) - CURB_BASE_LIFT);
    },
  };
  // (main.js: `const curbTop = stoneTop(routeCurbs.segments);` and
  // `const forecourt = createForecourt(routeCurbs, terrainGround, curbTop);`)
  const curbTop = stoneTop(curbs.segments);
  const forecourt = createForecourt(curbs, (x, z) => meshGroundHeight(world, x, z), curbTop);
  // (crowd.mjs createCrowd: `makeSurface(world,curbs,options.curbTop,options.apronHeight,options.deckHeight)`)
  const surface = makeSurface(crowdWorld, composite, curbTop, forecourt.height, deckAt);
  // Frames and bands are never written to: made once, held by every fresh state.
  const frames = new Map();
  const frameOf = ([id, side]) => {
    const key = id + ':' + side;
    if (!frames.has(key)) {
      const area = AREAS.find((a) => a.id === id);
      if (!area) throw Error('the people record names a stretch the game does not have: ' + id);
      frames.set(key, makeFrame(route, area.s[0] - FRAME_MARGIN_M, area.s[1] + FRAME_MARGIN_M, side));
    }
    return frames.get(key);
  };
  const bands = record.bands.map(bandOf);
  function fresh(traffic = [], standing = () => []) {
    // (`stoneTop` names the kerb stone's own function here, platforms.mjs's: what the drive gives is `stoneTopAt`; the
    // nudge moves a walker of this state along its own track, as crowd.mjs's moves one of the crowd it made)
    const nudge = (w, dx, dz) => crowdNudge(state.tracks, w, dx, dz);
    const held = { surface, route, world: crowdWorld, curbs: composite, traffic, standing, onRoad, stoneTop: stoneTopAt, nudge };
    const state = decodeGraph(record.state, (name, argument) => {
      if (name === '$attach') return held[argument];
      if (name === '$frame') return frameOf(argument);
      if (name === '$band') return bands[argument];
      throw Error('the people record has a marker this core does not know: ' + name);
    });
    // (a record from before the crowd looked for the cars at the kerb: crowd.mjs's own default was none)
    if (typeof state.standing !== 'function') state.standing = standing;
    return state;
  }
  // (the people at the crosswalks, made once on the drive's signals: none in a record from before them)
  const crosswalks = (intersections) => restoreCrosswalks(record.crosswalks, intersections);
  // (and those who walk the side streets and the market, made once over the drive's kerb stream
  // and city: core/walkers.mjs, `parts` as createStreetWalkers takes them; none in a record from before them)
  const walkers = record.walkers ? (parts) => createStreetWalkers(record.walkers, parts) : null;
  return { record, fresh, crosswalks, walkers, surface, world: crowdWorld, curbs: composite, deckAt, curbTop, forecourt };
}

/**
 * The people at the crosswalks of a record (its `crosswalks`: export-people.mjs), on the drive's
 * signals (`intersections`: its controls): the game's own createCrosswalks, with its step and its
 * reset, walking the people the game made on its whole city. createCrosswalks finds each site and
 * each walker's path from the route's signals, the junctions' markings and what stands round them
 * (buildings, props, kerbs, the roadside), which the slice has not all of; so it is asked for none
 * here (a route with no rules makes no one), the record's sites and people are put in its lists,
 * and its reset stands each where its own startPerson does. Its step reads only the signals.
 */
export function restoreCrosswalks(entry, intersections) {
  if (!entry || !intersections) return null;
  const made = createCrosswalks({
    world: null, route: null, curbs: null, markings: { junctions: [] }, roadside: null,
    intersections: { forRoute: () => [], controls: intersections.controls },
  });
  if (made.people.length || made.sites.length) throw Error('createCrosswalks made people of no rules: follow it in visionos/core/people.mjs');
  const sites = entry.sites.map((site) => ({ node: site.node, edge: site.edge, s: site.s }));
  made.sites.push(...sites);
  for (const w of entry.people) {
    if (!sites[w.site]) throw Error('a walker at a crosswalk has a site the record does not have');
    made.people.push({ id: w.id, site: sites[w.site], path: w.path, pace: w.pace });
  }
  made.reset();
  return made;
}

/** The people at the crosswalks as plain data, each one's site by its place and their keys in order (for comparing two). */
export function crosswalkPlain(crossings) {
  return {
    sites: crossings.sites.map((site) => [site.node, site.edge, site.s]),
    people: crossings.people.map((w) => Object.fromEntries(Object.entries({ ...w, site: crossings.sites.indexOf(w.site) }).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))),
    crossing: crossings.crossing.map((w) => w.id),
  };
}
