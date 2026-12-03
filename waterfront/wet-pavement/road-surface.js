// Height of the drawn road ribbons at a point: the mirror plane must sit on the surface the player
// sees, which the tile pipeline lifts above the terrain (about 15 cm on the Embarcadero) and the
// city conforms to the route. Each road mesh near a query gets a 2D grid of its world-space
// triangles once (tile geometry is static after the city conforms it), built at most one per frame.
const CELL_M = 4;
const MAX_MESH_TRIANGLES = 120000;

function buildIndex(mesh) {
  const geo = mesh.geometry, pos = geo.attributes.position, index = geo.index;
  const count = index ? index.count : pos?.count ?? 0;
  if (!pos || count < 3 || count / 3 > MAX_MESH_TRIANGLES) return null;
  mesh.updateWorldMatrix(true, false);
  const m = mesh.matrixWorld.elements, n = pos.count;
  const world = new Float32Array(n * 3);
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < n; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const wx = m[0] * x + m[4] * y + m[8] * z + m[12], wz = m[2] * x + m[6] * y + m[10] * z + m[14];
    world[i * 3] = wx; world[i * 3 + 1] = m[1] * x + m[5] * y + m[9] * z + m[13]; world[i * 3 + 2] = wz;
    if (wx < minX) minX = wx; if (wx > maxX) maxX = wx; if (wz < minZ) minZ = wz; if (wz > maxZ) maxZ = wz;
  }
  const tri = index ? Uint32Array.from(index.array.subarray(0, count)) : Uint32Array.from({ length: count }, (_, i) => i);
  const nx = Math.floor((maxX - minX) / CELL_M) + 1, nz = Math.floor((maxZ - minZ) / CELL_M) + 1;
  if (nx * nz > 4e6) return null;
  // Each triangle's cell range once, then two passes: counts, and a flat list per cell (CSR).
  const tris = Math.floor(count / 3), box = new Int32Array(tris * 4), start = new Uint32Array(nx * nz + 1);
  for (let k = 0, t = 0; k < tris; k++, t += 3) {
    const a = tri[t] * 3, b = tri[t + 1] * 3, c = tri[t + 2] * 3;
    const i0 = Math.floor((Math.min(world[a], world[b], world[c]) - minX) / CELL_M), i1 = Math.floor((Math.max(world[a], world[b], world[c]) - minX) / CELL_M);
    const j0 = Math.floor((Math.min(world[a + 2], world[b + 2], world[c + 2]) - minZ) / CELL_M), j1 = Math.floor((Math.max(world[a + 2], world[b + 2], world[c + 2]) - minZ) / CELL_M);
    box[k * 4] = i0; box[k * 4 + 1] = i1; box[k * 4 + 2] = j0; box[k * 4 + 3] = j1;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) start[j * nx + i + 1]++;
  }
  for (let k = 0; k < nx * nz; k++) start[k + 1] += start[k];
  const fill = start.slice(0, nx * nz), list = new Uint32Array(start[nx * nz]);
  for (let k = 0; k < tris; k++) {
    for (let j = box[k * 4 + 2]; j <= box[k * 4 + 3]; j++) for (let i = box[k * 4]; i <= box[k * 4 + 1]; i++) list[fill[j * nx + i]++] = k * 3;
  }
  return { world, tri, start, list, nx, nz, minX, minZ, maxX, maxZ, colors: geo.attributes.color };
}

/** The y of the triangle under (x, z) in one index, or NaN. The highest wins where ribbons overlap. */
function heightIn(ix, x, z, color, contactY) {
  if (x < ix.minX || x > ix.maxX || z < ix.minZ || z > ix.maxZ) return NaN;
  const cell = Math.floor((z - ix.minZ) / CELL_M) * ix.nx + Math.floor((x - ix.minX) / CELL_M);
  const w = ix.world;
  let best = NaN;
  for (let k = ix.start[cell]; k < ix.start[cell + 1]; k++) {
    const t = ix.list[k];
    const a = ix.tri[t] * 3, b = ix.tri[t + 1] * 3, c = ix.tri[t + 2] * 3;
    const ax = w[a], az = w[a + 2], bx = w[b], bz = w[b + 2], cx = w[c], cz = w[c + 2];
    const det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(det) < 1e-9) continue;
    const l1 = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / det;
    const l2 = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / det;
    const l3 = 1 - l1 - l2;
    if (l1 < -1e-6 || l2 < -1e-6 || l3 < -1e-6) continue;
    const y = l1 * w[a + 1] + l2 * w[b + 1] + l3 * w[c + 1];
    // Wheel height follows the chassis datum, including the road ribbon's small lift.
    // A road deck on a different storey cannot spray a tyre on this one.
    if (contactY !== undefined && Math.abs(contactY - y) > 0.65) continue;
    if (Number.isFinite(best) && y <= best) continue;
    best = y;
    if (color) {
      const attr = ix.colors;
      if (attr) {
        color.setRGB(
          l1 * attr.getX(a / 3) + l2 * attr.getX(b / 3) + l3 * attr.getX(c / 3),
          l1 * attr.getY(a / 3) + l2 * attr.getY(b / 3) + l3 * attr.getY(c / 3),
          l1 * attr.getZ(a / 3) + l2 * attr.getZ(b / 3) + l3 * attr.getZ(c / 3),
        );
      } else color.setRGB(1, 1, 1);
    }
  }
  return best;
}

/**
 * Track the meshes drawn with `materials` under `scene`. Returns {height(x, z), refresh(),
 * stats}: height is NaN off every indexed ribbon (the caller falls back to terrain).
 */
export function roadSurface(scene, materials) {
  const wanted = new Set(materials);
  const indexes = new WeakMap(), boxes = new WeakMap();
  let meshes = [];
  const stats = { meshes: 0, indexed: 0, builds: 0, buildMs: 0 };
  let built = false;
  let sampleColor;
  return {
    stats,
    /** Re-collect the road meshes (tiles stream in and out). */
    refresh() {
      meshes = [];
      scene.traverse((o) => { if (o.isMesh && wanted.has(o.material)) meshes.push(o); });
      stats.meshes = meshes.length;
    },
    /** Allow one more index build (call once per frame). */
    tick() { built = false; },
    height(x, z, color, contactY) {
      let best = NaN;
      for (const mesh of meshes) {
        if (!mesh.parent || (color && (!mesh.visible || !mesh.material.visible))) continue;
        let ix = indexes.get(mesh);
        if (ix === undefined) {
          let b = boxes.get(mesh);
          if (!b) {
            if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
            mesh.updateWorldMatrix(true, false);
            boxes.set(mesh, b = mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld));
          }
          if (x < b.min.x || x > b.max.x || z < b.min.z || z > b.max.z || built) continue;
          built = true;
          const t0 = performance.now();
          ix = buildIndex(mesh);
          indexes.set(mesh, ix);
          stats.builds++; stats.buildMs += performance.now() - t0;
          if (ix) stats.indexed++;
        }
        if (!ix) continue;
        if (color && !sampleColor) sampleColor = color.clone();
        const y = heightIn(ix, x, z, color && sampleColor, contactY);
        if (Number.isFinite(y) && (Number.isNaN(best) || y > best)) {
          best = y;
          if (color) color.copy(sampleColor);
        }
      }
      return best;
    },
  };
}
