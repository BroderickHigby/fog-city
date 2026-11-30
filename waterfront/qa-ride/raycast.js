// Fast rays into the drawn city for the QA ride's building panel and the agent's checks.
// three.js tests every triangle of a mesh a ray's bounding sphere meets; a streamed city tile is
// one mesh of 100k+ triangles, so that costs tens of milliseconds a ray. Here a big mesh gets
// a grid of its triangles (built once per geometry, in its own space) and a ray tests only the
// cells it crosses. Rays are two-sided. Skipped: hidden objects, the far skyline (masked under
// the near tiles but still in the scene), skinned figures, sprites, lines and points, and
// whatever `skip` names (trees, vehicles, people: the panel wants the building behind them).
import * as T from 'three';

const CELL = 8, BIG = 1500;
const grids = new WeakMap();
const inv = new T.Matrix4(), local = new T.Ray(), hitP = new T.Vector3(), sphere = new T.Sphere();
const a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3();
const caster = new T.Raycaster();

export const FAR_LAYER = /^far(:|$)/;

function visibleChain(o) { for (let p = o; p; p = p.parent) if (p.visible === false) return false; return true; }
function materialShown(m) { return m && m.visible !== false && m.colorWrite !== false && !(m.transparent && m.opacity < 0.05); }

function gridFor(geometry) {
  let g = grids.get(geometry);
  // Hidden building ranges only make triangles degenerate (cast() skips them): the grid stays valid.
  if (g && g.version === (geometry.index?.count ?? 0) + ':' + geometry.attributes.position.count) return g;
  const pos = geometry.attributes.position, index = geometry.index;
  const count = index ? index.count : pos.count;
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const bb = geometry.boundingBox, x0 = bb.min.x, z0 = bb.min.z;
  const nx = Math.max(1, Math.ceil((bb.max.x - x0) / CELL)), nz = Math.max(1, Math.ceil((bb.max.z - z0) / CELL));
  const lists = new Map(), large = [];
  const at = (i) => (index ? index.getX(i) : i);
  for (let t = 0; t < count; t += 3) {
    const i0 = at(t), i1 = at(t + 1), i2 = at(t + 2);
    const xa = pos.getX(i0), xb = pos.getX(i1), xc = pos.getX(i2), za = pos.getZ(i0), zb = pos.getZ(i1), zc = pos.getZ(i2);
    const cx0 = Math.max(0, Math.floor((Math.min(xa, xb, xc) - x0) / CELL)), cx1 = Math.min(nx - 1, Math.floor((Math.max(xa, xb, xc) - x0) / CELL));
    const cz0 = Math.max(0, Math.floor((Math.min(za, zb, zc) - z0) / CELL)), cz1 = Math.min(nz - 1, Math.floor((Math.max(za, zb, zc) - z0) / CELL));
    // A triangle over many cells (a ground sheet, a sky dome) is tested by every ray instead.
    if ((cx1 - cx0 + 1) * (cz1 - cz0 + 1) > 400) { large.push(t); continue; }
    for (let gx = cx0; gx <= cx1; gx++) for (let gz = cz0; gz <= cz1; gz++) {
      const k = gx * nz + gz; let l = lists.get(k); if (!l) lists.set(k, (l = [])); l.push(t);
    }
  }
  g = { x0, z0, nx, nz, lists, large, version: (index?.count ?? 0) + ':' + pos.count };
  grids.set(geometry, g);
  return g;
}

/** Cells a local-space ray crosses (xz), sampled at a third of a cell. */
function cellsAlong(g, ray, far) {
  const out = new Set(), o = ray.origin, d = ray.direction;
  const flat = Math.hypot(d.x, d.z), len = flat < 1e-6 ? 0 : far * flat;
  const steps = Math.max(1, Math.ceil(len / (CELL / 3)));
  for (let i = 0; i <= steps; i++) {
    const t = (far * i) / steps, x = o.x + d.x * t, z = o.z + d.z * t;
    const gx = Math.floor((x - g.x0) / CELL), gz = Math.floor((z - g.z0) / CELL);
    if (gx < 0 || gz < 0 || gx >= g.nx || gz >= g.nz) continue;
    out.add(gx * g.nz + gz);
    if (flat < 1e-6) break;
  }
  return out;
}

export function createSceneRay(scene, { skip = null } = {}) {
  const skipped = (o) => {
    if (o.isSkinnedMesh || o.isSprite || o.isLine || o.isPoints) return true;
    if (o.name && FAR_LAYER.test(o.name)) return true;
    return Boolean(skip && o.name && skip.test(o.name));
  };
  /** Drawn meshes whose world bounding sphere passes `keep` (sphere -> bool). */
  function collect(keep) {
    const out = [];
    const walk = (o) => {
      if (!o.visible || skipped(o)) return;
      if (o.isMesh && o.geometry?.attributes?.position) {
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        if (mats.some(materialShown)) {
          if (o.isInstancedMesh) { if (!o.boundingSphere) o.computeBoundingSphere(); sphere.copy(o.boundingSphere).applyMatrix4(o.matrixWorld); }
          else { if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere(); sphere.copy(o.geometry.boundingSphere).applyMatrix4(o.matrixWorld); }
          if (keep(sphere)) out.push(o);
        }
      }
      for (const ch of o.children) walk(ch);
    };
    for (const ch of scene.children) walk(ch);
    return out;
  }
  /** Meshes near (x, z) within r metres (a vertical cylinder). */
  const near = (x, z, r) => collect((s) => Math.hypot(s.center.x - x, s.center.z - z) - s.radius < r);
  /** Meshes a ray may meet. */
  const along = (ray, far) => collect((s) => { const d = ray.distanceToPoint(s.center); return d <= s.radius && ray.origin.distanceTo(s.center) - s.radius <= far; });

  /** Every hit along a world ray through `meshes`, nearest first. */
  function cast(meshes, origin, dir, far) {
    const hits = [], ray = new T.Ray(origin.clone(), dir.clone().normalize());
    for (const m of meshes) {
      const geo = m.geometry, tris = (geo.index ? geo.index.count : geo.attributes.position.count) / 3;
      if (m.isInstancedMesh || tris < BIG) {
        caster.set(ray.origin, ray.direction); caster.far = far;
        const before = hits.length;
        try { m.raycast(caster, hits); } catch { hits.length = before; }
        for (let i = before; i < hits.length; i++) hits[i].normal = hits[i].face ? hits[i].face.normal.clone().transformDirection(m.matrixWorld) : null;
        continue;
      }
      sphere.copy(geo.boundingSphere).applyMatrix4(m.matrixWorld);
      if (ray.distanceToPoint(sphere.center) > sphere.radius) continue;
      inv.copy(m.matrixWorld).invert();
      local.copy(ray).applyMatrix4(inv);
      const scale = m.matrixWorld.getMaxScaleOnAxis(), localFar = far / (scale || 1);
      const g = gridFor(geo), pos = geo.attributes.position, index = geo.index;
      const mats = Array.isArray(m.material) ? m.material : null;
      const seen = new Set();
      for (const list of [g.large, ...[...cellsAlong(g, local, localFar)].map((k) => g.lists.get(k) ?? [])]) {
        for (const t of list) {
          if (seen.has(t)) continue; seen.add(t);
          const i0 = index ? index.getX(t) : t, i1 = index ? index.getX(t + 1) : t + 1, i2 = index ? index.getX(t + 2) : t + 2;
          if (i0 === i1 && i1 === i2) continue; // a hidden building range
          a.fromBufferAttribute(pos, i0); b.fromBufferAttribute(pos, i1); c.fromBufferAttribute(pos, i2);
          if (!local.intersectTriangle(a, b, c, false, hitP)) continue;
          let materialIndex = 0;
          if (mats) { const grp = geo.groups.find((gr) => t >= gr.start && t < gr.start + gr.count); materialIndex = grp?.materialIndex ?? 0; if (!materialShown(mats[materialIndex])) continue; }
          const point = hitP.clone().applyMatrix4(m.matrixWorld), distance = point.distanceTo(ray.origin);
          if (distance > far) continue;
          const normal = c.clone().sub(b).cross(a.clone().sub(b)).normalize().transformDirection(m.matrixWorld);
          hits.push({ distance, point, object: m, faceIndex: t / 3, face: { materialIndex }, normal });
        }
      }
    }
    return hits.filter((h) => h.distance <= far && visibleChain(h.object)).sort((x, y) => x.distance - y.distance);
  }
  return { collect, near, along, cast };
}
