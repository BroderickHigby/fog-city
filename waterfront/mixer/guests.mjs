// The mixer's guests (waterfront/mixer): who stands where, where they walk, what they see, and what they do when they
// see the player. Investors in fleece vests stand in small groups round the high-tops, one or two drift round the
// lawn with a drink, the host watches the entrance from the check-in desk, someone paces on a call, and someone
// turns up late. During a run each of them has a sight cone: 60 degrees, as long as the weather lets them see (fog
// 6 m, low light 9 m, clear 14 m; a guest in a conversation sees about half as far, one on a call 60 %, one walking
// 85 %), and the tall props (the tent walls, the coffee cart, the photo wall, the hedges) hide the player. A guest
// who sees the player fills up ("?" at a quarter), then calls out ("!") and comes after the player, three times as
// fast as the player walks and a little slower than they run. Within 1.2 m that guest corners the player for a 4 to
// 6 second pitch. Running is loud: everyone within 5 m turns to look. Guests never leave the lawn, so off the lawn
// the player is safe.
//
// One step is STEP_S (rules.mjs: 0.1 s, six sim ticks). The state is plain JSON and changes only here; the random
// numbers come from a seeded generator kept in the state, so a seed and the player's path give the same party every
// time. Pure: no DOM, no clock, no Math.random.
import { BAR, GROUP_SPOTS, HOST, LAWN, LAWN_BOX, PROPS, ROAMS, SIDES, lawnEdgePoint, onLawn } from './place.mjs';
import { LEAVES, LOOKS, LOSES, NAMES, PHONE, PITCHES, ROLES, SPOTS, pick } from './lines.mjs';
import { CORNERS_MAX, STEP_S, clockFor, resultOf, sightFor } from './rules.mjs';

export const GUEST_R = 0.3;
export const PLAYER_R = 0.35;
/** Half the sight cone (60 degrees in all). */
export const HALF_CONE = Math.PI / 6;
/** How far each kind of look sees, as a share of the weather's sight. */
export const EYES = Object.freeze({ talk: 0.55, glance: 1, look: 1, walk: 0.85, phone: 0.6 });
/** Closer than this a guest senses the player from any side (at half the rate). */
export const NEAR_M = 2;
/** A guest after the player this close corners them; a player who walks into anyone this close is cornered at once. */
export const CORNER_M = 1.2;
export const BUMP_M = 1.0;
/** Sprinting: everyone this close turns to look. */
export const NOISE_M = 5;
/** A guest who calls out turns everyone this close to look too. */
export const HEY_M = 5;
/** Noticing: seconds to fill at the edge of sight is about 1.2, right in front about 0.4 (see seeRate). */
export const NOTICE_S = 0.6;
export const DECAY_PER_S = 0.7;
export const CURIOUS_AT = 0.25;
/**
 * A guest after the player (m/s): three times the game's walk (1.8 m/s) and a little slower than its run (6.2 m/s,
 * rules.mjs WALK_MS and RUN_MS), so a player who is seen must run, and running is loud. They hurry up over a second
 * or so (CHASE_ACCEL), and aim a little ahead of the player.
 */
export const CHASE_SPEED = 5.6;
export const CHASE_ACCEL = 7;
export const CHASE_LEAD_S = 0.8;
/** A guest after the player gives up after this long without seeing them, or this long in all. */
export const LOSE_S = 1.6;
export const CHASE_MAX_S = 8;
/** A guest after the player keeps sight of them this much farther. */
export const CHASE_HOLD_M = 3;
export const START_GRACE_S = 2;
export const AFTER_GRACE_S = 2.5;
export const COOL_S = 3;
export const LEAVE_S = 6;
/** The player counts as running (noise) above this speed; a guest who sees them run notices this many times faster. */
export const SPRINT_MS = 3;
export const SPRINT_SEEN = 3;
/** The bodies (six of the crowd's files, crowd.js MIXER_FILES: each wears two guests) and the vest colors. */
export const BODIES = 6;
export const VESTS = 6;
export const STROLL = 1.25;

const TAU = Math.PI * 2;
const norm = (a) => ((a % TAU) + TAU) % TAU;
const wrap = (a) => norm(a + Math.PI) - Math.PI;
/** A compass bearing (radians clockwise from north, 0 to 2 pi) along (dx, dz). */
export const bearingOf = (dx, dz) => norm(Math.atan2(dx, -dz));
const turn = (h, want, most) => { const d = wrap(want - h); return norm(h + Math.max(-most, Math.min(most, d))); };
const dist = (ax, az, bx, bz) => { const dx = bx - ax, dz = bz - az; return Math.sqrt(dx * dx + dz * dz); };

// ------------------------------------------------------------------ random

/** A number in [0, 1) from the state's generator (mulberry32). */
export function rand(s) {
  let t = (s.rng = (s.rng + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const between = (s, a, b) => a + (b - a) * rand(s);
function shuffled(s, list) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(rand(s) * (i + 1)); const q = out[i]; out[i] = out[j]; out[j] = q; }
  return out;
}

// ------------------------------------------------------------------ geometry (place.mjs's, with each prop's turn kept)

const SOLID = PROPS.map((p) => Object.freeze({ ...p, c: Math.cos(p.a ?? 0), s: Math.sin(p.a ?? 0), br: p.shape === 'disc' ? p.r : Math.hypot(p.hu, p.hv) }));
const SIGHT_BLOCKERS = SOLID.filter((p) => p.cover);

/** Distance from (px, pz) to the segment a-b, squared. */
function segDist2(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, l = dx * dx + dz * dz;
  const t = l > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l)) : 0;
  const qx = ax + dx * t - px, qz = az + dz * t - pz;
  return qx * qx + qz * qz;
}
function hits(p, ax, az, bx, bz, pad) {
  // (a cheap miss first: the segment's box off the prop's bounding circle's box)
  const r = p.br + pad;
  if ((ax < bx ? ax : bx) > p.x + r || (ax > bx ? ax : bx) < p.x - r || (az < bz ? az : bz) > p.z + r || (az > bz ? az : bz) < p.z - r) return false;
  if (segDist2(p.x, p.z, ax, az, bx, bz) >= r * r) return false;
  if (p.shape === 'disc') return true; // (the bound is the disc)
  const dax = ax - p.x, daz = az - p.z, dbx = bx - p.x, dbz = bz - p.z;
  const au = dax * p.c + daz * p.s, av = -dax * p.s + daz * p.c, du = dbx * p.c + dbz * p.s - au, dv = -dbx * p.s + dbz * p.c - av;
  // (the two slabs, u then v: the segment's share inside both)
  let t0 = 0, t1 = 1;
  const hu = p.hu + pad, hv = p.hv + pad;
  if (Math.abs(du) < 1e-12) { if (!(au > -hu && au < hu)) return false; } else {
    let ta = (-hu - au) / du, tb = (hu - au) / du;
    if (ta > tb) { const q = ta; ta = tb; tb = q; }
    if (ta > t0) t0 = ta;
    if (tb < t1) t1 = tb;
    if (!(t0 < t1)) return false;
  }
  if (Math.abs(dv) < 1e-12) return av > -hv && av < hv;
  let ta = (-hv - av) / dv, tb = (hv - av) / dv;
  if (ta > tb) { const q = ta; ta = tb; tb = q; }
  if (ta > t0) t0 = ta;
  if (tb < t1) t1 = tb;
  return t0 < t1;
}
function inside(p, x, z, pad) {
  const dx = x - p.x, dz = z - p.z;
  if (p.shape === 'disc') return dx * dx + dz * dz < (p.r + pad) * (p.r + pad);
  const u = dx * p.c + dz * p.s, v = -dx * p.s + dz * p.c;
  return Math.abs(u) < p.hu + pad && Math.abs(v) < p.hv + pad;
}
/** (x, z) moved out of every prop grown by `pad`: [x, z]. */
function outOfProps(x, z, pad) {
  for (let k = 0; k < 2; k++) {
    let moved = false;
    for (const p of SOLID) {
      const dx = x - p.x, dz = z - p.z;
      if (dx * dx + dz * dz >= (p.br + pad) * (p.br + pad)) continue;
      if (p.shape === 'disc') {
        const d = Math.sqrt(dx * dx + dz * dz), r = p.r + pad;
        if (d >= r) continue;
        if (d < 1e-6) { x = p.x + r; } else { x = p.x + (dx / d) * r; z = p.z + (dz / d) * r; }
        moved = true;
        continue;
      }
      const u = dx * p.c + dz * p.s, v = -dx * p.s + dz * p.c, hu = p.hu + pad, hv = p.hv + pad;
      if (Math.abs(u) >= hu || Math.abs(v) >= hv) continue;
      let nu = u, nv = v;
      if (hu - Math.abs(u) < hv - Math.abs(v)) nu = Math.sign(u || 1) * hu; else nv = Math.sign(v || 1) * hv;
      x = p.x + nu * p.c - nv * p.s; z = p.z + nu * p.s + nv * p.c;
      moved = true;
    }
    if (!moved) break;
  }
  return [x, z];
}
/** Do two segments cross? */
function crosses(ax, az, bx, bz, cx, cz, dx, dz) {
  const d1 = (dx - cx) * (az - cz) - (dz - cz) * (ax - cx), d2 = (dx - cx) * (bz - cz) - (dz - cz) * (bx - cx);
  const d3 = (bx - ax) * (cz - az) - (bz - az) * (cx - ax), d4 = (bx - ax) * (dz - az) - (bz - az) * (dx - ax);
  return ((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0));
}
// (the lawn's edges with their boxes, for a cheap miss)
const EDGES = LAWN.map((b, i) => { const a = LAWN[(i + LAWN.length - 1) % LAWN.length]; return Object.freeze([a[0], a[1], b[0], b[1], Math.min(a[0], b[0]), Math.max(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[1], b[1])]); });
function leavesLawn(ax, az, bx, bz) {
  const x0 = ax < bx ? ax : bx, x1 = ax > bx ? ax : bx, z0 = az < bz ? az : bz, z1 = az > bz ? az : bz;
  for (const e of EDGES) {
    if (e[4] > x1 || e[5] < x0 || e[6] > z1 || e[7] < z0) continue;
    if (crosses(ax, az, bx, bz, e[0], e[1], e[2], e[3])) return true;
  }
  return false;
}
/** Can a guest walk straight from a to b? (no prop grown by `pad` in the way, never off the lawn) */
export function walkable(ax, az, bx, bz, pad = NAV_PAD) {
  for (const p of SOLID) if (hits(p, ax, az, bx, bz, pad)) return false;
  return !leavesLawn(ax, az, bx, bz);
}
/**
 * The open lawn: a lattice of 1 m cells over the lawn's box, a cell open when every point within OPEN_STEP of it is
 * on the lawn and clear of every prop grown by NAV_PAD (the widest a guest's step is ever tested with). A step of
 * at most OPEN_STEP from an open cell needs no prop or edge test: it would pass them all. Made once, the first time
 * a guest steps: a scanline fill of the lawn, then each prop's and each edge's surroundings closed.
 */
const OPEN_M = 1;
export const OPEN_STEP = 1;
let OPEN = null;
function openLawn() {
  if (OPEN) return OPEN;
  const [x0, x1, z0, z1] = LAWN_BOX, nx = Math.ceil((x1 - x0) / OPEN_M), nz = Math.ceil((z1 - z0) / OPEN_M);
  const cells = new Uint8Array(nx * nz), r = NAV_PAD + OPEN_STEP + OPEN_M * Math.SQRT1_2, xs = [];
  const cx = (i) => x0 + (i + 0.5) * OPEN_M, cz = (j) => z0 + (j + 0.5) * OPEN_M;
  // (the cells whose middles are on the lawn: even-odd, as onLawn counts)
  for (let j = 0; j < nz; j++) {
    const z = cz(j);
    xs.length = 0;
    for (const e of EDGES) if ((e[1] > z) !== (e[3] > z)) xs.push(e[0] + ((z - e[1]) / (e[3] - e[1])) * (e[2] - e[0]));
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      for (let i = Math.max(0, Math.floor((xs[k] - x0) / OPEN_M - 0.5) + 1); i < nx && cx(i) < xs[k + 1]; i++) cells[j * nx + i] = 1;
    }
  }
  // (closed: within r of an edge or of a prop's bounding circle)
  const close = (ax, az, bx, bz, reach, test) => {
    const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - reach - x0) / OPEN_M)), i1 = Math.min(nx - 1, Math.floor((Math.max(ax, bx) + reach - x0) / OPEN_M));
    const j0 = Math.max(0, Math.floor((Math.min(az, bz) - reach - z0) / OPEN_M)), j1 = Math.min(nz - 1, Math.floor((Math.max(az, bz) + reach - z0) / OPEN_M));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (cells[j * nx + i] && test(cx(i), cz(j))) cells[j * nx + i] = 0;
  };
  for (const e of EDGES) close(e[0], e[1], e[2], e[3], r, (x, z) => segDist2(x, z, e[0], e[1], e[2], e[3]) < r * r);
  for (const p of SOLID) { const R = p.br + r; close(p.x, p.z, p.x, p.z, R, (x, z) => (x - p.x) ** 2 + (z - p.z) ** 2 < R * R); }
  OPEN = { x0, z0, nx, nz, cells };
  return OPEN;
}
/** Make the lawn's lattice and the route nodes now (the views call it outside a frame, before a party starts). */
export function warmUp() { openLawn(); nav(); }
/** Is (x, z) in an open cell of the lawn? */
export function openAt(x, z) {
  const o = openLawn(), i = Math.floor((x - o.x0) / OPEN_M), j = Math.floor((z - o.z0) / OPEN_M);
  return i >= 0 && j >= 0 && i < o.nx && j < o.nz && o.cells[j * o.nx + i] === 1;
}

/** Does a tall prop stand between a and b? (they cannot see each other) */
export function sightBlocked(ax, az, bx, bz) {
  for (const p of SIGHT_BLOCKERS) if (hits(p, ax, az, bx, bz, 0)) return true;
  return false;
}

// ------------------------------------------------------------------ the guests' way round the props

/** The routes keep this far from every prop (a guest's radius and a little). */
export const NAV_PAD = GUEST_R + 0.1;
let NAV = null;
/**
 * The nodes round the props (box corners, six round each disc), made once; which nodes a node sees, `seen(i)`:
 * [[j, metres], ...] in the order of j, is worked out the first time a route needs it (most routes need a few
 * nodes, so the graph is never built all at once in one frame).
 */
export function nav() {
  if (NAV) return NAV;
  const nodes = [];
  for (const p of SOLID) {
    const pts = p.shape === 'disc'
      ? Array.from({ length: 6 }, (_, i) => { const r = (p.r + NAV_PAD + 0.06) / Math.cos(Math.PI / 6), a = (i * Math.PI) / 3; return [p.x + Math.cos(a) * r, p.z + Math.sin(a) * r]; })
      : [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([su, sv]) => { const u = su * (p.hu + NAV_PAD + 0.06), v = sv * (p.hv + NAV_PAD + 0.06); return [p.x + u * p.c - v * p.s, p.z + u * p.s + v * p.c]; });
    for (const [x, z] of pts) if (onLawn(x, z) && !SOLID.some((q) => inside(q, x, z, NAV_PAD))) nodes.push([x, z]);
  }
  const n = nodes.length, see = new Array(n).fill(null);
  const seen = (i) => {
    if (see[i]) return see[i];
    const list = see[i] = [];
    for (let j = 0; j < n; j++) {
      if (j === i) continue;
      // (each pair asked the same way round, the lower node first)
      const [ax, az] = nodes[Math.min(i, j)], [bx, bz] = nodes[Math.max(i, j)];
      if (walkable(ax, az, bx, bz)) list.push([j, dist(ax, az, bx, bz)]);
    }
    return list;
  };
  NAV = { nodes, see, seen };
  return NAV;
}

/**
 * The way from a to b round the props: [[x, z], ...] ending at b, or null when there is none. Start and end may
 * stand a little closer to a prop than the routes keep (a guest beside a table).
 *
 * A* over the nodes, and lazy: a node is asked whether it sees b only when it comes off the frontier (the first
 * that does ends the shortest way, as the last leg is straight), and a node's leg from a is looked at only when it
 * would be next (in order of the way's length through it). Most routes ask a dozen nodes, not all of them.
 */
const R_BEST = new Float64Array(256), R_H = new Float64Array(256), R_F0 = new Float64Array(256);
const R_PREV = new Int32Array(256), R_DONE = new Uint8Array(256), R_SEEDED = new Uint8Array(256);
export function route(ax, az, bx, bz) {
  const END_PAD = GUEST_R - 0.02;
  if (walkable(ax, az, bx, bz, END_PAD)) return [[bx, bz]];
  const { nodes, seen } = nav(), n = nodes.length;
  const best = R_BEST, h = R_H, f0 = R_F0, prev = R_PREV, done = R_DONE, seeded = R_SEEDED;
  for (let i = 0; i < n; i++) {
    const x = nodes[i][0], z = nodes[i][1];
    h[i] = dist(x, z, bx, bz); f0[i] = dist(ax, az, x, z) + h[i];
    best[i] = Infinity; prev[i] = -1; done[i] = 0; seeded[i] = 0;
  }
  for (;;) {
    // (the best node on the frontier, and the best leg from a not looked at yet)
    let u = -1, fu = Infinity, w = -1, fw = Infinity;
    for (let i = 0; i < n; i++) {
      if (!done[i] && best[i] + h[i] < fu) { fu = best[i] + h[i]; u = i; }
      if (!seeded[i] && f0[i] < fw) { fw = f0[i]; w = i; }
    }
    if (w >= 0 && fw < fu) {
      seeded[w] = 1;
      const d = f0[w] - h[w];
      if (d < best[w] && walkable(ax, az, nodes[w][0], nodes[w][1], END_PAD)) { best[w] = d; prev[w] = -1; }
      continue;
    }
    if (u < 0) return null;
    done[u] = 1;
    if (walkable(nodes[u][0], nodes[u][1], bx, bz, END_PAD)) {
      const out = [[bx, bz]];
      for (let i = u; i >= 0; i = prev[i]) out.unshift([nodes[i][0], nodes[i][1]]);
      return out;
    }
    const bu = best[u];
    for (const [v, d] of seen(u)) if (!done[v] && bu + d < best[v]) { best[v] = bu + d; prev[v] = u; }
  }
}

// ------------------------------------------------------------------ the party

/** The side of the lawn the cab is on, as seen from the bar. */
export function sideOf(cab) {
  if (!cab) return SIDES[0];
  const b = bearingOf(cab.x - BAR.x, cab.z - BAR.z);
  let best = SIDES[0], bd = Infinity;
  for (const s of SIDES) { const d = Math.abs(wrap(b - s.bearing)); if (d < bd) { bd = d; best = s; } }
  return best;
}

function guest(s, i, kind, at, h, cast) {
  return {
    id: 'g' + i, kind, name: cast.names[i], role: kind === 'host' ? 'the host' : pick(ROLES, rand(s)), pitch: cast.pitches[i],
    // (the two guests in one body wear vests three colors apart)
    body: cast.bodies[i % cast.bodies.length], vest: kind === 'host' ? -1 : (cast.bodies[i % cast.bodies.length] + (i < BODIES ? 0 : 3) + cast.tint) % VESTS,
    on: true, x: at[0], z: at[1], h: norm(h), v: 0, eye: 'talk',
    mode: 'calm', aware: 0, lx: 0, lz: 0, lost: 0, chased: 0, cool: 0, leave: 0,
    glance: 0, nextGlance: between(s, 1, 8), look: 0, wait: 0, talking: false,
    goal: null, route: null, routeT: 0, group: -1, slot: 0, roam: -1, pi: 0, dir: 1, at: 0,
    say: '', sayT: 0, snap: false,
  };
}

/** A group's slot k of n round its spot: [x, z, the bearing from the middle]. */
function slotAt(gr, k, out = [0, 0, 0]) {
  const a = gr.base + (k * TAU) / gr.n + gr.jitter[k];
  const r = gr.table ? 0.88 : gr.n === 2 ? 0.65 : 0.78;
  out[0] = gr.x + Math.sin(a) * r; out[1] = gr.z - Math.cos(a) * r; out[2] = a;
  return out;
}

/**
 * A new party (the 'party' phase: guests mill about and notice nothing). `cab`: where the player's cab stands
 * (the late arrival and the one on a call come from its side once the run starts).
 */
export function createMixer({ seed = 1, weather = 'clear', cab = null } = {}) {
  const s = {
    v: 1, seed: seed | 0, rng: (seed | 0) ^ 0x5bd1e995, phase: 'party', weather, sight: sightFor(weather), t: 0,
    side: sideOf(cab).id, run: null, corner: null, result: null, greeted: false, guests: [], groups: [], ppx: null, ppz: null, pvx: 0, pvz: 0,
  };
  const two = rand(s) < 0.5;
  const sizes = two ? [3, 2, 2] : [3, 3, 2], roamers = two ? 2 : 1;
  const side = sideOf(cab);
  // Where the groups stand: more often between the bar and the cab, never two within 7 m.
  const spots = [];
  const pool = GROUP_SPOTS.map((p) => ({ p, w: 1 + 2 * Math.max(0, Math.cos(bearingOf(p.x - BAR.x, p.z - BAR.z) - side.bearing)) }));
  while (spots.length < sizes.length) {
    const free = pool.filter(({ p }) => !spots.some((q) => dist(p.x, p.z, q.x, q.z) < 7));
    if (!free.length) break;
    let u = rand(s) * free.reduce((n, f) => n + f.w, 0), pickd = free[free.length - 1].p;
    for (const f of free) { u -= f.w; if (u <= 0) { pickd = f.p; break; } }
    spots.push(pickd);
  }
  const total = sizes.reduce((n, k) => n + k, 0) + roamers + 3;
  // (each body twice, in a shuffled order: no two of a group in the same body as far as it goes)
  const bodies = [...shuffled(s, Array.from({ length: BODIES }, (_, i) => i)), ...shuffled(s, Array.from({ length: BODIES }, (_, i) => i))];
  const cast = { names: shuffled(s, NAMES).slice(0, total), pitches: shuffled(s, PITCHES).slice(0, total), bodies, tint: Math.floor(rand(s) * VESTS) };
  let i = 0;
  spots.forEach((p, gi) => {
    const n = sizes[gi];
    const gr = { id: gi, spot: p.id, x: p.x, z: p.z, table: Boolean(p.table), n, base: rand(s) * TAU, jitter: Array.from({ length: n }, () => between(s, -0.25, 0.25)),
      members: [], talker: 0, nextTalk: between(s, 2, 5), nextShuffle: between(s, 12, 20), nextMove: between(s, 30, 55) };
    for (let k = 0; k < n; k++) {
      const [x, z, a] = slotAt(gr, k);
      const g = guest(s, i++, 'member', [x, z], a + Math.PI, cast);
      g.group = gi; g.slot = k;
      gr.members.push(g.id);
      s.guests.push(g);
    }
    s.groups.push(gr);
  });
  const roams = shuffled(s, ROAMS.map((_, k) => k));
  for (let k = 0; k < roamers; k++) {
    const r = ROAMS[roams[k]], pi = Math.floor(rand(s) * r.points.length);
    const g = guest(s, i++, 'roam', r.points[pi], rand(s) * TAU, cast);
    g.roam = roams[k]; g.pi = (pi + 1) % r.points.length; g.wait = between(s, 0, 2);
    s.guests.push(g);
  }
  const host = guest(s, i++, 'host', [HOST.x, HOST.z], HOST.in, cast);
  host.wait = between(s, 2, 5); host.dir = 0; // (dir 0: looking in at the party, 1: out at the entrance)
  s.guests.push(host);
  // (the one on a call and the late arrival come with the run)
  const pace = guest(s, i++, 'pace', side.pace[0], 0, cast);
  pace.on = false;
  s.guests.push(pace);
  const late = guest(s, i++, 'late', side.late[0], 0, cast);
  late.on = false;
  s.guests.push(late);
  return s;
}

/** The run starts (the player has a drink at the bar): the clock runs, and the guests start to notice. */
export function startRun(s, { serial = 1, cab, weather = s.weather }) {
  if (s.phase !== 'party') return false;
  const side = sideOf(cab);
  s.side = side.id; s.weather = weather; s.sight = sightFor(weather);
  s.phase = 'run';
  s.run = { serial, t: 0, clock: clockFor(dist(cab.x, cab.z, BAR.x, BAR.z)), cab: { x: cab.x, z: cab.z }, corners: 0, spots: 0, grace: START_GRACE_S, pitches: [] };
  for (const g of s.guests) { g.aware = 0; if (g.mode !== 'calm') calm(g); }
  const pace = s.guests.find((g) => g.kind === 'pace'), late = s.guests.find((g) => g.kind === 'late');
  // (somewhere along the line between the venue and the edge, walking either way)
  const [a, b] = side.pace, u = between(s, 0.2, 0.8);
  Object.assign(pace, { on: true, x: a[0] + (b[0] - a[0]) * u, z: a[1] + (b[1] - a[1]) * u, dir: rand(s) < 0.5 ? 0 : 1, wait: 0, route: null, goal: null });
  pace.h = bearingOf(side.pace[pace.dir][0] - pace.x, side.pace[pace.dir][1] - pace.z);
  pace.say = pick(PHONE, rand(s)); pace.sayT = 4;
  Object.assign(late, { on: false, at: between(s, 8, 25), x: side.late[0][0], z: side.late[0][1], pi: 1, route: null, goal: null });
  return true;
}

/**
 * The run ends ('escaped', 'caught', 'late' or 'left'): the result (rules.mjs resultOf), once. Into the cab with a
 * guest still after the player (they saw them in the last LOSE_S) counts as one more corner: the pitch comes in
 * through the window (`parting` in the result); a third corner that way is a quick sync like any other.
 */
export function endRun(s, how) {
  if (s.phase !== 'run') return null;
  const r = s.run;
  let parting = null;
  if (how === 'escaped') {
    const tail = s.guests.filter((g) => g.on && g.mode === 'chase' && g.lost < LOSE_S).sort((a, b) => a.lost - b.lost)[0];
    if (tail) {
      r.corners++; r.pitches.push(tail.id);
      parting = { id: tail.id, name: tail.name, role: tail.role, line: tail.pitch };
      if (r.corners >= CORNERS_MAX) how = 'caught';
    }
  }
  s.phase = 'over';
  s.result = { ...resultOf({ serial: r.serial, how, cornered: r.corners, spotted: r.spots, seconds: r.t, clock: r.clock, u: rand(s) }), parting };
  for (const g of s.guests) if (g.mode === 'chase' || g.mode === 'curious') cool(g, 0);
  if (how !== 'caught' && s.corner) { const g = byId(s, s.corner.id); if (g) leave(g); s.corner = null; }
  return s.result;
}

/**
 * After a run: the same party again, as it stands (nobody jumps to a new place). Everyone calms down, the one on a
 * call and the late arrival go (they come back with the next run), and a guest still pitching wraps up. False while
 * a run is on.
 */
export function partyAgain(s) {
  if (s.phase === 'run') return false;
  s.phase = 'party'; s.run = null; s.result = null; s.corner = null;
  for (const g of s.guests) {
    g.aware = 0; g.glance = 0; g.lost = 0; g.chased = 0; g.say = ''; g.sayT = 0;
    if (g.kind === 'pace' || g.kind === 'late') { g.on = false; calm(g); continue; }
    if (g.mode === 'pitch') leave(g);
    else if (g.mode !== 'leave' && g.mode !== 'calm') calm(g);
  }
  return true;
}

const byId = (s, id) => s.guests.find((g) => g.id === id) ?? null;
// (one step's scratch: what each guest wants, and where they step)
const MAX_GUESTS = 32;
const HAS = new Uint8Array(MAX_GUESTS), GX = new Float64Array(MAX_GUESTS), GZ = new Float64Array(MAX_GUESTS), WANT = new Float64Array(MAX_GUESTS);
const SPEED = new Float64Array(MAX_GUESTS), RATE = new Float64Array(MAX_GUESTS), NX = new Float64Array(MAX_GUESTS), NZ = new Float64Array(MAX_GUESTS);
function calm(g) { g.mode = 'calm'; g.route = null; g.goal = null; }
function cool(g, seconds = COOL_S) { g.mode = 'cool'; g.cool = seconds; g.aware = 0; g.route = null; g.goal = null; }
function leave(g) { g.mode = 'leave'; g.leave = LEAVE_S; g.aware = 0; g.route = null; g.goal = null; }
function say(g, text, seconds = 2.5) { g.say = text; g.sayT = seconds; }

/**
 * Where a guest belongs when nothing is on: [x, z] (their slot, the next point of their walk, the desk...). The
 * array is shared or kept for the next call: read it at once.
 */
const HOME = [0, 0, 0], HOST_AT = Object.freeze([HOST.x, HOST.z]);
const sideById = (id) => SIDES.find((q) => q.id === id) ?? SIDES[0];
function homeOf(s, g) {
  if (g.kind === 'member') return slotAt(s.groups[g.group], g.slot, HOME);
  if (g.kind === 'roam') return ROAMS[g.roam].points[g.pi];
  if (g.kind === 'host') return HOST_AT;
  const side = sideById(s.side);
  if (g.kind === 'pace') return side.pace[g.dir];
  return side.late[Math.min(g.pi, side.late.length - 1)];
}

// ------------------------------------------------------------------ seeing

/** How far guest `g` sees now (m). */
export function rangeOf(s, g) {
  if (!g.on || g.mode === 'pitch' || g.mode === 'leave' || g.mode === 'cool') return 0;
  if (g.mode === 'chase') return s.sight + CHASE_HOLD_M;
  if (g.mode === 'curious') return s.sight;
  return s.sight * (EYES[g.glance > 0 ? 'glance' : g.eye] ?? 1);
}

/**
 * How fast guest `g` notices the player at (px, pz) now (share of the way to "!" a second), 0 when they cannot
 * see them: out of range, outside the cone (unless within NEAR_M, at half the rate), or behind a tall prop.
 */
export function seeRate(s, g, px, pz, sprint = false) {
  const range = rangeOf(s, g);
  if (range <= 0) return 0;
  const dx = px - g.x, dz = pz - g.z, d = Math.sqrt(dx * dx + dz * dz);
  if (d > range) return 0;
  const off = Math.abs(wrap(bearingOf(dx, dz) - g.h));
  if (off > HALF_CONE && d >= NEAR_M) return 0;
  if (sightBlocked(g.x, g.z, px, pz)) return 0;
  let rate = (1.5 - d / range) / NOTICE_S;
  if (off > HALF_CONE) rate *= 0.5;
  if (sprint) rate *= SPRINT_SEEN;
  return rate;
}

// ------------------------------------------------------------------ one step

/**
 * One step of STEP_S. `p`: the player { x, z, speed (m/s), on (on foot, not in a car) }. Returns what happened:
 * [{ type: 'look'|'spot'|'calm'|'lost'|'corner'|'free'|'late'|'greet'|'end', id, text }].
 */
export function stepMixer(s, p) {
  const dt = STEP_S, out = [];
  s.t += dt;
  const run = s.phase === 'run' ? s.run : null;
  if (run) { run.t += dt; run.grace = Math.max(0, run.grace - dt); }
  const px = p.x, pz = p.z, onFoot = p.on !== false, sprint = onFoot && p.speed > SPRINT_MS;
  // (the player's velocity, from their last step: a guest after them aims ahead)
  if (s.ppx !== null && dist(s.ppx, s.ppz, px, pz) < 2) { s.pvx = (px - s.ppx) / dt; s.pvz = (pz - s.ppz) / dt; } else { s.pvx = 0; s.pvz = 0; }
  s.ppx = px; s.ppz = pz;
  const playerIn = onFoot && onLawn(px, pz);
  for (const g of s.guests) if (g.sayT > 0 && (g.sayT -= dt) <= 0) g.say = '';

  // the groups' turns: who talks, slots rotate, now and then the group moves on to another free spot
  for (const gr of s.groups) {
    if ((gr.nextTalk -= dt) <= 0) { gr.talker = (gr.talker + 1 + Math.floor(rand(s) * (gr.n - 1))) % gr.n; gr.nextTalk = between(s, 3, 6); }
    if ((gr.nextShuffle -= dt) <= 0) {
      gr.nextShuffle = between(s, 14, 22);
      for (const id of gr.members) { const g = byId(s, id); g.slot = (g.slot + 1) % gr.n; }
    }
    if ((gr.nextMove -= dt) <= 0) {
      gr.nextMove = between(s, 35, 60);
      const used = s.groups.filter((q) => q !== gr);
      const free = GROUP_SPOTS.filter((q) => q.id !== gr.spot && dist(q.x, q.z, gr.x, gr.z) < 26 && !used.some((u) => dist(q.x, q.z, u.x, u.z) < 7)
        && dist(q.x, q.z, px, pz) > 4);
      if (free.length) {
        const q = free[Math.floor(rand(s) * free.length)];
        Object.assign(gr, { spot: q.id, x: q.x, z: q.z, table: Boolean(q.table) });
        for (const id of gr.members) { const g = byId(s, id); g.route = null; }
      }
    }
    gr.members.forEach((id, k) => { const g = byId(s, id); g.talking = gr.talker === k; });
  }

  // sprinting turns heads
  if (run && sprint && playerIn && !s.corner) {
    for (const g of s.guests) {
      if (!g.on || (g.mode !== 'calm' && g.mode !== 'curious') || dist(g.x, g.z, px, pz) > NOISE_M) continue;
      g.glance = Math.max(g.glance, 2); g.look = bearingOf(px - g.x, pz - g.z); g.snap = true;
    }
  }

  // what each guest wants to do: a goal to walk to (and how fast), or a way to face
  const n = s.guests.length;
  for (let k = 0; k < n; k++) {
    const g = s.guests[k];
    HAS[k] = 0;
    if (!g.on) {
      if (g.kind === 'late' && run && run.t >= g.at) { g.on = true; g.h = bearingOf(g.x - BAR.x, g.z - BAR.z) + Math.PI; out.push({ type: 'late', id: g.id, text: '' }); }
      continue;
    }
    // (a goal to walk to: has, gx, gz)
    let has = false, gx = 0, gz = 0, speed = 0, want = g.h, rate = 3.5;
    if (g.glance > 0) g.glance -= dt;
    if (g.mode === 'chase') {
      // (to where the player was last seen, a little ahead of them while they are in sight)
      has = true; gx = g.lx; gz = g.lz; speed = CHASE_SPEED; rate = 7;
      // (the player off the lawn: as far as the edge, calling after them)
      if (!onLawn(g.lx, g.lz)) {
        const [ex, ez] = lawnEdgePoint(g.lx, g.lz), d = dist(ex, ez, g.x, g.z) || 1;
        gx = ex + ((g.x - ex) / d) * 0.6; gz = ez + ((g.z - ez) / d) * 0.6;
      } else if (g.lost === 0) {
        const lead = Math.min(CHASE_LEAD_S, dist(g.x, g.z, g.lx, g.lz) / CHASE_SPEED), ax = g.lx + s.pvx * lead, az = g.lz + s.pvz * lead;
        if (onLawn(ax, az)) { gx = ax; gz = az; }
      }
    } else if (g.mode === 'pitch') {
      const d = dist(g.x, g.z, px, pz);
      want = bearingOf(px - g.x, pz - g.z); rate = 6;
      if (d > 1.05) { has = true; gx = px; gz = pz; speed = Math.min(3.4, 1 + d); }
      // (after the run a pitch goes on only while the player stays to listen)
      if (s.phase === 'over' && d > 4) { leave(g); if (s.corner?.id === g.id) s.corner = null; has = false; }
    } else if (g.mode === 'curious') {
      want = bearingOf(g.lx - g.x, g.lz - g.z); rate = 5;
    } else {
      if (g.mode === 'leave' && (g.leave -= dt) <= 0) calm(g);
      if (g.mode === 'cool' && (g.cool -= dt) <= 0) calm(g);
      const r = routine(s, g, dt);
      has = r.has; gx = r.gx; gz = r.gz; speed = r.speed; want = r.want;
      if (g.mode !== 'calm') speed = Math.max(speed, has ? 1.3 : 0);
      // (a guest who glances over stops where they are and looks)
      else if (g.glance > 0) { has = false; speed = 0; want = g.look; }
    }
    if (g.snap) { rate = 9; g.snap = false; }
    if (has) { HAS[k] = 1; GX[k] = gx; GZ[k] = gz; }
    WANT[k] = want; SPEED[k] = speed; RATE[k] = rate;
  }

  // walk: along the route to the goal, never through a prop, never off the lawn, never into the player
  for (let k = 0; k < n; k++) {
    const g = s.guests[k];
    NX[k] = g.x; NZ[k] = g.z;
    if (!g.on) continue;
    let vx = 0, vz = 0;
    if (HAS[k] && SPEED[k] > 0) {
      const gx = GX[k], gz = GZ[k], far = dist(g.x, g.z, gx, gz);
      if (far > 0.12) {
        g.routeT -= dt;
        const end = g.route?.[g.route.length - 1];
        if (!g.route || g.routeT <= 0 || !end || dist(end[0], end[1], gx, gz) > 0.75) {
          g.route = route(g.x, g.z, gx, gz) ?? [[gx, gz]];
          g.routeT = g.mode === 'chase' ? 0.5 : 6;
        }
        while (g.route.length > 1 && dist(g.x, g.z, g.route[0][0], g.route[0][1]) < 0.25) g.route.shift();
        const [wx, wz] = g.route[0], d = dist(g.x, g.z, wx, wz);
        const v = Math.min(SPEED[k], g.v + (g.mode === 'chase' ? CHASE_ACCEL : 3) * dt);
        if (d > 1e-6) { const step = Math.min(v * dt, d); vx = ((wx - g.x) / d) * step; vz = ((wz - g.z) / d) * step; WANT[k] = bearingOf(wx - g.x, wz - g.z); }
      } else g.route = null;
    } else g.route = null;
    let nx = g.x + vx, nz = g.z + vz;
    // (a calm guest stops rather than walk into the player; one after them or pitching does not)
    if (onFoot && (vx || vz) && g.mode !== 'chase' && g.mode !== 'pitch' && dist(nx, nz, px, pz) < 1.3 && dist(nx, nz, px, pz) < dist(g.x, g.z, px, pz)) { nx = g.x; nz = g.z; }
    NX[k] = nx; NZ[k] = nz;
  }
  // (keep apart: two guests never stand in each other)
  for (let a = 0; a < n; a++) {
    const A = s.guests[a];
    if (!A.on) continue;
    for (let b = a + 1; b < n; b++) {
      const B = s.guests[b];
      if (!B.on) continue;
      const dx = NX[b] - NX[a], dz = NZ[b] - NZ[a], d2 = dx * dx + dz * dz, min = 2 * GUEST_R + 0.05;
      if (d2 >= min * min || d2 < 1e-18) continue;
      const d = Math.sqrt(d2);
      const push = (min - d) / 2, ux = dx / d, uz = dz / d;
      const fa = A.mode === 'pitch' ? 0 : B.mode === 'pitch' ? 2 : 1, fb = 2 - fa;
      NX[a] -= ux * push * fa; NZ[a] -= uz * push * fa; NX[b] += ux * push * fb; NZ[b] += uz * push * fb;
    }
  }
  for (let k = 0; k < n; k++) {
    const g = s.guests[k];
    if (!g.on) continue;
    let nx = NX[k], nz = NZ[k];
    // (a short step from the open lawn passes every test below: openAt)
    if ((nx !== g.x || nz !== g.z) && !((nx - g.x) ** 2 + (nz - g.z) ** 2 <= OPEN_STEP * OPEN_STEP && openAt(g.x, g.z))) {
      [nx, nz] = outOfProps(nx, nz, GUEST_R);
      // (a step that would cross a prop or leave the lawn is not taken)
      if (!onLawn(nx, nz) || !walkable(g.x, g.z, nx, nz, GUEST_R - 0.12)) { nx = g.x; nz = g.z; }
    }
    g.v = dist(g.x, g.z, nx, nz) / dt;
    g.x = nx; g.z = nz;
    g.h = turn(g.h, WANT[k], RATE[k] * dt);
  }

  // the host says hello once, when the player first walks up
  if (!s.greeted && onFoot) {
    const host = s.guests.find((g) => g.kind === 'host');
    if (host && dist(host.x, host.z, px, pz) < 7) { s.greeted = true; say(host, 'Welcome! Name tags are optional. Vests are not.', 3); out.push({ type: 'greet', id: host.id, text: host.say }); }
  }
  if (!run) return out;

  // noticing (not in the first seconds, not while a pitch is on, not off the lawn; one after the player keeps
  // watching them off the lawn, from its edge)
  const watching = playerIn && run.grace <= 0 && !s.corner;
  for (const g of s.guests) {
    if (!g.on) continue;
    if (g.mode === 'chase') {
      const r = onFoot && !s.corner ? seeRate(s, g, px, pz, sprint) : 0;
      g.chased += dt;
      if (r > 0) { g.lost = 0; g.lx = px; g.lz = pz; } else g.lost += dt;
      if (!onFoot || g.lost >= LOSE_S || g.chased >= CHASE_MAX_S) {
        // (in the cab: endRun decides whether they got their pitch in through the window)
        if (!onFoot) continue;
        cool(g); say(g, pick(LOSES, rand(s))); out.push({ type: 'lost', id: g.id, text: g.say });
      }
      continue;
    }
    if (g.mode !== 'calm' && g.mode !== 'curious') continue;
    const r = watching ? seeRate(s, g, px, pz, sprint) : 0;
    if (r > 0) { g.aware = Math.min(1, g.aware + r * dt); g.lx = px; g.lz = pz; } else g.aware = Math.max(0, g.aware - DECAY_PER_S * dt);
    if (g.mode === 'calm' && g.aware >= CURIOUS_AT) { g.mode = 'curious'; g.route = null; say(g, pick(LOOKS, rand(s)), 1.6); out.push({ type: 'look', id: g.id, text: g.say }); }
    if (g.mode === 'curious' && g.aware >= 1) {
      g.mode = 'chase'; g.lost = 0; g.chased = 0; g.route = null; run.spots++;
      say(g, pick(SPOTS, rand(s)));
      out.push({ type: 'spot', id: g.id, text: g.say });
      // ("Hey!": the guests round them look over)
      for (const o of s.guests) if (o !== g && o.on && o.mode === 'calm' && dist(o.x, o.z, g.x, g.z) < HEY_M) { o.glance = Math.max(o.glance, 1.5); o.look = bearingOf(px - o.x, pz - o.z); o.snap = true; }
    } else if (g.mode === 'curious' && g.aware <= 0) { calm(g); out.push({ type: 'calm', id: g.id, text: '' }); }
  }

  // cornered: a guest after the player within CORNER_M, or anyone the player walks into
  if (!s.corner && onFoot) {
    let who = null, wd = Infinity;
    for (const g of s.guests) {
      if (!g.on) continue;
      const d = dist(g.x, g.z, px, pz);
      const reach = g.mode === 'chase' ? CORNER_M : (g.mode === 'calm' || g.mode === 'curious') && p.speed > 0.6 && run.grace <= 0 ? BUMP_M : 0;
      if (d < reach && d < wd) { who = g; wd = d; }
    }
    if (who) {
      run.corners++;
      const line = who.pitch;
      s.corner = { id: who.id, t: 0, dur: Math.min(6, 4 + line.length / 25), line, name: who.name, role: who.role };
      run.pitches.push(who.id);
      who.mode = 'pitch'; who.route = null; who.aware = 0;
      say(who, line, s.corner.dur);
      for (const g of s.guests) if (g !== who && g.on) { if (g.mode === 'chase') cool(g, 1); else if (g.mode === 'curious') { g.aware = Math.min(g.aware, 0.2); calm(g); } else g.aware = Math.min(g.aware, 0.2); }
      out.push({ type: 'corner', id: who.id, text: line });
      if (run.corners >= CORNERS_MAX) { endRun(s, 'caught'); out.push({ type: 'end', id: who.id, text: s.result.line }); return out; }
    }
  }
  if (s.corner) {
    const c = s.corner, g = byId(s, c.id), d = g ? dist(g.x, g.z, px, pz) : Infinity;
    if (d <= 2.2) c.t += dt;
    if (!g || c.t >= c.dur || d > 6) {
      s.corner = null; run.grace = AFTER_GRACE_S;
      if (g) { leave(g); say(g, pick(LEAVES, rand(s))); }
      out.push({ type: 'free', id: c.id, text: g?.say ?? '' });
    }
  }
  if (run.t >= run.clock) { endRun(s, 'late'); out.push({ type: 'end', id: '', text: s.result.line }); }
  return out;
}

/** A guest at rest glances off now and then: true while they look away (RT.want then says where). */
function glancing(s, g, dt) {
  if (g.glance > 0) { RT.want = g.look; return true; }
  if ((g.nextGlance -= dt) <= 0) {
    g.nextGlance = between(s, 4, 9); g.glance = between(s, 1.6, 3);
    const out = g.kind === 'member' ? bearingOf(g.x - s.groups[g.group].x, g.z - s.groups[g.group].z) : g.h;
    g.look = norm(out + between(s, -0.8, 0.8));
    RT.want = g.look;
    return true;
  }
  return false;
}
/** A calm guest's routine for one step, written into RT: { has, gx, gz (a goal to walk to), speed, want }. */
const RT = { has: false, gx: 0, gz: 0, speed: 0, want: 0 };
function goTo(x, z, speed) { RT.has = true; RT.gx = x; RT.gz = z; RT.speed = speed; }
function routine(s, g, dt) {
  const home = homeOf(s, g), hx = home[0], hz = home[1], o = RT;
  o.has = false; o.speed = 0; o.want = g.h;
  const far = dist(g.x, g.z, hx, hz);
  if (g.kind === 'member') {
    const gr = s.groups[g.group];
    if (far > 0.25) { goTo(hx, hz, far > 3 ? STROLL : 0.9); g.eye = 'walk'; }
    else { g.eye = 'talk'; if (!glancing(s, g, dt)) o.want = bearingOf(gr.x - g.x, gr.z - g.z); }
  } else if (g.kind === 'roam') {
    if (g.wait > 0) {
      g.wait -= dt; g.eye = 'look';
      // (a slow look round: the heading swings either side of where they stopped)
      o.want = norm(g.look + 0.9 * Math.sin(g.wait * 1.1));
      if (g.wait <= 0) g.pi = (g.pi + 1) % ROAMS[g.roam].points.length;
    } else if (far > 0.3) { goTo(hx, hz, STROLL); g.eye = 'walk'; }
    else { g.wait = between(s, 2, 4); g.look = g.h; }
  } else if (g.kind === 'host') {
    g.eye = 'look';
    if ((g.wait -= dt) <= 0) { g.dir = g.dir ? 0 : 1; g.wait = g.dir ? between(s, 6, 10) : between(s, 3, 5); }
    if (far > 0.3) { goTo(hx, hz, STROLL); g.eye = 'walk'; } else o.want = g.dir ? HOST.out : HOST.in;
  } else if (g.kind === 'pace') {
    g.eye = 'phone';
    if (g.wait > 0) { g.wait -= dt; o.want = bearingOf(hx - g.x, hz - g.z); }
    else if (far > 0.3) goTo(hx, hz, 1.1);
    else { g.dir = g.dir ? 0 : 1; g.wait = 1.2; if (rand(s) < 0.3) say(g, pick(PHONE, rand(s)), 3); }
  } else if (g.kind === 'late') {
    const side = sideById(s.side);
    if (g.pi < side.late.length) {
      if (far > 0.3) { goTo(hx, hz, 1.3); g.eye = 'walk'; } else g.pi++;
    } else { g.eye = 'talk'; if (!glancing(s, g, dt)) o.want = 3 * Math.PI / 2; } // (at the bar, facing the counter)
  }
  return o;
}

// ------------------------------------------------------------------ what the views and the card read

/** How one guest looks now: { id, on, x, z, h, v, anim, mark, aware, cone, say, body, vest }. */
export function guestView(s, g) { return guestViewInto(s, g, {}); }
/** guestView written into `into` (the views call it for every guest every frame, so they keep one object). */
export function guestViewInto(s, g, into) {
  into.anim = g.v > 2.2 ? 'run' : g.v > 0.25 ? 'walk'
    : g.mode === 'pitch' || g.mode === 'leave' ? 'chat' : g.mode === 'curious' || g.glance > 0 || g.eye === 'look' ? 'look'
    : g.kind === 'pace' ? 'phone' : g.talking ? 'chat' : 'wait';
  into.mark = g.mode === 'pitch' ? '\u2026' : g.mode === 'chase' ? '!' : g.mode === 'curious' ? '?' : g.mode === 'leave' ? '\u2665' : '';
  into.cone = s.phase === 'run' && !s.corner ? rangeOf(s, g) : 0;
  into.id = g.id; into.on = g.on; into.x = g.x; into.z = g.z; into.h = g.h; into.v = g.v; into.aware = g.aware; into.say = g.say;
  into.body = g.body; into.vest = g.vest;
  return into;
}

/** The run at a glance, for the card and the tests. */
export function runInfo(s) {
  const r = s.run;
  let top = 0, chasing = 0;
  for (const g of s.guests) {
    if (!g.on) continue;
    if (g.mode === 'chase') chasing++;
    else if ((g.mode === 'calm' || g.mode === 'curious') && g.aware > top) top = g.aware;
  }
  const c = s.corner;
  const status = !r ? 'party' : s.phase === 'over' ? 'over' : c ? 'cornered' : chasing ? 'spotted' : top >= CURIOUS_AT ? 'looking' : 'unseen';
  return {
    phase: s.phase, status, weather: s.weather, sight: s.sight, side: s.side, guests: s.guests.filter((g) => g.on).length,
    t: r ? +r.t.toFixed(2) : 0, clock: r?.clock ?? 0, left: r ? Math.max(0, r.clock - r.t) : 0,
    corners: r?.corners ?? 0, cornersLeft: Math.max(0, CORNERS_MAX - (r?.corners ?? 0)), spots: r?.spots ?? 0, aware: +top.toFixed(3), chasing,
    pitch: c ? { id: c.id, name: c.name, role: c.role, line: c.line, t: +c.t.toFixed(2), dur: c.dur } : null,
    result: s.result,
  };
}
