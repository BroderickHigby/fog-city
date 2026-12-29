import * as THREE from 'three';
import { MeshBuilder, addBuilding } from '../../src/render/tile-geometry.ts';
import { geometryFromMeshData } from '../../src/render/props.ts';
import { Builder, rgb, ringArea, triangulate } from '../marina-landmarks/geometry.js';
import { housesIn } from '../../src/sim/pack.ts';
import { CHASE_CENTER_ID, missionBayIds } from './site.mjs';

// The blocks built since the survey (site.mjs). The generic ones are drawn with the city's own
// building shader (the same windows, frames and night lights as the survey's buildings); Chase
// Center has its own model: a rounded arena in stacked white aluminium bands with glazed slots
// between them and a glass ground floor (Manica Architecture, opened 2019).
const NEAR_M = 1900, CENTRE = [300, 2750];

/** The ring moved `d` metres outward (mitred corners, at most 2.5 d), with positive area. */
export function grow(ring, d) {
  const r = ringArea(ring) > 0 ? ring : [...ring].reverse(), n = r.length;
  const normal = ([ax, az], [bx, bz]) => { const l = Math.hypot(bx - ax, bz - az) || 1; return [(bz - az) / l, -(bx - ax) / l]; };
  return r.map((p, i) => {
    const a = normal(r[(i + n - 1) % n], p), b = normal(p, r[(i + 1) % n]);
    let mx = a[0] + b[0], mz = a[1] + b[1];
    const len = Math.hypot(mx, mz);
    if (len < 1e-6) { mx = a[0]; mz = a[1]; } else { mx /= len; mz /= len; }
    const k = Math.min(2.5, 1 / Math.max(.4, mx * a[0] + mz * a[1]));
    return [p[0] + mx * d * k, p[1] + mz * d * k];
  });
}

export function chaseCenterModel(footprint, baseY, height) {
  const white = rgb('#e9e8e2'), shade = rgb('#c9c9c3'), groove = rgb('#a9aaa6'), roof = rgb('#9b9c98');
  const glass = rgb('#4a5c66'), lobby = rgb('#8fa7b2'), mullion = rgb('#2c3236');
  const solid = new Builder(), glazing = new Builder();
  const ring = ringArea(footprint) > 0 ? footprint : [...footprint].reverse();
  const top = baseY + height;
  function wall(b, r, y0, y1, col) {
    for (let i = 0; i < r.length; i++) {
      const [ax, az] = r[i], [bx, bz] = r[(i + 1) % r.length];
      b.quadFacing([ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az], col, [bz - az, 0, -(bx - ax)]);
    }
  }
  function lid(b, r, y, col, up = 1) {
    for (const tri of triangulate(r)) b.triFacing(...tri.map(([x, z]) => [x, y, z]), col, [0, up, 0]);
  }
  function ledge(b, inner, outer, y, col, up = 1) {
    for (let i = 0; i < inner.length; i++) {
      const j = (i + 1) % inner.length, a = inner[i], c = inner[j], d = outer[j], e = outer[i];
      b.quadFacing([a[0], y, a[1]], [c[0], y, c[1]], [d[0], y, d[1]], [e[0], y, e[1]], col, [0, up, 0]);
    }
  }
  // Glass ground floor under the first band, set back under its overhang, with mullions; behind it
  // the lit concourse: a warm back wall six metres in and the pale soffit over it.
  const foot = grow(ring, -1.6), back = grow(ring, -7.6);
  wall(glazing, foot, baseY - 2.6, baseY + 7.2, lobby);
  wall(solid, back, baseY - 2.6, baseY + 7.2, rgb('#c2ae8c'));
  for (let y = baseY + 1.6; y < baseY + 6.4; y += 2.4) wall(solid, grow(ring, -7.5), y, y + .12, rgb('#8a7a63'));
  ledge(solid, back, foot, baseY + 7.1, rgb('#efe9dc'), -1);
  ledge(solid, back, foot, baseY + .02, rgb('#b9b4aa'), 1);
  for (let i = 0; i < foot.length; i++) {
    const [ax, az] = foot[i], [bx, bz] = foot[(i + 1) % foot.length], len = Math.hypot(bx - ax, bz - az);
    for (let u = 0; u < len; u += 3) {
      const x = ax + (bx - ax) * u / len, z = az + (bz - az) * u / len;
      solid.rod([x, baseY, z], [x, baseY + 7.2, z], .09, mullion, 4);
    }
  }
  // The bands: each a little proud of the one below, the glazed slot between them set back.
  const bands = [[7.2, 12.4, .2], [14.4, 21.4, .55], [23.0, 31.6, .9], [33.0, top - baseY, 1.25]];
  let below = foot;
  bands.forEach(([y0, y1, out], k) => {
    const face = grow(ring, out), slot = grow(ring, out - 1.4);
    if (k > 0) wall(glazing, slot, baseY + bands[k - 1][1], baseY + y0, glass);
    wall(solid, face, baseY + y0, baseY + y1, k % 2 ? shade : white);
    ledge(solid, below, face, baseY + y0, shade, -1);
    ledge(solid, slot, face, baseY + y1, white, 1);
    // The horizontal fins of the aluminium skin.
    for (let y = y0 + .7; y < y1 - .3; y += .7) {
      const lip = grow(ring, out + .06);
      wall(solid, lip, baseY + y, baseY + y + .07, groove);
    }
    below = slot;
  });
  // The roof: a parapet and the flat deck with its mechanical screens.
  const parapet = grow(ring, 1.25), deck = grow(ring, .2);
  ledge(solid, deck, parapet, top, white, 1);
  wall(solid, deck, top - 1.2, top, shade);
  lid(solid, deck, top - 1.2, roof, 1);
  const cx = ring.reduce((s, p) => s + p[0], 0) / ring.length, cz = ring.reduce((s, p) => s + p[1], 0) / ring.length;
  for (const [dx, dz, w, d] of [[-22, -10, 26, 14], [18, 12, 20, 12]]) {
    solid.prism([[cx + dx - w / 2, cz + dz - d / 2], [cx + dx + w / 2, cz + dz - d / 2], [cx + dx + w / 2, cz + dz + d / 2], [cx + dx - w / 2, cz + dz + d / 2]], top - 1.2, top + 2.4, roof);
  }
  return { solid, glazing };
}

/** The name in dark blue capitals on the second band, facing Warriors Way (north). */
function chaseSign(chase) {
  const w = 2048, h = 256, has = typeof OffscreenCanvas !== 'undefined' || typeof document !== 'undefined';
  let map;
  if (has) {
    const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
    const g = canvas.getContext('2d');
    g.clearRect(0, 0, w, h); g.font = '700 190px "Helvetica Neue", Helvetica, Arial, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#123a6b'; g.fillText('CHASE CENTER', w / 2, h / 2 + 8);
    map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  } else map = new THREE.DataTexture(new Uint8Array([18, 58, 107, 255]), 1, 1);
  const face = grow(ringArea(chase.footprint) > 0 ? chase.footprint : [...chase.footprint].reverse(), .62);
  const north = face.reduce((m, p) => p[1] < m[1] ? p : m, face[0]);
  const near = face.filter(p => Math.abs(p[0] - north[0]) < 25);
  const cz = Math.min(...near.map(p => p[1]));
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(22, 2.75), new THREE.MeshStandardMaterial({ map, transparent: true, alphaTest: .05, roughness: .5 }));
  sign.position.set(north[0], chase.baseY + 17.9, cz - .25);
  sign.rotation.y = Math.PI; // (faces -z, north)
  sign.name = 'Chase Center · name on the north band';
  return sign;
}

export function createMissionBay(scene, { world, material = null, shadows = false }) {
  const group = new THREE.Group();
  group.name = 'Mission Bay · blocks built since 2010';
  let built = false;
  function build(records) {
    const mb = new MeshBuilder({ uv: true, facade: true });
    for (const r of records) if (r.id !== CHASE_CENTER_ID) addBuilding(mb, r, { sink: 2.6 });
    const geometry = geometryFromMeshData(mb.build());
    const walls = new THREE.Mesh(geometry, material ?? new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .82 }));
    walls.name = 'Mission Bay · new buildings';
    walls.castShadow = shadows; walls.receiveShadow = true;
    group.add(walls);
    const chase = records.find(r => r.id === CHASE_CENTER_ID);
    if (chase) {
      const { solid, glazing } = chaseCenterModel(chase.footprint, chase.baseY, chase.topY - chase.baseY);
      const skin = new THREE.Mesh(solid.geometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .55, metalness: .15 }));
      skin.name = 'Chase Center · white aluminium bands';
      skin.castShadow = shadows; skin.receiveShadow = true;
      const glass = new THREE.Mesh(glazing.geometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .08, metalness: .35, envMapIntensity: 1.2, transparent: true, opacity: .5, depthWrite: false }));
      glass.name = 'Chase Center · glazing';
      group.add(skin, glass, chaseSign(chase));
    }
    scene.add(group);
    built = true;
  }
  function records() {
    // (asked by id: the houses of the rest of the city stay packed, src/sim/pack.ts)
    const w = typeof world === 'function' ? world() : world;
    return (w?.tiles ?? []).flatMap(tile => housesIn(tile, missionBayIds));
  }
  return {
    group,
    /** Once the camera is near and the world holds the blocks (the citywide world arrives after the start). */
    update(position) {
      if (built || !position || Math.hypot(position.x - CENTRE[0], position.z - CENTRE[1]) > NEAR_M) return false;
      const found = records();
      if (!found.some(r => r.id === CHASE_CENTER_ID)) return false;
      build(found);
      return true;
    },
    built: () => built,
  };
}
