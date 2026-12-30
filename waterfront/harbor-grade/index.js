// harbor-grade: the Marina harbor promenade along Marina Blvd and the Gashouse Cove walkway, with
// vertical sea walls down to the boats, steel railings, gangway landings and the harbor lots, in one
// cast-concrete material. See README.md for the integration and API.md in the QA folder.
//
//   // world.mjs prepareWorldSteps(), right after the world is built (before curbs, props or the harbor):
//   yield* harborGradeSteps(world, roads);
//   // main.js, after createCurbView / createRoadside:
//   const harborGrade = createHarborGrade(scene, { world, roads, routeCurbs });
//   const curbs = harborGrade.wrapCurbs(await pieces(createCurbView(...))); // deck contact for tires and walkers
//   const street = harborGrade.wrapRoadside(createRoadside(...)); // railing collision circles
//   createHarbor(scene, { world, ground: harborGrade.drawnGround, ... });
//   frame(): harborGrade.update(car, dt);  applyWeather(): harborGrade.setWeather(weather);
import * as T from 'three';
import {pierCut} from './scott-pier.mjs';
import { meshGroundHeight } from '../../src/sim/world.ts';
import { buildGradeModel, gradeHarborWorld, harborSurfaces, railingCircles, circleIndex, streetTest, harborBox, WATER_FLOOR, BANK_BAND } from './grade.mjs';
import { siteGeometry, siteChunks, lotGeometry, railingGeometry } from './geometry.mjs';
import { createConcreteMaterial, createRailingMaterial } from './concrete.js';

export { gradeHarborWorld, buildGradeModel, harborSurfaces };

const WETNESS = Object.freeze({ dusk: 0.8, fog: 0.5, clear: 0.04 });
const CITY_ROOT = 'waterfront-city';
const TRIM_EVERY_S = 0.25;

function upload({ positions, slab, part, indices }) {
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.BufferAttribute(positions, 3));
  if (slab) g.setAttribute('slab', new T.BufferAttribute(slab, 2));
  if (part) g.setAttribute('part', new T.BufferAttribute(part, 1));
  g.setIndex(new T.BufferAttribute(indices, 1));
  g.computeVertexNormals();
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

/**
 * Build the harbor grade into `scene`. Options:
 *   world      - the sim world (loadWorld). When gradeHarborWorld(world, roads) ran, its model is
 *                reused (world.harborGrade); otherwise the decks still stand flat (contact makes up
 *                the lattice's slope) but the cab's road plane slopes under them.
 *   roads      - roads.json as loadWorld serves it
 *   routeCurbs - the route's curbs (makeCurbs): where its raised strip stands, no extra curb face
 *   shadows    - railings cast shadows (default true)
 *   streamed   - true when createCity's onTilePrepared calls trimCityGround for each new tile;
 *                update() then skips its own scan of the city (default false)
 * Returns { group, model, contact, drawnGround, deckTop, drawnWater, landing, nearby, wrapCurbs,
 *   wrapRoadside, trimCityGround, update, setWeather, info, dispose }.
 */
export function createHarborGrade(scene, { world, roads, routeCurbs = null, shadows = true, streamed = false } = {}) {
  if (!scene || typeof scene.add !== 'function') throw TypeError('createHarborGrade needs a scene');
  if (!world || !roads) throw TypeError('createHarborGrade needs world and roads');
  const started = performance.now();
  const graded = world.harborGrade ?? null;
  const model = graded?.model ?? buildGradeModel({ roads, ground: (x, z) => meshGroundHeight(world, x, z) });
  const ground = (x, z) => meshGroundHeight(world, x, z);
  const surfaces = harborSurfaces(model, world, ground);
  const hasCurb = routeCurbs ? (x, z) => routeCurbs.contact(x, z) > 0.1 : () => false;

  const group = new T.Group();
  group.name = 'harbor-grade';
  scene.add(group);
  const concrete = createConcreteMaterial();
  const steel = createRailingMaterial();
  const meshes = [];
  let triangles = 0;
  const add = (data, material, name, cast) => {
    if (!data.indices.length) return null;
    const mesh = new T.Mesh(upload(data), material);
    mesh.name = name;
    mesh.receiveShadow = true;
    mesh.castShadow = !!cast;
    group.add(mesh);
    meshes.push(mesh);
    triangles += data.indices.length / 3;
    return mesh;
  };
  for (const site of model.sites)
    for (const [i0, i1] of siteChunks(site)) add(siteGeometry(site, surfaces, ground, { i0, i1, hasCurb }), concrete, `harbor-grade:${site.id}:${i0}`, false);
  for (const lot of model.lots) add(lotGeometry(lot, model, surfaces, ground), concrete, `harbor-grade:lot:${lot.id}`, false);
  const rail = railingGeometry(model, surfaces, ground);
  add({ positions: rail.positions, indices: rail.indices }, steel, 'harbor-grade:railing', shadows);
  const buildMs = performance.now() - started;

  // Collision: railing circles for the cab (a car cannot pass a 1.7 m gangway gate).
  const circles = railingCircles(model), near = circleIndex(circles);
  const nearby = (car, r = 9) => near(car.x, car.z, r);

  // The city's drawn ground (src/render tile meshes, material fc:ground): in front of a wall, and
  // under a deck near its wall, push the bank under the water so the water meets the wall face.
  const onStreet = streetTest(roads, harborBox(model));
  // A street does not count: its ribbon need not reach the kerb exactly, so a sunken sample next to
  // it could open a gap at the kerb.
  const covered = (x, z) => (!!model.deckAt(x, z) || !!model.lotAt(x, z) || !!model.bankAt(x, z)) && !onStreet(x, z, 1.5);
  const trimBox = (() => {
    const b = [Infinity, Infinity, -Infinity, -Infinity];
    for (const s of model.sites) { b[0] = Math.min(b[0], s.bbox[0]); b[1] = Math.min(b[1], s.bbox[1]); b[2] = Math.max(b[2], s.bbox[2]); b[3] = Math.max(b[3], s.bbox[3]); }
    return [b[0] - BANK_BAND, b[1] - BANK_BAND, b[2] + BANK_BAND, b[3] + BANK_BAND];
  })();
  function shouldTrim(x, z) {
    if (pierCut(x,z)) return true;
    if (model.bankAt(x, z)) return true;
    const p = model.deckAt(x, z);
    if (!p || p.d > BANK_BAND) return false;
    // A sample under a deck sinks only if every neighbour is covered too (deck, lot, street, water
    // side), so no dip shows past a deck's end.
    for (const [dx, dz] of [[-10, 0], [10, 0], [0, -10], [0, 10], [-10, -10], [10, 10], [-10, 10], [10, -10]]) if (!covered(x + dx, z + dz)) return false;
    return true;
  }
  const v = new T.Vector3();
  const trimmed = { meshes: 0, vertices: 0 };
  /** Lower the drawn bank in one city ground geometry (world matrix given). Returns vertices moved. */
  function trimGeometry(geometry, matrixWorld) {
    const pos = geometry.getAttribute('position');
    if (!pos) return 0;
    geometry.computeBoundingBox();
    const bb = geometry.boundingBox.clone().applyMatrix4(matrixWorld);
    if (bb.max.x < trimBox[0] || bb.min.x > trimBox[2] || bb.max.z < trimBox[1] || bb.min.z > trimBox[3]) return 0;
    const inverse = matrixWorld.clone().invert();
    let out = null, moved = 0;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(matrixWorld);
      if (v.y <= WATER_FLOOR || v.x < trimBox[0] || v.x > trimBox[2] || v.z < trimBox[1] || v.z > trimBox[3] || !shouldTrim(v.x, v.z)) continue;
      if (!out) {
        out = pos.isInterleavedBufferAttribute || pos.normalized || !(pos.array instanceof Float32Array)
          ? new T.Float32BufferAttribute(Float32Array.from({ length: pos.count * 3 }, (_, k) => [pos.getX, pos.getY, pos.getZ][k % 3].call(pos, Math.floor(k / 3))), 3)
          : pos;
      }
      v.y = WATER_FLOOR;
      v.applyMatrix4(inverse);
      out.setXYZ(i, v.x, v.y, v.z);
      moved++;
    }
    if (moved) {
      if (out !== pos) geometry.setAttribute('position', out);
      out.needsUpdate = true;
      geometry.computeBoundingBox();
      geometry.computeBoundingSphere();
    }
    return moved;
  }
  let hooked = false;
  /**
   * Lower the drawn bank in every not-yet-trimmed city ground mesh under `root`: a whole city
   * group, or one tile group (createCity's onTilePrepared hook; update() then stops scanning).
   */
  function trimCityGround(root) {
    if (!root) return 0;
    if (root.name !== CITY_ROOT) hooked = true;
    let moved = 0;
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      if (!o.isMesh || o.userData.harborGradeTrimmed || Array.isArray(o.material) || o.material?.name !== 'fc:ground') return;
      o.userData.harborGradeTrimmed = true;
      const n = trimGeometry(o.geometry, o.matrixWorld);
      if (n) { trimmed.meshes++; trimmed.vertices += n; moved += n; }
    });
    return moved;
  }

  let cityRoot = null, trimClock = 0, weatherId = 'dusk';
  const harborGrade = {
    group,
    model,
    /** Tyre/walker contact above the road plane: CURB_HEIGHT (0.16) on a deck, 0 elsewhere. */
    contact: surfaces.contact,
    /** The drawn surface's height (deck, lot, the lowered bank in front of a wall, else ground). */
    drawnGround: surfaces.drawnGround,
    deckTop: surfaces.deckTop,
    /** Open water as drawn (the lowered bank in front of a wall counts), for placing hulls. */
    drawnWater: surfaces.drawnWater,
    /** First point where a ramp from the water reaches a deck: {x, z, y, f} or null (gangways). */
    landing: surfaces.landing,
    /** Railing collision circles within r of the cab ({x, z, r, person:false}). */
    nearby,
    /** The curb view with the decks' contact first (tyres, walkers, trails, fare stops). */
    wrapCurbs(curbView) {
      return { ...curbView, contact: (x, z) => surfaces.contact(x, z) || curbView.contact(x, z) };
    },
    /** The roadside with the railing in its nearby() obstacles. */
    wrapRoadside(street) {
      return { ...street, nearby: (car) => street.nearby(car).concat(nearby(car)) };
    },
    trimCityGround,
    /** Once per frame: trims newly streamed city ground near the harbor and eases wetness. */
    update(car, dt = 1 / 60) {
      concrete.userData.step(dt);
      if (streamed) return; // The tile streamer trimmed each new mesh during preparation.
      trimClock -= dt;
      if (trimClock > 0) return;
      trimClock = TRIM_EVERY_S;
      if (hooked) return;
      cityRoot ??= scene.getObjectByName(CITY_ROOT) ?? null;
      if (cityRoot) trimCityGround(cityRoot);
    },
    setWeather(id) {
      weatherId = id;
      concrete.userData.setWet(WETNESS[id] ?? 0.4);
      if (!harborGrade._weathered) { concrete.userData.snap(); harborGrade._weathered = true; }
    },
    info() {
      return {
        sites: model.sites.map((s) => ({ id: s.id, length: +s.length.toFixed(1), area: Math.round(s.area), gates: s.gates.map((g) => g.id) })),
        lots: model.lots.map((l) => ({ id: l.id, area: Math.round(l.area), entrances: l.entrances.map((e) => e.id) })),
        graded: graded ? { changed: graded.changed, maxRaise: +graded.maxRaise.toFixed(2) } : null,
        meshes: meshes.length, triangles, railingPosts: rail.posts, circles: circles.length,
        cityTrim: { ...trimmed, hooked: hooked || streamed }, buildMs: +buildMs.toFixed(1), weather: weatherId,
        wet: +concrete.userData.uniforms.uHgWet.value.toFixed(2),
      };
    },
    dispose() {
      for (const m of meshes) m.geometry.dispose();
      concrete.dispose();
      steel.dispose();
      group.removeFromParent();
    },
  };
  return harborGrade;
}
