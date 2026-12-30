import * as THREE from 'three';
import { Builder, rgb } from '../marina-landmarks/geometry.js';
import { createCaltrainTrains } from './trains.js';
import { GAUGE, PLATFORM_RISE, caltrainBuffers, caltrainPlatforms, caltrainTracks, trackPieces } from './yard.mjs';

// The Caltrain terminal at 4th and King (yard.mjs): ballast beds with concrete sleepers, the
// running rails, low island platforms with yellow edges and canopies over their 4th St ends,
// and the buffer stops. Where a track crosses a street, only its rails show in the asphalt.
const BED = 3.1, SLEEPER = .61, HEAD = 4.4;

/** Road pieces in 20 m cells, for "is this point on a street's carriageway". */
function roadIndex(roads) {
  const cells = new Map(), key = (i, j) => i * 65536 + j;
  for (const e of roads?.edges ?? []) {
    if (e.kind === 'freeway' || e.gradeSeparated || e.pedestrian) continue;
    for (let i = 1; i < e.points.length; i++) {
      const [ax, az] = e.points[i - 1], [bx, bz] = e.points[i], half = (e.widthM ?? 8) / 2;
      for (let x = Math.floor((Math.min(ax, bx) - half) / 20); x <= Math.floor((Math.max(ax, bx) + half) / 20); x++)
        for (let z = Math.floor((Math.min(az, bz) - half) / 20); z <= Math.floor((Math.max(az, bz) + half) / 20); z++) {
          if (!cells.has(key(x, z))) cells.set(key(x, z), []);
          cells.get(key(x, z)).push([ax, az, bx, bz, half]);
        }
    }
  }
  return (x, z, margin = 0) => (cells.get(key(Math.floor(x / 20), Math.floor(z / 20))) ?? []).some(([ax, az, bx, bz, half]) => {
    const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    return Math.hypot(x - ax - t * dx, z - az - t * dz) < half + margin;
  });
}

function sleeperTexture() {
  const W = 32, H = 32, px = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const n = (Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1, grit = Math.abs(n) * 26;
    const tie = y < 12 && x > 2 && x < W - 3, edge = y === 12 || y === 0;
    const v = tie ? 168 - (edge ? 30 : 0) - grit * .3 : 104 + grit - (x < 2 || x > W - 3 ? 14 : 0);
    px.set(tie ? [v, v - 2, v - 6, 255] : [v + 6, v - 2, v - 10, 255], 4 * (y * W + x));
  }
  const tex = new THREE.DataTexture(px, W, H);
  tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.generateMipmaps = true; tex.anisotropy = 8; tex.needsUpdate = true;
  return tex;
}

/** The yard's meshes, on `ground` (the drawn surface: the city's tiles, where they sit above the colliders). */
export function buildCaltrainYard(scene, { ground, roads, shadows = false }) {
  const onRoad = roadIndex(roads);
  const bed = { xyz: [], uv: [] }, steel = new Builder(), stone = new Builder();
  const up = [0, 1, 0];
  const railColor = rgb('#c9c7c2'), railSide = rgb('#6e5a4c');
  for (const track of caltrainTracks) {
    let along = 0;
    for (const [ax, az, bx, bz] of trackPieces(track.points, 4)) {
      const len = Math.hypot(bx - ax, bz - az), nx = -(bz - az) / len, nz = (bx - ax) / len;
      const mx = (ax + bx) / 2, mz = (az + bz) / 2, street = onRoad(mx, mz, 1.5);
      const ya = ground(ax, az), yb = ground(bx, bz);
      if (!street) {
        const p = (x, z, d, y) => [x + nx * d, y + .07, z + nz * d];
        const q = [p(ax, az, -BED / 2, ya), p(ax, az, BED / 2, ya), p(bx, bz, BED / 2, yb), p(bx, bz, -BED / 2, yb)];
        const v0 = along / SLEEPER, v1 = (along + len) / SLEEPER;
        for (const i of [0, 1, 2, 0, 2, 3]) { bed.xyz.push(...q[i]); bed.uv.push(i === 0 || i === 3 ? 0 : 1, i < 2 ? v0 : v1); }
      }
      // The rails: a head on a web, proud of the sleepers (or of the asphalt they are set in).
      const lift = street ? .015 : .26; // (set in a street: flush with the asphalt, head only)
      for (const side of [-GAUGE / 2, GAUGE / 2]) {
        const r = (x, z, d, y, h) => [x + nx * (side + d), y + h, z + nz * (side + d)];
        steel.quadFacing(r(ax, az, -.036, ya, lift), r(ax, az, .036, ya, lift), r(bx, bz, .036, yb, lift), r(bx, bz, -.036, yb, lift), railColor, up);
        if (!street) for (const s of [-1, 1]) steel.quadFacing(r(ax, az, s * .036, ya, lift), r(bx, bz, s * .036, yb, lift), r(bx, bz, s * .036, yb, .09), r(ax, az, s * .036, ya, .09), railSide, [nx * s, 0, nz * s]);
      }
      along += len;
    }
  }

  // The platforms: concrete islands with a yellow tactile strip at each edge, a canopy over the 4th St end.
  const concrete = rgb('#b3afa4'), yellow = rgb('#dcc14a'), roof = rgb('#6c7376'), post = rgb('#4e5558');
  for (const { ring } of caltrainPlatforms) {
    const top = Math.max(...ring.map(([x, z]) => ground(x, z))) + PLATFORM_RISE;
    stone.prism(ring, top - PLATFORM_RISE - .4, top, concrete);
    // Long axis: the two farthest-apart corners; the 4th St end is the one nearer the head house.
    let a = ring[0], b = ring[1], far = 0;
    for (const p of ring) for (const q of ring) { const d = Math.hypot(p[0] - q[0], p[1] - q[1]); if (d > far) { far = d; a = p; b = q; } }
    if (a[0] < b[0]) [a, b] = [b, a];
    const ux = (b[0] - a[0]) / far, uz = (b[1] - a[1]) / far, wx = -uz, wz = ux;
    const across = ring.map(([x, z]) => (x - a[0]) * wx + (z - a[1]) * wz);
    const lo = Math.min(...across), hi = Math.max(...across), mid = (lo + hi) / 2, width = (hi - lo) / 2;
    const at = (s, d, y) => [a[0] + ux * s + wx * (mid + d), y, a[1] + uz * s + wz * (mid + d)];
    // The yellow tactile strips run along each long edge of the ring, 0.3 to 0.9 m in from it.
    const cx = ring.reduce((t, p) => t + p[0], 0) / ring.length, cz = ring.reduce((t, p) => t + p[1], 0) / ring.length;
    for (let i = 0; i < ring.length; i++) {
      const [px, pz] = ring[i], [qx, qz] = ring[(i + 1) % ring.length], len = Math.hypot(qx - px, qz - pz);
      if (len < 8) continue;
      let nx = -(qz - pz) / len, nz = (qx - px) / len;
      if ((cx - px) * nx + (cz - pz) * nz < 0) { nx = -nx; nz = -nz; }
      const e = (x, z, d) => [x + nx * d, top + .012, z + nz * d];
      stone.quadFacing(e(px, pz, .3), e(qx, qz, .3), e(qx, qz, .9), e(px, pz, .9), yellow, up);
    }
    const canopy = Math.min(far - 4, 95);
    for (let s = 6; s <= canopy; s += 9.5) stone.rod(at(s, 0, top), at(s, 0, top + HEAD), .13, post, 6);
    stone.prism([at(3, -width + .6, 0), at(canopy + 2, -width + .6, 0), at(canopy + 2, width - .6, 0), at(3, width - .6, 0)].map(([x, , z]) => [x, z]), top + HEAD, top + HEAD + .28, roof, { bottom: rgb('#8b9194') });
  }
  for (const [x, z] of caltrainBuffers) {
    const y = ground(x, z);
    stone.box(x, y + .05, z, .9, 2.6, 1.1, 0, rgb('#a8432f'), { top: rgb('#d9b23a') });
  }

  const group = new THREE.Group();
  group.name = 'Caltrain · 4th and King';
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(bed.xyz, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(bed.uv, 2));
  geo.computeVertexNormals();
  const ballast = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: sleeperTexture(), roughness: .95, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }));
  ballast.name = 'Caltrain · ballast and sleepers'; ballast.receiveShadow = true;
  const rails = new THREE.Mesh(steel.geometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .35, metalness: .7 }));
  rails.name = 'Caltrain · rails'; rails.receiveShadow = true;
  const platforms = new THREE.Mesh(stone.geometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .85 }));
  platforms.name = 'Caltrain · platforms, canopies and buffer stops';
  platforms.castShadow = shadows; platforms.receiveShadow = true;
  group.add(ballast, rails, platforms);
  scene.add(group);
  return { group, ballast, rails, platforms };
}

const CENTRE = [-330, 2420], NEAR_M = 1500, PROBE = [-160, 2190];
/**
 * The yard, built once the camera is near and the city's tile under the station has been drawn, so the
 * ballast lies on the drawn ground rather than under it. `drawnHeight` is the city's surface height (0
 * where no tile is cached); `ground` the colliders' road ground.
 */
export function createCaltrainYard(scene, { ground, drawnHeight = () => 0, roads, shadows = false }) {
  let yard = null, trains = null;
  const surface = (x, z) => Math.max(ground(x, z), drawnHeight(x, z) || -Infinity);
  return {
    update(position, seconds = 0) {
      const near = position && Math.hypot(position.x - CENTRE[0], position.z - CENTRE[1]) <= NEAR_M;
      // (the trains run only while someone is near enough to see them: trains.js)
      if (trains) { trains.group.visible = Boolean(near); if (near) trains.update(seconds); }
      if (yard || !near) return false;
      if (!(drawnHeight(...PROBE) > 0)) return false;
      yard = buildCaltrainYard(scene, { ground: surface, roads, shadows });
      trains = createCaltrainTrains(scene, { ground: surface, shadows });
      trains.update(seconds);
      return true;
    },
    yard: () => yard,
    trains: () => trains,
  };
}
