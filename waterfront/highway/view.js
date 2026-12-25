// The highway drawn: lanes, decks, barriers, walls and tunnels (lines: index.mjs). Built when the camera comes
// near the Presidio (main.js, startQueue.later), in blocks of BLOCK metres so those out of view cost nothing.
import * as T from 'three';
import { Builder, rgb } from '../marina-landmarks/geometry.js';
import { weatherLook } from '../city/surface.js';
import { wearPaint } from '../city-surfaces/road-paint.js';
import { meshGroundHeight } from '../../src/sim/world.ts';
import { DECK, REPLACED, TUNNEL, highwayLines, highwayPillars, highwaysAt } from './index.mjs';
import { dressHighway } from './dress.js';
import { laneLines, sections } from './sections.mjs';
import { nightLevel } from '../night-lights/plan.mjs';
import { COVER_M, DECK_M } from './plan.mjs';

// (lane lines and the inside of the tunnels are too small to see from NEAR_M away: a far block is its road and its concrete)
const BLOCK = 800, SEEN_M = 2300, NEAR_M = 500;
const ASPHALT = rgb('#6f6e6a'), PAINT = { white: rgb('#eceada'), yellow: rgb('#e9b649') };
const CONCRETE = [rgb('#b9b3a6'), rgb('#b2ac9f'), rgb('#bdb7ab')], UNDER = rgb('#8d887d'), FASCIA = rgb('#a9a396'), WALL = [rgb('#c0b5a2'), rgb('#bbb09d')];
const TILE = rgb('#d9d6cc'), CEILING = rgb('#83827c'), LAMP = rgb('#fff1d2');
const RAIL_H = .92, ROOM = 5;

class Road { // asphalt and paint: positions, colors, uv
  constructor(half) { this.p = []; this.c = []; this.uv = []; this.half = half ? [] : null; this.index = []; }
  quad(a, b, c, d, color, uvs, half) { // a b at the start (left, right), d c at the end
    const n = this.p.length / 3;
    this.p.push(...a, ...b, ...c, ...d);
    for (let i = 0; i < 4; i++) { this.c.push(...color); this.uv.push(...uvs[i]); if (half) this.half.push(...half); }
    this.index.push(n, n + 1, n + 2, n, n + 2, n + 3);
  }
  geometry() {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(this.p, 3)); g.setAttribute('color', new T.Float32BufferAttribute(this.c, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(this.uv, 2));
    if (this.half) g.setAttribute('paintHalf', new T.Float32BufferAttribute(this.half, 2));
    g.setIndex(this.index); g.computeVertexNormals();
    return g;
  }
}

/** The tops of the wall along one side: over the ground behind it where that stands high, with an even slope between. */
const WALL_FROM = 2.9, WALL_SLOPE = .16;
function wallTops(cs, side, ground) {
  const tops = cs.map(c => {
    if (!(c.wall & (side < 0 ? 1 : 2))) return RAIL_H;
    const [x, , z] = c.p(side * ((side < 0 ? c.left : c.right) + 4.2)), rise = ground(x, z) - c.y;
    return rise > WALL_FROM ? rise + .5 : RAIL_H;
  });
  for (let i = 1; i < tops.length; i++) tops[i] = Math.max(tops[i], tops[i - 1] - WALL_SLOPE * (cs[i].s - cs[i - 1].s));
  for (let i = tops.length - 2; i >= 0; i--) tops[i] = Math.max(tops[i], tops[i + 1] - WALL_SLOPE * (cs[i + 1].s - cs[i].s));
  return tops;
}

function* drawLine(line, block, ground) {
  const cs = sections(line), seed = line.id.length, tops = { '-1': wallTops(cs, -1, ground), 1: wallTops(cs, 1, ground) };
  for (let i = 1; i < cs.length; i++) {
    if (i % 60 === 0) yield; // (a few milliseconds a step: the game runs meanwhile)
    const a = cs[i - 1], b = cs[i], k = block((a.x + b.x) / 2, (a.z + b.z) / 2), tint = CONCRETE[(i >> 1) * 7 % 3], tunnel = a.kind === TUNNEL && b.kind === TUNNEL, deck = a.kind === DECK || b.kind === DECK;
    // the asphalt
    if (a.drawLeft + a.drawRight > .05 || b.drawLeft + b.drawRight > .05) {
      const w = c => [Math.min(-c.drawLeft, c.drawRight), c.drawRight], [al, ar] = w(a), [bl, br] = w(b), u = (c, o) => (o + c.left) / (c.left + c.right);
      k.road.quad(a.p(al), a.p(ar), b.p(br), b.p(bl), ASPHALT, [[u(a, al), a.s], [u(a, ar), a.s], [u(b, br), b.s], [u(b, bl), b.s]]);
    }
    // the lane lines
    const la = laneLines(a), lb = laneLines(b), n = Math.min(la.length, lb.length);
    for (let j = 0; j < n; j++) {
      // (a lane that begins or ends: lines pair from the left, and the edge line with the edge line)
      const [oa, color] = j === n - 1 ? la.at(-1) : la[j], [ob] = j === n - 1 ? lb.at(-1) : lb[j], edge = j === 0 || j === n - 1, h = .06;
      const inside = (c, o) => o > -c.drawLeft - .01 && o < c.drawRight + .01;
      if (!inside(a, oa) || !inside(b, ob)) continue;
      // Across the mouth of a ramp the edge line is dotted.
      const open = edge && (j === 0 ? !(a.wall & 1) && !(b.wall & 1) : !(a.wall & 2) && !(b.wall & 2)), dashed = !edge || open;
      const from = dashed ? edge ? 0 : i % 3 === 0 ? 0 : 1 : 0, to = dashed ? edge ? .25 : i % 3 === 0 ? .72 : 0 : 1;
      if (to <= from) continue;
      const mix = (t, o) => { const p = a.p(oa + o, .02), q = b.p(ob + o, .02); return p.map((v, m) => v + (q[m] - v) * t); }, l = (b.s - a.s) * (to - from);
      k.paint.quad(mix(from, -h), mix(from, h), mix(to, h), mix(to, -h), PAINT[color], [[-h, -l / 2], [h, -l / 2], [h, l / 2], [-h, l / 2]], [h, dashed ? l / 2 : 50]);
    }
    for (const side of [-1, 1]) {
      const flag = side < 0 ? 1 : 2, e = c => side * (side < 0 ? c.left : c.right), out = [-a.dz * side, 0, a.dx * side], inn = out.map(v => -v);
      const quad = (o0, y0, o1, y1, color, dir) => k.stone.quadFacing(a.p(e(a) + side * o0, y0), b.p(e(b) + side * o0, y0), b.p(e(b) + side * o1, y1), a.p(e(a) + side * o1, y1), color, dir);
      const solid = a.wall & flag && b.wall & flag, full = c => (side < 0 ? c.drawLeft : c.drawRight) >= (side < 0 ? c.left : c.right) - .11;
      if (tunnel) {
        if (!full(a) || !full(b)) continue;
        quad(0, -.05, 0, 1, tint, inn);
        k.tiles.quadFacing(a.p(e(a), 1), b.p(e(b), 1), b.p(e(b), ROOM), a.p(e(a), ROOM), TILE, inn);
        // lamps in a row along the wall
        if (i % 2) k.lamps.quadFacing(a.p(e(a) - side * .35, ROOM - .12), b.p(e(b) - side * .35, ROOM - .12), b.p(e(b) - side * .8, ROOM - .12), a.p(e(a) - side * .8, ROOM - .12), LAMP, [0, -1, 0]);
        continue;
      }
      if (solid) { // a concrete barrier: foot, slope, top, back
        quad(0, -.02, .02, .1, tint, inn); quad(.02, .1, .14, .34, tint, inn); quad(.14, .34, .2, RAIL_H, tint, inn);
        quad(.2, RAIL_H, .4, RAIL_H, tint, [0, 1, 0]); quad(.4, RAIL_H, .46, -.1, tint, out);
      }
      // (an open edge has a side: where two roads join at different heights, no grass shows under the higher one)
      if (!solid && !deck && full(a) && full(b)) quad(0, 0, 0, -.6, FASCIA, out);
      if (deck) quad(.46, solid ? -.05 : 0, .46, -DECK_M, FASCIA, out);
      else if (full(a) && full(b) && solid) {
        // Where the ground stands high behind the barrier, or falls away, a wall holds it.
        const ta = tops[side][i - 1], tb = tops[side][i], wall = WALL[((i >> 1) + seed) % 2], q = (o, c, t) => c.p(e(c) + side * o, t);
        if (Math.max(ta, tb) > RAIL_H + .02) {
          k.stone.quadFacing(q(.5, a, 0), q(.5, b, 0), q(.62, b, tb), q(.62, a, ta), wall, inn);
          k.stone.quadFacing(q(.62, a, ta), q(.62, b, tb), q(1.02, b, tb), q(1.02, a, ta), tint, [0, 1, 0]);
          k.stone.quadFacing(q(1.02, a, ta), q(1.02, b, tb), q(1.02, b, 0), q(1.02, a, 0), wall, out);
        } else quad(.46, 0, .46, -.6, FASCIA, out);
      }
    }
    if (tunnel) k.lamps.quadFacing(a.p(-a.left), b.p(-b.left), b.p(b.right), a.p(a.right), CEILING, [0, -1, 0]), lift(k.lamps, ROOM); // (in the light of its own lamps, day and night)
    if (deck) k.stone.quadFacing(a.p(-a.left - .46, -DECK_M), b.p(-b.left - .46, -DECK_M), b.p(b.right + .46, -DECK_M), a.p(a.right + .46, -DECK_M), UNDER, [0, -1, 0]);
    // the face of a tunnel's mouth, and the end of a deck
    if ((a.kind === TUNNEL) !== (b.kind === TUNNEL) && a.drawLeft + a.drawRight > 8) mouth(k, { ...(a.kind === TUNNEL ? a : b), id: line.id }, a.kind === TUNNEL ? 1 : -1, ground);
    if ((a.kind === DECK) !== (b.kind === DECK)) { const c = a.kind === DECK ? b : a, dir = a.kind === DECK ? -1 : 1; k.stone.quadFacing(c.p(-c.left - .46, -.05), c.p(c.right + .46, -.05), c.p(c.right + .46, -DECK_M - 3), c.p(-c.left - .46, -DECK_M - 3), FASCIA, [c.dx * dir, 0, c.dz * dir]); }
  }
}
/** (the last quad of a builder, moved up) */
function lift(b, up) { for (let i = b.p.length - 17; i < b.p.length; i += 3) b.p[i] += up; }

const WING = 9;
function mouth(k, c, dir, ground) { // dir: which way it looks along the road
  const at = (off, y, along) => { const p = c.p(off, y); return [p[0] + c.dx * along * dir, p[1], p[2] + c.dz * along * dir]; }, look = [c.dx * dir, 0, c.dz * dir], l = -c.left, r = c.right, back = -2.6;
  // The wall stands as high as the hill right behind it (up to 2.5 m more), so that no sky shows under the edge of the grass.
  let TOP = COVER_M + .9;
  for (let o = l; o <= r; o += 2) for (const d of [-3, -5, -7, -9]) { const p = at(o, 0, d); TOP = Math.max(TOP, Math.min(COVER_M + 3.4, ground(p[0], p[2]) - p[1] + .3)); }
  // (the face ends where another highway line or its tunnel runs beside this one)
  const wing = side => { let w = 1; const e = side < 0 ? l : r; while (w < WING && [0, back].every(d => { const p = at(e + side * (w + 1.2), 0, d); return !highwaysAt(p[0], p[2], .6).some(h => h.id !== c.id && Math.abs(h.y - p[1]) < TOP + 2); })) w += .5; return w; }, L = l - wing(-1), R = r + wing(1);
  const face = (o0, y0, o1, y1) => { for (const [d, s] of [[.5, 1], [back, -1]]) k.stone.quadFacing(at(o0, y0, d), at(o1, y0, d), at(o1, y1, d), at(o0, y1, d), CONCRETE[0], look.map(v => v * s)); };
  // (the frame stands an inch in front of the tunnel's own walls and ceiling: in one plane the two flicker)
  const PROUD = .03;
  face(L, -1, l + PROUD, TOP); face(r - PROUD, -1, R, TOP); face(l + PROUD, ROOM - PROUD, r - PROUD, TOP);
  const strip = (o0, o1, y, dirY, color) => k.stone.quadFacing(at(o0, y, .5), at(o1, y, .5), at(o1, y, back), at(o0, y, back), color, [0, dirY, 0]);
  strip(L, R, TOP, 1, CONCRETE[2]); strip(l, r, ROOM - PROUD, -1, UNDER);
  for (const [o, s, top] of [[l + PROUD, 1, ROOM], [r - PROUD, -1, ROOM], [L, -1, TOP], [R, 1, TOP]]) k.stone.quadFacing(at(o, -1, .5), at(o, -1, back), at(o, top, back), at(o, top, .5), CONCRETE[1], [-c.dz * s, 0, c.dx * s]);
  // a dark line under the coping
  k.stone.quadFacing(at(L, TOP - .55, .53), at(R, TOP - .55, .53), at(R, TOP - .4, .53), at(L, TOP - .4, .53), UNDER, look);
}

/** In steps, for the start queue. `asphalt`: the city's own freeway material (city.js). */
export function* highwaySteps(scene, world, { asphalt, shadows = true, low = false } = {}) {
  const ground = (x, z) => meshGroundHeight(world, x, z), blocks = new Map();
  const block = (x, z) => {
    const key = Math.floor(x / BLOCK) + ',' + Math.floor(z / BLOCK);
    if (!blocks.has(key)) blocks.set(key, { x: (Math.floor(x / BLOCK) + .5) * BLOCK, z: (Math.floor(z / BLOCK) + .5) * BLOCK, road: new Road(false), paint: new Road(true), stone: new Builder(), tiles: new Builder(), lamps: new Builder(), heads: new Builder(), pools: { p: [], c: [], index: [] } });
    return blocks.get(key);
  };
  for (const line of highwayLines()) { yield* drawLine(line, block, ground); yield; }
  for (const [n, [x, z, top, dir]] of highwayPillars().entries()) {
    if (n % 25 === 24) yield;
    const base = ground(x, z) - .6, k = block(x, z), c = Math.cos(dir), s = Math.sin(dir), ring = r => [[-r, -r * .55], [-r * .55, -r], [r * .55, -r], [r, -r * .55], [r, r * .55], [r * .55, r], [-r * .55, r], [-r, r * .55]];
    k.stone.extrude(ring(.85), (p, q, t) => [x + c * p - s * q, base + (top - base) * t, z + s * p + c * q], CONCRETE[1], { caps: false });
    // the head that spreads under the deck
    k.stone.extrude(ring(1), (p, q, t) => { const w = .85 + .75 * t; return [x + c * p * .95 - s * q * w, top - 1.5 + 1.52 * t, z + s * p * .95 + c * q * w]; }, CONCRETE[2], { caps: false });
  }
  yield;
  const signs = yield* dressHighway(block, { low });
  const root = new T.Group(); root.name = 'highway'; scene.add(root); root.add(signs);
  const stone = new T.MeshStandardMaterial({ name: 'highway:concrete', vertexColors: true, roughness: .93, metalness: 0 });
  const tiles = new T.MeshStandardMaterial({ name: 'highway:tunnel', vertexColors: true, roughness: .55, metalness: 0, emissive: '#ffe2b0', emissiveIntensity: .16 });
  const lamps = new T.MeshBasicMaterial({ name: 'highway:tunnel lamps', vertexColors: true });
  const heads = new T.MeshStandardMaterial({ name: 'highway:lamp heads', vertexColors: true, roughness: .4, metalness: 0, emissive: '#ffe9c0', emissiveIntensity: .25 });
  const paint = wearPaint(new T.MeshStandardMaterial({ name: 'fc:lane-paint', vertexColors: true, side: T.DoubleSide, transparent: true, opacity: .92,
    roughness: .7, metalness: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }), { centred: true, wear: .16, spread: .2 });
  const glow = new T.MeshBasicMaterial({ name: 'highway:lamp light', vertexColors: true, blending: T.AdditiveBlending, transparent: true, depthWrite: false, fog: false, polygonOffset: true, polygonOffsetFactor: -3, opacity: 0 });
  const groups = [];
  let triangles = 0;
  for (const k of blocks.values()) {
    const group = new T.Group(), fine = [], far = [], shine = [];
    for (const [part, material, casts] of [[k.road, asphalt, false], [k.paint, paint, false], [k.stone, stone, true], [k.tiles, tiles, true], [k.lamps, lamps, true], [k.heads, heads, false]]) {
      if (!part.p.length) continue;
      const mesh = new T.Mesh(part.geometry(), material);
      mesh.name = 'highway ' + material.name; mesh.receiveShadow = material !== lamps; mesh.castShadow = shadows && casts;
      triangles += part.p.length / 9; group.add(mesh);
      if (part === k.paint || part === k.tiles || part === k.lamps) fine.push(mesh);
      if (part === k.heads) far.push(mesh);
      yield;
    }
    if (k.pools.p.length) {
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(k.pools.p, 3)); g.setAttribute('color', new T.Float32BufferAttribute(k.pools.c, 3)); g.setIndex(k.pools.index);
      const mesh = new T.Mesh(g, glow); mesh.name = 'highway lamp light'; group.add(mesh); shine.push(mesh);
    }
    group.visible = false; root.add(group); groups.push({ x: k.x, z: k.z, group, fine, far, shine });
  }
  let lit = 0;
  return {
    root, replacedIds: REPLACED,
    update({ x, z }) {
      for (const g of groups) {
        const away = Math.hypot(Math.max(0, Math.abs(g.x - x) - BLOCK / 2), Math.max(0, Math.abs(g.z - z) - BLOCK / 2)); // (to the block's edge)
        g.group.visible = away < SEEN_M;
        for (const mesh of g.fine) mesh.visible = away < NEAR_M;
        for (const mesh of g.far) mesh.visible = lit > 0 || away < NEAR_M; // (by night the lamps are seen from far)
        for (const mesh of g.shine) mesh.visible = lit > 0 && away < NEAR_M;
      }
    },
    /** Lamps, reflectors and signs shine in the dark. */
    setWeather(id) { const night = weatherLook(id).night; lit = nightLevel(night); glow.opacity = lit; heads.emissiveIntensity = .15 + night * 2.2; signs.material.emissiveIntensity = .08 + night * .55; tiles.emissiveIntensity = .16 + night * .12; },
    info: () => ({ blocks: groups.length, triangles: Math.round(triangles), shown: groups.filter(g => g.group.visible).length }),
  };
}
