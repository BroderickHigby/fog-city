import { cullStaticInstances, passCullFor } from '../../src/render/pass-cull.ts';
import {createFallingLamps} from '../falling-lamps.js';
import {createBreakableProps} from '../breakable-props.mjs';
import {PROP_SPECS} from '../../src/sim/props.ts';
// The south waterfront, Ferry Building to South Beach Harbor: the Ferry Building's bay-side
// deck and ferry gates, Pier 14, the seawall promenade with its railing and twin-lantern lamps,
// the Rincon Park and Brannan Street Wharf greens, the historic pier fronts and slip-side sheds,
// the missing Pier 30-32 and Pier 40 decks, and South Beach Harbor's docks and boats.
//
//   import { createSouthWaterfront } from './south-waterfront/index.js';
//   const south = createSouthWaterfront(scene, { world, ground, roads, waterY: sky.waterY });
//   physics step:  obstacles: [..., ...south.nearby(car)]
//   each frame:    south.update(car, seconds, camera);
//   weather:       south.setWeather('dusk' | 'fog' | 'clear');
//   pedestrians:   south.deckHeight(x, z)   // walkable deck top, or null
//   teardown:      south.dispose();
//
// API.md (outside the repo, in the task's QA folder) gives the full contract and integration.
// No files, no network, no lights, no render targets. Budget: see BUDGET.
import * as T from 'three';
import { createGltfLoader } from '../../src/render/gltf-loader.ts';
import { CITY_ASSET_ROOT } from '../asset-root.mjs';
import { frame, planSouthWaterfront, CLEAR_ROAD_M } from './plan.mjs';
import {
  Builder, addDeck, addStrip, addRail, lampGeometries, addBench, pileGeometry, bollardGeometry, rockGeometry, addFacade, addSkin,
  addGangway, addFloat, addTerrace, addFlag, addGreen, addDock, addToe, labelAtlas, COLORS,
} from './models.js';
import {installRinconPaving} from '../city/rincon-paving.js';
import {deckAxis, deckUVs, useDeckMaps} from '../deck-surfaces/index.js';
import {applyLawnUVs, lawnHeight, lawnMaterial} from './lawns.js';
import { addPierOneShed } from './pier-one.js';
import { RoomBuilder, roomMaterial } from './shed-interior.js';
import { addHornblowerLanding } from './hornblower.js';
import { addCentralBulkheads, applyPierFinish, applyPierGlazing, applyPierParts } from './central-bulkheads.js';
import { installPierOneWingFinishes } from './pier-one-wing-materials.js';
import { addPierSeven } from './pier-seven.js';
import { NORTH_PIER_BUILDINGS, addNorthPierFronts, addNorthPierSides } from './north-piers.js';
import { CENTRAL_BULKHEADS, PIER_ONE, PIER_SEVEN, SUPPRESS, SOUTH_STOPS, VERIFIED, EXCLUDE, PIERS } from './sites.mjs';
import { createBoatGeometries, REF, triangles } from '../harbor/models.js';
import { MOTION_GLSL, PERIOD, sizeFactor, swellPhase, waveFactor } from '../harbor/motion.mjs';
import { HULL_COLORS, CANVAS_COLORS } from '../harbor/plan.mjs';
import { PRESETS } from '../art/presets.js';
import { meshGroundHeight, groundWater } from '../../src/sim/world.ts';

export { SUPPRESS, SOUTH_STOPS, VERIFIED, EXCLUDE };
/** Building records the drawn city should hide here (phantom lidar towers, a stale record, Gate E's box). */
export const SUPPRESS_BUILDING_IDS = Object.freeze(SUPPRESS.map((s) => s.id));

export const BUDGET = Object.freeze({
  /** A zone's merged meshes are hidden when the camera is farther than this from its box (metres). */
  zoneFar: 2400,
  /** Boats nearer than this use the detailed hull (metres); at most boatNearMax of them. */
  boatNear: 140, boatNearLeave: 155, boatNearMax: 90, boatFarCull: 3000, rebucketM: 8,
  /** Collision circles are binned in cells this size; nearby() reads the 3 x 3 cells round the car. */
  colliderCell: 16,
});
export const ZONES = Object.freeze([
  Object.freeze({ id: 'ferry', z0: -Infinity, z1: 200 }),
  Object.freeze({ id: 'rincon', z0: 200, z1: 640 }),
  Object.freeze({ id: 'piers', z0: 640, z1: 1150 }),
  Object.freeze({ id: 'south', z0: 1150, z1: Infinity }),
]);
const zoneIndex = (z) => Math.max(0, ZONES.findIndex((q) => z >= q.z0 && z < q.z1));
const LAMP_ON = 2.1, LAMP_OFF = 0.1;

// Gangway and float top faces are rectangles. Project onto their surveyed axis
// so the walking surface meets both rail edges at exactly the rendered elevation.
function boardingSurface(id, a, b, width) {
  const {dx, dz, nx, nz, L} = frame(a,b);
  const half = width / 2;
  const corner = ([x,z], side) => [x+side*nx*half,z+side*nz*half];
  const polygon = [corner(a,-1),corner(b,-1),corner(b,1),corner(a,1)];
  return {
    id, polygon, top:Math.max(a[2],b[2]),
    heightAt(x,z) {
      const along=(x-a[0])*dx+(z-a[1])*dz, across=(x-a[0])*nx+(z-a[1])*nz;
      // Roundoff comes from transforming the same endpoint to and from the world grid.
      if(along < -1e-7 || along > L+1e-7 || Math.abs(across) > half+1e-7) return null;
      return a[2]+(b[2]-a[2])*Math.max(0,Math.min(1,along/L));
    },
  };
}

function boatMaterial(uniforms) {
  const m = new T.MeshStandardMaterial({ name: 'south-waterfront-boat', vertexColors: true, roughness: 0.42, metalness: 0, envMapIntensity: 0.7 });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uHarborTime = uniforms.uHarborTime;
    shader.uniforms.uHarborWave = uniforms.uHarborWave;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute float aPart;
attribute vec3 aHull;
attribute vec3 aCanvas;
${MOTION_GLSL}`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
harborSetup();
objectNormal = harborTurn(objectNormal);`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
transformed = harborMove(transformed);
if (aPart > 2.5 && aMotion.w < 0.5) transformed = vec3(0.0, -6.0, 0.0);`)
      .replace('#include <color_vertex>', `#include <color_vertex>
if (aPart > 0.5 && aPart < 1.5) vColor.rgb *= aHull;
else if (aPart > 1.5 && aPart < 2.5) vColor.rgb *= aCanvas;`);
  };
  m.customProgramCacheKey = () => m.name;
  return m;
}
function boatMesh(geometry, capacity, material, name) {
  const g = geometry.clone();
  g.setAttribute('aHull', new T.InstancedBufferAttribute(new Float32Array(Math.max(1, capacity) * 3), 3));
  g.setAttribute('aCanvas', new T.InstancedBufferAttribute(new Float32Array(Math.max(1, capacity) * 3), 3));
  g.setAttribute('aMotion', new T.InstancedBufferAttribute(new Float32Array(Math.max(1, capacity) * 4), 4));
  const mesh = new T.InstancedMesh(g, material, Math.max(1, capacity));
  mesh.name = name; mesh.count = 0;
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  return mesh;
}

/**
 * Build the south waterfront into `scene`. Returns { group, plan, meshes, nearby, deckHeight,
 * update, setWeather, info, dispose, suppressBuildingIds, stops, walkable }.
 */
export function createSouthWaterfront(scene, { world = null, ground = null, roads = null, waterY = 0, quality = 'high', shadows = true, collide = true, labels = true, include = {}, benchModels = false } = {}) {
  if (!scene || typeof scene.add !== 'function') throw TypeError('createSouthWaterfront needs a scene');
  if (!world && typeof ground !== 'function') throw TypeError('createSouthWaterfront needs world or ground(x, z)');
  const t0 = performance.now();
  const groundAt = typeof ground === 'function' ? ground : (x, z) => meshGroundHeight(world, x, z);
  const waterAt = world ? (x, z) => groundWater(world, x, z) : null;
  const wanted = new Set([...PIERS.map((p) => p.building), ...NORTH_PIER_BUILDINGS, ...CENTRAL_BULKHEADS]);
  wanted.add(PIER_SEVEN.id);
  wanted.add(PIER_ONE.building);
  const records = new Map();
  for (const tile of world?.tiles ?? []) for (const b of tile.buildings) if (wanted.has(b.id)) records.set(b.id, b);
  const plan = planSouthWaterfront({ ground: groundAt, water: waterAt, roads, building: (id) => records.get(id) ?? null, waterY, include });
  const low = quality === 'low', castShadows = shadows && !low;

  const group = new T.Group();
  group.name = 'south-waterfront';
  scene.add(group);
  const mats = {
    deck: new T.MeshStandardMaterial({ name: 'south-waterfront-deck', vertexColors: true, roughness: 0.9, metalness: 0, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }),
    solid: new T.MeshStandardMaterial({ name: 'south-waterfront-solid', vertexColors: true, roughness: 0.82, metalness: 0, side: T.DoubleSide }),
    metal: new T.MeshStandardMaterial({ name: 'south-waterfront-metal', vertexColors: true, roughness: 0.48, metalness: 0.4, side: T.DoubleSide }),
    glow: new T.MeshStandardMaterial({ name: 'light_south-waterfront-lantern', vertexColors: true, roughness: 0.3, metalness: 0, emissive: new T.Color(0xffd29a), emissiveIntensity: LAMP_ON }),
    cloth: new T.MeshStandardMaterial({ name: 'south-waterfront-cloth', vertexColors: true, roughness: 0.92, metalness: 0, side: T.DoubleSide }),
  };

  // Deck tops, fascias and copings carry the marine concrete set as detail on their old colours,
  // 10 % darker (the flat decks read near white under the noon sun). Pier 3's asphalt keeps its own shading.
  useDeckMaps(mats.deck, 'concrete', {gain: 0.9, skipColor: [.167, .183, .202]});
  installRinconPaving(mats.deck,true);
  // ---- Merged static geometry, one builder per material per zone.
  const zones = ZONES.map((z) => ({ id: z.id, lawns: [], deck: new Builder(), solid: new Builder(), metal: new Builder(), cloth: new Builder(), glow: new Builder(), group: new T.Group(), meshes: [], parts: { rails: [], pickets: [], piles: [] } }));
  // Vertex ranges of a zone's metal builder that get a part finish (pier-finish.mjs; adjacent ranges join).
  const markPart = (list, start, end) => { if (end <= start) return; const last = list.at(-1); if (last && last[1] === start) last[1] = end; else list.push([start, end]); };
  const centroidZ = (poly) => poly.reduce((n, p) => n + p[1], 0) / poly.length;
  // Each deck top and promenade strip records its vertex range so deckUVs can run its joints across its own length.
  const deckRun = (b, ring, add) => { const start = b.p.length / 3; add(); (b.runs ??= []).push({ start, end: b.p.length / 3, origin: ring[0], axis: deckAxis(ring) }); };
  for (const d of plan.decks) { const b = zones[zoneIndex(centroidZ(d.polygon))].deck; deckRun(b, d.polygon, () => addDeck(b, d, waterY)); }
  for (const s of plan.strips) { const b = zones[zoneIndex(centroidZ(s.outer))].deck; deckRun(b, s.outer, () => addStrip(b, s, waterY)); }
  for (const t of plan.toes) addToe(zones[zoneIndex(centroidZ(t.rows.map((r) => [r.points[0][0], r.points[0][2]])))].solid, t);
  for (const r of plan.rails) { const z = zones[zoneIndex(r.line[0][1])], start = z.metal.p.length / 3; addRail(z.metal, r); markPart(z.parts.rails, start, z.metal.p.length / 3); }
  // benchModels: the street furniture kit draws plan.benches as textured GLB benches instead.
  if (!benchModels) for (const b of plan.benches) addBench(zones[zoneIndex(b.z)].solid, b.x, b.y, b.z, b.heading);
  const frontsStart = zones[0].solid.p.length / 3; // pier fronts whose walls weather (pier-finish.mjs)
  const labelRects = addNorthPierFronts(zones[0].solid, records, groundAt);
  const bulkheadLights={p:[],c:[]};
  const wingFinishes = {stucco: new Builder(), glass: new Builder(), floor: zones[0].deck};
  const glassStart = zones[0].metal.p.length / 3;
  labelRects.push(...addCentralBulkheads(zones[0].solid, records, groundAt, bulkheadLights, zones[0].metal, wingFinishes));
  const glassEnd = zones[0].metal.p.length / 3;
  addNorthPierSides(zones[0].solid,records,groundAt);
  const frontsEnd = zones[0].solid.p.length / 3;
  const rooms = new RoomBuilder();
  for (const f of plan.facades) {
    const rect = addFacade(zones[zoneIndex(f.a[1])].solid, f, rooms);
    if (rect && f.label) labelRects.push({ ...rect, text: f.label, zone: zoneIndex(f.a[1]) });
  }
  for (const s of plan.skins) addSkin(zones[zoneIndex(s.a[1])].solid, s, rooms);
  for (const gw of plan.gangways) addGangway(zones[zoneIndex(gw.a[1])].solid, zones[zoneIndex(gw.a[1])].metal, gw);
  for (const fl of plan.floats) addFloat(zones[zoneIndex(fl.z)].solid, zones[zoneIndex(fl.z)].metal, fl, waterY);
  for (const tier of plan.terraces) addTerrace(zones[zoneIndex(centroidZ(tier.polygon))].solid, tier);
  const flagColors = [[0.12, 0.2, 0.42], [0.86, 0.68, 0.2], [0.92, 0.92, 0.9], [0.12, 0.2, 0.42], [0.86, 0.68, 0.2], [0.92, 0.92, 0.9]];
  plan.flags.forEach((fl, i) => addFlag(zones[0].metal, zones[0].cloth, fl, flagColors[i % flagColors.length]));
  for (const bed of plan.greens) {
    const zone = zones[zoneIndex(centroidZ(bed.polygon))];
    zone.lawns.push(addGreen(zone.solid, bed));
  }
  for (const d of plan.docks) addDock(zones[zoneIndex(d.z)].solid, d, waterY);
  const disposables = [];
  installPierOneWingFinishes(zones[0], wingFinishes, disposables, castShadows);
  let publishAerial;
  const lawnPhoto = new Promise(resolve => { publishAerial = resolve; });
  const planted = plan.greens.length ? lawnMaterial(mats.solid, disposables, publishAerial) : null;
  const pierOne = records.get(PIER_ONE.building);
  const pierOneDeck = plan.decks.find(d => d.id === 'pier-one');
  const hornblower = plan.decks.find(d => d.id === 'hornblower-landing');
  if (hornblower) addHornblowerLanding(zones[0], hornblower, waterY);
  if (pierOne && pierOneDeck) addPierOneShed(zones[0], pierOne, pierOneDeck.top, disposables);
  const pierSeven = records.get(PIER_SEVEN.id);
  if (pierSeven) addPierSeven(pierSeven, zones[0], plan, waterY, disposables, zones[0].parts);
  // Medium and High: the piles join their zone's metal draw, in the pier finish's program (wet wood,
  // weed, mussels and the barnacle line at high water; pier-finish.mjs). Low keeps them instanced as before.
  // A pile under a deck edge has its head hidden by the deck: no cap.
  const mergedPiles = !low;
  if (mergedPiles) for (const p of plan.piles) {
    const z = zones[zoneIndex(p.z)], start = z.metal.p.length / 3, y0 = waterY - 0.6;
    z.metal.column(p.x, p.z, y0, y0 + Math.max(0.2, p.top - y0), 0.21, 0.21, 7, COLORS.pile, !p.underDeck);
    markPart(z.parts.piles, start, z.metal.p.length / 3);
  }
  for (const z of zones) {
    z.group.name = `south-waterfront-${z.id}`;
    for (const key of ['deck', 'solid', 'metal', 'cloth', 'glow']) {
      if (!z[key].triangles) continue;
      const geo = z[key].geometry();
      geo.computeBoundingBox();
      const hasTurf = key === 'solid' && z.lawns.length > 0;
      if (hasTurf) applyLawnUVs(geo, z.lawns);
      if (key === 'deck') deckUVs(geo, 'concrete', z.deck.runs);
      let material = hasTurf ? planted : mats[key];
      if (z === zones[0] && key === 'metal' && glassEnd > glassStart && low) {
        material = applyPierGlazing(geo, material, glassStart, glassEnd, {weather: false, waterY});
        disposables.push(material);
      }
      // Medium and High: every zone's metal draw (rails, Pier 7's pickets, piles; the ferry zone's panes)
      // in the pier finish's program, the one the ferry zone's solid draw uses.
      const parts = z.parts, panes = z === zones[0] && glassEnd > glassStart ? [[glassStart, glassEnd]] : [];
      if (key === 'metal' && !low && (panes.length || parts.rails.length || parts.pickets.length || parts.piles.length)) {
        material = applyPierParts(geo, material, {panes, ...parts}, {waterY});
        disposables.push(material);
      }
      // Medium and High: the pier fronts join the panes' program (glass panes, weathered walls, tide line).
      if (z === zones[0] && key === 'solid' && !hasTurf && !low) {
        material = applyPierFinish(geo, material, {walls: [[frontsStart, frontsEnd]], waterY});
        disposables.push(material);
      }
      const mesh = new T.Mesh(geo, material);
      mesh.name = `south-waterfront-${z.id}-${key}`;
      mesh.receiveShadow = true;
      mesh.castShadow = castShadows && key !== 'deck' && key !== 'cloth' && key !== 'glow';
      z.group.add(mesh); z.meshes.push(mesh); disposables.push(geo);
    }
    const box = new T.Box3();
    for (const m of z.meshes) box.union(m.geometry.boundingBox);
    z.box = box;
    z.triangles = z.meshes.reduce((n, m) => n + m.geometry.attributes.position.count / 3, 0);
    group.add(z.group);
    // The builders' number arrays are copied into the geometry; later closures keep the zone, so
    // drop them here (tens of MB of plain arrays otherwise stay live for the session).
    for (const key of ['deck', 'solid', 'metal', 'cloth', 'glow']) z[key] = null;
  }
  const fineFacadeMeshes = zones[0].meshes.filter(mesh => mesh.userData.detailDistance);

  // ---- Open pier doors: the shed interiors behind them, one interior-mapped draw.
  if (rooms.count) {
    const geo = rooms.geometry(), material = roomMaterial();
    material.side = T.DoubleSide;
    const interiors = new T.Mesh(geo, material);
    interiors.name = 'south-waterfront-shed-interiors';
    group.add(interiors); disposables.push(geo, material);
  }

  let historicLighting=null;
  if(bulkheadLights.p.length){
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(bulkheadLights.p,3));
    g.setAttribute('color',new T.Float32BufferAttribute(bulkheadLights.c,3));
    const material=new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide,transparent:true,
      blending:T.AdditiveBlending,depthWrite:false,toneMapped:false});
    historicLighting=new T.Mesh(g,material);
    historicLighting.name='central-pier-uplighting';
    zones[0].group.add(historicLighting);disposables.push(g,material);
  }

  // ---- Pier-number labels (one atlas, one draw).
  let labelMesh = null, labelMat = null;
  const atlas = labels ? labelAtlas(labelRects.map((r) => r.text)) : null;
  if (atlas) {
    const pos = [], uv = [], nor = [];
    labelRects.forEach((r, i) => {
      const v0 = 1 - (i + 1) / atlas.rows, v1 = 1 - i / atlas.rows;
      const c = [r.P(r.x - r.w / 2, r.y, r.z), r.P(r.x + r.w / 2, r.y, r.z), r.P(r.x + r.w / 2, r.y + r.h, r.z), r.P(r.x - r.w / 2, r.y + r.h, r.z)];
      // Readable from the street: the label's local x runs a->b, which reads right-to-left there.
      const u = [[1, v0], [0, v0], [0, v1], [1, v1]];
      for (const k of [0, 1, 2, 0, 2, 3]) { pos.push(...c[k]); uv.push(...u[k]); }
    });
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    g.computeVertexNormals(); void nor;
    labelMat = new T.MeshStandardMaterial({ name: 'south-waterfront-label', map: atlas.tex, alphaTest: 0.45, roughness: 0.85, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    labelMesh = new T.Mesh(g, labelMat);
    labelMesh.name = 'south-waterfront-labels';
    group.add(labelMesh); disposables.push(g, atlas.tex);
  }

  // ---- Instanced: lamps (pole + lantern glass), piles, bollards.
  const tmpM = new T.Matrix4(), tmpQ = new T.Quaternion(), tmpS = new T.Vector3(1, 1, 1), tmpP = new T.Vector3(), up = new T.Vector3(0, 1, 0);
  const lampGeo = lampGeometries();
  const lampPole = new T.InstancedMesh(lampGeo.pole, mats.metal, Math.max(1, plan.lamps.length));
  const lampGlass = new T.InstancedMesh(lampGeo.glass, mats.glow, Math.max(1, plan.lamps.length));
  plan.lamps.forEach((l, i) => {
    tmpM.compose(tmpP.set(l.x, l.y, l.z), tmpQ.setFromAxisAngle(up, -l.heading), tmpS.set(1, 1, 1));
    lampPole.setMatrixAt(i, tmpM); lampGlass.setMatrixAt(i, tmpM);
  });
  lampPole.count = lampGlass.count = plan.lamps.length;
  lampPole.name = 'south-waterfront-lamp-poles'; lampGlass.name = 'south-waterfront-lamp-lanterns';
  lampPole.castShadow = castShadows;
  const pileList = mergedPiles ? [] : plan.piles;
  const pileGeo = pileGeometry(), piles = new T.InstancedMesh(pileGeo, mats.solid, Math.max(1, pileList.length));
  pileList.forEach((p, i) => piles.setMatrixAt(i, tmpM.compose(tmpP.set(p.x, waterY - 0.6, p.z), tmpQ.identity(), tmpS.set(1, Math.max(0.2, p.top - waterY + 0.6), 1))));
  piles.count = pileList.length; piles.name = 'south-waterfront-piles'; piles.visible = pileList.length > 0;
  const bollardGeo = bollardGeometry(), bollards = new T.InstancedMesh(bollardGeo, mats.solid, Math.max(1, plan.bollards.length));
  const yellow = new T.Color(0.86, 0.68, 0.16), iron = new T.Color(0.16, 0.16, 0.17);
  plan.bollards.forEach((p, i) => {
    bollards.setMatrixAt(i, tmpM.compose(tmpP.set(p.x, p.y, p.z), tmpQ.identity(), tmpS.set(1, 1, 1)));
    bollards.setColorAt(i, Math.abs(p.y - groundAt(p.x, p.z)) < 0.05 ? yellow : iron);
  });
  bollards.count = plan.bollards.length; bollards.name = 'south-waterfront-bollards';
  const rockGeo = rockGeometry(), rocks = new T.InstancedMesh(rockGeo, mats.solid, Math.max(1, plan.rocks.length));
  const rockCol = new T.Color();
  plan.rocks.forEach((r, i) => {
    rocks.setMatrixAt(i, tmpM.compose(tmpP.set(r.x, r.y, r.z), tmpQ.setFromAxisAngle(up, r.r), tmpS.set(r.s, r.s, r.s)));
    rocks.setColorAt(i, rockCol.setRGB(0.27 + r.tone * 0.1, 0.26 + r.tone * 0.09, 0.24 + r.tone * 0.08));
  });
  rocks.count = plan.rocks.length; rocks.name = 'south-waterfront-rock-toe';
  for (const m of [lampPole, lampGlass, piles, bollards, rocks]) { m.instanceMatrix.needsUpdate = true; m.computeBoundingSphere(); m.receiveShadow = true; group.add(m); }
  // These are placed once: cull them per instance and per pass at each screen render (src/render/pass-cull.ts).
  const passCull = scene.isScene ? passCullFor(scene) : null;
  if (passCull) for (const m of [lampPole, lampGlass, piles, bollards, rocks]) cullStaticInstances(m, passCull);
  disposables.push(lampGeo.pole, lampGeo.glass, pileGeo, bollardGeo, rockGeo);
  // Scanned bollards (public/models/street/): the ground-level yellow ones become painted steel pipe,
  // the raised iron ones cast bollards. One InstancedMesh per material of each model; the procedural
  // bollards stay until both files load, and stay for good if either fails.
  if (plan.bollards.length) {
    const pipe = [], cast = [];
    for (const p of plan.bollards) (Math.abs(p.y - groundAt(p.x, p.z)) < 0.05 ? pipe : cast).push(p);
    const loader = createGltfLoader(), root = CITY_ASSET_ROOT + 'models/street/';
    const castFile = cast.length > 60 ? 'bollard-cast_lod1.glb' : 'bollard-cast.glb';
    Promise.all([loader.loadAsync(root + 'bollard-pipe.glb'), loader.loadAsync(root + castFile)]).then(([pipeGltf, castGltf]) => {
      if (disposed) return;
      const meshes = [];
      for (const [gltf, list, label] of [[pipeGltf, pipe, 'pipe'], [castGltf, cast, 'cast']]) {
        if (!list.length) continue;
        gltf.scene.updateMatrixWorld(true);
        gltf.scene.traverse((node) => {
          if (!node.isMesh) return;
          const geometry = node.geometry.clone().applyMatrix4(node.matrixWorld);
          const mesh = new T.InstancedMesh(geometry, node.material, list.length);
          list.forEach((p, i) => mesh.setMatrixAt(i, tmpM.compose(tmpP.set(p.x, p.y, p.z), tmpQ.setFromAxisAngle(up, (p.x * 12.9898 + p.z * 78.233) % (Math.PI * 2)), tmpS.set(1, 1, 1))));
          mesh.name = 'south-waterfront-bollards-' + label;
          mesh.castShadow = castShadows;
          mesh.receiveShadow = true;
          mesh.instanceMatrix.needsUpdate = true;
          mesh.computeBoundingSphere();
          meshes.push(mesh);
          disposables.push(geometry);
        });
      }
      if (!meshes.length) return;
      for (const m of meshes) { group.add(m); if (passCull) cullStaticInstances(m, passCull); }
      bollards.visible = false;
    }).catch((error) => console.warn('south waterfront: bollard models did not load (' + error.message + ')'));
  }

  // ---- South Beach Harbor boats: the Marina harbor's original sloop and cruiser, instanced.
  const uniforms = { uHarborTime: { value: 0 }, uHarborWave: { value: waveFactor(PRESETS.dusk?.water?.waves) } };
  const boatMat = boatMaterial(uniforms);
  const boatGeos = createBoatGeometries();
  const hullColors = HULL_COLORS.map((h) => new T.Color(h)), canvasColors = CANVAS_COLORS.map((h) => new T.Color(h));
  const fixed = plan.boats.map((b) => {
    const ref = REF[b.kind], sz = b.length / ref.length;
    const matrix = new T.Matrix4().compose(new T.Vector3(b.x, waterY, b.z), new T.Quaternion().setFromAxisAngle(up, -b.heading), new T.Vector3(b.beam / ref.beam, Math.pow(sz, 0.92), sz));
    return { b, matrix, hull: hullColors[b.hull % hullColors.length], canvas: canvasColors[b.canvas % canvasColors.length], motion: [b.phase, swellPhase(b.x, b.z), sizeFactor(b.length), b.flybridge ? 1 : 0] };
  });
  const byKind = { sail: fixed.filter((f) => f.b.kind === 'sail'), motor: fixed.filter((f) => f.b.kind === 'motor') };
  const boats = {};
  for (const kind of ['sail', 'motor']) {
    boats[kind] = {
      near: boatMesh(boatGeos[kind].near, Math.min(byKind[kind].length, BUDGET.boatNearMax), boatMat, `south-waterfront-${kind}-near`),
      far: boatMesh(boatGeos[kind].far, byKind[kind].length, boatMat, `south-waterfront-${kind}-far`),
    };
    boats[kind].near.castShadow = castShadows;
    group.add(boats[kind].near, boats[kind].far);
  }
  const nearFlag = new Uint8Array(fixed.length);
  let lastX = NaN, lastZ = NaN, sorts = 0;
  const boatCounts = { near: 0, far: 0, culled: 0 };
  function writeBoats(mesh, list) {
    const g = mesh.geometry, hull = g.attributes.aHull.array, canvas = g.attributes.aCanvas.array, motion = g.attributes.aMotion.array;
    list.forEach((f, i) => {
      mesh.setMatrixAt(i, f.matrix);
      hull.set([f.hull.r, f.hull.g, f.hull.b], i * 3); canvas.set([f.canvas.r, f.canvas.g, f.canvas.b], i * 3); motion.set(f.motion, i * 4);
    });
    mesh.count = list.length;
    mesh.instanceMatrix.needsUpdate = true;
    for (const k of ['aHull', 'aCanvas', 'aMotion']) g.attributes[k].needsUpdate = true;
    mesh.computeBoundingSphere();
  }
  function sortBoats(x, z) {
    const lists = { sail: { near: [], far: [] }, motor: { near: [], far: [] } }, cand = [];
    boatCounts.culled = 0;
    fixed.forEach((f, i) => {
      const d = Math.hypot(f.b.x - x, f.b.z - z);
      if (d < (nearFlag[i] ? BUDGET.boatNearLeave : BUDGET.boatNear)) cand.push([d, i]);
      else if (d < BUDGET.boatFarCull) { nearFlag[i] = 0; lists[f.b.kind].far.push(f); } else { nearFlag[i] = 0; boatCounts.culled++; }
    });
    cand.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    let n = 0;
    for (const [, i] of cand) {
      const f = fixed[i], list = lists[f.b.kind];
      if (n < BUDGET.boatNearMax && list.near.length < boats[f.b.kind].near.instanceMatrix.count) { nearFlag[i] = 1; list.near.push(f); n++; } else { nearFlag[i] = 0; list.far.push(f); }
    }
    for (const kind of ['sail', 'motor']) { writeBoats(boats[kind].near, lists[kind].near); writeBoats(boats[kind].far, lists[kind].far); }
    boatCounts.near = n; boatCounts.far = fixed.length - n - boatCounts.culled;
    lastX = x; lastZ = z; sorts++;
  }

  // ---- Collision circles (static walls for the cab) and walkable decks, binned.
  const cell = BUDGET.colliderCell, bins = new Map();
  const key = (cx, cz) => cx * 73856093 ^ cz * 19349663;
  const lampFalls=createFallingLamps(plan.lamps,[lampPole,lampGlass]);
  const breakables=createBreakableProps(lampFalls);
  const lampIds=new Map(plan.lamps.map((lamp,index)=>[lamp.id,index]));
  for (const c of plan.colliders) {
    const k = key(Math.floor(c.x / cell), Math.floor(c.z / cell));
    if (!bins.has(k)) bins.set(k, []);
    const index=lampIds.get(c.id);
    const shape={x:c.x,z:c.z,r:c.r,person:false};
    bins.get(k).push(index===undefined ? shape :
      {...PROP_SPECS.lamp,...shape,kind:'lamp',id:'south:'+c.id,index});
  }
  for (const {id,a,b,width} of plan.gangways) plan.walkable.push(boardingSurface(id+'-ramp',a,b,width));
  for (const fl of plan.floats) {
    const hx=Math.sin(fl.heading)*fl.length/2, hz=-Math.cos(fl.heading)*fl.length/2;
    const a=[fl.x-hx,fl.z-hz,fl.top], b=[fl.x+hx,fl.z+hz,fl.top];
    plan.walkable.push(boardingSurface(fl.id+'-float',a,b,fl.width));
  }
  const surfaces = plan.greens.map(bed => ({poly:bed.polygon, top:bed.top, bed}));
  for (const w of plan.walkable) {
    if (w.strip) {
      const s = plan.strips.find((q) => q.id === w.id);
      for (let i = 1; i < s.outer.length; i++) surfaces.push({ poly: [s.outer[i - 1], s.outer[i], s.inner[i], s.inner[i - 1]], top: Math.max(s.top[i - 1], s.top[i]) });
    } else surfaces.push({ poly:w.polygon, top:w.top, heightAt:w.heightAt });
  }
  const sbins = new Map(), scell = 32;
  for (const s of surfaces) {
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const [x, z] of s.poly) { x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z); }
    Object.assign(s, {minX: x0, maxX: x1, minZ: z0, maxZ: z1});
    for (let cx = Math.floor(x0 / scell); cx <= Math.floor(x1 / scell); cx++) for (let cz = Math.floor(z0 / scell); cz <= Math.floor(z1 / scell); cz++) {
      const k = key(cx, cz); if (!sbins.has(k)) sbins.set(k, []); sbins.get(k).push(s);
    }
  }
  const inPoly = (x, z, poly) => {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, zi] = poly[i], [xj, zj] = poly[j]; if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside; }
    return inside;
  };

  let disposed = false, weather = 'dusk', collisionOn = collide !== false;
  const errors = [];
  const visibleZones = new Set(zones.map((z) => z.id));
  const planMs = performance.now() - t0;
  setLamps('dusk');
  function setLamps(id) {
    mats.glow.emissiveIntensity = id === 'clear' ? LAMP_OFF : LAMP_ON;
    if(historicLighting) historicLighting.visible=id!=='clear';
  }

  return {
    group,
    plan,
    /** Every mesh this module adds (for reflection exclusion lists and debugging). */
    meshes: () => group.children.flatMap((o) => (o.isMesh ? [o] : o.children.filter((c) => c.isMesh))),
    /** Records the drawn city should hide (API.md); this module does not hide them itself. */
    suppressBuildingIds: SUPPRESS_BUILDING_IDS,
    stops: SOUTH_STOPS,
    registerGrass(cover) {
      if (plan.greens.length) lawnPhoto.then(photo => {
        if (disposed) return;
        for (const bed of plan.greens) cover.addPlantedBed(bed.id,bed.polygon,(x,z)=>lawnHeight(bed,x,z),photo);
      });
    },
    walkable: plan.walkable,
    /**
     * Static circles for the cab's step (src/sim/collide.ts Circle): lamp posts, benches,
     * bollards and railings that stand on drawn land. Never on a carriageway
     * (CLEAR_ROAD_M). Returns [] when collision is off, after dispose, or on bad input; never throws.
     */
    impact(dt,contacts){breakables.update(contacts);lampFalls.update(dt);},
    resetLamps(){breakables.reset();},
    fallenLamps(){return breakables.count();},
    nearby(car) {
      breakables.begin();
      if (!collisionOn || disposed) return [];
      const x = car?.x, z = car?.z;
      if (!Number.isFinite(x) || !Number.isFinite(z)) return [];
      try {
        const cx = Math.floor(x / cell), cz = Math.floor(z / cell), out = [];
        for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) { const list = bins.get(key(cx + dx, cz + dz)); if(list)for(const shape of list){
          const hit=shape.kind==='lamp' ? breakables.obstacle(shape,car) : shape;
          if(hit)out.push(hit);
        } }
        return out;
      } catch (e) {
        collisionOn = false; errors.push(String(e?.message ?? e));
        return [];
      }
    },
    /** Top of the walkable deck at (x, z) (promenade strips, the Ferry decks, Pier 14, pier decks), or null. */
    deckHeight(x, z) {
      if (disposed || !Number.isFinite(x) || !Number.isFinite(z)) return null;
      let best = null;
      for (const s of sbins.get(key(Math.floor(x / scell), Math.floor(z / scell))) ?? []) {
        let top;
        if (s.heightAt) top=s.heightAt(x,z);
        // A long pier can touch just a corner of this 32 m cell. Reject the
        // rest before testing its edges for each posed shoe vertex. Analytic
        // ramps and floats retain their own endpoint and rail tolerance.
        else if (x >= s.minX && x <= s.maxX && z >= s.minZ && z <= s.maxZ && inPoly(x,z,s.poly)) {
          top=s.bed ? lawnHeight(s.bed,x,z) : s.top;
        }
        if (top != null) best=best===null ? top : Math.max(best,top);
      }
      return best;
    },
    /** Turn collision off or on at run time (a kill switch for the integrator). */
    setCollision(on) { collisionOn = !!on; },
    /** Once per frame: car {x, z}; seconds: the drive's clock; camera: zone culling. */
    update(car, seconds, camera) {
      if (disposed) return;
      try {
        if (Number.isFinite(seconds)) uniforms.uHarborTime.value = ((seconds % PERIOD) + PERIOD) % PERIOD;
        const cx = camera?.position?.x ?? car?.x, cz = camera?.position?.z ?? car?.z;
        if (Number.isFinite(cx) && Number.isFinite(cz)) {
          for (const mesh of fineFacadeMeshes) {
            const {center, radius} = mesh.geometry.boundingSphere;
            mesh.visible = Math.hypot(cx - center.x, cz - center.z) <= mesh.userData.detailDistance + radius;
          }
          for (const z of zones) {
            const b = z.box, dx = Math.max(b.min.x - cx, 0, cx - b.max.x), dz = Math.max(b.min.z - cz, 0, cz - b.max.z);
            const on = !b.isEmpty() && Math.hypot(dx, dz) < BUDGET.zoneFar;
            z.group.visible = on;
            if (on) visibleZones.add(z.id); else visibleZones.delete(z.id);
          }
        }
        const x = car?.x, z = car?.z;
        if (Number.isFinite(x) && Number.isFinite(z) && (!sorts || Math.hypot(x - lastX, z - lastZ) >= BUDGET.rebucketM)) sortBoats(x, z);
        else if (!sorts) sortBoats(0, 0);
      } catch (e) { errors.push(String(e?.message ?? e)); }
    },
    /** Lanterns light in dusk and fog; the boats' swell follows the weather's waves. */
    setWeather(id) {
      weather = id;
      setLamps(id);
      const waves = PRESETS[id]?.water?.waves;
      if (Number.isFinite(waves)) uniforms.uHarborWave.value = waveFactor(waves);
    },
    info() {
      const zoneTris = Object.fromEntries(zones.map((z) => [z.id, z.triangles]));
      if (historicLighting?.visible && zones[0].group.visible) zoneTris.ferry += bulkheadLights.p.length / 9;
      const instTris = plan.lamps.length * (triangles(lampGeo.pole) + triangles(lampGeo.glass)) + piles.count * triangles(pileGeo) + plan.bollards.length * triangles(bollardGeo) + plan.rocks.length * triangles(rockGeo);
      const boatTris = boats.sail.near.count * triangles(boatGeos.sail.near) + boats.motor.near.count * triangles(boatGeos.motor.near) + boats.sail.far.count * triangles(boatGeos.sail.far) + boats.motor.far.count * triangles(boatGeos.motor.far);
      const draws = Number(!!historicLighting?.visible && zones[0].group.visible) + zones.filter((z) => z.group.visible).reduce((n, z) => n + z.meshes.filter(m => m.visible).length, 0) + [lampPole, lampGlass, piles, bollards, rocks, labelMesh].filter((m) => m && m.count !== 0).length + ['sail', 'motor'].reduce((n, k) => n + (boats[k].near.count > 0) + (boats[k].far.count > 0), 0);
      return {
        verified: VERIFIED, weather, lampsOn: mats.glow.emissiveIntensity > 1,
        counts: { ...plan.stats.counts, boatsNear: boatCounts.near, boatsFar: boatCounts.far, boatsCulled: boatCounts.culled },
        triangles: { zones: zoneTris, instanced: instTris, boats: boatTris, total: Object.values(zoneTris).reduce((a, b) => a + b, 0) + instTris + boatTris },
        draws, visibleZones: [...visibleZones], colliders: plan.colliders.length, collision: collisionOn, clearRoadM: CLEAR_ROAD_M,
        stats: plan.stats, planMs: Math.round(planMs), suppress: SUPPRESS_BUILDING_IDS, errors: errors.slice(-5),
      };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      group.removeFromParent();
      for (const g of disposables) g.dispose();
      for (const kind of ['sail', 'motor']) for (const lod of ['near', 'far']) { boats[kind][lod].geometry.dispose(); boats[kind][lod].dispose(); }
      for (const g of Object.values(boatGeos)) { g.near.dispose(); g.far.dispose(); }
      for (const m of [lampPole, lampGlass, piles, bollards, rocks]) m.dispose();
      for (const m of [...Object.values(mats), boatMat, labelMat]) m?.dispose();
    },
  };
}
