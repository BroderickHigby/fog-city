// The city's parks that have no module of their own: Alta Plaza, Lafayette, Dolores, Holly, McLaren and more.
// Their lawns are the mapped ones (src/render/grass.ts with landscape/mown-lawn.mjs). This module draws what
// lies between the lawns: paths, beds, courts and play areas on the ground (ground.js, from the baked plans),
// and what stands there: walls, stairs, fences, lamps and benches (build.js). The trees are rows of the street
// tree table (trees.json, world.mjs), so they get the city's crowns, far cards and collisions.
//
// A park is built when the viewer comes within BUILD_M, a step a frame, and dropped beyond DROP_M: a drive on
// another street pays nothing, and no more than the near parks are in memory. `?cityParks=0` turns it off.
import * as T from 'three';
import data from './plans.json' with { type: 'json' };
import { createPlanMaterial } from './ground.js';
import { planCover } from './cover.mjs';
import { planGround, parkSteps } from './build.js';
import { createShrubs, shrubsOf } from './shrubs.js';

export const BUILD_M = 600, DROP_M = 950, DETAIL_M = 420;
// (import.meta.env is set only under Vite; Node, which runs the specs, has no import.meta.glob)
const PLANS = import.meta.env ? import.meta.glob('./plans/*.png', { eager: true, query: '?url', import: 'default' }) : {};

const distance = (p, x, z) => Math.hypot(Math.max(p.x0 - x, 0, x - p.x1), Math.max(p.z0 - z, 0, z - p.z1));

export function createCityParks(scene, ground, { quality = 'high', renderer, addCover } = {}) {
  const live = new Map(), covered = new Set();
  const off = typeof location !== 'undefined' && new URLSearchParams(location.search).get('cityParks') === '0';
  let materials = null, job = null;

  function* build(plan) {
    // Set up whole before its first draw: the texture gate (air-perf) decodes with the flipY it sees first.
    const image = Object.assign(new Image(), { src: PLANS[`./plans/${plan.id}.png`] });
    yield* wait(image.decode());
    const texture = new T.Texture(image);
    texture.name = 'city-park-plan ' + plan.id;
    texture.colorSpace = T.NoColorSpace; texture.flipY = false; texture.generateMipmaps = true;
    texture.minFilter = T.LinearMipmapLinearFilter;
    texture.anisotropy = Math.min(8, renderer?.capabilities?.getMaxAnisotropy?.() ?? 4);
    texture.needsUpdate = true;
    const root = new T.Group(), detail = new T.Group();
    root.name = 'City park ' + plan.id;
    const material = createPlanMaterial(texture, plan, renderer);
    const floor = new T.Mesh(planGround(plan, ground), material);
    floor.name = 'City park ground ' + plan.id; floor.receiveShadow = true;
    root.add(floor, detail);
    yield;
    materials ??= (yield* wait(import('../alamo-square/materials.js'))).createMaterials();
    yield* parkSteps(detail, plan, ground, materials, { shadows: quality !== 'low' });
    scene.add(root);
    const { width, height } = image, canvas = Object.assign(document.createElement('canvas'), { width, height });
    const context = canvas.getContext('2d', { willReadFrequently: true }); context.drawImage(image, 0, 0);
    const pixels = context.getImageData(0, 0, width, height).data;
    // Once a park: the field keeps the rule, about 1 MB for the largest park, and asks it only near the viewer.
    if (addCover && !covered.has(plan.id)) {
      covered.add(plan.id);
      addCover('city-park-' + plan.id, [plan.x0, plan.z0, plan.x1, plan.z1], planCover(plan, pixels, width, data.cell));
    }
    yield;
    return { root, detail, texture, material, shrubs: createShrubs(detail, shrubsOf(plan, pixels, width, data.cell), ground, { quality }) };
  }
  /** Waits for a promise inside a step function, one look a frame. */
  function* wait(promise) {
    let done = false, value, error;
    promise.then((v) => { value = v; done = true; }, (e) => { error = e; done = true; });
    while (!done) yield;
    if (error) throw error;
    return value;
  }
  function drop(id) {
    const park = live.get(id);
    live.delete(id);
    if (!park?.root) return;
    scene.remove(park.root);
    park.shrubs.dispose();
    park.root.traverse((o) => o.geometry?.dispose());
    park.texture.dispose(); park.material.dispose();
  }
  return {
    /** Once per frame with the viewer: one build step at most. */
    update(viewer) {
      if (off) return;
      if (!job) for (const plan of data.plans) if (!live.has(plan.id) && distance(plan, viewer.x, viewer.z) < BUILD_M) {
        live.set(plan.id, {}); job = { id: plan.id, steps: build(plan) }; break;
      }
      if (job) {
        try {
          const step = job.steps.next();
          if (step.done) { live.set(job.id, step.value); job = null; }
        } catch (error) { console.warn('City park', job.id, error); job = null; }
      }
      for (const plan of data.plans) {
        const park = live.get(plan.id);
        if (!park?.root) continue;
        const d = distance(plan, viewer.x, viewer.z);
        if (d > DROP_M) drop(plan.id); else { park.detail.visible = d < DETAIL_M; if (d < 100) park.shrubs.update(viewer); }
      }
    },
    settled: () => !job,
    info: () => ({ parks: [...live.keys()], building: job?.id ?? null }),
    dispose() { job = null; for (const id of [...live.keys()]) drop(id); },
  };
}
