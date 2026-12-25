// Street life for the generic city (street-life build): facade pieces on the ordinary footprint
// buildings, parked cars at the kerbs, and street-tree infill. One object for city.js:
//   const life = createStreetLife(root, { roads, ground, groundReady, streetJson, occupied });
//   prepareBuildingGeometry(...) { ...; life.prepare(id, geometry, matrix, group, records); }
//   onUnload(group) { ...; life.unload(group); }
//   life.attach(streamer, { foliage });     // after the streamer: follows its hidden parcels
//   life.update(camera); life.nearby(point); life.keepOut(zones); life.info(); life.dispose();
//   life.clearway(zone); life.standingCars(box);   // a booked fare's kerb: no car is planned into it out of sight; the cars that stand (fare-kerb.mjs)
//   life.plannedOver(box);                         // the kerb under a box is planned
//   life.ready(group);                             // a tile is streamed in (a tile with no buildings has a free kerb)
//   life.kerbCarsNear(point, r); life.take(key);   // a kerb car the player drives off (kerb-cars.mjs)
//   life.step(contacts, world, dt, people); // each sim tick, after the cab: struck kerb cars move (kerb-cars.mjs)
//
// Drawing: two BatchedMeshes hold every piece (kit.mjs) as one multi-draw each: the near set (bays,
// cornices, doors, stairs, garages, awnings and tile roofs; it casts shadows) and the far set (simple
// bays and cornices, no shadows). Parked cars are a third: their families' distance bodies. Each refresh (the camera moved 10 m, or a
// tile was planned) picks the pieces within their distance, the far form beyond the near radius.
// The batched meshes cull per piece against the view and the sun's light box.
// Parked cars are bodies the player can shove (nearby, step: kerb-cars.mjs); a struck car is drawn where it
// slid without a full refresh (its draw slots are moved in place).
import { fleetDrawLift } from '../vehicle-ground.mjs';
import * as THREE from 'three';
import { buildKit } from './kit.mjs';
import { planBuilding, planKerb, sharedRoadIndex, districtLookup, pointGrid, footprintsNear, builtAt } from './plan.mjs';
import { cleanRing } from '../city-air/roof-detail.mjs';
import { EXCLUDED_IDS } from './excluded-ids.mjs';
import { NORTH_BEACH_BOX, AIR_TREE_CLASSES } from '../city-air/trees.mjs';
import { foliagePlacements } from '../../src/render/street-trees.ts';
import { fcUniforms } from '../../src/render/materials.ts';
import { SHOP_DAY_LEVEL, SHOP_INTERIOR_GLSL } from '../../src/render/shop-interior.ts';
import { createRealCars, REAL_CAR_RANGE_M, REAL_CAR_MAX, realCarZone } from './real-cars.js';
import { clearOfOthers, createKerbCars, kerbCar, playerInBay, withoutTaken, KERB_REACH_M, REAL_CAR_MODELS } from './kerb-cars.mjs';
import { bodyLength, bodySize, createDistanceCars, distanceBodies, distanceCarsOn, releaseDistanceBodies } from '../car-finish/distance-cars.js';
import { carPixels } from '../fleet-tiers.mjs';
import { pageQuality } from '../load-time/quality.js';
import { parkingShade } from '../parked-detail.mjs';
import { skyShadeOn } from '../car-finish/sky-shade.mjs';
import { inClearway, clearwayBox, CLEARWAY_VIEW_M } from '../fare-kerb.mjs';
import { whenDrawn } from '../air-perf/hand-over.js';
import { phase } from '../air-perf/ready.js';
import { overlapsVehicleHeight, rockLift } from '../street-vehicles.mjs';
import { keepOutLookup } from './keep-out.mjs';
import { openings } from './openings.mjs';
import '../marina-boulevard/car-zone.mjs';   // registers the Marina Boulevard real-car zone

/** 3D distances (camera to piece) at which each form shows. */
// (carNear 80 -> 170, first-race polish 2026-12-03: past 80 m a kerb car was the 20-triangle far form, a plain dark
// box in the open lots along The Embarcadero; the 150-triangle car with wheels, glass and lamps now holds to 170 m)
export const RANGES = Object.freeze({ facadeNear: 150, smallNear: 110, facadeFar: 420, carNear: 170, carFar: 380, realNear: REAL_CAR_RANGE_M });
const KEEP_M = 15;
const SMALL = new Set(['door', 'stairs', 'garage', 'awning', 'shopfront']);
const TREE_RADIUS = 900, TREE_STEP = 150;
// The camera moves so far (m), or turns so far (the cosine), before the pieces are chosen again. Behind the loading poster
// they are chosen from the very place where the game opens: else some come a moment after the poster went.
const REFRESH_M = 10, REFRESH = { m: REFRESH_M, cos: .985 }, REFRESH_SETTLING = { m: .5, cos: .9999 };
// (the shade a car throws on the road fades out with the traffic's: traffic-view.js)
const SHADE_M = 65, SHADE_MAX = 80;
const HALF_TURN = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);

function geometryOf(g) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(g.pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(g.nrm, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(g.col, 3));
  geo.setAttribute('fcPaint', new THREE.Float32BufferAttribute(g.paint, 1));
  geo.setAttribute('fcGlow', new THREE.Float32BufferAttribute(g.glow, 1));
  geo.setAttribute('fcPane', new THREE.Float32BufferAttribute(g.pane, 4));
  geo.setIndex(g.idx);
  return geo;
}

// Glass with a room behind it (bay windows and shopfronts; kit.mjs `pane`). Until 2026-12-23 every one of
// these panes was a flat near-black panel. The view shifts what is behind the glass, a shade or curtains
// hang in about half the flats, and the sky veil is the one the footprint buildings' windows have.
const PANE_PARS = /* glsl */ `
varying float vSlGlow;
varying vec4 vSlPane;
flat varying float vSlSeed;
uniform float fcNight;
vec3 slReflect = vec3( 0.0 );
vec3 slLamp = vec3( 1.0, 0.72, 0.42 );
float slGlass = 0.0;
float fcHash( vec2 p ) {
  p = fract( p * vec2( 123.34, 456.21 ) );
  p += dot( p, p + 45.32 );
  return fract( p.x * p.y );
}
${SHOP_INTERIOR_GLSL}`;
const PANE_FRAGMENT = /* glsl */ `
  if ( vSlPane.z > 0.01 ) {
    vec2 slP = vSlPane.xy, slSize = vec2( vSlPane.z, abs( vSlPane.w ) );
    vec3 slDx = dFdx( - vViewPosition ), slDy = dFdy( - vViewPosition );
    vec2 slUx = dFdx( slP ), slUy = dFdy( slP );
    float slDet = slUx.x * slUy.y - slUx.y * slUy.x;
    vec3 slAlong = abs( slDet ) > 1e-9 ? normalize( ( slDx * slUy.y - slDy * slUx.y ) / slDet ) : vec3( 1.0, 0.0, 0.0 );
    vec3 slUp = mat3( viewMatrix ) * vec3( 0.0, 1.0, 0.0 ), slEye = normalize( vViewPosition );
    vec3 slOut = normalize( cross( slDx, slDy ) );
    float slFacing = abs( dot( slEye, slOut ) );
    vec2 slShift = clamp( vec2( dot( slEye, slAlong ), dot( slEye, slUp ) ) / max( slFacing, 0.28 ), vec2( -1.5 ), vec2( 1.5 ) );
    float slPx = max( length( slUx ), length( slUy ) );
    vec3 slRoom;
    if ( vSlPane.w < 0.0 ) {
      slRoom = fcShopRoom( slP, slSize, slShift, vSlSeed, slPx, 0.7 );
      slLamp = slRoom * vec3( 2.3, 2.0, 1.6 );
      slRoom *= ${SHOP_DAY_LEVEL.toFixed(2)};
    } else {
      vec2 slQ = ( slP - slShift * 0.7 ) / slSize;
      float slWarm = fract( vSlSeed * 7.1 );
      slRoom = mix( vec3( 0.040, 0.044, 0.048 ), vec3( 0.105, 0.088, 0.066 ), slWarm ) * mix( 0.45, 1.25, smoothstep( 0.0, 1.0, slQ.y ) );
      slRoom *= 1.0 - 0.45 * step( 0.55, fract( slQ.x * 1.3 + vSlSeed * 5.0 ) ) * step( slQ.y, 0.55 );
      vec2 slN = ( slP - slShift * 0.09 ) / slSize;
      float slKind = fract( vSlSeed * 23.0 );
      vec3 slCloth = mix( vec3( 0.34, 0.32, 0.28 ), vec3( 0.42, 0.42, 0.40 ), slWarm );
      if ( slKind < 0.34 ) slRoom = mix( slRoom, slCloth * 0.62, smoothstep( 0.0, 0.02, slN.y - ( 0.28 + slKind * 1.7 ) ) );
      else if ( slKind < 0.68 ) slRoom = mix( slRoom, slCloth * ( 0.55 + 0.14 * cos( slN.x * 60.0 ) * ( 1.0 - smoothstep( 0.01, 0.04, slPx ) ) ), smoothstep( 0.0, 0.03, abs( slN.x - 0.5 ) - ( 0.12 + 0.2 * slN.y * slWarm + 0.1 * slKind ) ) );
      slLamp *= 0.55 + 6.0 * slRoom;
    }
    vec3 slR = reflect( - slEye, slOut );
    float slSkyward = dot( slR, slUp );
    float slOblique = 1.0 - slFacing;
    float slVeil = ( 0.075 + 0.30 * slOblique * slOblique * slOblique ) * ( 1.0 - fcNight );
    slReflect = mix( vec3( 0.34, 0.36, 0.38 ), vec3( 0.42, 0.58, 0.80 ), smoothstep( -0.05, 0.4, slSkyward ) ) * slVeil;
    diffuseColor.rgb = slRoom * ( 1.0 - min( 0.8, slVeil * 2.2 ) );
    slGlass = 1.0;
  }
`;

/** Paint where fcPaint is 1 (body, door, cloth); rooms behind the glass, lit at night for some. */
export function streetLifeMaterial() {
  const m = new THREE.MeshStandardMaterial({ name: 'fc:street-life', vertexColors: true, roughness: 0.78, metalness: 0, side: THREE.DoubleSide });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.fcNight = fcUniforms.fcNight;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float fcPaint;\nattribute float fcGlow;\nattribute vec4 fcPane;\nvarying float vSlGlow;\nvarying vec4 vSlPane;\nflat varying float vSlSeed;')
      .replace('#include <color_vertex>', `vColor = vec4( 1.0 );
#ifdef USE_COLOR
  vColor.rgb *= color;
#endif
#ifdef USE_BATCHING_COLOR
  vColor.rgb *= mix( vec3( 1.0 ), getBatchingColor( getIndirectIndex( gl_DrawID ) ).rgb, fcPaint );
#endif`)
      .replace('#include <batching_vertex>', `#include <batching_vertex>
#ifdef USE_BATCHING
  vec3 slOrigin = batchingMatrix[ 3 ].xyz;
#else
  vec3 slOrigin = vec3( 0.0 );
#endif
  // (one seed a window: its lower left corner, so the four corners of a pane agree)
  vec2 slCell = floor( ( position.xy - fcPane.xy ) * 1.7 + 0.5 );
  vSlSeed = fract( sin( dot( slCell + floor( slOrigin.xz * 4.0 ) * 0.173, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
  vSlPane = fcPane;
  float slShop = step( fcPane.w, -0.01 );
  // (one lamp a floor: the three sides of a bay are one room)
  vSlGlow = fcGlow * max( slShop, step( 0.58, fract( sin( dot( vec2( floor( ( position.y - fcPane.y ) * 0.33 + 0.1 ) * 1.31 ) + floor( slOrigin.xz * 4.0 ) * 0.173, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ) ) );`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + PANE_PARS)
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + PANE_FRAGMENT)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = mix( roughnessFactor, 0.12, slGlass );')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += slReflect + vSlGlow * fcNight * slLamp * 0.85;');
  };
  m.customProgramCacheKey = () => 'fc:street-life:v3';
  return m;
}

export function createStreetLife(parent, options = {}) {
  const kit = buildKit();
  const names = Object.keys(kit);
  const material = streetLifeMaterial();
  const make = (count, name, shadows, names) => {
    const sum = (f) => names.reduce((s, n) => s + f(kit[n]), 0);
    const mesh = new THREE.BatchedMesh(count, sum((g) => g.vertexCount), sum((g) => g.idx.length), material);
    mesh.name = name;
    mesh.sortObjects = false;
    mesh.perObjectFrustumCulled = true;
    mesh.frustumCulled = false;
    mesh.castShadow = shadows;
    mesh.receiveShadow = true;
    const ids = new Map(names.map((n) => [n, mesh.addGeometry(geometryOf(kit[n]))]));
    return { mesh, ids, used: 0, capacity: count };
  };
  const tris = new Map(names.map((n) => [n, kit[n].triangles]));
  const isCar = (n) => /^car(far)?-/.test(n), pieces = names.filter((n) => !isCar(n));
  const near = make(14000, 'street-life:near', true, pieces), far = make(16000, 'street-life:far', false, pieces);
  parent.add(near.mesh, far.mesh);
  // Past the real models a kerb car wears its family's distance body (car-finish/distance-cars.js). The kit's plain
  // boxes only stand in until that file is here (and stay when it can not be had).
  const standing = (options.parkedLevel ?? 1) > 0; // (no parked cars today: parked-share.mjs)
  let plain = make(standing ? 3000 : 1, 'street-life:plain-cars', true, names.filter(isCar)), bodies = null, lengths = null;
  parent.add(plain.mesh);
  let disposed = false, shade = null, shaded = 0;
  (options.distanceBodies ?? (distanceCarsOn && standing ? distanceBodies() : Promise.resolve(null))).then((shapes) => {
    if (!shapes || disposed) return;
    const families = Object.values(REAL_CAR_MODELS);
    if (families.some((id) => !shapes.has(id + ':2'))) return;
    // (a phone's picture is small: the two smaller bodies do there, and take less memory than the boxes did)
    bodies = createDistanceCars(parent, shapes, { families, capacity: 3000, sizes: pageQuality.level === 'low' ? [2, 3] : [1, 2, 3], end: RANGES.carFar, name: 'street-life:cars' });
    bodies.mesh.visible = near.mesh.visible;
    if (skyShadeOn) shade = parkingShade(parent, SHADE_MAX);
    lengths = new Map(families.map((id) => [id, bodyLength(shapes.get(id + ':2'))]));
    const boxes = plain.mesh;
    plain = null;
    whenDrawn([bodies.mesh], () => { boxes.removeFromParent(); boxes.dispose(); }); // (they stand there until the bodies can be drawn)
    if (pageQuality.handheld) releaseDistanceBodies();
    dirty = true;
  });
  // The nearest kerb cars draw from the fleet's real models (real-cars.js); the kit car beyond.
  const real = createRealCars(parent, { onReady: () => { dirty = true; } });
  const kerb = createKerbCars();
  let drawGen = 0; // (each refresh: a car's draw slot from an older refresh is stale)

  const roads = options.roads ?? { edges: [], nodes: [] };
  const index = sharedRoadIndex(roads);
  const degree = new Map();
  for (const e of roads.edges ?? []) for (const n of [e.a, e.b]) degree.set(n, (degree.get(n) ?? 0) + 1);
  const ground = options.ground ?? (() => 0);
  const groundReady = options.groundReady ?? (() => true);
  let occupied = options.occupied ?? null;
  // Kerb cars keep out of buildings and off the water: the tile colliders (Map tileId -> { buildings }) give
  // the footprints of the tiles around the one being planned, and water(x, z) the ground's water mask.
  const colliders = options.colliders ?? null;
  const water = options.water ?? null;

  // Shared street data, loaded once (all optional: without it fewer gaps, no districts).
  const data = { ready: false, district: null, shops: new Map(), hydrants: null, noPark: null, trees: null, rules: new Map() };
  const json = options.streetJson ?? null;
  const load = (f) => (json ? Promise.resolve(json(f)).catch(() => null) : Promise.resolve(null));
  // (again with refreshData: the citywide street tables after the start-area ones, load-time/start-area.mjs)
  const readData = () => Promise.all(['districts.json', 'storefronts.json', 'hydrants.json', 'street-signs.json', 'street-trees.json', 'parking.json'].map(load))
    .then(([districts, storefronts, hydrants, signs, trees, parking]) => {
      data.shops.clear(); data.rules.clear();
      data.district = districtLookup(districts);
      for (const s of storefronts?.storefronts ?? []) {
        if (!s.buildingId || EXCLUDED_IDS.has(s.buildingId)) continue;
        if (!data.shops.has(s.buildingId)) data.shops.set(s.buildingId, []);
        data.shops.get(s.buildingId).push(s);
      }
      data.hydrants = pointGrid((hydrants?.hydrants ?? []).map((h) => [h.x, h.z]));
      data.noPark = pointGrid((signs?.curb ?? []).filter((c) => c.kind === 'noParking' || c.kind === 'tow').map((c) => [c.x, c.z]));
      data.trees = pointGrid((trees?.trees ?? []).filter(Array.isArray).map((t) => [t[1], t[2]]));
      for (const r of parking?.rules ?? []) {
        const k = r.edge + '/' + r.side;
        if (!data.rules.has(k)) data.rules.set(k, new Set());
        data.rules.get(k).add(r.kind);
      }
      data.ready = true;
    })
    .catch((err) => console.warn('[street-life] data', err));
  const loading = readData();

  const tiles = new Map(); // tileId -> { group, ids:Set, records:Map, wall:Map, planned, pieces, cars, trees, garages }
  const bare = new Map(); // group -> tileId: tiles streamed in with no buildings (no plan, no kerb cars)
  const isBare = (id) => { for (const b of bare.values()) if (b === id) return true; return false; };
  const byGroup = new Map();
  const hidden = new Set();
  // (keepOut: [{ x, z, r }]: no parked car drawn or met inside them; a trailer shot's drive line, waterfront/trailer)
  // (a race course hands several hundred zones: they are looked up by 32 m cell, not scanned)
  // (keep-out.mjs)
  let kept = keepOutLookup([]);
  // (clearway: the kerb a booked taxi fare pulls in to, waits at and pulls out of, waterfront/fare-kerb.mjs.
  // It acts when a tile is planned and never on a car that stands: a parked car is not taken away, or put
  // back, where it can be seen. The booking keeps its stops clear of the cars that stand: standingCars.)
  let clearZone = [], clearBox = null, clearwayLeftOut = 0, clearwayKeptInView = 0;
  // Kerb cars the player drove off (plan ids): never planned, drawn or met again.
  const taken = new Set();
  // Landmark lots own their own drawing and outlive a street tile. Their
  // cars share the same local index, impact simulation and door queries.
  const lotCars = new Map();
  let dirty = true, treesDirty = true, lastX = Infinity, lastY = Infinity, lastZ = Infinity, treeX = Infinity, treeZ = Infinity;
  let treesOff = false, foliage = null, shown = { near: 0, far: 0, cars: 0, trees: 0 }, carIndex = new Map(), planMs = 0;

  function tileBox(tileId) {
    const m = /^t(-?\d+)_(-?\d+)$/.exec(tileId);
    if (!m) return null;
    const ix = Number(m[1]), iz = Number(m[2]);
    return [ix * 500, iz * 500, ix * 500 + 500, iz * 500 + 500];
  }
  const skip = (id) => hidden.has(id) || EXCLUDED_IDS.has(id) || String(id).startsWith('marina-');

  function plan(t, eye = null) {
    const start = performance.now();
    const garages = [];
    t.pieces = [];
    const ctx = { index, ground, district: data.district, shops: data.shops, groundFloors: options.groundFloors === true, painted: options.painted, paintOf: options.paintOf };
    const buildings = [], box = t.box;
    for (const id of t.ids) {
      const b = t.records.get(id), pts = b && cleanRing(b.footprint);
      if (!pts) continue;
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const [x, z] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
      buildings.push({ id, pts, box: [x0, x1, z0, z1] });
    }
    // A front, a car or a tree at the tile's edge stands beside the next tile's buildings.
    const m = /^t(-?\d+)_(-?\d+)$/.exec(t.tileId);
    if (m && colliders) {
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        if (dx || dz) buildings.push(...footprintsNear(box, colliders.get(`t${Number(m[1]) + dx}_${Number(m[2]) + dz}`)?.buildings));
      }
    }
    if (options.yards !== false) ctx.built = builtAt(buildings);
    for (const id of t.ids) {
      const b = t.records.get(id);
      if (!b || skip(id)) continue;
      const { pieces, garages: g } = planBuilding(b, ctx);
      t.pieces.push(...pieces);
      garages.push(...g);
    }
    t.garages = garages;
    const nb = NORTH_BEACH_BOX;
    const { cars, trees } = planKerb(box, {
      roads, rules: data.rules, degree, ground, hydrants: data.hydrants, noPark: data.noPark,
      garages: pointGrid(garages), trees: data.trees, occupied, looks: options.looks, district: data.district, buildings, water, level: options.parkedLevel,
      clearTreeSite: options.clearTreeSite,
      skipTrees: (x, z) => x > nb.x0 && x < nb.x1 && z > nb.z0 && z < nb.z1,
    });
    t.cars = clearOfOthers(withoutTaken(cars, taken), (c) => carsNear(c.x, c.z, 12));
    if (clearBox !== null) {
      // (only a car out of sight: one within CLEARWAY_VIEW_M of the camera is planned where it stands)
      const all = t.cars.length;
      t.cars = t.cars.filter((c) => {
        if (!inClearway(c, clearZone, clearBox)) return true;
        if (!eye || Math.hypot(c.x - eye.x, c.z - eye.z) < CLEARWAY_VIEW_M) { clearwayKeptInView++; return true; }
        return false;
      });
      clearwayLeftOut += all - t.cars.length;
    }
    t.trees = trees;
    t.openings = null;
    t.planned = true;
    // Obstacles: a 20 m grid of the tile's cars.
    for (const c of t.cars) indexCar(c);
    planMs += performance.now() - start;
    dirty = true; treesDirty = true;
  }
  function indexCar(c) {
    c.cell = Math.floor(c.x / 20) + ',' + Math.floor(c.z / 20);
    if (!carIndex.has(c.cell)) carIndex.set(c.cell, []);
    carIndex.get(c.cell).push(c);
  }
  function unindexCar(c) {
    const l = carIndex.get(c.cell);
    if (!l) return;
    const i = l.indexOf(c); if (i >= 0) l.splice(i, 1);
    if (!l.length) carIndex.delete(c.cell);
  }
  function dropCars(t) {
    for (const c of t.cars ?? []) { unindexCar(c); kerb.drop(c); }
  }
  /** The kerb cars within `reach` of (x, z) (box test), not kept out. */
  function carsNear(x, z, reach) {
    const out = [];
    const i0 = Math.floor((x - reach) / 20), i1 = Math.floor((x + reach) / 20), j0 = Math.floor((z - reach) / 20), j1 = Math.floor((z + reach) / 20);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) for (const c of carIndex.get(i + ',' + j) ?? [])
      if (Math.abs(c.x - x) <= reach && Math.abs(c.z - z) <= reach && !kept(c)) out.push(c);
    return out;
  }

  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), s = new THREE.Vector3(), col = new THREE.Color();
  function put(set, piece, p) {
    if (set.used >= set.capacity) return;
    const gid = set.ids.get(piece);
    if (gid === undefined) return;
    const i = set.used++;
    if (i >= set.mesh.instanceCount) set.mesh.addInstance(gid); else set.mesh.setGeometryIdAt(i, gid);
    if (p.half && !bodies) p.slot = { set, i, gen: drawGen }; // moved in place when struck
    carEuler(p);
    m4.compose(v.set(p.x, p.y + (p.half ? fleetDrawLift(p.x, p.z) + rockLift(p.rock) : 0), p.z), q.setFromEuler(e), s.set(p.sx, p.sy, p.sz));
    set.mesh.setMatrixAt(i, m4);
    set.mesh.setColorAt(i, col.setRGB(p.color[0], p.color[1], p.color[2]));
    set.mesh.setVisibleAt(i, true);
  }
  let nearTris = 0, farTris = 0;
  const count = (set, piece) => { if (set === near) nearTris += tris.get(piece) ?? 0; else farTris += tris.get(piece) ?? 0; };
  // (the kit's frame has the nose at +z, so a struck car's rock, in the taxi's frame, turns the other way)
  /** Where a kerb car's distance body stands: the kit's nose is at +z, the family's at -z. */
  function placeBody(c) {
    const id = REAL_CAR_MODELS[c.type], k = Math.min(1.1, Math.max(0.9, (2 * c.half) / lengths.get(id)));
    carEuler(c);
    q.setFromEuler(e).multiply(HALF_TURN);
    return m4.compose(v.set(c.x, c.y + fleetDrawLift(c.x, c.z) + rockLift(c.rock), c.z), q, s.set(k, 1, k));
  }
  /** A kerb car past the real models, `d` metres off. */
  function putCar(c, d) {
    if (bodies) {
      c.body = bodySize(carPixels(d), c.body);
      const at = placeBody(c);
      const soft = shade && d < SHADE_M && shaded < SHADE_MAX;
      if (soft) shade.place(shaded++, at, 2 * c.r, 2 * c.half);
      const i = bodies.put(REAL_CAR_MODELS[c.type], c.body, at, col.setRGB(c.color[0], c.color[1], c.color[2]));
      c.slot = { body: true, i, gen: drawGen };
      // (the flat patch has a hard edge: only where there is no soft shade)
      if (!soft && d < RANGES.carNear) { put(near, c.patch, c); count(near, c.patch); }
      return;
    }
    const piece = d < RANGES.carNear ? c.piece : c.far;
    put(plain, piece, c); count(near, piece);
  }
  function carEuler(p) { e.set((p.pitch ?? 0) - (p.rock?.pitch ?? 0), p.angle, (p.roll ?? 0) - (p.rock?.roll ?? 0), 'YXZ'); }
  /** Redraw a struck kerb car where it now is, in the slots the last refresh gave it. */
  function moveDrawn(c) {
    if (c.lotChanged) {
      c.hidden = kept(c);
      c.lotChanged(c);
      if (c.use) kerbCar(c); // The lot can lift the tyres onto a kerb after the physics step.
      return;
    }
    if (c.slot?.gen === drawGen && c.slot.body) { if (c.slot.i >= 0) bodies.move(c.slot.i, placeBody(c)); }
    else if (c.slot?.gen === drawGen) {
      carEuler(c);
      m4.compose(v.set(c.x, c.y + fleetDrawLift(c.x, c.z) + rockLift(c.rock), c.z), q.setFromEuler(e), s.set(c.sx, c.sy, c.sz));
      c.slot.set.mesh.setMatrixAt(c.slot.i, m4);
    }
    real.place(c);
  }
  function finish(set, before) {
    for (let i = set.used; i < before; i++) set.mesh.setVisibleAt(i, false);
  }

  const sphere = new THREE.Sphere(), frustum = new THREE.Frustum(), pv = new THREE.Matrix4(), dir = new THREE.Vector3(), lastDir = new THREE.Vector3();
  let view = null;
  function refresh(cx, cy, cz) {
    const beforeNear = near.used, beforeFar = far.used, beforePlain = plain?.used ?? 0;
    near.used = 0; far.used = 0; drawGen++;
    if (plain) plain.used = 0;
    bodies?.begin();
    shaded = 0;
    let cars = 0;
    nearTris = 0; farTris = 0;
    const close = [];
    const reach = Math.max(RANGES.facadeFar, RANGES.carFar) + 360;
    const zone = realCarZone(cx, cz), realNear = zone?.range ?? RANGES.realNear;
    for (const t of tiles.values()) {
      if (!t.planned) continue;
      const tcx = t.box[0] + 250, tcz = t.box[1] + 250;
      if (Math.hypot(tcx - cx, tcz - cz) > reach) continue;
      for (const p of t.pieces) {
        const d = Math.hypot(p.x - cx, p.y - cy, p.z - cz);
        // (a piece on show keeps its form 15 m longer, so one at the limit does not come and go as the car turns)
        p.shown = d < (SMALL.has(p.piece) ? RANGES.smallNear : RANGES.facadeNear) + (p.shown ? KEEP_M : 0);
        if (p.shown) { put(near, p.piece, p); count(near, p.piece); }
        else if (p.far && d < RANGES.facadeFar) { put(far, p.far, p); count(far, p.far); }
      }
      for (const c of t.cars) {
        if (kept(c)) continue;
        const d = Math.hypot(c.x - cx, c.y - cy, c.z - cz);
        if (d < realNear) { c.realD = d; close.push([d, c]); cars++; }
        else if (d < RANGES.carFar + (bodies ? REFRESH_M : 0)) { // (what is drawn is chosen again every REFRESH_M: until then the shader's own range holds)
          putCar(c, d); cars++; }
      }
    }
    // Real models for the nearest REAL_CAR_MAX; a car whose model is still loading keeps the kit car.
    // Only cars in the view get a real model (a car behind the camera keeps the cheap kit car).
    close.sort((a, b) => a[0] - b[0]);
    const drawn = real.show(close.filter(([, c]) => !view || view.intersectsSphere(sphere.set(v.set(c.x, c.y + 0.8, c.z), c.half + 0.5))).map((o) => o[1]), zone?.max ?? REAL_CAR_MAX, (c) => c.realD);
    for (const [d, c] of close) {
      if (drawn.has(c)) { if (!skyShadeOn) { put(near, c.patch, c); count(near, c.patch); } c.body = 1; if (bodies) c.slot = null; } else putCar(c, d);
    }
    finish(near, beforeNear); finish(far, beforeFar);
    if (plain) finish(plain, beforePlain);
    bodies?.finish();
    shade?.finish(shaded);
    nearTris += bodies?.info().triangles ?? 0;
    shown.near = near.used; shown.far = far.used; shown.cars = cars; shown.nearTris = nearTris; shown.farTris = farTris;
    const r = real.info(); shown.realCars = r.shown; shown.realTris = r.triangles; shown.realModels = r.models;
  }

  function replant(cx, cz) {
    if (!foliage) return;
    const list = [];
    for (const t of tiles.values()) {
      if (!t.planned) continue;
      if (Math.hypot(t.box[0] + 250 - cx, t.box[1] + 250 - cz) > TREE_RADIUS + 360) continue;
      for (const tr of t.trees) if (Math.hypot(tr[1] - cx, tr[2] - cz) < TREE_RADIUS) list.push(tr);
    }
    const placements = foliagePlacements(list, AIR_TREE_CLASSES, ground);
    foliage.setPlacements('street-life', placements);
    shown.trees = placements.length;
    treeX = cx; treeZ = cz; treesDirty = false;
  }

  const api = {
    prepare(tileId, geometry, matrix, group, records) {
      const ranges = geometry?.userData?.fcBuildings;
      const box = tileBox(tileId);
      if (!Array.isArray(ranges) || !records || !group || !box) return;
      let t = tiles.get(tileId);
      if (!t || t.group !== group) {
        if (t) { dropCars(t); byGroup.delete(t.group); }
        t = { tileId, group, box, ids: new Set(), records, planned: false, pieces: [], cars: [], trees: [], garages: [] };
        tiles.set(tileId, t); byGroup.set(group, t);
      }
      const index = geometry.getIndex();
      for (const [id, first, count] of ranges) {
        if (typeof id !== 'string' || count <= 0) continue;
        // A cut range (all indices equal) is a parcel the streamer collapsed.
        if (index && index.getX(first) === index.getX(first + count - 1) && index.getX(first) === index.getX(first + (count >> 1))) continue;
        t.ids.add(id);
      }
      if (t.planned) { dropCars(t); t.planned = false; }
    },
    /** A tile is streamed in and built (the streamer's onReady). A tile with no buildings (a park: Lincoln Park,
     *  the golf course) has no street-life plan and never gets kerb cars, so its kerb counts as planned and free:
     *  before, plannedOver() was false there for ever and no fare stop could be booked near the cab (playthrough
     *  bots, starts, Lincoln Park · El Camino Del Mar: "E booked no fare in 30 s"). */
    ready(group) {
      const id = /^tile:(.+)$/.exec(group?.name ?? '')?.[1];
      if (id && !byGroup.has(group)) bare.set(group, id);
    },
    unload(group) {
      bare.delete(group);
      const t = byGroup.get(group);
      if (!t) return;
      dropCars(t);
      byGroup.delete(group); tiles.delete(t.tileId);
      dirty = true; treesDirty = true;
    },
    attach(streamer, { foliage: layer = null } = {}) {
      foliage = layer;
      try { if (new URLSearchParams(globalThis.location?.search ?? '').has('perf')) globalThis.__fcStreetLife = api; } catch { /* no page */ }
      for (const name of ['hideBuildings', 'hideFacadeDetails']) {
        const original = streamer?.[name];
        if (typeof original !== 'function') continue;
        streamer[name] = function (ids) {
          const list = [...ids];
          let changed = false;
          for (const id of list) if (!hidden.has(id)) { hidden.add(id); changed = true; }
          if (changed) for (const t of tiles.values()) if (t.pieces.some((p) => hidden.has(p.id))) { t.pieces = t.pieces.filter((p) => !hidden.has(p.id)); dirty = true; }
          return original.call(this, list);
        };
      }
    },
    setOccupied(fn) { occupied = fn; },
    /** Review switch (?perf pages): hide or show the pieces and the infill trees, to measure their cost. */
    setShown(parts = {}) {
      if ('pieces' in parts) { near.mesh.visible = !!parts.pieces; far.mesh.visible = !!parts.pieces; (bodies ?? plain).mesh.visible = !!parts.pieces; real.group.visible = !!parts.pieces; }
      if ('trees' in parts) { treesOff = !parts.trees; if (treesOff) foliage?.removePlacements?.('street-life'); else treesDirty = true; }
    },
    /** Once per frame: plan one waiting tile, then refresh what is drawn when the camera moved. */
    update(camera) {
      const p = camera?.position;
      if (!p) return;
      if (data.ready) {
        let best = null, bd = Infinity;
        for (const t of tiles.values()) {
          if (t.planned) continue;
          const d = Math.hypot(t.box[0] + 250 - p.x, t.box[1] + 250 - p.z);
          if (d < bd && groundReady(t.box[0] + 250, t.box[1] + 250)) { bd = d; best = t; }
        }
        if (best) plan(best, p);
      }
      camera.getWorldDirection?.(dir);
      const step = phase.settling ? REFRESH_SETTLING : REFRESH;
      if (dirty || Math.hypot(p.x - lastX, p.y - lastY, p.z - lastZ) > step.m || dir.dot(lastDir) < step.cos) {
        lastDir.copy(dir);
        if (camera.projectionMatrix && camera.matrixWorldInverse) {
          camera.updateMatrixWorld?.();
          view = frustum.setFromProjectionMatrix(pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
        } else view = null;
        refresh(p.x, p.y, p.z);
        lastX = p.x; lastY = p.y; lastZ = p.z; dirty = false;
      }
      if (!treesOff && (treesDirty || Math.hypot(p.x - treeX, p.z - treeZ) > TREE_STEP)) replant(p.x, p.z);
    },
    /** No parked car inside these circles ([{ x, z, r }], [] for none): a trailer shot's drive line. */
    keepOut(zones = []) {
      kept = keepOutLookup(zones);
      for (const c of lotCars.values()) {
        if (kept(c) !== c.hidden) moveDrawn(c);
      }
      dirty = true;
      return kept.size;
    },
    /** Register a loaded batch once. A player may already occupy a bay
     * when a slow model arrives. Leave that space clear for this visit. */
    registerLot(cars, changed, player) {
      for (const c of cars) {
        if (taken.has(c.id) || lotCars.has(c.id) || playerInBay(c, player)) {
          c.hidden = true;
          continue;
        }
        c.hidden = kept(c);
        c.lotChanged = changed;
        lotCars.set(c.id, c);
        indexCar(c);
      }
    },
    /** No parked car reaching into these circles ([{ x, z, r }], [] for none) is planned from now on, beyond CLEARWAY_VIEW_M
     *  of the camera: a booked fare's kerb (waterfront/fare-kerb.mjs). The cars already standing stay as they are. */
    clearway(zone = []) { clearZone = zone.map(({ x, z, r }) => ({ x, z, r })); clearBox = clearwayBox(clearZone); return clearZone.length; },
    /**
     * The kerb cars that stand (their tile is planned: they are drawn, or will be as the camera nears) in
     * or within a car's length of the box [x0, z0, x1, z1], each where it is now. A fare's stop is booked
     * clear of them (fare-kerb.mjs kerbFree); a street not planned yet has none.
     */
    /** Is every 500 m tile under the box [x0, z0, x1, z1], or within a car's reach of it (standingCars' pad), streamed
     *  in and planned (its kerb cars stand)? A car centred just over a tile edge can reach into the box. */
    plannedOver(box) {
      if (!box) return false;
      const pad = 3;
      for (let i = Math.floor((box[0] - pad) / 500); i <= Math.floor((box[2] + pad) / 500); i++) for (let j = Math.floor((box[1] - pad) / 500); j <= Math.floor((box[3] + pad) / 500); j++)
        if (!tiles.get(`t${i}_${j}`)?.planned && !isBare(`t${i}_${j}`)) return false;
      return true;
    },
    standingCars(box) {
      const out = [];
      if (!box || !carIndex.size) return out;
      const pad = 3, i0 = Math.floor((box[0] - pad) / 20), i1 = Math.floor((box[2] + pad) / 20), j0 = Math.floor((box[1] - pad) / 20), j1 = Math.floor((box[3] + pad) / 20);
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) for (const c of carIndex.get(i + ',' + j) ?? []) out.push(c);
      return out;
    },
    /**
     * The kerb cars within r metres (at most KERB_REACH_M) of a point's plan position, as kerbCar() gives
     * them: each where it stands now (a car the cab shoved has moved), `speed` over 0 while it still slides.
     */
    kerbCarsNear(point, r = 6) {
      const out = [];
      if (!point || !carIndex.size) return out;
      for (const c of carsNear(point.x, point.z, Math.min(r, KERB_REACH_M))) {
        const use = kerbCar(c);
        if (use) out.push(use);
      }
      return out;
    },
    /**
     * The player drives a kerb car off: it leaves the kerb for good (the drawing, the grid, the cab's
     * collision bodies; never planned again). True when the car was there; the descriptor kerbCar() gave
     * for it then holds the pose it left from.
     */
    take(key) {
      const id = String(key).replace(/^kerb:/, '');
      if (taken.has(id)) return false;
      const lotCar = lotCars.get(id);
      if (lotCar) {
        unindexCar(lotCar);
        kerb.drop(lotCar);
        lotCars.delete(id);
        taken.add(id);
        lotCar.hidden = true;
        lotCar.lotChanged(lotCar);
        return true;
      }
      for (const t of tiles.values()) {
        const i = t.cars ? t.cars.findIndex((c) => c.id === id) : -1;
        if (i < 0) continue;
        const c = t.cars[i];
        kerbCar(c); // (its last pose, for whoever holds the descriptor)
        unindexCar(c); kerb.drop(c);
        t.cars.splice(i, 1);
        taken.add(id);
        dirty = true;
        return true;
      }
      return false;
    },
    /**
     * Parked cars near a point as circles (three along each car) carrying the car's body (kerb-cars.mjs):
     * for the cab the body it can shove (kerb.body, key 'kerb-N'); `onFoot`, for the walker, the body with a
     * top to jump onto and stand on (kerbCar().body, key 'kerb:<id>'; waterfront/foot-moves). One body a circle.
     * `fixed`: plain circles with no body, as before (a race: its boost, grace and rivals count bodies).
     */
    nearby(point, { fixed = false, onFoot = false } = {}) {
      const out = [];
      if (!point) return out;
      for (const c of carsNear(point.x, point.z, 11)) {
        if (c.lotChanged && !onFoot && !overlapsVehicleHeight(kerbCar(c), point)) continue;
        const fx = Math.sin(c.angle), fz = Math.cos(c.angle), along = c.half - c.r;
        const body = onFoot ? kerbCar(c)?.body ?? kerb.body(c) : fixed ? undefined : kerb.body(c);
        for (const a of [-along, 0, along]) out.push({ x: c.x + fx * a, z: c.z + fz * a, r: c.r, person: false, body });
      }
      return out;
    },
    /**
     * Each sim tick, after the cab's step: the kerb cars it struck (`contacts`) take the blow, and every
     * struck car slides on, stopping short of the people `people(point)` lists (circles with `person`).
     */
    step(contacts, world, dt, people = () => []) {
      kerb.hit(contacts);
      if (!kerb.moving()) return;
      for (const c of kerb.step(world, dt, (c) => carsNear(c.x, c.z, 7), people)) {
        const cell = Math.floor(c.x / 20) + ',' + Math.floor(c.z / 20);
        if (cell !== c.cell) { unindexCar(c); indexCar(c); }
        moveDrawn(c);
      }
    },
    /**
     * What a sidewalk garden (sidewalk-gardens/) must know of the houses: the district of a point (undefined while the
     * table loads), and for a street line a test `(x, z, r)`: does a garage door, a stair or a shop front open there?
     * That is null while a tile along the line is not planned.
     */
    houses: {
      district: (x, z) => (data.ready ? data.district?.(x, z) ?? null : undefined),
      doors(points) {
        const along = new Set();
        for (let i = 1; i < points.length; i++) {
          const [ax, az] = points[i - 1], [bx, bz] = points[i], n = Math.ceil(Math.hypot(bx - ax, bz - az) / 100) || 1;
          for (let k = 0; k <= n; k++) for (const [ox, oz] of [[14, 14], [14, -14], [-14, 14], [-14, -14]]) along.add(`t${Math.floor((ax + (bx - ax) * k / n + ox) / 500)}_${Math.floor((az + (bz - az) * k / n + oz) / 500)}`);
        }
        const open = [];
        for (const id of along) {
          const t = tiles.get(id);
          if (!t?.planned) { if (isBare(id)) continue; return null; }
          open.push(t.openings ??= openings(t.pieces, t.trees));
        }
        return (x, z, r) => open.some((o) => o(x, z, r));
      },
    },
    info() {
      let pieces = 0, cars = 0, trees = 0, planned = 0;
      for (const t of tiles.values()) { if (!t.planned) continue; planned++; pieces += t.pieces.length; cars += t.cars.length; trees += t.trees.length; }
      return { tiles: tiles.size, planned, pieces, cars, trees, shown: { ...shown }, planMs: Math.round(planMs), dataReady: data.ready, hidden: hidden.size, taken: taken.size, clearwayLeftOut, clearwayKeptInView };
    },
    loaded: loading,
    refreshData: readData,
    dispose() {
      foliage?.removePlacements?.('street-life');
      disposed = true;
      for (const set of [near, far, plain]) { set?.mesh.removeFromParent(); set?.mesh.dispose(); }
      bodies?.dispose();
      shade?.dispose();
      real.dispose();
      material.dispose();
      for (const c of lotCars.values()) kerb.drop(c);
      lotCars.clear();
      tiles.clear(); byGroup.clear(); carIndex.clear();
    },
  };
  return api;
}
