// Harbor pieces the harbor module (../harbor) does not draw: the Gashouse Cove sea wall and wave
// fence along the East Harbor's open side, the survey's gangways that the harbor plan has no
// gangway for, and a dock gate at the head of every gangway. Floats, finger piers, piles and
// boats stay with ../harbor; nothing here is placed on one of its decks.
import { buildFuelDock } from './fuel-dock.js';
import { rgb } from './geometry.js';
import { polyFrame } from './moscone.js';
import { SURVEY } from './survey.mjs';
import { EAST_WALL, GANGWAY_MATCH_M } from './sites.mjs';
import { DECK_TOP } from '../harbor/parts.mjs';

const C = {
  concrete: rgb(0xa9a49a),
  concreteDark: rgb(0x7f7a72),
  pile: rgb(0x4b453e),
  timber: rgb(0x5a4a3a),
  aluminium: rgb(0xb8bcbf),
  grate: rgb(0x8c9094),
  gate: rgb(0x2f3539),
  mesh: rgb(0x5c6266),
};

/** Distance from (x, z) to the nearest deck rectangle of the harbor plan (0 inside one). */
export function deckDistance(decks, x, z) {
  let best = Infinity;
  for (const d of decks) {
    const fx = Math.sin(d.heading), fz = -Math.cos(d.heading);
    const dx = x - d.x, dz = z - d.z;
    const along = Math.abs(dx * fx + dz * fz) - d.length / 2, across = Math.abs(-dx * fz + dz * fx) - d.width / 2;
    const out = Math.hypot(Math.max(0, along), Math.max(0, across));
    best = Math.min(best, out > 0 ? out : 0);
    if (best === 0) break;
  }
  return best;
}

/** Wall and fence pieces: runs of the legs over drawn water, clear of the harbor's decks. */
export function wallRuns(ground, decks, clearance = 0.6) {
  const runs = [];
  for (const leg of EAST_WALL.legs) {
    let run = null;
    for (let i = 0; i < leg.points.length - 1; i++) {
      const [ax, az] = leg.points[i], [bx, bz] = leg.points[i + 1], l = Math.hypot(bx - ax, bz - az);
      const n = Math.max(1, Math.ceil(l / 1.5));
      for (let j = 0; j <= n; j++) {
        const x = ax + ((bx - ax) * j) / n, z = az + ((bz - az) * j) / n;
        const ok = ground(x, z) <= 0.35 && deckDistance(decks, x, z) > clearance;
        if (ok) {
          if (!run) { run = { kind: leg.kind, points: [] }; runs.push(run); }
          const last = run.points.at(-1);
          if (!last || Math.hypot(x - last[0], z - last[1]) > 0.05) run.points.push([x, z]);
        }
        else run = null;
      }
    }
  }
  return runs.filter((r) => r.points.length >= 2);
}

/** Survey gangways the harbor plan lacks, with their float and shore ends. */
export function missingGangways(ground, plan) {
  const out = [], skipped = [];
  // Plan gangway ends are [x, y, z].
  const have = plan.gangways.map((g) => [(g.a[0] + g.b[0]) / 2, (g.a[2] + g.b[2]) / 2, [g.a[0], g.a[2]], [g.b[0], g.b[2]]]);
  for (const a of SURVEY.areas.filter((x) => x.type === 'Ramp' && x.subtype === 'Gangway')) {
    const ring = a.polygons[0][0], f = polyFrame(ring);
    const e0 = f.at(-f.length / 2, 0), e1 = f.at(f.length / 2, 0), mid = f.c;
    if (f.length > 24) { skipped.push({ name: a.name, reason: 'fixed pier, not a gangway' }); continue; }
    const near = have.some(([mx, mz, p, q]) => [mid, e0, e1].some(([x, z]) => Math.min(Math.hypot(x - mx, z - mz), Math.hypot(x - p[0], z - p[1]), Math.hypot(x - q[0], z - q[1])) < GANGWAY_MATCH_M));
    if (near) { skipped.push({ name: a.name, reason: 'the harbor plan has this gangway' }); continue; }
    const g0 = ground(...e0), g1 = ground(...e1);
    const [float, shore, gs] = g0 < g1 ? [e0, e1, g1] : [e1, e0, g0];
    if (Math.min(g0, g1) > 0.25 || gs < 0.8) { skipped.push({ name: a.name, reason: 'no water at one end and land at the other on the drawn ground' }); continue; }
    // The float end must meet one of the harbor's decks.
    const deck = deckDistance(plan.decks, ...float);
    if (deck > 3.5) { skipped.push({ name: a.name, reason: `no harbor float within 3.5 m (${deck.toFixed(1)} m)` }); continue; }
    out.push({ id: a.id, name: a.name, float, shore, shoreY: gs, width: Math.min(1.6, Math.max(1.0, f.width)), deckGap: +deck.toFixed(2) });
  }
  out.skipped = skipped;
  return out;
}

function gangway(near, g, top) {
  const [fx, fz] = g.float, [sx, sz] = g.shore;
  const yf = top + 0.06, ys = g.shoreY + 0.05;
  const dx = sx - fx, dz = sz - fz, l = Math.hypot(dx, dz), n = [-dz / l, dx / l];
  const w = g.width / 2;
  const P = (t, o, dy = 0) => [fx + dx * t + n[0] * o, yf + (ys - yf) * t + dy, fz + dz * t + n[1] * o];
  near.metal.quadFacing(P(0, -w), P(1, -w), P(1, w), P(0, w), C.grate, [0, 1, 0]);
  near.metal.quadFacing(P(0, -w, -0.08), P(1, -w, -0.08), P(1, w, -0.08), P(0, w, -0.08), C.mesh, [0, -1, 0]);
  for (const o of [-w, w]) {
    near.metal.rod(P(0, o, 0), P(1, o, 0), 0.05, C.aluminium, 5);
    near.metal.rod(P(0, o, 1.05), P(1, o, 1.05), 0.03, C.aluminium, 5);
    near.metal.rod(P(0, o, 0.55), P(1, o, 0.55), 0.02, C.aluminium, 4);
    const k = Math.max(2, Math.round(l / 1.5));
    for (let i = 0; i <= k; i++) { const t = i / k; near.metal.rod(P(t, o, 0), P(t, o, 1.05), 0.022, C.aluminium, 4); if (i < k) near.metal.rod(P(t, o, 0), P((i + 1) / k, o, 1.05), 0.016, C.aluminium, 3); }
  }
}

function gate(near, at, toward, ground) {
  // A dock gate a metre back from the gangway head: posts, a framed mesh leaf and a header.
  const [x, z] = at, [ux, uz] = toward, l = Math.hypot(ux, uz), u = [ux / l, uz / l], n = [-u[1], u[0]];
  const y = ground(x, z);
  const P = (o, h) => [x + n[0] * o, y + h, z + n[1] * o];
  for (const o of [-1.0, 1.0]) near.metal.rod(P(o, 0), P(o, 2.35), 0.06, C.gate, 6);
  near.metal.rod(P(-1.0, 2.3), P(1.0, 2.3), 0.06, C.gate, 6);
  near.fence.panel(P(-0.95, 0.1), P(0.95, 0.1), P(0.95, 2.2), P(-0.95, 2.2), C.mesh);
  near.metal.rod(P(-0.95, 1.15), P(0.95, 1.15), 0.025, C.gate, 4);
  near.matte.panel(P(-0.4, 2.42), P(0.4, 2.42), P(0.4, 2.72), P(-0.4, 2.72), C.concrete);
}

function wall(kit, near, run, waterY) {
  const tall = run.kind === 'wall', top = waterY + (tall ? EAST_WALL.wallTop : EAST_WALL.fenceTop);
  const pts = run.points;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
    if (tall) {
      kit.matte.beam(ax, top - 0.6, az, bx, top - 0.6, bz, 0.9, 0.6, C.concrete);
      const l = Math.hypot(bx - ax, bz - az), n = [-(bz - az) / l * 0.3, (bx - ax) / l * 0.3];
      kit.matte.panel([ax + n[0], waterY - 1.0, az + n[1]], [bx + n[0], waterY - 1.0, bz + n[1]], [bx + n[0], top - 0.6, bz + n[1]], [ax + n[0], top - 0.6, az + n[1]], C.concreteDark);
    } else {
      // Pile-and-board wave fence: horizontal boards with gaps, a cap waler at the top.
      for (const y of [-0.45, 0.0, 0.45, 0.9, 1.35]) near.matte.panel([ax, waterY + y, az], [bx, waterY + y, bz], [bx, waterY + y + 0.3, bz], [ax, waterY + y + 0.3, az], C.timber);
      near.matte.beam(ax, top - 0.3, az, bx, top - 0.3, bz, 0.22, 0.25, C.timber);
    }
  }
  // Piles along the run.
  let carry = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1], l = Math.hypot(bx - ax, bz - az);
    const step = tall ? 3.2 : 2.5;
    for (let s = carry; s <= l; s += step) {
      const x = ax + ((bx - ax) * s) / l, z = az + ((bz - az) * s) / l;
      (tall ? kit : near).matte.cylinder(x, waterY - 1.6, z, tall ? 0.34 : 0.22, top - (tall ? 0.6 : 0) - waterY + 1.6 + (tall ? 0 : 0.15), tall ? C.pile : C.timber, 7);
      carry = s + step - l;
    }
  }
}

/** Builds the harbor additions. `plan` is the harbor module's plan (harbor.plan, or placedPlan()). */
export function buildHarborAdditions(kit, near, { ground, plan, waterY = 0 }) {
  const runs = wallRuns(ground, plan.decks);
  for (const run of runs) wall(kit, near, run, waterY);
  const extra = missingGangways(ground, plan);
  const top = waterY + DECK_TOP;
  for (const g of extra) {
    gangway(near, g, top);
    const [fx, fz] = g.float, [sx, sz] = g.shore, dx = sx - fx, dz = sz - fz, l = Math.hypot(dx, dz);
    gate(near, [sx + (dx / l) * 1.0, sz + (dz / l) * 1.0], [dx, dz], ground);
  }
  // Gates at the heads of the harbor's own gangways.
  let gates = extra.length;
  for (const g of plan.gangways) {
    const [lo, hi] = (g.a[1] < g.b[1] ? [g.a, g.b] : [g.b, g.a]).map((p) => [p[0], p[2]]);
    const dx = hi[0] - lo[0], dz = hi[1] - lo[1], l = Math.hypot(dx, dz);
    const at = [hi[0] + (dx / l) * 1.0, hi[1] + (dz / l) * 1.0];
    if (ground(...at) < 0.6) continue;
    gate(near, at, [dx, dz], ground);
    gates++;
  }
  return {
    fuelDock: plan.decks.some(d => d.dock === 'E-8') ? null : buildFuelDock(kit,near,ground,waterY),
    wallRuns: runs.map((r) => ({ kind: r.kind, metres: +r.points.slice(1).reduce((m, p, i) => m + Math.hypot(p[0] - r.points[i][0], p[1] - r.points[i][1]), 0).toFixed(1) })),
    gangways: extra.map((g) => ({ id: g.id, name: g.name, deckGap: g.deckGap })),
    skippedGangways: extra.skipped,
    gates,
  };
}
