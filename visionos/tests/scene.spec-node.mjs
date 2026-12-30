// The scene the visionOS app draws is the game's own, freshly exported, and the taxi the game's
// driving code moves sits on the roads the app draws.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { readDoorSounds } from '../tools/capture-door-sounds.mjs';
import { exportScene, SCENE_DIR, SCENE_FORMAT, CITY_CHUNK_M, CITY_DRAW_M, CITY_DETAIL_M, CITY_LAYERS, CAB_FINISH } from '../tools/export-scene.mjs';
import { readFCMesh } from '../tools/fcmesh.mjs';
import { createBridge } from '../core/bridge.mjs';
import { FRAME_FIELDS, POSE_FIELDS } from '../core/drive-core.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { DRAWN_ROAD_FORMAT, STATIONS } from '../tools/capture-drawn-road.mjs';
import { seatedDriverEyes, DRIVER_EYE_BONES } from '../tools/game-occupants.mjs';
import { cabCabin } from '../tools/cab-model.mjs';

const root = new URL('../../', import.meta.url);
const fresh = await exportScene('embarcadero');
const committedFile = new URL('scene.json', SCENE_DIR('embarcadero'));
const sliceText = readFileSync(SLICE_FILE('embarcadero'), 'utf8');
/** A fleet paint material: white under a car's own colour, or one of the paint's darker levels, a grey (the model's vertex colours, VERTEX_COLOURS). */
const whiteOrShade = (m, label) => {
  const [r, g, b, a] = m.base;
  assert.ok(a === 1 && ((r === 1 && g === 1 && b === 1) || (r < 0.9 && r === g && g === b)), `${label}: white under the car's colour, or a darker level of it: ${m.base}`);
};

test('the committed scene.json is what the exporter makes from the game files now', () => {
  assert.ok(existsSync(committedFile), 'run node visionos/tools/export-scene.mjs');
  const committed = JSON.parse(readFileSync(committedFile, 'utf8'));
  assert.equal(committed.format, SCENE_FORMAT);
  assert.equal(committed.sceneVersion, fresh.scene.sceneVersion, 'scene is stale: run node visionos/tools/export-scene.mjs');
  assert.deepEqual(Object.keys(committed.files).sort(), [...fresh.files.keys()].sort());
});

test("junctions carry the web game's asphalt patch, crosswalks and stop bars; the route its kerbs and lane stripes", () => {
  const city = readFCMesh(fresh.files.get('city.fcm'));
  const layer = (name) => city.header.nodes.filter((n) => n.name.startsWith(`${name}_`));
  const materialsOf = (nodes) => [...new Set(nodes.flatMap((n) => n.parts.map((p) => city.header.materials[p.material].name)))].sort();
  const junctions = layer('junctions');
  assert.ok(junctions.length, 'junction nodes');
  const names = materialsOf(junctions);
  assert.ok(names.includes('road-paint'), 'crosswalk and stop bar paint');
  assert.ok(names.some((n) => /^road-\d/.test(n)), 'asphalt patches in the road materials');
  const curbs = layer('curbs');
  assert.ok(curbs.length, "the route's kerbs and sidewalk slabs");
  // (the game's poured concrete on the walk, Marina Blvd's wide walk and the kerb faces: surface-scans.spec-node.mjs)
  assert.deepEqual(materialsOf(curbs), ['sidewalk-deck', 'sidewalk-face', 'sidewalk-ferry', 'sidewalk-marina']);
  // RealityKit culls back faces: every kerb face is wound the way its normal points
  for (const node of curbs) for (const p of node.parts) {
    const { positions: P, normals: N, indices: I } = city.part(p);
    for (let i = 0; i < I.length; i += 3) {
      const [a, b, c] = [I[i] * 3, I[i + 1] * 3, I[i + 2] * 3];
      const e1 = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], e2 = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]];
      const f = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      assert.ok(f[0] * N[a] + f[1] * N[a + 1] + f[2] * N[a + 2] >= 0, 'kerb face wound against its normal');
    }
  }
  assert.deepEqual(materialsOf(layer('lanes')), ['lane-gold', 'lane-green', 'lane-white']);
  const slice = JSON.parse(sliceText);
  for (const id of ['n24572000', 'n24570000']) assert.ok(slice.markings.junctions.some((j) => j.id === id), `${id} (Washington St, Broadway) corrected junction`);
});

test("the tiles' ground on the water plane is left out as the game's streamer leaves it out, so the bay shows through", () => {
  const { seaGround } = fresh.scene.city;
  assert.equal(seaGround.source, 'src/render/tile-streamer.ts dropWaterTriangles');
  assert.ok(seaGround.tiles >= 20 && seaGround.triangles > 1000, JSON.stringify(seaGround));
  // what still lies on the water plane is ground the conform lowered after the drop, as in the game, and
  // the parts of the game's own triangles next to it that the cuts and the shore's blend make pieces of
  // (ground-edits.mjs): so by plan area, the ground's own (not the grass's and the paints' layers over it)
  const city = readFCMesh(fresh.files.get('city.fcm'));
  let wet = 0;
  for (const node of city.header.nodes) for (const p of node.parts) {
    if (!/^ground-\d/.test(city.header.materials[p.material].name)) continue;
    const { positions: P, indices: I } = city.part(p);
    for (let f = 0; f < I.length; f += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => I[f + k] * 3);
      if ([a, b, c].every((v) => P[v + 1] <= 0.02)) wet += Math.abs((P[b] - P[a]) * (P[c + 2] - P[a + 2]) - (P[c] - P[a]) * (P[b + 2] - P[a + 2])) / 2;
    }
  }
  assert.ok(seaGround.areaM2 > 20000, JSON.stringify(seaGround));
  // (the drop takes the open bay's big triangles: 3.9 km² of it; a hundredth of that is 38,000 m²)
  assert.ok(wet < seaGround.areaM2 / 100, `${Math.round(wet)} m² of ground on the water plane, of ${seaGround.areaM2} m² dropped`);
});

test('the city is cut into squares the app can leave out by distance: blocks and each road layer, every triangle in its own square', () => {
  const { chunkM, drawM, detailM, chunks } = fresh.scene.city;
  assert.deepEqual([chunkM, drawM, detailM], [CITY_CHUNK_M, CITY_DRAW_M, CITY_DETAIL_M]);
  assert.ok(detailM >= 400 && drawM >= 2000, 'paint and kerbs are drawn as far as they can be made out; blocks as far as the first drive showed them');
  const slice = JSON.parse(sliceText);
  const city = readFCMesh(fresh.files.get('city.fcm'));
  assert.equal(city.header.nodes.length, chunks);
  const tiles = new Set(slice.tiles.map((t) => `${t.ix},${t.iz}`));
  const seen = new Set(), triangles = { chunk: 0 };
  for (const node of city.header.nodes) {
    const m = new RegExp(`^(chunk|${CITY_LAYERS.join('|')})_(-?\\d+)_(-?\\d+)$`).exec(node.name);
    assert.ok(m, `a city node the app cannot place: ${node.name}`);
    assert.ok(!seen.has(node.name), node.name); seen.add(node.name);
    const [layer, i, j] = [m[1], Number(m[2]), Number(m[3])];
    assert.ok(layer === 'chunk' || CITY_LAYERS.includes(layer));
    // blocks hold whole tiles (a building may reach over its tile's edge: a row of houses along the
    // park ride, out past Arguello, is one footprint up to 90 m over it); layers are cut by triangle
    const slack = layer === 'chunk' ? 100 : 1e-6;
    for (const p of node.parts) {
      const { positions: P, indices: I } = city.part(p);
      triangles[layer] = (triangles[layer] ?? 0) + I.length / 3;
      for (let f = 0; f < I.length; f += 3) {
        const x = (P[I[f] * 3] + P[I[f + 1] * 3] + P[I[f + 2] * 3]) / 3, z = (P[I[f] * 3 + 2] + P[I[f + 1] * 3 + 2] + P[I[f + 2] * 3 + 2]) / 3;
        assert.ok(x >= i * chunkM - slack && x <= (i + 1) * chunkM + slack && z >= j * chunkM - slack && z <= (j + 1) * chunkM + slack,
          `${node.name}: a triangle at ${x.toFixed(1)}, ${z.toFixed(1)}`);
        if (layer === 'curbs') assert.ok(tiles.has(`${Math.floor(x / 500)},${Math.floor(z / 500)}`), "a kerb off the slice's own ground");
      }
    }
  }
  for (const layer of CITY_LAYERS) assert.ok(triangles[layer] > 1000, `${layer}: ${triangles[layer]} triangles`);
  // every layer square lies over a block of the city
  for (const name of seen) {
    const [layer, i, j] = name.split('_');
    if (layer !== 'chunk') assert.ok(seen.has(`chunk_${i}_${j}`), `${name} over no city block`);
  }
  // what the cab has around it along the drive: far less paint and kerb than the whole course's
  const centre = new Map(), count = new Map();
  for (const node of city.header.nodes) {
    const [layer, i, j] = node.name.split('_');
    centre.set(node.name, [layer, (Number(i) + 0.5) * chunkM, (Number(j) + 0.5) * chunkM]);
    count.set(node.name, node.parts.reduce((n, p) => n + p.indexCount / 3, 0));
  }
  const core = createBridge(sliceText);
  const whole = [...count.values()].reduce((a, b) => a + b, 0);
  let worst = 0, sum = 0, n = 0;
  for (let s = slice.drive.start; s <= slice.drive.to; s += 50) {
    const at = core.core.route.at(s, 0);
    let drawn = 0;
    for (const [name, [layer, cx, cz]] of centre) {
      const dx = Math.max(Math.abs(at.x - cx) - chunkM / 2, 0), dz = Math.max(Math.abs(at.z - cz) - chunkM / 2, 0);
      const reach = layer === 'chunk' ? drawM : detailM;
      if (dx * dx + dz * dz < reach * reach) drawn += count.get(name);
    }
    worst = Math.max(worst, drawn); sum += drawn; n += 1;
  }
  console.log(`city: ${whole} triangles in ${chunks} squares; drawn around the cab along the drive: mean ${Math.round(sum / n)}, most ${worst}`);
  assert.ok(worst < whole, 'never the whole city at once');
  assert.ok(sum / n < whole * 0.9);
});

test('every mesh file reads back whole, with the cab rigged as the game rigs it', () => {
  for (const [name, bytes] of fresh.files) {
    if (!name.endsWith('.fcm')) continue;
    const mesh = readFCMesh(bytes);
    // (the grass blades' file holds their finish and colour picture only: the app makes the blades each time the field moves)
    if (mesh.header.kind === 'grass') {
      assert.ok(mesh.header.materials.length === 1 && mesh.header.images.length === 1 && mesh.header.nodes.length === 0, name);
      continue;
    }
    // (so does the thatch layer's: a material a coastal site and the ramp; the app makes the layer as the cab goes on)
    if (mesh.header.kind === 'thatch') {
      assert.ok(mesh.header.materials.length === fresh.scene.thatch.sites.length && mesh.header.images.length === 1 && mesh.header.nodes.length === 0, name);
      continue;
    }
    let triangles = 0;
    for (const node of mesh.header.nodes) {
      assert.ok(node.parent < mesh.header.nodes.length);
      for (const p of node.parts) {
        const part = mesh.part(p);
        assert.ok(p.material < mesh.header.materials.length, name);
        assert.equal(part.indices.length % 3, 0);
        let max = 0;
        for (const i of part.indices) if (i > max) max = i;
        assert.ok(max < p.vertexCount, `${name} ${node.name}`);
        assert.ok(part.positions.every(Number.isFinite), `${name} ${node.name} positions`);
        if (part.uvs) assert.equal(part.uvs.length, p.vertexCount * 2);
        triangles += part.indices.length / 3;
      }
    }
    assert.ok(triangles > 0, name);
  }
  const cab = readFCMesh(fresh.files.get('cab.fcm'));
  const names = new Set(cab.header.nodes.map((n) => n.name));
  for (const n of ['steering_wheel', 'wheel_FL', 'wheel_FR', 'wheel_RL', 'wheel_RR', 'body', 'door_RR']) assert.ok(names.has(n), n);
  assert.equal(fresh.scene.cab.steeringWheel.radPerSteer, -0.75);
});

test('the cab is in the finish createCab gives it: glossy paint, the open cab\'s glass and lens cover drawn without depth, the headlamp\'s lens', async () => {
  const { finishGlass } = await import('../../waterfront/cab-glass.js');
  const { fitHeadlight } = await import('../../waterfront/taxi-lighting/lens.js');
  const T = await import('three');
  const cab = readFCMesh(fresh.files.get('cab.fcm')).header.materials, named = (n) => cab.filter((m) => m.name === n);
  assert.equal(named('paint').length, 1);
  const [paint] = named('paint');
  assert.deepEqual([paint.metallic, paint.roughness, paint.clearcoat, paint.clearcoatRoughness], [CAB_FINISH.paint.metallic, CAB_FINISH.paint.roughness, CAB_FINISH.paint.clearcoat, CAB_FINISH.paint.clearcoatRoughness]);
  assert.ok(paint.mrTex != null, 'over the model\'s own metal and roughness map, which the game scales');
  // (the glass: finishGlass on the open cab, the game's own function)
  const glass = new T.MeshPhysicalMaterial({ transparent: true });
  finishGlass(glass, true);
  assert.equal(glass.depthWrite, false);
  for (const m of named('glass')) assert.deepEqual([m.alpha, m.base[3], m.metallic, m.depthWrite], ['blend', glass.opacity, glass.metalness, false]);
  for (const m of named('rear_lens_cover')) assert.deepEqual([m.alpha, m.depthWrite], ['blend', false]);
  // (nothing else of the cab is drawn without depth, and nothing see-through of it writes depth)
  for (const m of cab) assert.equal(m.depthWrite === false, ['glass', 'rear_lens_cover'].includes(m.name), m.name);
  for (const m of cab.filter((it) => it.alpha === 'blend')) assert.equal(m.depthWrite, false, `${m.name}: a see-through part of the cab never hides what is behind it`);
  const lens = new T.MeshPhysicalMaterial();
  fitHeadlight(lens, [], false);
  for (const m of named('light_headlight')) assert.deepEqual([...m.base.slice(0, 3), m.metallic, m.roughness], [lens.color.r, lens.color.g, lens.color.b, lens.metalness, lens.roughness].map((v) => Math.round(v * 1e4) / 1e4));
  // (the parked fleet's glass too: parkedFinish draws it without depth)
  for (const [name, bytes] of fresh.files) {
    if (!name.startsWith('parked-')) continue;
    for (const m of readFCMesh(bytes).header.materials.filter((it) => it.name === 'fleet_glass')) assert.equal(m.depthWrite, false, name);
  }
});

test('what the game draws see-through without depth writes is drawn so: every car\'s glass, the streetcars\' panes, the ghost, the glows and marks; the ground\'s layers keep theirs', () => {
  // (three's GLTFLoader loads every blended glTF material without depth writes: the drift guard pins its line)
  const cars = /^(traffic|parked|rival)-|^cab\.fcm$/;
  // (streetcar/index.js's glass, ghost/view.js, markers.js, playground view.js and guide.js, waypoints-view.js,
  // field-game.js's tags, pickups-view.js, fx.js, water-crash-view.js, air-taxis/model.js: each depthWrite false)
  const glows = ['streetcar.fcm', 'ghost-car.fcm', 'fare-marks.fcm', 'playground.fcm', 'race-arrows.fcm', 'race-tags.fcm', 'race-cell-glow.fcm', 'race-fx.fcm', 'water-splash.fcm', 'air-taxis.fcm'];
  // (and by name where a file holds both: park-life/props.js's bubble film, depthWrite false; its kite strings,
  // three's transparent line, keep theirs; marina-trail/bikes.js's contact shadow, depthWrite false, and its
  // riders' hair, which the runner models blend: GLTFLoader's blended materials go without depth)
  const named = { 'park-figures.fcm': ['park-bubble'], 'trail-bikes.fcm': ['bike-shadow'], 'cyclist-0.fcm': ['crowd_hair'], 'cyclist-1.fcm': ['crowd_hair'] };
  // (and the app's own layer over a game surface, drawn after it in one sort group: thatch.fcm's shade over
  // the coastal lawns, which the game darkens in the lawn's own shader, so it adds no depth of its own;
  // and bay.fcm's surf and boats' wakes over the bay's squares, which the game mixes into its water in the water's shader)
  const overlays = ['thatch.fcm'];
  named['bay.fcm'] = ['bay-surf', 'bay-wake'];
  // (and the Marina run club's coffee truck, run-club.js's GLTFLoader model: its blended glass goes without depth)
  named['run-club.fcm'] = ['glass'];
  let carGlass = 0;
  for (const [name, bytes] of fresh.files) {
    if (!name.endsWith('.fcm')) continue;
    const materials = readFCMesh(bytes).header.materials;
    for (const m of materials) {
      if (m.depthWrite === false) assert.equal(m.alpha, 'blend', `${name} ${m.name}: only a see-through part goes without depth`);
      if (cars.test(name) || glows.includes(name) || overlays.includes(name)) {
        if (m.alpha === 'blend') assert.equal(m.depthWrite, false, `${name} ${m.name}: drawn without depth, as the game draws it`);
      } else if (named[name]?.includes(m.name)) assert.equal(m.depthWrite, false, `${name} ${m.name}: drawn without depth, as the game draws it`);
      else assert.notEqual(m.depthWrite, false, `${name} ${m.name}: keeps its depth (the ground's layers lie in order of height)`);
      if (cars.test(name) && /glass/.test(m.name)) carGlass++;
    }
  }
  assert.ok(carGlass >= 30, `every car's glass (${carGlass})`);
  const streetcar = readFCMesh(fresh.files.get('streetcar.fcm')).header.materials.find((m) => m.name === 'streetcar-glass');
  assert.equal(streetcar.depthWrite, false, 'both panes of a streetcar tint what is behind them');
  for (const name of glows) assert.ok(readFCMesh(fresh.files.get(name)).header.materials.some((m) => m.depthWrite === false), `${name} has its see-through part`);
});

test("the headset's eyes are where the game's own seated driver has theirs, behind the wheel", async () => {
  // (occupants seat the game's driver body; its eye bones, Bip01_REye and Bip01_LEye, and the point between them)
  assert.deepEqual(DRIVER_EYE_BONES, ['Bip01_REye', 'Bip01_LEye']);
  const eyes = await seatedDriverEyes(cabCabin());
  const cab = fresh.scene.cab;
  assert.deepEqual(cab.eye, eyes.eye.map((v) => Math.round(v * 1e4) / 1e4));
  assert.deepEqual([cab.eyes.right, cab.eyes.left], [eyes.right, eyes.left].map((p) => p.map((v) => Math.round(v * 1e4) / 1e4)));
  // (two eyes 6.4 cm apart, level, across the driver's seat; over the wheel's hub and behind it, under the windscreen's header)
  const [x, y, z] = cab.eye;
  assert.ok(Math.abs(Math.hypot(...eyes.right.map((v, i) => v - eyes.left[i])) - 0.064) < 0.005 && Math.abs(eyes.right[1] - eyes.left[1]) < 1e-3);
  assert.ok(Math.abs(x - cabCabin().driver.seatX) < 0.01, `across the driver's seat: ${x}`);
  const wheel = cab.steeringWheel.pivot;
  assert.ok(y > wheel[1] + 0.15 && y < 1.54 - 0.15 && z > wheel[2] + 0.3 && z < wheel[2] + 0.6, `driver's eye ${cab.eye}, the wheel's hub ${wheel}`);
});

test("the rear door's sounds go with the scene, the clips the game's street audio rendered", () => {
  const { record, files } = readDoorSounds();
  for (const [event, file] of Object.entries(fresh.scene.cab.door.sounds)) {
    assert.ok(fresh.files.has(file), file);
    assert.ok(fresh.files.get(file).equals(files.get(`door-${event}`)), file);
    assert.equal(fresh.scene.cab.door.sounds[record.clips[`door-${event}`].event], file);
  }
});

test("the sky is the game's own sky shader in the look's day, and the sun and bay are the look's", async () => {
  const sky = fresh.scene.atmosphere.sky;
  const bytes = readFileSync(new URL(sky.image, root));
  assert.equal(createHash('sha256').update(bytes).digest('hex'), sky.sha256);
  assert.equal(sky.image, 'visionos/FogCityVision/Resources/Sky/VisionSky.jpg');
  assert.equal(fresh.scene.atmosphere.weather, 'clear');
  // (look/day.js applyDay over the presets, as look/index.js lays it before the atmosphere is made)
  const { skyDay } = await import('../tools/capture-sky.mjs');
  const day = await skyDay('clear');
  assert.deepEqual(fresh.scene.atmosphere.sun, day.sun);
  assert.deepEqual(fresh.scene.atmosphere.water, day.water);
  assert.deepEqual(fresh.scene.atmosphere.day, day.day);
  assert.equal(fresh.scene.atmosphere.sun.azimuth, 264.62);
  assert.equal(fresh.scene.atmosphere.water.deep, '#113a40');
});

test("the sun's shadows reach as far ahead as the game's look fits its shadow map, for the driver's eye", async () => {
  // (look/index.js applyShadow: the reach for the camera's height over the ground, the weather's
  // multiplier on it, never under 30 m; the map is then fitted to the camera's frustum to that reach,
  // as RealityKit's automatic shadow projection fits its own within maximumDistance)
  const look = readFileSync(new URL('waterfront/look/index.js', root), 'utf8');
  assert.ok(look.includes('const reach = Math.max(30, shadowReach(s.shadow, h) * (weatherLook(s, sky?.weather).shadowReach ?? 1));'),
    "look/index.js applyShadow reaches its shadows another way now: carry it to export-scene's sunShadow");
  const { lookSettings, weatherLook } = await import('../../waterfront/look/settings.js');
  const { shadowReach } = await import('../../waterfront/look/shadow-fit.js');
  const { LOOK_LEVEL } = await import('../tools/capture-sky.mjs');
  const shadow = fresh.scene.atmosphere.sunShadow, s = lookSettings(LOOK_LEVEL);
  assert.equal(shadow.lookLevel, LOOK_LEVEL);
  assert.equal(shadow.eyeHeight, Math.round(fresh.scene.cab.eye[1] * 100) / 100);
  assert.equal(shadow.reach, Math.max(30, shadowReach(s.shadow, shadow.eyeHeight) * (weatherLook(s, fresh.scene.atmosphere.weather).shadowReach ?? 1)));
  assert.equal(shadow.reach, 80);
  // (and the app's sun casts them that far, the preview's as the game fits its map)
  const swift = readFileSync(new URL('visionos/FogCityVision/Sources/SceneAssembly.swift', root), 'utf8');
  assert.ok(swift.includes('DirectionalLightComponent.Shadow(maximumDistance: Float(reach ?? manifest.atmosphere.sunShadowReach), depthBias: 1.5)'));
  const preview = readFileSync(new URL('visionos/tools/preview-scene.mjs', root), 'utf8');
  assert.ok(preview.includes("fitShadow(sun, camera, sun.position.clone().normalize(), shadowM, { mapSize: 4096 })"));
});

test("Bay FM keeps the web game's preference keys and the slice's guide clips", () => {
  const slice = JSON.parse(sliceText);
  assert.equal(slice.audio.bayFm.preferences.music, 'bayFmOn');
  assert.equal(slice.audio.bayFm.preferences.voice, 'bayFmVoice');
  assert.equal(fresh.scene.audio.radio.length, slice.audio.bayFm.playlist.length);
  for (const host of Object.keys(fresh.scene.audio.guide))
    for (const file of Object.values(fresh.scene.audio.guide[host])) assert.ok(fresh.files.has(file), file);
});

/**
 * The top of the city's drawn ground and road at a point: its ground, road ribbons and junction
 * patches, and with `paint` the crosswalks and stop bars painted a few centimetres over them.
 */
let roadSurface = null;
function drawnTop(x, z, { paint = true } = {}) {
  const cell = 10;
  if (!roadSurface) {
    roadSurface = new Map();
    const city = readFCMesh(fresh.files.get('city.fcm'));
    const mats = city.header.materials;
    for (const node of city.header.nodes) for (const p of node.parts) {
      const name = mats[p.material].name;
      // (the road wear lies a few tenths of a millimetre over the road, the far double yellow 2 cm, the
      // game's paints over its ground 1.5 cm (Pier 27's plaza paving reaches the course): layers, as the
      // paint is, and not the road)
      if (!/^(ground|road)/.test(name) || name.startsWith('road-wear-') || name.startsWith('road-air-') || name.startsWith('ground-paint-')) continue;
      const { positions: P, indices } = city.part(p);
      for (let i = 0; i < indices.length; i += 3) {
        const t = [indices[i] * 3, indices[i + 1] * 3, indices[i + 2] * 3].flatMap((a) => [P[a], P[a + 1], P[a + 2]]);
        t.push(name === 'road-paint');
        const x0 = Math.floor(Math.min(t[0], t[3], t[6]) / cell), x1 = Math.floor(Math.max(t[0], t[3], t[6]) / cell);
        const z0 = Math.floor(Math.min(t[2], t[5], t[8]) / cell), z1 = Math.floor(Math.max(t[2], t[5], t[8]) / cell);
        for (let gx = x0; gx <= x1; gx++) for (let gz = z0; gz <= z1; gz++) {
          const k = `${gx},${gz}`;
          if (!roadSurface.has(k)) roadSurface.set(k, []);
          roadSurface.get(k).push(t);
        }
      }
    }
  }
  let best = -Infinity;
  for (const [ax, ay, az, bx, by, bz, cx, cy, cz, painted] of roadSurface.get(`${Math.floor(x / cell)},${Math.floor(z / cell)}`) ?? []) {
    if (painted && !paint) continue;
    const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(d) < 1e-12) continue;
    const l1 = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d, l2 = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d, l3 = 1 - l1 - l2;
    if (l1 < -1e-6 || l2 < -1e-6 || l3 < -1e-6) continue;
    best = Math.max(best, l1 * ay + l2 * by + l3 * cy);
  }
  return best;
}

// The game lays each tile's ground and road ribbons on the ground the car drives as the tile loads
// (waterfront/city.js conform, src/render/pavement-drape.ts); the exporter does the same. This is
// the check against the game itself: heights its own ray casts returned in a browser
// (tools/capture-drawn-road.mjs), at ten places from the Embarcadero over the Bay St hill to the Marina.
test('the road the app draws is the road the running web game draws: every recorded height, to the millimetre', () => {
  const road = JSON.parse(readFileSync(new URL('./fixtures/drawn-road.json', import.meta.url), 'utf8'));
  assert.equal(road.format, DRAWN_ROAD_FORMAT);
  assert.equal(road.slice.id, fresh.scene.slice.id);
  assert.deepEqual(road.stations, [...STATIONS]);
  assert.ok(road.points.length >= 1500, `${road.points.length} points`);
  let worst = 0, sum = 0, climb = [Infinity, -Infinity];
  for (const [x, z, y] of road.points) {
    // (the game's paint is a layer of its own over these meshes, and not in the recorded heights)
    const top = drawnTop(x, z, { paint: false });
    assert.ok(Number.isFinite(top), `the app draws a road at (${x}, ${z}), where the game does`);
    const off = top - y;
    sum += Math.abs(off);
    if (Math.abs(off) > Math.abs(worst)) worst = off;
    climb = [Math.min(climb[0], y), Math.max(climb[1], y)];
  }
  console.log(`exported road against the web game's drawn road: ${road.points.length} points from ${climb[0].toFixed(1)} m to ${climb[1].toFixed(1)} m up, mean ${(sum / road.points.length * 1000).toFixed(2)} mm off, worst ${(worst * 1000).toFixed(1)} mm`);
  assert.ok(climb[1] - climb[0] > 25, 'the recorded points climb the Bay St hill');
  // (the game's ray cast answers in millimetres)
  assert.ok(Math.abs(worst) <= 0.005, `worst ${(worst * 1000).toFixed(1)} mm`);
});

test('the taxi the game drives sits on the roads the app draws, the whole way to Marina Boulevard', () => {
  const bridge = createBridge(sliceText);
  const F = (f, k) => f[FRAME_FIELDS.indexOf(k)];
  const gaps = [];
  let last = null;
  for (let i = 0; i < 60 * 480 && !(last && F(last, 'finished')); i++) {
    const f = last = bridge.tick(2, 13.41, 0, 0, 0);
    if (i % 30 || !F(f, 'grounded')) continue;
    const pose = bridge.pose(1, 1 / 60);
    const P = (k) => pose[POSE_FIELDS.indexOf(k)];
    const top = drawnTop(P('x'), P('z'));
    assert.ok(Number.isFinite(top), `a drawn road under the taxi at route metre ${F(f, 'routeS').toFixed(0)}`);
    gaps.push(P('y') - top);
  }
  const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
  const worst = gaps.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a), 0);
  const onRoad = gaps.filter((g) => g > -0.07 && g < 0.15).length / gaps.length;
  assert.ok(F(last, 'finished'), `the assisted drive reaches Marina Boulevard (it got to metre ${F(last, 'routeS').toFixed(0)})`);
  assert.ok(gaps.length > 600);
  console.log(`drawn road under the taxi: ${gaps.length} samples to metre ${F(last, 'routeS').toFixed(0)}, mean gap ${(mean * 1000).toFixed(0)} mm, worst ${(worst * 1000).toFixed(0)} mm, on the road ${(onRoad * 100).toFixed(2)}%`);
  assert.ok(mean > -0.05 && mean < 0.1, `tyres sit on the drawn road, not in it or above it (mean ${mean.toFixed(3)} m)`);
  assert.ok(onRoad >= 0.99, `tyres on the drawn road for ${(onRoad * 100).toFixed(1)}% of the drive`);
  // (at Washington St and Broadway only the junction patches cover the median the tiles leave open)
  assert.ok(Math.abs(worst) < 0.16, `worst gap ${worst.toFixed(3)} m`);
});

test("the race's cars, bottles and gate are the game's: the field's fleet models in their paint, the NOS bottle, a gate on the line", async () => {
  const { FIELD } = await import('../../waterfront/race/field.mjs');
  const { BOTTLE } = await import('../../waterfront/race/pickups-view.js');
  const { createDriveCore } = await import('../core/drive-core.mjs');
  const slice = JSON.parse(sliceText), race = fresh.scene.race;
  assert.ok(race, 'a race block in the scene');
  // One car for each of the field, in the field's order, from the fleet model the game gives it.
  assert.deepEqual(race.rivals.map((r) => [r.id, r.name, r.paint]), FIELD.map((f) => [f.id, f.name, f.paint]));
  assert.deepEqual(race.rivals.map((r) => r.key), slice.race.field.map((f) => f.key));
  for (const r of race.rivals) {
    assert.ok(existsSync(new URL(r.source, root)), r.source);
    const mesh = readFCMesh(fresh.files.get(r.file));
    const names = mesh.header.nodes.map((n) => n.name);
    // (the app turns and steers these four; rim and tyre nodes ride under them)
    assert.deepEqual(r.wheels.map((w) => w.node).sort(), ['wheel_FL', 'wheel_FR', 'wheel_RL', 'wheel_RR']);
    for (const w of r.wheels) {
      assert.ok(names.includes(w.node), `${r.id} ${w.node}`);
      assert.ok(w.radius > 0.25 && w.radius < 0.45, `${r.id} ${w.node} radius ${w.radius}`);
      assert.equal(w.steer, /^wheel_F/.test(w.node));
    }
    const paint = mesh.header.materials.find((m) => m.name === 'paint');
    assert.ok(paint, `${r.id} has the fleet's paint material`);
    // (the paint is the field entry's colour in linear light, as three's Color reads it)
    const srgb = (v) => Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055));
    assert.equal('#' + paint.base.slice(0, 3).map((v) => srgb(v).toString(16).padStart(2, '0')).join(''), r.paint);
    // (dark glass where the game seats no one, as createTieredView darkens a car with no cabin)
    const glass = mesh.header.materials.filter((m) => /glass/.test(m.name));
    const dark = (m) => m.alpha === 'blend' && m.base[3] > 0.85 && m.base.slice(0, 3).every((v) => v < .01);
    assert.ok(glass.length > 0, `${r.id} has glass`);
    assert.ok(r.driver ? !glass.some(dark) : glass.every(dark), `${r.id} glass is ${r.driver ? 'the car\'s own, with a driver behind it' : 'dark'}`);
    // the car stands on its wheels: nothing below the ground, a car's length and height
    let lo = Infinity, hi = -Infinity, back = -Infinity, front = Infinity;
    const world = (i) => { let m = mesh.header.nodes[i].matrix, p = mesh.header.nodes[i].parent; const chain = [m]; while (p >= 0) { chain.push(mesh.header.nodes[p].matrix); p = mesh.header.nodes[p].parent; } return chain; };
    mesh.header.nodes.forEach((node, i) => {
      const chain = world(i);
      for (const p of node.parts) {
        const P = mesh.part(p).positions;
        for (let k = 0; k < P.length; k += 3) {
          let v = [P[k], P[k + 1], P[k + 2]];
          for (const m of chain) v = [m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12], m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13], m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14]];
          lo = Math.min(lo, v[1]); hi = Math.max(hi, v[1]); back = Math.max(back, v[2]); front = Math.min(front, v[2]);
        }
      }
    });
    assert.ok(lo > -0.05 && lo < 0.05, `${r.id} stands on the ground (${lo.toFixed(3)})`);
    assert.ok(hi > 1 && hi < 2.2 && back - front > 3.4 && back - front < 5.6, `${r.id} is ${(back - front).toFixed(2)} m long, ${hi.toFixed(2)} m tall`);
    // (Moss's hard-top taxi and Dax's Riptide Spider are the game's whole cab models, as the game draws them at every distance)
    if (r.id === 'moss') assert.ok(r.triangles > 30000 && r.triangles < 45000, `moss's taxi ${r.triangles} triangles`);
    else if (r.id === 'dax') assert.ok(r.triangles > 90000 && r.triangles < 120000, `dax's ride ${r.triangles} triangles`);
    else assert.ok(r.triangles > 3000 && r.triangles < 9000, `${r.id} ${r.triangles} triangles for a headset`);
  }
  // The drivers as the game seats them: within FIELD_VIEW.far of the camera driver-takeover seats a
  // civilian (civilianFile of the record's seed, field-game.js ensure()) in a tiered car with a cabin
  // (FIELD_CABINS), until FIELD_VIEW.far * 1.25; Moss's taxi has the cab's own driver always; Dax
  // his own body (DAX_FILE, race/index.js seats it while he races, always). Each sits in the car's
  // seat: inside the car, on its seat's height.
  {
    const { FIELD_VIEW, FIELD_CABINS, TIERED } = await import('../../waterfront/race/field-game.js');
    const { civilianFile } = await import('../../waterfront/driver-takeover/index.js');
    const { DRIVER_FILE, DAX_FILE } = await import('../../waterfront/occupants/roster.mjs');
    assert.deepEqual([race.rivalView.seat, race.rivalView.standDown], [FIELD_VIEW.far, FIELD_VIEW.far * 1.25]);
    for (const r of race.rivals) {
      const model = FIELD.find((f) => f.id === r.id).model;
      const seed = 101 + [...r.key].reduce((a, ch) => a + ch.charCodeAt(0), 0);
      if (r.key === 'race:dax') assert.deepEqual([r.driver.source, r.driver.byDistance], ['public/' + DAX_FILE, false], 'Dax at his own wheel');
      else if (model === 'taxi-sedan') assert.deepEqual([r.driver.source, r.driver.byDistance], ['public/' + DRIVER_FILE, false], 'the taxi\'s own driver');
      else if (TIERED.has(model) && FIELD_CABINS[model]) assert.deepEqual([r.driver.source, r.driver.byDistance], ['public/' + civilianFile(seed), true], `${r.id}: the civilian the game seats`);
      else { assert.equal(r.driver, undefined, `${r.id}: no one in a car with no cabin`); continue; }
      assert.equal(r.driver.file, `rival-${r.id}-driver.fcm`);
      const body = readFCMesh(fresh.files.get(r.driver.file)), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
      assert.deepEqual(body.header.nodes.map((n) => n.name), ['driver']);
      for (const p of body.header.nodes[0].parts) {
        const P = body.part(p).positions;
        for (let k = 0; k < P.length; k += 3) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], P[k + a]); hi[a] = Math.max(hi[a], P[k + a]); }
      }
      // (on the left, the driver's side; sitting, a head under 1.7 m; within the car's length)
      assert.ok(lo[0] > -1 && hi[0] < .15 && lo[1] > .05 && hi[1] < 1.7 && lo[2] > -1.6 && hi[2] < 1.6, `${r.id}: seated in the car (${lo.map((v) => v.toFixed(2))} to ${hi.map((v) => v.toFixed(2))})`);
      assert.ok(r.driver.triangles > 4000 && r.driver.triangles < 12000, `${r.id}: ${r.driver.triangles} triangles`);
    }
  }
  // Moss drives the taxi sedan, which the game draws as its own hard-top taxi (main.js rivalView:
  // vehicle.js createCab with no open top), taken from the game's code by capture-game-cabs.mjs:
  // the taxi's paint finish in his colour, the roof sign with its lettered faces, the three fleet
  // numbers stood off the paint.
  {
    const { RIVAL_VIEW } = await import('../tools/export-scene.mjs');
    const { readGameCab } = await import('../tools/capture-game-cabs.mjs');
    const moss = race.rivals.find((r) => r.id === 'moss'), cab = readGameCab('hardtop');
    assert.equal(FIELD.find((f) => f.id === 'moss').model, 'taxi-sedan');
    assert.equal(moss.source, 'visionos/FogCityVision/Resources/RaceArt/hardtop-cab.glb');
    assert.ok(!moss.near && !moss.far, 'one model at every distance, as the game draws a cab');
    const mesh = readFCMesh(fresh.files.get(moss.file)), names = mesh.header.nodes.map((n) => n.name);
    const paint = mesh.header.materials.find((m) => m.name === 'paint');
    assert.deepEqual([paint.metallic, paint.roughness, paint.clearcoat, paint.clearcoatRoughness], [.16, .29, .87, .12], 'createCab\'s paint finish');
    // (the sign: one box of six faces, two of them lettered TAXI and two the fleet number, glowing a little by day)
    const pictured = mesh.header.materials.filter((m) => m.baseTex != null);
    assert.ok(pictured.filter((m) => m.emissiveTex === m.baseTex && m.emissive.some((v) => v > 0)).length >= 2, 'the sign\'s lit faces');
    const numbers = mesh.header.nodes.filter((n) => n.name === RIVAL_VIEW.numbers.node);
    assert.equal(numbers.length, 3, 'the fleet number on the boot lid and both rear quarters');
    assert.equal(cab.record.decals.length, 3);
    for (const n of numbers) {
      const m = mesh.header.materials[n.parts[0].material];
      assert.equal(m.alpha, 'blend', 'vinyl letters cut out by their picture');
    }
    assert.ok(names.includes('door_RR') && names.includes('steering_wheel'));
  }
  // Dax is not the field's to draw (race/index.js: the others are field.slice(1)); the race draws him
  // in its createView, main.js loadCab(true, 'riptide-spider'): the Riptide Spider as vehicle.js
  // builds that sports ride, taken from the game's code by capture-game-cabs.mjs, in DAX_PAINT with
  // createCab's paint finish, its pictures the game model's own.
  {
    const { readGameCab, gameCabPath, modelImages } = await import('../tools/capture-game-cabs.mjs');
    const { daxTagSource } = await import('../tools/capture-race-art.mjs');
    const dax = race.rivals.find((r) => r.key === 'race:dax');
    assert.equal(dax.id, FIELD[0].id);
    assert.equal(dax.source, gameCabPath('riptide-spider'));
    assert.ok(readGameCab('riptide-spider'));
    assert.ok(!dax.near && !dax.far, 'one model at every distance, as the game draws a cab');
    const mesh = readFCMesh(fresh.files.get(dax.file)), names = mesh.header.nodes.map((n) => n.name);
    const paint = mesh.header.materials.find((m) => m.name === 'paint');
    assert.deepEqual([paint.metallic, paint.roughness, paint.clearcoat, paint.clearcoatRoughness], [.16, .29, .87, .12], 'createCab\'s paint finish');
    assert.equal(dax.paint, daxTagSource().paint, 'DAX_PAINT');
    // (the game model's own pictures, byte for byte)
    const own = modelImages('waterfront/assets/cab/riptide-spider.glb').map((im) => Buffer.from(im.bytes).toString('base64'));
    const used = mesh.header.images.map((_, i) => Buffer.from(mesh.image(i)).toString('base64'));
    assert.ok(used.length > 0 && used.every((b) => own.includes(b)), `${used.length} of the game model's ${own.length} pictures`);
    assert.ok(!names.includes('fleet-number'), 'no fleet number on a sports ride');
    assert.ok(names.includes('steering_wheel'));
  }
  // The lamps of the race's two cabs (Moss's taxi, Dax's ride): the lenses capture-game-cabs.mjs read
  // in the browser, each one part of one node of the model written, dark in the file. Their glows at
  // full are those taxi-lighting/index.js apply() sets: the hard-top's lens, high stop lamp and
  // reversing lamp CAB_EMISSIVE's, the LED banks' apply()'s own numbers. The field's street cars,
  // whose views light no lamp (field-game.js createTieredView update takes no brake), have none.
  {
    const { CAB_EMISSIVE } = await import('../../waterfront/taxi-lighting/conditions.mjs');
    const apply = readFileSync(new URL('waterfront/taxi-lighting/index.js', root), 'utf8');
    const number = (re) => Number(re.exec(apply)?.[1]);
    const banks = {
      stop: number(/led\.stop\.emissiveIntensity = ([\d.]+) \* level\.brake;/),
      centre: number(/led\.centre\.emissiveIntensity = ([\d.]+) \* level\.brake;/),
      guide: number(/led\.guide\.emissiveIntensity = stopTail\(.*, level\.brake, [\d.]+, ([\d.]+)\);/),
    };
    assert.ok(Object.values(banks).every((v) => v > 0), JSON.stringify(banks));
    const byId = Object.fromEntries(race.rivals.map((r) => [r.id, r]));
    assert.deepEqual(race.rivals.filter((r) => r.lamps).map((r) => r.id).sort(), ['dax', 'moss']);
    assert.deepEqual([byId.moss.lamps.led, byId.dax.lamps.led], [false, true], 'Dax\'s stop lamps are LED banks');
    assert.deepEqual(byId.moss.lamps.lenses.map((l) => [l.lamp, l.full]), [['brake', CAB_EMISSIVE.brake], ['reverse', CAB_EMISSIVE.reverse], ['brake', CAB_EMISSIVE.chmsl]]);
    assert.deepEqual(byId.dax.lamps.lenses.map((l) => [l.lamp, l.full]), [['brake', banks.stop], ['brake', banks.guide], ['brake', banks.centre], ['reverse', CAB_EMISSIVE.reverse]]);
    assert.equal(byId.moss.lamps.lenses[2].node, 'chmsl', 'the high stop lamp index.js splits off the lens');
    for (const r of [byId.moss, byId.dax]) {
      assert.equal(r.lamps.source, 'waterfront/taxi-lighting/index.js');
      const mesh = readFCMesh(fresh.files.get(r.file));
      for (const l of r.lamps.lenses) {
        const nodes = mesh.header.nodes.filter((n) => n.name === l.node);
        assert.equal(nodes.length, 1, `${r.id}: one ${l.node}`);
        const m = mesh.header.materials[nodes[0].parts[l.part].material];
        assert.ok(/^light_(taillight|stop_cells|stop_centre|reverse)$/.test(m.name), `${r.id} ${l.node}: ${m.name}`);
        assert.deepEqual(m.emissive, [0, 0, 0], `${r.id} ${l.node}: dark in the file`);
        assert.match(l.colour, /^#[0-9a-f]{6}$/);
      }
    }
  }
  // A rival in a family with tier files is drawn tiered, as race/field-game.js createTieredView draws
  // it: the close-up and far models of the family (family-models.js vehicleFamilyTiers), each in the
  // driver's paint with dark glass and its wheels as nodes; the others keep the middle model.
  const { FIELD_VIEW, TIERED, fieldTier } = await import('../../waterfront/race/field-game.js');
  const { PARKED_MODELS } = await import('../tools/export-scene.mjs');
  assert.deepEqual(race.rivalView, { nearTier: FIELD_VIEW.nearTier, midTier: FIELD_VIEW.midTier, hide: FIELD_VIEW.hide, seat: FIELD_VIEW.far, standDown: FIELD_VIEW.far * 1.25, source: 'waterfront/race/field-game.js' });
  // (the tier a distance gives, by the scene's numbers as the app reads them, is the game's)
  for (const d of [0, 31.99, 32, 80, 119.99, 120, 400]) assert.equal(['near', 'mid', 'far'][d < race.rivalView.nearTier ? 0 : d < race.rivalView.midTier ? 1 : 2], fieldTier(d), `${d} m`);
  let tiered = 0;
  for (const r of race.rivals) {
    const model = FIELD.find((f) => f.id === r.id).model, sources = PARKED_MODELS.sources(model);
    if (!TIERED.has(model) || r.key === 'race:dax') { assert.equal(r.near, undefined, r.id); assert.equal(r.far, undefined, r.id); continue; }
    tiered++;
    assert.equal(r.near.source, sources.near, `${r.id}: the family's close-up file`);
    assert.equal(r.far.source, sources.far, `${r.id}: the family's far file`);
    assert.ok(r.near.triangles > 20000 && r.near.triangles < 35000 && r.far.triangles < 1500, `${r.id}: ${r.near.triangles} close up, ${r.far.triangles} far`);
    for (const tier of [r.near, r.far]) {
      const mesh = readFCMesh(fresh.files.get(tier.file));
      assert.equal(tier.triangles, mesh.header.nodes.reduce((t, n) => t + n.parts.reduce((k, p) => k + p.indexCount / 3, 0), 0));
      const paint = mesh.header.materials.find((m) => m.name === 'paint');
      const srgb = (v) => Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055));
      assert.equal('#' + paint.base.slice(0, 3).map((v) => srgb(v).toString(16).padStart(2, '0')).join(''), r.paint, `${tier.file} in the driver's paint`);
      // (dark glass only where no one is seated, as in the middle model)
      const darkGlass = (m) => m.alpha === 'blend' && m.base[3] > 0.85 && m.base.slice(0, 3).every((v) => v < .01);
      const panes = mesh.header.materials.filter((m) => /glass/.test(m.name));
      assert.ok(r.driver ? !panes.some(darkGlass) : panes.every(darkGlass), `${tier.file} glass is ${r.driver ? 'the car\'s own' : 'dark'}`);
      // (the wheels the app turns: the close-up model's four, where the middle model's are; the far ones where the file has them)
      for (const w of tier.wheels) {
        assert.equal(mesh.header.nodes.filter((n) => n.name === w.node).length, 1, `${tier.file} ${w.node}`);
        const mid = r.wheels.find((v) => v.node === w.node);
        assert.ok(mid && Math.abs(mid.radius - w.radius) < 0.02, `${tier.file} ${w.node}`);
      }
    }
    assert.deepEqual(r.near.wheels.map((w) => w.node).sort(), ['wheel_FL', 'wheel_FR', 'wheel_RL', 'wheel_RR'], r.id);
  }
  assert.equal(tiered, 5, 'every rival but the taxi and Dax\'s ride');
  // The bottle: the game's geometry, a node for each cell type in the slice's colour.
  const cells = readFCMesh(fresh.files.get(race.cell.file));
  assert.deepEqual(cells.header.nodes.map((n) => n.name), Object.keys(slice.race.cell.types));
  assert.deepEqual(race.cell.types, Object.keys(slice.race.cell.types));
  assert.equal(race.cell.radius, slice.race.cell.radius);
  assert.ok(Math.abs(race.cell.top - (BOTTLE.foot + BOTTLE.top)) < 1e-3);
  assert.ok(race.cell.hover > 0.5 && race.cell.hover < 1.5 && race.cell.bob < 0.2);
  for (const type of race.cell.types) assert.ok(race.cell.spin[type] > 0, `${type} spins`);
  // (its pictures are the game's own, captured from its drawing code: capture-race-art.mjs)
  const { readRaceArt } = await import('../tools/capture-race-art.mjs');
  const art = readRaceArt();
  assert.equal(cells.header.images.length, 2 * race.cell.types.length, 'an atlas and a roughness and metal map for each type');
  cells.header.nodes.forEach((node, i) => {
    const part = cells.part(node.parts[0]), P = part.positions, U = part.uvs;
    let lo = Infinity, hi = -Infinity;
    for (let k = 1; k < P.length; k += 3) { lo = Math.min(lo, P[k]); hi = Math.max(hi, P[k]); }
    assert.ok(hi - lo > 0.4 && hi - lo < 1.6, `a bottle ${(hi - lo).toFixed(2)} m tall`);
    const m = cells.header.materials[node.parts[0].material];
    assert.deepEqual([m.name, m.baseTex, m.mrTex, m.emissiveTex, m.doubleSided], [`nos-${node.name}`, 2 * i, 2 * i + 1, 2 * i, true]);
    assert.ok(cells.image(m.baseTex).equals(art.files.get(`nos-${node.name}.png`)), `${node.name}: the game's atlas`);
    assert.ok(cells.image(m.mrTex).equals(art.files.get(`nos-${node.name}-orm.png`)), `${node.name}: the game's roughness and metal map`);
    assert.deepEqual(m.emissive, [1, 1, 1].map(() => art.record.bottle[node.name].emissiveIntensity), 'its picture glows as much as the game\'s does');
    // the bottle's own atlas coordinates: the body wraps the label band (v .25 to 1), the swatches sit under it
    assert.ok(U && U.length === node.parts[0].vertexCount * 2);
    let u0 = 1, u1 = 0, v0 = 1, v1 = 0;
    for (let k = 0; k < U.length; k += 2) { u0 = Math.min(u0, U[k]); u1 = Math.max(u1, U[k]); v0 = Math.min(v0, U[k + 1]); v1 = Math.max(v1, U[k + 1]); }
    assert.ok(u0 >= 0 && u1 <= 1 && v0 >= 0 && v1 <= 1 && u1 - u0 > .95 && v1 > .95 && v0 < .1, `atlas coordinates span the atlas (${u0}..${u1}, ${v0}..${v1})`);
  });
  // The gate: across the road at the slice's line, its posts on the ground either side.
  const core = createDriveCore(slice);
  const at = core.route.at(slice.race.finish);
  assert.equal(race.gate.s, slice.race.finish);
  assert.ok(Math.hypot(race.gate.x - at.x, race.gate.z - at.z) < 0.01);
  assert.ok(race.gate.width > core.route.street(slice.race.finish).width, 'wider than the road');
  const gate = readFCMesh(fresh.files.get(race.gate.file));
  const parts = gate.header.nodes[0].parts;
  assert.equal(parts.length, 3, 'two posts and the banner');
  const centre = (p) => { const P = gate.part(p).positions; let x = 0, z = 0, lo = Infinity, hi = -Infinity; for (let k = 0; k < P.length; k += 3) { x += P[k]; z += P[k + 2]; lo = Math.min(lo, P[k + 1]); hi = Math.max(hi, P[k + 1]); } return { x: x / (P.length / 3), z: z / (P.length / 3), lo, hi }; };
  const [a, b, banner] = parts.map(centre);
  assert.ok(Math.abs(Math.hypot(a.x - b.x, a.z - b.z) - race.gate.width) < 0.05, 'the posts stand the gate\'s width apart');
  for (const post of [a, b]) {
    assert.ok(Math.abs(post.lo - core.ground(post.x, post.z)) < 0.05, 'a post stands on the ground');
    assert.ok(core.route.nearest(post.x, post.z).dist > core.route.street(slice.race.finish).width / 2, 'a post stands off the road');
  }
  assert.ok(banner.lo - race.gate.y > 4.2, `a taxi passes under the banner (${(banner.lo - race.gate.y).toFixed(2)} m clear)`);
  assert.equal(gate.header.images.length, 1);
  assert.ok(gate.image(0).equals(art.files.get('finish-banner.png')), 'the banner is the picture the game paints: the chequer and FINISH');
  const bannerLook = gate.header.materials[parts[2].material];
  // (unlit as the game's banner is: the picture as it is, whatever the light)
  assert.deepEqual([bannerLook.baseTex, bannerLook.unlit, bannerLook.doubleSided, bannerLook.wrap, bannerLook.base], [0, true, true, 'clamp', [1, 1, 1, 1]]);
  assert.equal(art.record.gate.unlit, true);
  // the word reads left to right for a car coming up the course: the banner's left edge (u 0) is on the driver's left
  const B = gate.part(parts[2]), before = core.route.at(slice.race.finish - 20);
  const ahead = [at.x - before.x, at.z - before.z];
  let left = null, right = null;
  for (let k = 0; k < B.uvs.length / 2; k++) {
    const p = [B.positions[k * 3], B.positions[k * 3 + 2]];
    if (B.uvs[k * 2] < .01) left = p;
    if (B.uvs[k * 2] > .99) right = p;
  }
  // (z points south and x east: for a car heading `ahead`, its right is the cross product pointing down)
  const side = (p) => ahead[0] * (p[1] - at.z) - ahead[1] * (p[0] - at.x);
  assert.ok(side(left) < 0 && side(right) > 0, 'the banner faces the cars that come up the course');
});

test("each course of the course list has its own gate at its line and its cells' rings on its own road, as the game makes them for the course it races", async () => {
  const { gameRaceCells } = await import('../tools/game-race-cells.mjs');
  const { createDriveCore } = await import('../core/drive-core.mjs');
  const slice = JSON.parse(sliceText), core = createDriveCore(slice);
  const views = fresh.scene.race.courses ?? [];
  assert.deepEqual(views.map((v) => v.course), (slice.courses ?? []).map((c) => c.course));
  assert.ok(views.length >= 1, 'the slice races the Fisherman\'s Wharf sprint from the list');
  for (const view of views) {
    const record = slice.courses.find((c) => c.course === view.course), route = core.ways.find((w) => w.id === view.course).route;
    // (race/index.js: `finishGate(c.route, c.closed ? c.start : c.finish, ground)`)
    const s = record.closed ? record.start : record.finish, at = route.at(s);
    assert.equal(view.gate.s, s);
    assert.equal(view.gate.file, `race-gate-${view.course}.fcm`);
    assert.ok(Math.hypot(view.gate.x - at.x, view.gate.z - at.z) < 0.01, `${view.course}: the gate stands at its line`);
    assert.ok(Math.abs(view.gate.y - core.ground(at.x, at.z)) < 0.01);
    assert.ok(Math.abs(view.gate.width - (route.street(s).width + 1.2)) < 0.01, `${view.course}: its road's width and the margins`);
    const gate = readFCMesh(fresh.files.get(view.gate.file));
    const parts = gate.header.nodes[0].parts;
    assert.equal(parts.length, 3, 'two posts and the banner');
    for (const p of parts.slice(0, 2)) {
      const P = gate.part(p).positions;
      let x = 0, z = 0, lo = Infinity;
      for (let k = 0; k < P.length; k += 3) { x += P[k]; z += P[k + 2]; lo = Math.min(lo, P[k + 1]); }
      x /= P.length / 3; z /= P.length / 3;
      assert.ok(Math.abs(lo - core.ground(x, z)) < 0.05, `${view.course}: a post stands on the ground`);
      assert.ok(Math.abs(route.nearest(x, z).dist - view.gate.width / 2) < 0.3, `${view.course}: a post stands just off its road`);
    }
    // (the pickups' glows over this course's cells: its ids count from 0 as the opening's do, so each course keeps its own list)
    const want = gameRaceCells(record.cells, core.ground).rings;
    assert.deepEqual(view.rings.map((r) => r.id), want.map((r) => r.id));
    for (let i = 0; i < want.length; i++) {
      for (let k = 0; k < 3; k++) assert.ok(Math.abs(view.rings[i].position[k] - want[i].position[k]) < 1e-4);
      assert.ok(Math.abs(view.rings[i].scale - want[i].scale) < 1e-4);
    }
    const far = view.rings.reduce((m, r) => Math.max(m, route.nearest(r.position[0], r.position[2]).dist), 0);
    assert.ok(far < 6, `${view.course}: every ring sits on its road (${far.toFixed(2)} m)`);
  }
});

test("the race's floating arrows are quads with the game's own pictures: the next gate, the dimmer ones after it, a turn's board", async () => {
  const { WAYPOINTS } = await import('../../waterfront/race/waypoints.mjs');
  const { readRaceArt } = await import('../tools/capture-race-art.mjs');
  const { ARROW_VIEW } = await import('../tools/export-scene.mjs');
  const slice = JSON.parse(sliceText), view = fresh.scene.race.arrows, art = readRaceArt();
  assert.deepEqual(view, { file: 'race-arrows.fcm', gates: slice.race.arrows.gates.length, boards: slice.race.arrows.boards.length, later: ARROW_VIEW.later });
  const mesh = readFCMesh(fresh.files.get(view.file));
  // (the names DriveSession.swift copies them by)
  assert.deepEqual(mesh.header.nodes.map((n) => n.name), ['gate-next', 'gate-later', 'board']);
  const want = { 'gate-next': [WAYPOINTS.gate, 'arrow-gate.png', 1], 'gate-later': [WAYPOINTS.gate, 'arrow-gate.png', ARROW_VIEW.later], board: [WAYPOINTS.board, 'arrow-board.png', 1] };
  for (const node of mesh.header.nodes) {
    const [size, picture, level] = want[node.name];
    assert.deepEqual(node.matrix, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], `${node.name} is placed by the app`);
    assert.equal(node.parts.length, 1);
    assert.equal(node.parts[0].indexCount, 6, `${node.name} is one quad`);
    const { positions: P, normals: N, uvs: U } = mesh.part(node.parts[0]);
    for (let k = 0; k < P.length / 3; k++) {
      const [x, y, z] = [P[k * 3], P[k * 3 + 1], P[k * 3 + 2]];
      // a corner of a quad the game's size, centred on its place, upright, its face along +z as three's plane
      assert.deepEqual([Math.abs(x), Math.abs(y), z], [Math.fround(size.w / 2), Math.fround(size.h / 2), 0], `${node.name} corner ${k}`);
      assert.deepEqual([N[k * 3], N[k * 3 + 1], N[k * 3 + 2]], [0, 0, 1]);
      // the picture the right way up and round: its left edge at -x, its top edge at the top
      assert.deepEqual([U[k * 2], U[k * 2 + 1]], [x < 0 ? 0 : 1, y < 0 ? 0 : 1], `${node.name} corner ${k}: its picture`);
    }
    // unlit and seen from both sides as the game's, its picture's alpha cutting it out, clamped so no edge bleeds round
    const m = mesh.header.materials[node.parts[0].material];
    assert.deepEqual([m.unlit, m.alpha, m.doubleSided, m.wrap, m.base, m.emissiveTex], [true, 'blend', true, 'clamp', [level, level, level, 1], null], node.name);
    assert.ok(mesh.image(m.baseTex).equals(art.files.get(picture)), `${node.name}: the game's picture`);
    const look = art.record.arrows[picture];
    assert.deepEqual([look.width, look.height, look.unlit, look.doubleSided, look.transparent, look.castShadow], [size.w, size.h, true, true, true, false], `${picture}: how the game draws it`);
  }
  assert.equal(ARROW_VIEW.later, .42);
  assert.ok(fresh.files.get(view.file).length < 64 * 1024, 'small');
});

test("the rivals' name tags are quads with the game's own pictures, shown over the car as the game's sprite is", async () => {
  const { FIELD_VIEW } = await import('../../waterfront/race/field-game.js');
  const { readRaceArt } = await import('../tools/capture-race-art.mjs');
  const slice = JSON.parse(sliceText), view = fresh.scene.race.tags, art = readRaceArt(), look = art.record.tag;
  assert.deepEqual(view, { file: 'race-tags.fcm', from: FIELD_VIEW.tagFrom, to: FIELD_VIEW.tagTo, lift: look.lift, width: look.width, height: look.height, source: 'waterfront/race/field-game.js' });
  assert.deepEqual([view.from, view.to], [9, 70]);
  const mesh = readFCMesh(fresh.files.get(view.file));
  // (one a driver, by the name DriveSession.swift finds it by: SceneData.swift Tags.node)
  assert.deepEqual(mesh.header.nodes.map((n) => n.name), slice.race.field.map((f) => `tag:${f.id}`));
  for (const [i, node] of mesh.header.nodes.entries()) {
    const f = slice.race.field[i];
    assert.deepEqual(node.matrix, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], `${node.name} is placed by the app`);
    assert.equal(node.parts.length, 1);
    assert.equal(node.parts[0].indexCount, 6, `${node.name} is one quad`);
    const { positions: P, normals: N, uvs: U } = mesh.part(node.parts[0]);
    // (Dax's is race/index.js's own sprite, its own size, standing and shown as the field's)
    const own = f.key === 'race:dax' ? art.record.tags[f.id] : null;
    if (own) assert.deepEqual([own.width, own.height, own.lift, own.from, own.to, own.source], [1.3, .49, view.lift, view.from, view.to, 'waterfront/race/index.js']);
    const [w, h] = own ? [own.width, own.height] : [look.width, look.height];
    for (let k = 0; k < P.length / 3; k++) {
      const [x, y, z] = [P[k * 3], P[k * 3 + 1], P[k * 3 + 2]];
      // the sprite's size, centred on its place, its face along +z (BillboardComponent turns +z to the eye)
      assert.deepEqual([Math.abs(x), Math.abs(y), z], [Math.fround(w / 2), Math.fround(h / 2), 0], `${node.name} corner ${k}`);
      assert.deepEqual([N[k * 3], N[k * 3 + 1], N[k * 3 + 2]], [0, 0, 1]);
      assert.deepEqual([U[k * 2], U[k * 2 + 1]], [x < 0 ? 0 : 1, y < 0 ? 0 : 1], `${node.name} corner ${k}: its picture the right way round`);
    }
    // unlit as the game's sprite, its picture's alpha cutting it out
    const m = mesh.header.materials[node.parts[0].material];
    assert.deepEqual([m.unlit, m.alpha, m.wrap, m.base, m.emissiveTex], [true, 'blend', 'clamp', [1, 1, 1, 1], null], node.name);
    assert.ok(mesh.image(m.baseTex).equals(art.files.get(`tag-${f.id}.png`)), `${node.name}: the game's picture of ${f.name}`);
  }
  assert.ok(fresh.files.get(view.file).length < 64 * 1024, 'small');
});

test("the parked cars' models are the game's fleet at its tiers, in the parked finish, and light enough at the busiest kerb", async () => {
  const { createDriveCore, PARKED_VIEW } = await import('../core/drive-core.mjs');
  const { PARKED_MODELS } = await import('../tools/export-scene.mjs');
  const { EV_BASES, FLEET_TIER_FILES } = await import('../../waterfront/fleet-tiers.mjs');
  const { streetModel, sportsVehicles } = await import('../../waterfront/street-vehicles.mjs');
  const parked = fresh.scene.parked;
  const core = createDriveCore(sliceText);
  const info = core.parkedInfo();
  assert.equal(parked.cars, info.cars.length);
  // (parked-share.mjs PARKED_LEVEL: the game parks no cars today (owner, 2026-12-25), so the drive has none to draw: no
  // models, and nothing of their load to weigh; kerb-cars.spec-node.mjs and parked.spec-node.mjs wait the same way)
  const { PARKED_LEVEL } = await import('../../waterfront/parked-share.mjs');
  if (PARKED_LEVEL === 0) {
    assert.equal(info.cars.length, 0, 'the game parks no cars today, nor does the drive');
    assert.deepEqual(Object.keys(parked.models), []);
    return;
  }
  assert.deepEqual(parked.view, { drawM: PARKED_VIEW.drawM, stepM: PARKED_VIEW.stepM, shadeM: PARKED_VIEW.shadeM, edges: [...PARKED_VIEW.edges], hysteresis: [...PARKED_VIEW.hysteresis] });
  assert.deepEqual(Object.keys(parked.models), [...new Set(info.cars.map((c) => c.model))].sort(), 'a model for every family parked along the drive');
  // (family-models.js: which families have near and far files of their own; the exporter goes by the files)
  const families = readFileSync(new URL('waterfront/family-models.js', root), 'utf8');
  const listed = /const familiesWithTierFiles = new Set\(\[([^\]]+)\]\);/.exec(families)[1].match(/'[^']+'/g).map((t) => t.slice(1, -1));
  assert.ok(families.includes('const base = EV_BASES.get(id) ?? id;') && families.includes('const distant = () => optionalFamily(base, FLEET_TIER_FILES[2]);'));
  assert.ok(families.includes(".then(([near, mid, far]) => ({ near: near ?? mid, mid, far: far ?? mid }));"));
  for (const [id, entry] of Object.entries(parked.models)) {
    const model = streetModel(id) ?? sportsVehicles.find((m) => m.id === id);
    assert.ok(model, id);
    const base = EV_BASES.get(id) ?? id;
    assert.equal(entry.mid.source, PARKED_MODELS.dir + id + FLEET_TIER_FILES[1]);
    assert.equal(entry.far.source, listed.includes(base) ? PARKED_MODELS.dir + base + FLEET_TIER_FILES[2] : entry.mid.source, `${id}: the far file, as the game finds it`);
    assert.equal(existsSync(new URL(PARKED_MODELS.dir + base + FLEET_TIER_FILES[2], root)), listed.includes(base));
    // (the close-up file where the game looks for one: the family's own, of the families with tier files)
    assert.equal(entry.near?.source, listed.includes(id) ? PARKED_MODELS.dir + id + FLEET_TIER_FILES[0] : undefined, `${id}: the near file, as the game finds it`);
    if (entry.near) assert.ok(existsSync(new URL(entry.near.source, root)) && entry.near.triangles > 20000 && entry.near.triangles < 35000, `${id}: ${entry.near.triangles} close up`);
    for (const tier of [entry.near, entry.mid, entry.far].filter(Boolean)) {
      const mesh = readFCMesh(fresh.files.get(tier.file));
      assert.equal(mesh.header.nodes.length, 1, 'one whole car');
      const node = mesh.header.nodes[0];
      assert.equal(tier.triangles, node.parts.reduce((t, p) => t + p.indexCount / 3, 0));
      // the paint: white under each car's own tint, with the fleet's finish; and the parts that take the tint
      assert.ok(tier.paint.length >= 1);
      node.parts.forEach((p, i) => assert.equal(mesh.header.materials[p.material].name === 'paint', tier.paint.includes(i)));
      for (const i of tier.paint) {
        const m = mesh.header.materials[node.parts[i].material];
        whiteOrShade(m, tier.file);
        assert.equal(m.clearcoatRoughness, 0.08);
      }
      for (const m of mesh.header.materials.filter((it) => it.name === 'fleet_glass')) {
        assert.equal(m.alpha, 'blend');
        assert.equal(m.base[3], 0.48);
        assert.equal(m.roughness, 0.105);
      }
      for (const m of mesh.header.materials.filter((it) => it.name === 'interior')) assert.equal(m.metallic, 0);
      // it stands on its wheels at the model's own size
      let lo = Infinity, hi = -Infinity, back = -Infinity, front = Infinity, left = Infinity, right = -Infinity;
      for (const p of node.parts) {
        const P = mesh.part(p).positions;
        for (let k = 0; k < P.length; k += 3) { left = Math.min(left, P[k]); right = Math.max(right, P[k]); lo = Math.min(lo, P[k + 1]); hi = Math.max(hi, P[k + 1]); front = Math.min(front, P[k + 2]); back = Math.max(back, P[k + 2]); }
      }
      assert.ok(lo > -0.05 && lo < 0.05, `${tier.file} stands on the ground (${lo.toFixed(3)})`);
      assert.ok(Math.abs(back - front - model.lengthM) < 0.25, `${tier.file} is ${(back - front).toFixed(2)} m long (the model: ${model.lengthM})`);
      assert.ok(Math.abs(hi - model.heightM) < 0.25 && right - left > model.bodyWidthM - 0.1 && right - left < model.bodyWidthM + 0.5, `${tier.file} ${(right - left).toFixed(2)} m wide, ${hi.toFixed(2)} m tall`);
    }
    assert.ok(entry.mid.triangles > 3000 && entry.mid.triangles < 9000 && entry.far.triangles <= entry.mid.triangles, `${id}: ${entry.mid.triangles} and ${entry.far.triangles} triangles`);
  }
  // The draw load: along the assisted drive, the triangles of the parked cars shown (the near tier draws the close-up model where there is one).
  const shown = new Map();
  let most = 0, where = 0, cars = 0;
  const count = (events, s) => {
    let changed = false;
    for (const e of events) {
      if (e.type !== 'parkedView') continue;
      changed = true;
      if (e.reset) shown.clear();
      for (let k = 0; k < e.show.length; k += 2) shown.set(e.show[k], e.show[k + 1]);
      for (const i of e.hide) shown.delete(i);
    }
    if (!changed) return;
    let triangles = 0;
    for (const [i, tier] of shown) { const m = parked.models[info.cars[i].model]; triangles += (tier === 2 ? m.far : tier === 0 ? m.near ?? m.mid : m.mid).triangles; }
    if (triangles > most) { most = triangles; where = s; cars = shown.size; }
  };
  count(core.takeEvents(), 0);
  for (let t = 0; t < 60 * 600; t++) {
    const f = core.stepAssist({ cruise: 13 });
    count(core.takeEvents(), f.routeS);
    if (f.finished && Math.abs(f.speed) < 0.05) break;
  }
  console.log(`# parked cars: at most ${most} triangles at once (${cars} cars, route metre ${Math.round(where)})`);
  assert.ok(most > 20000 && most < 260000, `${most} triangles of parked cars at once`);
});

test("the traffic's cars are the game's fleet: each family's close-up and middle files with their wheels to turn and their paint to take a car's colour, and the far car of the parked fleet", async () => {
  const { createDriveCore, TRAFFIC_VIEW, TRAFFIC_HEAD, TRAFFIC_LAMPS, POSE_FIELDS, DRIVE_WEATHER } = await import('../core/drive-core.mjs');
  const { PARKED_MODELS } = await import('../tools/export-scene.mjs');
  const { FLEET_TIER_FILES } = await import('../../waterfront/fleet-tiers.mjs');
  const { streetModel } = await import('../../waterfront/street-vehicles.mjs');
  const traffic = fresh.scene.traffic;
  const info = createDriveCore(sliceText, { traffic: true }).trafficInfo();
  assert.equal(traffic.cars, info.cars.length);
  assert.deepEqual(traffic.view, { drawM: TRAFFIC_VIEW.drawM, edges: [...TRAFFIC_VIEW.edges], hysteresis: [...TRAFFIC_VIEW.hysteresis] });
  assert.deepEqual(Object.keys(traffic.models), [...new Set(info.cars.map((c) => c.model))].sort(), 'a model for every family in the traffic');
  let files = 0;
  for (const [id, entry] of Object.entries(traffic.models)) {
    const model = streetModel(id);
    assert.ok(model, id);
    // -- the near and middle tiers: the family's own files, nodes kept (the near one only where the
    // family has a close-up file, as the game's vehicleFamilyTiers draws the middle one there otherwise)
    const nearSource = PARKED_MODELS.dir + id + FLEET_TIER_FILES[0];
    const withTiers = /const familiesWithTierFiles = new Set\(\[([^\]]+)\]\);/.exec(readFileSync(new URL('waterfront/family-models.js', root), 'utf8'))[1];
    assert.equal(existsSync(new URL(nearSource, root)), withTiers.includes(`'${id}'`), `${id}: a close-up file where the game looks for one`);
    if (existsSync(new URL(nearSource, root))) {
      assert.ok(entry.near, `${id}: its close-up model`);
      assert.equal(entry.near.source, nearSource);
      assert.equal(entry.near.file, `traffic-${id}-near.fcm`);
    } else assert.equal(entry.near, undefined, `${id} has no close-up file`);
    assert.equal(entry.mid.source, PARKED_MODELS.dir + id + FLEET_TIER_FILES[1]);
    assert.equal(entry.mid.file, `traffic-${id}.fcm`);
    for (const tier of [entry.near, entry.mid].filter(Boolean)) {
      const mesh = readFCMesh(fresh.files.get(tier.file));
      files++;
      const byName = new Map(mesh.header.nodes.map((n) => [n.name, n]));
      // (the nodes the app finds by name are the only ones of that name; each wheel's rim and tyre share theirs)
      for (const name of [...tier.wheels.map((w) => w.node), ...tier.paint.map((q) => q.node)]) assert.equal(mesh.header.nodes.filter((n) => n.name === name).length, 1, `${id}: one ${name}`);
      assert.equal(tier.triangles, mesh.header.nodes.reduce((t, n) => t + n.parts.reduce((k, p) => k + p.indexCount / 3, 0), 0));
      // (the wheels: four nodes at their hubs, the front pair steering; the game turns each by speed over the model's wheel radius)
      assert.deepEqual(tier.wheels.map((w) => w.node).sort(), ['wheel_FL', 'wheel_FR', 'wheel_RL', 'wheel_RR']);
      for (const w of tier.wheels) {
        const node = byName.get(w.node);
        // (a hub: its rim and tyre are the nodes under it, so the whole wheel turns with it)
        assert.ok(node && mesh.header.nodes.filter((n) => mesh.header.nodes[n.parent] === node && n.parts.length >= 1).length >= 2, w.node);
        assert.equal(w.steer, w.node.startsWith('wheel_F'));
        assert.ok(Math.abs(w.radius - model.wheelRadiusM) < 0.03, `${id} ${w.node}: hub ${w.radius} m up, the model's wheel radius ${model.wheelRadiusM}`);
        assert.ok(Math.abs(node.matrix[13] - w.radius) < 1e-3);
        // (and where the middle model's is: a car changing tier moves no wheel)
        const mid = entry.mid.wheels.find((v) => v.node === w.node);
        assert.ok(Math.abs(mid.radius - w.radius) < 0.01, `${tier.file} ${w.node}`);
      }
      // (the paint: every part of the fleet's `paint`, white under a car's own colour, with the game's paint finish)
      const painted = [];
      // (a darker level of the paint names its own colour, the game's vertex colours, which the car's goes over)
      for (const n of mesh.header.nodes) n.parts.forEach((q, part) => {
        const m = mesh.header.materials[q.material];
        if (m.name === 'paint') painted.push({ node: n.name, part, ...(m.base[0] < 1 ? { shade: m.base.slice(0, 3) } : {}) });
      });
      assert.deepEqual(tier.paint, painted);
      assert.ok(painted.length >= 1);
      for (const m of mesh.header.materials.filter((it) => it.name === 'paint')) { whiteOrShade(m, tier.file); assert.equal(m.clearcoatRoughness, 0.08); }
      // (the stop lamps: every part of the fleet's `light_taillight`, a node of its own, dark in the file: the drive says when it glows)
      const lenses = [];
      for (const n of mesh.header.nodes) n.parts.forEach((q, part) => { if (mesh.header.materials[q.material].name.startsWith(TRAFFIC_LAMPS.material)) lenses.push({ node: n.name, part }); });
      assert.deepEqual(tier.tail, lenses);
      assert.ok(lenses.length >= 1, `${tier.file} has a stop lamp lens`);
      for (const { node } of lenses) assert.equal(mesh.header.nodes.filter((n) => n.name === node).length, 1, `${tier.file}: one ${node}`);
      for (const m of mesh.header.materials.filter((it) => it.name.startsWith(TRAFFIC_LAMPS.material))) assert.deepEqual(m.emissive, [0, 0, 0]);
    }
    assert.equal(info.cars.find((c) => c.model === id).wheelRadius, model.wheelRadiusM);
    if (entry.near) assert.ok(entry.near.triangles > 20000 && entry.near.triangles < 35000, `${id}: ${entry.near.triangles} triangles close up`);
    // -- the far tier: the whole far car the parked fleet draws (its own middle car where the family has no far file)
    const far = PARKED_MODELS.sources(id).far;
    assert.equal(entry.far.source, far);
    assert.equal(entry.far.file, PARKED_MODELS.file(far));
    assert.deepEqual(entry.far.wheels, []);
    const whole = readFCMesh(fresh.files.get(entry.far.file));
    assert.equal(whole.header.nodes.length, 1);
    assert.equal(entry.far.triangles, whole.header.nodes[0].parts.reduce((t, p) => t + p.indexCount / 3, 0));
    assert.ok(entry.far.paint.length >= 1);
    for (const { node, part } of entry.far.paint) {
      assert.equal(node, whole.header.nodes[0].name);
      assert.equal(whole.header.materials[whole.header.nodes[0].parts[part].material].name, 'paint');
    }
    // (its lenses where the far file has them: the lightest far cars have no lamps of their own, as in the game)
    const farLenses = [];
    whole.header.nodes[0].parts.forEach((q, part) => { if (whole.header.materials[q.material].name.startsWith(TRAFFIC_LAMPS.material)) farLenses.push({ node: whole.header.nodes[0].name, part }); });
    assert.deepEqual(entry.far.tail, farLenses);
    const shared = fresh.scene.parked.models[id];
    if (shared) assert.equal(entry.far.file, shared.far.file, 'the parked fleet\'s own far file');
    // (the parked cars' own record is as it was: a parked car's lamps stay dark)
    if (shared) assert.deepEqual(Object.keys(shared.far), ['file', 'source', 'triangles', 'paint']);
    assert.ok(entry.mid.triangles > 3000 && entry.mid.triangles < 9000 && entry.far.triangles <= entry.mid.triangles);
  }
  // The draw load: the most the traffic in sight asks for at once along the assisted drive.
  const core = createDriveCore(sliceText, { traffic: true }), width = TRAFFIC_HEAD + POSE_FIELDS.length;
  // (the lamps are set for the weather the scene's sun and sky are exported in)
  assert.equal(fresh.scene.atmosphere.weather, DRIVE_WEATHER);
  let most = 0, cars = 0;
  for (let tick = 0; tick < 60 * 500; tick++) {
    const frame = core.stepAssist({ gas: 1 });
    core.takeEvents();
    if (tick % 30) continue;
    const poses = core.trafficPacked();
    let triangles = 0;
    for (let k = 0; k < poses.length; k += width) { const m = traffic.models[info.cars[poses[k]].model]; triangles += (poses[k + 1] === 2 ? m.far : poses[k + 1] === 0 ? m.near ?? m.mid : m.mid).triangles; }
    if (triangles > most) { most = triangles; cars = poses.length / width; }
    if (frame.finished) break;
  }
  console.log(`# traffic: ${files} families' files; at most ${most} triangles at once (${cars} cars in sight)`);
  // (with the close-up models of the cars within 25 m: 95,024 at most on 16 Dec, 53,536 without)
  assert.ok(most > 10000 && most < 150000, `${most} triangles of traffic at once`);
});

test("the work zone's cone is the game's model, standing on its foot", async () => {
  const { CONES } = await import('../core/drive-core.mjs');
  const cones = fresh.scene.cones;
  assert.equal(cones.source, 'public/models/traffic-cone.glb');
  assert.ok(existsSync(new URL(cones.source, root)), 'the model roadside.js loads');
  assert.equal(cones.count, CONES.at.length);
  const mesh = readFCMesh(fresh.files.get(cones.file));
  // (one mesh: its foot, the cone and the white band, on the model's own three materials)
  assert.equal(mesh.header.nodes.length, 1);
  assert.deepEqual(mesh.header.materials.map((m) => m.name), ['cone_base', 'cone_orange', 'cone_band_white']);
  assert.equal(cones.triangles, mesh.header.nodes[0].parts.reduce((t, p) => t + p.indexCount / 3, 0));
  let low = Infinity, high = -Infinity, wide = 0;
  for (const part of mesh.header.nodes[0].parts) {
    const { positions } = mesh.part(part);
    for (let i = 0; i < positions.length; i += 3) { low = Math.min(low, positions[i + 1]); high = Math.max(high, positions[i + 1]); wide = Math.max(wide, Math.hypot(positions[i], positions[i + 2])); }
  }
  // (the core places the model's origin where the game places it: the foot on the road; its circle in the core is about its foot's)
  assert.ok(Math.abs(low) < 1e-6 && high > 0.5 && high < 0.9, `from ${low} to ${high} m`);
  assert.ok(wide > CONES.r && wide < CONES.r + 0.1, `its foot reaches ${wide.toFixed(3)} m, its circle ${CONES.r} m`);
  console.log(`cone: ${cones.triangles} triangles, ${high.toFixed(2)} m tall, drawn ${cones.count} times`);
});

test("a kerb body's whole car is its family's parked file, with the size the game's own merge measures of the same triangles", async () => {
  const THREE = await import('three');
  const { mergeFleetModel, REAL_CAR_MODELS } = await import('../../waterfront/street-life/real-cars.js');
  const { PARKED_MODELS } = await import('../tools/export-scene.mjs');
  const kerb = fresh.scene.kerb;
  assert.deepEqual(Object.keys(kerb.models), Object.keys(REAL_CAR_MODELS).sort(), 'a model for every body of the game\'s kit');
  const lengths = [];
  for (const [type, model] of Object.entries(kerb.models)) {
    const source = PARKED_MODELS.sources(REAL_CAR_MODELS[type]).mid;
    assert.equal(model.source, source, `${type}: the family's middle tier, as real-cars.js draws it`);
    assert.equal(model.file, PARKED_MODELS.file(source));
    assert.deepEqual(Object.keys(model), ['file', 'source', 'triangles', 'paint', 'length', 'width', 'low']);
    const file = readFCMesh(fresh.files.get(model.file));
    assert.equal(file.header.nodes.length, 1, 'one mesh');
    const node = file.header.nodes[0];
    assert.deepEqual(node.matrix, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    assert.ok(model.paint.length > 0);
    for (const part of model.paint) {
      const m = file.header.materials[node.parts[part].material];
      assert.equal(m.name, 'paint');
      whiteOrShade(m, model.file);
    }
    // The file's triangles as a three.js model, each part on a material of its own name (the surf
    // wagon's bars and boards are unnamed, and the game knows them by their parent), through the
    // game's own merge: it turns the fleet's model half a turn, sets it on its wheels and
    // measures it; real-cars.js compose fits the car to its space by that length.
    const root = new THREE.Group(), roof = new THREE.Group();
    roof.name = 'surf-wagon_roof_equipment';
    root.add(roof);
    let lowest = Infinity, nose = Infinity;
    for (const q of node.parts) {
      const p = file.part(q), g = new THREE.BufferGeometry(), name = file.header.materials[q.material].name ?? '';
      g.setAttribute('position', new THREE.BufferAttribute(p.positions, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(p.normals, 3));
      g.setIndex(new THREE.BufferAttribute(p.indices, 1));
      (name ? root : roof).add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ name })));
      for (let i = 0; i < p.positions.length; i += 3) { lowest = Math.min(lowest, p.positions[i + 1]); nose = Math.min(nose, p.positions[i + 2]); }
    }
    const merged = mergeFleetModel(root);
    assert.equal(merged.triangles, model.triangles, `${type}: the game merges every triangle of the file`);
    assert.ok(Math.abs(merged.length - model.length) < 2e-4, `${type}: ${model.length} m long, the game measures ${merged.length}`);
    assert.ok(Math.abs(merged.width - model.width) < 2e-4, `${type}: ${model.width} m wide, the game measures ${merged.width}`);
    // (the merge lifts the model by -box.min.y: `low` is what the app must lift it by, the other way)
    assert.ok(Math.abs(lowest - model.low) < 1e-4 && Math.abs(model.low) < 0.01, `${type}: its wheels are ${model.low} m from the model's origin`);
    assert.ok(nose < 0 && Math.abs(nose + model.length / 2) < 0.05, `${type}: the file keeps the fleet's frame, nose at -z about its middle`);
    // the glass is the dark, see-through glass the game gives a whole kerb car (0x0a0d10 at 0.48)
    const glass = file.header.materials.find((m) => m.name === 'fleet_glass');
    const dark = new THREE.Color(0x0a0d10);
    assert.equal(glass.alpha, 'blend');
    assert.ok(Math.abs(glass.base[3] - 0.48) < 1e-6 && Math.abs(glass.roughness - 0.105) < 1e-6);
    [dark.r, dark.g, dark.b].forEach((v, i) => assert.ok(Math.abs(glass.base[i] - v) < 0.02, `${type}: glass ${glass.base} for ${[dark.r, dark.g, dark.b]}`));
    lengths.push(`${type} ${model.length}`);
  }
  console.log(`# whole kerb cars: ${lengths.join(', ')} m long`);
});
