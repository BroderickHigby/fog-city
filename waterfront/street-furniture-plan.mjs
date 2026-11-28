// Street furniture placement: a pure, deterministic function of the sidewalk strips.
//
// Input is the same strip records the game draws and drives on (curbs.mjs curbSegment:
// {a, b, dx, dz, len, width, edge, side?}, where a and b come from curbSample and carry
// x, z, nx, nz (outward normal, kerb to back), s (metres along the street), y (kerb
// base) and outerY (back base)). Output is a flat list of items
// {kind, x, y, z, yaw, key, edge, s}: y is the stone top, yaw turns a model whose front
// is local -Z to face its stated direction (rotation.y = yaw).
//
// Rules (FURNITURE_RULES):
//  - Strips of one street side join into runs; a gap ends a run. Gaps are what the curb
//    builder already cut out: crosswalk mouths, junction patches, driveways, buildings.
//    Nothing stands within endClearM of a run end, so curb ramps and drive cuts stay clear.
//  - A run end is a corner when the gap after it is at least cornerGapM (or the run is the
//    last one known on that side) and no other strip starts within joinM of it (a street
//    record split at a mid-block node is not a corner).
//  - Hydrant: candidates near each corner and every hydrantMidM along long runs; a candidate
//    is kept only when no other hydrant candidate with a lower hash lies within hydrantMinM.
//    That gives one hydrant about every 90 to 150 m, mostly at corners.
//  - Litter bin: one near each corner (local minimum within binMinM, so the two strip ends
//    of one physical corner give one bin).
//  - News rack: beside the corner bin on arterial and collector streets (newsMinM apart).
//  - Bench: on wide sidewalks (width >= benchMinWidthM) and on benchStreets (the Embarcadero,
//    Marina Blvd), every benchEveryM with a small hashed shift, back to the road.
//  - Bike rack: near shop doors (storefront anchors projected on the strip), rackOffsetM to
//    one side of the door, rackMinM apart.
//  - Doors: nothing (but the rack, which is offset) within doorClearM of a door, along the street.
//  - Medians and islands get nothing: a run whose back edge faces another strip's back edge
//    within medianM (two strips back to back, like the Embarcadero streetcar median) is skipped.
//  - Kinds never overlap: a lower-priority item within clearM of a higher one is dropped.
// Each decision reads only nearby records, so the same strips always give the same items.

export const CURB_TOP_LIFT = 0.16; // curbs.mjs CURB_HEIGHT: stone top above the strip base

/** Footprint (x across the model, y height, z depth; metres) and draw distance of each kind. */
export const FURNITURE_KINDS = Object.freeze({
  hydrant: { size: [0.42, 0.79, 0.42], drawM: 110, color: '#d6d1c4', priority: 0 },
  'litter-bin': { size: [0.62, 1.02, 0.62], drawM: 110, color: '#2f4a3c', priority: 1 },
  bench: { size: [1.83, 0.84, 0.66], drawM: 140, color: '#7a5a3c', priority: 2 },
  'news-rack': { size: [0.52, 1.12, 0.46], drawM: 90, color: '#2f5c8c', priority: 3 },
  'bike-rack': { size: [0.76, 0.92, 0.06], drawM: 80, color: '#8a9096', priority: 4 },
});

export const FURNITURE_RULES = Object.freeze({
  runGapM: 1.0,
  cornerGapM: 8,
  joinM: 1.5,
  endClearM: 1.5,
  kerbM: 0.55, // centre of the furniture zone, metres from the kerb face
  hydrantInsetM: 1.8, hydrantMinM: 90, hydrantMidM: 120,
  binInsetM: 3.6, binMinM: 10,
  newsInsetM: 5.4, newsMinM: 30, newsKinds: ['arterial', 'collector'],
  benchEveryM: 32, benchMinWidthM: 4, benchEndM: 12, benchStreets: ['The Embarcadero', 'Marina Blvd'],
  rackOffsetM: 2.6, rackMinM: 24, doorReachM: 6, doorClearM: 1.4,
  medianM: 16,
  clearM: 1.2,
});

/** FNV-1a of a string, as a number in [0, 1). */
export function hash01(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0) / 4294967296;
}

const sideOf = (seg) => seg.side ?? (seg.dx * seg.a.nz - seg.dz * seg.a.nx >= 0 ? 1 : -1);

/** Group strips into runs per street side, sorted along the street. */
export function sidewalkRuns(segments, rules = FURNITURE_RULES) {
  const groups = new Map();
  for (const seg of segments) {
    const s0 = Math.min(seg.a.s, seg.b.s), s1 = Math.max(seg.a.s, seg.b.s);
    if (!(s1 > s0)) continue;
    const key = seg.edge + '|' + sideOf(seg);
    const rec = { seg, s0, s1, rev: seg.b.s < seg.a.s };
    const list = groups.get(key);
    if (list) list.push(rec); else groups.set(key, [rec]);
  }
  const runs = [];
  for (const [key, list] of [...groups].sort((p, q) => (p[0] < q[0] ? -1 : p[0] > q[0] ? 1 : 0))) {
    list.sort((p, q) => p.s0 - q.s0);
    let run = null;
    const mine = [];
    for (const rec of list) {
      if (run && rec.s0 - run.s1 <= rules.runGapM) { run.parts.push(rec); run.s1 = Math.max(run.s1, rec.s1); continue; }
      run = { key, edge: rec.seg.edge, side: sideOf(rec.seg), parts: [rec], s0: rec.s0, s1: rec.s1 };
      mine.push(run);
    }
    mine.forEach((r, i) => {
      r.gapBefore = i ? r.s0 - mine[i - 1].s1 : Infinity;
      r.gapAfter = i < mine.length - 1 ? mine[i + 1].s0 - r.s1 : Infinity;
      r.width = Math.min(...r.parts.map((p) => p.seg.width));
      runs.push(r);
    });
  }
  return runs;
}

/** Point on a run at arc length s and `across` metres from the kerb, with the stone top and axes. */
export function runPoint(run, s, across) {
  const parts = run.parts;
  let lo = 0, hi = parts.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (parts[mid].s0 <= s) lo = mid; else hi = mid - 1; }
  const { seg, s0, s1, rev } = parts[lo];
  const tt = Math.min(1, Math.max(0, (s - s0) / (s1 - s0))), t = rev ? 1 - tt : tt;
  const { a, b } = seg;
  const nx0 = a.nx + (b.nx - a.nx) * t, nz0 = a.nz + (b.nz - a.nz) * t, nl = Math.hypot(nx0, nz0) || 1;
  const nx = nx0 / nl, nz = nz0 / nl;
  const u = Math.min(Math.max(across, 0), seg.width);
  const kerbY = a.y + (b.y - a.y) * t, backY = a.outerY + (b.outerY - a.outerY) * t;
  const x = a.x + (b.x - a.x) * t + nx * u, z = a.z + (b.z - a.z) * t + nz * u;
  return { x, z, y: kerbY + (backY - kerbY) * (u / seg.width) + CURB_TOP_LIFT, nx, nz, width: seg.width };
}

/** yaw so that a model with its front at local -Z faces (fx, fz). */
export const yawFacing = (fx, fz) => Math.atan2(-fx, -fz);

function grid(cell) {
  const map = new Map();
  const k = (x, z) => Math.floor(x / cell) + ',' + Math.floor(z / cell);
  return {
    add(item) { const key = k(item.x, item.z); const bin = map.get(key); if (bin) bin.push(item); else map.set(key, [item]); },
    near(x, z, visit) {
      const cx = Math.floor(x / cell), cz = Math.floor(z / cell);
      for (let i = cx - 1; i <= cx + 1; i++) for (let j = cz - 1; j <= cz + 1; j++) for (const it of map.get(i + ',' + j) ?? []) visit(it);
    },
  };
}
/** Keep a candidate only when no other candidate within radius has a lower hash (ties by key). */
function localMinimum(cands, radius) {
  if (!(radius > 0) || cands.length < 2) return cands;
  const g = grid(radius), r2 = radius * radius;
  cands.forEach((c) => g.add(c));
  return cands.filter((c) => {
    let keep = true;
    g.near(c.x, c.z, (o) => {
      if (!keep || o === c) return;
      if ((o.x - c.x) ** 2 + (o.z - c.z) ** 2 >= r2) return;
      if (o.h < c.h || (o.h === c.h && o.key < c.key)) keep = false;
    });
    return keep;
  });
}

/** Doors projected on runs: Map(run -> sorted s list). Doors are storefront anchors {x, z}. */
function doorsOnRuns(runs, doors, rules) {
  const out = new Map();
  if (!doors?.length) return out;
  const g = grid(16);
  for (const run of runs) for (const p of run.parts) {
    const { a, b } = p.seg;
    g.add({ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, run, p });
  }
  for (const d of doors) {
    let best = null;
    g.near(d.x, d.z, ({ run, p }) => {
      const { a, b, dx, dz, len, width } = p.seg;
      const t = ((d.x - a.x) * dx + (d.z - a.z) * dz) / (len * len);
      if (t < -0.05 || t > 1.05) return;
      const tc = Math.min(1, Math.max(0, t));
      const nx = a.nx + (b.nx - a.nx) * tc, nz = a.nz + (b.nz - a.nz) * tc;
      const u = (d.x - a.x - dx * tc) * nx + (d.z - a.z - dz * tc) * nz;
      if (u < width * 0.5 || u > width + rules.doorReachM) return;
      if (!best || u < best.u) best = { run, u, s: p.s0 + (p.rev ? 1 - tc : tc) * (p.s1 - p.s0) };
    });
    if (best) { const list = out.get(best.run); if (list) list.push(best.s); else out.set(best.run, [best.s]); }
  }
  for (const list of out.values()) list.sort((p, q) => p - q);
  return out;
}

/**
 * Plan the furniture for a set of strips.
 * @param segments strip records (route curbs plus streamed side-street chunks)
 * @param options.street (edgeId) -> {name, kind} | undefined
 * @param options.doors [{x, z}] storefront anchors (optional)
 * @param options.obstacles [{x, z, reach}] circles to keep clear of (optional)
 * @returns {items, runs, corners, counts}
 */
export function planFurniture(segments, { street = () => undefined, doors = null, rules = FURNITURE_RULES, obstacles = null } = {}) {
  const runs = sidewalkRuns(segments, rules);
  // Run ends that continue into another strip (a street record split mid-block) are not corners.
  const ends = grid(4);
  for (const run of runs) {
    const first = runPoint(run, run.s0, 0), last = runPoint(run, run.s1, 0);
    ends.add({ x: first.x, z: first.z, run }); ends.add({ x: last.x, z: last.z, run });
  }
  const joined = (run, p) => {
    let hit = false;
    ends.near(p.x, p.z, (o) => { if (o.run !== run && (o.x - p.x) ** 2 + (o.z - p.z) ** 2 < rules.joinM ** 2) hit = true; });
    return hit;
  };
  const doorMap = doorsOnRuns(runs, doors, rules);
  // Back edges of every strip, to find runs that stand back to back with another (medians).
  const backs = grid(rules.medianM);
  for (const run of runs) for (const p of run.parts) {
    const { a, b, width } = p.seg;
    backs.add({ x: (a.x + b.x) / 2 + a.nx * width, z: (a.z + b.z) / 2 + a.nz * width, nx: a.nx, nz: a.nz, run });
  }
  const median = (run) => {
    let probes = 0, hits = 0;
    for (let s = run.s0 + 2; s < run.s1 - 2 || probes === 0; s += 10) {
      const q = runPoint(run, Math.min(s, run.s1), run.width);
      let hit = false;
      backs.near(q.x, q.z, (o) => {
        if (hit || o.run === run || o.nx * q.nx + o.nz * q.nz > -0.7) return;
        const dx = o.x - q.x, dz = o.z - q.z;
        if (dx * q.nx + dz * q.nz > -0.5 && dx * dx + dz * dz < rules.medianM ** 2) hit = true;
      });
      probes++; if (hit) hits++;
      if (s >= run.s1) break;
    }
    return hits * 2 > probes;
  };
  const cands = { hydrant: [], 'litter-bin': [], bench: [], 'news-rack': [], 'bike-rack': [] };
  let corners = 0;
  const add = (kind, run, s, across, face) => {
    if (s < run.s0 + rules.endClearM || s > run.s1 - rules.endClearM) return;
    if (kind !== 'bike-rack' && (doorMap.get(run) ?? []).some((d) => Math.abs(d - s) < rules.doorClearM)) return;
    const p = runPoint(run, s, across);
    const key = kind + ':' + run.key + ':' + Math.round(s * 10);
    const fx = face * p.nx, fz = face * p.nz;
    cands[kind].push({ kind, x: p.x, y: p.y, z: p.z, yaw: yawFacing(fx, fz), key, h: hash01(key), edge: run.edge, s });
  };
  let medians = 0;
  for (const run of runs) {
    if (median(run)) { medians++; continue; }
    const info = street(run.edge) ?? {};
    const length = run.s1 - run.s0;
    const endsHere = [];
    if (run.gapBefore >= rules.cornerGapM && !joined(run, runPoint(run, run.s0, 0))) endsHere.push([run.s0, 1]);
    if (run.gapAfter >= rules.cornerGapM && !joined(run, runPoint(run, run.s1, 0))) endsHere.push([run.s1, -1]);
    for (const [s, dir] of endsHere) {
      if (length < rules.binInsetM + rules.endClearM) continue;
      corners++;
      add('hydrant', run, s + dir * rules.hydrantInsetM, rules.kerbM, -1);
      add('litter-bin', run, s + dir * rules.binInsetM, rules.kerbM, -1);
      if (rules.newsKinds.includes(info.kind)) add('news-rack', run, s + dir * rules.newsInsetM, rules.kerbM, 1);
    }
    for (let s = run.s0 + rules.hydrantMidM / 2; s < run.s1 - rules.hydrantMidM / 2; s += rules.hydrantMidM) add('hydrant', run, s, rules.kerbM, -1);
    if (run.width >= rules.benchMinWidthM || rules.benchStreets.includes(info.name)) {
      const across = run.width >= rules.benchMinWidthM ? run.width - 0.6 : Math.min(1.25, run.width - 0.4);
      const first = Math.ceil((run.s0 + rules.benchEndM) / rules.benchEveryM);
      for (let k = first; k * rules.benchEveryM < run.s1 - rules.benchEndM; k++) {
        const s = k * rules.benchEveryM + (hash01(run.key + ':bench:' + k) - 0.5) * 6;
        add('bench', run, s, across, 1);
      }
    }
    for (const d of doorMap.get(run) ?? []) {
      const dir = hash01(run.key + ':rack:' + Math.round(d)) < 0.5 ? -1 : 1;
      add('bike-rack', run, d + dir * rules.rackOffsetM, rules.kerbM + 0.15, -1);
    }
  }
  const picked = [
    ...localMinimum(cands.hydrant, rules.hydrantMinM),
    ...localMinimum(cands['litter-bin'], rules.binMinM),
    ...cands.bench,
    ...localMinimum(cands['news-rack'], rules.newsMinM),
    ...localMinimum(cands['bike-rack'], rules.rackMinM),
  ];
  // Higher priority first; drop anything that would stand inside an earlier item.
  picked.sort((p, q) => FURNITURE_KINDS[p.kind].priority - FURNITURE_KINDS[q.kind].priority || (p.key < q.key ? -1 : 1));
  const taken = grid(4), items = [];
  // Spots another layer already holds ({x, z, reach}): the street furniture kit's own props.
  for (const o of obstacles ?? []) taken.add({ x: o.x, z: o.z, reach: o.reach ?? 0.6 });
  for (const c of picked) {
    // Marine Drive has a bin across the street at this station. Keep the bay-side overlook clear.
    if (c.key === 'litter-bin:c19507000|-1:5619') continue;
    const reach = rules.clearM + (c.kind === 'bench' ? 0.9 : 0);
    let blocked = false;
    taken.near(c.x, c.z, (o) => { if (!blocked && Math.hypot(o.x - c.x, o.z - c.z) < reach + o.reach) blocked = true; });
    if (blocked) continue;
    const item = { kind: c.kind, x: c.x, y: c.y, z: c.z, yaw: c.yaw, key: c.key, edge: c.edge, s: c.s };
    items.push(item);
    taken.add({ x: c.x, z: c.z, reach: c.kind === 'bench' ? 0.9 : 0 });
  }
  const counts = Object.fromEntries(Object.keys(FURNITURE_KINDS).map((k) => [k, items.filter((i) => i.kind === k).length]));
  return { items, runs: runs.length, corners, medians, counts };
}
