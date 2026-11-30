// What is in the centre of the view (or under the cursor): a ray into the drawn scene, then
// the thing it hits named in the city's own terms. A generic building is a footprint the tile
// builder drew (its geometry carries [buildingId, firstIndex, indexCount] ranges); a landmark
// is a placed model (an ancestor named "landmark:<id>"); anything else that stands on a
// footprint is a hero front from a waterfront module. The address stand-in is the footprint's
// frontage street and that street's cross streets (the city data has no street numbers).
import * as T from 'three';
import landmarksDoc from '../../content/landmarks.json';
import { drivableEdge } from './tour-plan.mjs';
import { createSceneRay } from './raycast.js';

/** Things the building panel looks past: trees, people, birds (names in the scene). */
export const LOOK_PAST = /^sf:foliage|foliage|promenade|pigeon|Visitors on|walkers|park life|^atmosphere/i;

const GRID = 50;
const ray = new T.Raycaster();
const ndc = new T.Vector2();
const box = new T.Box3();

/** Is the object drawn (it and every ancestor visible)? */
export function drawn(o) {
  for (let p = o; p; p = p.parent) if (p.visible === false) return false;
  return true;
}

export function triangleCount(o) {
  const g = o.geometry;
  if (!g) return 0;
  const n = g.index ? g.index.count : g.attributes.position?.count ?? 0;
  const range = g.drawRange && Number.isFinite(g.drawRange.count) ? Math.min(n, g.drawRange.count) : n;
  return Math.round(range / 3);
}

function subtreeTriangles(root) {
  let n = 0;
  root.traverse((o) => { if (o.isMesh && drawn(o)) n += triangleCount(o) * (o.isInstancedMesh ? o.count : 1); });
  return n;
}

const landmarkNames = new Map((landmarksDoc.landmarks ?? []).map((l) => [l.id, l.name ?? l.id.split('-').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ')]));

export function createInspector({ scene, camera, world, roads, streetJson, ground = null }) {
  // Footprints by 50 m cell, from the collider tiles the game drives against.
  const cells = new Map();
  const footprints = [];
  for (const tile of world.tiles ?? []) for (const b of tile.buildings ?? []) {
    if (!b.footprint?.length) continue;
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity, cx = 0, cz = 0;
    for (const [x, z] of b.footprint) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z); cx += x; cz += z; }
    const f = { b, tile: tile.tileId, minX, minZ, maxX, maxZ, cx: cx / b.footprint.length, cz: cz / b.footprint.length, area: Math.abs(area(b.footprint)) };
    footprints.push(f);
    for (let gx = Math.floor(minX / GRID); gx <= Math.floor(maxX / GRID); gx++) for (let gz = Math.floor(minZ / GRID); gz <= Math.floor(maxZ / GRID); gz++) {
      const k = gx + ',' + gz; if (!cells.has(k)) cells.set(k, []); cells.get(k).push(f);
    }
  }
  // Drivable street segments by cell, for the frontage street.
  const segCells = new Map();
  const nodeNames = new Map();
  for (const e of roads.edges) {
    if (!drivableEdge(e) || !e.name) continue;
    for (const n of [e.a, e.b]) { if (!nodeNames.has(n)) nodeNames.set(n, new Set()); nodeNames.get(n).add(e.name); }
    for (let i = 1; i < e.points.length; i++) {
      const [ax, az] = e.points[i - 1], [bx, bz] = e.points[i];
      for (let gx = Math.floor(Math.min(ax, bx) / GRID); gx <= Math.floor(Math.max(ax, bx) / GRID); gx++) for (let gz = Math.floor(Math.min(az, bz) / GRID); gz <= Math.floor(Math.max(az, bz) / GRID); gz++) {
        const k = gx + ',' + gz; if (!segCells.has(k)) segCells.set(k, []); segCells.get(k).push({ e, ax, az, bx, bz });
      }
    }
  }
  let shops = null;
  streetJson?.('storefronts.json').then((doc) => {
    shops = new Map();
    for (const s of doc.storefronts ?? []) { if (!s.buildingId) continue; if (!shops.has(s.buildingId)) shops.set(s.buildingId, new Set()); shops.get(s.buildingId).add(s.category ?? 'shop'); }
  }).catch(() => {});

  function footprintsNear(x, z, r = 0) {
    const out = new Set();
    for (let gx = Math.floor((x - r) / GRID); gx <= Math.floor((x + r) / GRID); gx++) for (let gz = Math.floor((z - r) / GRID); gz <= Math.floor((z + r) / GRID); gz++) for (const f of cells.get(gx + ',' + gz) ?? []) out.add(f);
    return [...out];
  }
  /** The footprint holding (x, z), or the nearest one within `tol` metres. */
  function footprintAt(x, z, tol = 1.5) {
    let best = null, bestD = tol;
    for (const f of footprintsNear(x, z, tol)) {
      if (x < f.minX - tol || x > f.maxX + tol || z < f.minZ - tol || z > f.maxZ + tol) continue;
      if (inside(f.b.footprint, x, z)) return f;
      const d = edgeDistance(f.b.footprint, x, z);
      if (d < bestD) { bestD = d; best = f; }
    }
    return best;
  }
  /** Frontage street of a point: nearest drivable street and its cross streets. */
  function frontage(x, z) {
    let best = null, bestD = Infinity;
    for (let r = 0; r <= 3 && !best; r++) {
      for (let gx = Math.floor(x / GRID) - r; gx <= Math.floor(x / GRID) + r; gx++) for (let gz = Math.floor(z / GRID) - r; gz <= Math.floor(z / GRID) + r; gz++) {
        for (const s of segCells.get(gx + ',' + gz) ?? []) { const d = segDistance(x, z, s.ax, s.az, s.bx, s.bz); if (d < bestD) { bestD = d; best = s.e; } }
      }
    }
    if (!best) return null;
    const other = (n) => [...(nodeNames.get(n) ?? [])].filter((name) => name !== best.name);
    const [a] = other(best.a), [b] = other(best.b);
    return { street: best.name, edge: best.id, crossFrom: a ?? null, crossTo: b ?? null, distance: +bestD.toFixed(1),
      text: best.name + (a && b && a !== b ? `, between ${a} and ${b}` : a || b ? `, near ${a ?? b}` : '') };
  }

  /** Classify a ray hit. */
  function describe(hit) {
    const o = hit.object, names = [];
    let landmark = null, tile = null, top = null;
    for (let p = o; p && p !== scene; p = p.parent) {
      if (p.name) names.push(p.name);
      if (!landmark && /^landmark:/.test(p.name)) landmark = p.name.slice(9);
      if (!tile && /^tile:/.test(p.name)) tile = p.name.slice(5);
      top = p;
    }
    const at = hit.point, f = footprintAt(at.x, at.z, 1.2);
    const ranges = o.geometry?.userData?.fcBuildings;
    let kind = 'none', id = f?.b.id ?? null, triangles = triangleCount(o) , module = top?.name || o.name || 'scene', name = null;
    if (Array.isArray(ranges) && hit.faceIndex != null) {
      const first = hit.faceIndex * 3;
      const r = ranges.find(([, start, count]) => first >= start && first < start + count);
      if (r) { kind = 'generic'; id = r[0]; triangles = Math.round(r[2] / 3); module = `tile ${tile ?? '?'}`; }
    }
    if (kind === 'none' && landmark) {
      kind = 'landmark'; name = landmarkNames.get(landmark) ?? landmark; module = `landmark ${landmark}`;
      const root = names.length ? findAncestor(o, (p) => p.name === 'landmark:' + landmark) : null;
      if (root) triangles = subtreeTriangles(root);
    }
    // A hero front stands on a footprint and rises above the pavement there.
    if (kind === 'none' && f && (!ground || at.y > ground(at.x, at.z) + 0.4)) {
      kind = 'hero';
      name = names.find((n) => /[A-Za-z]{3}/.test(n) && !/^(mesh|group|scene|object|node)_?\d*$/i.test(n)) ?? null;
      module = top?.name || name || 'hero front';
    }
    const fr = frontage(f ? f.cx : at.x, f ? f.cz : at.z);
    return {
      id, kind, module, name,
      objectName: o.name || o.parent?.name || null,
      triangles,
      distance: +hit.distance.toFixed(1),
      address: fr?.text ?? null,
      frontage: fr,
      categories: id && shops?.has(id) ? [...shops.get(id)] : [],
      heightM: f ? +(f.b.topY - f.b.baseY).toFixed(1) : null,
      point: [+at.x.toFixed(2), +at.y.toFixed(2), +at.z.toFixed(2)],
      footprint: f ? { id: f.b.id, tile: f.tile, baseY: f.b.baseY, topY: f.b.topY, area: Math.round(f.area) } : null,
      chain: names.slice(0, 6),
    };
  }

  const sceneRay = createSceneRay(scene, { skip: LOOK_PAST });
  /** Drawn hits along a ray, nearest first (see raycast.js for what is skipped). */
  function hitsAlong(origin, dir, far = 300, meshes = null) {
    const r = new T.Ray(origin, dir);
    return sceneRay.cast(meshes ?? sceneRay.along(r, far), origin, dir, far);
  }
  // The meshes within 450 m of the camera, gathered at most every 1.5 s (the panel asks 5 times a second).
  let near = null;
  function nearCamera() {
    const p = camera.position, now = performance.now();
    if (!near || now - near.t > 1500 || Math.hypot(p.x - near.x, p.z - near.z) > 60) near = { list: sceneRay.near(p.x, p.z, 450), x: p.x, z: p.z, t: now };
    return near.list;
  }
  /** The first hit, or with buildingFirst the first hit on a building (looking past cars, signs, posts). */
  function firstHit(origin, dir, far = 300, { buildingFirst = false } = {}) {
    const list = far <= 400 ? nearCamera() : null;
    // Most views meet a building within 90 m: look there first, then the whole distance.
    for (const reach of far > 90 ? [90, far] : [far]) {
      const hits = hitsAlong(origin, dir, reach, list);
      if (!buildingFirst) { if (hits.length || reach === far) return hits[0] ?? null; continue; }
      for (const h of hits.slice(0, 16)) if (describe(h).kind !== 'none') return h;
      if (reach === far) return hits[0] ?? null;
    }
    return null;
  }

  return {
    footprintsNear, footprintAt, frontage, describe, firstHit, hitsAlong, sceneRay,
    /** The thing at a screen point (normalised -1..1; default the centre). */
    at(nx = 0, ny = 0) {
      ndc.set(nx, ny);
      ray.setFromCamera(ndc, camera);
      const hit = firstHit(ray.ray.origin.clone(), ray.ray.direction.clone(), 400, { buildingFirst: true });
      return hit ? { ...describe(hit), hit } : null;
    },
    /** Centre and size of what a hit belongs to, for the orbit view. */
    bounds(info) {
      if (info?.footprint) {
        const f = footprints.find((x) => x.b.id === info.footprint.id);
        if (f) return { x: f.cx, y: (f.b.baseY + f.b.topY) / 2, z: f.cz, r: Math.max(12, Math.hypot(f.maxX - f.minX, f.maxZ - f.minZ) / 2), top: f.b.topY };
      }
      if (info?.hit) {
        box.setFromObject(info.hit.object);
        const c = box.getCenter(new T.Vector3()), s = box.getSize(new T.Vector3());
        if (Number.isFinite(c.x) && s.length() < 600) return { x: c.x, y: c.y, z: c.z, r: Math.max(12, Math.hypot(s.x, s.z) / 2), top: box.max.y };
        return { x: info.hit.point.x, y: info.hit.point.y, z: info.hit.point.z, r: 20, top: info.hit.point.y + 10 };
      }
      return null;
    },
    count: footprints.length,
  };
}

function findAncestor(o, test) { for (let p = o; p; p = p.parent) if (test(p)) return p; return null; }
export function area(poly) { let a = 0; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) a += (poly[j][0] + poly[i][0]) * (poly[j][1] - poly[i][1]); return a / 2; }
export function inside(poly, x, z) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i], [xj, zj] = poly[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}
export function segDistance(x, z, ax, az, bx, bz) {
  const l2 = (bx - ax) ** 2 + (bz - az) ** 2, t = l2 ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / l2)) : 0;
  return Math.hypot(ax + (bx - ax) * t - x, az + (bz - az) * t - z);
}
function edgeDistance(poly, x, z) {
  let d = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) d = Math.min(d, segDistance(x, z, poly[j][0], poly[j][1], poly[i][0], poly[i][1]));
  return d;
}
