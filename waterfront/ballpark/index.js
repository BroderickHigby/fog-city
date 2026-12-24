// The ballpark at King St and 3rd St (Oracle Park) and its waterfront edge on McCovey Cove,
// for the waterfront drive. Original geometry built in code from the site plan (plan.mjs):
// field, seating bowl, brick street halls with arched bays, the two 122 ft clock towers, the
// 24 ft right-field brick arcade, light towers, scoreboard, Willie Mays Plaza paving and the
// Portwalk with its seawall and rock edge.
//
//   import { createBallpark } from './ballpark/index.js';
//   const ballpark = createBallpark(scene, { ground, quality });   // after loadWorld(); sync
//   each frame:  ballpark.update(camera);                          // after city.update()
//   teardown:    ballpark.dispose();
//
// The baked city still draws its own footprint prism and a 55 m LiDAR box over the infield
// until the integrator hides them; see records.mjs and README.md.
import * as T from 'three';
import { createMaterials, applyNight, masonryTextures, chairTexture } from './materials.js';
import { buildField, fieldOutline, fieldTexture } from './field.js';
import { bowlSteps } from './bowl.mjs';
import { shellSteps } from './shell.mjs';
import { siteSteps } from './site.mjs';
import { signTexture } from './sign.js';
import { ballparkGraphics } from './graphics.js';
import { pointInRing } from './geometry.mjs';
import { HOME, SOURCE_RECORDS, FOOTPRINT, toField } from './plan.mjs';
import { fcUniforms } from '../../src/render/materials.ts';
import { pageQuality } from '../load-time/quality.js';
import { runSteps } from '../air-perf/steps.mjs';

export const BUDGET = Object.freeze({
  /** Small parts (railings, lamps, benches, seat backs) draw within this camera distance (m). */
  detailRadius: 420,
  /** Beyond this the whole ballpark is hidden (the far skyline has no copy of it). */
  farCull: 6000,
});

/** Field level: just above the drawn terrain inside the field and the open outfield areas (centre
 * field, fan lot), so no ground shows through their floors. */
export function fieldLevel(ground) { return runSteps(fieldLevelSteps(ground)); }

function* fieldLevelSteps(ground) {
  const ring = fieldOutline();
  let top = -Infinity;
  const xs = FOOTPRINT.map((p) => p[0]), zs = FOOTPRINT.map((p) => p[1]);
  for (let x = Math.min(...xs); x <= Math.max(...xs); x += 2) {
    for (let z = Math.min(...zs); z <= Math.max(...zs); z += 2) {
      const [u, v] = toField(x, z);
      const open = pointInRing(FOOTPRINT, x, z) && u > 40 && v > -75;
      if (open || pointInRing(ring, x, z)) top = Math.max(top, ground(x, z));
    }
    yield;
  }
  return Number.isFinite(top) ? top + 0.06 : 3.75;
}

/**
 * Build every part's geometry (no GPU objects). Returns { meshes: [{name, material, geometry,
 * detail}], y0, info }. Shared by createBallpark and the node tests.
 */
export function* ballparkBuildSteps({ ground = () => 3.6, quality = 'high' } = {}) {
  const y0 = yield* fieldLevelSteps(ground);
  yield;
  const bowl = yield* bowlSteps(y0);
  yield;
  const shell = yield* shellSteps({ y0, ground, bowl });
  yield;
  const site = yield* siteSteps({ y0, ground, quality });
  const parts = [];
  const add = (name, material, builder, detail = false) => { if (builder && builder.triangles) parts.push({ name, material, builder, detail }); };
  add('field', 'field', buildField(y0));
  for (const [mat, b] of Object.entries(bowl.builders)) add('bowl-' + mat, mat, b);
  for (const [mat, b] of Object.entries(bowl.detail ?? {})) add('detail-bowl-' + mat, mat, b, true);
  for (const [mat, b] of Object.entries(shell.builders)) add('shell-' + mat, mat, b);
  for (const [mat, b] of Object.entries(site.builders)) add('site-' + mat, mat, b);
  for (const [mat, b] of Object.entries(site.detail ?? {})) add('detail-' + mat, mat, b, true);
  for (const [mat, b] of Object.entries(shell.detail ?? {})) add('detail-shell-' + mat, mat, b, true);
  const info = {
    y0,
    triangles: parts.reduce((n, p) => n + p.builder.triangles, 0),
    detailTriangles: parts.filter((p) => p.detail).reduce((n, p) => n + p.builder.triangles, 0),
    meshes: parts.length,
    bowl: bowl.info,
    shell: shell.info,
    site: site.info,
  };
  return { parts, y0, info, bowl, shell, site };
}
/** buildBallpark, all its steps at once. */
export function buildBallpark(...args) { return runSteps(ballparkBuildSteps(...args)); }

/**
 * Add the ballpark to `scene`. Options: ground ((x, z) => drawn ground height, e.g.
 * meshGroundHeight(world, x, z)), quality ('low': 1024 field texture, no small parts' shadows),
 * shadows (default true), signText (the marquee lettering, default 'ORACLE PARK').
 */
export function* ballparkSteps(scene, { ground, quality = 'high', shadows = true, signText } = {}) {
  if (!scene || typeof scene.add !== 'function') throw new TypeError('createBallpark: scene must be a THREE.Object3D');
  if (typeof ground !== 'function') throw new TypeError('createBallpark: ground(x, z) is required');
  const started = performance.now();
  const built = yield* ballparkBuildSteps({ ground, quality });
  const low = quality === 'low';
  yield;
  // (a phone keeps its canvases to 1024 px, device-profile.mjs: three does not scale these off-screen ones down)
  const letters = { scale: pageQuality.handheld ? .5 : 1 };
  const textures = [fieldTexture(low ? 1024 : 2048, low ? 4 : 8)];
  yield;
  textures.push(signTexture(signText, letters));
  yield;
  textures.push(ballparkGraphics(letters));
  yield;
  textures.push(...masonryTextures());
  yield;
  textures.push(chairTexture(low));
  yield;
  const materials = createMaterials({ fieldTexture: textures[0], signTexture: textures[1], graphicsTexture: textures[2], brickColor: textures[3], brickNormal: textures[4], chairMap: textures[5] });
  const portalAtlas = new T.TextureLoader().load(new URL('./textures/cove-portals.webp', import.meta.url).href);
  portalAtlas.colorSpace = T.SRGBColorSpace;
  portalAtlas.anisotropy = low ? 4 : 8;
  textures.push(portalAtlas);
  materials.coveSurface = new T.MeshStandardMaterial({ name:'Portwalk precast, sash and quay', map:portalAtlas, vertexColors:true, roughness:.80 });
  const root = new T.Group();
  root.name = 'ballpark';
  const detail = new T.Group();
  detail.name = 'ballpark-detail';
  root.add(detail);
  const meshes = [];
  for (const part of built.parts) {
    const mesh = new T.Mesh(part.builder.toGeometry(), materials[part.material]);
    mesh.name = 'ballpark:' + part.name;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    mesh.receiveShadow = shadows;
    mesh.castShadow = shadows && part.material !== 'field' && !(low && part.detail);
    (part.detail ? detail : root).add(mesh);
    meshes.push(mesh);
    yield;
  }
  const marqueeTexture = new T.TextureLoader().load(new URL('../../assets/blender/data/colmap/second-street-marquee.webp', import.meta.url).href);
  marqueeTexture.colorSpace = T.SRGBColorSpace;
  marqueeTexture.anisotropy = low ? 4 : 8;
  textures.push(marqueeTexture);
  materials.marquee = new T.MeshStandardMaterial({ map: marqueeTexture, roughness: .78 });
  const marquee = new T.Mesh(new T.PlaneGeometry(7.8, 4.4), materials.marquee);
  const placement = built.shell.sites.secondStreetMarquee;
  marquee.name = 'ballpark:second-street-marquee';
  marquee.position.set(placement.x, placement.y, placement.z);
  marquee.rotation.y = placement.yaw;
  marquee.receiveShadow = shadows;
  root.add(marquee);
  meshes.push(marquee);
  scene.add(root);
  const buildMs = Math.round(performance.now() - started);
  let night = -1, lit = 0;
  const camPos = new T.Vector3();
  return {
    group: root,
    /** The baked city records this ballpark replaces (render and collision); see records.mjs. */
    replaces: SOURCE_RECORDS,
    fieldY: built.y0,
    /** Once per frame, after the city. Night follows the city's eased window light (fcNight). */
    update(camera) {
      const n = fcUniforms.fcNight.value;
      if (Math.abs(n - night) > 1e-3) { night = n; lit = applyNight(materials, n); }
      if (camera) {
        camera.getWorldPosition(camPos);
        const d = Math.hypot(camPos.x - HOME[0], camPos.z - HOME[1]);
        root.visible = d < BUDGET.farCull;
        detail.visible = d < BUDGET.detailRadius;
      }
    },
    info() {
      return { ...built.info, buildMs, lit, detailVisible: detail.visible, drawn: root.visible };
    },
    dispose() {
      root.removeFromParent();
      for (const m of meshes) m.geometry.dispose();
      for (const m of Object.values(materials)) m.dispose();
      for (const t of textures) t.dispose();
    },
  };
}
/** createBallpark, all its steps at once. */
export function createBallpark(...args) { return runSteps(ballparkSteps(...args)); }
