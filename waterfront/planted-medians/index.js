// Draws the green middle strips (plan.mjs) on the stone of the streamed curbs: the grass of Dolores Street, and bark
// with ivy and low plants on the others. The palms are rows of the street tree table (world.mjs). The beds near the
// viewer share one mesh for each ground and one for the plants, so there are three draws at most.
import * as T from 'three';
import { CURB_BASE_LIFT, CURB_HEIGHT } from '../curbs.mjs';
import { createPlanMaterial } from '../city-parks/ground.js';
import { bushGeometry, bushMaterial } from '../landscape/bush.js';
import { GREENS } from '../golden-gate-park/undergrowth.mjs';
import { FLOWERS, bedPlants, medianBeds } from './plan.mjs';

export const REACH_M = 420, PLANTS_M = 150, MOVED_M = 12;
const PLANT_ROOM = 900, ACROSS = [-1, -0.5, 0, 0.5, 1], CROWN = [0.012, 0.05, 0.065, 0.05, 0.012], ENDS = [0.35, 0.8, 0.96];

/** Positions and triangles of beds, ground(x, z) being the bare terrain. */
export function bedSurface(beds, ground) {
  const xyz = [], index = [];
  for (const { rows } of beds) rows.forEach((r, i) => {
    const half = r.half * (ENDS[Math.min(i, rows.length - 1 - i)] ?? 1), first = xyz.length / 3;
    ACROSS.forEach((u, k) => { const x = r.x + r.nx * half * u, z = r.z + r.nz * half * u; xyz.push(x, ground(x, z) + CURB_BASE_LIFT + CURB_HEIGHT + CROWN[k], z); });
    // (nx, nz) may point to either side of the way the rows run: wind the faces up.
    if (i && !r.bare && !rows[i - 1].bare) { const n = ACROSS.length, p = rows[i - 1], up = (r.x - p.x) * r.nz - (r.z - p.z) * r.nx < 0; for (let k = 0; k < n - 1; k++) { const a = first - n + k, b = a + 1, c = first + k, d = c + 1; index.push(...(up ? [a, c, b, b, c, d] : [a, b, c, b, d, c])); } }
  });
  return { xyz, index };
}
/** One pixel of a park plan (city-parks/ground.js): all lawn, or all planted bed. */
function plain(lawn) {
  const t = new T.DataTexture(new Uint8Array(lawn ? [0, 0, 92, 255] : [0, 255, 0, 255]), 1, 1);
  t.name = 'planted-median ' + (lawn ? 'lawn' : 'bed'); t.needsUpdate = true;
  return t;
}

export function createPlantedMedians(scene, roads, ground, { renderer, low = false, bare = () => false, material = (lawn) => createPlanMaterial(plain(lawn), { x0: 0, z0: 0, x1: 1, z1: 1 }, renderer) } = {}) {
  const beds = medianBeds(roads).map((bed) => ({ ...bed, x: bed.rows[bed.rows.length >> 1].x, z: bed.rows[bed.rows.length >> 1].z, reach: (bed.rows.at(-1).s - bed.rows[0].s) / 2 }));
  const root = new T.Group();
  root.name = 'Planted medians'; scene.add(root);
  let grounds = null, plants = null, shown = '', lastX = Infinity, lastZ = Infinity;
  const m = new T.Matrix4(), q = new T.Quaternion(), p = new T.Vector3(), s = new T.Vector3(), c = new T.Color(), up = new T.Vector3(0, 1, 0);
  function build() {
    grounds = [true, false].map((lawn) => {
      const mesh = new T.Mesh(new T.BufferGeometry(), material(lawn));
      mesh.name = 'planted median ' + (lawn ? 'lawn' : 'bed'); mesh.receiveShadow = true; mesh.visible = false; root.add(mesh);
      return { lawn, mesh };
    });
    plants = new T.InstancedMesh(bushGeometry(low ? 40 : 70, true), bushMaterial(PLANTS_M, { gone: true }), PLANT_ROOM);
    plants.instanceColor = new T.InstancedBufferAttribute(new Float32Array(PLANT_ROOM * 3), 3);
    plants.name = 'planted median plants'; plants.count = 0; plants.receiveShadow = true; root.add(plants);
  }
  let found = 0;
  /** Rows where the streamed curbs have no stone after all (a junction patch, a turn pocket) carry nothing. */
  function checked(near, viewer) {
    for (const bed of near) if (Math.hypot(bed.x - viewer.x, bed.z - viewer.z) - bed.reach < 150) {
      let news = false;
      for (const r of bed.rows) if (!r.bare && [-1, 1].some((u) => bare(r.x + r.nx * r.half * u, r.z + r.nz * r.half * u))) { r.bare = news = true; found++; }
      if (news) bed.plants = null;
    }
    return found;
  }
  return {
    root, beds,
    update(viewer) {
      if (Math.hypot(viewer.x - lastX, viewer.z - lastZ) < MOVED_M) return;
      lastX = viewer.x; lastZ = viewer.z;
      const near = beds.filter((b) => Math.hypot(b.x - viewer.x, b.z - viewer.z) - b.reach < REACH_M), seen = checked(near, viewer), key = near.map((b) => b.id).join() + '|' + seen;
      root.visible = near.length > 0;
      if (!near.length) return;
      if (!grounds) build();
      if (key !== shown) {
        shown = key;
        for (const { lawn, mesh } of grounds) {
          const { xyz, index } = bedSurface(near.filter((b) => b.lawn === lawn), ground);
          mesh.geometry.dispose(); mesh.visible = index.length > 0;
          mesh.geometry = new T.BufferGeometry();
          if (!index.length) continue;
          mesh.geometry.setAttribute('position', new T.Float32BufferAttribute(xyz, 3)); mesh.geometry.setIndex(index);
          mesh.geometry.computeVertexNormals(); mesh.geometry.computeBoundingSphere();
        }
      }
      let n = 0;
      for (const bed of near) {
        if (bed.lawn || Math.hypot(bed.x - viewer.x, bed.z - viewer.z) - bed.reach > PLANTS_M) continue;
        for (const [x, z, height, wide, turn, green, light] of bed.plants ??= bedPlants(bed)) {
          if (n >= PLANT_ROOM || Math.hypot(x - viewer.x, z - viewer.z) > PLANTS_M) continue;
          const g = GREENS[green] ?? FLOWERS[green - GREENS.length], w = wide / 1.3;
          plants.setMatrixAt(n, m.compose(p.set(x, ground(x, z) + CURB_BASE_LIFT + CURB_HEIGHT, z), q.setFromAxisAngle(up, turn), s.set(w, height, w)));
          plants.setColorAt(n++, c.setRGB(g[0] * light, g[1] * light, g[2] * light));
        }
      }
      plants.count = n; plants.visible = n > 0; plants.instanceMatrix.needsUpdate = true; plants.instanceColor.needsUpdate = true;
      if (n) plants.computeBoundingSphere();
    },
    info: () => ({ beds: beds.length, shown: shown ? shown.split('|')[0].split(',').length : 0, plants: plants?.count ?? 0 }),
  };
}
