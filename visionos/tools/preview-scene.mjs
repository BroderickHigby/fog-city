// A desk check of the exported scene without Apple hardware: draws the FCMesh files with three.js
// in headless Chromium from the driver's eye at a point of the drive, and saves a PNG. It is not
// the visionOS renderer; it shows whether the exported geometry, uvs, materials and placements
// are right before they reach RealityKit.
//
//   node visionos/tools/preview-scene.mjs [out.png] [--s=<route metre>] [--look=<deg right of ahead>] [--down=<deg further down>] [--side=<m right>] [--chase]
//     [--eye=x,y,z --to=x,y,z [--fov=deg] [--draw=<m>]]   (a camera anywhere in the world, looking at a point; vertical fov, 90 by default;
//                                (--draw: only the scenery chunks within that of the eye, as the app draws them)
//     [--no-far-fade]            (the worn paint's opacity with mips of its own making, not the file's)
//     [--no-road-air]            (the road's colour with mips of its own making: no far asphalt darkening)
//     [--no-far-land]            (no land round the bay and no water past the city)
//     [--no-bay]                 (the bay one colour, as before Dec 23: no body by the shore, waves or capped mirror)
//     [--no-far-city]            (no far city past the course's tiles)
//     [--no-boats] [--bay-time=<s>]  (no boats nor wakes; else the drive's boats now, or posed at that second of the bay's
//                                clock as the game's page poses them with ?bayTime=<s>, each with its wake under it)
//     [--no-near-trees]          (the street trees as the pack's far cards only, none in the game's near and close-up models)
//     [--no-groves]              (Golden Gate Park's trees at the lightest level the pack holds, none at the groves' near levels)
//     [--no-park-life]           (no groups in the parks, nor their props)
//     [--park-at-eye [--park-seconds=<s>]]  (with --eye: the park stepped from the camera's eye for that long, 60 s by
//                                default, as the game's own review camera has it, not from the cab's)
//     [--no-kites]               (no kites over Marina Green; with --eye within their reach they fly as the game's
//                                boulevard flies them for the camera, at --kites-time=<s> of the page's clock, 47.3 by default;
//                                --thin-kite-lines: their cords 4 cm thick at any distance, not a pixel wide at least)
//     [--no-grass]               (no grass blades; else the tufts the game's blade field keeps round the cab, or with
//                                --eye round the eye as the game's review camera keeps them, stood as GrassBladeMesh stands them)
//     [--no-thatch]              (no darker thatch among the blades; else the coastal lawns' layer round the same focus)
//     [--no-kerb-whole]          (every neighbourhood kerb car the scenery's box car; else the nearest drawn whole from the
//                                fleet's models as the app's KerbWholeCars draws the core's choice, from the cab, or with --eye
//                                chosen from the eye as if the cab stood there)
//     [--no-sun-shadow]          (no sun shadows; else the app's: a shadow map 45 m round the eye, the sun's maximumDistance)
//     [--sky-lit]                (lit as the app was before Dec 23: from the sky's own picture with a hemisphere light;
//                                else from the light picture, sky-light.mjs, at the game's own level, the bay reflecting the sky)
//     [--no-run-club]            (none of the Marina run club's truck, boards, towel and bottles; else each where it stands)
//     [--no-public-art]          (none of the public art beside the course; else each piece's model at the level its
//                                distance from the camera gives, as the app's PublicArtPieces shows them)
//     [--no-parked]              (none of the waterfront's kerb-parked fleet; else the core's parked cars within their reach,
//                                each in the model of its distance tier as the app's ParkedCars draws them, from the cab or the eye)
//     [--no-trail-riders]        (no cyclists on the Marina trail; else the drive's bikes where the core has them now, or with
//                                --eye the trail's riders ridden --trail-seconds=<s> (60 by default) for the camera as the
//                                game's review camera has them, each posed and skinned as the kit's CyclistPose and RealityKit do;
//                                --trail-match=<rider id>,<x>,<z>: ridden until that rider is there, as a shot of the game's page has it)
//   node visionos/tools/preview-scene.mjs [out.png] --race [--rivals=<0..7>] [--t=<seconds into the race>] [--look=..] [--chase]
//     [--watch=<rival id>]   (a camera standing beside that rival's car, to see its driver)
//     [--behind]             (with --watch: the camera behind that car instead, to see its lamps)
//     [--brake]              (the rivals' stop lamps at full, as when a car brakes or stands)
//   [--no-cable-cars]          (none of the Powell–Hyde line; else its track, decks, cars and people as the core has
//                                them now, drawn for the eye as the app's CableCarsView draws them)
import { createServer } from 'node:http';
import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { extname, join, normalize } from 'node:path';
import { createBridge, MODES } from '../core/bridge.mjs';
import { POSE_FIELDS, FRAME_FIELDS } from '../core/drive-core.mjs';
import { SLICE_FILE } from './export-slice.mjs';
import { groveFillPlace, groveRule, pickGroveTrees, pickNearTrees, nearTreeRule } from './near-trees.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const args = process.argv.slice(2);
const out = args.find((a) => !a.startsWith('--')) ?? '/tmp/fog-city-vision-preview.png';
const opt = (name, fallback) => Number(args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? fallback);
const chase = args.includes('--chase');
const watch = args.find((a) => a.startsWith('--watch='))?.split('=')[1] ?? null;

// Drive there with the assisted driver, so the pose is a real one from the core.
const sliceText = readFileSync(SLICE_FILE('embarcadero'), 'utf8');
const bridge = createBridge(sliceText);
const target = opt('s', 0);
let frame = bridge.frame();
let rivals = [], cells = [], arrows = null;
if (args.includes('--race')) {
  // the opening race from its grid, the game's test driver at the wheel for --t seconds
  const info = JSON.parse(bridge.startRace(opt('rivals', 3), 1));
  for (let i = 0; i < 60 * opt('t', 0); i++) frame = bridge.tick(MODES.driver, 1);
  const packed = bridge.rivals(1), n = POSE_FIELDS.length;
  // (each rival's lamps as the core has them: the stop lamps' target, their filament, the reversing lamps)
  const lamps = bridge.rivalLamps(), brake = args.includes('--brake');
  rivals = info.rivals.map((r, i) => ({ id: r.id, ...Object.fromEntries(POSE_FIELDS.map((k, j) => [k, packed[i * n + j]])),
    lamps: brake ? [1, 1, lamps[i * 3 + 2]] : [...lamps.slice(i * 3, i * 3 + 3)] }));
  cells = info.cells;
  // the waypoints: the gates over the course (the next one bright, the passed ones gone) and the turn's boards
  arrows = { ...info.arrows, next: frame[FRAME_FIELDS.indexOf('nextArrow')] };
} else {
  for (let i = 0; i < 60 * 400 && frame[21] < target; i++) frame = bridge.tick(MODES.assist, 14, 0, 0, 0);
}
const pose = Object.fromEntries(bridge.pose(1, 1 / 60).map((v, i) => [POSE_FIELDS[i], v]));
// the street trees the game draws in its near and close-up models from the eye (foliage.ts's pick, as
// near-trees.mjs and the app's NearTreePicker make it: from a standing start, nothing picked before)
let nearTrees = null;
{
  const file = join(root, 'visionos/FogCityVision/Resources/Scenery/embarcadero/scenery.json');
  const record = !args.includes('--no-near-trees') && existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).nearTrees : null;
  if (record && existsSync(join(root, 'visionos/FogCityVision/Resources/Scenery/embarcadero', record.file))) {
    const at = args.find((a) => a.startsWith('--eye='))?.slice(6).split(',').map(Number) ?? [pose.x, 0, pose.z];
    const trees = record.trees.map((r) => ({ id: r[0], x: r[2], z: r[4], hero: !!record.variants[r[1]]?.hero }));
    const picks = pickNearTrees(trees, at[0], at[2], new Map(), { ...nearTreeRule(), ...record.rule });
    const rows = record.trees.filter((r) => picks.has(r[0]) && record.variants[r[1]]);
    nearTrees = { file: record.file, looks: record.looks, variants: record.variants,
      picked: rows.map((r) => ({ id: r[0], variant: r[1], level: picks.get(r[0]), n: r.slice(2) })) };
    console.log('near trees: ' + rows.length + ' picked (' + rows.filter((r) => picks.get(r[0]) === 2).length + ' close up) at ' + at[0].toFixed(1) + ', ' + at[2].toFixed(1));
    // and Golden Gate Park's, as the groves bucket them from the eye (pickGroveTrees, the app's GrovePicker):
    // the full model within 34 m, the light one within 150 m, each with its fill within 90 m
    const groves = record.groves;
    if (groves && !args.includes('--no-groves')) {
      const rule = { ...groveRule(), ...groves.rule }, height = (r) => r[7] * (groves.heights[r[1]] ?? 0);
      const eyeY = at[1] || 1.25;
      const gp = pickGroveTrees(groves.trees.map((r) => ({ id: r[0], x: r[2], z: r[4], centre: r[3] + rule.foot + rule.centre * height(r), fill: !!record.variants[r[1]]?.fill })), at[0], eyeY, at[2], rule);
      let close = 0, fills = 0;
      for (const r of groves.trees) {
        const pick = gp.get(r[0]);
        if (!pick || !record.variants[r[1]]) continue;
        nearTrees.picked.push({ id: r[0], variant: r[1], level: pick.level === 0 ? 2 : 1, n: r.slice(2) });
        close += pick.level === 0 ? 1 : 0;
        if (!pick.fill) continue;
        const f = groveFillPlace({ x: r[2], y: r[3], z: r[4], yaw: r[5], scale: r.slice(6, 9) }, height(r), rule);
        nearTrees.picked.push({ id: r[0] + '#fill', variant: r[1], level: 'fill', n: [f.x, f.y, f.z, f.yaw, ...f.scale, ...r.slice(9)] });
        fills++;
      }
      console.log('near groves: ' + gp.size + ' picked (' + close + ' close up, ' + fills + ' with their fill) from the eye at height ' + eyeY.toFixed(2));
    }
  }
}
// the neighbourhood's kerb cars drawn whole near the cab, as the core chooses them for the app (KERB_WHOLE,
// 'kerbWhole' events: within the range, the cars at or ahead first, the nearest first): from the cab, or with
// --eye from the eye as if the cab stood there, its heading the camera's (--no-kerb-whole: every car its box)
// The waterfront's kerb-parked fleet the same way: the core's parked cars (parkedInfo) within their reach of the
// cab or the eye, each in the model of its tier by the ground distance (the core's parkedView, fleet-tiers.mjs
// fleetTier from nothing before), placed as the app's ParkedCars places them (--no-parked: none)
let kerbWhole = null, parkedDrawn = null;
{
  const file = join(root, 'visionos/FogCityVision/Resources/Scenery/embarcadero/scenery.json');
  const eyeAt = args.find((a) => a.startsWith('--eye='))?.slice(6).split(',').map(Number);
  const toAt = args.find((a) => a.startsWith('--to='))?.slice(5).split(',').map(Number);
  const from = eyeAt && toAt ? { x: eyeAt[0], z: eyeAt[2], heading: Math.atan2(toAt[0] - eyeAt[0], -(toAt[2] - eyeAt[2])) } : { x: pose.x, y: pose.y, z: pose.z, heading: pose.heading };
  const wantKerb = !args.includes('--no-kerb-whole') && existsSync(file), wantParked = !args.includes('--no-parked') && !args.includes('--race');
  const { createDriveCore } = wantKerb || wantParked ? await import('../core/drive-core.mjs') : {};
  const core = wantKerb || wantParked ? createDriveCore(sliceText) : null;
  const parked = wantParked ? core.parkedInfo() : null;
  if (parked) {
    const { fleetTier } = await import('../../waterfront/fleet-tiers.mjs');
    parkedDrawn = [];
    for (const c of parked.cars) {
      const d = Math.hypot(c.x - from.x, c.z - from.z);
      if (d > (c.drawM ?? parked.view.drawM)) continue;
      parkedDrawn.push({ ...c, tier: fleetTier(d, undefined) });
    }
    console.log('parked fleet: ' + parkedDrawn.length + ' of ' + parked.cars.length + ' cars drawn (' + [0, 1, 2].map((t) => parkedDrawn.filter((c) => c.tier === t).length).join(' / ') + ' by tier)');
  }
  if (wantKerb) {
    core.furnish(JSON.parse(readFileSync(file, 'utf8')));
    const info = core.kerbInfo();
    if (info) {
      const w = info.whole, fx = Math.sin(from.heading), fz = -Math.cos(from.heading);
      const zone = w.zones.find((o) => from.x >= o.box[0] && from.x <= o.box[2] && from.z >= o.box[1] && from.z <= o.box[3]) ?? null;
      const range = zone?.range ?? w.rangeM, max = zone?.max ?? w.max, close = [];
      info.cars.forEach((c, i) => {
        if (c.away || !w.models[c.type]) return;
        // (from the eye the straight distance on the ground: the eye stands above where the cab's chassis would)
        const d = Math.hypot(c.x - from.x, from.y == null ? 0 : c.y - from.y, c.z - from.z);
        if (d < range) close.push({ i, d, behind: (c.x - from.x) * fx + (c.z - from.z) * fz < -c.half });
      });
      close.sort((a, b) => a.behind - b.behind || a.d - b.d || a.i - b.i);
      kerbWhole = { fit: w.fit, cars: close.slice(0, max).map((o) => info.cars[o.i]) };
      console.log('kerb cars drawn whole: ' + kerbWhole.cars.length + ' of ' + close.length + ' within ' + range + ' m');
    }
  }
}
// the park's groups and their props where the drive has them now (the core's own park life, as the app
// draws it: ParkGroupMesh and ParkPropMesh; --no-park-life: none)
let park = null;
if (!args.includes('--no-park-life')) {
  let info = JSON.parse(bridge.parkLife()), poses = () => [...bridge.parkLifePoses()], props = () => [...bridge.parkPropPoses()];
  const eyeAt = args.find((a) => a.startsWith('--eye='))?.slice(6).split(',').map(Number);
  if (args.includes('--park-at-eye') && eyeAt) {
    // (the core's own park life on the slice's drawn ground, stepped from the camera's eye with the cab where the
    // drive left it, as the game's page steps its park from its camera: which groups wake, and the small props
    // past 240 m, go by the eye)
    const { createDriveCore } = await import('../core/drive-core.mjs');
    const { createParkLife, PARK_SHAPES, PARK_HAIR, PARK_PART, PARK_PROPS, PARK_PROP } = await import('../core/park-life.mjs');
    const { meshGroundHeight } = await import('../../src/sim/world.ts');
    const { DT } = await import('../../src/sim/contract.ts');
    const drive = createDriveCore(JSON.parse(sliceText));
    const life = createParkLife({ ground: (x, z) => meshGroundHeight(drive.world, x, z) });
    const eye = { x: eyeAt[0], y: eyeAt[1], z: eyeAt[2] };
    for (let i = 0; i < opt('park-seconds', 60) / DT; i++) life.step(DT, eye, { x: pose.x, z: pose.z, speed: 0 });
    info = { shapes: PARK_SHAPES, hair: PARK_HAIR, part: PARK_PART, props: PARK_PROPS, prop: PARK_PROP, ...life.info() };
    poses = () => [...life.packed()]; props = () => [...life.propsPacked()];
  }
  if (info?.groups?.length) {
    park = { info, poses: poses(), props: props() };
    console.log('park life: ' + info.groups.length + ' groups, ' + park.poses.length / info.part + ' parts, ' + park.props.length / info.prop + ' props');
  }
}
// Marina Green's kites where the drive has them now, or (with --eye) flown for the camera as the
// game's boulevard flies them (core/kites.mjs on the slice's road ground); --no-kites: none
let kites = null;
if (!args.includes('--no-kites')) {
  let pieces = [...bridge.kitePoses()];
  const eyeAt = args.find((a) => a.startsWith('--eye='))?.slice(6).split(',').map(Number);
  if (eyeAt) {
    const { createDriveCore } = await import('../core/drive-core.mjs');
    const { createKites } = await import('../core/kites.mjs');
    const { roadGround } = await import('../../waterfront/crossings/streets.mjs');
    const drive = createDriveCore(JSON.parse(sliceText));
    const flown = createKites({ ground: (x, z) => roadGround(drive.world, x, z) });
    flown.step(opt('kites-time', 47.3), { x: eyeAt[0], z: eyeAt[2] });
    pieces = [...flown.packed()];
  }
  if (pieces.length) { kites = { pieces }; console.log('kites: ' + pieces.length / 14 + ' pieces'); }
}
// The bay's boats where the drive has them now, or (with --bay-time=<s>) posed at that second of the bay's
// clock for the camera, as the game's water poses them with its ?bayTime pinned (core/boats.mjs); each in
// the game's shape (boats.fcm) and its wake under it (bay.fcm's shapes, picked as the kit's BoatWakes picks
// them: its kind's at its speed); --no-boats: neither
let boatRows = null;
if (!args.includes('--no-boats')) {
  let rows = [...bridge.boatPoses()];
  if (args.some((a) => a.startsWith('--bay-time='))) {
    const { createBoats } = await import('../core/boats.mjs');
    const at = args.find((a) => a.startsWith('--eye='))?.slice(6).split(',').map(Number) ?? [pose.x, pose.y + 1.25, pose.z];
    const posed = createBoats();
    posed.pose(opt('bay-time', 0), { x: at[0], y: at[1], z: at[2] }, { x: at[0], z: at[2] });
    rows = [...posed.packed()];
  }
  boatRows = rows;
}
// the grass blades the game's blade field keeps round the cab (with --eye: round the eye, the field's focus
// under the game's review camera, heading 0), the game's own field on the scene's tufts (tools/game-blades.mjs)
// and each blade stood as the game's vertex shader stands it at the clock's 0 (core/grass-blades.mjs, as the
// kit's GrassBladeMesh makes them: wound toward the eye, coloured from the scene's picture); --no-grass: none
let grass = null;
{
  const sceneDir = join(root, 'visionos/FogCityVision/Resources/Scene/embarcadero/');
  const view = args.includes('--no-grass') ? null : JSON.parse(readFileSync(sceneDir + 'scene.json', 'utf8')).grass;
  if (view && existsSync(sceneDir + view.tufts.file)) {
    const { readTurf, TUFT_STRIDE } = await import('./capture-turf-tufts.mjs');
    const { gameBladeField } = await import('./game-blades.mjs');
    const { tuftBlades } = await import('../core/grass-blades.mjs');
    const bin = readFileSync(sceneDir + view.tufts.file), leafAt = new Map();
    for (let i = 0; i < view.tufts.count; i++) leafAt.set(bin.readFloatLE(i * 28) + ',' + bin.readFloatLE(i * 28 + 8) + ',' + bin.readFloatLE(i * 28 + 12), bin[i * 28 + 27]);
    const eyeAt = args.find((a) => a.startsWith('--eye='))?.slice(6).split(',').map(Number);
    const focus = eyeAt ? { x: eyeAt[0], z: eyeAt[2], heading: 0 } : { x: pose.x, z: pose.z, heading: pose.heading };
    const eye = eyeAt ?? [pose.x, pose.y + 1.25, pose.z];
    const field = await gameBladeField(readTurf().rasters, view.lookLevel);
    let generated = -1;
    for (let k = 0; k < 1000; k++) { field.update(focus, 0, eye[1]); const g = field.field.info().generated; if (g === generated) break; generated = g; }
    const kept = field.frame(), n = kept.length / TUFT_STRIDE, { variations: V, rows: R, width: W } = view.picture;
    const origin = [Math.round(focus.x / 64) * 64, 0, Math.round(focus.z / 64) * 64];
    const positions = [], normals = [], uvs = [], indices = [];
    const r5 = (v) => Math.round(v * 1e5) / 1e5;
    for (let i = 0; i < n; i++) {
      const tuft = kept.subarray(i * TUFT_STRIDE, (i + 1) * TUFT_STRIDE), leaf = leafAt.get(tuft[0] + ',' + tuft[2] + ',' + tuft[6]) ?? 0;
      tuftBlades(tuft, view.blades, { focus, seconds: 0, eye, keep: [view.spec.near, view.spec.power, view.spec.radius] }).forEach((b, k) => {
        if (b.height < 0.002) return;
        const first = positions.length / 3, u = (leaf * V + Math.min(V - 1, Math.floor(b.variation * V)) + 0.5) / W;
        for (let c = 0; c < b.t.length; c++) {
          positions.push(r5(b.positions[c * 3] - origin[0]), r5(b.positions[c * 3 + 1]), r5(b.positions[c * 3 + 2] - origin[2]));
          normals.push(...b.normal.map(r5)); uvs.push(r5(u), r5(1 - (0.5 + b.t[c] * (R - 1)) / R));
        }
        const tri = view.blades[k].triangles;
        for (let t = 0; t + 2 < tri.length; t += 3) indices.push(first + tri[t], first + (b.front ? tri[t + 1] : tri[t + 2]), first + (b.front ? tri[t + 2] : tri[t + 1]));
      });
    }
    grass = { origin, positions, normals, uvs, indices };
    console.log('grass: ' + n + ' tufts kept round ' + focus.x.toFixed(1) + ', ' + focus.z.toFixed(1) + ', ' + positions.length / 3 + ' corners, ' + indices.length / 3 + ' triangles');
  }
}
// the coastal lawns' darker thatch among those blades round the same focus (core/thatch-shade.mjs on the
// scene's thatch.bin, as the kit's ThatchShade lays it: drawn after the lawn); --no-thatch: none
let thatch = null;
{
  const sceneDir = join(root, 'visionos/FogCityVision/Resources/Scene/embarcadero/');
  const view = args.includes('--no-thatch') ? null : JSON.parse(readFileSync(sceneDir + 'scene.json', 'utf8')).thatch;
  if (view && existsSync(sceneDir + view.data.file)) {
    const { decodeThatch } = await import('./thatch-scene.mjs');
    const { thatchMesh } = await import('../core/thatch-shade.mjs');
    const eyeAt = args.find((a) => a.startsWith('--eye='))?.slice(6).split(',').map(Number);
    const fx = eyeAt ? eyeAt[0] : pose.x, fz = eyeAt ? eyeAt[2] : pose.z;
    const origin = [Math.round(fx / 64) * 64, 0, Math.round(fz / 64) * 64];
    const parts = decodeThatch(view, readFileSync(sceneDir + view.data.file)).map((site) => ({ material: site.material, ...thatchMesh(site, fx, fz, { radius: view.radius, origin }) })).filter((p) => p.indices.length);
    thatch = { origin, parts };
    console.log('thatch: ' + parts.map((p) => p.indices.length / 3 + ' triangles on ' + view.sites.find((s) => s.material === p.material).id).join(', ') + ' round ' + fx.toFixed(1) + ', ' + fz.toFixed(1));
  }
}
// the Marina trail's riders on their bikes (core/trail-life.mjs on the scene's record): where the drive has
// them now, or with --eye ridden for the camera from the start for --trail-seconds, as the game's page rides
// them for its review camera; each bike's parts placed and its rider posed from the scene's pedalling keys
// and skinned (tools/cyclist-pose.mjs, as TrailRiders.swift and RealityKit's skinning do); --no-trail-riders: none
// (and the trail's two kite fliers' kites and lines, swung on the same clock, drawn as the Green's kites)
let trailBikes = null, trailKites = null;
{
  const sceneDir = join(root, 'visionos/FogCityVision/Resources/Scene/embarcadero/');
  const view = args.includes('--no-trail-riders') ? null : JSON.parse(readFileSync(sceneDir + 'scene.json', 'utf8')).trailLife;
  if (view && existsSync(sceneDir + view.core)) {
    const { createTrailLife, TRAIL_ROW } = await import('../core/trail-life.mjs');
    const { pedalLocals, jointPlaces, bikeParts, multiply, compose } = await import('./cyclist-pose.mjs');
    const { readSkin } = await import('./fcskin.mjs');
    const { DT } = await import('../../src/sim/contract.ts');
    const eyeAt = args.find((a) => a.startsWith('--eye='))?.slice(6).split(',').map(Number);
    let packed = [];
    if (eyeAt) {
      const { createDriveCore } = await import('../core/drive-core.mjs');
      const { roadGround } = await import('../../waterfront/crossings/streets.mjs');
      const world = createDriveCore(JSON.parse(sliceText)).world;
      const life = createTrailLife(JSON.parse(readFileSync(sceneDir + view.core, 'utf8')), { ground: (x, z) => roadGround(world, x, z) });
      const eye = { x: eyeAt[0], z: eyeAt[2] };
      // (--trail-match=<rider>,<x>,<z>: ridden on until that rider first comes to that place, to stand beside a
      // shot of the game's own page, whose clock since its load is its own)
      const match = args.find((a) => a.startsWith('--trail-match='))?.slice(14).split(',').map(Number);
      const seconds = match ? 3000 : opt('trail-seconds', 60);
      for (let i = 0; i < seconds / DT; i++) {
        life.step(DT, { x: eye.x, z: eye.z, heading: 0, speed: 0 }, eye, []);
        const r = match && life.riders.find((q) => q.id === match[0]);
        if (r && Math.hypot(r.x - match[1], r.z - match[2]) < 0.1) { console.log('trail rider ' + r.id + ' there after ' + (i * DT).toFixed(1) + ' s'); break; }
      }
      packed = [...life.packed()];
      trailKites = [...life.kitesPacked()];
    } else {
      bridge.trailLife(readFileSync(sceneDir + view.core, 'utf8'));
      packed = [...bridge.trailBikes()];
      trailKites = [...bridge.trailKites()];
    }
    console.log('trail kites: ' + trailKites.length / 14 + ' pieces');
    const pedal = JSON.parse(readFileSync(sceneDir + view.pedal, 'utf8'));
    const skins = view.bodies.map((b) => readSkin(readFileSync(sceneDir + b.skin)));
    const turnX = (a) => compose({ t: [0, 0, 0], r: [Math.sin(a / 2), 0, 0, Math.cos(a / 2)], s: [1, 1, 1] });
    const at = (t) => compose({ t, r: [0, 0, 0, 1], s: [1, 1, 1] });
    const r5 = (v) => Math.round(v * 1e5) / 1e5;
    trailBikes = [];
    for (let i = 0; i < packed.length; i += TRAIL_ROW) {
      const [place, rider, x, y, z, heading, phase, roll] = packed.slice(i, i + TRAIL_ROW), n = place % view.bodies.length;
      // (view.js: the bike at its rider's foot, turned by -heading about up)
      const bike = compose({ t: [x, y, z], r: [0, Math.sin(-heading / 2), 0, Math.cos(-heading / 2)], s: [1, 1, 1] });
      const skin = skins[n], keys = pedal.bodies[n];
      const places = jointPlaces(skin.header.joints, pedalLocals(keys, skin.header.joints, phase));
      const parts = bikeParts(view.parts, phase, roll, places[keys.head.joint], keys.head.point);
      const nodes = [
        [view.shadow, bike], [view.frames[place % view.frames.length], bike],
        ...parts.wheels.map((w) => [view.wheel, multiply(bike, multiply(at(w.t), turnX(w.turn)))]),
        [view.cranks, multiply(bike, multiply(at(parts.cranks.t), turnX(parts.cranks.turn)))],
        ...parts.pedals.map((p) => [view.pedalNode, multiply(bike, at(p))]),
        [view.helmets[place % view.helmets.length], multiply(bike, at(parts.helmet))],
      ];
      // (the body skinned in the bike's frame, then placed: each vertex by its joints' places x inverse binds, weighted)
      const skinning = places.map((m, j) => multiply(bike, multiply(m, skin.header.joints[j].inverseBind)));
      const body = skin.parts.map((part) => {
        const positions = [], normals = [];
        for (let v = 0; v < part.vertexCount; v++) {
          const m = new Array(16).fill(0);
          for (let q = 0; q < 4; q++) { const w = part.weights[v * 4 + q]; if (w) skinning[part.joints[v * 4 + q]].forEach((e, k) => { m[k] += w * e; }); }
          const [px, py, pz] = [part.positions[v * 3], part.positions[v * 3 + 1], part.positions[v * 3 + 2]];
          const [nx, ny, nz] = [part.normals[v * 3], part.normals[v * 3 + 1], part.normals[v * 3 + 2]];
          positions.push(r5(m[0] * px + m[4] * py + m[8] * pz + m[12]), r5(m[1] * px + m[5] * py + m[9] * pz + m[13]), r5(m[2] * px + m[6] * py + m[10] * pz + m[14]));
          const a = m[0] * nx + m[4] * ny + m[8] * nz, b = m[1] * nx + m[5] * ny + m[9] * nz, c = m[2] * nx + m[6] * ny + m[10] * nz, l = Math.hypot(a, b, c) || 1;
          normals.push(r5(a / l), r5(b / l), r5(c / l));
        }
        return { positions, normals };
      });
      trailBikes.push({ place, rider, file: view.bodies[n].file, nodes, body });
    }
    console.log('trail riders: ' + trailBikes.length + ' bikes drawn' + (trailBikes.length ? ' (' + trailBikes.map((b) => 'rider ' + b.rider + ' on bike ' + b.place).join(', ') + ')' : ''));
  }
}
// the F line's streetcars where the core has them now (--tram=<0|1>: a camera beside that car's right side)
const trams = JSON.parse(bridge.streetcars());
const tramPacked = bridge.streetcarPoses();
const streetcars = trams ? trams.cars.map((id, i) => ({ id, ...Object.fromEntries(trams.fields.map((k, j) => [k, tramPacked[i * trams.fields.length + j]])) })) : [];
const tram = args.find((a) => a.startsWith('--tram='))?.split('=')[1] ?? null;
// the Powell–Hyde cable cars where the core has them now, as the app's CableCarsView draws them for an
// eye at (x, z) (the cab's, or --eye's): nothing while the eye is viewM or more from the line's slot;
// else the track, the decks turned as the core has them, each car near (with the board of its leg)
// within nearM or far within viewM, a car's riders while it is within peopleM (its gripman and
// conductor off while it is pushed round), each crew member and each one in line while their anchor
// is (--no-cable-cars: none)
const cableInfo = args.includes('--no-cable-cars') ? null : JSON.parse(bridge.cableCars());
let cableDrawn = null;
if (cableInfo) {
  const eyeAt = args.find((a) => a.startsWith('--eye='))?.slice(6).split(',').map(Number) ?? null;
  const ex = eyeAt ? eyeAt[0] : frame[FRAME_FIELDS.indexOf('x')], ez = eyeAt ? eyeAt[2] : frame[FRAME_FIELDS.indexOf('z')];
  const rows = (list, width) => Array.from({ length: Math.floor(list.length / width) }, (_, i) => Array.from(list.slice(i * width, i * width + width)));
  const v = cableInfo.view;
  let best = Infinity;
  for (let i = 0; i < v.track.length; i += 2) best = Math.min(best, (v.track[i] - ex) ** 2 + (v.track[i + 1] - ez) ** 2);
  if (Math.sqrt(best) < v.viewM) {
    const packedCars = bridge.cableCarPoses(), crew = Array.from(bridge.cableCarCrew());
    const cars = rows(packedCars, cableInfo.fields.length).map((r) => Object.fromEntries(cableInfo.fields.map((k, j) => [k, r[j]])));
    const d = (x, z) => Math.hypot(x - ex, z - ez);
    const people = [];
    cars.forEach((c, i) => {
      if (d(c.x, c.z) > v.peopleM) return;
      for (const [kind, x, y, z, yaw, clothes, skin, crewman] of rows(cableInfo.riders.cars[i], cableInfo.riders.fields.length)) {
        if (c.pushing && crewman) continue;
        people.push({ car: i, kind, x, y, z, yaw, pitch: 0, clothes, skin });
      }
    });
    for (const [clothes, skin, x, y, z, yaw, pitch, ax, az] of rows(crew.slice(cableInfo.tables.length), cableInfo.crew.fields.length)) {
      if (d(ax, az) <= v.peopleM) people.push({ car: -1, kind: 0, x, y, z, yaw, pitch, clothes, skin });
    }
    for (const [x, y, z, yaw, clothes, skin] of rows(cableInfo.queues.rows, cableInfo.queues.fields.length)) {
      if (d(x, z) <= v.peopleM) people.push({ car: -1, kind: 0, x, y, z, yaw, pitch: 0, clothes, skin });
    }
    cableDrawn = {
      decks: crew.slice(0, cableInfo.tables.length),
      cars: cars.map((c) => ({ ...c, level: d(c.x, c.z) < v.nearM ? 'near' : d(c.x, c.z) < v.viewM ? 'far' : null })),
      people,
    };
    console.log(`cable cars: ${cars.filter((c) => d(c.x, c.z) < v.viewM).length} in view (nearest ${Math.min(...cars.map((c) => d(c.x, c.z))).toFixed(0)} m), ${people.length} people drawn`);
  } else console.log(`cable cars: the eye is ${Math.sqrt(best).toFixed(0)} m from the line, none drawn`);
}

const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.fcm': 'application/octet-stream' };
const page = `<!doctype html><html><body style="margin:0;background:#000">
<script type="importmap">{"imports":{"three":"/node_modules/three/build/three.module.js"}}</script>
<script type="module">
import * as T from 'three';
const nearTrees = ${JSON.stringify(nearTrees)};
const park = ${JSON.stringify(park)};
const kites = ${JSON.stringify(kites)};
const boatRows = ${JSON.stringify(boatRows)};
const grass = ${JSON.stringify(grass)};
const thatch = ${JSON.stringify(thatch)};
const trailBikes = ${JSON.stringify(trailBikes)};
const kerbWhole = ${JSON.stringify(kerbWhole)}, parkedDrawn = ${JSON.stringify(parkedDrawn)};
const trailKites = ${JSON.stringify(trailKites)};
const streetcars = ${JSON.stringify(streetcars)}, trams = ${JSON.stringify(trams)}, tram = ${JSON.stringify(tram)};
const cableDrawn = ${JSON.stringify(cableDrawn)};
const pose = ${JSON.stringify(pose)}, look = ${opt('look', 0)} * Math.PI / 180, chase = ${chase}, rivals = ${JSON.stringify(rivals)}, cells = ${JSON.stringify(cells)}, arrows = ${JSON.stringify(arrows)}, watch = ${JSON.stringify(watch)};
const dir = '/visionos/FogCityVision/Resources/Scene/embarcadero/';
const scene = JSON.parse(await (await fetch(dir + 'scene.json')).text());
const renderer = new T.WebGLRenderer({ antialias: true });
renderer.setSize(1280, 800); renderer.toneMapping = T.ACESFilmicToneMapping; renderer.outputColorSpace = T.SRGBColorSpace;
document.body.appendChild(renderer.domElement);
const world = new T.Scene();
// (the sky picture's u is 0.5 + compass azimuth / 2 pi, as the app's dome reads it, SceneAssembly.skyDome;
// three's equirectangular lookup puts u = 0.5 at +x, east, so the picture is rolled a quarter to match)
async function compassPicture(path) {
  const image = await new T.ImageLoader().loadAsync('/' + path);
  const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height });
  canvas.getContext('2d').drawImage(image, -image.width / 4, 0);
  canvas.getContext('2d').drawImage(image, image.width * 3 / 4, 0);
  const tex = new T.CanvasTexture(canvas);
  tex.mapping = T.EquirectangularReflectionMapping; tex.colorSpace = T.SRGBColorSpace;
  return tex;
}
const skyTex = await compassPicture(scene.atmosphere.sky.image);
world.background = skyTex;
// The light beside the sun: the app's light picture (sky-light.mjs), the game's hemisphere light and
// street reflection map, at 1 / its scale so the page is lit as the game is, with the look's sun
// (--sky-lit: as the app lit from the sky's own picture before Dec 23, with a hemisphere light)
const skyLit = ${args.includes('--sky-lit')};
const sun = new T.DirectionalLight(scene.atmosphere.sun.color, scene.atmosphere.sun.intensity * (skyLit ? 0.6 : scene.atmosphere.light.sunLook));
if (skyLit) {
  world.environment = skyTex; world.environmentIntensity = scene.atmosphere.envIntensity;
  world.add(new T.HemisphereLight(scene.atmosphere.hemi.sky, scene.atmosphere.hemi.ground, scene.atmosphere.hemi.intensity * 0.5));
} else {
  world.environment = await compassPicture(scene.atmosphere.light.image);
  world.environmentIntensity = 1 / scene.atmosphere.light.scale;
}
const az = scene.atmosphere.sun.azimuth * Math.PI / 180, el = scene.atmosphere.sun.elevation * Math.PI / 180;
sun.position.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).multiplyScalar(1000);
world.add(sun);
const drawM = ${opt('draw', 0)}, cullAt = ${JSON.stringify(args.find((a) => a.startsWith('--eye='))?.slice(6).split(',').map(Number) ?? null)};
async function loadFCM(name, add = true) {
  const buf = await (await fetch(dir + name)).arrayBuffer();
  const dv = new DataView(buf), len = dv.getUint32(4, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, len))), body = 8 + len;
  const textures = await Promise.all(head.images.map(async (im) => {
    const bmp = await createImageBitmap(new Blob([new Uint8Array(buf, body + im.offset, im.length)], { type: im.mime }), { imageOrientation: 'flipY' });
    const t = new T.Texture(bmp); t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = 8; t.needsUpdate = true; return t;
  }));
  const tex = (i, srgb, nearest, clamp) => {
    if (i == null) return null;
    const t = textures[i].clone(); t.colorSpace = srgb ? T.SRGBColorSpace : T.NoColorSpace;
    if (clamp) t.wrapS = t.wrapT = T.ClampToEdgeWrapping;
    if (nearest) { t.magFilter = t.minFilter = T.NearestFilter; t.generateMipmaps = false; t.anisotropy = 1; }
    t.needsUpdate = true; return t;
  };
  // (an opacity picture with mip levels of its own, the worn paint's far fade: those levels as three's
  // mipmaps, read by the larger of a pixel's two spans as the app reads them)
  const alphaTex = (m) => {
    const t = tex(m.opacityTex, false, false, m.wrap === 'clamp');
    // (a 'linear' picture is read without mips, as the app's sampler reads it: the thatch's ramp)
    if (t && m.filter === 'linear') { t.minFilter = T.LinearFilter; t.generateMipmaps = false; t.anisotropy = 1; t.needsUpdate = true; }
    if (!t || !m.opacityMips?.length || ${args.includes('--no-far-fade')}) return t;
    t.mipmaps = [textures[m.opacityTex].image, ...m.opacityMips.map((i) => textures[i].image)];
    t.generateMipmaps = false; t.minFilter = T.LinearMipmapLinearFilter; t.anisotropy = m.anisotropy ?? 1; t.needsUpdate = true;
    return t;
  };
  // (a colour picture with mip levels of its own, the far asphalt's darkening: those levels as three's
  // mipmaps, read with the road's anisotropy as the app reads them)
  const colourTex = (m) => {
    const t = tex(m.baseTex, true, m.filter === 'nearest', m.wrap === 'clamp');
    // (a 'linear' picture is read without mips, as the app's sampler reads it: the grass's colours)
    if (t && m.filter === 'linear') { t.minFilter = T.LinearFilter; t.generateMipmaps = false; t.anisotropy = 1; t.needsUpdate = true; }
    if (!t || !m.baseMips?.length || ${args.includes('--no-road-air')}) return t;
    t.mipmaps = [textures[m.baseTex].image, ...m.baseMips.map((i) => textures[i].image)];
    t.generateMipmaps = false; t.minFilter = T.LinearMipmapLinearFilter; t.anisotropy = 8; t.needsUpdate = true;
    return t;
  };
  // (an unlit material is three's MeshBasicMaterial, as the game's own waypoints and banner are)
  const mats = head.materials.map((m) => Object.assign(m.unlit ? new T.MeshBasicMaterial({
    color: new T.Color().setRGB(m.base[0], m.base[1], m.base[2], T.LinearSRGBColorSpace), opacity: m.base[3] ?? 1, map: tex(m.baseTex, true),
    transparent: m.alpha === 'blend', depthWrite: m.alpha !== 'blend', side: m.doubleSided ? T.DoubleSide : T.FrontSide, toneMapped: false, fog: false,
  }) : new (m.specular != null ? T.MeshPhysicalMaterial : T.MeshStandardMaterial)({
    color: new T.Color().setRGB(m.base[0], m.base[1], m.base[2], T.LinearSRGBColorSpace), opacity: m.base[3] ?? 1,
    transparent: m.alpha === 'blend', alphaTest: m.alpha === 'mask' ? m.cutoff : 0, depthWrite: m.depthWrite !== false,
    map: colourTex(m), roughness: m.roughness, metalness: m.metallic,
    roughnessMap: tex(m.roughnessTex ?? m.mrTex, false), metalnessMap: tex(m.mrTex, false), normalMap: tex(m.normalTex, false), aoMap: tex(m.occlusionTex, false), alphaMap: alphaTex(m),
    emissive: new T.Color().setRGB(...(m.emissive ?? [0, 0, 0]), T.LinearSRGBColorSpace), emissiveMap: tex(m.emissiveTex, true, m.filter === 'nearest'),
    side: m.doubleSided ? T.DoubleSide : T.FrontSide,
    // (a material's specular level, as the app's PBR specular: the grass has none, as the game's blades
    // shader zeroes it; RealityKit's, as Unreal's, sets F0 = 0.08 x specular with the reflection still
    // whole at a grazing view, where three's specularIntensity scales both: so three's ior for that F0,
    // the bay's 0.02 water's own 1.33)
    ...(m.specular != null && !m.unlit ? (m.specular > 0
      ? { specularIntensity: 1, ior: (1 + Math.sqrt(0.08 * m.specular)) / (1 - Math.sqrt(0.08 * m.specular)) }
      : { specularIntensity: 0 }) : {}),
    // (the boats' wakes lie 2 cm over the water hundreds of metres off: the device's depth (reverse, float)
    // keeps them apart there, this page's 24-bit depth does not, so they are pushed toward the eye)
    ...(m.wake ? { polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -16 } : {}),
  }), { name: m.name ?? "" }));
  // (--draw=<m> with --eye: only the scenery chunks whose square is within that of the eye, as the
  // app's SceneryCulling draws them; the pack along the course and the park ride is too big to make whole)
  const skip = new Array(head.nodes.length).fill(false);
  if (drawM > 0 && cullAt) head.nodes.forEach((n, i) => {
    const m = /^scenery:(-?\\d+)_(-?\\d+)$/.exec(n.name), c = 150;
    if (n.parent >= 0) skip[i] = skip[n.parent];
    else if (m) skip[i] = Math.hypot(Math.max(Math.abs(cullAt[0] - (+m[1] + 0.5) * c) - c / 2, 0), Math.max(Math.abs(cullAt[2] - (+m[2] + 0.5) * c) - c / 2, 0)) >= drawM;
  });
  const objects = head.nodes.map((n, i) => {
    const g = new T.Group(); g.name = n.name; g.matrixAutoUpdate = false; g.matrix.fromArray(n.matrix);
    if (skip[i]) return g;
    for (const p of n.parts) {
      const geo = new T.BufferGeometry();
      geo.setAttribute('position', new T.BufferAttribute(new Float32Array(buf, body + p.positions, p.vertexCount * 3), 3));
      geo.setAttribute('normal', new T.BufferAttribute(new Float32Array(buf, body + p.normals, p.vertexCount * 3), 3));
      if (p.uvs != null) geo.setAttribute('uv', new T.BufferAttribute(new Float32Array(buf, body + p.uvs, p.vertexCount * 2), 2));
      geo.setIndex(new T.BufferAttribute(new Uint32Array(buf, body + p.indices, p.indexCount), 1));
      g.add(new T.Mesh(geo, mats[p.material]));
    }
    return g;
  });
  if (add) head.nodes.forEach((n, i) => (n.parent >= 0 ? objects[n.parent] : world).add(objects[i]));
  objects.materials = mats; objects.head = head; objects.buf = buf; objects.body = body;
  return objects;
}
await loadFCM(scene.city.file);
// (the side streets' kerbs, every chunk the stream can put up)
if (scene.sideCurbs && (await fetch(dir + scene.sideCurbs.file, { method: 'HEAD' })).ok) await loadFCM(scene.sideCurbs.file);
// (the asphalt's saw-cut patches along the course and the park ride, every square of them)
if (scene.roadPatches && (await fetch(dir + scene.roadPatches.file, { method: 'HEAD' })).ok) await loadFCM(scene.roadPatches.file);
const sceneryDir = '/visionos/FogCityVision/Resources/Scenery/embarcadero/';
const sceneryNodes = (await fetch(sceneryDir + 'scenery.json')).ok ? await loadFCM('../../Scenery/embarcadero/scenery.fcm') : null;
// (the near and close-up trees as the app's NearTreesView draws them: each picked tree's level of its
// variant where the game stands it, each triangle in the material of its look's colour nearest the
// triangle's colour times the tree's tint, NearTreeMesh; and their far cards left out of the trees nodes
// as TreeRows.indices leaves them, triangles of no size)
if (nearTrees && sceneryNodes) {
  const drawn = new Set(nearTrees.picked.map((t) => t.id));
  let hidden = 0;
  sceneryNodes.head.nodes.forEach((n, i) => {
    if (!/^scenery:.*:trees$/.test(n.name) || !sceneryNodes[i].children.length) return;
    for (const held of n.extras?.props ?? []) {
      if (!drawn.has(held.id)) continue;
      hidden++;
      for (const [part, first, count] of held.ranges) {
        const index = sceneryNodes[i].children[part].geometry.index;
        for (let t = first; t + 2 < first + count; t += 3) { index.array[t + 1] = index.array[t]; index.array[t + 2] = index.array[t]; }
        index.needsUpdate = true;
      }
    }
  });
  const levels = await loadFCM('../../Scenery/embarcadero/' + nearTrees.file, false);
  const { head, buf, body } = levels, mats = levels.materials;
  let triangles = 0;
  for (const tree of nearTrees.picked) {
    const level = nearTrees.variants[tree.variant][tree.level === 'fill' ? 'fill' : tree.level === 2 ? 'hero' : 'near'];
    const node = head.nodes[level.node], [x, y, z, yaw, lx, ly, lz, bx, by, bz, tintR, tintG, tintB] = tree.n;
    // (a grove tree's bark is drawn untinted: the level's \`plain\` parts, NearTreeShape.Part.tinted)
    const plain = new Set(level.plain ?? []);
    node.parts.forEach((p, k) => {
      const [tr, tg, tb] = plain.has(k) ? [1, 1, 1] : [tintR, tintG, tintB];
      const look = nearTrees.looks[level.looks[k]], palette = look.colours;
      const corners = new Float32Array(buf, body + p.colors, p.vertexCount * 3), indices = new Uint32Array(buf, body + p.indices, p.indexCount);
      const bucket = new Map();
      for (let t = 0; t < p.indexCount; t += 3) {
        const c = indices[t] * 3, r = corners[c] * tr, g = corners[c + 1] * tg, b = corners[c + 2] * tb;
        let best = 0, least = Infinity;
        palette.forEach((e, j) => { const d = (e[0] - r) ** 2 + (e[1] - g) ** 2 + (e[2] - b) ** 2; if (d < least) { least = d; best = j; } });
        const m = look.materials[best];
        if (!bucket.has(m)) bucket.set(m, []);
        bucket.get(m).push(indices[t], indices[t + 1], indices[t + 2]);
      }
      const source = levels[level.node].children[k].geometry, geo = new T.BufferGeometry();
      for (const a of ['position', 'normal', 'uv']) if (source.attributes[a]) geo.setAttribute(a, source.attributes[a]);
      const order = [...bucket.keys()].sort((a, b) => a - b), all = [];
      order.forEach((m, j) => { geo.addGroup(all.length, bucket.get(m).length, j); all.push(...bucket.get(m)); });
      geo.setIndex(all); triangles += all.length / 3;
      const mesh = new T.Mesh(geo, order.map((m) => mats[m]));
      // (bark and leaves stand on one foot and turn alike; the bark has its own scale: NearTreesRecord.Tree.matrix)
      const [sx, sy, sz] = k === 0 && node.parts.length === 2 ? [bx, by, bz] : [lx, ly, lz], c = Math.cos(yaw), s = Math.sin(yaw);
      mesh.matrixAutoUpdate = false; mesh.matrix.fromArray([c * sx, 0, -s * sx, 0, 0, sy, 0, 0, s * sz, 0, c * sz, 0, x, y, z, 1]);
      world.add(mesh);
    });
  }
  console.log('near trees drawn: ' + nearTrees.picked.length + ' trees, ' + triangles + ' triangles; ' + hidden + ' far cards left out of the trees nodes');
}
// (a fleet car drawn whole, as the app's WholeCarModel: the file's root nodes once a file, its parts named by
// \`paint\` (in the file's order, as WholeCarModel.load counts them) in the car's linear paint over their own
// colour, set as the chassis lies, scaled in plan by \`fit\` and lifted by the model's low point)
const wholeBodies = {};
async function wholeCar(file, paintParts, c, paint, fit, low) {
  if (!wholeBodies[file]) {
    const o = await loadFCM(file, false);
    o.head.nodes.forEach((n, i) => { if (n.parent >= 0) o[n.parent].add(o[i]); });
    wholeBodies[file] = o;
  }
  const src = wholeBodies[file], parts = new Set(paintParts ?? []), g = new T.Group();
  g.matrixAutoUpdate = false;
  g.matrix.compose(new T.Vector3(c.x, c.y, c.z), new T.Quaternion().setFromEuler(new T.Euler(c.pitch, -c.heading, -c.roll, 'YXZ')), new T.Vector3(1, 1, 1))
    .multiply(new T.Matrix4().makeScale(fit, 1, fit)).multiply(new T.Matrix4().makeTranslation(0, -low, 0));
  let part = 0, triangles = 0;
  src.head.nodes.forEach((n, i) => {
    if (n.parent !== -1) return;
    const o = src[i].clone(true);
    o.traverse((x) => {
      if (!x.isMesh) return;
      if (parts.has(part++) && paint) {
        const own = x.material; x.material = own.clone();
        x.material.color.setRGB(own.color.r * paint[0], own.color.g * paint[1], own.color.b * paint[2], T.LinearSRGBColorSpace);
      }
      triangles += x.geometry.index.count / 3;
    });
    g.add(o);
  });
  world.add(g);
  return triangles;
}
// (the kerb cars drawn whole, as the app's KerbWholeCars: each car's box left out of its kerb node, and the
// fleet's model of its body in its place, DrivePose.wholeCarMatrix: as the chassis lies, scaled in plan to
// its parking space within the fit, lifted by the model's low point; its paint parts in the car's paint)
if (kerbWhole && sceneryNodes && scene.kerb) {
  const ids = new Set(kerbWhole.cars.map((c) => c.id));
  let hidden = 0, triangles = 0;
  sceneryNodes.head.nodes.forEach((n, i) => {
    if (!/^scenery:.*:kerb(-course)?$/.test(n.name) || !sceneryNodes[i].children.length) return;
    for (const held of n.extras?.props ?? []) {
      if (!ids.has(held.id)) continue;
      hidden++;
      for (const [part, first, count] of held.ranges) {
        const index = sceneryNodes[i].children[part].geometry.index;
        for (let t = first; t + 2 < first + count; t += 3) { index.array[t + 1] = index.array[t]; index.array[t + 2] = index.array[t]; }
        index.needsUpdate = true;
      }
    }
  });
  for (const c of kerbWhole.cars) {
    const m = scene.kerb.models[c.type];
    if (!m) continue;
    const fit = Math.min(kerbWhole.fit[1], Math.max(kerbWhole.fit[0], 2 * c.half / m.length));
    triangles += await wholeCar(m.file, m.paint, c, c.paint, fit, m.low ?? 0);
  }
  console.log('kerb cars whole: ' + kerbWhole.cars.length + ' drawn from the fleet, ' + triangles + ' triangles; ' + hidden + ' boxes left out of the kerb nodes');
}
// (the waterfront's parked fleet, as the app's ParkedCars: each car's model of its tier, SceneManifest.Parked.Model.drawn(at:),
// as the chassis lies, its paint parts in the car's tint over their own colour, ParkedPaint.tint)
if (parkedDrawn && scene.parked) {
  let triangles = 0;
  for (const c of parkedDrawn) {
    const m = scene.parked.models[c.model];
    if (!m) continue;
    const tier = c.tier >= 2 ? m.far : c.tier <= 0 ? (m.near ?? m.mid) : m.mid;
    const t = new T.Color(c.tint);
    triangles += await wholeCar(tier.file, tier.paint, c, [t.r, t.g, t.b], 1, 0);
  }
  console.log('parked fleet: ' + parkedDrawn.length + ' cars, ' + triangles + ' triangles');
}
const landmarkGroups = {};
for (const l of scene.landmarks) { const [o] = await loadFCM(l.file); const g = new T.Group(); g.matrixAutoUpdate = false; g.matrix.fromArray(l.matrix); world.add(g); g.add(o); landmarkGroups[l.id] = g; }
const cabRoots = await loadFCM(scene.cab.file);
const chassis = new T.Group(), body = new T.Group(); world.add(chassis); chassis.add(body);
for (const o of cabRoots) if (o.parent === world) body.add(o);
chassis.position.set(pose.x, pose.y, pose.z); chassis.rotation.set(pose.pitch, -pose.heading, -pose.roll, 'YXZ');
body.position.y = pose.springOffset; body.rotation.set(pose.springPitch, 0, pose.springRoll);
// the race's other cars, placed as the cab is (the web game's placeVehicle)
const rivalChassis = {};
for (const r of rivals) {
  const entry = scene.race.rivals.find((x) => x.id === r.id);
  // (the camera here is near the grid: a driver seated by distance is drawn, as within 30 m)
  const roots = [...await loadFCM(entry.file), ...(entry.driver ? await loadFCM(entry.driver.file) : [])];
  const ch = new T.Group(), bd = new T.Group(); world.add(ch); ch.add(bd); rivalChassis[r.id] = ch;
  for (const o of roots) if (o.parent === world) bd.add(o);
  ch.position.set(r.x, r.y, r.z); ch.rotation.set(r.pitch, -r.heading, -r.roll, 'YXZ');
  bd.position.y = r.springOffset; bd.rotation.set(r.springPitch, 0, r.springRoll);
  // (a cab's lenses glowing as the app lights them: the full glow times the lamp's level, an LED bank by its target)
  for (const lens of entry.lamps?.lenses ?? []) {
    const node = roots.find((o) => o.name === lens.node), mesh = node?.children[lens.part];
    if (!mesh) continue;
    const level = lens.lamp === 'brake' ? (entry.lamps.led ? r.lamps[0] : r.lamps[1]) : r.lamps[2];
    mesh.material = mesh.material.clone();
    mesh.material.emissive.set(lens.colour);
    mesh.material.emissiveIntensity = lens.full * level;
  }
}
// the race's NOS bottles over the road and the gate at its line
if (cells.length && scene.race?.cell) {
  const view = scene.race.cell, bottles = Object.fromEntries((await loadFCM(view.file)).map((o) => [o.name, o]));
  for (const o of Object.values(bottles)) o.removeFromParent();
  for (const c of cells) {
    const b = bottles[c.kind].clone(); b.matrixAutoUpdate = true;
    b.position.set(c.x, c.y + view.hover, c.z); b.rotation.y = c.id; world.add(b);
  }
  await loadFCM(scene.race.gate.file);
}
// the waypoints, stood as the app stands them (the web game's waypoints-view.js: the quad's face turned
// to look along its heading, a left turn's board mirrored)
if (arrows && scene.race?.arrows) {
  const quads = Object.fromEntries((await loadFCM(scene.race.arrows.file)).map((o) => [o.name, o]));
  for (const o of Object.values(quads)) o.removeFromParent();
  const stand = (quad, at, side = 1) => { const q = quad.clone(); q.matrixAutoUpdate = true; q.position.set(at.x, at.y, at.z); q.rotation.y = Math.PI - at.heading; q.scale.set(side, 1, 1); world.add(q); };
  arrows.gates.forEach((g, i) => { if (arrows.next >= 0 && i >= arrows.next) stand(quads[i === arrows.next ? 'gate-next' : 'gate-later'], g); });
  for (const b of arrows.boards) stand(quads.board, b, b.side);
}
// the streetcars, placed as streetcar/index.js draw() places them: the body on its trucks, the door
// leaves on their hinges, each end's sign for the car's leg
const tramGroups = [];
if (streetcars.length && scene.streetcars) {
  const v = scene.streetcars, parts = Object.fromEntries((await loadFCM(v.file)).map((o) => [o.name, o]));
  for (const o of Object.values(parts)) o.removeFromParent();
  const place = (o, car, x, y, z, turn) => { const c = o.clone(); c.matrixAutoUpdate = true; c.position.set(x, y, z); c.rotation.y = turn; car.add(c); };
  for (const c of streetcars) {
    const car = new T.Group(); world.add(car); tramGroups.push(car);
    car.position.set(c.x, c.y, c.z); car.rotation.set(c.pitch, -c.heading, 0, 'YXZ');
    place(parts.body, car, 0, 0, 0, 0); place(parts.cabin, car, 0, 0, 0, 0);
    v.doors.forEach(([z0, z1, side]) => {
      const angle = (side > 0 ? c.open : 0) * trams.doors.swing;
      for (const leaf of [0, 1]) place(parts.door, car, side * (v.halfWidth - trams.doors.inset), 0, leaf ? z1 : z0, side > 0 ? (leaf ? Math.PI + angle : -angle) : leaf ? Math.PI - angle : angle);
    });
    for (const end of [-1, 1]) place(parts[v.sign.nodes[trams.legs[c.leg].id]], car, 0, v.sign.y, end * v.sign.z, end < 0 ? Math.PI : 0);
  }
}
// the cable cars as CableCarsView draws them (above): the track's pieces, the decks at their tables
// turned to the core's heading, each car near or far, and the people, each figure's clothes and skin
// tinted as index.js tints its instance
if (cableDrawn && scene.cableCars) {
  const v = scene.cableCars, parts = Object.fromEntries((await loadFCM(v.file, false)).map((o) => [o.name, o]));
  for (const name of v.track.nodes) world.add(parts[name]);
  v.tables.forEach((t, i) => { const g = parts[t.node]; g.matrixAutoUpdate = true; g.position.set(t.x, t.y, t.z); g.rotation.y = -cableDrawn.decks[i]; world.add(g); });
  const frames = cableDrawn.cars.map((c) => {
    const car = new T.Group(); car.position.set(c.x, c.y, c.z); car.rotation.set(c.pitch, -c.heading, 0, 'YXZ'); world.add(car);
    const add = (name) => { const o = parts[name].clone(); o.matrixAutoUpdate = true; o.matrix.identity(); car.add(o); };
    if (c.level === 'near') { add(v.nodes.near); add(v.nodes.boards[c.inbound ? 'inbound' : 'outbound']); } else if (c.level === 'far') add(v.nodes.far);
    return car;
  });
  const tinted = new Map();
  const tint = (material, rgb) => {
    const key = material.uuid + rgb.join(',');
    if (!tinted.has(key)) { const m = material.clone(); m.color = new T.Color().setRGB(rgb[0], rgb[1], rgb[2], T.LinearSRGBColorSpace); tinted.set(key, m); }
    return tinted.get(key);
  };
  for (const p of cableDrawn.people) {
    const o = parts[p.kind === 1 ? v.nodes.sit : v.nodes.stand].clone();
    o.matrixAutoUpdate = true; o.matrix.identity();
    o.children[0].material = tint(o.children[0].material, v.colours.clothes[p.clothes]);
    o.children[1].material = tint(o.children[1].material, v.colours.skin[p.skin]);
    o.position.set(p.x, p.y, p.z); o.rotation.set(p.pitch, p.yaw, 0, 'YXZ');
    (p.car >= 0 ? frames[p.car] : world).add(o);
  }
}
world.updateMatrixWorld(true);
const camera = new T.PerspectiveCamera(chase ? 60 : 90, 1280 / 800, 0.05, 20000);
const eye = new T.Vector3(...scene.cab.eye);
if (chase) eye.set(0, 2.6, 7.5);
// (--side=<m>: the eye that far to the right of the cab, as standing beside it)
eye.x += ${opt('side', 0)};
body.localToWorld(eye);
camera.position.copy(eye);
const h = pose.heading + look;
camera.lookAt(eye.x + Math.sin(h) * 10, eye.y - (chase ? 1.2 : 0.4) - 10 * Math.tan(${opt('down', 0)} * Math.PI / 180), eye.z - Math.cos(h) * 10);
// (--eye=x,y,z --to=x,y,z: a camera standing anywhere in the world, looking at a point)
const at = ${JSON.stringify(args.find((a) => a.startsWith('--eye='))?.slice(6) ?? '')}, to = ${JSON.stringify(args.find((a) => a.startsWith('--to='))?.slice(5) ?? '')};
if (at && to) { camera.position.set(...at.split(',').map(Number)); camera.lookAt(...to.split(',').map(Number)); camera.fov = ${opt('fov', 90)}; camera.updateProjectionMatrix(); }
// (the public art beside the course as PublicArtPieces.swift stands it: each piece at its place turned
// by its yaw about +y, its near model within 110 m of the camera, the promenade's ribbon within 900,
// else its far one within 700, as the core's art levels choose; --no-public-art: none)
if (${!args.includes('--no-public-art')} && scene.publicArt) {
  const shapes = new Map((await loadFCM(scene.publicArt.file, false)).map((o) => [o.name, o]));
  for (const item of scene.publicArt.items) {
    const d = Math.hypot(item.position[0] - camera.position.x, item.position[2] - camera.position.z);
    const names = item.id === 'promenade-ribbon' ? (d < 900 ? item.near : []) : d < 110 ? item.near : d < 700 ? item.far : [];
    const g = new T.Group();
    g.position.fromArray(item.position); g.rotation.y = item.yaw;
    for (const n of names) if (shapes.has(n)) g.add(shapes.get(n));
    if (g.children.length) world.add(g);
  }
}
// (the Marina run club's truck, boards, towel and bottles as RunClubView stands them at the start of a drive: each node,
// already turned, at its place; --no-run-club: none)
if (${!args.includes('--no-run-club')} && scene.runClub) {
  const shapes = new Map((await loadFCM(scene.runClub.file, false)).map((o) => [o.name, o]));
  for (const thing of [...scene.runClub.things, scene.runClub.towel]) {
    const shape = shapes.get(thing.node);
    if (!shape) continue;
    shape.matrix.makeTranslation(thing.x, thing.y, thing.z);
    world.add(shape);
  }
}
if (watch && rivalChassis[watch]) {
  // beside the watched car's left front, looking in at the driver's seat
  const ch = rivalChassis[watch], at = ${args.includes('--behind')} ? new T.Vector3(1.6, 1.5, 6.5) : new T.Vector3(-3.2, 1.7, -1.6), to = ${args.includes('--behind')} ? new T.Vector3(0, 0.7, 1.5) : new T.Vector3(-0.35, 1.0, 0.1);
  ch.localToWorld(at); ch.localToWorld(to); camera.fov = 60; camera.updateProjectionMatrix();
  camera.position.copy(at); camera.lookAt(to);
}
if (tram !== null && tramGroups[Number(tram)]) {
  // beside the car's right (the platform side, where its doors open), a little ahead of its middle
  const car = tramGroups[Number(tram)], at = new T.Vector3(7, 2.2, -9), to = new T.Vector3(0, 1.6, -1);
  car.localToWorld(at); car.localToWorld(to); camera.fov = 60; camera.updateProjectionMatrix();
  camera.position.copy(at); camera.lookAt(to);
}
// the bottles' far cue as the app draws it (RaceBottles): the beam turned to the eye and faded by its
// foot's distance, its core laid over the sky, the ring on the road pulsing; the light a see-through colour
if (cells.length && scene.race?.cell?.glow) {
  const g = scene.race.cell.glow, parts = Object.fromEntries((await loadFCM(g.file)).map((o) => [o.name, o.children[0]]));
  for (const o of Object.values(parts)) o.parent.removeFromParent();
  const alpha = new Uint8Array(await (await fetch(dir + g.picture.file)).arrayBuffer()), W = g.picture.width, H = g.picture.height;
  // (the picture is top row first; a data texture's first row is v = 0)
  const picture = (gain) => { const d = new Uint8Array(W * H * 4); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) d.fill(Math.min(255, Math.round(alpha[y * W + x] * gain)), ((H - 1 - y) * W + x) * 4, ((H - 1 - y) * W + x) * 4 + 4); const t = new T.DataTexture(d, W, H); t.needsUpdate = true; return t; };
  const plain = picture(1), smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const look = (rgb, map, opacity) => new T.MeshBasicMaterial({ color: new T.Color().setRGB(...rgb, T.LinearSRGBColorSpace), alphaMap: map, opacity, transparent: true, depthWrite: false, side: T.DoubleSide, toneMapped: false, fog: false });
  const seconds = ${opt('t', 0)};
  for (const c of cells) {
    const r = g.rings.find((it) => it.id === c.id); if (!r) continue;
    const light = g.colour[c.kind], top = Math.max(...light), see = light.map((v) => v / top), added = picture(top);
    const core = light.map((v) => Math.min(1, Math.max(0, v * g.coreShade + g.coreLift)));
    const foot = new T.Vector3(...r.position), fade = smooth(g.near, g.far, foot.distanceTo(eye));
    if (fade > 0.002) {
      const beam = new T.Group(); beam.position.copy(foot); beam.scale.setScalar(r.scale); beam.rotation.y = Math.atan2(eye.x - foot.x, eye.z - foot.z);
      beam.add(new T.Mesh(parts.beam.geometry, look(see, added, fade)));
      const inner = new T.Mesh(parts.core.geometry, look(core, plain, g.coreAlpha * fade)); inner.position.z = 0.02; beam.add(inner);
      world.add(beam);
    }
    const ring = new T.Mesh(parts.ring.geometry, look(see, added, (g.pulseBase + g.pulseSwing * Math.sin(seconds * g.pulse + foot.x * g.pulseX + foot.z * g.pulseZ)) * g.ringGain));
    ring.position.copy(foot); ring.quaternion.set(...r.turn); ring.scale.setScalar(r.scale); world.add(ring);
  }
}
// The land round the bay and the far city as the app draws them (FarLandView): each vertex placed for
// the eye as the game's landforms vertex shader places it (the far city's without the Earth's curve),
// and the pictures of the two eyes along the course either side of this one blended
function drawFar(v, roots, { curved, shown }) {
  const f = v.fit, sky = 9000;
  const far = sky * f.skyShare / f.water, maxR = far * f.land, knee = maxR * f.knee, a = maxR - knee;
  const e = camera.position;
  // (the leg between two neighbouring eyes nearest the camera, and how far along it the camera stands)
  let leg = { from: 0, to: 0, t: 0 }, best = Infinity;
  for (let i = 0; i + 1 < v.stations.length; i++) {
    const [ax, , az] = v.stations[i], [bx, , bz] = v.stations[i + 1], dx = bx - ax, dz = bz - az;
    const t = Math.min(1, Math.max(0, ((e.x - ax) * dx + (e.z - az) * dz) / (dx * dx + dz * dz)));
    const d = Math.hypot(e.x - ax - dx * t, e.z - az - dz * t);
    if (d < best) { best = d; leg = { from: i, to: i + 1, t }; }
  }
  let drawn = 0;
  for (const m of v.masses) {
    const node = roots.find((o) => o.name === m.node);
    if (!shown(m)) { node.visible = false; continue; }
    drawn++;
    const mesh = node.children[0];
    const pos = mesh.geometry.getAttribute('position'), placed = new Float32Array(pos.array);
    for (let i = 0; i < placed.length; i += 3) {
      const rx = placed[i] - e.x, rz = placed[i + 2] - e.z, dh = Math.hypot(rx, rz);
      const ry = placed[i + 1] - e.y - (curved ? dh * dh / (2 * f.earthRadius) : 0);
      const dc = dh > knee ? knee + a * (1 - Math.exp(-(dh - knee) / a)) : dh, k = dc / Math.max(dh, 1e-3);
      placed[i] = e.x + rx * k; placed[i + 1] = e.y + ry * k; placed[i + 2] = e.z + rz * k;
    }
    mesh.geometry.setAttribute('position', new T.BufferAttribute(placed, 3));
    mesh.geometry.computeBoundingSphere();
    const byName = (name) => roots.materials.find((x) => x.name === name);
    mesh.material = byName(m.materials[leg.from]);
    if (leg.t > 0.004) {
      const over = new T.Mesh(mesh.geometry, byName(m.materials[leg.to]).clone());
      over.material.transparent = true; over.material.opacity = leg.t; over.material.depthWrite = false;
      // (nearer the eye by a hair, along each view ray: it never fights the base for the depth)
      over.matrixAutoUpdate = false;
      over.matrix.makeTranslation(e.x, e.y, e.z).multiply(new T.Matrix4().makeScale(0.9995, 0.9995, 0.9995)).multiply(new T.Matrix4().makeTranslation(-e.x, -e.y, -e.z));
      world.add(over);
    }
  }
  return { leg, far, maxR, drawn };
}
// (pieces placed by the drive, the park's groups and props and the kites: each a copy of its shape's
// corners, moved by its basis and place and its normals turned as three's instanced normals are,
// coloured by its colour or tint times the shape's vertex colours, as ParkGroupMesh and ParkPropMesh
// write them; a material glowing a share of its colour, the kites' cloth, as the game's shader adds it)
async function pieceDrawer(name) {
  const file = await loadFCM(name, false), { head, buf, body } = file;
  const shapes = new Map();
  const shape = (name) => {
    if (shapes.has(name)) return shapes.get(name);
    const n = head.nodes.find((x) => x.name === name), p = n.parts[0];
    const s = { material: p.material, count: p.vertexCount, pos: new Float32Array(buf, body + p.positions, p.vertexCount * 3), nrm: new Float32Array(buf, body + p.normals, p.vertexCount * 3),
      col: p.colors != null ? new Float32Array(buf, body + p.colors, p.vertexCount * 3) : null, uv: p.uvs != null ? new Float32Array(buf, body + p.uvs, p.vertexCount * 2) : null,
      idx: new Uint32Array(buf, body + p.indices, p.indexCount) };
    shapes.set(name, s);
    return s;
  };
  const out = new Map();
  const put = (s, m, c) => {
    let o = out.get(s.material);
    if (!o) out.set(s.material, (o = { pos: [], nrm: [], col: [], uv: [], idx: [] }));
    const first = o.pos.length / 3, e = m, dot = (a, b, c2) => e[a] * e[a] + e[b] * e[b] + e[c2] * e[c2];
    const xx = dot(0, 1, 2) || 1, yy = dot(3, 4, 5) || 1, zz = dot(6, 7, 8) || 1;
    for (let k = 0; k < s.count; k++) {
      const x = s.pos[k * 3], y = s.pos[k * 3 + 1], z = s.pos[k * 3 + 2];
      const nx = s.nrm[k * 3] / xx, ny = s.nrm[k * 3 + 1] / yy, nz = s.nrm[k * 3 + 2] / zz;
      o.pos.push(e[0] * x + e[3] * y + e[6] * z + e[9], e[1] * x + e[4] * y + e[7] * z + e[10], e[2] * x + e[5] * y + e[8] * z + e[11]);
      const n = [e[0] * nx + e[3] * ny + e[6] * nz, e[1] * nx + e[4] * ny + e[7] * nz, e[2] * nx + e[5] * ny + e[8] * nz], l = Math.hypot(...n) || 1;
      o.nrm.push(n[0] / l, n[1] / l, n[2] / l);
      o.col.push(...(s.col ? [s.col[k * 3] * c[0], s.col[k * 3 + 1] * c[1], s.col[k * 3 + 2] * c[2]] : c));
      o.uv.push(s.uv ? s.uv[k * 2] : 0, s.uv ? s.uv[k * 2 + 1] : 0);
    }
    for (const i of s.idx) o.idx.push(first + i);
  };
  // (14 numbers a piece: kind, tint, the basis columns and the place, as kitesPacked and parkPropsPacked pack them)
  // (cords: a kind drawn at least a pixel wide from the eye, as ParkPropMesh.Cords widens the kites' lines)
  const pieces = (listed, packed, cords = null) => {
    for (let i = 0; i + 14 <= packed.length; i += 14) {
      const kind = listed.kinds[packed[i]], tints = listed.tints[kind] ?? [[1, 1, 1]], tint = tints[Math.min(packed[i + 1], tints.length - 1)];
      const s = shape(listed.nodes[kind].node), m = packed.slice(i + 2, i + 14);
      if (cords && packed[i] === cords.kind) {
        let radius = 0;
        for (let k = 0; k < s.count; k++) radius = Math.max(radius, Math.hypot(s.pos[k * 3], s.pos[k * 3 + 2]));
        const d = Math.hypot(m[9] + m[3] / 2 - cords.eye.x, m[10] + m[4] / 2 - cords.eye.y, m[11] + m[5] / 2 - cords.eye.z);
        const widen = Math.max(1, d * cords.pixel / (2 * radius));
        for (const j of [0, 1, 2, 6, 7, 8]) m[j] *= widen;
      }
      put(s, m, tint);
    }
  };
  const finish = () => {
    for (const [material, o] of out) {
      const geo = new T.BufferGeometry();
      geo.setAttribute('position', new T.Float32BufferAttribute(o.pos, 3));
      geo.setAttribute('normal', new T.Float32BufferAttribute(o.nrm, 3));
      geo.setAttribute('color', new T.Float32BufferAttribute(o.col, 3));
      geo.setAttribute('uv', new T.Float32BufferAttribute(o.uv, 2));
      geo.setIndex(o.idx);
      const look = file.materials[material].clone(), glow = head.materials[material].emissive ? Math.max(...head.materials[material].emissive) : 0;
      look.vertexColors = true;
      if (glow > 0 && look.isMeshStandardMaterial && head.materials[material].emissiveTex == null) {
        look.emissive = new T.Color(0, 0, 0);
        look.onBeforeCompile = (shader) => { shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\\ntotalEmissiveRadiance += diffuseColor.rgb * ' + glow.toFixed(4) + ';'); };
      }
      world.add(new T.Mesh(geo, look));
    }
  };
  return { shape, put, pieces, finish };
}
if (park && scene.parkLife) {
  const drawer = await pieceDrawer(scene.parkLife.file);
  const v = scene.parkLife, part = park.info.part;
  let at = 0, parts = 0;
  for (const g of park.info.groups) {
    const [ox, oy, oz] = g.origin;
    for (const member of g.members) for (const [k, r, gr, b] of member) {
      const m = park.poses.slice(at, at + part); at += part;
      if (m.every((x) => x === 0)) continue;
      m[9] += ox; m[10] += oy; m[11] += oz;
      drawer.put(drawer.shape(v.nodes[park.info.shapes[k]].node), m, [r, gr, b]);
      parts++;
    }
  }
  drawer.pieces(v.props, park.props);
  drawer.finish();
  console.log('park drawn: ' + parts + ' parts, ' + park.props.length / park.info.prop + ' props');
}
if (kites && scene.kites) {
  const drawer = await pieceDrawer(scene.kites.file);
  // (the lines a pixel of this picture wide, as the app makes them a pixel of the headset's)
  drawer.pieces(scene.kites.pieces, kites.pieces, ${args.includes('--thin-kite-lines')} ? null
    : { kind: scene.kites.pieces.kinds.indexOf('line'), eye: camera.position, pixel: camera.fov * Math.PI / 180 / 800 });
  drawer.finish();
  console.log('kites drawn: ' + kites.pieces.length / 14 + ' pieces');
}
if (trailKites?.length && scene.trailLife?.kites) {
  const drawer = await pieceDrawer(scene.trailLife.kites.file);
  drawer.pieces(scene.trailLife.kites.pieces, trailKites, ${args.includes('--thin-kite-lines')} ? null
    : { kind: scene.trailLife.kites.pieces.kinds.indexOf('line'), eye: camera.position, pixel: camera.fov * Math.PI / 180 / 800 });
  drawer.finish();
  console.log('trail kites drawn: ' + trailKites.length / 14 + ' pieces');
}
if (grass && scene.grass) {
  const { materials } = await loadFCM(scene.grass.file, false);
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(grass.positions, 3));
  geo.setAttribute('normal', new T.Float32BufferAttribute(grass.normals, 3));
  geo.setAttribute('uv', new T.Float32BufferAttribute(grass.uvs, 2));
  geo.setIndex(grass.indices);
  const mesh = new T.Mesh(geo, materials[0]);
  mesh.position.set(grass.origin[0], grass.origin[1], grass.origin[2]);
  world.add(mesh);
  console.log('grass drawn: ' + grass.indices.length / 3 + ' triangles');
}
if (thatch && scene.thatch) {
  // (drawn after the lawn, as the app's sort group draws it; the lawn writes depth, the layer none)
  const { materials } = await loadFCM(scene.thatch.file, false);
  for (const p of thatch.parts) {
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(p.positions, 3));
    geo.setAttribute('normal', new T.Float32BufferAttribute(p.normals, 3));
    geo.setAttribute('uv', new T.Float32BufferAttribute(p.uvs, 2));
    geo.setIndex(p.indices);
    const mesh = new T.Mesh(geo, materials[p.material]);
    mesh.position.set(thatch.origin[0], thatch.origin[1], thatch.origin[2]);
    mesh.renderOrder = 1;
    world.add(mesh);
  }
  console.log('thatch drawn: ' + thatch.parts.reduce((n, p) => n + p.indices.length / 3, 0) + ' triangles');
}
if (trailBikes?.length && scene.trailLife) {
  // (each bike's parts where TrailBikesView puts them, and its rider skinned as RealityKit skins the body)
  const parts = await loadFCM(scene.trailLife.bikes, false), byName = new Map(parts.head.nodes.map((n, i) => [n.name, parts[i]]));
  const bodies = new Map();
  for (const b of trailBikes) {
    for (const [name, m] of b.nodes) {
      const g = byName.get(name).clone(true);
      g.matrixAutoUpdate = false; g.matrix.fromArray(m);
      world.add(g);
    }
    if (!bodies.has(b.file)) bodies.set(b.file, await loadFCM(b.file, false));
    const file = bodies.get(b.file), node = file.head.nodes.findIndex((n) => n.name === scene.trailLife.node);
    file[node].children.forEach((mesh, k) => {
      const geo = mesh.geometry.clone();
      geo.setAttribute('position', new T.Float32BufferAttribute(b.body[k].positions, 3));
      geo.setAttribute('normal', new T.Float32BufferAttribute(b.body[k].normals, 3));
      world.add(new T.Mesh(geo, mesh.material));
    });
  }
  console.log('trail riders drawn: ' + trailBikes.length + ' bikes');
}
// The bay as the game's water draws it (bay.fcm, bay-water.mjs), as the app's BayWaterView: the body's
// squares round the course in their levels' materials (black, glowing with the body times the wave
// light, the waves' normal picture, the game's F0 and roughness) reflecting the bay's own sky picture
// (the sky in the game's scene light, before its tone curve, with its far mirror cap folded in); the waves as they stand at
// the drive's start (the app drifts them with the wind). --no-bay: one colour, as before.
const bayView = !${args.includes('--no-bay')} && scene.bay && (await fetch(dir + scene.bay.file, { method: 'HEAD' })).ok ? scene.bay : null;
let bayFar = null;
if (bayView) {
  const nodes = await loadFCM(bayView.file);
  const baySky = skyLit ? null : await compassPicture(bayView.sky.image);
  // (the picture holds the scene's light times its scale: lit that much higher)
  for (const m of nodes.materials) if (baySky) { m.envMap = baySky; m.envMapIntensity = 1 / bayView.sky.scale; m.needsUpdate = true; }
  bayFar = nodes.materials[nodes.head.materials.findIndex((m) => m.name === bayView.farMaterial)];
  console.log('bay: ' + bayView.levels + ' levels in ' + bayView.rectangles + ' squares, far ' + bayView.farMaterial + ', sky ' + bayView.sky.image);
  // (the wakes' shapes are in a boat's frame: taken off the world, each boat's laid under it as BayWaterView lays it)
  const shapes = (bayView.wakes?.cells ?? []).map((cell) => { const g = nodes.find((o) => o.name === cell.node); world.remove(g); return g; });
  if (boatRows && shapes.length) {
    let laid = 0;
    for (let i = 0; i < boatRows.length; i += 11) {
      const [kind, , x, , z, , ey, , , , speed] = boatRows.slice(i, i + 11);
      const n = speed > 0 ? bayView.wakes.cells.findIndex((c) => c.kind === kind && Math.abs(c.speed - speed) <= 1e-6 * Math.max(1, c.speed)) : -1;
      if (n < 0) continue;
      const g = shapes[n].clone();
      g.matrix.makeRotationY(ey).setPosition(x, bayView.wakes.y, z);
      world.add(g); laid++;
    }
    console.log('wakes: ' + laid + ' laid under their boats');
  }
}
if (boatRows && scene.boats && (await fetch(dir + scene.boats.file, { method: 'HEAD' })).ok) {
  const shapes = await loadFCM(scene.boats.file, false), byName = (name) => shapes.find((o) => o.name === name);
  const e = new T.Euler(0, 0, 0, 'YXZ'), q = new T.Quaternion(), v = new T.Vector3(), sc = new T.Vector3();
  let drawn = 0;
  for (let i = 0; i < boatRows.length; i += 11) {
    const [kind, , x, y, z, ex, ey, ez, scale, tack] = boatRows.slice(i, i + 11);
    const shape = byName(scene.boats.kinds[String(kind)]);
    if (!shape) continue;
    const hull = shape.clone();
    hull.matrix.compose(v.set(x, y, z), q.setFromEuler(e.set(ex, ey, ez, 'YXZ')), sc.set(scale, scale, scale));
    if (kind === 2) hull.add(byName(tack > 0 ? scene.boats.sails.port : scene.boats.sails.starboard).clone());
    world.add(hull); drawn++;
  }
  console.log('boats: ' + drawn + ' drawn');
}
// (the land round the bay, far-land.fcm, and the bay's water out to its reach round the eye; --no-far-land: neither)
if (scene.farLand && !${args.includes('--no-far-land')} && (await fetch(dir + scene.farLand.file, { method: 'HEAD' })).ok) {
  const v = scene.farLand, f = v.fit;
  const { leg, far, maxR } = drawFar(v, await loadFCM(v.file), { curved: true, shown: () => true });
  const geo = new T.PlaneGeometry(2 * far * f.water, 2 * far * f.water).rotateX(-Math.PI / 2);
  let water;
  if (bayFar) {
    // (the far body past the squares, a little under them, its uvs the world's as the app's disc
    // carries them: set on a whole number of wave tiles round the eye)
    const tile = bayView.tileM, cx = Math.round(camera.position.x / tile) * tile, cz = Math.round(camera.position.z / tile) * tile;
    const pos = geo.getAttribute('position'), uv = geo.getAttribute('uv');
    for (let i = 0; i < pos.count; i++) uv.setXY(i, (cx + pos.getX(i)) / tile, -(cz + pos.getZ(i)) / tile);
    water = new T.Mesh(geo, bayFar);
    water.position.set(cx, bayView.farY, cz);
  } else {
    water = new T.Mesh(geo,
      // (the bay reflects the sky's picture at its own level, as the game's water reflects its sky and the
      // app gives it: DriveSession bay-light, a scale below the light picture's exponent)
      new T.MeshStandardMaterial({ color: new T.Color(scene.atmosphere.water.deep), roughness: 0.08, metalness: 0, ...(skyLit ? {} : { envMap: skyTex, envMapIntensity: 1 }) }));
    water.position.set(camera.position.x, -0.05, camera.position.z);
  }
  world.add(water);
  // (a landmark coming far enough past the knee placed for the eye as the land is, without the curve: FarModelView)
  const a = maxR - (maxR * f.knee), knee = maxR * f.knee, pulled = (d) => (d > knee ? knee + a * (1 - Math.exp(-(d - knee) / a)) : d);
  const e = camera.position, placedLandmarks = [];
  for (const l of scene.landmarks) {
    const far = l.reachM?.far ?? 0, g = landmarkGroups[l.id];
    if (!g || far - pulled(far) <= 25) continue;
    world.updateMatrixWorld(true);
    g.traverse((o) => {
      if (!o.isMesh) return;
      const pos = o.geometry.getAttribute('position'), out = new Float32Array(pos.count * 3), v = new T.Vector3();
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
        const rx = v.x - e.x, rz = v.z - e.z, dh = Math.hypot(rx, rz), k = pulled(dh) / Math.max(dh, 1e-3);
        out[i * 3] = e.x + rx * k; out[i * 3 + 1] = e.y + (v.y - e.y) * k; out[i * 3 + 2] = e.z + rz * k;
      }
      const geo = o.geometry.clone(); geo.setAttribute('position', new T.BufferAttribute(out, 3)); geo.computeBoundingSphere();
      const placed = new T.Mesh(geo, o.material); world.add(placed);
      o.visible = false;
    });
    placedLandmarks.push(l.id);
  }
  camera.far = 20000; camera.updateProjectionMatrix();
  console.log('far land: landmarks placed for the eye: ' + (placedLandmarks.join(' ') || 'none'));
  console.log('far land: eyes ' + leg.from + ' to ' + leg.to + ' at ' + leg.t.toFixed(2) + ', placed within ' + maxR.toFixed(0) + ' m, water to ' + (far * f.water).toFixed(0) + ' m');
}
// (the far city, far-city.fcm: the cells the game's skyline picks for the eye, far-selection.ts
// selectFarCells within STREET_SKYLINE's radius; the city's squares culled as the app culls them, and
// the far city's pieces on the squares not drawn; --no-far-city: none, every square drawn)
if (scene.farCity && !${args.includes('--no-far-city')} && (await fetch(dir + scene.farCity.file, { method: 'HEAD' })).ok) {
  const v = scene.farCity, b = v.budget, e = camera.position;
  const away = (c) => {
    const [x0, z0, x1, z1] = c.bbox;
    return Math.hypot(Math.max(Math.min(x0, x1) - e.x, e.x - Math.max(x0, x1), 0), Math.max(Math.min(z0, z1) - e.z, e.z - Math.max(z0, z1), 0));
  };
  const picked = new Set(v.cells.map((c) => ({ id: c.id, d: away(c) })).filter((c) => c.d <= b.radius)
    .sort((p, q) => p.d - q.d || p.id.localeCompare(q.id)).slice(0, b.maxCells).map((c) => c.id));
  // (the city's squares the app draws from here, SceneryCulling: a block square within drawM of the
  // eye, a detail square within detailM; the far city's piece on any other square of the course shows)
  const size = scene.city.chunkM, drawnSquares = new Set();
  world.traverse((o) => {
    const w = /^([a-z]+)_(-?[0-9]+)_(-?[0-9]+)$/.exec(o.name ?? '');
    if (!w || !size || o.parent !== world) return;
    const cx = (Number(w[2]) + 0.5) * size, cz = (Number(w[3]) + 0.5) * size;
    const dx = Math.max(Math.abs(e.x - cx) - size / 2, 0), dz = Math.max(Math.abs(e.z - cz) - size / 2, 0);
    const reach = w[1] === 'chunk' ? scene.city.drawM : scene.city.detailM;
    o.visible = Math.hypot(dx, dz) < reach;
    if (o.visible && w[1] === 'chunk') drawnSquares.add(o.name);
  });
  const { drawn } = drawFar(v, await loadFCM(v.file), { curved: false, shown: (m) => picked.has(m.cell) && (!m.chunk || !drawnSquares.has(m.chunk)) });
  camera.far = 20000; camera.updateProjectionMatrix();
  console.log('far city: ' + picked.size + ' cells picked (' + [...picked].join(' ') + '), ' + drawn + ' pieces drawn, ' + drawnSquares.size + ' squares of the city drawn');
}
// (--light-part=specular|diffuse|sun: only that part of the light on lit materials, to see what a
// surface's look comes from: the image-based light's reflection, its diffuse light, or the sun)
const lightPart = ${JSON.stringify(args.find((a) => a.startsWith('--light-part='))?.slice(13) ?? '')};
if (lightPart) {
  const keep = { specular: 'reflectedLight.directDiffuse *= 0.0; reflectedLight.directSpecular *= 0.0; reflectedLight.indirectDiffuse *= 0.0; totalEmissiveRadiance *= 0.0;',
    diffuse: 'reflectedLight.directDiffuse *= 0.0; reflectedLight.directSpecular *= 0.0; reflectedLight.indirectSpecular *= 0.0; totalEmissiveRadiance *= 0.0;',
    sun: 'reflectedLight.indirectDiffuse *= 0.0; reflectedLight.indirectSpecular *= 0.0; totalEmissiveRadiance *= 0.0;' }[lightPart];
  world.traverse((o) => {
    for (const m of [o.material].flat()) {
      if (!m?.isMeshStandardMaterial || m.userData.lightPart) continue;
      const before = m.onBeforeCompile;
      m.onBeforeCompile = (shader, r) => { before?.call(m, shader, r); shader.fragmentShader = shader.fragmentShader.replace('#include <aomap_fragment>', '#include <aomap_fragment>\\n' + keep); };
      const beforeKey = m.customProgramCacheKey.call(m);
      m.customProgramCacheKey = () => beforeKey + '|light-part-' + lightPart;
      m.userData.lightPart = true; m.needsUpdate = true;
    }
  });
}
// (the app's sun shadows: SceneAssembly's sun casts them as far ahead as the game's look does (scene.json
// atmosphere.sunShadow.reach, 80 m), RealityKit's automatic projection fitting its map to the camera's
// frustum within that distance; here the game's own fit of its map to the camera (look/shadow-fit.js
// fitShadow, its biases as look/index.js applyShadow sets them), each lit opaque mesh casting and every
// lit mesh taking them; --no-sun-shadow: none, as the preview drew before Dec 23; --sun-shadow-m=45: another reach)
const shadowM = ${args.includes('--no-sun-shadow') ? 0 : Number(args.find((a) => a.startsWith('--sun-shadow-m='))?.slice(15) ?? 0) || 'scene.atmosphere.sunShadow?.reach ?? 45'};
if (shadowM > 0) {
  const { fitShadow } = await import('/waterfront/look/shadow-fit.js');
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFSoftShadowMap;
  world.add(sun.target);
  sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096);
  camera.updateMatrixWorld();
  const fit = fitShadow(sun, camera, sun.position.clone().normalize(), shadowM, { mapSize: 4096 });
  const range = sun.shadow.camera.far - sun.shadow.camera.near;
  sun.shadow.normalBias = fit.texel * (1.2 + 2.5); sun.shadow.bias = -fit.texel / range;
  console.log('sun shadow: ' + shadowM + ' m ahead, a map ' + (2 * fit.radius).toFixed(0) + ' m across (texel ' + (fit.texel * 100).toFixed(1) + ' cm)');
  world.traverse((o) => {
    if (!o.isMesh) return;
    const mats = [o.material].flat().filter(Boolean);
    if (!mats.some((m) => m.isMeshStandardMaterial)) return;
    o.receiveShadow = true;
    o.castShadow = mats.every((m) => !m.transparent && m.depthWrite !== false);
  });
}
renderer.render(world, camera);
// (--probe=px,py;px,py: what each pixel shows, its material and the world point, in the log)
for (const spot of ${JSON.stringify(args.find((a) => a.startsWith('--probe='))?.slice(8) ?? '')}.split(';').filter(Boolean)) {
  const [px, py] = spot.split(',').map(Number), ray = new T.Raycaster();
  ray.setFromCamera(new T.Vector2(px / 640 - 1, 1 - py / 400), camera);
  // (three's ray takes hidden things too: only what is drawn, the far city's pieces under a drawn square not)
  const shown = (o) => { for (let q = o; q; q = q.parent) if (!q.visible) return false; return true; };
  const hits = ray.intersectObjects(world.children, true).filter((h) => shown(h.object)).slice(0, 3);
  console.log('probe ' + px + ',' + py + ': ' + hits.map((h) => (h.object.material?.name || '?') + ' [' + (h.object.parent?.name ?? '') + '] at ' + h.point.toArray().map((v) => v.toFixed(2)).join(',') + ' facing ' + h.face?.normal.toArray().map((v) => v.toFixed(2)).join(',')).join(' | '));
}
// (where the camera stood and looked, for the same view of the web game: game-shot reviewCamera)
const ahead = new T.Vector3(); camera.getWorldDirection(ahead);
window.__camera = [...camera.position.toArray(), ...camera.position.clone().addScaledVector(ahead, 10).toArray(), camera.fov].map((v) => +v.toFixed(2));
window.__done = true;
</script></body></html>`;

const server = createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  if (url === '/') { res.writeHead(200, { 'content-type': 'text/html' }); res.end(page); return; }
  const file = normalize(join(root, url));
  if (!file.startsWith(root) || !existsSync(file)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' });
  res.end(readFileSync(file));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const { chromium } = await import('@playwright/test');
const browser = await chromium.launch({ executablePath: existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const tab = await browser.newPage({ viewport: { width: 1280, height: 800 } });
tab.on('console', (m) => console.log('page:', m.text()));
tab.on('pageerror', (e) => console.log('page error:', e.message));
await tab.goto(`http://127.0.0.1:${server.address().port}/`);
await tab.waitForFunction(() => window.__done === true, null, { timeout: 240000 });
await tab.screenshot({ path: out });
const cameraAt = await tab.evaluate(() => window.__camera);
await browser.close();
server.close();
console.log(`preview at route metre ${frame[21].toFixed(0)} (cab at x ${pose.x.toFixed(1)}, z ${pose.z.toFixed(1)}, heading ${(pose.heading * 180 / Math.PI).toFixed(1)}°): ${out}`);
console.log(`camera ${cameraAt.slice(0, 3).join(',')} looking at ${cameraAt.slice(3, 6).join(',')}, fov ${cameraAt[6]}`);
