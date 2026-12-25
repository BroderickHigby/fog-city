// Marina landmarks for the waterfront drive: Fort Mason Center's pier sheds and storehouses, the
// Marina grocery store and its parking lot, the Moscone Recreation Center, the Marina Green fitness
// court and par-course, and the harbor pieces ../harbor does not draw (the Gashouse Cove sea wall,
// missing gangways, dock gates).
//
//   import { createMarinaLandmarks } from './marina-landmarks/index.js';
//   const marina = createMarinaLandmarks(scene, { world, roads, ground, harborPlan: harbor.plan,
//     hideBuildings: (ids) => city.hideBuildings(ids), quality: low ? 'low' : 'high' });
//   each frame:  marina.update(car, seconds);
//   weather:     marina.setWeather(weather);
//   teardown:    marina.dispose();
//
// Synchronous; parked cars in the store's lot load afterwards from the game's vehicle models.
// One storefront lettering texture. Every site is a few merged meshes (one per material),
// plus instanced parked cars. See README.md for the options, budget and integration notes.
import { carLook } from '../parked-share.mjs';
import * as T from 'three';
import { STREET_COLORS } from '../fleet-colors.mjs';
import { meshGroundHeight } from '../../src/sim/world.ts';
import { Builder, Kit, createMaterials } from './geometry.js';
import { fortMasonSteps } from './fort-mason.js';
import { UPPER_MASON_IDS } from './upper-fort-mason.js';
import { aquaticParkSteps, museumStreetSignSlot } from '../aquatic-park/model.js';
import { addDistantPier, buildMunicipalPier, municipalClosureSlot } from '../aquatic-park/municipal-pier.js';
import { AQUATIC_IDS } from '../aquatic-park/site.mjs';
import { museumLettering } from '../aquatic-park/lettering.js';
import { aquaticLife, createAquaticMaterials, setAquaticNight } from '../aquatic-park/index.js';
import { buildGrocery, signSlot, lotTreeRecords } from './grocery.js';
import { mosconeSteps } from './moscone.js';
import { buildFitness } from './fitness.js';
import { buildScottPier } from './scott-pier.js';
import { pierOutline } from '../harbor-grade/scott-pier.mjs';
import { deckAxis, useDeckMaps } from '../deck-surfaces/index.js';
import { buildHarborOffice, HARBOR_OFFICE_ID } from './harbor-office.js';
import { buildHarborAdditions } from './harbor-additions.js';
import { SHORE_SITES, SHORE_REPLACES, SHORE_NIGHT, SHORE_NIGHT_BY_LAMPS } from './shore-sites.mjs';
import { SHORE_BUILDERS, createShoreMaterials, setShoreNight } from './shore.js';
import { PIER_SHEDS, STOREHOUSE_REPLACES, BUILDING_A, GROCERY, GROCERY_LOT, CLUBHOUSE, FIELDHOUSE } from './sites.mjs';
import { parkCars } from './cars.js';
import { keepsParked } from '../parked-share.mjs';
import { streetGapFn } from './streets.mjs';
import { REPLACED_BUILDINGS } from './replaced.mjs';
import { runSteps, stepsOf } from '../air-perf/steps.mjs';

/** Site centres and radii (metres) for distance culling. */
export const SITES = Object.freeze({
  'fort-mason': { centre: [-3300, -1360], radius: 210 },
  'aquatic-park': { centre: [-2660, -1250], radius: 235, detailRange: 215 },
  'municipal-pier': { centre: [-2814,-1540], radius: 228, far: 3200 },
  grocery: { centre: [-3440, -1000], radius: 95 },
  moscone: { centre: [-3480, -735], radius: 170 },
  fitness: { centre: [-3700, -1220], radius: 320 },
  harbor: { centre: [-3900, -1300], radius: 650 },
  // The yacht clubs, the East Beach buildings and the Marina Green restrooms (shore.js).
  ...Object.fromEntries(Object.entries(SHORE_SITES).map(([id, s]) => [id, { centre: s.centre, radius: s.radius, far: s.far }])),
});

export const BUDGET = Object.freeze({
  /** Buildings and large forms draw within this distance of the car (metres past the site edge). */
  far: 3600,
  /** Detail (paint, equipment, windows, fences) draws within this distance past the site edge. */
  near: 420,
  /** Parked cars draw within this distance of the car. */
  cars: 260,
  /** The landmarks re-check visibility after the car moves this far. */
  recheckM: 8,
});
const LOW = Object.freeze({ ...BUDGET, far: 2600, near: 260, cars: 170 });

export { REPLACED_BUILDINGS };

const WINDOW_GLOW = { dusk: 0.42, fog: 0.16, clear: 0 };
const CAR_MODELS = ['sedan', 'compact-hatch', 'utility-suv', 'sedan', 'compact-hatch', 'short-pickup', 'utility-suv', 'cargo-van'];

/** Deterministic 0..1 hash of a string. */
function hash01(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

/** Which stalls hold a car, and which model and colour: seeded, so every run is the same. */
export function parkedCars(stalls, occupancy) {
  let last = null; // (the look of the car in the stall before this one: two alike never stand side by side)
  return stalls.flatMap((s, i) => {
    const key = `${s.row}:${i}`;
    if (hash01(key) >= occupancy) { last = null; return []; }
    const free = CAR_MODELS.filter((m) => stalls[i - 1]?.row !== s.row || carLook(m) !== last);
    const model = free[Math.floor(hash01(key + 'm') * free.length)];
    last = carLook(model);
    return [{ ...s, model, colour: STREET_COLORS[Math.floor(hash01(key + 'c') * STREET_COLORS.length)], nudge: (hash01(key + 'n') - 0.5) * 0.3 }];
  });
}

/** Painted lettering on the dark transom. Its normal points out into the parking lot. */
function facadeLettering(slot, name, { font, fill, width, height }) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 128;
  const ink = canvas.getContext('2d');
  ink.font = font;
  ink.textAlign = 'center';
  ink.textBaseline = 'middle';
  ink.fillStyle = fill;
  ink.fillText(name.toUpperCase(), 512, 68);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  const material = new T.MeshStandardMaterial({ map, alphaTest: 0.4, roughness: 0.79 });
  const mesh = new T.Mesh(new T.PlaneGeometry(width, height), material);
  mesh.name = name + ' lettering';
  const [nx, , nz] = slot.normal;
  mesh.rotation.y = Math.atan2(nx, nz);
  mesh.position.set(slot.x + nx * 0.035, slot.y, slot.z + nz * 0.035);
  return mesh;
}

/**
 * Build the Marina landmarks into `scene`.
 *
 * Options:
 *  - world: the sim world from loadWorld() (ground heights; required unless `ground` is given)
 *  - ground: (x, z) => drawn ground height (default meshGroundHeight(world, x, z))
 *  - roads: roads.json (the prepared graph from loadWorld; keeps the fitness pad off the street)
 *  - harborPlan: harbor.plan from createHarbor(); computed with planHarbor() when absent
 *  - hideBuildings: (ids, records) => void, hides the DataSF buildings the landmarks replace; records
 *    are their BuildingCollider entries (from `world`) for the far skyline's hull mask
 *  - waterY: the drawn water plane (0)
 *  - quality: 'low' shortens the draw distances
 *  - shadows: buildings cast shadows (default true; off at low quality)
 *  - cars: park cars in the store's lot (default true; a number from 0 to 1 is the share that stands); loadVehicle: async (id) => THREE.Object3D
 *  - lotTrees: 'own' (default) draws the lot's trees here; 'city' leaves them to the city's tree
 *    layer, after the integrator appends `lotTrees` records to the trees world.mjs loads
 *  - sites: which sites to build (default all five)
 *
 * Returns { group, sites, replacedBuildings, signSlot, ready, update(car, seconds), setWeather(id),
 * info(), dispose() }.
 */
export function* marinaLandmarksSteps(scene, options = {}) {
  if (!scene || typeof scene.add !== 'function') throw TypeError('createMarinaLandmarks needs a scene');
  const { world = null, roads = null, waterY = 0, quality = 'high', hideBuildings = null } = options;
  const ground = options.ground ?? (world ? (x, z) => meshGroundHeight(world, x, z) : null);
  if (!ground) throw TypeError('createMarinaLandmarks needs world or ground');
  const budget = quality === 'low' ? LOW : BUDGET;
  const shadows = options.shadows !== false && quality !== 'low';
  const wanted = new Set(options.sites ?? Object.keys(SITES));
  const started = performance.now();

  const group = new T.Group();
  group.name = 'waterfront-marina-landmarks';
  group.visible = false; // (until it is complete)
  scene.add(group);
  const materials = { ...createMaterials(), ...createShoreMaterials(), ...createAquaticMaterials() };
  // The Scott Street pier deck: weathered timber boards laid across its run, mapped from world x/z.
  useDeckMaps(materials.deck, 'timber', { worldAxis: deckAxis(pierOutline) });
  const sites = {};
  const report = {};
  const add = function* (id, build) {
    if (!wanted.has(id)) return;
    const t0 = performance.now();
    const kit = new Kit(materials), near = new Kit(materials);
    const main = new T.Group(), detail = new T.Group();
    main.name = `marina:${id}`;
    detail.name = `marina:${id}:detail`;
    report[id] = yield* stepsOf(build(kit, near));
    yield;
    const triangles = (yield* kit.buildSteps(main, `marina:${id}`, { shadows })) + (yield* near.buildSteps(detail, `marina:${id}:detail`, { shadows: false }));
    main.add(detail);
    group.add(main);
    sites[id] = { main, detail, triangles, ms: performance.now() - t0, ...SITES[id] };
  };
  let plan = options.harborPlan ?? null;
  yield* add('fort-mason', (k, n) => fortMasonSteps(k, n, { ground }));
  // These neighboring silhouettes share a material. Store their triangles consecutively so
  // either one, or both together, can be submitted with a single draw.
  yield;
  const distant = new Builder();
  const coveSites = [];
  if (wanted.has('aquatic-park')) {
    yield* add('aquatic-park', (k, n) => aquaticParkSteps(k, n, { ground, distant }));
    coveSites.push({ site:sites['aquatic-park'], start:0, end:distant.p.length / 3 });
  }
  if (wanted.has('municipal-pier')) {
    yield* add('municipal-pier', (k, n) => buildMunicipalPier(k, n));
    const start = distant.p.length / 3;
    addDistantPier(distant);
    coveSites.push({ site:sites['municipal-pier'], start, end:distant.p.length / 3 });
  }
  let silhouette;
  if (coveSites.length) {
    silhouette = new T.Mesh(distant.geometry(), materials.matte);
    silhouette.name = 'Aquatic Park distant shoreline, museum and pier';
    silhouette.visible = false;
    group.add(silhouette);
  }
  let stalls = [], lotTrees = [];
  yield* add('grocery', (k, n) => {
    const r = buildGrocery(k, n, { ground, drawTrees: options.lotTrees !== 'city' });
    stalls = r.stalls;
    lotTrees = lotTreeRecords(r.trees);
    return { base: +r.base.toFixed(2), stalls: r.stalls.length, trees: r.trees.length };
  });
  yield;
  const grocerySlot = sites.grocery ? signSlot(ground) : null;
  const lettering = [];
  const addLettering = (site, slot, name, style) => {
    const mesh = facadeLettering(slot, name, style);
    if (!mesh) return;
    sites[site].detail.add(mesh);
    lettering.push(mesh);
  };
  if (sites['municipal-pier']) addLettering('municipal-pier', municipalClosureSlot(), 'Pier Closed', {font:'bold 114px Arial',fill:'#97382d',width:1.75,height:.23});
  if (grocerySlot && options.groceryName) addLettering('grocery', grocerySlot, options.groceryName, {font:'bold 100px Arial, sans-serif',fill:'#fff4dd',width:11.6,height:1.45});
  yield;
  if (sites['aquatic-park']) {
    const style = {font:'bold 77px Arial, sans-serif',fill:'#43535a'};
    addLettering('aquatic-park', museumStreetSignSlot(), 'Maritime Museum', {...style,width:9.5,height:1.1});
    const ends = museumLettering(); // "MARITIME MUSEUM" round both rounded ends, as on the building
    if (ends) { sites['aquatic-park'].main.add(ends); lettering.push(ends); }
  yield;
    const life = aquaticLife(); // people on the bleachers, walks, sand and in the boats
    if (life) sites['aquatic-park'].detail.add(life.group);
  }
  yield* add('moscone', (k, n) => mosconeSteps(k, n, { ground }));
  const streetGap = roads ? streetGapFn(roads) : null;
  yield* add('fitness', (k, n) => buildFitness(k, n, { ground, streetGap }));
  const harborReady = wanted.has('harbor') && !plan
    ? import('../harbor/plan.mjs').then(({ planHarbor }) => { plan = planHarbor({ world, ground, roads, waterY, surveyedFuelDock: true }); })
    : Promise.resolve();
  const addHarbor = () => add('harbor', (k, n) => ({
    ...buildHarborAdditions(k, n, { ground, plan, waterY }),
    office: buildHarborOffice(k, n, ground),
    scott: buildScottPier(k,n),
  }));
  if (plan) yield* addHarbor();

  for (const site of Object.keys(SHORE_SITES)) yield* add(site, (k, n) => ({ buildings: SHORE_BUILDERS[site](k, n, ground) }));

  yield;
  const replacedBuildings = REPLACED_BUILDINGS.filter((id) => {
    if (SHORE_REPLACES[id]) return wanted.has(SHORE_REPLACES[id]);
    if (id === HARBOR_OFFICE_ID) return wanted.has('harbor');
    if (AQUATIC_IDS.has(id)) return wanted.has('aquatic-park');
    if (id.startsWith('201006.0000431')) return wanted.has('grocery');
    if (CLUBHOUSE.replaces.includes(id) || FIELDHOUSE.replaces.includes(id)) return wanted.has('moscone');
    return wanted.has('fort-mason');
  });
  // The replaced DataSF records themselves (footprint, baseY, topY), for the far skyline's mask.
  const keep = new Set(replacedBuildings);
  const replacedRecords = world ? world.tiles.flatMap((t) => (t.buildings ?? []).filter((b) => keep.has(b.id))) : [];
  if (typeof hideBuildings === 'function' && replacedBuildings.length) hideBuildings(replacedBuildings, replacedRecords);

  let disposed = false, seenX = Infinity, seenZ = Infinity, glow = 0, shoreNight = 0;
  // Parked cars: each vehicle model merged into a paint mesh and a parts mesh, instanced.
  const cars = { group: new T.Group(), count: 0, meshes: [], materials: [], error: null, setViewer: null };
  cars.group.name = 'marina:grocery:cars';
  if (sites.grocery) sites.grocery.main.add(cars.group);
  const parked = !sites.grocery ? [] : parkedCars(stalls, GROCERY_LOT.occupancy).filter((c, i) => keepsParked(`grocery-${i}`, Number(options.cars ?? 1)));
  const carsReady = parked.length
    ? parkCars(cars.group, parked, { load: options.loadVehicle, loadFar: options.loadVehicleFar, ground, shadows, disposed: () => disposed }).then((r) => { Object.assign(cars, { count: r.count, meshes: r.meshes, materials: r.materials ?? [], error: r.error, setViewer: r.setViewer ?? null }); if (Number.isFinite(seenX)) cars.setViewer?.(seenX, seenZ); })
    : Promise.resolve();

  const visible = (car) => {
    for (const s of Object.values(sites)) {
      const d = Math.max(0, Math.hypot(car.x - s.centre[0], car.z - s.centre[1]) - s.radius);
      s.main.visible = d < Math.min(s.far ?? Infinity, budget.far);
      s.detail.visible = d < Math.min(s.detailRange ?? Infinity, budget.near);
      s.distance = d;
    }
    if (silhouette) {
      let start = Infinity, end = 0;
      for (const range of coveSites) {
        const site = range.site;
        site.distantVisible = site.main.visible && !site.detail.visible;
        site.main.visible = site.detail.visible;
        if (site.distantVisible) {
          start = Math.min(start, range.start);
          end = range.end;
        }
      }
      silhouette.visible = end > start;
      if (silhouette.visible) silhouette.geometry.setDrawRange(start, end - start);
    }
    if (sites.grocery) cars.group.visible = Math.hypot(car.x - SITES.grocery.centre[0], car.z - SITES.grocery.centre[1]) < budget.cars + SITES.grocery.radius;
    if (cars.group.visible) cars.setViewer?.(car.x, car.z);
  };
  const ready = Promise.all([harborReady.then(() => { if (!disposed && wanted.has('harbor') && !sites.harbor) runSteps(addHarbor()); }), carsReady]).then(() => api);
  const buildMs = performance.now() - started;

  const api = {
    group,
    sites,
    replacedBuildings,
    replacedRecords,
    /** Resolves once the harbor additions (when the plan was computed here) and the cars are in. */
    ready,
    /** The lot's trees as city tree records [id, x, z, class, height] (see options.lotTrees). */
    lotTrees,
    /** Position of the grocery store's lettering above the canopy. */
    signSlot: grocerySlot,
    update(car) {
      if (disposed || !car) return;
      if (Math.hypot(car.x - seenX, car.z - seenZ) < budget.recheckM) return;
      seenX = car.x; seenZ = car.z;
      visible(car);
    },
    /** `id` is the lamps id (clear, dusk, fog); `weather`, when given, the full weather id (night, blue-hour ...). */
    setWeather(id, weather) {
      glow = WINDOW_GLOW[id] ?? 0;
      materials.glass.emissiveIntensity = glow;
      shoreNight = SHORE_NIGHT[weather] ?? SHORE_NIGHT_BY_LAMPS[id] ?? 0;
      setShoreNight(materials, shoreNight);
      setAquaticNight(shoreNight);
    },
    info() {
      let draws = 0, triangles = 0;
      group.traverseVisible((o) => { if (o.isMesh) { draws++; triangles += Math.min(o.geometry.drawRange.count, o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3 * (o.isInstancedMesh ? o.count : 1); } });
      return {
        buildMs: +buildMs.toFixed(1),
        sites: Object.fromEntries(Object.entries(sites).map(([id, s]) => [id, { triangles: s.triangles, ms: +s.ms.toFixed(1), visible: Boolean(s.main.visible || s.distantVisible), distant: Boolean(s.distantVisible), detail: s.detail.visible, distance: s.distance === undefined ? null : +s.distance.toFixed(0) }])),
        report,
        replacedBuildings: [...replacedBuildings],
        hidden: typeof hideBuildings === 'function',
        cars: { placed: cars.count, wanted: parked.length, error: cars.error },
        draws,
        triangles: Math.round(triangles),
        glow,
        shoreNight,
        shoreLight: materials.lit.emissiveIntensity,
      };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      group.traverse((o) => { if (o.isMesh && !o.isInstancedMesh) o.geometry.dispose(); });
      for (const mesh of cars.meshes) { mesh.geometry.dispose(); mesh.dispose(); }
      for (const m of cars.materials) m.dispose();
      for (const mesh of lettering) { mesh.material.map.dispose(); mesh.material.dispose(); }
      for (const m of Object.values(materials)) m.dispose();
      group.removeFromParent();
    },
  };
  api.setWeather('dusk');
  group.visible = true;
  return api;
}
/** createMarinaLandmarks, all its steps at once. */
export function createMarinaLandmarks(...args) { return runSteps(marinaLandmarksSteps(...args)); }
