// Public art beside the waterfront drive from the Ferry Building to Broadway: the Promenade
// Ribbon down the bay-side promenade, Coralee at Pier ½ and Got Framed at the foot of Pier 7.
// Owns only waterfront/public-art/. README.md has the sources, credits, status and calibration.
//
//   import {createPublicArt} from './public-art/index.js';
//   const art=createPublicArt(scene,{world,quality:low?'low':'high',shadows:!low}); // after loadWorld(); sync, no files
//   in applyWeather():           art.setWeather(weather);       // 'dusk' | 'fog' | 'clear'
//   each frame:                  art.update(camera.position);   // or the car: anything with x, z
//   cab contacts (optional):     [...street.nearby(car), ...art.nearby(car)]
//   teardown:                    art.dispose();
//
// Options: world (the sim world; gives the drawn ground), ground ((x,z) => drawn ground height;
// default meshGroundHeight(world,...)), quality ('low' shortens the detail and cull radii and drops
// shadows), shadows (near models cast shadows; default true), include (installation ids; default
// all), ribbonLight (light the ribbon's glass strip at dusk and in fog; default false because its
// fibre optic light is not confirmed working).
//
// Budget: at most 6 draw calls (ribbon paving and glass; per sculpture one or two), no textures,
// lights, render targets or per-frame allocation. Each sculpture has a near and a far model and is
// hidden past its cull radius; the ribbon is hidden when the viewer is far from every part of it.
// No network, clock or Math.random.
import * as T from 'three';
import { createLoopGallery } from './loop-gallery.js';
import { meshGroundHeight } from '../../src/sim/world.ts';
import { INSTALLATIONS, IDS, anchorOf } from './catalog.mjs';
import { RIBBON_LINE } from './ribbon-trace.mjs';
import { lineDistance, lodLevel, solidCircles, toWorld, SOLIDS } from './geometry.mjs';
import { applyCoraleeFinish } from './coralee-finish.js';
import { ribbonGeometries, coraleeGeometries, frameGeometries, triangles, COLORS } from './models.js';
import { runSteps } from '../air-perf/steps.mjs';

export const BUDGET = Object.freeze({
  /** Distances (metres) from the viewer: near model inside `near`, far model inside `far`, else hidden. */
  high: Object.freeze({ near: 110, nearLeave: 125, far: 700, farLeave: 760, ribbon: 900, ribbonLeave: 960 }),
  low: Object.freeze({ near: 70, nearLeave: 82, far: 450, farLeave: 500, ribbon: 600, ribbonLeave: 650 }),
  /** Draw calls when everything is near (shadow passes not counted). */
  draws: 6,
  /** Triangles with every installation at its near model. */
  trianglesNear: 24000,
});

/** Emissive strength of the frame's inner light and of the ribbon's glass (when lit), by weather. */
export const GLOW = Object.freeze({ clear: 0, fog: 0.7, dusk: 1.0 });

const SOLID_KIND = Object.freeze({ coralee: 'coralee', 'got-framed': 'frame' });

/** The base height for a sculpture: the mean drawn ground under its anchor and solid circles. */
function baseHeight(ground, anchor, kind) {
  const pts = [[0, 0], ...(SOLIDS[kind] ?? []).map(([x, z]) => [x, z])];
  let sum = 0;
  for (const [mx, mz] of pts) { const p = toWorld(anchor, mx, mz); sum += ground(p.x, p.z); }
  return sum / pts.length;
}

export const createPublicArt = (...given) => runSteps(publicArtSteps(...given));
/** The same in steps (air-perf/steps.mjs): a shape or two each step. */
export function* publicArtSteps(scene, { world, ground, quality = 'high', shadows = true, include = IDS, ribbonLight = false, loopGround = null } = {}) {
  if (!scene || (!world && !ground)) throw TypeError('createPublicArt needs a scene and the world (or a ground function)');
  for (const id of include) if (!IDS.includes(id)) throw TypeError('unknown public art id ' + id);
  const heightAt = ground ?? ((x, z) => meshGroundHeight(world, x, z));
  const radii = quality === 'low' ? BUDGET.low : BUDGET.high;
  const castShadows = shadows && quality !== 'low';
  const group = new T.Group();
  group.name = 'public-art';
  const geometries = [], materials = [];
  const own = (m) => { materials.push(m); return m; };
  const mesh = (g, m, name) => { geometries.push(g); const o = new T.Mesh(g, m); o.name = name; o.matrixAutoUpdate = false; o.updateMatrix(); return o; };

  const mats = {
    paving: own(new T.MeshStandardMaterial({ name: 'public-art-ribbon', color: COLORS.ribbon, roughness: 0.86, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 })),
    glass: own(new T.MeshStandardMaterial({ name: 'public-art-ribbon-glass', color: COLORS.glass, roughness: 0.12, metalness: 0.1, emissive: '#8fe3d6', emissiveIntensity: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })),
    bronze: own(new T.MeshStandardMaterial({ name: 'public-art-bronze', vertexColors: true, metalness: 0.72, roughness: 0.4 })),
    mosaic: own(new T.MeshStandardMaterial({ name: 'public-art-glass-scales', vertexColors: true, metalness: 0.35, roughness: 0.22 })),
    gold: own(new T.MeshStandardMaterial({ name: 'public-art-gold', vertexColors: true, metalness: 0.6, roughness: 0.33 })),
    light: own(new T.MeshStandardMaterial({ name: 'public-art-frame-light', color: '#c99f4b', metalness: 0.3, roughness: 0.45, emissive: '#ffad45', emissiveIntensity: 0 })),
  };

  // Break up the band at foot level near the Ferry Building. The inlaid
  // glass, surveyed widths and drape are unchanged. Fade fine seams at distance.
  mats.paving.onBeforeCompile = shader => {
    shader.vertexShader = 'varying vec2 ribbonPoint;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\nribbonPoint=position.xz;');
    shader.fragmentShader = 'varying vec2 ribbonPoint;\n' + shader.fragmentShader.replace(
      '#include <color_fragment>', `#include <color_fragment>
        float station = dot(ribbonPoint, vec2(.5906,.807)) / 1.524;
        float aa = max(.0001,fwidth(station));
        float seam = 1.-smoothstep(.0,.006+aa,abs(fract(station+.5)-.5));
        float panel = fract(sin(floor(station)*53.17)*152.3);
        float grit = fract(52.982*fract(dot(floor(ribbonPoint*190.),vec2(.0671,.00584))));
        float nearTower = 1.-smoothstep(210.,250.,length(ribbonPoint));
        float wear = .14+.09*panel+.32*seam*(1.-smoothstep(.04,.2,aa))
                   + .13*(grit-.5)*(1.-smoothstep(.002,.025,aa));
        diffuseColor.rgb *= 1.-nearTower*wear;`);
  };
  applyCoraleeFinish(mats.bronze, false);
  applyCoraleeFinish(mats.mosaic, true);

  const items = [];
  for (const item of INSTALLATIONS) {
    if (!include.includes(item.id)) continue;
    if (item.kind === 'line') {
      const g = ribbonGeometries(RIBBON_LINE, heightAt, item.dims);
      const root = new T.Group();
      root.name = 'public-art:' + item.id;
      const strip = mesh(g.strip, mats.paving, 'ribbon-paving'), glass = mesh(g.glass, mats.glass, 'ribbon-glass');
      strip.receiveShadow = glass.receiveShadow = true;
      root.add(strip, glass);
      root.matrixAutoUpdate = false;
      group.add(root);
      items.push({ item, root, lod: 'near', length: g.length, triangles: triangles(g.strip) + triangles(g.glass) });
      yield;
      continue;
    }
    const anchor = anchorOf(item), kind = SOLID_KIND[item.id];
    const y = baseHeight(heightAt, anchor, kind);
    const root = new T.Group();
    root.name = 'public-art:' + item.id;
    root.position.set(anchor.x, y, anchor.z);
    root.rotation.y = -anchor.heading;
    const near = new T.Group(), far = new T.Group();
    near.name = 'near'; far.name = 'far';
    let nearTris = 0, farTris = 0;
    if (item.id === 'coralee') {
      const n = coraleeGeometries(1);
      yield;
      const f = coraleeGeometries(0);
      const body = mesh(n.body, mats.bronze, 'coralee-body'), scales = mesh(n.scales, mats.mosaic, 'coralee-scales');
      body.castShadow = scales.castShadow = castShadows;
      body.receiveShadow = scales.receiveShadow = true;
      near.add(body, scales);
      far.add(mesh(f.body, mats.gold, 'coralee-far'));
      nearTris = triangles(n.body) + triangles(n.scales); farTris = triangles(f.body);
    } else {
      const n = frameGeometries(item.dims, 1), f = frameGeometries(item.dims, 0);
      const gold = mesh(n.gold, mats.gold, 'frame-gold');
      gold.castShadow = castShadows;
      gold.receiveShadow = true;
      near.add(gold, mesh(n.glow, mats.light, 'frame-light'));
      far.add(mesh(f.gold, mats.gold, 'frame-far'), mesh(f.glow, mats.light, 'frame-far-light'));
      nearTris = triangles(n.gold) + triangles(n.glow); farTris = triangles(f.gold) + triangles(f.glow);
    }
    far.visible = false;
    root.add(near, far);
    // Static: compute the transforms once and skip them on every later frame.
    for (const o of [root, near, far]) { o.updateMatrix(); o.matrixAutoUpdate = false; }
    root.updateMatrixWorld(true);
    group.add(root);
    items.push({ item, root, near, far, anchor: { ...anchor, y }, kind, lod: 'near', nearTris, farTris, solids: solidCircles(kind, anchor) });
    yield;
  }
  scene.add(group);
  const loop = loopGround && createLoopGallery(group, loopGround, quality === 'low', shadows);

  const solids = items.flatMap((it) => (it.solids ?? []).map((c) => Object.freeze({ ...c, art: it.item.id })));
  let weather = 'dusk', drawn = 0;

  function setLod(it, lod) {
    if (it.lod === lod) return;
    it.lod = lod;
    it.root.visible = lod !== 'off';
    if (it.near) { it.near.visible = lod === 'near'; it.far.visible = lod === 'far'; }
  }

  function update(viewer,seconds) {
    if (!viewer) return;
    loop?.update(viewer,seconds);
    drawn = 0;
    for (const it of items) {
      if (it.item.kind === 'line') {
        const d = lineDistance(RIBBON_LINE, viewer.x, viewer.z);
        setLod(it, it.lod !== 'off' ? (d <= radii.ribbonLeave ? 'near' : 'off') : (d <= radii.ribbon ? 'near' : 'off'));
        if (it.lod !== 'off') drawn += 2;
        continue;
      }
      setLod(it, lodLevel(Math.hypot(viewer.x - it.anchor.x, viewer.z - it.anchor.z), it.lod, radii));
      if (it.lod !== 'off') drawn += (it.lod === 'near' ? it.near : it.far).children.length;
    }
  }

  function setWeather(id) {
    weather = Object.hasOwn(GLOW, id) ? id : 'dusk';
    mats.light.emissiveIntensity = GLOW[weather];
    mats.glass.emissiveIntensity = ribbonLight ? GLOW[weather] * 0.6 : 0;
  }
  setWeather('dusk');

  return {
    group,
    update,
    setWeather,
    /** Solid circles within `reach` metres of p, in the cab's contact form { x, z, r, person: false }. */
    nearby(p, reach = 12) {
      const out = loop?.nearby(p, reach) ?? [];
      for (const c of solids) if (Math.hypot(p.x - c.x, p.z - c.z) <= reach + c.r) out.push({ x: c.x, z: c.z, r: c.r, person: false, art: c.art });
      return out;
    },
    /** The works on a race course, away for the race (loop-gallery.js setAside), or null: all back. */
    setAside(on) { loop?.setAside(on); },
    /** Every solid circle, for walkers: { x, z, r, kind: 'fixture' }. */
    obstacles() { return solids.map((c) => ({ x: c.x, z: c.z, r: c.r, kind: 'fixture', art: c.art })); },
    /** Placed sculptures in world metres: { id, x, y, z, heading } (heading: compass radians). */
    anchors() { return items.filter((it) => it.anchor).map((it) => ({ id: it.item.id, ...it.anchor })); },
    /** A viewing pose per sculpture, 9 m in front of it at eye height: { id, eye: [x,y,z], target: [x,y,z] }. */
    views() {
      return items.filter((it) => it.anchor).map((it) => {
        const e = toWorld(it.anchor, 0, -9), a = it.anchor;
        return { id: it.item.id, eye: [e.x, a.y + 1.6, e.z], target: [a.x, a.y + 1.5, a.z] };
      });
    },
    info() {
      const loopInfo=loop?.info();
      return {
        installations: items.map((it) => ({ id: it.item.id, status: it.item.status, lod: it.lod, nearTriangles: it.nearTris ?? it.triangles, farTriangles: it.farTris ?? it.triangles, nearDraws: it.near?.children.length ?? 2 })),
        draws: drawn + (loopInfo?.visible ?? 0),
        loop: loopInfo,
        weather,
        ribbonLight,
        ribbonLength: items.find((it) => it.item.kind === 'line')?.length ?? 0,
        triangles: {
          near: items.reduce((n, it) => n + (it.nearTris ?? it.triangles), 0),
          far: items.reduce((n, it) => n + (it.farTris ?? it.triangles), 0),
        },
      };
    },
    dispose() {
      loop?.dispose();
      scene.remove(group);
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
      geometries.length = materials.length = 0;
    },
  };
}
