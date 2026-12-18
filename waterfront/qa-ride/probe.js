// Measurements for the agent ride's automatic checks at one station (checks.mjs decides).
// Every measurement is a ray into what is drawn now, so run it after the city has settled.
import * as T from 'three';
import { BUDGET, TEXTURE_SLOTS, floatGap, floats, kerbKind, missingBuilding, overBudget, sidewalkGaps, textureMissing } from './checks.mjs';
import { drawn, segDistance } from './inspect.js';

const GRID = 50;
const down = new T.Vector3(0, -1, 0);
const v = new T.Vector3(), o = new T.Vector3();

export function createProbe({ scene, inspector, roads, ground }) {
  const segCells = new Map();
  for (const e of roads.edges) {
    for (let i = 1; i < e.points.length; i++) {
      const [ax, az] = e.points[i - 1], [bx, bz] = e.points[i];
      for (let gx = Math.floor(Math.min(ax, bx) / GRID); gx <= Math.floor(Math.max(ax, bx) / GRID); gx++) for (let gz = Math.floor(Math.min(az, bz) / GRID); gz <= Math.floor(Math.max(az, bz) / GRID); gz++) {
        const k = gx + ',' + gz; if (!segCells.has(k)) segCells.set(k, []); segCells.get(k).push({ e, ax, az, bx, bz, half: (e.widthM ?? 8) / 2 });
      }
    }
  }
  const nodes = new Map(roads.nodes.map((n) => [n.id, n]));
  let meshes = null;
  /** Every drawn hit along a ray, nearest first, among the meshes gathered for this station. */
  const hitsAlong = (origin, dir, far) => inspector.hitsAlong(origin, dir, far, meshes);
  /** Is (x, z) inside another street's carriageway (a side street, an alley, a path)? */
  function onOtherStreet(x, z, edgeId) {
    for (const s of segCells.get(Math.floor(x / GRID) + ',' + Math.floor(z / GRID)) ?? []) if (s.e.id !== edgeId && segDistance(x, z, s.ax, s.az, s.bx, s.bz) < s.half + 2) return true;
    return false;
  }
  function innerPoint(f) {
    const poly = f.b.footprint;
    if (inside(poly, f.cx, f.cz)) return [f.cx, f.cz];
    let best = null, bestD = -1;
    for (let i = 1; i < 6; i++) for (let j = 1; j < 6; j++) {
      const x = f.minX + ((f.maxX - f.minX) * i) / 6, z = f.minZ + ((f.maxZ - f.minZ) * j) / 6;
      if (!inside(poly, x, z)) continue;
      let d = Infinity; for (let a = 0, b = poly.length - 1; a < poly.length; b = a++) d = Math.min(d, segDistance(x, z, poly[b][0], poly[b][1], poly[a][0], poly[a][1]));
      if (d > bestD) { bestD = d; best = [x, z]; }
    }
    return best;
  }

  /**
   * Run the checks around a station. at: {x, z, heading, edge}; sides: ['left','right'];
   * frames: {left: {triangles, calls}, right: {...}} for the budget check.
   */
  function probe(at, { sides = ['left', 'right'], frames = {}, budget = BUDGET, reach = 40, along = 28 } = {}) {
    const findings = [], t0 = performance.now();
    meshes = inspector.sceneRay.near(at.x, at.z, reach + along + 40);
    const fx = Math.sin(at.heading), fz = -Math.cos(at.heading), rx = Math.cos(at.heading), rz = Math.sin(at.heading);
    const local = (x, z) => ({ ahead: (x - at.x) * fx + (z - at.z) * fz, side: (x - at.x) * rx + (z - at.z) * rz });
    const edge = roads.edges.find((e) => e.id === at.edge);
    const half = (edge?.widthM ?? 10) / 2;
    const counts = { footprints: 0, walls: 0, kerbSamples: 0, textures: 0 };
    for (const side of sides) {
      const sign = side === 'right' ? 1 : -1;
      // missing-building and floating
      const near = inspector.footprintsNear(at.x, at.z, reach + along).filter((f) => {
        if (f.b.underY !== undefined) return false;
        const l = local(f.cx, f.cz);
        return l.side * sign > half - 2 && Math.abs(l.side) < reach + 15 && Math.abs(l.ahead) < along;
      });
      counts.footprints += near.length;
      for (const f of near) {
        const p = innerPoint(f);
        if (!p) continue;
        const top = f.b.topY + 25;
        const hits = hitsAlong(o.set(p[0], top, p[1]), down, top - f.b.baseY + 6);
        const hit = hits[0] ? { y: hits[0].point.y } : null;
        if (missingBuilding({ baseY: f.b.baseY, topY: f.b.topY, area: f.area }, hit)) {
          findings.push({ check: 'missing-building', side, building: f.b.id, tile: f.tile, at: [+p[0].toFixed(1), +f.b.baseY.toFixed(1), +p[1].toFixed(1)],
            view: { at: [p[0], f.b.baseY + Math.min(6, (f.b.topY - f.b.baseY) / 2), p[1]], from: [at.x + rx * sign * half * 0.5, at.groundY + 1.75, at.z + rz * sign * half * 0.5] },
            message: `footprint ${f.b.id} (${(f.b.topY - f.b.baseY).toFixed(1)} m tall, ${Math.round(f.area)} m²) has nothing drawn over it${hit ? ` (first hit ${(hit.y - f.b.baseY).toFixed(1)} m above its base)` : ''}` });
        }
      }
      // floating: the street-facing wall of the nearest footprints
      for (const f of near.filter((f) => Math.abs(local(f.cx, f.cz).side) < half + 25).sort((a, b) => Math.abs(local(a.cx, a.cz).side) - Math.abs(local(b.cx, b.cz).side)).slice(0, 4)) {
        const poly = f.b.footprint;
        let wall = null, wallD = Infinity;
        for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
          const [ax, az] = poly[j], [bx, bz] = poly[i], L = Math.hypot(bx - ax, bz - az);
          if (L < 4) continue;
          const mx = (ax + bx) / 2, mz = (az + bz) / 2;
          // outward normal: the side of the edge that is outside the footprint
          let nx = (bz - az) / L, nz = -(bx - ax) / L;
          if (inside(poly, mx + nx * 0.3, mz + nz * 0.3)) { nx = -nx; nz = -nz; }
          if (nx * (at.x - mx) + nz * (at.z - mz) <= 0) continue;
          const d = Math.hypot(at.x - mx, at.z - mz);
          if (d < wallD) { wallD = d; wall = { ax, az, bx, bz, nx, nz }; }
        }
        if (!wall) continue;
        const gaps = [];
        let paveY = f.b.baseY;
        for (const t of [0.3, 0.5, 0.7]) {
          const ex = wall.ax + (wall.bx - wall.ax) * t, ez = wall.az + (wall.bz - wall.az) * t;
          const ox = ex + wall.nx * 1.0, oz = ez + wall.nz * 1.0;
          // The pavement beside the wall: the top drawn surface near the ground there (on a hill the
          // ground beside the wall can stand metres above the footprint's lowest point).
          const g = ground(ox, oz);
          const pave = hitsAlong(o.set(ox, g + 6, oz), down, 9).filter((h) => h.point.y < g + 1.0 && h.point.y > g - 1.5);
          if (!pave.length) continue;
          const gy = pave[0].point.y; paveY = gy;
          const samples = [0.05, 0.15, 0.25, 0.35, 0.5, 0.75, 1.0, 1.5].map((h) => {
            const hs = hitsAlong(o.set(ox + wall.nx * 0.2, gy + h, oz + wall.nz * 0.2), v.set(-wall.nx, 0, -wall.nz), 2.2);
            // The wall: an upright face between the pavement point and the footprint's street edge
            // (a plinth, a step or the wall itself) that belongs to this building (the tile's range for
            // this footprint, or a hand-made mesh that is not an instanced prop such as a shrub or a bench).
            const wallHit = hs.find((x) => {
              if (segDistance(x.point.x, x.point.z, wall.ax, wall.az, wall.bx, wall.bz) >= 0.95 || !x.normal || Math.abs(x.normal.y) >= 0.6) return false;
              if (Array.isArray(x.object.geometry?.userData?.fcBuildings)) { const d = inspector.describe(x); return d.kind === 'generic' && d.id === f.b.id; }
              return !x.object.isInstancedMesh;
            });
            return { h, hit: Boolean(wallHit) };
          });
          counts.walls++;
          gaps.push(floatGap(samples));
        }
        const floating = gaps.filter(floats);
        if (floating.length >= 2) {
          const mx = (wall.ax + wall.bx) / 2, mz = (wall.az + wall.bz) / 2;
          findings.push({ check: 'floating', side, building: f.b.id, tile: f.tile, at: [+mx.toFixed(1), +paveY.toFixed(2), +mz.toFixed(1)],
            view: { at: [mx, paveY + 0.4, mz], from: [mx + wall.nx * 4.5, paveY + 1.1, mz + wall.nz * 4.5] },
            value: Math.min(...floating), message: `the street wall of ${f.b.id} starts at least ${Math.min(...floating).toFixed(2)} m above the pavement at ${floating.length} of 3 points` });
        }
      }
      // sidewalk-gap along the kerb strip on this side
      if (edge) {
        const walk = edge.kind === 'alley' ? 0.8 : edge.kind === 'arterial' ? 4 : 3, lat = half + Math.min(1.6, walk / 2);
        const a = nodes.get(edge.a), b = nodes.get(edge.b), samples = [];
        for (let d = -15; d <= 15; d += 1.5) {
          const cx = at.x + fx * d, cz = at.z + fz * d, sx = cx + rx * lat * sign, sz = cz + rz * lat * sign;
          if ((a && Math.hypot(sx - a.x, sz - a.z) < 14) || (b && Math.hypot(sx - b.x, sz - b.z) < 14) || onOtherStreet(sx, sz, edge.id)) { samples.push({ d, kind: 'skip' }); continue; }
          const lx = cx + rx * (half - 1.2) * sign, lz = cz + rz * (half - 1.2) * sign;
          // The road surface: the lowest drawn surface near the ground there (under any parked car).
          const g = ground(lx, lz);
          const roadHits = hitsAlong(o.set(lx, g + 6, lz), down, 8).filter((h) => h.point.y > g - 0.6 && h.point.y < g + 0.35);
          const roadY = roadHits.length ? Math.min(...roadHits.map((h) => h.point.y)) : null;
          if (roadY === null) { samples.push({ d, kind: 'skip' }); continue; }
          // Scan across the kerb strip, from 1 m inside the road edge to 4 m beyond it (the drawn road
          // and the data's width differ by a metre or so): any kerb-high surface is sidewalk; a strip
          // that is all at road level is paved over; a drop (lawn, water, a ramp down) is not judged.
          let kerb = false, flat = 0, drop = false;
          for (let off = half - 1; off <= half + 4.01; off += 0.5) {
            const px = cx + rx * off * sign, pz = cz + rz * off * sign;
            const hs = hitsAlong(o.set(px, roadY + 3, pz), down, 4).filter((h) => h.point.y > roadY - 0.6 && h.point.y < roadY + 0.6);
            const top = hs.length ? Math.max(...hs.map((h) => h.point.y)) : null;
            const kind = kerbKind(top, roadY);
            if (kind === 'kerb') { kerb = true; break; }
            if (top === null || top < roadY - 0.07) drop = true; else flat++;
          }
          samples.push({ d, kind: kerb ? 'kerb' : !drop && flat >= 9 ? 'road' : 'skip' });
          counts.kerbSamples++;
        }
        for (const gap of sidewalkGaps(samples)) {
          const mid = (gap.from + gap.to) / 2, gx = at.x + fx * mid + rx * lat * sign, gz = at.z + fz * mid + rz * lat * sign;
          const gy = ground(gx, gz);
          findings.push({ check: 'sidewalk-gap', side, at: [+gx.toFixed(1), +gy.toFixed(2), +gz.toFixed(1)],
            view: { at: [gx, gy, gz], from: [gx - fx * 9 - rx * sign * 4, gy + 2.6, gz - fz * 9 - rz * sign * 4] }, value: gap.length, message: `${gap.length} m of road-level pavement in the ${side} sidewalk of ${edge.name ?? edge.id}` });
        }
      }
      if (frames[side]) for (const m of overBudget(frames[side], budget)) findings.push({ check: 'over-budget', side, value: frames[side].triangles, message: `${side} view: ${m}` });
    }
    // missing-texture: drawn meshes within 70 m
    const seen = new Set();
    scene.traverse((m) => {
      if (!m.isMesh || !m.geometry) return;
      if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
      const bs = m.geometry.boundingSphere;
      v.copy(bs.center).applyMatrix4(m.matrixWorld);
      if (Math.hypot(v.x - at.x, v.z - at.z) - bs.radius * m.matrixWorld.getMaxScaleOnAxis() > 70 || !drawn(m)) return;
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
        for (const slot of TEXTURE_SLOTS) {
          const tex = mat?.[slot];
          if (!tex || seen.has(tex.uuid) || tex.constructor !== T.Texture || tex.isRenderTargetTexture) continue;
          seen.add(tex.uuid); counts.textures++;
          if (textureMissing(tex)) {
            const chain = []; for (let p = m; p && p !== scene; p = p.parent) if (p.name) chain.push(p.name);
            findings.push({ check: 'missing-texture', side: 'both', at: [+v.x.toFixed(1), +v.y.toFixed(1), +v.z.toFixed(1)], message: `${slot} of material "${mat.name || '?'}" on ${chain.slice(0, 3).join(' < ') || 'an unnamed mesh'} never loaded` });
          }
        }
      }
    });
    return { findings, counts, ms: Math.round(performance.now() - t0) };
  }
  return { probe };
}

function inside(poly, x, z) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i], [xj, zj] = poly[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}
