// Jefferson Street, Hyde to Powell: crab stands at Taylor, wayfinding pylons, planters, bollards,
// lamp banners and the sidewalk crowd. Ground, props and signs only; no building front is here.
import * as T from 'three';
import {Builder, rgb} from '../marina-landmarks/geometry.js';
import {Labels} from './labels.js';
import {streetPoint, CRAB_STANDS, PYLONS, PLANTERS, PLANTER_R, BOLLARDS, BANNERS} from './jefferson-site.mjs';
import {addCrowd} from './crowd.js';

const C = {};
for (const [k, v] of Object.entries({
  steel: '#b9bcbd', steelDark: '#7d8285', pot: '#a7aaa9', ice: '#e8eef0', crab: '#d4552f', crabDark: '#a63b22',
  red: '#b3261e', white: '#efece4', post: '#3b4a52', blue: '#20508c', concrete: '#a9a49a', soil: '#4a3b2c',
  leaf: '#4f7a3a', leafDark: '#3a5f2e', bollard: '#2f3a36', canvas: '#f1ede2', lemon: '#e8d04a', wood: '#8a6a48',
  black: '#1f2224', steam: '#e9eef0',
}))C[k] = rgb(v);

/** Frame helper: a function (along, y, across) -> world point, `along` east, `across` north. */
function frame(x, off, y0, turn = 0) {
  const [px, pz, h] = streetPoint(x, off), hh = h + turn;
  const fx = Math.sin(hh), fz = -Math.cos(hh), nx = fz, nz = -fx; // n: left of the facing = north for turn 0
  return {at: (a, y, c) => [px + fx * a + nx * c, y0 + y, pz + fz * a + nz * c], x: px, z: pz, heading: hh};
}

function crabStand(kit, labels, s, ground, near) {
  const [px, pz] = streetPoint(s.x, s.off), y0 = ground(px, pz);
  const f = frame(s.x, s.off, y0), L = s.len, D = 1.05;
  // Counter: steel cabinet (front to the street, toward -across), with a kick plate.
  boxAt(kit, f, 0, 0, L, D, 0, .92, C.steel);
  boxAt(kit, f, 0, -.02, L + .06, D + .06, .92, .05, C.steelDark);
  if (near) boxAt(kit, f, 0, -D / 2 + .02, L - .1, .04, 0, .12, C.black);
  // Iced display trays with whole cooked crabs, toward the street side.
  boxAt(kit, f, -L * .18, -.18, L * .55, .58, .97, .1, C.ice);
  if (near) for (let i = 0; i < 10; i++) {
    const a = -L * .42 + (i % 5) * L * .11, c = -.36 + Math.floor(i / 5) * .27;
    kit.ball(...f.at(a, 1.11, c), .1, i % 3 ? C.crab : C.crabDark, .45, 0);
  }
  // Two steam pots and a stock pot at the back, with lids.
  for (const [a, r, h] of [[L * .26, .34, .55], [L * .42, .28, .45], [-L * .44, .22, .36]]) {
    const p = f.at(a, .97, .22);
    kit.cylinder(p[0], p[1], p[2], r, h, C.pot, near ? 14 : 6);
    kit.cylinder(p[0], p[1] + h, p[2], r * 1.04, .05, C.steelDark, near ? 14 : 6);
    if (near) { kit.cylinder(p[0], p[1] + h + .05, p[2], .035, .12, C.steelDark, 5); }
  }
  // Sign board on two posts above the back of the counter.
  for (const a of [-L / 2 + .1, L / 2 - .1]) {
    const p = f.at(a, 0, D / 2 - .06);
    kit.cylinder(p[0], p[1], p[2], .045, 2.95, C.post, 6);
  }
  boxAt(kit, f, 0, D / 2 - .06, L + .1, .08, 2.3, .62, C.red);
  // A lamp strip under the awning lights the counter at night.
  if (near) boxAt(kit.glow ?? kit, f, 0, D / 2 - .2, L - .3, .1, 2.12, .05, C.white);
  const q = (c) => [f.at(-L / 2, 2.33, c), f.at(L / 2, 2.33, c), f.at(L / 2, 2.89, c), f.at(-L / 2, 2.89, c)];
  labels.add(q(D / 2 - .11), s.sign);
  // Striped awning sloping toward the street.
  const n = near ? 8 : 2;
  for (let i = 0; i < n; i++) {
    const a0 = -L / 2 - .1 + (i * (L + .2)) / n, a1 = -L / 2 - .1 + ((i + 1) * (L + .2)) / n;
    kit.panel(f.at(a0, 2.25, D / 2), f.at(a1, 2.25, D / 2), f.at(a1, 1.95, -D / 2 - .2), f.at(a0, 1.95, -D / 2 - .2), i % 2 ? C.white : C.red);
  }
  return {x: f.x, z: f.z, r: Math.max(L, D) / 2 + .1};
}
function boxAt(kit, f, a, c, len, wid, y, h, col) {
  const p = f.at(a, y, c);
  kit.box(p[0], p[1], p[2], len, wid, h, f.heading, col);
}

function pylon(kit, labels, s, ground) {
  const [px, pz] = streetPoint(s.x, s.off), y0 = ground(px, pz);
  const f = frame(s.x, s.off, y0);
  boxAt(kit, f, 0, 0, .18, .62, 0, 2.6, C.blue);
  boxAt(kit, f, 0, 0, .22, .7, 2.6, .08, C.white);
  boxAt(kit, f, 0, 0, .24, .66, 0, .18, C.post);
  for (const side of [-1, 1]) {
    // East face (side 1) reads with south on the left; the west face with north on the left.
    const a = side * .1, l = -.29 * side, r = .29 * side;
    labels.add([f.at(a, 1.62, l), f.at(a, 1.62, r), f.at(a, 2.5, r), f.at(a, 2.5, l)], 'wharfBanner');
  }
  return {x: px, z: pz, r: .4};
}

function planter(kit, s, ground, near) {
  const [px, pz] = streetPoint(s.x, s.off), y = ground(px, pz);
  const R = PLANTER_R;
  kit.cylinder(px, y, pz, R, .62, C.concrete, near ? 12 : 8);
  kit.cylinder(px, y + .62, pz, R * .93, .02, C.soil, near ? 12 : 8);
  kit.ball(px, y + 1.0, pz, R * .72, C.leaf, .8, 1);
  if (near) for (const [dx, dz] of [[.35, .15], [-.3, .28], [.05, -.38]]) kit.ball(px + dx, y + .92, pz + dz, R * .4, C.leafDark, .9, 0);
  return {x: px, z: pz, r: R + .05};
}

function banner(kit, labels, s, ground) {
  // A pole with a vertical district banner pair (the Jefferson Street lamp banners).
  const [px, pz] = streetPoint(s.x, s.off), y = ground(px, pz);
  const f = frame(s.x, s.off, y);
  kit.cylinder(px, y, pz, .07, 4.8, C.post, 6);
  for (const side of [-1, 1]) {
    kit.rod(f.at(0, 4.55, 0), f.at(side * .78, 4.55, 0), .02, C.post, 4);
    const q = [f.at(side * .08, 3.05, 0), f.at(side * .78, 3.05, 0), f.at(side * .78, 4.5, 0), f.at(side * .08, 4.5, 0)];
    labels.add(side > 0 ? q : [q[1], q[0], q[3], q[2]], 'wharfBanner');
  }
  return {x: px, z: pz, r: .12};
}

export function addJefferson(parent, ground) {
  const group = new T.Group();
  group.name = 'Jefferson Street props';
  parent.add(group);
  const obstacles = [];
  // Near and far meshes split at 260 m around the Taylor corner, where the props cluster.
  const lod = new T.LOD();
  const [cx, cz] = streetPoint(-1960, 8);
  lod.position.set(cx, 0, cz);
  const material = new T.MeshStandardMaterial({vertexColors: true, roughness: .55, metalness: .1});
  let triangles = 0;
  const glowMat = new T.MeshStandardMaterial({vertexColors: true, roughness: .5, emissive: 0xfff0d0, emissiveIntensity: 0});
  const labelMats = [];
  for (const near of [true, false]) {
    const kit = new Builder(), labels = new Labels(), layer = new T.Group();
    if (near) kit.glow = new Builder();
    layer.position.set(-cx, 0, -cz);
    for (const s of CRAB_STANDS) { const o = crabStand(kit, labels, s, ground, near); if (near) obstacles.push(o); }
    for (const s of PYLONS) { const o = pylon(kit, labels, s, ground); if (near) obstacles.push(o); }
    for (const s of PLANTERS) { const o = planter(kit, s, ground, near); if (near) obstacles.push(o); }
    if (near) for (const s of BANNERS) obstacles.push(banner(kit, labels, s, ground));
    for (const s of BOLLARDS) {
      const [px, pz] = streetPoint(s.x, s.off), y = ground(px, pz);
      kit.cylinder(px, y, pz, .11, .95, C.bollard, near ? 8 : 4);
      if (near) { kit.cylinder(px, y + .95, pz, .13, .06, C.bollard, 8); obstacles.push({x: px, z: pz, r: .14}); }
    }
    const mesh = new T.Mesh(kit.geometry(), material);
    mesh.name = near ? 'Jefferson Street crab stands, pylons, planters and banners' : 'Jefferson Street props, far';
    mesh.castShadow = near; mesh.receiveShadow = true;
    layer.add(mesh);
    if (labels.pos.length) { const m = labels.mesh(near ? 'Jefferson Street signs' : 'Jefferson Street signs, far'); labelMats.push(m.material); layer.add(m); }
    if (kit.glow?.triangles) { const g = new T.Mesh(kit.glow.geometry(), glowMat); g.name = 'Jefferson Street stand lamps'; layer.add(g); }
    triangles += near ? kit.triangles : 0;
    lod.addLevel(layer, near ? 0 : 260);
  }
  group.add(lod);
  const crowd = addCrowd(group, ground);
  const all = obstacles.map((o) => ({...o, person: false}));
  return {
    group, triangles, crowd,
    nearby(p) {
      if (p.x < -2400 || p.x > -1640 || p.z < -1480 || p.z > -1320) return [];
      return all.filter((o) => Math.abs(p.x - o.x) < 6 && Math.abs(p.z - o.z) < 6);
    },
    update() {},
    setNight(n) {
      glowMat.emissiveIntensity = 1.6 * n;
      for (const m of labelMats) m.emissiveIntensity = .55 * n;
    },
  };
}
