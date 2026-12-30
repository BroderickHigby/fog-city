// The Hyde Street Pier fleet in the scene: one LOD per ship (near: hull detail, deck fittings,
// furled sails and all standing rigging; far: hull, houses, masts and yards for the air view).
import * as T from 'three';
import {Builder} from '../marina-landmarks/geometry.js';
import {BERTHS} from './berths.mjs';
import {SHIPS} from './fleet.mjs';
import {Labels} from './labels.js';
import {runSteps} from '../air-perf/steps.mjs';

export const FAR_M = 480;
/** Ratlines are drawn only this close: farther, 1 px lines merge into dark shapes on the shrouds. */
export const RATLINE_M = 190;

// Hull names: [ship, along fraction of half length, height above water, label key, width, height].
const NAMES = [
  ['balclutha', .80, 3.6, 'balclutha', 5.2, .65], ['hercules', .74, 2.9, 'hercules', 3.4, .42],
  ['thayer', .78, 1.75, 'thayer', 3.8, .48], ['alma', .55, .55, 'alma', 1.6, .4],
];

function nameBoards(labels, hull, [, f, y, key, w, h]) {
  const L = hull.form.length / 2, along = f * L;
  for (const side of [-1, 1]) {
    const u0 = (along - w / 2) / L, u1 = (along + w / 2) / L;
    const a = hull.at(u0, y, side, 1.012), b = hull.at(u1, y, side, 1.012);
    const c = hull.at(u1, y + h, side, 1.012), d = hull.at(u0, y + h, side, 1.012);
    // Read left-to-right from outside: on starboard the bow is to the right.
    labels.add(side > 0 ? [a, b, c, d] : [b, a, d, c], key);
  }
}

function lineMesh(points, material, name) {
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(points, 3));
  g.computeBoundingSphere();
  const m = new T.LineSegments(g, material); m.name = name; return m;
}

/** Fleet centre: the LOD switches on the distance to it (the fleet spans about 170 m). */
export const FLEET = Object.freeze({x: BERTHS.reduce((a, b) => a + b.x, 0) / BERTHS.length, z: BERTHS.reduce((a, b) => a + b.z, 0) / BERTHS.length});

export const addShips = (scene) => runSteps(shipsSteps(scene));
/** The same in steps (air-perf/steps.mjs), a ship each. */
export function* shipsSteps(scene) {
  const group = new T.Group();
  group.name = 'Hyde Street Pier historic ships';
  const solid = new T.MeshStandardMaterial({vertexColors: true, roughness: .78, metalness: 0});
  const rope = new T.LineBasicMaterial({color: 0x5f5951, transparent: true, opacity: .55});
  const fine = new T.LineBasicMaterial({color: 0x5f5951, transparent: true, opacity: .45});
  const counts = {near: 0, far: 0};
  // Lit glass: dark by day, warm cabin light at night (setNight).
  const glowMat = new T.MeshStandardMaterial({vertexColors: true, roughness: .35, emissive: 0xffc98a, emissiveIntensity: 0});
  const labelMats = [];
  // One LOD for the whole fleet keeps the draw calls to five near (hulls, glass, rigging,
  // ratlines, names) and two far, whatever the number of ships.
  const lod = new T.LOD();
  lod.name = 'Hyde Street Pier fleet';
  lod.position.set(FLEET.x, 0, FLEET.z);
  for (const near of [true, false]) {
    const kit = new Builder(), lines = [], labels = new Labels();
    lines.fine = [];
    if (near) kit.glow = new Builder();
    const layer = new T.Group();
    layer.position.set(-FLEET.x, 0, -FLEET.z);
    for (const berth of BERTHS) {
      const hull = SHIPS[berth.id](kit, lines, near);
      yield;
      if (!near) continue;
      for (const n of NAMES.filter((n) => n[0] === berth.id)) nameBoards(labels, hull, n);
      const L = hull.form.length / 2;
      if (berth.id === 'balclutha') {
        // Name and port on the counter stern, read from the beach side.
        const s = (a, y, x) => hull.p(-L + a, y, x);
        labels.add([s(1.7, 3.6, -2.6), s(1.7, 3.6, 2.6), s(1.7, 4.25, 2.6), s(1.7, 4.25, -2.6)], 'balclutha');
        labels.add([s(1.55, 3.0, -2.2), s(1.55, 3.0, 2.2), s(1.55, 3.48, 2.2), s(1.55, 3.48, -2.2)], 'sanFrancisco');
      }
      if (berth.id === 'eureka') for (const sgn of [-1, 1]) {
        const a = sgn * (L - 9.6) + sgn * .19, y0 = 8.05 + 2.7, y1 = y0 + .6;
        labels.add([hull.p(a, y0, 1.7 * sgn), hull.p(a, y0, -1.7 * sgn), hull.p(a, y1, -1.7 * sgn), hull.p(a, y1, 1.7 * sgn)], 'eureka');
      }
    }
    const mesh = new T.Mesh(kit.geometry(), solid);
    mesh.name = near ? 'Hyde Street Pier fleet: hulls, houses, masts and yards' : 'Hyde Street Pier fleet, far silhouette';
    mesh.castShadow = near; mesh.receiveShadow = near;
    layer.add(mesh);
    counts[near ? 'near' : 'far'] += kit.triangles;
    layer.add(lineMesh(lines, rope, near ? 'Fleet standing rigging' : 'Fleet rigging, far'));
    if (near) {
      const glass = new T.Mesh(kit.glow.geometry(), glowMat); glass.name = 'Fleet cabin glass and portholes';
      layer.add(glass); counts.near += kit.glow.triangles;
      const close = new T.LOD();
      close.position.set(FLEET.x, 0, FLEET.z);
      const rat = lineMesh(lines.fine, fine, 'Fleet ratlines');
      rat.position.set(-FLEET.x, 0, -FLEET.z);
      close.addLevel(rat, 0); close.addLevel(new T.Object3D(), RATLINE_M);
      layer.add(close);
      const m = labels.mesh('Fleet name boards'); labelMats.push(m.material); layer.add(m);
    }
    lod.addLevel(layer, near ? 0 : FAR_M);
    yield;
  }
  group.add(lod);
  scene.add(group);
  function setNight(n) {
    glowMat.emissiveIntensity = 1.6 * n;
    for (const m of labelMats) m.emissiveIntensity = .25 * n;
  }
  return {group, counts, setNight};
}
