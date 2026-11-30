// Race Dax, milestone M3: the pickups drawn on the course (race plan 2.5). One InstancedMesh per
// type (two draws): a boost cell is a cyan crystal over a ring on the road, a gold cell an upright
// gold hex coin over a wider ring. Both glow (emissive), so they read by day, at night and in fog,
// and at race speed from 100 m. A collected cell flies up, swells and is gone in 0.3 s (no sound),
// and comes back with a short pop when it respawns.
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { cullStaticInstances, passCullFor } from '../../src/render/pass-cull.ts';
import { PICKUPS } from './pickups.mjs';

const HOVER = 1.4; // m over the road
const FLY = .3; // s of the collect effect
const POP = .25; // s of the respawn pop

function ringGeometry(inner, outer) {
  const g = new T.RingGeometry(inner, outer, 40, 1);
  g.rotateX(-Math.PI / 2);
  g.translate(0, -HOVER + .14, 0);
  return g;
}
function boostGeometry() {
  // A tall crystal: an octahedron stretched upright, with a ring on the road under it.
  const crystal = new T.OctahedronGeometry(.62, 0);
  crystal.scale(.85, 1.55, .85);
  return mergeGeometries([crystal.toNonIndexed(), ringGeometry(1.15, 1.6).toNonIndexed()]);
}
function goldGeometry() {
  // An upright hex coin with a rim, and a wider ring.
  const coin = new T.CylinderGeometry(.9, .9, .24, 6, 1);
  coin.rotateX(Math.PI / 2);
  const rim = new T.TorusGeometry(1.0, .09, 6, 6);
  rim.rotateZ(Math.PI / 6);
  return mergeGeometries([coin.toNonIndexed(), rim.toNonIndexed(), ringGeometry(1.45, 1.95).toNonIndexed()]);
}
function material(hex, glow) {
  // (not tone mapped: the colour stays saturated and bright in the sun, at night and in fog)
  return new T.MeshStandardMaterial({ color: hex, emissive: hex, emissiveIntensity: glow, roughness: .35, metalness: .15, side: T.DoubleSide, toneMapped: false });
}

/** cells: from layoutPickups; ground(x, z). */
export function createPickupsView(scene, cells, ground) {
  const group = new T.Group();
  group.name = 'race:pickups';
  group.visible = false;
  scene.add(group);
  const kinds = {
    boost: { geometry: boostGeometry(), material: material(PICKUPS.types.boost.colour, 1.25) },
    gold: { geometry: goldGeometry(), material: material(PICKUPS.types.gold.colour, 1.1) },
  };
  const registry = scene?.isScene ? passCullFor(scene) : null;
  const meshes = {};
  for (const [type, k] of Object.entries(kinds)) {
    const list = cells.filter((c) => c.type === type);
    const mesh = new T.InstancedMesh(k.geometry, k.material, Math.max(1, list.length));
    mesh.name = 'race:pickups:' + type;
    mesh.count = list.length;
    mesh.castShadow = false; mesh.receiveShadow = false;
    meshes[type] = { mesh, list, base: list.map((c) => new T.Vector3(c.x, ground(c.x, c.z) + HOVER, c.z)) };
    group.add(mesh);
  }
  const m = new T.Matrix4(), q = new T.Quaternion(), p = new T.Vector3(), sc = new T.Vector3(), up = new T.Vector3(0, 1, 0);
  const zero = new T.Matrix4().makeScale(0, 0, 0);
  let culled = false;
  const gone = new Map(); // cell id -> seconds since it was collected
  const back = new Map(); // cell id -> seconds since it came back
  let seconds = 0;
  function place(entry, i, cell, show, spin, lift = 0, scale = 1) {
    if (!show) { entry.mesh.setMatrixAt(i, zero); return; }
    const b = entry.base[i];
    q.setFromAxisAngle(up, spin);
    p.set(b.x, b.y + lift, b.z);
    sc.setScalar(scale);
    entry.mesh.setMatrixAt(i, m.compose(p, q, sc));
  }
  return {
    group,
    /** Per drawn frame. `visible`: a race is on; `ready(id)`: the cell is there. */
    update(dt, visible, ready) {
      group.visible = visible;
      if (!visible) return;
      seconds += dt;
      for (const [type, entry] of Object.entries(meshes)) {
        const spinRate = type === 'gold' ? 2.2 : 1.6;
        entry.list.forEach((cell, i) => {
          const there = ready(cell.id);
          const spin = seconds * spinRate + cell.id * .7;
          if (!there) {
            const t = gone.has(cell.id) ? gone.get(cell.id) + dt : FLY;
            gone.set(cell.id, t);
            back.delete(cell.id);
            if (t < FLY) { const f = t / FLY; place(entry, i, cell, true, spin * 3, f * 2.2, 1 + 1.4 * f - 1.3 * f * f * f); }
            else place(entry, i, cell, false);
            return;
          }
          let scale = 1;
          if (gone.has(cell.id)) { gone.delete(cell.id); back.set(cell.id, 0); }
          if (back.has(cell.id)) {
            const t = back.get(cell.id) + dt;
            if (t >= POP) back.delete(cell.id); else back.set(cell.id, t);
            const f = Math.min(1, t / POP);
            scale = f < .7 ? f / .7 * 1.15 : 1.15 - .15 * (f - .7) / .3;
          }
          place(entry, i, cell, true, spin, Math.sin(seconds * 2.4 + cell.id) * .08, scale);
        });
        if (!culled) entry.mesh.instanceMatrix.needsUpdate = true;
      }
      if (!culled && registry) {
        // (the pass culling takes the meshes once their first matrices are in)
        for (const entry of Object.values(meshes)) cullStaticInstances(entry.mesh, registry);
        culled = true;
      }
    },
    /** A cell was just collected: the fly-up starts now. */
    collected(id) { gone.set(id, 0); },
    info: () => ({ visible: group.visible, boost: meshes.boost.list.length, gold: meshes.gold.list.length }),
  };
}
