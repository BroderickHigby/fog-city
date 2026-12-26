// The Great Highway's median drawn (plan: great-highway-median.mjs). Built when the camera first comes near
// the beach (main.js, startQueue.later), in blocks of about 250 m so the ones out of view cost nothing.
import * as T from 'three';
import { Builder, rgb } from '../marina-landmarks/geometry.js';
import { createShrubKit } from '../landscape/shrub-kit.js';
import { roadGround } from '../crossings/streets.mjs';
import { wearPaint } from '../city-surfaces/road-paint.js';
import { HIGHWAY_MEDIAN as M, edgeLines, medianIslands, medianPlants } from './great-highway-median.mjs';

const CHUNK = 50; // cross sections in one mesh
const PAINT = { white: new T.Color('#eceada'), yellow: new T.Color('#e9b649') };
const STONE = rgb('#b4aea1'), FACE = rgb('#8f8a80'), SAND = [rgb('#b9a57f'), rgb('#b09b74'), rgb('#c0ad88')];

function* islandMeshes(islands, ground, material, shadows) {
  for (const { sections } of islands) for (let from = 0; from < sections.length - 1; from += CHUNK) {
    const part = sections.slice(from, from + CHUNK + 1), b = new Builder(), up = [0, 1, 0];
    if (part.length < 2) continue;
    // Height over the road at the section's own middle: the road is level across there.
    const P = (s, across, lift) => { const x = s.x + s.nx * across, z = s.z + s.nz * across; return [x, ground(x, z) + M.roadLift + lift, z]; };
    for (let i = 1; i < part.length; i++) {
      const p = part[i - 1], q = part[i], k = M.curb, sand = SAND[(from + i) * 7 % 3];
      for (const side of [-1, 1]) {
        const po = side * p.half, qo = side * q.half, pi = side * (p.half - M.band), qi = side * (q.half - M.band);
        b.quadFacing(P(p, po, -.08), P(q, qo, -.08), P(q, qo, k), P(p, po, k), FACE, [p.nx * side, 0, p.nz * side]);
        b.quadFacing(P(p, po, k), P(q, qo, k), P(q, qi, k), P(p, pi, k), STONE, up);
        // The sand is heaped a little to the middle.
        b.quadFacing(P(p, pi, k - .02), P(q, qi, k - .02), P(q, 0, k + .09), P(p, 0, k + .09), sand, up);
      }
    }
    for (const [s, dir] of [[part[0], -1], [part.at(-1), 1]]) {
      if (s !== sections[0] && s !== sections.at(-1)) continue;
      const along = [-s.nz * dir * -1, 0, s.nx * dir * -1];
      b.quadFacing(P(s, -s.half, -.08), P(s, s.half, -.08), P(s, s.half, M.curb), P(s, -s.half, M.curb), FACE, along);
    }
    const mesh = new T.Mesh(b.geometry(), material);
    mesh.name = 'Great Highway median'; mesh.receiveShadow = true; mesh.castShadow = shadows;
    yield mesh;
  }
}

function* lineMeshes(ground, material) {
  for (const { color, points } of edgeLines()) for (let from = 0; from < points.length - 1; from += CHUNK / 2) {
    const part = points.slice(from, from + CHUNK / 2 + 1), xyz = [], colors = [], uv = [], half = [], index = [], c = PAINT[color], h = .06;
    for (let i = 1; i < part.length; i++) {
      const [ax, az] = part[i - 1], [bx, bz] = part[i], l = Math.hypot(bx - ax, bz - az), nx = -(bz - az) / l * h, nz = (bx - ax) / l * h, first = xyz.length / 3;
      for (const [x, z, side, s] of [[ax, az, -1, 0], [ax, az, 1, 0], [bx, bz, 1, l], [bx, bz, -1, l]]) {
        const px = x + nx * side, pz = z + nz * side;
        xyz.push(px, ground(px, pz) + .276, pz); colors.push(c.r, c.g, c.b);
        uv.push(side * h, s - l / 2); half.push(h, 50); // (one long line: only its sides wear as edges)
      }
      index.push(first, first + 1, first + 2, first, first + 2, first + 3);
    }
    if (!index.length) continue;
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(xyz, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    g.setAttribute('paintHalf', new T.Float32BufferAttribute(half, 2));
    g.setIndex(index); g.computeVertexNormals();
    const mesh = new T.Mesh(g, material);
    mesh.name = 'Great Highway edge line'; mesh.receiveShadow = true;
    yield mesh;
  }
}

/** In steps, for the start queue: a step per mesh. */
export function* greatHighwaySteps(scene, world, { quality = 'high' } = {}) {
  const low = quality === 'low', ground = (x, z) => roadGround(world, x, z), islands = medianIslands();
  const root = new T.Group(); root.name = 'Great Highway median'; root.visible = false; scene.add(root);
  const stone = new T.MeshStandardMaterial({ name: 'great-highway:median', vertexColors: true, roughness: .94, metalness: 0 });
  // The same lit, worn paint as the city's lane lines (markings.js).
  const paint = wearPaint(new T.MeshStandardMaterial({ name: 'fc:lane-paint', vertexColors: true, side: T.DoubleSide, transparent: true, opacity: .92,
    roughness: .7, metalness: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }), { centred: true, wear: .2, spread: .22 });
  let meshes = 0;
  for (const mesh of islandMeshes(islands, ground, stone, false)) { root.add(mesh); meshes++; yield; }
  for (const mesh of lineMeshes(ground, paint)) { root.add(mesh); meshes++; yield; }
  const shrubs = createShrubKit(low ? { near: 10, mid: 30, far: 90 } : { near: 16, mid: 50, far: 190 }), plants = medianPlants(islands);
  for (const p of plants) shrubs.add(p.kind, p.x, ground(p.x, p.z) + M.roadLift + M.curb, p.z, p.turn, p.scale);
  root.add(shrubs.root);
  const all = islands.flatMap((i) => i.sections), box = { x0: Math.min(...all.map((s) => s.x)) - 900, x1: Math.max(...all.map((s) => s.x)) + 900, z0: Math.min(...all.map((s) => s.z)) - 900, z1: Math.max(...all.map((s) => s.z)) + 900 };
  return {
    update({ x, z }) {
      root.visible = x > box.x0 && x < box.x1 && z > box.z0 && z < box.z1;
      if (root.visible) shrubs.update(x, z);
    },
    info: () => ({ meshes, islands: islands.length, plants: plants.length, shown: root.visible }),
  };
}
