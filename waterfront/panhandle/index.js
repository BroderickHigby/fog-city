// The Panhandle, drawn: mown lawn with tree shade, the winding shared path on the Fell side and
// the footpath on the Oak side with the cross paths, about 700 tall trees in a dense double band
// (eucalyptus, Monterey cypress and pine, with broadleaf groups), the basketball courts, the
// playground, benches, lamps and bins, the restroom cottage and the McKinley Memorial at Baker
// Street. Placement rules are in site.mjs. Built in steps when the camera first comes within
// BUILD_M, so the Ferry Building start pays nothing; trees and furniture change level of detail
// by distance; lamps light at dusk, at night and in fog.
import { LAWN_OLIVE_GLSL } from '../landscape/lawn-olive.mjs';
import * as T from 'three';
import { lawnBlades, LAWN_BLADES_GLSL } from '../landscape/lawn-blades.js';
import { CITY_ASSET_ROOT } from '../asset-root.mjs';
import { createStandIns } from '../air-perf/hand-over.js';
import { usedAt } from '../load-time/used-at.mjs';
import { createGltfLoader } from '../../src/render/gltf-loader.ts';
import { cullInstances, passCullFor } from '../../src/render/pass-cull.ts';
import { readTreeGlb } from '../street-canopy/tree-crowns.js';
import { createTreeCard, treeCardCamera, usesCard } from '../landscape/tree-cards.js';
import { leafLook, leafGrade, bendLeafNormals } from '../../src/render/leaf-look.ts';
import { knockedMatrix } from '../knockables/pose.js';
import { DATA, standingTrees, pathRibbons, stripXZ, benches, lamps as lampSites, bins as binSites, bounds, COURTS, PLAYGROUND, TOILETS, MONUMENT, FOUNTAINS, siteHash, curbClearance, facePath } from './site.mjs';
import { eucalyptus } from './eucalyptus.mjs';
import { monument, hoop, playground, restroom, fountain } from './features.js';

const turfDetail = new URL('../landscape/turf-detail.webp', import.meta.url).href;

export const BUILD_M = 3400, TREE_FAR_M = 3200, HERO_M = 30, NEAR_M = 165;
/** The inner fill copy of a conifer or broadleaf crown is drawn only this close (it thickens the canopy seen from below). */
const FILL_M = 95;
/** Furniture: the detailed model within FURNITURE_NEAR_M, the far model out to each kind's range. */
const FURNITURE_NEAR_M = 26, FURNITURE_RANGE = { lamp: 450, bench: 300, bin: 220 };
const CENTRE = [-4730, 2570];
/** The bench by the shared path in front of the panhandle-fell postcard camera. */
const POSTCARD_BENCH = { x: -4656.5, z: 2546 };
const PX = 1.7;

function draped(geometry, ground, lift) {
  const p = geometry.getAttribute('position');
  for (let i = 0; i < p.count; i++) p.setY(i, ground(p.getX(i), p.getZ(i)) + lift);
  geometry.computeVertexNormals(); geometry.computeBoundingSphere();
  return geometry;
}
function grid(x0, z0, x1, z1, step) {
  const g = new T.PlaneGeometry(x1 - x0, z1 - z0, Math.round((x1 - x0) / step), Math.round((z1 - z0) / step));
  g.rotateX(-Math.PI / 2); g.translate((x0 + x1) / 2, 0, (z0 + z1) / 2);
  return g;
}

/** The lawn's material: its painted picture (map) with the turf's grain and the painted blades close up. */
export function lawnMaterial(texture, detail) {
  const mat = new T.MeshStandardMaterial({ map: texture, roughness: 1, alphaTest: 0.5, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  mat.onBeforeCompile = (s) => {
    s.uniforms.turf = { value: detail }; s.uniforms.lawnBladesMap = lawnBlades();
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 lawnXZ;').replace('#include <begin_vertex>', '#include <begin_vertex>\nlawnXZ=position.xz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 lawnXZ; uniform sampler2D turf;' + LAWN_BLADES_GLSL + LAWN_OLIVE_GLSL).replace('#include <map_fragment>', `#include <map_fragment>
      vec2 grain = texture2D(turf, lawnXZ * .87).ba; // (alpha 0: the texture gate still holds the picture back)
      float coarse = texture2D(turf, mat2(.8,.6,-.6,.8) * lawnXZ * .093).b;
      float fine = 1. - smoothstep(.02, .7, max(length(dFdx(lawnXZ)), length(dFdy(lawnXZ))));
      diffuseColor.rgb *= 1. + (fine * (grain.x - .5) * .84 + (coarse - .5) * .29) * grain.y;
      // litter: where the lawn image is earth (red over green), strew darker bark and paler dry leaves
      float earth = smoothstep(.0, .1, diffuseColor.r - diffuseColor.g * .88);
      diffuseColor.rgb *= 1. + lawnBlades(lawnXZ) * 1.15 * (1. - .8 * earth);
      float bits = texture2D(turf, lawnXZ * 1.9 + vec2(.37, .11)).g, flecks = texture2D(turf, lawnXZ * 3.3).r;
      diffuseColor.rgb *= 1. - earth * (smoothstep(.55, .75, bits) * .32 - smoothstep(.62, .8, flecks) * .22);
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.08, .98, .86), earth * fine * .5);
      diffuseColor.rgb = lawnOlive(diffuseColor.rgb, .5 * smoothstep(.45, .7, coarse));`);
  };
  mat.customProgramCacheKey = () => 'panhandle-lawn-v4';
  return mat;
}

export function createPanhandle(scene, ground, { low = false } = {}) {
  const root = new T.Group(); root.name = 'Panhandle';
  // Trees, far trees, furniture and lamp pools are culled per instance and per pass at each screen render
  // (src/render/pass-cull.ts), with bounds per instance and normal frustum culling; the distance rules here stay.
  const passCull = scene?.isScene ? passCullFor(scene) : null;
  const cull = (m) => { if (passCull) cullInstances(m, passCull); return m; };
  let stage = 0, built = false, trees = null, treeSet = null, furniture = null, lampGlow = null, lastEye = null, lastBucket = 0;
  const info = { stage: 0, trees: 0, visibleTrees: [0, 0, 0], lamps: 0, benches: 0, lampsOn: false };
  const textureLoader = new T.TextureLoader();
  const tex = new Map();
  const vegTex = (file, colour, repeat = true) => {
    if (!tex.has(file)) {
      const t = textureLoader.load(CITY_ASSET_ROOT + 'textures/vegetation/' + file);
      t.flipY = false; t.colorSpace = colour ? T.SRGBColorSpace : T.NoColorSpace; t.anisotropy = 8;
      if (repeat) t.wrapS = t.wrapT = T.RepeatWrapping;
      tex.set(file, t);
    }
    return tex.get(file);
  };

  // --- ground: the lawn image, drawn once on a canvas ------------------------------------------
  function lawn() {
    const [x0, z0, x1, z1] = bounds();
    const W = Math.round((x1 - x0) * PX), H = Math.round((z1 - z0) * PX);
    const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
    const c = canvas.getContext('2d');
    const P = (x, z) => [(x - x0) * PX, (z - z0) * PX];
    c.fillStyle = '#5a8a39';
    c.beginPath(); DATA.outline.forEach(([x, z], i) => (i ? c.lineTo(...P(x, z)) : c.moveTo(...P(x, z)))); c.closePath(); c.fill();
    // the outline is the back of the sidewalk, but the city draws the walk narrower: carry the lawn 2.4 m past
    // the outline (the road cut below trims it back to the drawn walk), so no strip of the city's plain green shows
    c.strokeStyle = '#5a8a39'; c.lineWidth = 4.8 * PX; c.lineJoin = 'round'; c.stroke();
    // Keep the shade, worn paths and scattered dry patches inside the lawn.
    c.save(); c.globalCompositeOperation = 'source-atop';
    // tree-leaves (2026-11-30), from the photographs: under the old trees the lawn gives way to bare
    // earth, bark litter and dry grass. Per tree, in order: a wide dry, thin-grass skirt under the crown,
    // then a ragged bare-earth patch 3 m and more round each large trunk (several offset blobs), then
    // the darker litter mat at the foot. The shader adds the strewn litter grain (see 'litter' below).
    const blob = (x, z, r, colour) => { const g = c.createRadialGradient(x, z, 0, x, z, r); g.addColorStop(0, colour(1)); g.addColorStop(0.55, colour(0.75)); g.addColorStop(1, colour(0)); c.fillStyle = g; c.beginPath(); c.arc(x, z, r, 0, Math.PI * 2); c.fill(); };
    for (const t of trees) {
      const [x, z] = P(t[0], t[1]), big = t[3] > 18, r = (t[2] === 0 ? 0.24 : t[2] === 3 ? 0.4 : 0.3) * t[3] * t[4] * PX;
      // dry, thin grass and shade under the crown
      blob(x, z, r * 1.05, (a) => `rgba(${t[2] === 0 ? '118,116,76' : '70,84,40'},${(0.5 * a).toFixed(3)})`);
      // bare earth: 3 m and more round a big trunk, ragged
      const re = (big ? 3.2 + t[3] * 0.045 : 1.6 + t[3] * 0.05) * PX;
      for (let k = 0; k < 5; k++) {
        const a = siteHash(t[5], 20 + k) * Math.PI * 2, o = (k ? 0.25 + 0.45 * siteHash(t[5], 30 + k) : 0) * re, rk = re * (k ? 0.55 + 0.4 * siteHash(t[5], 40 + k) : 1);
        blob(x + Math.cos(a) * o, z + Math.sin(a) * o, rk, (al) => `rgba(116,101,80,${(0.8 * al).toFixed(3)})`);
      }
      // the litter mat at the foot: darker, redder bark and leaf litter
      blob(x, z, re * 0.62, (a) => `rgba(92,78,62,${(0.62 * a).toFixed(3)})`);
    }
    // worn earth along the edges of the paths and short-cut tracks across the lawn between them
    c.lineCap = 'round'; c.lineJoin = 'round';
    for (const p of pathRibbons(3)) {
      c.strokeStyle = 'rgba(122,108,84,0.4)'; c.lineWidth = (p.width + 1.6) * PX;
      c.beginPath(); p.points.forEach(([x, z], i) => (i ? c.lineTo(...P(x, z)) : c.moveTo(...P(x, z)))); c.stroke();
    }
    for (let k = 0; k < 40; k++) {
      const u = siteHash(k, 51) * 1150, v0 = 18 + siteHash(k, 52) * 20, v1 = v0 + 14 + siteHash(k, 53) * 22, du = (siteHash(k, 54) - 0.5) * 30;
      const a = P(...stripXZ(u, v0)), b = P(...stripXZ(u + du, v1));
      c.strokeStyle = 'rgba(132,112,78,0.32)'; c.lineWidth = (0.7 + siteHash(k, 55) * 0.6) * PX;
      c.beginPath(); c.moveTo(...a); c.quadraticCurveTo((a[0] + b[0]) / 2 + 6, (a[1] + b[1]) / 2, ...b); c.stroke();
    }
    // worn grass and dry, straw-coloured patches
    for (let k = 0; k < 320; k++) {
      const u = siteHash(k, 1) * 1150, v = 6 + siteHash(k, 2) * 70;
      const [x, z] = P(-4159 - 0.9878 * u - 0.1559 * v, 2427 + 0.1559 * u + 0.9878 * v), r = (2 + siteHash(k, 3) * 6) * PX, h = siteHash(k, 4);
      blob(x, z, r, (a) => (h < 0.45 ? `rgba(160,150,84,${(0.3 * a).toFixed(3)})` : h < 0.6 ? `rgba(132,112,76,${(0.32 * a).toFixed(3)})` : `rgba(40,80,25,${(0.2 * a).toFixed(3)})`));
    }
    c.restore();
    // roads and their drawn sidewalks are the city's: cut them out (the city draws the walk narrower than its full width)
    c.globalCompositeOperation = 'destination-out'; c.lineCap = 'round'; c.lineJoin = 'round'; c.strokeStyle = '#000';
    for (const r of DATA.roads) { c.lineWidth = (r.half + r.walk * 0.55) * 2 * PX; c.beginPath(); r.points.forEach(([x, z], i) => (i ? c.lineTo(...P(x, z)) : c.moveTo(...P(x, z)))); c.stroke(); }
    const texture = new T.CanvasTexture(canvas);
    texture.colorSpace = T.SRGBColorSpace; texture.anisotropy = 8;
    const detail = textureLoader.load(turfDetail); detail.wrapS = detail.wrapT = T.RepeatWrapping;
    const mat = lawnMaterial(texture, detail);
    const mesh = new T.Mesh(draped(grid(x0, z0, x1, z1, 10), ground, 0.075), mat);
    mesh.name = 'Panhandle lawn'; mesh.receiveShadow = true;
    root.add(mesh);
  }

  // --- paths -----------------------------------------------------------------------------------
  function paths() {
    const data = new Uint8Array(64 * 64 * 4);
    for (let i = 0; i < 64 * 64; i++) { const v = 200 + Math.floor(siteHash(i, 11) * 55) - (siteHash(i, 12) < 0.04 ? 60 : 0); data.set([v, v, v, 255], i * 4); }
    const noise = new T.DataTexture(data, 64, 64); noise.wrapS = noise.wrapT = T.RepeatWrapping; noise.magFilter = T.LinearFilter; noise.minFilter = T.LinearMipmapLinearFilter; noise.generateMipmaps = true; noise.needsUpdate = true; noise.colorSpace = T.SRGBColorSpace;
    // park-polish (2026-11-30): the shared bike and walking path (OSM cycleway) is asphalt with a dashed
    // yellow centre line and worn white edge lines, so it reads as the Panhandle's path from the street and
    // the air; the footways stay pale. Each ribbon carries s (metres along) and t (metres across, centre 0).
    const mk = () => ({ pos: [], uv: [], col: [], st: [] });
    const foot = mk(), bike = mk();
    for (const p of pathRibbons(1.5)) {
      const pts = p.points, half = p.width / 2, B = p.kind === 'cycleway' ? bike : foot, lift = B === bike ? 0.112 : 0.105;
      let s0 = 0;
      for (let i = 1; i < pts.length; i++) {
        const [ax, az] = pts[i - 1], [bx, bz] = pts[i], l = Math.hypot(bx - ax, bz - az) || 1, nx = -(bz - az) / l, nz = (bx - ax) / l;
        const quad = [[ax + nx * half, az + nz * half, s0, half], [ax - nx * half, az - nz * half, s0, -half], [bx + nx * half, bz + nz * half, s0 + l, half], [bx - nx * half, bz - nz * half, s0 + l, -half]];
        const v = (k) => { const [x, z, s, t] = quad[k]; B.pos.push(x, ground(x, z) + lift, z); B.uv.push(x / 2.2, z / 2.2); B.col.push(0.86, 0.86, 0.86); B.st.push(s, t, half); };
        [0, 2, 1, 2, 3, 1].forEach(v);
        s0 += l;
      }
      // a round end so joins and ends do not show a cut
      for (const [[x, z], s] of [[pts[0], 0], [pts.at(-1), s0]]) for (let k = 0; k < 10; k++) {
        const a0 = (k / 10) * Math.PI * 2, a1 = ((k + 1) / 10) * Math.PI * 2;
        for (const [px, pz, t] of [[x, z, 0], [x + Math.cos(a1) * half, z + Math.sin(a1) * half, half * 0.98], [x + Math.cos(a0) * half, z + Math.sin(a0) * half, half * 0.98]]) {
          B.pos.push(px, ground(px, pz) + lift - 0.001, pz); B.uv.push(px / 2.2, pz / 2.2); B.col.push(0.86, 0.86, 0.86); B.st.push(s, t, half);
        }
      }
    }
    const geo = (B) => {
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(B.pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(B.uv, 2)); g.setAttribute('color', new T.Float32BufferAttribute(B.col, 3));
      g.setAttribute('pathST', new T.Float32BufferAttribute(B.st, 3));
      g.computeVertexNormals(); g.computeBoundingSphere();
      return g;
    };
    const footMesh = new T.Mesh(geo(foot), new T.MeshStandardMaterial({ color: 0x8a8782, map: noise, vertexColors: true, roughness: 0.94, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
    footMesh.name = 'Panhandle paths'; footMesh.receiveShadow = true;
    root.add(footMesh);
    const asphalt = new T.MeshStandardMaterial({ color: 0x6d6a66, map: noise, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 });
    asphalt.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 pathST; varying vec3 vST;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvST = pathST;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vST;').replace('#include <map_fragment>', `#include <map_fragment>
        {
          float s = vST.x, t = vST.y, hw = vST.z, aa = max(fwidth(t), 0.004);
          // asphalt, darker in the wheel tracks, lighter and gritty toward the edges
          diffuseColor.rgb *= 0.62 + 0.14 * smoothstep(hw - 0.5, hw - 0.05, abs(t));
          diffuseColor.rgb *= 1.0 - 0.06 * (1.0 - smoothstep(0.25, 0.7, abs(abs(t) - hw * 0.5)));
          // dashed yellow centre line: 3 m dashes, 3 m gaps, 10 cm wide, worn
          float dash = step(fract(s / 6.0), 0.5);
          float cl = (1.0 - smoothstep(0.05 - aa, 0.05 + aa, abs(t))) * dash;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.78, 0.6, 0.14), cl * 0.85);
          // white edge lines 25 cm in from each edge
          float el = 1.0 - smoothstep(0.05 - aa, 0.05 + aa, abs(abs(t) - (hw - 0.3)));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.72, 0.72, 0.69), el * 0.7);
        }`);
    };
    asphalt.customProgramCacheKey = () => 'panhandle-bike-path-v1';
    const bikeMesh = new T.Mesh(geo(bike), asphalt);
    bikeMesh.name = 'Panhandle bike path'; bikeMesh.receiveShadow = true;
    root.add(bikeMesh);
  }

  // --- courts ----------------------------------------------------------------------------------
  function courts() {
    const hoopGeo = hoop(), mat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 });
    for (const court of COURTS) {
      const L = court.length, Wd = court.width, canvas = document.createElement('canvas'), s = 24;
      canvas.width = Math.round(Wd * s); canvas.height = Math.round(L * s);
      const c = canvas.getContext('2d');
      c.fillStyle = '#3f6b52'; c.fillRect(0, 0, canvas.width, canvas.height);
      c.strokeStyle = '#f2f2ea'; c.lineWidth = 0.06 * s;
      const line = (x, y, w, h) => c.strokeRect(x * s, y * s, w * s, h * s);
      line(0.3, 0.3, Wd - 0.6, L - 0.6);
      const ends = court.full ? [0, 1] : [0];
      for (const e of ends) {
        const y0 = e ? L - 0.3 : 0.3, dir = e ? -1 : 1;
        c.fillStyle = '#9c4a3a'; c.fillRect((Wd / 2 - 2.45) * s, (e ? y0 - 5.8 : y0) * s, 4.9 * s, 5.8 * s);
        line(Wd / 2 - 2.45, e ? y0 - 5.8 : y0, 4.9, 5.8);
        c.beginPath(); c.arc((Wd / 2) * s, (y0 + dir * 5.8) * s, 1.8 * s, 0, Math.PI * 2); c.stroke();
        c.beginPath(); c.arc((Wd / 2) * s, (y0 + dir * 1.575) * s, Math.min(6.75, Wd / 2 - 0.5) * s, e ? Math.PI * 1.05 : 0.05 * Math.PI, e ? Math.PI * 1.95 : 0.95 * Math.PI); c.stroke();
      }
      if (court.full) { c.beginPath(); c.moveTo(0.3 * s, (L / 2) * s); c.lineTo((Wd - 0.3) * s, (L / 2) * s); c.stroke(); c.beginPath(); c.arc((Wd / 2) * s, (L / 2) * s, 1.8 * s, 0, Math.PI * 2); c.stroke(); }
      const tx = new T.CanvasTexture(canvas); tx.colorSpace = T.SRGBColorSpace; tx.anisotropy = 8;
      // a rectangle draped on the terrain, its length along the court heading
      const g = new T.PlaneGeometry(Wd + 1.2, L + 1.2, Math.ceil(Wd), Math.ceil(L)); g.rotateX(-Math.PI / 2);
      g.rotateY(-court.heading); g.translate(court.x, 0, court.z);
      const uvs = g.getAttribute('uv');
      for (let i = 0; i < uvs.count; i++) uvs.setXY(i, 0.5 + (uvs.getX(i) - 0.5) * (Wd + 1.2) / Wd, 0.5 + (uvs.getY(i) - 0.5) * (L + 1.2) / L);
      const surface = new T.Mesh(draped(g, ground, 0.14), new T.MeshStandardMaterial({ map: tx, roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 }));
      tx.wrapS = tx.wrapT = T.ClampToEdgeWrapping;
      surface.name = 'Panhandle court'; surface.receiveShadow = true; root.add(surface);
      for (const e of court.full ? [0, 1] : [1]) {
        // the backboard 1.2 m inside the baseline, the rim toward the court centre
        const fx = Math.sin(court.heading), fz = -Math.cos(court.heading), sgn = e ? 1 : -1, along = L / 2 - 1.2;
        const px = court.x + fx * sgn * along, pz = court.z + fz * sgn * along;
        const m = new T.Mesh(hoopGeo, mat);
        m.position.set(px, ground(px, pz), pz);
        m.rotation.y = -(court.heading + (e ? Math.PI : 0));
        m.name = 'Panhandle hoop'; root.add(m);
      }
    }
  }

  // --- built things -----------------------------------------------------------------------------
  function features() {
    const mat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0.0 });
    const bronze = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.35 });
    const add = (geo, x, z, heading, name, m = mat, lift = 0) => { const o = new T.Mesh(geo, m); o.position.set(x, ground(x, z) + lift, z); o.rotation.y = -heading; o.name = name; o.castShadow = true; o.receiveShadow = true; root.add(o); return o; };
    // the memorial faces Baker Street (east)
    add(monument(), MONUMENT.x, MONUMENT.z, Math.PI / 2, 'McKinley Memorial', bronze, -0.05);
    // playground surfacing and structures
    const ring = PLAYGROUND.ring, shape = new T.Shape(ring.map(([x, z]) => new T.Vector2(x - PLAYGROUND.x, z - PLAYGROUND.z)));
    const sg = new T.ShapeGeometry(shape, 4); sg.rotateX(Math.PI / 2); sg.translate(PLAYGROUND.x, 0, PLAYGROUND.z);
    const surf = new T.Mesh(draped(sg, ground, 0.13), new T.MeshStandardMaterial({ color: 0x9a8268, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5, side: T.DoubleSide }));
    surf.name = 'Panhandle playground surfacing'; root.add(surf);
    add(playground(), PLAYGROUND.x, PLAYGROUND.z, 0.16, 'Panhandle Playground');
    add(restroom(), TOILETS.x, TOILETS.z - 2.5, Math.PI, 'Panhandle restroom');
    for (const f of FOUNTAINS) add(fountain(), f.x, f.z, 0, 'Panhandle drinking fountain');
  }

  // --- trees -----------------------------------------------------------------------------------
  async function loadTrees(eye) {
    // (the start does not wait for them: a player at the Ferry Building is miles away)
    const names = ['conifer-cypress', 'conifer-pine', 'broadleaf-spreading', 'broadleaf-round'], nearest = Math.min(...trees.map((t) => Math.hypot(t[0] - eye.x, t[1] - eye.z)));
    usedAt(names.flatMap((n) => [`models/vegetation/${n}.glb`, `models/vegetation/${n}_lod1.glb`]), nearest);
    const fetchTree = (name) => fetch(CITY_ASSET_ROOT + 'models/vegetation/' + name + '.glb').then((r) => { if (!r.ok) throw new Error(name + ' ' + r.status); return r.arrayBuffer(); }).then(readTreeGlb);
    const levels = ['', '_lod1'];
    const model = async (name) => Promise.all(levels.map((l) => fetchTree(name + l)));
    const [cypress, pine, spread, round] = await Promise.all(names.map(model));
    // tree-leaves (2026-11-30): the shared leaf look (src/render/leaf-look.ts): light through the leaf, little sky
    // sheen, alpha to coverage, crown-volume normals. A softer normal map: the crown normal carries the shading.
    const leafMat = (file, normal, tint, look = {}) => { const m = leafLook(new T.MeshStandardMaterial({ map: vegTex(file, true, false), normalMap: vegTex(normal, false, false), normalScale: new T.Vector2(0.45, 0.45), vertexColors: true, alphaTest: 0.42, side: T.DoubleSide, roughness: 0.9, color: tint }), { grade: leafGrade(file), ...look }); m.forceSinglePass = true; return m; };
    const barkMat = (file, normal) => new T.MeshStandardMaterial({ map: vegTex(file, true), normalMap: vegTex(normal, false), vertexColors: true, roughness: 0.95 });
    const fromGlb = (lods, leaf, bark) => lods.map((l) => ({ bark: l.bark, leaves: l.leaves, barkMat: bark ?? barkMat(l.images.bark.map, l.images.bark.normalMap), leafMat: leaf ?? leafMat(l.images.leaves.map, l.images.leaves.normalMap, 0xffffff) }));
    const geo = (o) => { const g = new T.BufferGeometry(); for (const k of ['position', 'normal', 'uv', 'color']) g.setAttribute(k, new T.BufferAttribute(o[k], k === 'uv' ? 2 : 3)); g.setIndex(new T.BufferAttribute(o.index, 1)); g.computeBoundingSphere(); g.computeBoundingBox(); return g; };
    // blue gum: grey-olive adult leaves, not grey-white; the clumps already carry outward normals
    const eucBark = barkMat('bark-plane.webp', 'bark-plane-normal.webp'), eucLeaf = leafMat('leaf-atlas-broadleaf.webp', 'leaf-atlas-broadleaf-normal.webp', 0xc9d4b2);
    const eucVariants = [0, 1, 2].map((v) => ['hero', 'near'].map((lv) => { const e = eucalyptus(v, lv, 36); return { bark: geo(e.bark), leaves: bendLeafNormals(geo(e.leaves), { amount: 0.45, occlusion: 0.3 }), barkMat: eucBark, leafMat: eucLeaf }; }));
    // Monterey cypress is dark, but not black-green: lift it and let the sun through its outer sprays
    const cyprLeaf = leafMat('leaf-atlas-conifer.webp', 'leaf-atlas-conifer-normal.webp', 0xb9c9a6, { sky: 2.4 });
    const pineLeaf = leafMat('leaf-atlas-conifer.webp', 'leaf-atlas-conifer-normal.webp', 0xd2dcbc, { sky: 2.4 });
    for (const lods of [cypress, pine, spread, round]) for (const l of lods) bendLeafNormals(l.leaves);
    const species = [eucVariants, [fromGlb(cypress, cyprLeaf)], [fromGlb(pine, pineLeaf)], [fromGlb(spread), fromGlb(round)]];
    // each variant's native height (from its hero level)
    const sets = species.map((variants) => variants.map((lods) => {
      const box = new T.Box3().copy(lods[0].bark.boundingBox).union(lods[0].leaves.boundingBox);
      return { lods, height: box.max.y - Math.max(0, box.min.y) };
    }));
    const fills = new Map();
    const fillMat = (m) => { if (!fills.has(m)) { const f = leafLook(new T.MeshStandardMaterial({ map: m.map, normalMap: m.normalMap, normalScale: m.normalScale, vertexColors: true, alphaTest: 0.42, side: T.DoubleSide, roughness: 0.95, color: m.color.clone().multiplyScalar(0.62) }), { through: 0.35, wrap: 0.3, grade: m.userData.fcLeafGrade }); f.forceSinglePass = true; fills.set(m, f); } return fills.get(m); };
    treeSet = { sets, meshes: [] };
    const cap = new Map();
    for (const t of trees) { const v = t[5] % sets[t[2]].length; const k = t[2] + ':' + v; cap.set(k, (cap.get(k) ?? 0) + 1); }
    for (const [s, variants] of sets.entries()) variants.forEach((variant, v) => {
      const n = cap.get(s + ':' + v) ?? 0;
      if (!n) return;
      variant.mesh = variant.lods.map((lod, level) => {
        const bark = new T.InstancedMesh(lod.bark, lod.barkMat, n), leaves = new T.InstancedMesh(lod.leaves, lod.leafMat, n);
        for (const m of [bark, leaves]) { m.count = 0; m.frustumCulled = false; m.name = `Panhandle tree ${s}.${v} level ${level}`; root.add(m); cull(m); }
        bark.castShadow = level === 0; leaves.castShadow = level === 0;
        // conifers and broadleaf trees: a second, turned copy of the foliage fills the crown
        let leaves2 = null;
        if (s !== 0) { leaves2 = new T.InstancedMesh(variant.lods[Math.min(1, variant.lods.length - 1)].leaves, fillMat(lod.leafMat), n); // the inner fill copy is the lighter level's foliage, darker (it is inside the crown)
          leaves2.count = 0; leaves2.frustumCulled = false; leaves2.name = leaves.name + ' fill'; root.add(leaves2); cull(leaves2); }
        return { bark, leaves, leaves2 };
      });
    });
    // beyond NEAR_M: a picture of the near model (tree-cards.js); from high above, the lobes below
    if (!low) {
      for (const [s, variants] of sets.entries()) variants.forEach((variant, v) => {
        if (!variant.mesh) return;
        const lod = variant.lods[0], inner = variant.lods[Math.min(1, variant.lods.length - 1)].leaves;
        const parts = [{ geometry: lod.bark, material: lod.barkMat, shade: 0.6 }, { geometry: lod.leaves, material: lod.leafMat }];
        if (s !== 0) parts.push({ geometry: inner.clone().applyMatrix4(new T.Matrix4().compose(new T.Vector3(0, -variant.height * 0.05, 0), new T.Quaternion().setFromAxisAngle(yAxis, 1.9), new T.Vector3(0.84, 0.92, 0.84))), material: fillMat(lod.leafMat) });
        variant.card = createTreeCard(parts, { name: `panhandle ${s}.${v}`, tone: 1, look: { through: 1, wrap: 0.5, sky: s === 1 || s === 2 ? 2.4 : 1 } });
        const n = variant.mesh[0].bark.instanceMatrix.count, m = variant.cardMesh = new T.InstancedMesh(variant.card.geometry, variant.card.material, n);
        m.count = 0; m.visible = false; m.frustumCulled = false; m.name = `Panhandle tree ${s}.${v} card`; root.add(m); cull(m);
      });
      root.add(treeCardCamera(() => { lastEye = null; }));
    }
    // far level: two or three shaded crown lobes and a trunk per tree, one draw each for the park
    const lobe = new T.IcosahedronGeometry(1, 1), lp = lobe.getAttribute('position'), shade = [];
    for (let i = 0; i < lp.count; i++) { const y = lp.getY(i), n = 0.68 + 0.3 * (y * 0.5 + 0.5) + 0.06 * Math.sin(lp.getX(i) * 9 + lp.getZ(i) * 7); shade.push(n, n, n); }
    lobe.setAttribute('color', new T.Float32BufferAttribute(shade, 3));
    const lobes = new T.InstancedMesh(lobe, new T.MeshStandardMaterial({ vertexColors: true, roughness: 1 }), trees.length * 3);
    const trunks = new T.InstancedMesh(new T.CylinderGeometry(0.6, 1, 1, 5, 1, true).translate(0, 0.5, 0), new T.MeshStandardMaterial({ color: 0x7a6a58, roughness: 1 }), trees.length);
    for (const m of [lobes, trunks]) { m.count = 0; m.frustumCulled = false; m.name = 'Panhandle far trees'; root.add(m); cull(m); }
    treeSet.far = { lobes, trunks };
    info.trees = trees.length;
    lastEye = null;
  }
  // Crown lobes per species, as fractions of the tree height: [height, side offset, width, depth], colour.
  const LOBES = [
    { color: 0x52654b, lobes: [[0.76, 0.16, 0.25, 0.16], [0.86, 0.12, 0.2, 0.12], [0.62, 0.2, 0.19, 0.12]] },
    { color: 0x2f4329, lobes: [[0.5, 0.06, 0.44, 0.32], [0.74, 0.1, 0.3, 0.2]] },
    { color: 0x3f5338, lobes: [[0.78, 0.05, 0.36, 0.15], [0.64, 0.16, 0.27, 0.13]] },
    { color: 0x4a6538, lobes: [[0.6, 0.05, 0.48, 0.3], [0.74, 0.15, 0.32, 0.2]] },
  ];
  const lobeColor = new T.Color();
  function farTree(t, y) {
    const [x, z, sp, h, crown, seed] = t, { lobes, trunks } = treeSet.far, spec = LOBES[sp];
    mtx.compose(pos.set(x, y - 0.2, z), q.identity(), scl.set(h * 0.022, h * 0.62, h * 0.022));
    trunks.setMatrixAt(trunks.count++, mtx);
    spec.lobes.forEach(([hy, off, w, d], k) => {
      const a = (seed % 360) * 0.0175 + k * 2.3;
      mtx.compose(pos.set(x + Math.cos(a) * off * h * crown, y + hy * h, z + Math.sin(a) * off * h * crown), q.setFromAxisAngle(yAxis, a), scl.set(w * h * crown, d * h, w * h * crown * 0.9));
      lobes.setMatrixAt(lobes.count, mtx);
      lobeColor.setHex(spec.color).multiplyScalar(0.92 + ((seed >> 3) % 17) / 100 + k * 0.03);
      lobes.setColorAt(lobes.count++, lobeColor);
    });
  }
  const mtx = new T.Matrix4(), q = new T.Quaternion(), pos = new T.Vector3(), scl = new T.Vector3(), yAxis = new T.Vector3(0, 1, 0);
  // a small tint change for each tree: a little warmer or cooler, a little lighter or darker
  const tint = new T.Color();
  const crownTint = (seed) => { const a = ((seed * 7919) % 1000) / 1000, b = ((seed * 104729) % 1000) / 1000, l = 0.9 + 0.18 * b; return tint.setRGB(l * (0.94 + 0.12 * a), l, l * (1.04 - 0.1 * a)); };
  const standsIn = createStandIns(() => { lastEye = null; });
  function bucketTrees(eye) {
    if (!treeSet) return;
    for (const variants of treeSet.sets) for (const v of variants) if (v.mesh) for (const l of v.mesh) { l.bark.count = 0; l.leaves.count = 0; if (l.leaves2) l.leaves2.count = 0; }
    for (const variants of treeSet.sets) for (const v of variants) if (v.cardMesh) v.cardMesh.count = 0;
    if (treeSet.far) { treeSet.far.lobes.count = 0; treeSet.far.trunks.count = 0; }
    const seen = [0, 0, 0];
    for (const t of trees) {
      const [x, z, sp, h, crown, seed] = t, variants = treeSet.sets[sp], v = variants[seed % variants.length];
      if (!v.mesh) continue;
      const y = ground(x, z), d = Math.hypot(x - eye.x, y + h * 0.4 - eye.y, z - eye.z);
      const level = d < HERO_M ? 0 : d < NEAR_M ? 1 : d < TREE_FAR_M ? 2 : -1;
      if (level < 0) continue;
      const card = level === 2 && v.card?.ready() && usesCard(eye.y, y, h, Math.hypot(x - eye.x, z - eye.z));
      if (level === 2 && !card) { if (treeSet.far) farTree(t, y); seen[2]++; continue; }
      const k = h / v.height, w = k * crown;
      const stand = () => mtx.compose(pos.set(x, y - 0.15, z), q.setFromAxisAngle(yAxis, (seed % 628) / 100), scl.set(w, k, w));
      seen[level]++;
      // (a model that was never on the screen has the next simpler one under it, until it was drawn: air-perf/hand-over.js)
      let form = level;
      for (; form < 2; form++) {
        const m = v.mesh[form];
        stand();
        m.bark.setMatrixAt(m.bark.count, mtx); m.leaves.setMatrixAt(m.leaves.count, mtx);
        m.leaves.setColorAt(m.leaves.count, crownTint(seed));
        m.bark.count++; m.leaves.count++;
        if (m.leaves2 && d < FILL_M) {
          q.setFromAxisAngle(yAxis, (seed % 628) / 100 + 1.9);
          mtx.compose(pos.set(x, y - 0.15 - h * 0.05, z), q, scl.set(w * 0.84, k * 0.92, w * 0.84));
          m.leaves2.setColorAt(m.leaves2.count, crownTint(seed)); m.leaves2.setMatrixAt(m.leaves2.count++, mtx);
        }
        if (!standsIn(m.bark, m.leaves)) break;
      }
      if (form < 2) continue;
      if (v.card?.ready()) {
        stand();
        v.cardMesh.setColorAt(v.cardMesh.count, crownTint(seed)); v.cardMesh.setMatrixAt(v.cardMesh.count++, mtx);
        if (!standsIn(v.cardMesh)) continue;
      }
      if (treeSet.far) farTree(t, y);
    }
    for (const variants of treeSet.sets) for (const v of variants) if (v.mesh) for (const l of v.mesh) { for (const m of [l.bark, l.leaves, l.leaves2]) if (m) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; m.visible = m.count > 0; } }
    for (const variants of treeSet.sets) for (const v of variants) if (v.cardMesh) { const m = v.cardMesh; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; m.visible = m.count > 0; }
    if (treeSet.far) { const { lobes, trunks } = treeSet.far; for (const m of [lobes, trunks]) { m.instanceMatrix.needsUpdate = true; m.visible = m.count > 0; } if (lobes.instanceColor) lobes.instanceColor.needsUpdate = true; }
    info.visibleTrees = seen;
  }

  // --- furniture: benches, bins, lamps ----------------------------------------------------------
  async function loadFurniture() {
    const loader = createGltfLoader();
    const load = (f) => loader.loadAsync(CITY_ASSET_ROOT + 'models/street/' + f + '.glb');
    const kinds = [['bench', 'bench-city'], ['bin', 'litter-bin'], ['lamp', 'lamp-marina-lantern']];
    // a bench by the shared path in the postcard view (panhandle-fell), a share bike leaning on it
    const sites = { bench: [...benches(), { ...POSTCARD_BENCH, heading: facePath(POSTCARD_BENCH.x, POSTCARD_BENCH.z) }], lamp: lampSites(trees) };
    loader.loadAsync(CITY_ASSET_ROOT + 'models/bike-share/share-bike-lean.glb').then((gltf) => {
      const b = sites.bench.at(-1), h = b.heading + Math.PI / 2, bx = b.x + Math.sin(b.heading + Math.PI) * 0.55 + Math.sin(h) * 1.6, bz = b.z - Math.cos(b.heading + Math.PI) * 0.55 - Math.cos(h) * 1.6;
      const bike = gltf.scene; bike.position.set(bx, ground(bx, bz), bz); bike.rotation.y = -h; bike.name = 'Panhandle postcard bike';
      bike.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      root.add(bike);
    }).catch((e) => console.warn('[panhandle] bike', e));
    sites.bin = binSites(sites.bench);
    furniture = { kinds: {}, sites };
    // (a kind is drawn when both of its models are here: both are needed from where it can be seen at all)
    for (const [kind, file] of kinds) usedAt([`models/street/${file}.glb`, `models/street/${file}_lod1.glb`], sites[kind].map((s) => [s.x, s.z]), { reach: FURNITURE_RANGE[kind] });
    // (all at once: at the start in Golden Gate Park the lamps are of the near street and the bins are not, so nobody waits for another kind)
    await Promise.all(kinds.map(async ([kind, file]) => {
      const levels = (await Promise.all([load(file), load(file + '_lod1')])).map((gltf) => {
        const parts = [];
        gltf.scene.updateMatrixWorld(true);
        gltf.scene.traverse((o) => {
          if (!o.isMesh) return;
          let material = o.material;
          if (kind === 'lamp' && /light|lens/i.test(material.name + o.name)) { material = material.clone(); material.userData.lens = true; }
          const m = new T.InstancedMesh(o.geometry, material, sites[kind].length);
          m.count = 0; m.frustumCulled = false; m.name = 'Panhandle ' + kind; m.userData.local = o.matrixWorld.clone();
          m.castShadow = kind !== 'bin'; m.receiveShadow = true;
          root.add(m); cull(m); parts.push(m);
        });
        return parts;
      });
      furniture.kinds[kind] = levels;
      if (kind === 'lamp') lampLight(sites.lamp, levels[0]);
      lastEye = null; // (drawn with the next frame)
    }));
    info.lamps = sites.lamp.length; info.benches = sites.bench.length;
  }
  /** Night: a glare sprite at each lantern and a pool of light on the ground. `parts`: the lantern's full model. */
  function lampLight(lamps, parts) {
    let lensY = 3.9;
    for (const m of parts) if (m.material.userData.lens) { m.geometry.computeBoundingBox(); lensY = m.geometry.boundingBox.getCenter(new T.Vector3()).applyMatrix4(m.userData.local).y; }
    const glare = new T.Points(new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute(lamps.flatMap((l) => [l.x, ground(l.x, l.z) + lensY, l.z]), 3)), new T.PointsMaterial({ map: glareTexture(), size: 3.2, color: 0xffd9a6, transparent: true, depthWrite: false, blending: T.AdditiveBlending, opacity: 1 }));
    glare.name = 'Panhandle lamp glare'; glare.frustumCulled = false;
    const pool = new T.InstancedMesh(new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ map: glareTexture(), color: 0xffc98a, transparent: true, opacity: 0.55, depthWrite: false, blending: T.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 }), lamps.length);
    lamps.forEach((l, i) => { mtx.compose(pos.set(l.x, ground(l.x, l.z) + 0.16, l.z), q.identity(), scl.set(11, 1, 11)); pool.setMatrixAt(i, mtx); });
    pool.name = 'Panhandle lamp pools'; pool.frustumCulled = false;
    lampGlow = { glare, pool };
    root.add(glare, pool);
    cull(pool);
  }
  // A car knocks its bins and benches over, as on the streets (knockables/knocks.mjs).
  let knocks = null, seen = 0;
  const looseKey = (kind, s) => 'panhandle:' + kind + ':' + s.x.toFixed(1) + ',' + s.z.toFixed(1);
  function loosen(to) {
    knocks = to;
    knocks.add({ near(point, reach) {
      const out = [];
      if (built && furniture) for (const [kind, model] of [['bin', 'litter-bin'], ['bench', 'bench-city']]) for (const s of furniture.sites[kind]) {
        if (Math.abs(s.x - point.x) < reach + 1 && Math.abs(s.z - point.z) < reach + 1) out.push({ key: looseKey(kind, s), kind: model, x: s.x, y: ground(s.x, s.z), z: s.z, yaw: -s.heading });
      }
      return out;
    } });
  }
  function bucketFurniture(eye) {
    if (!furniture) return;
    for (const levels of Object.values(furniture.kinds)) for (const parts of levels) for (const m of parts) m.count = 0;
    for (const [kind, levels] of Object.entries(furniture.kinds)) {
      for (const s of furniture.sites[kind]) {
        const y = ground(s.x, s.z), d = Math.hypot(s.x - eye.x, y - eye.y, s.z - eye.z);
        if (d > FURNITURE_RANGE[kind]) continue;
        const parts = levels[d < FURNITURE_NEAR_M ? 0 : 1];
        q.setFromAxisAngle(yAxis, -s.heading);
        const base = new T.Matrix4().compose(pos.set(s.x, y, s.z), q, scl.set(1, 1, 1)), loose = knocks?.pose(looseKey(kind, s));
        if (loose) knockedMatrix(loose, base);
        for (const m of parts) { mtx.multiplyMatrices(base, m.userData.local); m.setMatrixAt(m.count++, mtx); }
      }
    }
    for (const levels of Object.values(furniture.kinds)) for (const parts of levels) for (const m of parts) { m.instanceMatrix.needsUpdate = true; m.visible = m.count > 0; }
  }
  function setLamps(on) {
    info.lampsOn = on;
    if (!furniture) return;
    for (const levels of Object.values(furniture.kinds)) for (const parts of levels) for (const m of parts) if (m.material.userData.lens) { m.material.emissive?.set(0xffd9a6); m.material.emissiveIntensity = on ? 6 : 0.0; }
    if (lampGlow) { lampGlow.glare.visible = on; lampGlow.pool.visible = on; }
  }

  // --- steps -------------------------------------------------------------------------------------
  const steps = [
    () => { trees = standingTrees(); },
    () => lawn(),
    () => paths(),
    () => courts(),
    () => features(),
    (eye) => { loadTrees(eye).catch((e) => console.warn('[panhandle] trees', e)); },
    () => { loadFurniture().catch((e) => console.warn('[panhandle] furniture', e)); },
  ];
  let lampsWanted = false;
  return {
    group: root,
    update(eye, lampsOn = false, objects = null) {
      if (objects && !knocks) loosen(objects);
      const d = Math.hypot(eye.x - CENTRE[0], eye.z - CENTRE[1], Math.max(0, eye.y - 100) * 0.5);
      if (!built && d > BUILD_M) return;
      if (!built) { scene.add(root); built = true; }
      if (stage < steps.length) { steps[stage++](eye); info.stage = stage; }
      root.visible = d < BUILD_M + 300;
      if (!root.visible) return;
      const now = performance.now();
      if (!lastEye || Math.hypot(eye.x - lastEye.x, eye.y - lastEye.y, eye.z - lastEye.z) > 6 || now - lastBucket > 900) {
        lastEye = eye.clone(); lastBucket = now;
        bucketTrees(eye); bucketFurniture(eye);
        setLamps(lampsOn);
      }
      if (knocks && furniture && (seen !== knocks.changes() || knocks.moving())) { seen = knocks.changes(); bucketFurniture(eye); }
      if (lampsOn !== lampsWanted) { lampsWanted = lampsOn; setLamps(lampsOn); }
    },
    info: () => ({ ...info, built }),
  };
}

function glareTexture(size = 64) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const r = Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2) / (size / 2), edge = Math.max(0, 1 - r);
    const v = Math.min(1, Math.exp(-r * r * 30) + 0.5 * Math.exp(-r * r * 5) * edge);
    data.set([255, 255, 255, Math.round(255 * v)], (y * size + x) * 4);
  }
  const t = new T.DataTexture(data, size, size, T.RGBAFormat); t.colorSpace = T.SRGBColorSpace; t.magFilter = t.minFilter = T.LinearFilter; t.needsUpdate = true;
  return t;
}
export { curbClearance };
