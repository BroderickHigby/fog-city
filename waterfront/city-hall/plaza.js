// Civic Center Plaza, in front of City Hall: the two groves of pollarded London planes and the people
// who walk the plaza. The plaza ground (promenade, gravel under the groves, lawn panels and paths) is
// part of the landmark model (assets/blender/models/city_hall.py); its root extras "plaza" give the
// tree positions and a ground-height grid, all in the model frame. Everything here is a child of the
// landmark, so it follows the landmark's placement and hides with it when the far tier takes over.
//
// Trees: one instanced trunk-and-knuckles mesh and one instanced crown mesh (a flat-topped, knobbly
// head of seven lumps, about 5.5 to 6 m to the top as the photographs show; London planes clipped every
// winter). People: 26 walkers drawn with the park-life figures (waterfront/park-life/figures.js), the
// game's own walkers, on loops along the promenade, the grove walks and the lawn paths. They are
// posed only while the eye is within WALK_M, and real bodies near the camera (park-life/near-crowd.js).
import * as T from 'three';
import { leafLook } from '../../src/render/leaf-look.ts';
import { CITY_ASSET_ROOT } from '../asset-root.mjs';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { Figures } from '../park-life/figures.js';
import { createNearCrowd, crowdMember } from '../park-life/near-crowd.js';
import { rand } from '../park-life/rig.mjs';
import { walk } from '../park-life/moves.mjs';

export const WALK_M = 450;
const WALKERS = 26;

function hash01(i, k) { return rand(9157 + i * 131, k); }

/** Bilinear ground height from the model's plaza grid (model frame). */
export function plazaGround(grid, x, z) {
  if (!grid) return 0;
  const fx = Math.min(Math.max((x - grid.x0) / grid.step, 0), grid.nx - 1.001);
  const fz = Math.min(Math.max((z - grid.z0) / grid.step, 0), grid.nz - 1.001);
  const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
  const at = (a, b) => grid.y[b * grid.nx + a];
  return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v;
}

/** Walk loops in the model frame (x, z): the promenade, the grove walks, the lawn paths. */
export function walkLoops(p) {
  const [z1, z0] = p?.z ?? [-208, -83];
  const zt = z0 - 3, zb = z1 + 3;
  const loops = [];
  for (const sx of [-1, 1]) {
    loops.push([[sx * 6, zt], [sx * 6, zb]]);                       // along the promenade
    loops.push([[sx * 15, zb + 4], [sx * 15, zt - 2]]);
    loops.push([[sx * 29, zt - 1], [sx * 29, zb]]);                  // between the grove rows
    loops.push([[sx * 41, zb + 2], [sx * 41, zt - 2]]);
    loops.push([[sx * 50, zt], [sx * 50, zb], [sx * 87, zb], [sx * 87, zt]]); // round the lawns
    loops.push([[sx * 18, (zt + zb) / 2], [sx * 86, (zt + zb) / 2]]); // the cross path
  }
  loops.push([[-19, zt], [19, zt]]);                                  // along Polk Street
  return loops;
}

function bark() {
  const g = mergeGeometries([
    new T.CylinderGeometry(0.17, 0.24, 2.7, 7, 1).translate(0, 1.35, 0),
    ...[0, 1, 2, 3, 4].map((k) => {
      const a = k * 1.256 + 0.3;
      const b = new T.CylinderGeometry(0.1, 0.14, 1.0, 5, 1).translate(0, 0.5, 0);
      b.rotateZ(0.75).rotateY(a).translate(0, 2.55, 0);
      return b;
    }),
    ...[0, 1, 2, 3, 4].map((k) => {
      const a = k * 1.256 + 0.3;
      return new T.IcosahedronGeometry(0.2, 0).translate(Math.cos(a) * 0.68, 3.2, -Math.sin(a) * 0.68);
    }),
  ].map((g) => (g.index ? g.toNonIndexed() : g)));
  // mottled cream, olive and grey plates
  const p = g.getAttribute('position'), c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const n = Math.sin(p.getX(i) * 9.1 + p.getY(i) * 3.3) * Math.cos(p.getZ(i) * 8.7 - p.getY(i) * 2.1);
    const m = n > 0.25 ? [0.36, 0.34, 0.25] : n < -0.3 ? [0.16, 0.16, 0.12] : [0.25, 0.24, 0.18];
    c.set(m, i * 3);
  }
  g.setAttribute('color', new T.BufferAttribute(c, 3));
  return g;
}

function crown() {
  // a clipped, rounded-box head: seven lumps from about 2.7 m to 5.9 m, about 5 m across
  const lumps = [[0, 4.3, 0, 1.6, 1.4], [1.3, 4.05, 0.5, 1.25, 1.25], [-1.25, 4.1, 0.6, 1.3, 1.25], [0.4, 4.0, -1.35, 1.25, 1.2],
    [-0.65, 4.05, -1.2, 1.25, 1.25], [0.95, 3.9, 1.35, 1.1, 1.1], [-0.95, 3.85, 1.3, 1.1, 1.1]];
  const parts = lumps.map(([x, y, z, r, ry], k) => {
    // welded so the normals are smooth: a soft leafy lump, not facets
    const g = mergeVertices(new T.IcosahedronGeometry(1, 1).deleteAttribute('normal').deleteAttribute('uv'));
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const px = p.getX(i), py = p.getY(i), pz = p.getZ(i);
      const n = 1 + 0.13 * Math.sin(px * 5.3 + k) * Math.cos(pz * 4.7 - py * 3.1) + 0.07 * Math.sin(py * 9 + px * 7);
      p.setXYZ(i, x + px * r * n, y + Math.min(py, 0.82) * ry * n, z + pz * r * n);
    }
    return g;
  });
  for (const p of parts) p.computeVertexNormals();
  const g = mergeGeometries(parts);
  const p = g.getAttribute('position'), c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i), r = Math.hypot(p.getX(i), p.getZ(i));
    const k = 0.6 + 0.4 * Math.min(1, Math.max(0, (y - 2.9) / 2.4)) * (0.8 + 0.2 * Math.min(1, r / 2.2));
    const f = 0.9 + 0.1 * Math.sin(p.getX(i) * 13.1 + p.getZ(i) * 11.7);
    c.set([0.42 * k * f, 0.55 * k * f, 0.22 * k * f], i * 3);
  }
  g.setAttribute('color', new T.BufferAttribute(c, 3));
  return g;
}

/**
 * tree-leaves (2026-11-30): leaf sprays on the clipped heads, so a crown edge is leaves against the sky and
 * not a smooth blob. Cards stand out of each lump's upper surface, their normals the lump's (one volume).
 */
export function crownCards(perLump = 22) {
  const lumps = [[0, 4.3, 0, 1.6, 1.4], [1.3, 4.05, 0.5, 1.25, 1.25], [-1.25, 4.1, 0.6, 1.3, 1.25], [0.4, 4.0, -1.35, 1.25, 1.2],
    [-0.65, 4.05, -1.2, 1.25, 1.25], [0.95, 3.9, 1.35, 1.1, 1.1], [-0.95, 3.85, 1.3, 1.1, 1.1]];
  const pos = [], nrm = [], uv = [], col = [], idx = [];
  const cells = [[1, 0], [1, 1], [1, 2], [3, 0], [3, 1]]; // broadleaf atlas: plane and maple sprays
  lumps.forEach(([x, y, z, r, ry], k) => {
    for (let i = 0; i < perLump; i++) {
      const a = hash01(k * 97 + i, 21) * Math.PI * 2, e = -0.25 + 1.15 * hash01(k * 97 + i, 22);
      const d = [Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)];
      const c = [x + d[0] * r * 0.92, y + Math.min(d[1], 0.82) * ry * 0.92, z + d[2] * r * 0.92];
      const size = 0.85 + 0.5 * hash01(k * 97 + i, 23), roll = hash01(k * 97 + i, 24) * Math.PI * 2;
      // two axes across the card, perpendicular to d, turned by roll
      let u = [-d[2], 0, d[0]]; const ul = Math.hypot(...u) || 1; u = u.map((v) => v / ul);
      const w = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]];
      const ax = u.map((v, j) => v * Math.cos(roll) + w[j] * Math.sin(roll)), ay = u.map((v, j) => -v * Math.sin(roll) + w[j] * Math.cos(roll));
      const [row, cl] = cells[Math.floor(hash01(k * 97 + i, 25) * cells.length)];
      const base = pos.length / 3, sh = 0.75 + 0.25 * Math.max(0, d[1]);
      for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        pos.push(c[0] + (ax[0] * sx + ay[0] * sy) * size * 0.5 + d[0] * 0.15, c[1] + (ax[1] * sx + ay[1] * sy) * size * 0.5 + d[1] * 0.15, c[2] + (ax[2] * sx + ay[2] * sy) * size * 0.5 + d[2] * 0.15);
        nrm.push(...d); uv.push((cl + (sx + 1) / 2) / 4, (row + (1 - sy) / 2) / 4); col.push(0.86 * sh, 0.9 * sh, 0.74 * sh);
      }
      idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    }
  });
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new T.Float32BufferAttribute(col, 3)); g.setIndex(idx);
  return g;
}

function leafTexture() {
  if (typeof document === 'undefined') return null;
  const n = 128, cv = document.createElement('canvas');
  cv.width = cv.height = n;
  const x = cv.getContext('2d');
  x.fillStyle = '#9aa070';
  x.fillRect(0, 0, n, n);
  for (let i = 0; i < 900; i++) {
    const r = hash01(i, 1), q = hash01(i, 2), t = hash01(i, 3);
    x.fillStyle = t < 0.3 ? '#5f6b38' : t < 0.75 ? '#b8bd86' : '#e0dba4';
    x.beginPath();
    x.ellipse(r * n, q * n, 2 + 3 * hash01(i, 4), 1.5 + 2 * hash01(i, 5), hash01(i, 6) * Math.PI, 0, Math.PI * 2);
    x.fill();
  }
  const tex = new T.CanvasTexture(cv);
  tex.colorSpace = T.SRGBColorSpace;
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  return tex;
}

function addUv(g, scale) {
  const p = g.getAttribute('position'), uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) { uv[i * 2] = (p.getX(i) + p.getZ(i) * 0.7) * scale; uv[i * 2 + 1] = p.getY(i) * scale; }
  g.setAttribute('uv', new T.BufferAttribute(uv, 2));
  return g;
}

/**
 * Build the plaza layer under the landmark root. extras: the model's root extras "plaza"
 * ({ trees: [[x, y, z]...], ground: grid, z: [z1, z0] }). Returns { update(eye, t, night), info() }.
 */
export function createPlaza(root, extras) {
  const group = new T.Group();
  group.name = 'city-hall plaza';
  root.add(group);
  const trees = extras?.trees ?? [];
  const grid = extras?.ground ?? null;
  const info = { trees: trees.length, walkers: 0, posed: false };
  if (trees.length) {
    const barkMat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
    // tree-leaves (2026-11-30): the shared leaf look on the heads and on leaf sprays around them
    const leafMat = leafLook(new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, map: leafTexture() }), { through: 0.5, specular: 0.3 });
    const trunks = new T.InstancedMesh(bark(), barkMat, trees.length);
    const heads = new T.InstancedMesh(addUv(crown(), 0.45), leafMat, trees.length);
    let sprays = null;
    if (typeof document !== 'undefined') {
      const atlas = new T.TextureLoader().load(CITY_ASSET_ROOT + 'textures/vegetation/leaf-atlas-broadleaf.webp');
      atlas.flipY = false; atlas.colorSpace = T.SRGBColorSpace; atlas.anisotropy = 8;
      const sprayMat = leafLook(new T.MeshStandardMaterial({ vertexColors: true, map: atlas, alphaTest: 0.42, side: T.DoubleSide, roughness: 0.9, color: 0xc7cf9c }));
      sprays = new T.InstancedMesh(crownCards(), sprayMat, trees.length);
      sprays.name = 'city-hall plaza crown sprays';
    }
    trunks.name = 'city-hall plaza trunks';
    heads.name = 'city-hall plaza crowns';
    const m = new T.Matrix4(), q = new T.Quaternion(), sc = new T.Vector3(), pos = new T.Vector3(), up = new T.Vector3(0, 1, 0);
    const tint = new T.Color();
    trees.forEach(([x, y, z], i) => {
      const s = 0.9 + 0.2 * hash01(i, 7);
      q.setFromAxisAngle(up, hash01(i, 8) * Math.PI * 2);
      sc.set(s, 0.92 + 0.16 * hash01(i, 9), s);
      m.compose(pos.set(x, y + 0.05, z), q, sc);
      trunks.setMatrixAt(i, m);
      heads.setMatrixAt(i, m);
      const g = 0.86 + 0.24 * hash01(i, 10);
      heads.setColorAt(i, tint.setRGB(g * (0.95 + 0.1 * hash01(i, 11)), g, g * 0.92));
      if (sprays) { sprays.setMatrixAt(i, m); sprays.setColorAt(i, tint); }
    });
    for (const mesh of [trunks, heads, ...(sprays ? [sprays] : [])]) { mesh.castShadow = true; mesh.receiveShadow = true; mesh.computeBoundingSphere(); group.add(mesh); }
  }
  // walkers
  const loops = walkLoops(extras);
  const lens = loops.map((L) => {
    let l = 0; const cum = [0];
    const closed = L.length > 2;
    const pts = closed ? [...L, L[0]] : L;
    for (let i = 1; i < pts.length; i++) { l += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); cum.push(l); }
    return { pts, cum, len: l, closed };
  });
  const people = Array.from({ length: WALKERS }, (_, i) => {
    const seed = (77003 + i * 7919) >>> 0;
    const m = crowdMember(seed, { slot: i, height: 1.56 + 0.32 * rand(seed, 1), build: (rand(seed, 2) - 0.45) * 1.6 });
    return { m, d: m.d, path: lens[i % lens.length], s: rand(seed, 3), v: 1.1 + 0.45 * rand(seed, 4), dir: rand(seed, 5) < 0.5 ? 1 : -1, ph: rand(seed, 6), lane: (rand(seed, 7) - 0.5) * 2.4 };
  });
  let figures = null, crowd = null, last = null;

  function at(path, s) {
    // s in metres; open paths ping-pong, loops wrap
    const L = path.len;
    let u = path.closed ? ((s % L) + L) % L : L - Math.abs((((s % (2 * L)) + 2 * L) % (2 * L)) - L);
    const back = !path.closed && ((((s % (2 * L)) + 2 * L) % (2 * L)) > L);
    let k = 1;
    while (k < path.cum.length - 1 && path.cum[k] < u) k++;
    const a = path.pts[k - 1], b = path.pts[k], t = (u - path.cum[k - 1]) / Math.max(1e-6, path.cum[k] - path.cum[k - 1]);
    let dx = b[0] - a[0], dz = b[1] - a[1];
    const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
    if (back) { dx = -dx; dz = -dz; }
    return { x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t, dx, dz };
  }

  function update(eye, t, night = 0, camera = null) {
    const local = group.worldToLocal(new T.Vector3(eye.x, eye.y, eye.z));
    const d = Math.hypot(local.x, local.z + 140, Math.max(0, local.y - 40));
    const near = d < WALK_M;
    if (!near) { if (figures && figures.group.visible) { figures.group.visible = false; crowd.rest(); } info.posed = false; return; }
    if (!figures) {
      figures = new Figures(WALKERS + 4);
      figures.group.name = 'City Hall plaza walkers';
      group.add(figures.group);
      crowd = createNearCrowd(group, figures);
    }
    figures.group.visible = true;
    const walking = [];
    // fewer people after dark
    const count = Math.round(WALKERS * (1 - 0.55 * night));
    for (let i = 0; i < count; i++) {
      const p = people[i];
      const s = p.s * p.path.len * 2 + p.dir * p.v * t;
      const q = at(p.path, s);
      const x = q.x - q.dz * p.lane, z = q.z + q.dx * p.lane;
      const y = plazaGround(grid, x, z) + 0.12;
      // the direction of travel: along the segment (at() turns it on the way back), times p.dir
      const h = Math.atan2(q.dx * p.dir, -q.dz * p.dir);
      const pose = walk(p.d, p.ph + t * p.v / (1.15 * p.d.H / 1.72));
      walking.push(Object.assign(p, { wx: x, wy: y, wz: z, wh: h, pose }));
    }
    crowd.draw(walking, camera, last === null ? 0 : Math.max(0, Math.min(0.5, t - last)));
    last = t;
    info.walkers = count;
    info.posed = true;
  }

  return { group, update, info: () => ({ ...info }) };
}
