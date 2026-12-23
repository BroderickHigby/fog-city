// The Music Concourse between the de Young and the Academy of Sciences: the grid of pollarded
// plane trees (knobby trunks, fists of knuckles, round summer heads), the three fountains on
// the axis, the rows of green benches in front of the bandshell, the lamp posts. The ground
// is the park's concourse detail patch (make_site.py) with the walks and the gravel drawn over it
// at walking height (surface.js); the museums and the bandshell are
// landmarks (content/landmarks.json). Placement: layout.mjs. Built when the eye comes within
// 1.4 km, drawn by distance tier; lamp globes follow the city's night level.
import * as T from 'three';
import { leafLook, bendLeafNormals } from '../../src/render/leaf-look.ts';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import { findLandmark } from '../city/find-landmark.mjs';
import {CITY_ASSET_ROOT} from '../asset-root.mjs';
import sprayUrl from '../pier45/skystar-plane-spray.webp?url';
import {fcUniforms} from '../../src/render/materials.ts';
import {CENTRE, FOUNTAINS, concourseTrees, benchRows, lamps, toWorld} from './layout.mjs';
import {passCullFor, cullStaticInstances} from '../../src/render/pass-cull.ts';
import {createConcourseFloor, createAcademyForecourt} from './surface.js';
import {createDeYoungGarden} from './de-young-garden.js';
import landmarksDoc from '../../content/landmarks.json';
import {toLocal} from '../../src/geo/project.ts';

// The full pollard (knuckles, shoots, 230 leaf cards) is drawn inside this distance of a tree cell; the light tier past it.
const NEAR_TREES_M = 110;
// Landmarks with a far tier (a light model swapped in past `from` metres, back inside `to`).
const FAR_TIERS = [{name: 'landmark:de-young', url: 'models/de-young_far.glb', from: 900, to: 850}];
const LANDMARKS = ['landmark:de-young', 'landmark:california-academy-of-sciences', 'landmark:spreckels-temple-of-music', 'landmark:conservatory-of-flowers'];
const up = new T.Vector3(0, 1, 0);

function rand(seed) {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

function limb(parts, a, b, r0, r1, seg, color, rings = 1) {
  const axis = b.clone().sub(a);
  const g = new T.CylinderGeometry(r1, r0, axis.length(), seg, rings, true);
  g.applyQuaternion(new T.Quaternion().setFromUnitVectors(up, axis.normalize()));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  paint(g, color);
  parts.push(g);
}

function paint(g, colorFn) {
  const p = g.getAttribute('position'), c = [];
  for (let i = 0; i < p.count; i++) {
    const col = colorFn(p.getX(i), p.getY(i), p.getZ(i));
    c.push(col.r, col.g, col.b);
  }
  g.setAttribute('color', new T.Float32BufferAttribute(c, 3));
  if (g.index) { const n = g.toNonIndexed(); g.copy(n); n.dispose(); }
  g.deleteAttribute('uv');
}

// London plane bark: cream, olive and grey plates (the camouflage pattern), darker low down.
const bark = [new T.Color('#8a8470'), new T.Color('#6b6753'), new T.Color('#a29b83'), new T.Color('#5a5646'), new T.Color('#7c7660')];
function barkColor(x, y, z) {
  const n = Math.sin(x * 23.1 + y * 7.7) * Math.cos(z * 21.3 - y * 6.9) + Math.sin(y * 17 + x * 11 - z * 9);
  const c = bark[Math.min(4, Math.max(0, Math.floor((n + 2) * 1.25)))].clone();
  return c.multiplyScalar(0.62 + 0.3 * Math.min(1, y / 2.2));
}

/** One pollarded plane: trunk to 2.7 m, four to six arms ending in knuckles, shoots and a leafy head. */
function pollard(near, seed) {
  const random = rand(seed);
  const wood = [], leaves = [];
  const P = (x, y, z) => new T.Vector3(x, y, z);
  const fork = P(0.05, 2.7, -0.03);
  limb(wood, P(0, -0.2, 0), P(0.02, 1.3, 0.01), 0.31, 0.25, near ? 12 : 6, barkColor, near ? 5 : 1);
  limb(wood, P(0.02, 1.3, 0.01), fork, 0.25, 0.23, near ? 12 : 6, barkColor, near ? 5 : 1);
  const arms = 4 + Math.floor(random() * 3), tips = [];
  for (let i = 0; i < arms; i++) {
    const a = (i / arms) * Math.PI * 2 + random() * 0.5;
    const reach = 1.25 + random() * 0.6, h = 4.0 + random() * 0.7;
    const elbow = P(Math.cos(a) * reach * 0.55, 3.35 + random() * 0.3, Math.sin(a) * reach * 0.55);
    const knuckle = P(Math.cos(a) * reach, h, Math.sin(a) * reach);
    limb(wood, fork, elbow, 0.16, 0.13, near ? 8 : 5, barkColor, near ? 3 : 1);
    limb(wood, elbow, knuckle, 0.13, 0.12, near ? 8 : 5, barkColor, near ? 3 : 1);
    // the knuckle: years of pollarding cuts in one swollen fist of lumps
    for (let m = 0; m < (near ? 4 : 1); m++) {
      const k = new T.IcosahedronGeometry((0.13 + random() * 0.07) * (m ? 0.85 : 1.25), near && m === 0 ? 1 : 0);   // one smooth lump and three faceted ones: 140 triangles a fist, not 320
      k.scale(1, 1.35, 1);
      k.translate(knuckle.x + (random() - 0.5) * 0.24, knuckle.y + 0.04 + random() * 0.2, knuckle.z + (random() - 0.5) * 0.24);
      paint(k, (x, y, z) => barkColor(x, y + 1, z).multiplyScalar(0.85));
      wood.push(k);
    }
    const shoots = near ? 9 : 0;
    for (let j = 0; j < shoots; j++) {
      const b = a + (random() - 0.5) * 2.2;
      const tip = P(knuckle.x + Math.cos(b) * (0.5 + random() * 0.9), knuckle.y + 1.0 + random() * 1.3, knuckle.z + Math.sin(b) * (0.5 + random() * 0.9));
      limb(wood, knuckle, tip, 0.045, 0.012, 3, () => new T.Color('#6f6450'));
      tips.push(tip);
    }
    if (!near) for (let j = 0; j < 3; j++) tips.push(P(knuckle.x * 1.2, knuckle.y + 1.2 + j * 0.4, knuckle.z * 1.2));
  }
  // round head: leaf sprays on a dome round the knuckles, denser near the top
  const head = P(0.1, 5.5, 0), cards = near ? 230 : 64;
  for (let i = 0; i < cards; i++) {
    const az = random() * Math.PI * 2, el = Math.acos(1 - random() * 1.35);
    const dir = P(Math.sin(el) * Math.cos(az), Math.cos(el) * 0.82, Math.sin(el) * Math.sin(az));
    const r = 1.6 + random() * 1.6;
    const pos = head.clone().addScaledVector(dir, r);
    const size = (near ? 1.5 : 2.6) * (0.8 + random() * 0.45);
    const card = new T.PlaneGeometry(size, size);
    card.rotateX(-Math.PI / 2 + (random() - 0.5) * 1.3);
    card.rotateY(az + (random() - 0.5));
    card.translate(pos.x, pos.y, pos.z);
    // normals bend outward so the head shades as a volume
    const nrm = card.getAttribute('normal');
    for (let k = 0; k < nrm.count; k++) {
      const n = P(nrm.getX(k), nrm.getY(k), nrm.getZ(k)).lerp(dir, 0.75).normalize();
      nrm.setXYZ(k, n.x, n.y, n.z);
    }
    const tone = 0.56 + 0.26 * random() + 0.16 * dir.y + 0.08 * (r - 1.6);
    const tint = new T.Color().setRGB(0.82 * tone, 0.95 * tone, 0.70 * tone);
    card.setAttribute('color', new T.Float32BufferAttribute([...Array(4)].flatMap(() => [tint.r, tint.g, tint.b]), 3));
    leaves.push(card);
  }
  const w = mergeGeometries(wood), l = mergeGeometries(leaves);
  for (const g of [...wood, ...leaves]) g.dispose();
  for (const g of [w, l]) { g.computeBoundingSphere(); g.computeBoundingBox(); }
  return {wood: w, leaves: l};
}

function bench() {
  const slats = [], iron = [];
  const box = (list, w, h, d, x, y, z, rx = 0) => {
    const g = new T.BoxGeometry(w, h, d);
    if (rx) g.rotateX(rx);
    g.translate(x, y, z);
    list.push(g);
  };
  for (let i = 0; i < 4; i++) box(slats, 2.2, 0.035, 0.085, 0, 0.44, -0.2 + i * 0.105);
  for (let i = 0; i < 3; i++) box(slats, 2.2, 0.085, 0.035, 0, 0.6 + i * 0.12, 0.17 + i * 0.03, -0.25);
  for (const x of [-0.95, 0.95]) {
    box(iron, 0.06, 0.44, 0.06, x, 0.22, -0.22);
    box(iron, 0.06, 0.86, 0.06, x, 0.43, 0.2, -0.2);
    box(iron, 0.06, 0.05, 0.5, x, 0.42, 0.0);
    box(iron, 0.05, 0.05, 0.45, x, 0.66, -0.05);
  }
  const s = mergeGeometries(slats), i = mergeGeometries(iron);
  for (const g of [...slats, ...iron]) g.dispose();
  return {slats: s, iron: i};
}

function lathe(profile, seg) {
  return new T.LatheGeometry(profile.map(([r, y]) => new T.Vector2(r, y)), seg);
}

/** A round sandstone basin, the water and a two-tier centrepiece with its jets. */
function fountain(kind, radius, stone, water, jet) {
  const g = new T.Group();
  const r = radius;
  const rim = lathe([[r - 0.45, -0.3], [r - 0.45, 0.5], [r - 0.3, 0.62], [r + 0.05, 0.62], [r + 0.2, 0.5], [r + 0.2, -0.3]], 64);
  const pool = new T.Mesh(new T.CircleGeometry(r - 0.44, 48).rotateX(-Math.PI / 2).translate(0, 0.36, 0), water);
  const tiers = kind === 'large'
    ? [[1.3, 0], [1.1, 0.4], [0.5, 0.6], [0.45, 1.7], [2.4, 1.9], [2.4, 2.1], [0.35, 2.3], [0.3, 3.2], [1.1, 3.35], [1.1, 3.5], [0.18, 3.7], [0.12, 4.6], [0.0, 4.7]]
    : [[0.9, 0], [0.8, 0.4], [0.35, 0.55], [0.3, 1.4], [1.5, 1.55], [1.5, 1.72], [0.22, 1.9], [0.15, 2.5], [0.0, 2.55]];
  const centre = lathe(tiers, 32);
  for (const m of [new T.Mesh(rim, stone), new T.Mesh(centre, stone), pool]) g.add(m);
  const top = tiers[tiers.length - 1][1];
  const plume = new T.Mesh(new T.CylinderGeometry(0.05, 0.28, kind === 'large' ? 3.2 : 2.2, 12, 1, true).translate(0, top + (kind === 'large' ? 1.6 : 1.1), 0), jet);
  const veil = new T.Mesh(lathe([[0.3, top + 0.1], [0.9, top + 0.9], [1.7, top + 0.4], [r * 0.5, 0.5]], 32), jet);
  const ring = new T.Group();
  for (let k = 0; k < (kind === 'large' ? 12 : 8); k++) {
    const a = (k / (kind === 'large' ? 12 : 8)) * Math.PI * 2;
    const arc = new T.Mesh(new T.TubeGeometry(new T.QuadraticBezierCurve3(
      new T.Vector3(Math.cos(a) * (r - 0.6), 0.6, Math.sin(a) * (r - 0.6)),
      new T.Vector3(Math.cos(a) * (r * 0.62), 2.6, Math.sin(a) * (r * 0.62)),
      new T.Vector3(Math.cos(a) * (r * 0.3), 0.4, Math.sin(a) * (r * 0.3))), 10, 0.06, 5), jet);
    ring.add(arc);
  }
  g.add(plume, veil, ring);
  return g;
}

export function createMusicConcourse(scene, ground, renderer) {
  const group = new T.Group();
  group.name = 'Music Concourse';
  let built = false, lampMat = null, tiers = [], lastNight = -1, aniso = 0, anisoAt = 0;
  const maxAniso = Math.min(8, renderer?.capabilities?.getMaxAnisotropy?.() ?? 4);

  function build() {
    built = true;
    const floor = createConcourseFloor(ground);
    floor.userData.range = 650;
    group.add(floor);
    const aca = landmarksDoc.landmarks.find((l) => l.id === 'california-academy-of-sciences');
    if (aca) {
      const at = toLocal(aca.lat, aca.lon);
      const plaza = createAcademyForecourt(ground, {x: at.x, z: at.z, heading: aca.headingDeg * Math.PI / 180});
      plaza.userData.range = 650;
      group.add(plaza);
    }
    const loader = new T.TextureLoader();
    const spray = loader.load(sprayUrl);
    spray.colorSpace = T.SRGBColorSpace; spray.anisotropy = maxAniso;
    const woodMat = new T.MeshStandardMaterial({vertexColors: true, roughness: 0.92});
    // tree-leaves (2026-11-30): the shared leaf look (light through the leaf, soft edges, one crown volume)
    const leafMat = leafLook(new T.MeshStandardMaterial({vertexColors: true, map: spray, alphaTest: 0.45, side: T.DoubleSide, roughness: 0.85}));
    const trees = concourseTrees();
    const passCull = scene.isScene ? passCullFor(scene) : null;
    // cells of trees, each with a near and a far instanced tier
    const cells = new Map();
    for (const t of trees) {
      const key = Math.floor(t[4] / 40) + ':' + (t[5] < 0 ? 0 : 1);
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(t);
    }
    const protos = [pollard(true, 11), pollard(true, 29)], far = pollard(false, 11);
    for (const p of [...protos, far]) bendLeafNormals(p.leaves, {amount: 0.6, occlusion: 0.35});
    const o = new T.Object3D();
    for (const list of cells.values()) {
      let cx = 0, cz = 0;
      for (const [x, z] of list) { cx += x / list.length; cz += z / list.length; }
      const tier = {x: cx, z: cz, near: new T.Group(), far: new T.Group()};
      const place = (mesh, subset) => {
        subset.forEach(([x, z, yaw, s], i) => {
          o.position.set(x, ground(x, z) - 0.05, z); o.rotation.set(0, yaw, 0); o.scale.setScalar(s); o.updateMatrix();
          mesh.setMatrixAt(i, o.matrix);
        });
        mesh.computeBoundingSphere(); mesh.castShadow = true; mesh.receiveShadow = true;
        if (passCull) cullStaticInstances(mesh, passCull);   // per instance and per pass: trees out of view are not submitted
        return mesh;
      };
      protos.forEach((p, k) => {
        const subset = list.filter((_, i) => i % 2 === k);
        if (!subset.length) return;
        tier.near.add(place(new T.InstancedMesh(p.wood, woodMat, subset.length), subset), place(new T.InstancedMesh(p.leaves, leafMat, subset.length), subset));
      });
      tier.far.add(place(new T.InstancedMesh(far.wood, woodMat, list.length), list), place(new T.InstancedMesh(far.leaves, leafMat, list.length), list));
      tier.far.visible = false;
      group.add(tier.near, tier.far);
      tiers.push(tier);
    }
    // benches
    const b = bench(), rows = benchRows();
    const slatMat = new T.MeshStandardMaterial({color: 0x2f5a3b, roughness: 0.75});
    const ironMat = new T.MeshStandardMaterial({color: 0x1d2a22, roughness: 0.55, metalness: 0.5});
    const benches = new T.Group();
    for (const [geo, mat] of [[b.slats, slatMat], [b.iron, ironMat]]) {
      const m = new T.InstancedMesh(geo, mat, rows.length);
      rows.forEach(([x, z, yaw], i) => { o.position.set(x, ground(x, z), z); o.rotation.set(0, yaw, 0); o.scale.setScalar(1); o.updateMatrix(); m.setMatrixAt(i, o.matrix); });
      m.computeBoundingSphere(); m.castShadow = true;
      if (passCull) cullStaticInstances(m, passCull);
      benches.add(m);
    }
    benches.userData.range = 420;
    group.add(benches);
    // fountains
    const stone = new T.MeshStandardMaterial({color: 0xcdbb98, roughness: 0.85});
    const water = new T.MeshStandardMaterial({color: 0x2c4a48, roughness: 0.06, metalness: 0.1});
    const jet = new T.MeshStandardMaterial({color: 0xf4f7f8, roughness: 0.3, transparent: true, opacity: 0.42, depthWrite: false});
    for (const [u, kind, , basin] of FOUNTAINS) {
      const [x, z] = toWorld(u, 0);
      const f = fountain(kind, basin, stone, water, jet);
      f.position.set(x, ground(x, z) - 0.1, z);
      f.userData.range = 1100;
      group.add(f);
    }
    // lamp posts: dark green standards with a white globe
    const spots = lamps();
    const poleGeo = mergeGeometries([new T.CylinderGeometry(0.07, 0.11, 3.9, 8).translate(0, 1.95, 0), new T.CylinderGeometry(0.16, 0.2, 0.5, 8).translate(0, 0.25, 0), new T.CylinderGeometry(0.1, 0.07, 0.18, 8).translate(0, 3.95, 0)]);
    const globeGeo = new T.SphereGeometry(0.24, 16, 12).translate(0, 4.27, 0);
    const poleMat = new T.MeshStandardMaterial({color: 0x23352a, roughness: 0.5, metalness: 0.5});
    lampMat = new T.MeshStandardMaterial({color: 0xf2efe6, roughness: 0.2, emissive: 0xffd9a0, emissiveIntensity: 0});
    const lampGroup = new T.Group();
    for (const [geo, mat] of [[poleGeo, poleMat], [globeGeo, lampMat]]) {
      const m = new T.InstancedMesh(geo, mat, spots.length);
      spots.forEach(([x, z], i) => { o.position.set(x, ground(x, z), z); o.rotation.set(0, 0, 0); o.scale.setScalar(1); o.updateMatrix(); m.setMatrixAt(i, o.matrix); });
      m.computeBoundingSphere();
      lampGroup.add(m);
    }
    lampGroup.userData.range = 700;
    group.add(lampGroup);
    scene.add(group);
  }

  function sharpenLandmarks() {
    // landmark GLBs load without anisotropic filtering; their facades are seen at grazing angles
    let done = 0;
    for (const name of LANDMARKS) {
      const root = findLandmark(scene, name);
      if (!root) continue;
      done++;
      if (root.userData.ggpSharp) continue;
      root.userData.ggpSharp = true;
      root.traverse((obj) => {
        for (const m of [obj.material].flat()) {
          if (!m) continue;
          for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap']) {
            const t = m[key];
            if (t && t.anisotropy < maxAniso) { t.anisotropy = maxAniso; t.needsUpdate = true; }
          }
        }
      });
    }
    return done === LANDMARKS.length;
  }

  const garden = createDeYoungGarden(scene, ground);   // the de Young's lawn palms, path and sculpture, and the lawn's light on the copper
  const tiers2 = FAR_TIERS.map((t) => ({...t, root: null, far: null, loading: false, useFar: false}));
  function farTiers(eye) {
    for (const t of tiers2) {
      t.root ??= findLandmark(scene, t.name);
      if (!t.root) continue;
      const p = t.root.position, d = Math.hypot(eye.x - p.x, eye.y - p.y, eye.z - p.z);
      t.useFar = t.useFar ? d > t.to : d > t.from;
      if (t.useFar && !t.far && !t.loading) {
        t.loading = true;
        new GLTFLoader().loadAsync(CITY_ASSET_ROOT + t.url).then((g) => {
          const m = g.scene;
          m.name = t.name + ' far';
          m.position.copy(t.root.position); m.quaternion.copy(t.root.quaternion); m.scale.copy(t.root.scale);
          m.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
          (t.root.parent ?? scene).add(m);
          t.far = m;
        }).catch((err) => console.warn('[ggp] far tier', t.url, err));
      }
      const swap = t.useFar && Boolean(t.far);
      t.root.visible = !swap;
      if (t.far) t.far.visible = swap;
    }
  }

  return {
    group,
    update(eye) {
      farTiers(eye);
      garden.update(eye, tiers2[0]);
      const d = Math.hypot(eye.x - CENTRE[0], eye.z - CENTRE[1], Math.max(0, eye.y - 200));
      const now = performance.now();
      if (aniso < 1 && now > anisoAt) { anisoAt = now + 1500; if (sharpenLandmarks()) aniso = 1; }
      if (!built && d < 1400) build();
      if (!built) return;
      group.visible = d < 1700;
      for (const t of tiers) {
        const td = Math.hypot(eye.x - t.x, eye.z - t.z, Math.max(0, eye.y - 80));
        t.near.visible = td < NEAR_TREES_M;
        t.far.visible = !t.near.visible && td < 1700;
      }
      for (const child of group.children) {
        if (child.userData.range) child.visible = Math.hypot(eye.x - CENTRE[0], eye.z - CENTRE[1], eye.y - 75) < child.userData.range + 150;
      }
      const night = fcUniforms.fcNight.value;
      if (lampMat && Math.abs(night - lastNight) > 0.01) { lastNight = night; lampMat.emissiveIntensity = 2.2 * night; }
    },
  };
}
