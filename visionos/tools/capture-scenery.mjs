// Scenery for the visionOS drive, taken from the web game itself: the game boots in a headless
// Chromium (its own modules, assets and placement code, served by Vite), the taxi is put down at
// stations along the slice's route, and at each station the static meshes the game draws within
// reach of the road are read out of its three.js scene: street trees and palms, signal poles and
// heads, signs, lamps, benches, bollards, hydrants, the Embarcadero's facades and pier sheds, roof
// detail, the F-line's track and wires. They are baked to world space, grouped into
// 150 m chunks by material, and written as one FCMesh file the app draws next to the city.
//
// Detail: the headset draws a long stretch of the drive at once, in both eyes, so repeated street
// things come at the game's lighter tiers: street trees at their far level, furniture and bike
// stations at LOD1, the roadside lamps without their close-up (LOD0) batch, palms at the middle tier.
// The game swaps the furniture nearest its camera for close-up models, which the capture leaves
// out, so it serves the game with those switch distances at nothing (FAR_MODELS): the bins and
// benches beside a station are then the far set like the rest, and none is missing.
//
// Left out, because the scene exporter draws them from the same sources (and tests their grounding)
// or because they move: the tile ground, roads and building blocks, the landmarks, the far city,
// junction paint and asphalt boxes, vehicles, people, streetcars and cable cars, boats, race and effect props, night
// lights, decals and anything drawn with a custom shader (sky, water). The public art is left out
// too: the scene exporter draws it from the game's own pieces (public-art.fcm), and the app shows
// each piece's near or far form as the game picks it, where a capture would hold both.
//
//   node visionos/tools/capture-scenery.mjs            capture and write Resources/Scenery/<id>/
//   node visionos/tools/capture-scenery.mjs --check    the committed scenery.json matches the inputs
//   options: --stations=<n> (first n stations only, for a quick look), --port=<vite port>,
//            --detail (print the triangles of every captured object),
//            --keep-raw=<folder> (also keep what the page sent, station by station; with --resume-at=<i>, go on
//            from station i of a capture cut short, reading the stations before it back from the folder) and
//            --from-raw=<folder> (bake that again without the browser: for work on the bake alone;
//            refused when the game's files, the slice's route or the page's side of this tool
//            have changed since it was kept)
//
// The Marina trail's paving is taken in a picture of its own shader's paint (pageTrailSurface: the
// game's trailPavement brightens its asphalt scan and paints a worn yellow line in dashes down the
// path's middle, which a captured colour cannot carry), and its bike symbols, a plane the game adds
// with no name, are taken by the name the page gives them (TRAIL_MARKS).
//
// scenery.fcm (tens of MB) is not committed: CI and the Xcode pre-build step capture it. scenery.json
// records what it was captured from (the git trees of the inputs) and what it holds.
import { spawn, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as T from 'three';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { computeTangents, encodePNG, writeFCMesh } from './fcmesh.mjs';
import { GROVE_LEVELS, NEAR_TREE_LEVELS, groveFillPlace, groveHeight, groveRule, groveTreePrototype, groveVariant, matrixOf, nearTreeRule, nearestColour, paletteOf, pickGroveTrees, pickNearTrees, placeOf, treePrototype } from './near-trees.mjs';
import { SLICE_FILE } from './export-slice.mjs';
import { KNOCKABLE_KINDS as KIT_KNOCKED } from '../../waterfront/knockables/knocks.mjs';
import { weightOf } from '../../waterfront/knockables/weights.mjs';
import { CRAB_STANDS, streetPoint } from '../../waterfront/wharf-west/jefferson-site.mjs';
import { marketGeometry } from '../../waterfront/promenade/ferry-stalls.js';
import { PEOPLE_FILE } from './export-people.mjs';
import { bikeStationModels } from './game-walkers.mjs';
import { PATIO_PLAN } from '../../waterfront/patio-plan.mjs';
import { createDriveCore, FURNISHINGS } from '../core/drive-core.mjs';
import { heldChallenges, TRIAL_REACH_SHARE } from '../core/playground.mjs';
import { buildKit } from '../../waterfront/street-life/kit.mjs';
import { gameTrail } from './game-trail-life.mjs';
import { fleetDrawLift } from '../../waterfront/vehicle-ground.mjs';
import { LOOKS_FILE, lookFits, lookKeyOf, lookTints, readLooks } from './capture-shader-looks.mjs';

const root = new URL('../../', import.meta.url);
const ROOT_PATH = fileURLToPath(root);
export const SCENERY_DIR = (id) => new URL(`visionos/FogCityVision/Resources/Scenery/${id}/`, root);
export const SCENERY_FORMAT = 'fog-city-vision-scenery';
/**
 * 2: the props the taxi can knock over are named, and held in a node under their chunk's.
 * 3: so are the street's lamp posts and light furniture (`furnishings`), and a props node holds
 * the liftable things' triangles alone.
 * 4: the game's street life: its kerb cars (`kerbCars`), held in nodes of their own under their
 * chunk's, and the facade pieces of its ordinary buildings.
 * 5: the DataSF buildings the game hides for models of its own (`hiddenBuildings`).
 * 6: the street trees the cab can come near, each held in a trees node under its chunk's, and
 * their near and close-up models with a record of each tree (`nearTrees`, near-trees.fcm).
 * 7: the Marina trail's paving in its own shader's paint and its bike symbols (`trail`), and what
 * the game draws see-through and cut without depth writes drawn blended without depth.
 * 8: taken along the held time trials' courses too (`trialWays`): the Pier 39 to Ghirardelli trial
 * runs a block over from the course, 105 m off it for 800 m, past the course's reach.
 * 9: Golden Gate Park's trees each at its lightest level, those the cab can come near held in trees
 * nodes with a record (`nearTrees.groves`) and their near levels in near-trees.fcm, as the street
 * trees' are; the trees' band 190 m.
 * 10: the game's street furniture kit's bins, benches and racks within reach (the slice's `kit`)
 * held in their chunks' props nodes under their knock keys, and listed (`furnishings.kit`).
 * 11: the buildings' relief in relief nodes of its own under its chunks', drawn near the cab only
 * (`relief`: RELIEF_NEAR_M), as the game details only the buildings near its camera.
 */
export const SCENERY_FORMAT_VERSION = 11;
/** The Marina trail's paving pieces (waterfront/marina-trail/view.js makePaving: `mesh.name`). */
export const TRAIL_PAVING = 'marina-trail:paving';
/**
 * Its bike symbols: one instanced plane, 0.81 by 1.48 m, that makePaving adds to the scene with no
 * name, the only such plane in it; the page names it so the capture takes it as the trail's.
 */
export const TRAIL_MARKS = Object.freeze({ name: 'marina-trail:marks', plane: Object.freeze([0.81, 1.48]) });
/** The picture of the trail's paving as its shader paints it, which the bake gives its pieces for their scan. */
export const TRAIL_SURFACE = 'marina-trail:surface';
/**
 * The capture's edits to the trail's own shader text (its readout): the colour before the light,
 * sRGB as RealityKit reads a colour picture, read where the game's own lines after the scan are done
 * (the trail paints in place of `#include <map_fragment>`; the vertex colours and alpha come next),
 * and every vertex at its uv, so the drawing is the picture.
 */
export const TRAIL_READOUT = Object.freeze({
  fragment: Object.freeze(['#include <alphamap_fragment>', 'gl_FragColor = sRGBTransferOETF( vec4( diffuseColor.rgb, 1.0 ) ); return;\n#include <alphamap_fragment>']),
  vertex: Object.freeze(['#include <fog_vertex>', '#include <fog_vertex>\n\tgl_Position = vec4( uv * 2.0 - 1.0, 0.0, 1.0 );']),
});
/** What the capture reads: the game's code and assets, and this tool. */
const INPUTS = ['waterfront', 'src/render', 'src/io', 'src/geo', 'public/models', 'public/tiles/sf', 'public/textures', 'visionos/tools/capture-scenery.mjs', 'visionos/tools/fcmesh.mjs', 'visionos/tools/near-trees.mjs'];
const STATION_M = 100;
/** A held trial's course gets stations of its own where it runs further than this off the course's line. */
const TRIAL_STATION_OFF_M = 30;
export const REACH_M = 75;
const CHUNK_M = 150;
const MAX_TEXTURE = 1024;
/** The app draws a chunk while its square is within this of the cab (FogCityDriveKit SceneryCulling). */
const DRAW_M = 450;
/**
 * The street trees stand this far off the route, not REACH_M: the game draws its far trees out to
 * FOLIAGE_FAR_M (700 m) from the eye (src/render/foliage.ts), and the trees of Fort Mason, the Great
 * Meadow and the blocks behind the waterfront are a skyline of their own from the seat. The app
 * draws a chunk out to DRAW_M, so no tree further off than that is ever drawn.
 */
export const FAR_TREES_M = DRAW_M;
/**
 * The trees the game can draw near the cab: those within this of the drive's roads. The game draws a
 * street tree at its near level within 110 m of the eye (near-trees.mjs nearTreeRule) and a Golden
 * Gate Park tree at its light level within 150 m (groveRule), so a tree within 150 m of a cab up to
 * 40 m off its road is one of these. Each is held, tree by tree, in its chunk's trees node (so the
 * app can leave its far cards out while it draws the tree near), and scenery.json's `nearTrees` has
 * its record (a grove tree's in `nearTrees.groves`). 150 m until Dec 23, for the street trees alone.
 */
export const NEAR_TREE_BAND_M = 190;
/**
 * The colours of the near trees' triangles: each look (the leaves of a crown, a bark) is drawn in at
 * most this many, the colours that stand for its triangles over every tree of the band (a triangle's
 * colour is its first corner's, times its tree's tint, as the far trees' are); a grove tree's fill,
 * the darker turned copy of its crown, in fewer.
 */
const NEAR_TREE_TINTS = { leaves: 8, bark: 3, fill: 4 };
const MAX_COLOURS = 6;
/**
 * Golden Gate Park's trees (waterfront/golden-gate-park/groves.js) stand as far off the road as the
 * street trees do, FAR_TREES_M, each in the game's lightest model (level 2: the page is served HERO_M
 * and NEAR_M at 0, FAR_MODELS). Those within NEAR_TREE_BAND_M of the drive's ways are held tree by
 * tree in their chunk's trees node, as the street trees are: the app draws each at the level the
 * groves give it by its distance from the eye (near-trees.mjs groveRule: the full model within 34 m,
 * the light one with its fill within 150 m), its far cards left out meanwhile. (Until Dec 23 the
 * capture took the light level with its fill within 30 m of the roads and the lightest elsewhere,
 * whatever the eye: the park has 1,516 trees within 100 m of its roads, and at the light level they
 * made 2.9 M of the 3.7 M triangles in sight there.)
 */
/**
 * A chunk past the near ones (its centre further than REACH_M + CHUNK_M from the route) holds only
 * the far trees, seen from 75 m off and more: its bark and its leaves take at most this many tints
 * each, so a chunk of them is a few draw parts.
 */
const MAX_COLOURS_FAR = 2;
/** The park trees' bark and leaves as the page names their materials (pageCapture). */
const PARK_TREE_LOOK = /^park-tree-(bark|leaves)$/;
/**
 * A tint is worth a draw part of its own only where it has triangles enough or no near tint to
 * share: a part under COLOUR_TRIANGLES triangles joins the nearest tint of the same surface look in
 * its chunk when that is within TINT_NEAR (sRGB, 0..1, straight-line distance). A row of street
 * trees has a tint a tree and fifty triangles of trunk each; this keeps a light and a dark trunk
 * apart and a red news rack red, and draws the row in a few parts instead of one a tree.
 */
const COLOUR_TRIANGLES = 400, TINT_NEAR = 0.2;
/**
 * A street prop the car can knock over (a tree, a signal pole, a sign) stays part of its chunk's
 * mesh (a thing of its own would cost a draw for each of its materials, a dozen for one tree), and
 * its chunk's node says where its triangles are (extras.props: its foot and, part by part, the
 * stretch of indices that is its own), so the app can lift them out when the taxi knocks it.
 * A captured instance or triangle is a prop's when it stands this near to where the game's own
 * build of that prop alone puts it.
 */
const PROP_MATCH_M = 0.02;
const STREET_DETAIL = 'waterfront-city/street-detail';
const FOLIAGE = 'waterfront-city/sf:foliage';
/** A foliage layer's street tree mesh, as it names them (src/render/foliage.ts): `sf:foliage:<variant>:<level>:<bark|leaves>`. */
const FOLIAGE_TREE = /^sf:foliage:([^:]+):[0-2]:(bark|leaves)$/;
/** Golden Gate Park's trees (waterfront/golden-gate-park/groves.js), its group's name. */
const PARK_TREES = 'Golden Gate Park trees/';
/** A Golden Gate Park tree's lightest level, as the groves name its bark's and its leaves' meshes (the variant, `<species>.<n>`). */
const GROVE_TREE = /^Golden Gate Park tree (\S+) level 2$/;
/**
 * The street's furnishings, which the game stands in its scene code and the car can strike
 * (visionos/core/drive-core.mjs FURNISHINGS): each is a captured thing known by the name the game
 * gives its batch, and its pieces are the instances of those batches standing on one spot.
 * The lamp posts (waterfront/roadside.js: the masts' and lanterns' frames and lenses;
 * embarcadero/ferry-lamps.js: the Ferry Building's twin pendants and their glass, and the same pendants without the
 * banner along The Embarcadero (roadside.js `ferryLamps(lamps.embarcadero, ..., { banner: false, name: 'Embarcadero' })`); south-waterfront/
 * index.js: the poles and lanterns of the decks by the Ferry Building, which the core meets as that
 * module's own) and the light
 * furniture (street-furniture-layer.js: bins, benches, news and bike racks, in their far models)
 * can be lifted out like the props; the Ferry Building's granite bollards stand fast.
 */
const LAMP_BATCHES = {
  'waterfront-mast-frames': 'mast', 'waterfront-mast-lenses': 'mast',
  'waterfront-lantern-frames': 'lantern', 'waterfront-lantern-lenses': 'lantern',
  'Ferry Building twin pendants': 'ferry', 'Ferry Building lamp glass': 'ferry',
  'Embarcadero twin pendants': 'embarcadero', 'Embarcadero lamp glass': 'embarcadero',
  'south-waterfront/south-waterfront-lamp-poles': 'south', 'south-waterfront/south-waterfront-lamp-lanterns': 'south',
};
const STONE_BATCH = 'Ferry Building granite bollards';
/** The layer's knockable kinds with one model at every distance (public/models/street/furniture.json gives them no lod1). */
const ONE_MODEL = Object.freeze(['hydrant']);
const LIGHT_BATCH = new RegExp(`^street-furniture/street-furniture-(${FURNISHINGS.knocked.filter((k) => !ONE_MODEL.includes(k)).join('|')})-lod1(-\\d+)?$`
  + `|^street-furniture/street-furniture-(${ONE_MODEL.join('|')})(-\\d+)?$`);
/** The knockable kind a batch draws, or undefined. */
const lightKind = (path) => { const m = LIGHT_BATCH.exec(path); return m ? m[1] ?? m[3] : undefined; };
/**
 * The game's street furniture kit (waterfront/street-furniture-kit/index.js): a batch for each mesh of
 * each model at each level, `street-furniture-kit/<model>:<mesh>:lod<n>` (the capture takes the far level, lod1), the model its kind's (with
 * `-` as `_`) or its second look's (`_b`). Those of its things the cab can knock about (the slice's
 * `kit`, each with its knock key) can be lifted out like the props; its cabinets, planters and bus
 * shelter stand fast.
 */
const KIT_BATCH = /^street-furniture-kit\/([a-z_]+?)(?:_b)?:\w+:lod1$/;
/**
 * The game's street life (waterfront/street-life): the cars it parks at the kerbs of ordinary
 * streets and the facade pieces (bays, cornices, doors, stairs, garages, awnings, shopfronts, tile
 * roofs) it hangs on ordinary buildings. The game draws both in batches of its own kit of pieces
 * (street-life/kit.mjs buildKit), deciding by the camera's distance which to draw and in which
 * form, so they are not read from the scene like the rest: the page hands over the game's own
 * records of the kerb cars standing near each station and the facade pieces its near batch draws
 * there (pageStreetLife), and the bake draws each from the same kit, in the near form, where the
 * game put it and in the paint it gave it. A kerb car is a thing the cab can shove
 * (street-life/kerb-cars.mjs, run by the drive core on the record `kerbCars`), so each can be
 * lifted out like a prop. The cars have nodes of their own under their chunk's: "…:kerb", and
 * "…:kerb-course" for those the opening race keeps off its street (the app hides those nodes
 * for the race, as the game clears them).
 */
const KIT_MATERIAL = 'street-life:kit';
const KERB_PATH = 'waterfront-city/street-life:kerb-cars', FACADE_PATH = 'waterfront-city/street-life:facades';
/** The groups of things a chunk holds to be lifted out, and the node under the chunk's that holds each. */
const HELD_NODES = { held: 'props', kerb: 'kerb', 'kerb-course': 'kerb-course', trees: 'trees', relief: 'relief' };
/**
 * The buildings' relief (src/render/building-character.ts BuildingDetailLayer: one mesh, one
 * material, `building-character-relief`): the game details only the buildings near its camera,
 * `const nearest=[...].filter(v=>v.d<BUILDING_DETAIL_RADIUS)...slice(0,BUILDING_DETAIL_COUNT)`, the
 * nearest 36 within 140 m of their footprints. A chunk's relief goes in a node of its own
 * ("scenery:<i>_<j>:relief", nothing in it to lift) that the app draws only while the cab is within
 * RELIEF_NEAR_M of the chunk's square, as SceneryCulling measures: a facade within the game's 140 m
 * lies in a chunk that near, so the headset details at least what the game does (and, a chunk being
 * 150 m across, some buildings further off). Drawn out to the whole 450 m, every station's relief
 * at once was 0.9 M triangles by Fort Mason (Dec 30), more than the game ever draws.
 */
const RELIEF_MATERIAL = 'building-character-relief';
export const RELIEF_NEAR_M = 140;
const HELD_GROUPS = [null, ...Object.keys(HELD_NODES)];

/**
 * three.js Matrix4.compose for a turn YXZ (x: pitch, y: yaw, z: roll) and a scale, column-major:
 * how street-life/index.js places a piece of its kit (put: `e.set(pitch, p.angle, roll, 'YXZ')`).
 */
export function composeYXZ(x, y, z, pitch, yaw, roll, sx = 1, sy = 1, sz = 1) {
  const a = Math.cos(pitch), b = Math.sin(pitch), c = Math.cos(yaw), d = Math.sin(yaw), e = Math.cos(roll), f = Math.sin(roll);
  // (three.js Matrix4.makeRotationFromEuler, order YXZ)
  const r00 = c * e + d * b * f, r01 = d * b * e - c * f, r02 = a * d;
  const r10 = a * f, r11 = a * e, r12 = -b;
  const r20 = c * b * f - d * e, r21 = d * f + c * b * e, r22 = a * c;
  return [r00 * sx, r10 * sx, r20 * sx, 0, r01 * sy, r11 * sy, r21 * sy, 0, r02 * sz, r12 * sz, r22 * sz, 0, x, y, z, 1];
}

/** Git object ids of the inputs: the committed trees of the game's folders, and the tools' own files as they are. */
export function inputTrees() {
  const out = {};
  for (const path of INPUTS) {
    const file = path.endsWith('.mjs');
    try {
      out[path] = execFileSync('git', file ? ['hash-object', path] : ['rev-parse', `HEAD:${path}`], { cwd: ROOT_PATH, encoding: 'utf8' }).trim();
    } catch { out[path] = null; }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// In the page: what to take, and reading it out of three.js.

/** Runs in the game's page (no closures: Playwright sends the source). */
function pageCapture({ station, reach, treeReach = reach, marks = null }) {
  const cap = window.__cap;
  const scene = cap.scenes.reduce((a, s) => (s.children.length > (a ? a.children.length : -1) ? s : a), null);
  const Matrix4 = scene.matrixWorld.constructor, Vector3 = scene.position.constructor;
  cap.seen ??= new Set(); cap.coarse ??= new Set(); cap.sentGeo ??= new Set(); cap.sentMat ??= new Set(); cap.sentTex ??= new Map();
  // (the Marina trail's bike symbols: the instanced plane of their size the game adds with no name)
  if (marks) for (const o of scene.children) if (o.isInstancedMesh && !o.name && o.geometry?.parameters?.width === marks.plane[0] && o.geometry.parameters.height === marks.plane[1]) o.name = marks.name;
  // (waterfront:bicycles: the Marina trail's riders, who move; public-art: drawn from its own export;
  // park life: Golden Gate Park's people, dogs and their games, every one moving through its activity)
  // (and since the game of Dec 29: its moving traffic, waterfront/traffic-view.js 'traffic', which the
  // drive runs itself; the Marina run club's loose things, which the car knocks about, run-club.js;
  // the wild plane and the whale's wave, wild/; the robot uprising's effects; the relics' beams,
  // relics/view.js. Caught at each station where it was then, the traffic stood frozen in the road:
  // 1.2 M triangles, and a different set each capture)
  const EXCLUDE_TOP = /^(park life|night-lights|race:|drift:|any-car|daily-beacon|playground|progress:|Water impact|Tire impressions|Electric air taxis|Bay passenger catamaran|pier39-night|Coit Tower visitors|Powell–Hyde cable car line|SkyStar|Fisherman’s Wharf crab wheel|waterfront:bicycles|public-art|cab|Cab|traffic$|Marina Run Club|wild plane|wild wave|uprising:|Relics$)/;
  // people (vertex-animated walkers; a signal's "pedestrian heads" are not people) and the close-up
  // ('hero', lod0) twins of furniture the far set also has
  const EXCLUDE_ANY = /vat-lod|humanoid|pedestrian(?! heads)|:hero:|lod0\b|-lod0|:lod0/;
  const FURNITURE_LOD = /^(street-furniture|street-furniture-kit)$/;
  // (the furniture layer's hydrant has one model and no far twin: public/models/street/furniture.json)
  const FURNITURE_ONE = /^street-furniture-hydrant(-\d+)?$/;
  const EXCLUDE_CITY = /^(landmarks|far|street-life:real-cars|sf:sky|water)/;
  const TILE_BASE = /^t-?\d+_-?\d+$/;
  // the roadside lamps' close-up batch (LOD0) draws copies of the far batch's nearest lamps (waterfront/street-lamp-models.js)
  const LAMP_NEAR = /^waterfront-.+-near$/;
  // a street tree at its near or hero level: the far level's crown and trunk instead (src/render/foliage.ts levels 0, 1, 2)
  const TREE_LEVEL = /^(sf:foliage:[^:]+):([0-2]):(bark|leaves)$/;
  // a Golden Gate Park tree at a level (groves.js): taken only at its lightest (level 2), the one the
  // page draws every tree in (served HERO_M and NEAR_M 0, FAR_MODELS)
  const PARK_TREE = /^Golden Gate Park tree \S+ level ([0-2])( fill)?$/;
  const out = { objects: [], geometries: {}, materials: {}, textures: {}, twins: {} };
  const MAX = 1024;
  const b64 = (typed) => {
    const bytes = new Uint8Array(typed.buffer, typed.byteOffset, typed.byteLength);
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  };
  const visible = (o) => { for (let p = o; p; p = p.parent) if (p.visible === false) return false; return true; };
  const path = (o) => { const names = []; for (let p = o; p && p !== scene; p = p.parent) names.unshift(p.name || ''); return names; };
  const taken = (names, o) => {
    const top = names[0];
    if (!top) return false;
    if (EXCLUDE_TOP.test(top) || LAMP_NEAR.test(top)) return false;
    if (names.some((n) => EXCLUDE_ANY.test(n)) || EXCLUDE_ANY.test(o.name)) return false;
    // street furniture comes in close and far sets; the far one (lod1) is plenty from the seat
    if (FURNITURE_LOD.test(top) && !/lod1/.test(names.join('/') + o.name) && !FURNITURE_ONE.test(o.name)) return false;
    // bike-share stations: the far model (*_lod1.glb, a third of the triangles; waterfront/bike-share-layer.js)
    if (top === 'bike-share') return /_lod1/.test(names.join('/') + '/' + o.name);
    if (top === 'streetcars') return /^streetcar-(track|overhead)/.test(names[1] ?? '');
    // (and since Dec 30 the Fisherman's Wharf loop's, wharf-streetcar/index.js: its rails and overhead are the street's;
    // its cars, instanced meshes with no name, run the loop, and were caught where each station found them)
    if (top === 'Wharf F-line streetcars') return /^wharf-streetcar-(rails|overhead)$/.test(names[1] ?? '');
    // (the game's worn paint, road-paint.js wearPaint and the street repairs' wear.mjs greenLaneMaterial:
    // a captured colour cannot carry its wear; export-scene makes every such mesh from the game's own
    // modules and wears it, capture-road-paint.mjs and green-lane.mjs)
    if (/^fc:(bike-lane-green-worn|lane-paint)$/.test(o.material?.name ?? '')) return false;
    if (top === 'waterfront-city') {
      const sub = names[1] ?? '';
      if (EXCLUDE_CITY.test(sub)) return false;
      if (/^tile:/.test(sub) && TILE_BASE.test(names[2] ?? '')) return false;
      // (the junction boxes' asphalt too: export-scene lays the same patch, in the road's own scan,
      // from street-detail.ts's buildMarkingMeshes; a captured copy at its height fought it, flat)
      if (sub === 'street-detail' && /^(road paint|junctions) /.test(names[2] ?? o.name)) return false;
    }
    return true;
  };
  // (the street repairs' road wear, waterfront/street-repairs/wear.mjs decalMaterial: its shader cuts
  // each decal's shape and wear, which a captured colour cannot carry; export-scene bakes it, road-wear.mjs)
  const usable = (m) => m && !m.isShaderMaterial && !m.isRawShaderMaterial && !m.isPointsMaterial && !m.isLineBasicMaterial && !m.isSpriteMaterial
    && !(m.isMeshBasicMaterial && m.transparent) && m.visible !== false && !(m.transparent && m.opacity < 0.05) && !m.isShadowMaterial
    && m.name !== 'fc:road-wear';
  const attr = (a, size) => {
    if (!a) return null;
    const out = new Float32Array(a.count * size);
    const n = Math.min(size, a.itemSize);
    for (let i = 0; i < a.count; i++) for (let k = 0; k < n; k++) out[i * size + k] = a.getComponent(i, k);
    if (size === 4 && a.itemSize === 3) for (let i = 0; i < a.count; i++) out[i * 4 + 3] = 1;
    return out;
  };
  /** A texture's picture on a canvas (at most MAX a side), or null while it is still loading. */
  const pictureOf = (t) => {
    try {
      const im = t.image;
      if (!t.isCompressedTexture && im && (im.width > 0) && !t.isDataArrayTexture && !t.isData3DTexture) {
        const scale = Math.min(1, MAX / Math.max(im.width, im.height));
        const w = Math.max(1, Math.round(im.width * scale)), h = Math.max(1, Math.round(im.height * scale));
        const canvas = new OffscreenCanvas(w, h);
        const ctx = canvas.getContext('2d');
        if (im.data) {
          // a DataTexture: RGBA bytes
          const src = new OffscreenCanvas(im.width, im.height);
          const rgba = new Uint8ClampedArray(im.width * im.height * 4);
          const d = im.data, ch = d.length / (im.width * im.height);
          for (let i = 0; i < im.width * im.height; i++) {
            const v = (k) => (d instanceof Float32Array ? Math.round(Math.min(1, Math.max(0, d[i * ch + k])) * 255) : d[i * ch + k]);
            rgba[i * 4] = v(0); rgba[i * 4 + 1] = ch > 1 ? v(1) : v(0); rgba[i * 4 + 2] = ch > 2 ? v(2) : v(0); rgba[i * 4 + 3] = ch > 3 ? v(3) : 255;
          }
          src.getContext('2d').putImageData(new ImageData(rgba, im.width, im.height), 0, 0);
          ctx.drawImage(src, 0, 0, w, h);
        } else ctx.drawImage(im, 0, 0, w, h);
        const px = ctx.getImageData(0, 0, w, h).data;
        let alpha = false;
        for (let i = 3; i < px.length; i += 4) if (px[i] < 250) { alpha = true; break; }
        t.updateMatrix?.();
        return { w, h, alpha, canvas, meta: { flipY: t.flipY, matrix: Array.from(t.matrix.elements), wrapS: t.wrapS, wrapT: t.wrapT, channel: t.channel ?? 0, name: t.name || '' } };
      }
    } catch (e) { /* not readable yet */ }
    return null;
  };
  const textureOf = (t) => {
    if (!t) return null;
    // (a picture still loading is asked for again at the next station, with its material)
    if (cap.sentTex.has(t.uuid)) return t.uuid;
    const picture = pictureOf(t);
    if (!picture) return null;
    out.textures[t.uuid] = picture;
    cap.sentTex.set(t.uuid, true);
    return t.uuid;
  };
  // A cut-out cut by its alpha map (three reads its green channel), as Fort Point's railing since Dec 24: one picture,
  // the colour picture's colours (white without one) under the alpha map's green as its alpha, which the pack's
  // materials cut by. Null while a picture is still loading, or when the two do not share their uvs.
  const cutOutOf = (m) => {
    const a = m.alphaMap;
    if (!a || (m.map && ((m.map.channel ?? 0) !== (a.channel ?? 0) || !m.map.matrix.equals(a.matrix)))) return null;
    const id = `${a.uuid}|${m.map?.uuid ?? 'white'}`;
    if (cap.sentTex.has(id)) return id;
    const ai = pictureOf(a), ci = m.map ? pictureOf(m.map) : null;
    if (!ai || (m.map && !ci)) return null;
    const canvas = new OffscreenCanvas(ai.w, ai.h), ctx = canvas.getContext('2d');
    if (ci) ctx.drawImage(ci.canvas, 0, 0, ai.w, ai.h); else { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, ai.w, ai.h); }
    const px = ctx.getImageData(0, 0, ai.w, ai.h), cut = ai.canvas.getContext('2d').getImageData(0, 0, ai.w, ai.h).data;
    for (let i = 0; i < px.data.length; i += 4) px.data[i + 3] = Math.round(px.data[i + 3] * cut[i + 1] / 255);
    ctx.putImageData(px, 0, 0);
    out.textures[id] = { w: ai.w, h: ai.h, alpha: true, canvas, meta: { ...ai.meta, name: `${ai.meta.name || 'alpha'} cut` } };
    cap.sentTex.set(id, true);
    return id;
  };
  const material = (m, label = null) => {
    if (!cap.sentMat.has(m.uuid)) {
      let missing = false;
      const texture = (t) => { const id = textureOf(t); if (t && !id) missing = true; return id; };
      const cutOut = m.alphaMap ? cutOutOf(m) : null;
      if (m.alphaMap && !cutOut) missing = true;
      const c = m.color ?? { r: 1, g: 1, b: 1 };
      const e = m.emissive ?? { r: 0, g: 0, b: 0 }, ei = m.emissiveIntensity ?? 1;
      out.materials[m.uuid] = {
        name: label ?? (m.name || m.type), type: m.type,
        color: [c.r, c.g, c.b], opacity: m.opacity ?? 1,
        roughness: m.roughness ?? (m.isMeshBasicMaterial ? 1 : 0.8), metalness: m.metalness ?? 0,
        emissive: [e.r * ei, e.g * ei, e.b * ei],
        map: cutOut ?? texture(m.map), normalMap: texture(m.normalMap), normalScale: m.normalScale ? m.normalScale.x : 1,
        roughnessMap: texture(m.roughnessMap), metalnessMap: texture(m.metalnessMap), emissiveMap: texture(m.emissiveMap),
        alphaTest: m.alphaTest ?? 0, transparent: !!m.transparent, depthWrite: m.depthWrite !== false, side: m.side ?? 0, vertexColors: !!m.vertexColors,
        clearcoat: m.clearcoat ?? 0, basic: !!m.isMeshBasicMaterial,
      };
      // sent again from a later station if a picture was not there yet (the bake keeps the last)
      if (!missing) cap.sentMat.add(m.uuid);
    }
    return m.uuid;
  };
  const geometry = (g) => {
    if (!cap.sentGeo.has(g.uuid)) {
      cap.sentGeo.add(g.uuid);
      const a = g.attributes;
      out.geometries[g.uuid] = {
        position: b64(attr(a.position, 3)),
        normal: a.normal ? b64(attr(a.normal, 3)) : null,
        uv: a.uv ? b64(attr(a.uv, 2)) : null,
        uv1: a.uv1 ? b64(attr(a.uv1, 2)) : null,
        color: a.color ? b64(attr(a.color, 4)) : null,
        index: g.index ? b64(Uint32Array.from({ length: g.index.count }, (_, i) => g.index.getX(i))) : null,
        count: a.position.count,
        groups: (g.groups ?? []).map(({ start, count, materialIndex }) => ({ start, count, materialIndex })),
        drawRange: [g.drawRange.start, Number.isFinite(g.drawRange.count) ? g.drawRange.count : null],
      };
    }
    return g.uuid;
  };

  const sx = station.x, sz = station.z;
  const v = new Vector3(), m4 = new Matrix4(), w = new Matrix4();
  // (an instance's tint through the mesh's own getColorAt: a batch the game culls per pass (src/render/pass-cull.ts
  // cullInstances) keeps its instances' tints in a copy of its own, its instanceColor holding only those in view)
  const tint = { r: 1, g: 1, b: 1, fromArray(a, k = 0) { this.r = a[k]; this.g = a[k + 1]; this.b = a[k + 2]; return this; }, setRGB(r, g, b) { this.r = r; this.g = g; this.b = b; return this; } };
  const r1 = (x) => Math.round(x * 10) / 10;
  scene.updateMatrixWorld(true);
  scene.traverse((o) => {
    if (!o.isMesh || o.isSprite || o.isSkinnedMesh || o.isBatchedMesh || !visible(o)) return;
    const names = path(o);
    if (!taken(names, o)) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    if (!mats.some(usable)) return;
    let g = o.geometry;
    const level = TREE_LEVEL.exec(o.name);
    if (level && level[2] !== '1') g = o.parent?.getObjectByName(`${level[1]}:1:${level[3]}`)?.geometry ?? g;
    const parkTree = PARK_TREE.exec(o.name);
    // (a street tree is taken further off: its far level is what the game draws there; a park tree too)
    const far = level || parkTree ? treeReach : reach;
    if (!g?.attributes?.position || g.attributes.position.count === 0) return;
    if (g.morphAttributes && Object.keys(g.morphAttributes).length) return;
    g.boundingSphere || g.computeBoundingSphere();
    const pathKey = names.join('/');
    const instances = [];
    if (o.isInstancedMesh) {
      const colours = o.instanceColor;
      for (let i = 0; i < o.count; i++) {
        o.getMatrixAt(i, m4);
        w.multiplyMatrices(o.matrixWorld, m4);
        v.copy(g.boundingSphere.center).applyMatrix4(w);
        if (Math.hypot(v.x - sx, v.z - sz) > far) continue;
        // the same tree or pole seen from two stations, whichever detail tier it had (palms: "... 1"):
        // where it stands and which way it faces, to the centimetre (the two faces of a kerbside
        // sign stand 8 cm apart, back to back; a signal's lenses 30 cm apart)
        // (two meshes of one name standing on the same matrices, as a Golden Gate Park tree's bark and
        // leaves do, are told apart by their material; a street tree's levels are one tree whichever)
        const e = w.elements, cm = (x) => Math.round(x * 100), turn = (x) => Math.round(x * 50);
        if (parkTree && (parkTree[1] !== '2' || parkTree[2])) continue;
        const look = TREE_LEVEL.test(o.name) ? '' : [o.material].flat().map((m) => m?.uuid).join('+');
        const key = `${pathKey}|${o.name.replace(/ \d$/, '').replace(TREE_LEVEL, '$1:$3')}|${look}|${cm(e[12])},${cm(e[13])},${cm(e[14])}|${turn(e[0])},${turn(e[2])},${turn(e[8])},${turn(e[10])}`;
        if (cap.seen.has(key)) continue;
        cap.seen.add(key);
        const coarse = `${pathKey}|${o.name.replace(/ \d$/, '').replace(TREE_LEVEL, '$1:$3')}|${look}|${Math.round(e[12] * 2)},${Math.round(e[13] * 2)},${Math.round(e[14] * 2)}`;
        if (cap.coarse.has(coarse)) out.twins[o.name] = (out.twins[o.name] ?? 0) + 1;
        cap.coarse.add(coarse);
        instances.push({ m: Array.from(w.elements), c: colours ? (o.getColorAt(i, tint), [tint.r, tint.g, tint.b]) : null });
      }
    } else {
      v.copy(g.boundingSphere.center).applyMatrix4(o.matrixWorld);
      const scale = o.matrixWorld.getMaxScaleOnAxis();
      if (Math.hypot(v.x - sx, v.z - sz) - g.boundingSphere.radius * scale > reach) return;
      const key = `${pathKey}|${r1(v.x)},${r1(v.y)},${r1(v.z)}`;
      if (cap.seen.has(key)) return;
      cap.seen.add(key);
      instances.push({ m: Array.from(o.matrixWorld.elements), c: null });
    }
    if (!instances.length) return;
    out.objects.push({
      path: pathKey, name: o.name || '', instanced: !!o.isInstancedMesh,
      radius: g.boundingSphere.radius * o.matrixWorld.getMaxScaleOnAxis(),
      center: o.isInstancedMesh ? null : (v.copy(g.boundingSphere.center).applyMatrix4(o.matrixWorld), [v.x, v.y, v.z]),
      geometry: geometry(g),
      // (the park's trees' materials have no names: named here by what they draw, as the street trees' are)
      // (and the trail's bike symbols by the name the page gave them: their material has none)
      materials: mats.map((m) => (usable(m) ? material(m, parkTree ? (m.alphaTest > 0 ? 'park-tree-leaves' : 'park-tree-bark') : marks && o.name === marks.name ? marks.name : null) : null)),
      instances,
    });
  });
  // images last, as PNG data URLs (async)
  return (async () => {
    for (const [id, t] of Object.entries(out.textures)) {
      // (JPEG unless the image has alpha: the pack is read on device, size matters more than the last bit)
      const blob = await t.canvas.convertToBlob(t.alpha ? { type: 'image/png' } : { type: 'image/jpeg', quality: 0.9 });
      const buf = new Uint8Array(await blob.arrayBuffer());
      out.textures[id] = { w: t.w, h: t.h, alpha: t.alpha, bytes: b64(buf), mime: blob.type, ...t.meta };
    }
    return out;
  })();
}

/**
 * Runs in the game's page: the game's own street detail layer (src/render/street-detail.ts), which
 * nothing hands out. city.js steps its fallen props every frame, so the layer is taken as it does.
 */
async function pageDetailLayer() {
  const cap = window.__cap;
  if (cap.detail) return true;
  const { StreetDetailLayer } = await import('/src/render/street-detail.ts');
  const proto = StreetDetailLayer.prototype, step = proto.stepFallen;
  proto.stepFallen = function (...args) { cap.detail = this; return step.apply(this, args); };
  for (let i = 0; i < 400 && !cap.detail; i++) await new Promise((r) => setTimeout(r, 50));
  proto.stepFallen = step;
  return !!cap.detail;
}

/**
 * Runs in the game's page: which drawn things are each street prop's own. The game is asked, not
 * a rule of ours: StreetDetailLayer.topple (what the game calls when the car knocks a tree, a
 * signal pole or a sign over) builds that one prop alone about its foot, as the game draws it
 * falling; where its pieces stand is read from that, and the layer is put back as it was
 * (resetFallen) before a frame is drawn. A street tree of the foliage layer is not rebuilt by the
 * game (it moves the tree's own instance), so its record's place is taken instead.
 */
function pageProps({ props }) {
  const detail = window.__cap.detail;
  const m4 = new detail.group.matrixWorld.constructor();
  const out = [];
  for (const p of props) {
    const trees = detail.knockedTrees.size;
    if (!detail.topple({ id: p.id, x: p.x, z: p.z }, 1, 0)) { out.push({ id: p.id, built: false }); continue; }
    const root = detail.knocked.get(p.id).root;
    root.updateMatrixWorld(true);
    const rec = { id: p.id, built: true, foot: [root.position.x, root.position.y, root.position.z], parts: [], triangles: [], tree: null };
    if (detail.knockedTrees.size > trees) rec.tree = [...detail.knockedTrees.keys()].pop().split(',').map(Number);
    root.traverse((o) => {
      if (!o.isMesh) return;
      if (o.isInstancedMesh) {
        for (let i = 0; i < o.count; i++) {
          o.getMatrixAt(i, m4);
          m4.premultiply(o.matrixWorld);
          rec.parts.push([o.name, m4.elements[12], m4.elements[13], m4.elements[14]]);
        }
        return;
      }
      // a merged mesh (a corner's street-name blades): each triangle's middle
      const a = o.geometry.attributes.position, ix = o.geometry.index, e = o.matrixWorld.elements;
      const n = ix ? ix.count : a.count;
      for (let t = 0; t + 2 < n; t += 3) {
        let x = 0, y = 0, z = 0;
        for (let k = 0; k < 3; k++) { const v = ix ? ix.getX(t + k) : t + k; x += a.getX(v); y += a.getY(v); z += a.getZ(v); }
        x /= 3; y /= 3; z /= 3;
        rec.triangles.push([o.name, e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]]);
      }
    });
    out.push(rec);
  }
  detail.resetFallen();
  return out;
}

/**
 * Runs in the game's page: the DataSF buildings the game hides in the tiles it has in, where it
 * draws a model of its own (src/render/tile-streamer.ts hideBuildings: city.js's landmark sources,
 * Hillstone, the Rincon restaurants, the Marina's houses, ...). The streamer hides a building by
 * pointing every index of its range in the tile's mesh (userData.fcBuildings: [id, first, count])
 * at the range's first vertex (applyHidden), so a range whose indices are all one is hidden.
 */
function pageHiddenBuildings() {
  const scene = window.__cap.scenes.reduce((a, s) => (s.children.length > (a ? a.children.length : -1) ? s : a), null);
  const hidden = new Set();
  scene.traverse((o) => {
    const g = o.geometry, ranges = g?.userData?.fcBuildings;
    if (!ranges || !g.index) return;
    const arr = g.index.array;
    for (const [id, first, count] of ranges) {
      let one = count > 0;
      for (let i = first + 1; one && i < first + count && i < arr.length; i++) one = arr[i] === arr[first];
      if (one) hidden.add(id);
    }
  });
  return [...hidden].sort();
}

/**
 * Runs in the game's page once (no closures: Playwright sends the source). The Marina trail's paving
 * as its own material paints it before the light (waterfront/marina-trail/view.js trailPavement: the
 * asphalt scan brightened, the worn yellow line in dashes down the middle), over one repeat of its
 * uvs (0..1 across the path's width and along 7.5 m of it), a pixel a texel of its scan: the game's
 * shader with the capture's readout (`readout`) before the vertex colours and alpha, and every vertex
 * put at its uv. Rows as the scan's own file has them (TextureLoader uploads with flipY: the file's top
 * row is v = 1), so the picture stands for the scan with the scan's orientation. { width, height,
 * png (base64), meta, painted (texels the paint reaches at all), rows } or { error }.
 *
 * And the paving's sections as its pieces stand, the whole trail's (makePaving: a row of four corners
 * every `step` m, each piece's first row its last one's; the base, the top at the path's inner edge,
 * the top at its outer edge, the base): `rows`, a row [inner x, z, y, outer x, z, y] of the top, the
 * riders' ground (view.js: `bike.group.position.set(r.x, sections.height(r.station, r.offset), r.z)`).
 */
async function pageTrailSurface({ name, readout, waitMs }) {
  const cap = window.__cap;
  const scene = cap.scenes.reduce((a, s) => (s.children.length > (a ? a.children.length : -1) ? s : a), null);
  const paving = scene.getObjectByName(name);
  if (!paving) return { error: `no ${name} mesh in the scene` };
  const rows = [];
  for (const piece of scene.children.filter((o) => o.name === name && o.isMesh)) {
    piece.updateMatrixWorld(true);
    const p = piece.geometry.getAttribute('position'), e = piece.matrixWorld.elements;
    if (p.count % 4) return { error: `a piece of ${p.count} corners, not four a row` };
    const at = (q) => { const x = p.getX(q), y = p.getY(q), z = p.getZ(q); return [e[0] * x + e[4] * y + e[8] * z + e[12], e[2] * x + e[6] * y + e[10] * z + e[14], e[1] * x + e[5] * y + e[9] * z + e[13]]; };
    for (let r = rows.length ? 1 : 0; r < p.count / 4; r++) rows.push([...at(4 * r + 1), ...at(4 * r + 2)]);
  }
  const game = paving.material, map = game.map;
  // (the scan loads on its own)
  for (let t = 0; !(map?.image?.width > 0) && t < waitMs; t += 250) await new Promise((r) => setTimeout(r, 250));
  if (!(map?.image?.width > 0)) return { error: 'its asphalt scan did not load' };
  let T = null;
  for (const url of performance.getEntriesByType('resource').map((e) => e.name).filter((n) => /\/node_modules\/\.vite\/deps\/three(\.module)?\.js/.test(n))) {
    const M = await import(url);
    if (scene instanceof M.Scene) { T = M; break; }
  }
  if (!T) return { error: 'the game\'s three module is not among its resources' };
  const renderer = cap.renderers.find((r) => r.getContext && !r.getContext().isContextLost());
  const W = map.image.width, H = map.image.height;
  const edits = { fragment: 0, vertex: 0 };
  const mat = game.clone();
  mat.onBeforeCompile = function (shader, r) {
    game.onBeforeCompile.call(this, shader, r);
    const [from, to] = readout.fragment;
    edits.fragment = shader.fragmentShader.split(from).length - 1;
    shader.fragmentShader = shader.fragmentShader.replace(from, () => to);
    const [vFrom, vTo] = readout.vertex;
    edits.vertex = shader.vertexShader.split(vFrom).length - 1;
    shader.vertexShader = shader.vertexShader.replace(vFrom, () => vTo);
  };
  mat.customProgramCacheKey = () => game.customProgramCacheKey() + '|vision-trail-surface';
  mat.side = T.DoubleSide; mat.transparent = false; mat.blending = T.NoBlending; mat.depthTest = false; mat.depthWrite = false; mat.polygonOffset = false;
  const quad = new T.Mesh(new T.PlaneGeometry(1, 1), mat);
  quad.frustumCulled = false;
  const bakeScene = new T.Scene();
  bakeScene.add(quad);
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0, 2);
  const target = new T.WebGLRenderTarget(W, H, { depthBuffer: false, generateMipmaps: false, minFilter: T.NearestFilter, magFilter: T.NearestFilter, type: T.UnsignedByteType });
  const px = new Uint8Array(W * H * 4);
  // (the capture stops the page's draws, init script: these are let through while it draws)
  const P = self.WebGL2RenderingContext.prototype, off = {};
  for (const [k, f] of Object.entries(cap.draws ?? {})) { off[k] = P[k]; P[k] = f; }
  const prior = renderer.getRenderTarget(), shadows = renderer.shadowMap.autoUpdate;
  try {
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(target);
    renderer.render(bakeScene, camera);
    renderer.readRenderTargetPixels(target, 0, 0, W, H, px);
  } finally {
    renderer.setRenderTarget(prior);
    renderer.shadowMap.autoUpdate = shadows;
    for (const [k, f] of Object.entries(off)) P[k] = f;
    target.dispose(); quad.geometry.dispose(); mat.dispose();
  }
  if (edits.fragment !== 1 || edits.vertex !== 1) return { error: `the readout's anchors are in the game's shader ${edits.fragment} and ${edits.vertex} times, not once each` };
  // rows from the top (v = 1), as the scan's file; the paint's reach: where the colour is not the scan's grey
  const picture = new Uint8ClampedArray(W * H * 4);
  let painted = 0;
  for (let y = 0; y < H; y++) picture.set(px.subarray((H - 1 - y) * W * 4, (H - y) * W * 4), y * W * 4);
  for (let i = 0; i < picture.length; i += 4) { picture[i + 3] = 255; if (picture[i] - picture[i + 2] > 24) painted++; }
  const canvas = new OffscreenCanvas(W, H);
  canvas.getContext('2d').putImageData(new ImageData(picture, W, H), 0, 0);
  const blob = await canvas.convertToBlob({ type: 'image/png' });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  map.updateMatrix?.();
  return {
    width: W, height: H, png: btoa(binary), painted, rows,
    meta: { flipY: map.flipY, matrix: Array.from(map.matrix.elements), wrapS: map.wrapS, wrapT: map.wrapT, channel: map.channel ?? 0, name: map.name || '' },
  };
}

/**
 * Runs in the game's page: the game's street life near a station (waterfront/street-life/index.js,
 * which a ?perf page hands out as __fcStreetLife). Its kerb cars are the game's own records of the
 * cars that stand there (standingCars: where, which way, which body, which paint), and the facade
 * pieces it hangs on the ordinary buildings are read from its near batch as drawn (which piece
 * of street-life/kit.mjs by its number, where, in which paint). A tile's cars stand once the game
 * has planned the tile, one tile a frame and the nearest first, so this waits while tiles are
 * still being planned (a tile on open water never is).
 */
async function pageStreetLife({ station, reach }) {
  const life = window.__fcStreetLife, cap = window.__cap;
  if (!life?.standingCars || !life.plannedOver) return null;
  const scene = cap.scenes.reduce((a, s) => (s.children.length > (a ? a.children.length : -1) ? s : a), null);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const box = [station.x - reach, station.z - reach, station.x + reach, station.z + reach];
  let planned = life.plannedOver(box), last = life.info().planned, still = 0;
  for (let i = 0; i < 150 && !planned && still < 40; i++) {
    await sleep(100);
    planned = life.plannedOver(box);
    const now = life.info().planned;
    still = now === last ? still + 1 : 0; last = now;
  }
  // (the batch is drawn again on the frame after a tile is planned)
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  await sleep(150);
  cap.kerbSeen ??= new Set(); cap.pieceSeen ??= new Set();
  const out = { planned, tiles: life.info().planned, cars: [], lots: 0, moved: 0, pieces: [], kit: null, look: null };
  for (const c of life.standingCars(box)) {
    // (a landmark's car park draws its own cars)
    if (typeof c.lotChanged === 'function') { out.lots++; continue; }
    if (Math.hypot(c.x - station.x, c.z - station.z) > reach || cap.kerbSeen.has(c.id)) continue;
    // (one something has shoved is not where the game planned it: left out, and counted)
    if (c.sim) { out.moved++; continue; }
    cap.kerbSeen.add(c.id);
    out.cars.push({ id: c.id, type: c.type, piece: c.piece, far: c.far, x: c.x, y: c.y, z: c.z, angle: c.angle, pitch: c.pitch ?? 0, roll: c.roll ?? 0,
      sx: c.sx, sy: c.sy, sz: c.sz, color: [c.color[0], c.color[1], c.color[2]], half: c.half, r: c.r, height: c.height ?? null });
  }
  const near = scene.getObjectByName('street-life:near');
  if (near?.isBatchedMesh) {
    const m4 = new scene.matrixWorld.constructor();
    const colour = { r: 1, g: 1, b: 1, fromArray(a, o) { this.r = a[o]; this.g = a[o + 1]; this.b = a[o + 2]; return this; }, setRGB(r, g, b) { this.r = r; this.g = g; this.b = b; return this; } };
    const cm = (x) => Math.round(x * 100);
    for (let i = 0; i < near.instanceCount; i++) {
      if (!near.getVisibleAt(i)) continue;
      near.getMatrixAt(i, m4);
      const e = m4.elements;
      if (Math.hypot(e[12] - station.x, e[14] - station.z) > reach) continue;
      const g = near.getGeometryIdAt(i);
      const key = `${g}|${cm(e[12])},${cm(e[13])},${cm(e[14])}|${Math.round(e[0] * 50)},${Math.round(e[2] * 50)},${Math.round(e[8] * 50)},${Math.round(e[10] * 50)}`;
      if (cap.pieceSeen.has(key)) continue;
      cap.pieceSeen.add(key);
      near.getColorAt(i, colour);
      out.pieces.push({ g, m: Array.from(e), c: [colour.r, colour.g, colour.b] });
    }
    if (!cap.kitSent) {
      // (once: how many corners and indices each of the batch's pieces has, in the order the game added them, and the batch's look)
      cap.kitSent = true;
      out.kit = [];
      for (let g = 0; ; g++) {
        let range;
        try { range = near.getGeometryRangeAt(g); } catch { break; }
        if (!range || !(range.vertexCount > 0)) break;
        out.kit.push([range.vertexCount, range.indexCount]);
      }
      const m = near.material;
      out.look = { name: m.name || m.type, roughness: m.roughness, metalness: m.metalness, side: m.side, vertexColors: !!m.vertexColors, world: Array.from(near.matrixWorld.elements) };
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// In Node: baking what the page sent into chunks.

const fromB64 = (s, Type) => { if (!s) return null; const b = Buffer.from(s, 'base64'); return new Type(b.buffer, b.byteOffset, b.byteLength / Type.BYTES_PER_ELEMENT); };

class Grow {
  constructor(Type = Float32Array) { this.Type = Type; this.a = new Type(1024); this.n = 0; }
  push(...v) { if (this.n + v.length > this.a.length) { const b = new this.Type(Math.max(this.a.length * 2, this.n + v.length)); b.set(this.a.subarray(0, this.n)); this.a = b; } for (const x of v) this.a[this.n++] = x; }
  get array() { return this.a.subarray(0, this.n); }
}

function linearToSrgb(c) { return c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055; }

/** The shared colour palette is PALETTE x PALETTE texels. */
const PALETTE = 256;


/** k-means over RGB triples (a few iterations from spread seeds), for vertex colours: RealityKit has none. */
function cluster(colours, k) {
  const n = colours.length / 3;
  if (n === 0) return { centres: [], label: new Uint16Array(0) };
  const key = (i) => `${Math.round(colours[i * 3] * 64)},${Math.round(colours[i * 3 + 1] * 64)},${Math.round(colours[i * 3 + 2] * 64)}`;
  const distinct = new Map();
  for (let i = 0; i < n; i++) { const q = key(i); if (!distinct.has(q)) distinct.set(q, i); }
  const label = new Uint16Array(n);
  if (distinct.size <= k) {
    const idx = new Map([...distinct.keys()].map((q, j) => [q, j]));
    const centres = [...distinct.values()].map((i) => [colours[i * 3], colours[i * 3 + 1], colours[i * 3 + 2]]);
    for (let i = 0; i < n; i++) label[i] = idx.get(key(i));
    return { centres, label };
  }
  const seeds = [...distinct.values()];
  let centres = [];
  for (let j = 0; j < k; j++) { const i = seeds[Math.floor((j + 0.5) * seeds.length / k)]; centres.push([colours[i * 3], colours[i * 3 + 1], colours[i * 3 + 2]]); }
  for (let it = 0; it < 8; it++) {
    const sum = centres.map(() => [0, 0, 0, 0]);
    for (let i = 0; i < n; i++) {
      let best = 0, bd = Infinity;
      for (let j = 0; j < centres.length; j++) { const c = centres[j]; const d = (c[0] - colours[i * 3]) ** 2 + (c[1] - colours[i * 3 + 1]) ** 2 + (c[2] - colours[i * 3 + 2]) ** 2; if (d < bd) { bd = d; best = j; } }
      label[i] = best; const s = sum[best]; s[0] += colours[i * 3]; s[1] += colours[i * 3 + 1]; s[2] += colours[i * 3 + 2]; s[3]++;
    }
    centres = centres.map((c, j) => (sum[j][3] ? [sum[j][0] / sum[j][3], sum[j][1] / sum[j][3], sum[j][2] / sum[j][3]] : c));
  }
  return { centres, label };
}

/** Big aggregate meshes (a tile's relief, a district's kerbs) are cut to the corridor triangle by triangle. */
const AGGREGATE_M = 150;
/**
 * Golden Gate Park's ground patches (golden-gate-park/index.js) and its drives' road shoulders
 * (ggp-ground/kerbs.js): the scene draws them from capture-park-ground.mjs's pictures of the game's own
 * park ground shader, which the pack's reading of a material (its colour and photograph) cannot carry,
 * the shoulders in the shapes park-edges.mjs has the game make, so the bake leaves them out.
 */
export const PARK_GROUND = /^Golden Gate Park (park\d|valley|concourse|road shoulders)$/;
/**
 * Jefferson Street's props (wharf-west/jefferson.js: its crab stands, pylons, planters, bollards and lamp banners) are a
 * three.js LOD, the near level within 260 m of the Taylor corner and the far one past it (`lod.addLevel(layer, near ? 0 : 260)`).
 * Each station takes the level its camera chose, so the pack held both, each through the other. The bake keeps the near
 * level, drawn at every distance, and leaves the far one out.
 */
export const JEFFERSON_FAR = /^Wharf west: [^/]*\/Jefferson Street props\/.*, far$/;
/** The near level's meshes that hold the crab stands' triangles: the props, the signs, the stands' lamps. */
export const JEFFERSON_NEAR = /^Wharf west: [^/]*\/Jefferson Street props\/.*Jefferson Street (crab stands, pylons, planters and banners|signs|stand lamps)$/;

/**
 * Jefferson Street's crab stands in the near level's meshes (JEFFERSON_NEAR), as jefferson.js crabStand draws each about its
 * place on the street (jefferson-site.mjs streetPoint, its counter's length along the street and its depth across, its
 * awning out over the pavement, its posts and sign board up to 2.95 m): every triangle whose middle lies in a stand's box
 * is that stand's (`triangleProps`). Its place (`foot`) is the game's item's (crabItem: the street point, on the ground there,
 * turned `PI / 2 - heading`), the ground there the lowest of its triangles' corners, the foot of its counter's sides.
 * Throws if a stand has none, or if anything else of those meshes would be held as one (they stand clear of each other).
 */
export function holdJeffersonStands(objects, geo) {
  const meshes = objects.filter((o) => !o.instanced && JEFFERSON_NEAR.test(o.path));
  if (!meshes.length) return [];
  const depth = weightOf('crab-stand').size[2];
  const stands = CRAB_STANDS.map((s, i) => {
    const [x, z, heading] = streetPoint(s.x, s.off);
    const F = { id: 'crab-stand:' + i, foot: [x, Infinity, z], furnishing: 'jefferson', kind: 'crab-stand', yaw: Math.PI / 2 - heading, drawn: true, slot: 0, triangles: 0 };
    // (jefferson.js frame: along the street (sin, -cos) of its heading, across to the north (fz, -fx))
    const fx = Math.sin(heading), fz = -Math.cos(heading);
    const box = (px, pz) => {
      const dx = px - x, dz = pz - z, a = dx * fx + dz * fz, c = dx * fz - dz * fx;
      return Math.abs(a) <= s.len / 2 + 0.25 && c >= -depth / 2 - 0.35 && c <= depth / 2 + 0.15;
    };
    return { F, box };
  });
  for (const o of meshes) {
    const g = geo(o.geometry), m = o.instances[0].m, p = g.position, ix = g.index;
    o.triangleProps = new Array(Math.floor(ix.length / 3)).fill(null);
    for (let t = 0; t + 2 < ix.length; t += 3) {
      let cx = 0, cz = 0, low = Infinity;
      for (const v of [ix[t] * 3, ix[t + 1] * 3, ix[t + 2] * 3]) {
        cx += m[0] * p[v] + m[4] * p[v + 1] + m[8] * p[v + 2] + m[12];
        cz += m[2] * p[v] + m[6] * p[v + 1] + m[10] * p[v + 2] + m[14];
        low = Math.min(low, m[1] * p[v] + m[5] * p[v + 1] + m[9] * p[v + 2] + m[13]);
      }
      const held = stands.filter(({ box }) => box(cx / 3, cz / 3));
      if (held.length > 1) throw new Error(`a triangle of ${o.name} lies in two crab stands' boxes`);
      if (!held.length) continue;
      const { F } = held[0];
      o.triangleProps[t / 3] = F;
      F.foot[1] = Math.min(F.foot[1], low);
    }
  }
  for (const { F } of stands) if (!Number.isFinite(F.foot[1])) throw new Error(`no triangle of Jefferson Street's near props is ${F.id}'s`);
  return stands.map(({ F }) => F);
}

/** The Ferry Plaza market's one mesh, as promenade/view.js names it (`stall.name='promenade:market'`). */
export const MARKET_MESH = 'promenade/promenade:market';
/**
 * The Ferry Plaza market's stalls in its one mesh (promenade/ferry-stalls.js marketGeometry): a car takes a stall apart,
 * its canopy, its table and the trays on it and the crates beside it each a thing of its own, and the game draws a struck
 * part where it lies, its corners out of the market's mesh (`drawRuns`). The game's own `runs` say whose each corner is:
 * marketGeometry lays the stalls' parts out run by run, in an order that does not hang on where the tents stand, so it is
 * made here again over the same tents at the world's origin, and every triangle of the page's mesh is the part whose run
 * holds its corners. Each part's place (`foot`) is the knocks' item's, as the drive core has it over the people record's
 * tents and the crowd's surface (drive-core.mjs `stallItems`, stallSource): every corner of the page's mesh must stand
 * where the tent's place, turn and that surface put marketGeometry's (to a millimetre). Throws otherwise, or if a part has
 * no triangle, or a triangle's corners lie in two parts.
 */
export function holdMarketParts(objects, geo, core) {
  const o = objects.find((x) => !x.instanced && x.path === MARKET_MESH);
  if (!o || !core) return [];
  const tents = core.stallTents(), items = new Map(core.stallItems().map((it) => [it.key, it]));
  if (!tents.length || !items.size) throw new Error(`the page draws ${MARKET_MESH}, but the drive has no stalls: is the people record this slice's?`);
  const runs = [];
  const local = marketGeometry(tents.map(() => ({ x: 0, z: 0, heading: 0 })), () => 0, runs).attributes.position;
  const g = geo(o.geometry), m = o.instances[0].m, p = g.position, ix = g.index;
  if (g.count !== local.count) throw new Error(`${MARKET_MESH}: the page's mesh has ${g.count} corners, marketGeometry over its ${tents.length} tents ${local.count}`);
  // (each run's tent: its key is stall:<tent>:<part>; the tent's table stands on the crowd's surface at the tent, its base)
  const tentOf = (run) => Number(run.key.split(':')[1]);
  let worst = 0;
  for (const run of runs) {
    const i = tentOf(run), t = tents[i], c = Math.cos(t.heading), s = Math.sin(t.heading);
    if (!items.has(run.key)) throw new Error(`the drive's stalls have no ${run.key}`);
    const base = items.get(`stall:${i}:table`).y;
    for (let v = run.start; v < run.start + run.count; v++) {
      const lx = local.getX(v), ly = local.getY(v), lz = local.getZ(v), k = v * 3;
      const wx = m[0] * p[k] + m[4] * p[k + 1] + m[8] * p[k + 2] + m[12], wy = m[1] * p[k] + m[5] * p[k + 1] + m[9] * p[k + 2] + m[13], wz = m[2] * p[k] + m[6] * p[k + 1] + m[10] * p[k + 2] + m[14];
      worst = Math.max(worst, Math.abs(wx - (t.x + lx * c - lz * s)), Math.abs(wy - (base + ly)), Math.abs(wz - (t.z + lx * s + lz * c)));
    }
  }
  if (worst > 1e-3) throw new Error(`${MARKET_MESH}: a corner stands ${worst.toFixed(4)} m off where marketGeometry puts it over the drive's tents`);
  const parts = new Map();
  for (const run of runs) {
    const it = items.get(run.key);
    parts.set(run.key, { F: { id: run.key, foot: [it.x, it.y, it.z], furnishing: 'market', kind: it.kind, yaw: it.yaw, drawn: true, slot: 0, triangles: 0 }, run });
  }
  const starts = runs.map((r) => r.start);
  const runAt = (v) => { let lo = 0, hi = runs.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= v) lo = mid; else hi = mid - 1; } const r = runs[lo]; return v >= r.start && v < r.start + r.count ? r : null; };
  o.triangleProps = new Array(Math.floor(ix.length / 3)).fill(null);
  const owned = new Set();
  for (let t = 0; t + 2 < ix.length; t += 3) {
    const r = runAt(ix[t]);
    if (!r) continue;
    if (runAt(ix[t + 1]) !== r || runAt(ix[t + 2]) !== r) throw new Error(`a triangle of ${MARKET_MESH} has corners in two stall parts`);
    o.triangleProps[t / 3] = parts.get(r.key).F;
    owned.add(r.key);
  }
  for (const key of parts.keys()) if (!owned.has(key)) throw new Error(`no triangle of ${MARKET_MESH} is ${key}'s`);
  return [...parts.values()].map(({ F }) => F);
}

/**
 * A bike-share station's far model as the page draws it (bike-share-layer.js: the station's `root`, `bike-share-<id>`, holding
 * the clone of `<file>_lod1.glb`'s scene; its dock row and its bikes, each a group of one mesh for each of its materials).
 */
export const BIKE_SHARE_MESH = /^bike-share\/bike-share-(.+)\/Scene\/(bike-station-\d+)\/\2_(base|bikes)_lod1\/\2_\3_lod1_\d+$/;
/** How far along its row a far bike's corner may stand from the close-up model's bike it is taken for. */
export const BIKE_SPLIT_M = 0.45;

/**
 * The bike-share stations a car scatters (bike-share-layer.js, since Dec 24): each bike a thing of the knocks of its own, keyed
 * `bike-share/<station>/<bike>`, and the row of docks one, `bike-share/<station>`. The page draws the far models (FAR_MODELS),
 * the dock row in one mesh and every bike in another: the row's triangles are the row's, and each bike's triangle is the bike's of
 * the close-up model (tools/game-walkers.mjs bikeStationModels: as the layer finds them) that stands nearest it along the row,
 * every corner within BIKE_SPLIT_M of it. Places as the layer's items have them: the row's the station's own (its root's
 * place), a bike's where `localToWorld` puts its close-up node, through the far model's own frame (the far files' nodes carry
 * no turn: checked), which is the station's root. `yaw` the station's, the turn about +y of the root's (three's 'YZX'
 * rotation (0, yaw, tilt): its matrix's third column is (sin yaw, 0, cos yaw)).
 */
export function holdBikeShare(objects, geo, models = bikeStationModels()) {
  const held = new Map(), far = new Map();
  const farFrame = (file) => {
    if (!far.has(file)) {
      const b = readFileSync(new URL(`../../public/models/bike-share/${file}_lod1.glb`, import.meta.url));
      const doc = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString('utf8'));
      const turned = doc.nodes.filter((n) => n.matrix || n.translation || n.rotation || n.scale).map((n) => n.name);
      if (turned.length) throw new Error(`${file}_lod1.glb: ${turned.join(', ')} carry a place or turn of their own, which the bike-share holding takes for none`);
      far.set(file, true);
    }
  };
  for (const o of objects) {
    const hit = !o.instanced && BIKE_SHARE_MESH.exec(o.path);
    if (!hit) continue;
    const [, id, file, part] = hit;
    const nodes = models[file];
    if (!nodes) throw new Error(`no close-up model's nodes for ${file} (${o.path})`);
    farFrame(file);
    const m = o.instances[0].m, yaw = Math.atan2(m[8], m[10]);
    const thing = (key, kind, foot) => {
      let F = held.get(key);
      if (!F) held.set(key, F = { id: key, foot, furnishing: 'bikeShare', kind, yaw, drawn: true, slot: 0, triangles: 0, once: true });
      else if (F.foot.some((v, k) => Math.abs(v - foot[k]) > 1e-9)) throw new Error(`${key} stands at two places in the page`);
      return F;
    };
    const g = geo(o.geometry), p = g.position, ix = g.index;
    o.triangleProps = new Array(Math.floor(ix.length / 3)).fill(null);
    if (part === 'base') { o.triangleProps.fill(thing('bike-share/' + id, 'bike-dock-row', [m[12], m[13], m[14]])); continue; }
    // (each bike's place in the model's frame, through the nodes above it, and its place in the world: `bike.parent.localToWorld`)
    const bikes = nodes.map((n, i) => ({ n, i })).filter(({ n }) => /^bike_\d+$/.test(n.name)).map(({ n, i }) => {
      const chain = new T.Matrix4();
      for (let j = nodes[i].parent; j >= 0; j = nodes[j].parent) chain.premultiply(new T.Matrix4().compose(new T.Vector3(...nodes[j].t), new T.Quaternion(...nodes[j].r), new T.Vector3(...nodes[j].s)));
      const local = new T.Vector3(...n.t).applyMatrix4(chain), world = local.clone().applyMatrix4(new T.Matrix4().fromArray(m));
      return { local, F: thing(`bike-share/${id}/${n.name}`, 'share-bike', [world.x, world.y, world.z]) };
    });
    for (let t = 0; t + 2 < ix.length; t += 3) {
      const cx = (p[ix[t] * 3] + p[ix[t + 1] * 3] + p[ix[t + 2] * 3]) / 3;
      let best = null;
      for (const b of bikes) if (!best || Math.abs(b.local.x - cx) < Math.abs(best.local.x - cx)) best = b;
      for (let v = 0; v < 3; v++) if (Math.abs(p[ix[t + v] * 3] - best.local.x) > BIKE_SPLIT_M) throw new Error(`${o.path}: a triangle stands ${Math.abs(p[ix[t + v] * 3] - best.local.x).toFixed(3)} m along the row from ${best.F.id}, its nearest bike`);
      o.triangleProps[t / 3] = best.F;
    }
  }
  return [...held.values()];
}

/**
 * The café patios' batches as the page draws them (patio-layer.js meshesFor: one InstancedMesh a mesh of a kind's model,
 * `patio-<i>` close up and `patio-lod1-<i>` far, in the layer's group `patio`); FAR_MODELS has the page draw the far ones.
 */
export const PATIO_MESH = /^patio\/patio-(lod1-)?\d+$/;

/**
 * The café patios' sets a car knocks over (patio-layer.js's source of the knockables, since Dec 24): each set a thing to lift
 * out, named by its knock key, the plan's `key`. Every instance of the layer's batches stands where a set of the game's plan
 * (patio-plan.json, the layer's PLAN) does, to 2 cm: the layer's write puts it at
 * `matrix.compose(at.set(item.x, item.y, item.z), rotation, one)`, `rotation` its yaw about +y (elements 0 and 8). A group
 * that comes apart (patio-layer.js findPieces: a `group-` kind but the parklet's umbrellas) would have to be held piece by
 * piece: none stands by the drive, and the capture stops if one does.
 */
export function holdPatios(objects, { corridor = null, plan = JSON.parse(readFileSync(PATIO_PLAN, 'utf8')) } = {}) {
  const held = new Map();
  for (const o of objects) {
    if (!o.instanced || !PATIO_MESH.test(o.path)) continue;
    if (!o.path.includes('/patio-lod1-')) throw new Error(`the page drew the patio's close-up batch ${o.path}: FAR_MODELS no longer has it draw the far ones`);
    for (const inst of o.instances) {
      const m = inst.m;
      if (corridor && !corridor(m[12], m[14])) continue;
      const p = plan.find((q) => Math.abs(q.x - m[12]) < 0.02 && Math.abs(q.z - m[14]) < 0.02);
      if (!p) throw new Error(`the patio's ${o.path} at ${m[12].toFixed(2)}, ${m[14].toFixed(2)} stands where the game's plan has no set`);
      if (/^group-/.test(p.kind) && p.kind !== 'group-parklet-umbrellas') throw new Error(`${p.key}: a patio group that comes apart stands in the capture; hold it piece by piece (patio-layer.js findPieces)`);
      let F = held.get(p.key);
      if (!F) held.set(p.key, F = { id: p.key, foot: [m[12], m[13], m[14]], furnishing: 'patio', kind: p.kind, yaw: Math.atan2(m[8], m[0]), drawn: true, slot: 0, triangles: 0 });
      inst.prop = F;
    }
  }
  return [...held.values()];
}

/** { key: [instances, triangles] }, the most triangles first. */
const byTriangles = (map) => Object.fromEntries([...map.entries()].sort((a, b) => b[1].triangles - a[1].triangles || (a[0] < b[0] ? -1 : 1)).map(([k, c]) => [k, [c.instances, c.triangles]]));

/**
 * `props`: what the game said of each prop (pageProps). `onCourse({ x, z })`: the opening race
 * keeps a kerb car there off its street.
 */
/**
 * A cut-out material counts as stored front and back when at least this share of its triangles
 * have a twin on the same three corners (the other face). The street trees' model leaves: all of them.
 */
export const TWO_FACED_SHARE = 0.9;

/**
 * The cut-out materials the game draws one side of (side 0, three's FrontSide) whose cards its
 * geometry holds twice, front and back, so each side shows once: each geometry's range read once,
 * corners to a tenth of a millimetre. `ranges(o, g)`: an object's material ranges.
 */
export function twoFacedMaterials(objects, materials, geo, ranges) {
  const seen = new Set(), tally = new Map();
  for (const o of objects) {
    const g = geo(o.geometry);
    for (const r of ranges(o, g)) {
      const mid = o.materials[r.materialIndex ?? 0], m = mid ? materials.get(mid) : null;
      if (!m || m.side !== 0 || !(m.alphaTest > 0)) continue;
      const key = `${o.geometry}|${r.start}|${r.count}|${mid}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const c = tally.get(mid) ?? { triangles: 0, twinned: 0 }, got = twinned(g, r.start, r.count);
      c.triangles += got.triangles; c.twinned += got.twinned;
      tally.set(mid, c);
    }
  }
  return new Set([...tally].filter(([, c]) => twoFacedShare(c)).map(([mid]) => mid));
}

/** Whether a tally of triangles and twinned ones (twinned()) is a geometry stored front and back. */
export const twoFacedShare = ({ triangles, twinned: twins }) => triangles > 0 && twins >= TWO_FACED_SHARE * triangles;

/**
 * Of an indexed geometry's triangles (its `position` and `index`, from `start`, `count` indices), how
 * many there are and how many share their three corners (to a tenth of a millimetre) with another.
 */
export function twinned(g, start = 0, count = g.index.length) {
  const corners = new Map(), end = Math.min(g.index.length, start + count);
  const corner = (v) => `${Math.round(g.position[v * 3] * 1e4)},${Math.round(g.position[v * 3 + 1] * 1e4)},${Math.round(g.position[v * 3 + 2] * 1e4)}`;
  for (let t = start; t + 2 < end; t += 3) {
    const k = [corner(g.index[t]), corner(g.index[t + 1]), corner(g.index[t + 2])].sort().join('|');
    corners.set(k, (corners.get(k) ?? 0) + 1);
  }
  const out = { triangles: 0, twinned: 0 };
  for (const n of corners.values()) { out.triangles += n; if (n > 1) out.twinned += n; }
  return out;
}

export function bake(captures, { chunk = CHUNK_M, corridor = null, treeCorridor = corridor, nearChunk = null, nearBand = null, ways = [], props = [], onCourse = null, kerbAway = null, trailSurface = null, looks = null, kit = null, market = null } = {}) {
  const geometries = new Map(), materials = new Map(), textures = new Map();
  const objects = [];
  for (const c of captures) {
    for (const [id, g] of Object.entries(c.geometries)) geometries.set(id, g);
    for (const [id, m] of Object.entries(c.materials)) materials.set(id, m);
    for (const [id, t] of Object.entries(c.textures)) textures.set(id, t);
  }
  // One thing is taken once, whichever station sent it. The page keeps that tally itself (pageCapture
  // `cap.seen`), but a capture resumed with --resume-at is two pages, and the second sends again what
  // the first had: a resumed capture of Dec 30 drew the Hyde pier's fleet, the wharf's deck tops and
  // 1.2 M triangles of the city twice. Keys as the page's, by what the page's ids stand for (a page's
  // geometry and material ids are its own): a mesh by its place, an instance by its name, its
  // materials' names, its geometry's corners, where it stands and which way it faces.
  const TREE_LEVEL = /^(sf:foliage:[^:]+):([0-2]):(bark|leaves)$/;
  const r1 = (x) => Math.round(x * 10) / 10, cm = (x) => Math.round(x * 100), turn = (x) => Math.round(x * 50);
  const taken = new Set();
  let resent = 0;
  for (const c of captures) {
    for (const o of c.objects) {
      if (PARK_GROUND.test(o.path.split('/')[0]) || JEFFERSON_FAR.test(o.path)) continue;
      if (!o.instanced && o.center) {
        const key = `${o.path}|${r1(o.center[0])},${r1(o.center[1])},${r1(o.center[2])}`;
        if (taken.has(key)) { resent++; continue; }
        taken.add(key);
        // (a copy of each object and instance: the bake marks them, and a capture may be baked again)
        objects.push({ ...o, instances: o.instances.map((i) => ({ ...i })) });
        continue;
      }
      const look = TREE_LEVEL.test(o.name) ? '' : o.materials.map((id) => (id ? materials.get(id)?.name ?? '' : '')).join('+');
      const corners = geometries.get(o.geometry)?.count ?? 0;
      const head = `${o.path}|${o.name.replace(/ \d$/, '').replace(TREE_LEVEL, '$1:$3')}|${look}|${corners}`;
      const instances = o.instances.filter(({ m }) => {
        const key = `${head}|${cm(m[12])},${cm(m[13])},${cm(m[14])}|${turn(m[0])},${turn(m[2])},${turn(m[8])},${turn(m[10])}`;
        if (taken.has(key)) return false;
        taken.add(key);
        return true;
      });
      resent += o.instances.length - instances.length;
      if (instances.length) objects.push({ ...o, instances: instances.map((i) => ({ ...i })) });
    }
  }
  // The colours the game's own shaders give its models' materials (capture-shader-looks.mjs: Pier 19's
  // pale mineral coat over the yellow-brown stone scan, 640 Davis's red-brown over the yellow brick, ...):
  // each such material's colour under its look's tint, by its name and colour.
  // (the material's own colour may pass one here, a white one brightened: the part's colour, its vertex or
  // instance colour, takes it back down, and the pack's colour is held within one, fcMaterialOf)
  // (a material whose picture already carries its look, lookPictures, is left as it is)
  const looked = new Set();
  if (looks) for (const [id, m] of materials) {
    const tint = looks.get(lookKeyOf(m.name, m.color));
    if (!tint || m.pictureLook) { if (m.pictureLook) looked.add(m.name); continue; }
    materials.set(id, { ...m, color: m.color.map((c, k) => c * tint[k]), looked: true });
    looked.add(m.name);
  }
  // The Marina trail's paving wears the picture of its own shader's paint (pageTrailSurface) for its
  // scan: the same uvs, the scan's orientation and wrapping, a material of its own by the trail's name.
  const trail = { surface: null, pieces: 0, marks: 0 };
  if (trailSurface) {
    const { png, meta, width, height, painted } = trailSurface;
    textures.set(TRAIL_SURFACE, { w: width, h: height, alpha: false, bytes: png, mime: 'image/png', ...meta, name: TRAIL_SURFACE });
    trail.surface = { width, height, painted, sha256: createHash('sha256').update(Buffer.from(png, 'base64')).digest('hex') };
  }
  for (const o of objects) {
    if (o.name === TRAIL_MARKS.name) trail.marks += o.instances.length;
    if (o.name !== TRAIL_PAVING || !trailSurface) continue;
    trail.pieces++;
    o.materials = o.materials.map((mid) => {
      if (!mid) return mid;
      const id = `${mid}|${TRAIL_SURFACE}`;
      if (!materials.has(id)) materials.set(id, { ...materials.get(mid), name: TRAIL_PAVING, map: TRAIL_SURFACE });
      return id;
    });
  }
  const decoded = new Map();
  const geo = (id) => {
    if (decoded.has(id)) return decoded.get(id);
    const g = geometries.get(id);
    const d = {
      position: fromB64(g.position, Float32Array), normal: fromB64(g.normal, Float32Array), uv: fromB64(g.uv, Float32Array),
      color: fromB64(g.color, Float32Array), index: fromB64(g.index, Uint32Array), count: g.count, groups: g.groups, drawRange: g.drawRange,
    };
    if (!d.index || d.index.length === 0) d.index = Uint32Array.from({ length: d.count }, (_, i) => i);
    if (!d.normal) {
      // three computes these for its own lighting when a file has none; do the same (smooth by index)
      const nrm = new Float32Array(d.count * 3), p = d.position, ix = d.index;
      for (let t = 0; t + 2 < ix.length; t += 3) {
        const a = ix[t] * 3, b = ix[t + 1] * 3, cc = ix[t + 2] * 3;
        const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[cc] - p[a], vy = p[cc + 1] - p[a + 1], vz = p[cc + 2] - p[a + 2];
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        for (const q of [a, b, cc]) { nrm[q] += nx; nrm[q + 1] += ny; nrm[q + 2] += nz; }
      }
      for (let i = 0; i < d.count; i++) { const l = Math.hypot(nrm[i * 3], nrm[i * 3 + 1], nrm[i * 3 + 2]) || 1; nrm[i * 3] /= l; nrm[i * 3 + 1] /= l; nrm[i * 3 + 2] /= l; }
      d.normal = nrm;
    }
    decoded.set(id, d);
    return d;
  };
  // ---- The street props: which captured instances and triangles are each one's own. A captured
  // thing is a prop's when it stands where the game's own build of that prop alone put a thing of
  // the same name (pageProps); a street tree of the foliage layer, when it stands on the tree's record.
  const plain = (name) => name.replace(/ \d$/, '');
  const CELL = 0.25;
  const cells = (v) => { const a = Math.floor((v - PROP_MATCH_M) / CELL), b = Math.floor((v + PROP_MATCH_M) / CELL); return a === b ? [a] : [a, b]; };
  const put = (index, e) => { const k = `${Math.floor(e.x / CELL)},${Math.floor(e.y / CELL)},${Math.floor(e.z / CELL)}`; const list = index.get(k); if (list) list.push(e); else index.set(k, [e]); };
  // Every piece the game put there (two kerbside signs can share a post, piece for piece: the
  // captured post is both's, and belongs to the first by id), the nearest first.
  const find = (index, x, y, z) => {
    const out = [];
    for (const i of cells(x)) for (const j of cells(y)) for (const k of cells(z)) for (const e of index.get(`${i},${j},${k}`) ?? []) {
      const d = Math.hypot(e.x - x, e.y - y, e.z - z);
      if (d <= PROP_MATCH_M) out.push([d, e]);
    }
    return out.sort((a, b) => a[0] - b[0] || (a[1].prop.id < b[1].prop.id ? -1 : a[1].prop.id > b[1].prop.id ? 1 : 0)).map(([, e]) => e);
  };
  const partIndex = new Map(), triangleIndex = new Map(), treeIndex = new Map();
  const asked = [];
  for (const rec of props) {
    if (!rec.built) continue;
    const P = { id: rec.id, foot: rec.foot, entries: [], tree: null, drawn: false, own: false, slot: 0, triangles: 0 };
    for (const [name, x, y, z] of rec.parts) {
      const e = { prop: P, x, y, z, hits: 0 };
      P.entries.push(e);
      const key = plain(name);
      if (!partIndex.has(key)) partIndex.set(key, new Map());
      put(partIndex.get(key), e);
    }
    for (const [name, x, y, z] of rec.triangles) {
      const e = { prop: P, x, y, z, hits: 0 };
      P.entries.push(e);
      if (!triangleIndex.has(name)) triangleIndex.set(name, new Map());
      put(triangleIndex.get(name), e);
    }
    if (rec.tree) {
      // (the tree turns about its own record's place, on the ground the game found under it)
      P.tree = { prop: P, x: rec.tree[0], y: 0, z: rec.tree[1], bark: 0, leaves: 0 };
      P.foot = [rec.tree[0], rec.foot[1], rec.tree[1]];
      put(treeIndex, P.tree);
    }
    asked.push(P);
  }
  let twice = 0;
  for (const o of objects) {
    if (o.instanced && o.path.startsWith(FOLIAGE)) {
      const what = /:(bark|leaves)$/.exec(o.name)?.[1];
      for (const inst of o.instances) {
        const found = what ? find(treeIndex, inst.m[12], 0, inst.m[14]) : [];
        if (found.length) inst.prop = found[0].prop;
        for (const e of found) e[what]++;
      }
    } else if (o.instanced && o.path.startsWith(STREET_DETAIL) && partIndex.has(plain(o.name))) {
      const index = partIndex.get(plain(o.name));
      for (const inst of o.instances) {
        const found = find(index, inst.m[12], inst.m[13], inst.m[14]);
        if (found.length) inst.prop = found[0].prop;
        found.forEach((e, k) => { if (e.hits++ && k === 0) twice++; });
      }
    } else if (!o.instanced && o.path.startsWith(STREET_DETAIL) && triangleIndex.has(o.name)) {
      // a merged mesh (the street-name blades of a cell's corners): triangle by triangle
      const index = triangleIndex.get(o.name), g = geo(o.geometry), m = o.instances[0].m, p = g.position, ix = g.index;
      o.triangleProps = new Array(Math.floor(ix.length / 3)).fill(null);
      for (let t = 0; t + 2 < ix.length; t += 3) {
        const a = ix[t] * 3, b = ix[t + 1] * 3, c = ix[t + 2] * 3;
        const x = (p[a] + p[b] + p[c]) / 3, y = (p[a + 1] + p[b + 1] + p[c + 1]) / 3, z = (p[a + 2] + p[b + 2] + p[c + 2]) / 3;
        const found = find(index, m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]);
        if (found.length) o.triangleProps[t / 3] = found[0].prop;
        found.forEach((e, k) => { if (e.hits++ && k === 0) twice++; });
      }
    }
  }
  // A prop is drawn as the game's own when every piece of it was captured and its foot is within
  // reach of the road (a street tree's, within the trees' reach); one caught in part (at the edge
  // of a station's reach) is left out whole, and the app draws its stand-in there.
  let partial = 0;
  for (const P of asked) {
    const got = P.entries.filter((e) => e.hits > 0).length + (P.tree ? P.tree.bark + P.tree.leaves : 0);
    const whole = P.entries.every((e) => e.hits > 0) && (P.tree ? P.tree.bark > 0 && P.tree.leaves > 0 : P.entries.length > 0);
    const reach = P.tree ? treeCorridor : corridor;
    P.drawn = whole && (!reach || reach(P.foot[0], P.foot[2]));
    if (got && !P.drawn) partial++;
  }
  // ---- The street trees the cab can come near (`nearBand`, NEAR_TREE_BAND_M of the drive's roads):
  // each is a thing held in its chunk's trees node, under its prop's id when it is one of the
  // slice's props and its place's otherwise, so the app can leave its far cards out while it draws
  // the tree at the game's near or close-up level (near-trees.mjs). A tree is the foliage layer's
  // bark and leaves standing on one spot, in one variant. Golden Gate Park's trees within the band
  // are held the same way (variant `park:<species>.<n>`, under their place, `grove@x,z`): the app
  // draws them at the levels the groves give them. (A grove tree's tint is its leaves': the groves
  // tint the leaves and the fill, not the bark.)
  const bandTrees = new Map(), placeNames = new Set();
  let tintsApart = 0, variantsApart = 0;
  if (nearBand) for (const o of objects) {
    const named = o.instanced && o.path.startsWith(FOLIAGE) ? FOLIAGE_TREE.exec(o.name) : null;
    const grove = !named && o.instanced && o.path.startsWith(PARK_TREES) ? GROVE_TREE.exec(o.name) : null;
    if (!named && !grove) continue;
    const [variant, part] = named ? named.slice(1) : [`park:${grove[1]}`, materials.get(o.materials[0])?.name === 'park-tree-leaves' ? 'leaves' : 'bark'];
    if (grove && (!groveVariant(variant) || !/^park-tree-(bark|leaves)$/.test(materials.get(o.materials[0])?.name ?? ''))) throw new Error(`a Golden Gate Park tree the groves do not make: ${o.name}`);
    for (const inst of o.instances) {
      const m = inst.m;
      if (!nearBand(m[12], m[14]) || (inst.prop && !inst.prop.drawn)) continue;
      // (a prop is one tree: a second tree of another kind matched to it a hair away stands on its own)
      const P = inst.prop && (!inst.prop.near || inst.prop.near.variant === variant) ? inst.prop : null;
      if (inst.prop && !P) variantsApart++;
      // (one tree caught by two stations can come twice, a hair apart: the same tree within 2 cm)
      const cx = Math.round(m[12] / 0.05), cz = Math.round(m[14] / 0.05);
      let T = P?.near ? P : null;
      for (let i = -1; i <= 1 && !T; i++) for (let j = -1; j <= 1 && !T; j++) {
        for (const e of bandTrees.get(`${variant}|${cx + i},${cz + j}`) ?? []) if (Math.hypot(e.foot[0] - m[12], e.foot[2] - m[14]) <= PROP_MATCH_M) { T = e; break; }
      }
      if (!T) {
        let id = `${grove ? 'grove' : 'tree'}@${m[12].toFixed(2)},${m[14].toFixed(2)}`;
        if (placeNames.has(id)) id += `/${variant}`;
        placeNames.add(id);
        // (a tree that is none of the slice's props is held under its place: `place`, never knocked)
        T = P ?? { id, foot: [m[12], m[13], m[14]], drawn: true, slot: 0, triangles: 0, place: true };
        T.group = 'trees';
        T.near = { variant, leaves: null, bark: null, tint: null };
        const key = `${variant}|${cx},${cz}`;
        bandTrees.set(key, [...(bandTrees.get(key) ?? []), T]);
      } else if (P && P !== T) throw new Error(`two trees on one spot: ${P.id} and ${T.id}`);
      inst.prop = T;
      T.near[part] = m;
      if (grove && part === 'bark') continue;
      const tint = inst.c ?? [1, 1, 1];
      if (!T.near.tint) T.near.tint = tint;
      else if (tint.some((c, k) => Math.abs(c - T.near.tint[k]) > 1e-4)) tintsApart++;
    }
  }
  const band = [...bandTrees.values()].flat();
  const bandIds = new Set();
  for (const T of band) {
    if (bandIds.has(T.id)) throw new Error(`two band trees named ${T.id}`);
    bandIds.add(T.id);
  }
  // ---- The street's furnishings within reach of the road (LAMP_BATCHES, STONE_BATCH, LIGHT_BATCH):
  // one for each spot a batch's instance stands on, to the centimetre. Its place is the instance's
  // own (a lamp turns about it as it falls: waterfront/falling-lamps.js; a bin's is its base), and
  // its name says what it is and where, to the decimetre.
  const furnished = new Map();
  for (const o of objects) {
    if (!o.instanced) continue;
    const light = lightKind(o.path);
    const what = LAMP_BATCHES[o.path] ? { list: 'lamps', name: 'lamp', style: LAMP_BATCHES[o.path], lift: true }
      : o.path === STONE_BATCH ? { list: 'stones', name: 'stone', lift: false }
        : light ? { list: 'knockables', name: light, kind: light, lift: true } : null;
    if (!what) continue;
    for (const inst of o.instances) {
      const m = inst.m;
      if (corridor && !corridor(m[12], m[14])) continue;
      const key = `${what.name}|${Math.round(m[12] * 100)},${Math.round(m[13] * 100)},${Math.round(m[14] * 100)}`;
      let F = furnished.get(key);
      if (!F) {
        F = { id: `${what.name}@${m[12].toFixed(1)},${m[14].toFixed(1)}`, foot: [m[12], m[13], m[14]], furnishing: what.list, style: what.style, kind: what.kind,
          // (the turn about +y the game gave it: three.js makeRotationY, elements 0 and 8)
          yaw: Math.atan2(m[8], m[0]), drawn: true, slot: 0, triangles: 0 };
        furnished.set(key, F);
      }
      if (what.lift) inst.prop = F;
    }
  }
  // (the kit's: each of its instances that stands where the slice's record has a thing the cab can
  // knock about, of that thing's kind, to 2 cm, is that thing's, named by its knock key; its own turn
  // and place are the instance's, as the kit draws a standing thing: index.js `pos.set(it.x, y, it.z)`)
  const kitThings = (kit?.items ?? []).filter((r) => typeof r[0] === 'string');
  for (const o of objects) {
    if (!o.instanced) continue;
    const model = KIT_BATCH.exec(o.path)?.[1];
    if (!model) continue;
    const kind = model.replaceAll('_', '-');
    for (const inst of o.instances) {
      const m = inst.m;
      if (corridor && !corridor(m[12], m[14])) continue;
      const thing = kitThings.find((r) => r[1] === kind && Math.abs(r[2] - m[12]) < 0.02 && Math.abs(r[3] - m[14]) < 0.02);
      // (without the slice's record, as in a test's capture, the kit's things stay in the chunk's mesh)
      if (!thing) {
        if (kit && KIT_KNOCKED.includes(kind)) throw new Error(`the kit's ${o.path} at ${m[12].toFixed(2)}, ${m[14].toFixed(2)} is none of the things the slice's kit has: export the slice again`);
        continue;
      }
      let F = furnished.get('kit|' + thing[0]);
      if (!F) {
        F = { id: thing[0], foot: [m[12], m[13], m[14]], furnishing: 'kit', kind, yaw: Math.atan2(m[8], m[0]), drawn: true, slot: 0, triangles: 0 };
        furnished.set('kit|' + thing[0], F);
      }
      inst.prop = F;
    }
  }
  // (Jefferson Street's crab stands: a car knocks them loose, core/jefferson.mjs, and the game draws a struck one where it lies,
  // its triangles out of the street's mesh, jefferson.js moveStands; each is a thing to lift out, named by its knock key)
  for (const F of holdJeffersonStands(objects, geo)) furnished.set('jefferson|' + F.id, F);
  // (the Ferry Plaza market's stalls: a car takes one apart, ferry-stalls.js stallSource among the knocks, and the game draws each
  // struck part where it lies, its corners out of the market's mesh; each part is a thing to lift out, named by its knock key.
  // `market`: a drive core over the people record, whose stalls are the knocks' items)
  for (const F of holdMarketParts(objects, geo, market)) furnished.set('market|' + F.id, F);
  // (the bike-share stations: a car scatters the bikes and shoves the row of docks, bike-share-layer.js's items among the knocks, and
  // the game draws each struck one where it lies; each bike and each row is a thing to lift out, named by its knock key)
  for (const F of holdBikeShare(objects, geo)) furnished.set('bikeShare|' + F.id, F);
  // (the café patios' sets: a car knocks one over, patio-layer.js's source among the knocks, and the game draws a struck one where it
  // lies; each is a thing to lift out, named by its knock key)
  for (const F of holdPatios(objects, { corridor })) furnished.set('patio|' + F.id, F);
  const furnishings = [...furnished.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
  furnishings.forEach((F, i) => { if (i && furnishings[i - 1].id === F.id) throw new Error(`two furnishings named ${F.id}`); });
  // ---- The game's street life (KIT_MATERIAL): its kerb cars within reach of the road, each a
  // thing to lift out, and the facade pieces of its ordinary buildings.
  const life = { cars: new Map(), pieces: [], sizes: null, look: null, stations: 0, unplanned: 0, moved: 0 };
  for (const c of captures) {
    const sl = c.streetLife;
    if (!sl) continue;
    life.stations++;
    if (!sl.planned) life.unplanned++;
    life.moved += sl.moved ?? 0;
    for (const car of sl.cars) if (!life.cars.has(car.id)) life.cars.set(car.id, car);
    // (a piece once, as the page's own key has it: a resumed capture's second page sends them again)
    for (const piece of sl.pieces) {
      const e = piece.m, key = `${piece.g}|${cm(e[12])},${cm(e[13])},${cm(e[14])}|${turn(e[0])},${turn(e[2])},${turn(e[8])},${turn(e[10])}`;
      if (taken.has(key)) { resent++; continue; }
      taken.add(key);
      life.pieces.push(piece);
    }
    if (sl.kit) { life.sizes = sl.kit; life.look = sl.look; }
  }
  const kerbCars = [];
  let facadePieces = 0;
  if (life.sizes) {
    // (street-life/index.js createStreetLife: `isCar = (n) => /^car(far)?-/.test(n), pieces = names.filter((n) => !isCar(n))`, the near
    // batch holds the kit's pieces but its cars' bodies, in the kit's order; the page sent each one's size as the batch holds it)
    const kit = buildKit(), names = Object.keys(kit).filter((n) => !/^car(far)?-/.test(n));
    if (JSON.stringify(names.map((n) => [kit[n].vertexCount, kit[n].idx.length])) !== JSON.stringify(life.sizes)) throw new Error('the game\'s street-life batch does not hold the pieces of street-life/kit.mjs in the kit\'s order');
    if (life.look.world.some((v, i) => Math.abs(v - (i % 5 === 0 ? 1 : 0)) > 1e-9)) throw new Error('the game\'s street-life batch is not drawn in the world\'s own frame');
    materials.set(KIT_MATERIAL, { name: life.look.name, type: 'MeshStandardMaterial', color: [1, 1, 1], opacity: 1, roughness: life.look.roughness, metalness: life.look.metalness, emissive: [0, 0, 0],
      map: null, normalMap: null, normalScale: 1, roughnessMap: null, metalnessMap: null, emissiveMap: null, alphaTest: 0, transparent: false, side: life.look.side, vertexColors: !!life.look.vertexColors, clearcoat: 0, basic: false });
    const pieces = new Map();
    const piece = (path, name) => {
      const key = `${path}|${name}`;
      if (pieces.has(key)) return pieces.get(key);
      const id = `street-life:${name}`, k = kit[name];
      if (!decoded.has(id)) {
        const color = new Float32Array(k.vertexCount * 4).fill(1);
        for (let i = 0; i < k.vertexCount; i++) for (let j = 0; j < 3; j++) color[i * 4 + j] = k.col[i * 3 + j];
        // (`paint`: where the instance's colour shows, vert())
        decoded.set(id, { position: Float32Array.from(k.pos), normal: Float32Array.from(k.nrm), uv: null, color, paint: Float32Array.from(k.paint), index: Uint32Array.from(k.idx), count: k.vertexCount, groups: [], drawRange: [0, null] });
      }
      const o = { path, name, instanced: true, radius: 0, center: null, geometry: id, materials: [KIT_MATERIAL], instances: [] };
      pieces.set(key, o);
      objects.push(o);
      return o;
    };
    for (const planned of [...life.cars.values()].sort((a, b) => (a.id < b.id ? -1 : 1))) {
      if (corridor && !corridor(planned.x, planned.z)) continue;
      // (one the game keeps off its kerb on every drive is never drawn: main.js clearKerbCars, the slice's `kerbClear`)
      if (kerbAway?.(planned)) continue;
      if (!kit[planned.piece]) throw new Error(`a kerb car of a piece the kit does not have: ${planned.piece}`);
      // (the record's numbers, to the micrometre, are the ones it is drawn by)
      const car = { id: planned.id, type: planned.type, piece: planned.piece, ...Object.fromEntries(['x', 'y', 'z', 'angle', 'pitch', 'roll', 'half', 'r', 'sx', 'sy', 'sz'].map((k) => [k, round6(planned[k])])),
        ...(Number.isFinite(planned.height) ? { height: round6(planned.height) } : {}), color: planned.color.map((v) => Math.round(v * 1e4) / 1e4) };
      // (street-life/index.js put: a car is drawn the fleet's lift over its place)
      const y = round6(car.y + fleetDrawLift(car.x, car.z));
      const K = { id: `kerb:${car.id}`, foot: [car.x, y, car.z], drawn: true, slot: 0, triangles: 0, kerb: true, group: onCourse?.(car) ? 'kerb-course' : 'kerb', car };
      kerbCars.push(K);
      piece(KERB_PATH, car.piece).instances.push({ m: composeYXZ(car.x, y, car.z, car.pitch, car.angle, car.roll, car.sx, car.sy, car.sz), c: car.color, prop: K });
    }
    for (const drawn of life.pieces) {
      const name = names[drawn.g];
      if (!name) throw new Error(`a street-life piece the kit does not have: ${drawn.g}`);
      // (the batch's cars, and the patches under those the game draws as whole models, are the records above)
      if (/^car/.test(name)) continue;
      if (corridor && !corridor(drawn.m[12], drawn.m[14])) continue;
      piece(FACADE_PATH, name).instances.push({ m: drawn.m, c: drawn.c });
      facadePieces++;
    }
  }
  kerbCars.forEach((K, i) => { if (i && kerbCars[i - 1].id === K.id) throw new Error(`two kerb cars named ${K.id}`); });
  // (a number for each thing the app can lift out: every baked triangle carries its own's, or 0)
  const liftable = [...asked.filter((P) => P.drawn), ...band.filter((T) => !T.entries), ...furnishings.filter((F) => F.furnishing !== 'stones'), ...kerbCars].sort((a, b) => (a.id < b.id ? -1 : 1));
  liftable.forEach((P, i) => { P.slot = i + 1; });
  let droppedTriangles = 0;
  const chunkOf = (x, z) => `${Math.floor(x / chunk)}_${Math.floor(z / chunk)}`;
  // buckets: chunk -> material -> geometry streams (with a colour factor per vertex, and whose each
  // triangle is). The triangles of things the app can lift out go in streams of their own (`held`),
  // so the mesh it builds again after a knock holds nothing else.
  const buckets = new Map();
  const bucket = (ck, mid, held) => {
    let byMat = buckets.get(ck); if (!byMat) buckets.set(ck, (byMat = new Map()));
    const key = held ? `${mid}|${held}` : mid;
    let b = byMat.get(key); if (!b) byMat.set(key, (b = { mid, held, pos: new Grow(), nrm: new Grow(), uv: new Grow(), col: new Grow(), idx: new Grow(Uint32Array), own: new Grow(Uint32Array), hasUv: false }));
    return b;
  };
  let triangles = 0, instances = 0, skipped = 0, uncoloured = 0;
  // A mesh the game builds again round its camera repeats the last station's triangles: the
  // buildings' relief is the nearest 36 buildings' (building-character.ts BuildingDetailLayer), so
  // two stations 100 m apart sent most of one street's relief twice (42% of its triangles, 1.7 M,
  // drawn twice over until Dec 22). A merged mesh's triangle (none of a prop's) is taken once: by its
  // kind, its material and its corners, to the millimetre.
  const takenMerged = new Set(), kindIndex = new Map();
  let repeatedTriangles = 0;
  const counts = new Map(), detail = new Map();
  const tally = (map, key, tris) => { const c = map.get(key) ?? { instances: 0, triangles: 0 }; c.instances++; c.triangles += tris; map.set(key, c); };
  for (const o of objects) {
    const g = geo(o.geometry);
    const ranges = g.groups.length ? g.groups : [{ start: 0, count: g.index.length, materialIndex: 0 }];
    // (a street tree or a park tree stands within the trees' own reach of the route, FAR_TREES_M)
    const lane = o.instanced && (o.path.startsWith(FOLIAGE) || o.path.startsWith(PARK_TREES)) ? treeCorridor : corridor;
    for (const inst of o.instances) {
      const m = inst.m;
      // (a mesh that holds props' pieces is taken triangle by triangle too: each is its prop's, or its own place's)
      const aggregate = !o.instanced && (o.radius > AGGREGATE_M || !!o.triangleProps);
      const centre = o.instanced || !o.center ? [m[12], m[13], m[14]] : o.center;
      const P = inst.prop ?? null;
      if (P && !P.drawn) { droppedTriangles += ranges.reduce((n, r) => n + Math.max(0, Math.floor((Math.min(g.index.length, r.start + r.count) - r.start) / 3)), 0); continue; }
      if (lane && !aggregate && !P && !lane(centre[0], centre[2])) { skipped++; continue; }
      instances++;
      const before = triangles;
      const det = m[0] * (m[5] * m[10] - m[6] * m[9]) - m[4] * (m[1] * m[10] - m[2] * m[9]) + m[8] * (m[1] * m[6] - m[2] * m[5]);
      // normal matrix: inverse transpose of the upper 3x3
      const a00 = m[0], a01 = m[1], a02 = m[2], a10 = m[4], a11 = m[5], a12 = m[6], a20 = m[8], a21 = m[9], a22 = m[10];
      const id = det || 1;
      const n00 = (a11 * a22 - a12 * a21) / id, n01 = (a12 * a20 - a10 * a22) / id, n02 = (a10 * a21 - a11 * a20) / id;
      const n10 = (a02 * a21 - a01 * a22) / id, n11 = (a00 * a22 - a02 * a20) / id, n12 = (a01 * a20 - a00 * a21) / id;
      const n20 = (a01 * a12 - a02 * a11) / id, n21 = (a02 * a10 - a00 * a12) / id, n22 = (a00 * a11 - a01 * a10) / id;
      // (a prop's pieces all go to the chunk its foot stands in, so one chunk holds the whole of it)
      const home = P ? chunkOf(P.foot[0], P.foot[2]) : chunkOf(centre[0], centre[2]);
      for (const r of ranges) {
        const mid = o.materials[r.materialIndex ?? 0];
        if (!mid) continue;
        const mat = materials.get(mid);
        const tex = mat.map ? textures.get(mat.map) : (mat.normalMap ? textures.get(mat.normalMap) : null);
        const tm = tex?.matrix ?? null;
        const flip = tex ? tex.flipY === false : false;
        const flipWinding = (det < 0) !== (mat.side === 1);
        // (the buildings' relief goes in its chunk's relief node: RELIEF_MATERIAL)
        const relief = mat.name === RELIEF_MATERIAL;
        if (!kindIndex.has(`${o.path}|${mid}`)) kindIndex.set(`${o.path}|${mid}`, kindIndex.size);
        const kind = `${kindIndex.get(`${o.path}|${mid}`)}`;
        const end = Math.min(g.index.length, r.start + r.count);
        // one vertex table per chunk this range lands in (an aggregate spreads over several), held or not
        const into = new Map();
        const sink = (ck, held) => {
          const key = held ? `${ck}|${held}` : ck;
          let s = into.get(key);
          if (!s) { const b = bucket(ck, mid, held); into.set(key, (s = { b, remap: new Map(), base: b.pos.n / 3 })); }
          return s;
        };
        const vert = (s, vi) => {
          let j = s.remap.get(vi);
          if (j !== undefined) return j;
          const b = s.b;
          j = s.base + s.remap.size; s.remap.set(vi, j);
          const p = g.position, x = p[vi * 3], y = p[vi * 3 + 1], z = p[vi * 3 + 2];
          b.pos.push(m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]);
          const nx = g.normal[vi * 3], ny = g.normal[vi * 3 + 1], nz = g.normal[vi * 3 + 2];
          let wx = n00 * nx + n10 * ny + n20 * nz, wy = n01 * nx + n11 * ny + n21 * nz, wz = n02 * nx + n12 * ny + n22 * nz;
          const l = Math.hypot(wx, wy, wz) || 1; wx /= l; wy /= l; wz /= l;
          b.nrm.push(wx, wy, wz);
          if (g.uv) {
            let u = g.uv[vi * 2], w = g.uv[vi * 2 + 1];
            if (tm) { const u2 = tm[0] * u + tm[3] * w + tm[6], w2 = tm[1] * u + tm[4] * w + tm[7]; u = u2; w = w2; }
            b.uv.push(u, flip ? 1 - w : w); b.hasUv = true;
          } else b.uv.push(0, 0);
          let cr = 1, cg = 1, cb = 1;
          if (mat.vertexColors && g.color) { cr = g.color[vi * 4]; cg = g.color[vi * 4 + 1]; cb = g.color[vi * 4 + 2]; }
          if (inst.c && g.paint) {
            // (street-life/index.js streetLifeMaterial: `mix( vec3( 1.0 ), getBatchingColor(...).rgb, fcPaint )`)
            const k = g.paint[vi];
            cr *= 1 + (inst.c[0] - 1) * k; cg *= 1 + (inst.c[1] - 1) * k; cb *= 1 + (inst.c[2] - 1) * k;
          } else if (inst.c) { cr *= inst.c[0]; cg *= inst.c[1]; cb *= inst.c[2]; }
          // (a vertex the colour attribute does not reach, or a colour that is not a number: no tint, as
          // a material's own colour; one such once made a material of no colour at all, which the app's
          // reader refuses: Dec 18, a few triangles near Presidio Heights)
          if (!(Number.isFinite(cr) && Number.isFinite(cg) && Number.isFinite(cb))) { cr = cg = cb = 1; uncoloured++; }
          b.col.push(cr, cg, cb);
          return j;
        };
        for (let t = r.start; t + 2 < end; t += 3) {
          let ck = home;
          const T = o.triangleProps?.[Math.floor(t / 3)] ?? null;
          if (T && !T.drawn) { droppedTriangles++; continue; }
          if (T) ck = chunkOf(T.foot[0], T.foot[2]);
          else if (aggregate) {
            const p = g.position, a = g.index[t] * 3, bb = g.index[t + 1] * 3, c3 = g.index[t + 2] * 3;
            const wxz = (x, y, z) => [m[0] * x + m[4] * y + m[8] * z + m[12], m[2] * x + m[6] * y + m[10] * z + m[14]];
            const A = wxz(p[a], p[a + 1], p[a + 2]), B = wxz(p[bb], p[bb + 1], p[bb + 2]), C = wxz(p[c3], p[c3 + 1], p[c3 + 2]);
            let at = [(A[0] + B[0] + C[0]) / 3, (A[1] + B[1] + C[1]) / 3];
            if (corridor && !corridor(at[0], at[1])) {
              // (a big triangle, a pier shed's whole side, kept where any of it is within reach: its middle
              // may lie far out on the pier while its end faces the street; filed under the first such place)
              const span = Math.max(Math.hypot(B[0] - A[0], B[1] - A[1]), Math.hypot(C[0] - B[0], C[1] - B[1]), Math.hypot(A[0] - C[0], A[1] - C[1]));
              const n = Math.min(64, Math.ceil(span / CORRIDOR_CELL_M));
              at = null;
              for (let i = 0; i <= n && !at; i++) for (let j = 0; i + j <= n && !at; j++) {
                const u = i / n, v = j / n, w = 1 - u - v, x = u * A[0] + v * B[0] + w * C[0], z = u * A[1] + v * B[1] + w * C[1];
                if (corridor(x, z)) at = [x, z];
              }
              if (!at) continue;
            }
            ck = chunkOf(at[0], at[1]);
          }
          // (and a held thing's own triangle that its mesh repeats, where the thing asks it, `once`: the bike-share stations' far model
          // has 592 of its triangles twice, corner for corner, which their merged mesh took once before the bikes were held apart)
          if (!o.instanced && (!T || T.once) && !P) {
            const p = g.position;
            let key = kind;
            for (const v of [g.index[t] * 3, g.index[t + 1] * 3, g.index[t + 2] * 3]) {
              const vx = p[v], vy = p[v + 1], vz = p[v + 2];
              key += `|${Math.round((m[0] * vx + m[4] * vy + m[8] * vz + m[12]) * 1000)},${Math.round((m[1] * vx + m[5] * vy + m[9] * vz + m[13]) * 1000)},${Math.round((m[2] * vx + m[6] * vy + m[10] * vz + m[14]) * 1000)}`;
            }
            if (takenMerged.has(key)) { repeatedTriangles++; continue; }
            takenMerged.add(key);
          }
          if (T) T.triangles++;
          const slot = (T ?? P)?.slot ?? 0;
          const s = sink(ck, slot > 0 ? (T ?? P).group ?? 'held' : relief ? 'relief' : null);
          s.b.own.push(slot);
          const i0 = vert(s, g.index[t]), i1 = vert(s, g.index[t + 1]), i2 = vert(s, g.index[t + 2]);
          if (flipWinding) s.b.idx.push(i0, i2, i1); else s.b.idx.push(i0, i1, i2);
          triangles++;
        }
      }
      if (P) P.triangles += triangles - before;
      tally(counts, o.path.split('/').slice(0, 2).join('/'), triangles - before);
      tally(detail, `${o.path}|${o.name}`, triangles - before);
    }
  }
  // materials and images for the file
  const images = [], imageIndex = new Map();
  const image = (id) => {
    if (!id || !textures.has(id)) return null;
    if (!imageIndex.has(id)) { const t = textures.get(id); imageIndex.set(id, images.length); images.push({ bytes: Buffer.from(t.bytes, 'base64'), mime: t.mime, name: t.name || id.slice(0, 8) }); }
    return imageIndex.get(id);
  };
  // the cut cards the game stores front and back and draws one side of each (twoFacedMaterials)
  const twoFaced = twoFacedMaterials(objects, materials, geo, (o, g) => (g.groups.length ? g.groups : [{ start: 0, count: g.index.length, materialIndex: 0 }]));
  // A material per source material and colour, shared by every source material that comes out the
  // same (the game clones materials freely): fewer materials, and fewer parts once a chunk merges them.
  const fcMaterials = [], fcIndex = new Map(), fcContent = new Map(), fcNames = [];
  const fcMaterial = (mid, colour) => {
    const key = `${mid}|${colour.map((c) => c.toFixed(3)).join(',')}`;
    if (fcIndex.has(key)) return fcIndex.get(key);
    const m = materials.get(mid);
    const out = fcMaterialOf(m, m.map ? textures.get(m.map) : null, colour, image, { twoFaced: twoFaced.has(mid) });
    const { name, ...look } = out;
    const content = JSON.stringify(look);
    if (!fcContent.has(content)) { fcContent.set(content, fcMaterials.length); fcMaterials.push(out); fcNames.push(new Set()); }
    fcIndex.set(key, fcContent.get(content));
    fcNames[fcIndex.get(key)].add(m.name);
    return fcIndex.get(key);
  };
  // Untextured opaque materials draw their colours from one shared palette image instead: each
  // triangle samples one texel (its colour: material colour times its vertices' and instance's
  // colours), so a chunk needs one part per surface look (roughness, metal, sides, glow) however
  // many colours and source materials it holds. RealityKit draws a part per material; this keeps
  // the headset's draw count down.
  const paletteable = (m) => !m.map && !m.normalMap && !m.roughnessMap && !m.metalnessMap && !m.emissiveMap && !m.transparent && !(m.alphaTest > 0);
  const palette = { colours: new Map(), image: -1 };
  const paletteTexel = (r, g, b) => {
    // 8-bit sRGB in steps of 4 (the palette image's encoding)
    const q = (c) => Math.min(252, Math.round(linearToSrgb(Math.min(1, Math.max(0, c))) * 255 / 4) * 4);
    const key = (q(r) << 16) | (q(g) << 8) | q(b);
    let i = palette.colours.get(key);
    if (i === undefined) {
      i = palette.colours.size;
      if (i >= PALETTE * PALETTE) throw new Error('scenery palette full');
      palette.colours.set(key, i);
    }
    return i;
  };
  const paletteMaterial = (mid) => {
    const m = materials.get(mid);
    if (palette.image < 0) { palette.image = images.length; images.push({ bytes: null, mime: 'image/png', name: 'palette' }); }
    const q = (x) => Math.round(x * 10) / 10;
    const glow = m.basic ? [0.6, 0.6, 0.6] : m.emissive.some((e) => e > 0) ? m.emissive.map((e) => Math.round(e * 100) / 100) : null;
    const out = {
      name: 'palette', base: [1, 1, 1, 1], baseTex: palette.image, filter: 'nearest', wrap: 'clamp',
      metallic: m.basic ? 0 : q(m.metalness), roughness: m.basic ? 1 : q(m.roughness),
      ...(glow ? { emissive: glow, ...(m.basic ? { emissiveTex: palette.image } : {}) } : {}),
      ...(m.side === 2 ? { doubleSided: true } : {}),
      ...(m.clearcoat > 0 ? { clearcoat: q(m.clearcoat) } : {}),
    };
    const content = JSON.stringify(out);
    if (!fcContent.has(content)) { fcContent.set(content, fcMaterials.length); fcMaterials.push(out); fcNames.push(new Set()); }
    const index = fcContent.get(content);
    fcNames[index].add(m.name);
    return index;
  };
  const lookKeys = new Map();
  const lookOf = (index) => {
    if (!lookKeys.has(index)) {
      const { name, base, ...look } = fcMaterials[index];
      // (the palette's colours are its texels, and a glowing material's glow follows its colour: both stay as they are)
      lookKeys.set(index, look.filter === 'nearest' || look.emissive ? null : JSON.stringify(look) + '|' + base[3]);
    }
    return lookKeys.get(index);
  };
  /**
   * Small parts of a chunk take a near tint's material (COLOUR_TRIANGLES, TINT_NEAR). Among the
   * parts of one look, held or not, from the tint with the most triangles down: a small tint joins
   * the nearest of the tints kept so far when one is near, and is kept itself when none is. So a
   * tint that is kept keeps its colour, and one that joins is drawn in a near colour of more
   * triangles than its own. Golden Gate Park's trees keep at most `parkTints` tints of a look (the
   * largest), the rest joining the nearest of those however far: each of the park's species and
   * levels brings its own colours, and a wood of them is otherwise thirty parts a chunk.
   */
  const shareTints = (parts, parkTints = MAX_COLOURS_FAR) => {
    const groups = new Map();
    for (const p of parts) {
      if (!p.indices.length) continue;
      const look = lookOf(p.material);
      if (look === null) continue;
      const key = look + '|' + (p.held || '');
      if (!groups.has(key)) groups.set(key, new Map());
      const tints = groups.get(key);
      if (!tints.has(p.material)) tints.set(p.material, { material: p.material, seen: fcMaterials[p.material].base.slice(0, 3).map((c) => linearToSrgb(Math.min(1, Math.max(0, c)))), triangles: 0, parts: [] });
      const tint = tints.get(p.material);
      tint.triangles += p.indices.length / 3;
      tint.parts.push(p);
    }
    for (const tints of groups.values()) {
      if (tints.size < 2) continue;
      const kept = [];
      for (const tint of [...tints.values()].sort((x, y) => y.triangles - x.triangles || x.material - y.material)) {
        let near = null, least = TINT_NEAR;
        if (tint.triangles < COLOUR_TRIANGLES) for (const k of kept) {
          const d = Math.hypot(k.seen[0] - tint.seen[0], k.seen[1] - tint.seen[1], k.seen[2] - tint.seen[2]);
          if (d < least) { least = d; near = k; }
        }
        if (!near) { kept.push(tint); continue; }
        for (const p of tint.parts) p.material = near.material;
      }
      if (kept.length <= parkTints || !PARK_TREE_LOOK.test(fcMaterials[kept[0].material].name)) continue;
      const keep = kept.slice(0, parkTints);
      for (const tint of kept.slice(parkTints)) {
        let near = keep[0], least = Infinity;
        for (const k of keep) {
          const d = Math.hypot(k.seen[0] - tint.seen[0], k.seen[1] - tint.seen[1], k.seen[2] - tint.seen[2]);
          if (d < least) { least = d; near = k; }
        }
        for (const p of tint.parts) p.material = near.material;
      }
    }
  };
  /** One part per material in a chunk (`own`: whose each of a part's triangles is, in their order). */
  const mergeParts = (parts) => {
    const byMaterial = new Map();
    for (const p of parts) { if (!p.indices.length) continue; const key = p.material * HELD_GROUPS.length + HELD_GROUPS.indexOf(p.held || null), list = byMaterial.get(key) ?? []; list.push(p); byMaterial.set(key, list); }
    return [...byMaterial.entries()].sort((a, b) => a[0] - b[0]).map(([, list]) => {
      const material = list[0].material;
      if (list.length === 1) return list[0];
      const uvs = list.some((p) => p.uvs);
      const pos = new Grow(), nrm = new Grow(), uv = new Grow(), idx = new Grow(Uint32Array), own = new Grow(Uint32Array);
      for (const p of list) {
        const base = pos.n / 3;
        for (const x of p.positions) pos.push(x);
        for (const x of p.normals) nrm.push(x);
        if (uvs) { if (p.uvs) for (const x of p.uvs) uv.push(x); else for (let i = 0; i < p.positions.length / 3; i++) uv.push(0, 0); }
        for (const i of p.indices) idx.push(base + i);
        for (const w of p.own) own.push(w);
      }
      return { material, held: list[0].held, positions: pos.array, normals: nrm.array, uvs: uvs ? uv.array : null, indices: idx.array, own: own.array };
    });
  };
  const nodes = [], farChunks = [];
  let stretches = 0;
  for (const ck of [...buckets.keys()].sort()) {
    const parts = [];
    const [ci, cj] = ck.split('_').map(Number);
    const far = !!nearChunk && !nearChunk((ci + 0.5) * chunk, (cj + 0.5) * chunk);
    if (far) farChunks.push(`scenery:${ck}`);
    for (const [, b] of [...buckets.get(ck).entries()].sort((a, b2) => (a[0] < b2[0] ? -1 : 1))) {
      const { mid, held } = b;
      const pos = b.pos.array, nrm = b.nrm.array, uv = b.uv.array, col = b.col.array, idx = b.idx.array, own = b.own.array;
      const source = materials.get(mid);
      // (Golden Gate Park's trees are a wood, not a row: each of its looks takes the far trees' few
      // tints wherever it is, and shareTints keeps a chunk to that many of a look in all)
      const tints = far || PARK_TREE_LOOK.test(source.name) ? MAX_COLOURS_FAR : MAX_COLOURS;
      if (paletteable(source)) {
        const p = { map: new Map(), pos: new Grow(), nrm: new Grow(), uv: new Grow(), idx: new Grow(Uint32Array) };
        const [mr, mg, mb] = source.color;
        for (let t = 0; t < idx.length; t += 3) {
          const a = idx[t] * 3, b2 = idx[t + 1] * 3, c3 = idx[t + 2] * 3;
          const texel = paletteTexel(mr * (col[a] + col[b2] + col[c3]) / 3, mg * (col[a + 1] + col[b2 + 1] + col[c3 + 1]) / 3, mb * (col[a + 2] + col[b2 + 2] + col[c3 + 2]) / 3);
          const u = ((texel % PALETTE) + 0.5) / PALETTE, v = 1 - (Math.floor(texel / PALETTE) + 0.5) / PALETTE;
          for (let k = 0; k < 3; k++) {
            const vi = idx[t + k], key = vi * PALETTE * PALETTE + texel;
            let j = p.map.get(key);
            if (j === undefined) { j = p.pos.n / 3; p.map.set(key, j); p.pos.push(pos[vi * 3], pos[vi * 3 + 1], pos[vi * 3 + 2]); p.nrm.push(nrm[vi * 3], nrm[vi * 3 + 1], nrm[vi * 3 + 2]); p.uv.push(u, v); }
            p.idx.push(j);
          }
        }
        // (a triangle in, a triangle out, in order: `own` holds as it is)
        parts.push({ material: paletteMaterial(mid), held, positions: p.pos.array, normals: p.nrm.array, uvs: p.uv.array, indices: p.idx.array, own });
        continue;
      }
      const { centres: raw, label } = cluster(col, tints);
      // (quantised, so chunks share materials: 1/32 steps in linear light)
      const centres = raw.map((c) => c.map((x) => Math.round(x * 32) / 32));
      if (centres.length <= 1) {
        parts.push({ material: fcMaterial(mid, centres[0] ?? [1, 1, 1]), held, positions: pos, normals: nrm, uvs: b.hasUv ? uv : null, indices: idx, own });
        continue;
      }
      // one part per colour: a triangle takes its first vertex's colour
      const per = centres.map(() => ({ map: new Map(), pos: new Grow(), nrm: new Grow(), uv: new Grow(), idx: new Grow(Uint32Array), own: new Grow(Uint32Array) }));
      for (let t = 0; t < idx.length; t += 3) {
        const p = per[label[idx[t]]];
        p.own.push(own[t / 3]);
        for (let k = 0; k < 3; k++) {
          const vi = idx[t + k];
          let j = p.map.get(vi);
          if (j === undefined) { j = p.pos.n / 3; p.map.set(vi, j); p.pos.push(pos[vi * 3], pos[vi * 3 + 1], pos[vi * 3 + 2]); p.nrm.push(nrm[vi * 3], nrm[vi * 3 + 1], nrm[vi * 3 + 2]); p.uv.push(uv[vi * 2], uv[vi * 2 + 1]); }
          p.idx.push(j);
        }
      }
      per.forEach((p, j) => { if (p.idx.n) parts.push({ material: fcMaterial(mid, centres[j]), held, positions: p.pos.array, normals: p.nrm.array, uvs: b.hasUv ? p.uv.array : null, indices: p.idx.array, own: p.own.array }); });
    }
    // The props and furnishings of this chunk the app can lift out: each one's foot and, part by
    // part, the stretches of indices ([part, first index, how many]) that are its own triangles.
    shareTints(parts, far ? 1 : MAX_COLOURS_FAR);
    const merged = mergeParts(parts), lifted = new Map();
    merged.forEach((part, k) => {
      const own = part.own;
      for (let t = 0; t < own.length;) {
        let end = t + 1;
        while (end < own.length && own[end] === own[t]) end++;
        if (own[t]) { const P = liftable[own[t] - 1]; if (!lifted.has(P)) lifted.set(P, []); lifted.get(P).push([k, t * 3, (end - t) * 3]); stretches++; }
        t = end;
      }
    });
    // The parts that hold them (those triangles were kept apart: `held`) go in a node under the
    // chunk's, so the mesh the app builds again when one is knocked out is theirs alone and not
    // the whole street's. A material that both a liftable thing and the rest of the chunk wear
    // is two parts to draw, one in each node. The kerb cars have nodes of their own (HELD_NODES).
    nodes.push({ name: `scenery:${ck}`, parts: merged.filter((p) => !p.held) });
    const parent = nodes.length - 1;
    for (const [group, suffix] of Object.entries(HELD_NODES)) {
      const mine = merged.map((p, k) => (p.held === group ? k : -1)).filter((k) => k >= 0);
      if (!mine.length) continue;
      const place = new Map(mine.map((k, i) => [k, i]));
      const held = [...lifted.entries()].filter(([P]) => (P.group ?? 'held') === group).sort((a, b) => (a[0].id < b[0].id ? -1 : 1))
        .map(([P, ranges]) => ({ id: P.id, foot: P.foot.map(round6), ranges: ranges.map(([k, first, count]) => [place.get(k), first, count]) }));
      // (a trees node is drawn by the app's own low-level mesh, which makes no tangents of its own:
      // the parts whose look has a normal picture carry them, as the near trees do)
      if (group === 'trees') for (const k of mine) {
        const part = merged[k];
        if (part.uvs && fcMaterials[part.material].normalTex != null) part.tangents = computeTangents(part.positions, part.normals, part.uvs, part.indices);
      }
      // (a relief node holds nothing to lift: it is drawn near the cab only, RELIEF_NEAR_M)
      nodes.push({ name: `scenery:${ck}:${suffix}`, parent, parts: mine.map((k) => merged[k]), ...(group === 'relief' ? {} : { extras: { props: held } }) });
    }
  }
  fcMaterials.forEach((m, i) => { m.name = (m.name === 'palette' ? 'palette: ' : '') + [...fcNames[i]].sort().join(', '); });
  // (a tint that gave all its parts to a shared one is no longer drawn: the file lists the materials in use)
  const inUse = [...new Set(nodes.flatMap((n) => n.parts.map((p) => p.material)))].sort((a, b) => a - b);
  const renumbered = new Map(inUse.map((index, i) => [index, i]));
  for (const n of nodes) for (const p of n.parts) p.material = renumbered.get(p.material);
  const drawnMaterials = inUse.map((index) => fcMaterials[index]);
  if (palette.image >= 0) {
    const rgb = new Uint8Array(PALETTE * PALETTE * 3);
    for (const [key, i] of palette.colours) rgb.set([key >> 16, (key >> 8) & 255, key & 255], i * 3);
    images[palette.image].bytes = encodePNG(PALETTE, PALETTE, 3, rgb);
  }
  // The near trees (near-trees.mjs): each band tree's record, its variant's near and close-up
  // models, and the colours their triangles are drawn in. (The source materials of each variant's
  // bark and leaves are those the captured far trees wear: the game's layer gives every level of a
  // variant the same ones.)
  const treeLooks = new Map();
  for (const o of objects) {
    const named = o.instanced && o.path.startsWith(FOLIAGE) ? FOLIAGE_TREE.exec(o.name) : null;
    const grove = !named && o.instanced && o.path.startsWith(PARK_TREES) ? GROVE_TREE.exec(o.name) : null;
    if ((!named && !grove) || !o.materials[0]) continue;
    const [variant, part] = named ? named.slice(1) : [`park:${grove[1]}`, materials.get(o.materials[0])?.name === 'park-tree-leaves' ? 'leaves' : 'bark'];
    const look = treeLooks.get(variant) ?? {};
    look[part] ??= o.materials[0];
    treeLooks.set(variant, look);
  }
  const nearTrees = band.length ? bakeNearTrees(band, { materials, textures, treeLooks, ways }) : null;
  if (nearTrees) Object.assign(nearTrees.manifest, { tintsApart, variantsApart });
  const drawn = asked.filter((P) => P.drawn);
  const propStats = {
    asked: props.length, built: asked.length, drawn: drawn.map((P) => P.id).sort(),
    // (`liftable`: the app can lift them out of their chunk and tip them over; a prop that shares
    // every piece with another, two signs on one post, leaves them to that one)
    liftable: liftable.filter((P) => P.triangles > 0 && !P.furnishing && !P.kerb && !P.place).map((P) => P.id), stretches,
    triangles: drawn.reduce((n, P) => n + P.triangles, 0),
    partial, droppedTriangles, twice,
  };
  // What the drive core is told of the street (visionos/core/drive-core.mjs furnish): where each
  // lamp post, bollard and light thing stands, and what kind of thing it is.
  const of = (list) => furnishings.filter((F) => F.furnishing === list);
  const at = (F) => ({ id: F.id, x: round6(F.foot[0]), y: round6(F.foot[1]), z: round6(F.foot[2]) });
  const furnishingStats = {
    lamps: of('lamps').map((F) => ({ ...at(F), style: F.style })),
    stones: of('stones').map(at),
    knockables: of('knockables').map((F) => ({ ...at(F), kind: F.kind, yaw: round6(F.yaw) })),
    // (the street furniture kit's, named by their knock keys: the drive core has them from the slice)
    kit: of('kit').map((F) => ({ ...at(F), kind: F.kind, yaw: round6(F.yaw) })),
    // (Jefferson Street's crab stands, named by their knock keys: the drive core has them from the game's own site module)
    jefferson: of('jefferson').map((F) => ({ ...at(F), kind: F.kind, yaw: round6(F.yaw), triangles: F.triangles })),
    // (the Ferry Plaza market's stall parts, named by their knock keys: the drive core has them from the game's stallSource)
    market: of('market').map((F) => ({ ...at(F), kind: F.kind, yaw: round6(F.yaw), triangles: F.triangles })),
    // (the bike-share stations' bikes and rows of docks, named by their knock keys: the drive core has them from the game's placing and models)
    bikeShare: of('bikeShare').map((F) => ({ ...at(F), kind: F.kind, yaw: round6(F.yaw), triangles: F.triangles })),
    // (the café patios' sets, named by their knock keys: the drive core places them as the game's layer does)
    patio: of('patio').map((F) => ({ ...at(F), kind: F.kind, yaw: round6(F.yaw), triangles: F.triangles })),
    triangles: furnishings.reduce((n, F) => n + (F.furnishing === 'stones' ? 0 : F.triangles), 0),
  };
  // What the drive core is told of the kerbs (drive-core.mjs furnish): the game's record of each
  // car, as street-life/kerb-cars.mjs reads it (where it stands, `angle` turning its nose to
  // (sin, cos), its half length and half width `r`, its body `type`), with its paint and scale.
  const kerbStats = {
    cars: kerbCars.map(({ id, car, group }) => {
      const { id: planId, piece, roll, sx, sy, sz, ...rest } = car;
      return { id, ...rest, ...(roll ? { roll } : {}), scale: [sx, sy, sz], ...(group === 'kerb-course' ? { course: true } : {}) };
    }),
    course: kerbCars.filter((K) => K.group === 'kerb-course').length,
    triangles: kerbCars.reduce((n, K) => n + K.triangles, 0),
  };
  const lifeStats = { stations: life.stations, unplanned: life.unplanned, moved: life.moved, facadePieces, facadeTriangles: counts.get(FACADE_PATH)?.triangles ?? 0 };
  return { materials: drawnMaterials, images, nodes, farChunks, nearTrees, stats: { triangles, instances, resent, skipped, uncoloured, repeated: repeatedTriangles, objects: objects.length, props: propStats, furnishings: furnishingStats, kerbCars: kerbStats, streetLife: lifeStats, trail, looks: [...looked].sort(), kinds: byTriangles(counts), detail: byTriangles(detail), twoFaced: [...new Set([...twoFaced].map((mid) => materials.get(mid).name))].sort() } };
}

const round6 = (v) => Math.round(v * 1e6) / 1e6;

/**
 * The near trees' file and record (scenery.json `nearTrees`): for each variant of the band's trees
 * with models, its near and close-up levels as the game draws them (near-trees.mjs treePrototype for
 * a street tree, groveTreePrototype for a Golden Gate Park tree, whose light level has a fill too),
 * each a node "near-tree:<variant>:<level>" of two parts, bark and leaves (a fill: its leaves alone),
 * in the tree's own frame, with the colour of each corner (the file's colours and the leaves'
 * darkening); the looks those parts wear, each in a few colours (NEAR_TREE_TINTS) that stand for its
 * triangles over every tree of the band, a material of the file each; and a record of each tree: its
 * id (held in its chunk's trees node), variant, the place of its leaves (foot, turn, scale), its
 * bark's scale and its tint. The app draws a near tree's triangles each in the colour of its look
 * nearest its first corner's colour times the tree's tint (a level's `plain` parts without it: a
 * grove tree's bark, which the groves do not tint). The street trees' records are `trees`; the
 * groves' are `groves.trees`, with the groves' rule, each variant's height and the room their mesh
 * needs at most along the drive's ways.
 */
function bakeNearTrees(trees, { materials, textures, treeLooks, ways }) {
  const rule = nearTreeRule(), groves = groveRule();
  const isGrove = (v) => !!groveVariant(v);
  // a grove's fill wears its leaves' material, darker and rougher (groves.js fillMat): `<leaves>#fill`
  const fills = new Map();
  const source = (mid) => {
    if (!String(mid).endsWith('#fill')) return materials.get(mid);
    if (!fills.has(mid)) {
      const m = materials.get(mid.slice(0, -'#fill'.length));
      fills.set(mid, { ...m, name: 'park-tree-fill', color: m.color.map((c) => c * groves.fill.colour), roughness: groves.fill.roughness });
    }
    return fills.get(mid);
  };
  // the leaf materials whose models hold each card front and back (twoFacedMaterials), from the models themselves
  const twoFaced = new Set();
  for (const v of new Set(trees.map((T) => T.near.variant))) {
    const mid = treeLooks.get(v)?.leaves, m = mid ? materials.get(mid) : null;
    if (!m || m.side !== 0 || !(m.alphaTest > 0)) continue;
    const tally = { triangles: 0, twinned: 0 };
    for (const level of Object.keys(NEAR_TREE_LEVELS)) {
      const proto = treePrototype(v, level);
      if (proto) { const got = twinned(proto.leaves); tally.triangles += got.triangles; tally.twinned += got.twinned; }
    }
    if (twoFacedShare(tally)) twoFaced.add(mid);
  }
  const images = [], imageIndex = new Map();
  const image = (id) => {
    if (!id || !textures.has(id)) return null;
    if (!imageIndex.has(id)) { const t = textures.get(id); imageIndex.set(id, images.length); images.push({ bytes: Buffer.from(t.bytes, 'base64'), mime: t.mime, name: t.name || id.slice(0, 8) }); }
    return imageIndex.get(id);
  };
  // a look: the record a source material makes in white, the same for every one that comes out the same
  const looks = [], lookIndex = new Map();
  const lookOf = (mid, part) => {
    const m = source(mid);
    if (m.side === 1) throw new Error(`a tree's ${part} drawn from behind (${m.name})`);
    const { name, ...look } = fcMaterialOf(m, m.map ? textures.get(m.map) : null, [1, 1, 1], (id) => id ?? null, { twoFaced: twoFaced.has(mid) });
    const key = JSON.stringify(look);
    if (!lookIndex.has(key)) { lookIndex.set(key, looks.length); looks.push({ mid, part, name: `${name} ${textures.get(m.map)?.name ?? ''}`.trim(), samples: new Map() }); }
    return lookIndex.get(key);
  };
  // a level's part in the pack's terms: uvs as the far trees' (vert() in bake), tangents, colours
  const partOf = (g, mid) => {
    const m = source(mid);
    const tex = m.map ? textures.get(m.map) : (m.normalMap ? textures.get(m.normalMap) : null);
    const tm = tex?.matrix ?? null, flip = tex ? tex.flipY === false : false;
    const n = g.position.length / 3, uvs = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      let u = g.uv[i * 2], w = g.uv[i * 2 + 1];
      if (tm) { const u2 = tm[0] * u + tm[3] * w + tm[6], w2 = tm[1] * u + tm[4] * w + tm[7]; u = u2; w = w2; }
      uvs[i * 2] = u; uvs[i * 2 + 1] = flip ? 1 - w : w;
    }
    const colors = m.vertexColors ? g.color : new Float32Array(n * 3).fill(1);
    // the colour each triangle is drawn in, before its tree's tint: its first corner's (to 1/256)
    const hist = new Map();
    for (let t = 0; t < g.index.length; t += 3) {
      const v = g.index[t] * 3, c = [0, 1, 2].map((k) => Math.round(colors[v + k] * 256) / 256), key = c.join(',');
      const e = hist.get(key);
      if (e) e.n++; else hist.set(key, { c, n: 1 });
    }
    return { positions: g.position, normals: g.normal, uvs, tangents: computeTangents(g.position, g.normal, uvs, g.index), colors, indices: g.index, hist: [...hist.values()] };
  };
  // each variant's levels: [part name, part, look, plain (drawn without the tree's tint)] each
  const variants = new Map();
  for (const v of [...new Set(trees.map((T) => T.near.variant))].sort()) {
    const mids = treeLooks.get(v);
    if (!mids?.bark || !mids?.leaves) continue;
    const levels = {};
    const made = isGrove(v)
      ? ['near', 'hero', 'fill'].map((level) => [level, groveTreePrototype(v, level)])
      : Object.keys(NEAR_TREE_LEVELS).map((level) => [level, treePrototype(v, level)]);
    for (const [level, proto] of made) {
      if (!proto) continue;
      levels[level] = {
        model: proto.model,
        parts: level === 'fill'
          ? [['leaves', partOf(proto.leaves, `${mids.leaves}#fill`), lookOf(`${mids.leaves}#fill`, 'fill'), false]]
          : [['bark', partOf(proto.bark, mids.bark), lookOf(mids.bark, 'bark'), isGrove(v)], ['leaves', partOf(proto.leaves, mids.leaves), lookOf(mids.leaves, 'leaves'), false]],
      };
    }
    if (Object.keys(levels).length) variants.set(v, levels);
  }
  // the records, and the colours over the band: trees of a variant and tint (to 1/128) together
  const records = [], groveRecords = [], groups = new Map();
  let apart = 0, worst = 0;
  const r4 = (x) => Math.round(x * 1e4) / 1e4, r5 = (x) => Math.round(x * 1e5) / 1e5;
  const tintKey = (tint) => tint.map((c) => Math.round(c * 128)).join(',');
  for (const T of [...trees].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    const { variant, leaves, bark } = T.near;
    if (!leaves || !bark) continue;
    const tint = T.near.tint ?? [1, 1, 1];
    const L = placeOf(leaves), B = placeOf(bark);
    if (Math.hypot(L.x - B.x, L.y - B.y, L.z - B.z) > 1e-4 || Math.abs(L.yaw - B.yaw) > 1e-5) apart++;
    const row = [T.id, variant, r4(L.x), r4(L.y), r4(L.z), r5(L.yaw), ...L.scale.map(r5), ...B.scale.map(r5), ...tint.map(r4)];
    // (the record makes the tree again to well under a millimetre)
    const again = matrixOf({ x: row[2], y: row[3], z: row[4], yaw: row[5], scale: row.slice(6, 9) });
    for (let k = 0; k < 16; k++) worst = Math.max(worst, Math.abs(again[k] - leaves[k]));
    (isGrove(variant) ? groveRecords : records).push(row);
    if (!variants.has(variant)) continue;
    const key = `${variant}|${tintKey(tint)}`;
    const g = groups.get(key);
    if (g) g.n++; else groups.set(key, { variant, tint: tint.map((c) => Math.round(c * 128) / 128), n: 1 });
  }
  if (worst > 1e-3) throw new Error(`a near tree's record is ${worst} off its matrix`);
  for (const { variant, tint, n } of groups.values()) {
    for (const level of Object.values(variants.get(variant))) {
      for (const [, part, look, plain] of level.parts) {
        const samples = looks[look].samples, t = plain ? [1, 1, 1] : tint;
        for (const { c, n: count } of part.hist) {
          const r = c[0] * t[0], g = c[1] * t[1], b = c[2] * t[2], key = `${Math.round(r * 128)},${Math.round(g * 128)},${Math.round(b * 128)}`;
          const e = samples.get(key);
          if (e) e[3] += count * n; else samples.set(key, [r, g, b, count * n]);
        }
      }
    }
  }
  // each look's colours, a material each; and how far a triangle's colour is from the one it is drawn in (sRGB)
  const fileMaterials = [];
  const errors = [];
  for (const look of looks) {
    const samples = [...look.samples.values()];
    look.colours = paletteOf(samples, NEAR_TREE_TINTS[look.part]);
    const m = source(look.mid);
    look.materials = look.colours.map((c) => { fileMaterials.push(fcMaterialOf(m, m.map ? textures.get(m.map) : null, c, image, { twoFaced: twoFaced.has(look.mid) })); return fileMaterials.length - 1; });
    for (const [r, g, b, w] of samples) {
      const c = look.colours[nearestColour(look.colours, r, g, b)];
      errors.push([Math.hypot(...[r - c[0], g - c[1], b - c[2]].map((d, k) => linearToSrgb(Math.max(0, [r, g, b][k])) - linearToSrgb(Math.max(0, c[k])))), w]);
    }
  }
  errors.sort((a, b) => a[0] - b[0]);
  const weight = errors.reduce((n, e) => n + e[1], 0);
  const at = (q) => { let acc = 0; for (const [e, w] of errors) { acc += w; if (acc >= q * weight) return Math.round(e * 1e4) / 1e4; } return 0; };
  // the nodes: a variant's level, its bark and its leaves (in the first colour of their look)
  const nodes = [], variantRecord = {};
  for (const [v, levels] of variants) {
    variantRecord[v] = {};
    for (const [level, { model, parts }] of Object.entries(levels)) {
      const plain = parts.flatMap(([, , , p], k) => (p ? [k] : []));
      variantRecord[v][level] = {
        node: nodes.length, model, looks: parts.map(([, , look]) => look),
        vertices: parts.reduce((n, [, p]) => n + p.positions.length / 3, 0), triangles: parts.reduce((n, [, p]) => n + p.indices.length / 3, 0),
        ...(plain.length ? { plain } : {}),
      };
      nodes.push({
        name: `near-tree:${v}:${level}`,
        parts: parts.map(([, p, look]) => ({ material: looks[look].materials[0], positions: p.positions, normals: p.normals, uvs: p.uvs, tangents: p.tangents, colors: p.colors, indices: p.indices })),
      });
    }
  }
  // the most drawn near at once along the drive's ways, as the game picks them
  const byId = new Map(records.map((row) => [row[0], row]));
  const pickable = records.map((row) => ({ id: row[0], x: row[2], z: row[4], hero: !!variantRecord[row[1]]?.hero }));
  const most = { trees: 0, hero: 0, vertices: 0, triangles: 0, at: null };
  for (const way of ways) {
    let last = new Map(), lx = Infinity, lz = Infinity;
    for (const p of way.points) {
      if (Math.hypot(p.x - lx, p.z - lz) < rule.repickM) continue;
      lx = p.x; lz = p.z;
      last = pickNearTrees(pickable, p.x, p.z, last, rule);
      let vertices = 0, triangles = 0, hero = 0;
      for (const [id, level] of last) {
        const entry = variantRecord[byId.get(id)[1]]?.[level === 2 ? 'hero' : 'near'];
        if (!entry) continue;
        vertices += entry.vertices; triangles += entry.triangles;
        if (level === 2) hero++;
      }
      if (triangles > most.triangles) Object.assign(most, { trees: last.size, hero, vertices, triangles, at: `${way.id} ${Math.round(p.s)}` });
    }
  }
  const grovesRecord = groveRecords.length ? bakeGroves(groveRecords, { groves, variants, variantRecord, looks, materialCount: fileMaterials.length, ways, tintKey }) : null;
  return {
    materials: fileMaterials, images, nodes,
    manifest: {
      file: 'near-trees.fcm', bandM: NEAR_TREE_BAND_M, rule,
      looks: looks.map(({ name, part, colours, materials: list }) => ({ name, part, colours, materials: list })),
      variants: variantRecord,
      colourError: { p50: at(0.5), p90: at(0.9) },
      most, apart,
      trees: records,
      ...(grovesRecord ? { groves: grovesRecord } : {}),
    },
  };
}

/**
 * Golden Gate Park's near trees (scenery.json `nearTrees.groves`): the groves' rule as the app needs
 * it, each variant's height (a tree's is its leaves' y scale times it: the height its distance and its
 * fill are measured by), the records, and the most the mesh holds at once along the drive's ways as
 * the groves pick (the eye on the road, the distance flat: a little more than the game's): trees,
 * corners and triangles, and each material's triangles at most (`capacity`), for the app's room.
 */
function bakeGroves(records, { groves, variants, variantRecord, looks, materialCount, ways, tintKey }) {
  const heights = {};
  for (const v of [...new Set(records.map((row) => row[1]))].sort()) heights[v] = round6(groveHeight(v));
  // a tree's triangles at a level, by the material each is drawn in (its look's colour nearest its colour times the tint)
  const byMaterial = new Map();
  const drawnAs = (row, level) => {
    const v = row[1], tint = row.slice(12, 15), key = `${v}|${level}|${tintKey(tint)}`;
    if (byMaterial.has(key)) return byMaterial.get(key);
    const out = new Map();
    for (const [, part, look, plain] of variants.get(v)?.[level]?.parts ?? []) {
      const t = plain ? [1, 1, 1] : tint, l = looks[look];
      for (const { c, n } of part.hist) {
        const m = l.materials[nearestColour(l.colours, c[0] * t[0], c[1] * t[1], c[2] * t[2])];
        out.set(m, (out.get(m) ?? 0) + n);
      }
    }
    byMaterial.set(key, out);
    return out;
  };
  const pickable = records.map((row) => ({ id: row[0], x: row[2], z: row[4], centre: 0, fill: !!variantRecord[row[1]]?.fill, species: groveVariant(row[1])?.species }));
  const byId = new Map(records.map((row) => [row[0], row]));
  const most = { trees: 0, hero: 0, fill: 0, vertices: 0, triangles: 0, at: null };
  const capacity = { vertices: 0, triangles: new Array(materialCount).fill(0) };
  for (const way of ways) {
    let lx = Infinity, lz = Infinity;
    for (const p of way.points) {
      if (!(Math.hypot(p.x - lx, p.z - lz) > groves.moveM)) continue;
      lx = p.x; lz = p.z;
      const picks = pickGroveTrees(pickable, p.x, 0, p.z, groves);
      const tally = new Array(materialCount).fill(0);
      let vertices = 0, triangles = 0, hero = 0, fill = 0;
      for (const [id, pick] of picks) {
        const row = byId.get(id), level = pick.level === 0 ? 'hero' : 'near';
        for (const lv of pick.fill ? [level, 'fill'] : [level]) {
          const entry = variantRecord[row[1]]?.[lv];
          if (!entry) continue;
          vertices += entry.vertices; triangles += entry.triangles;
          for (const [m, n] of drawnAs(row, lv)) tally[m] += n;
        }
        if (pick.level === 0) hero++;
        if (pick.fill) fill++;
      }
      capacity.vertices = Math.max(capacity.vertices, vertices);
      tally.forEach((n, m) => { capacity.triangles[m] = Math.max(capacity.triangles[m], n); });
      if (triangles > most.triangles) Object.assign(most, { trees: picks.size, hero, fill, vertices, triangles, at: `${way.id} ${Math.round(p.s)}` });
    }
  }
  const { heroM, nearM, fillM, moveM, seconds, centre, foot, fill } = groves;
  return { rule: { heroM, nearM, fillM, fillNear: groves.fillNear, moveM, seconds, centre, foot, fill: { drop: fill.drop, turn: fill.turn, scale: fill.scale } }, heights, most, capacity, trees: records };
}

/**
 * The pack's record of a captured material `m` in `colour` (linear RGB, multiplying its own): its
 * pictures as `image` places them in the file (`tex`: its colour picture's record).
 */
function fcMaterialOf(m, tex, colour, image, { twoFaced = false } = {}) {
  // (what the game draws see-through and cut without depth writes, as the trail's bike symbols: it
  // blends what its cut keeps, and RealityKit cuts no blended material; what the cut drops is near clear)
  const seeThrough = !!m.transparent && m.depthWrite === false;
  const cut = seeThrough ? 0 : m.alphaTest > 0 ? m.alphaTest : (tex?.alpha && !m.transparent ? 0.5 : 0);
  return {
    name: m.name,
    // (a colour under a shader look within one, as the app's materials take it)
    base: [0, 1, 2].map((k) => Math.min(m.looked ? 1 : Infinity, m.color[k] * colour[k])).concat(m.transparent ? m.opacity : 1),
    baseTex: image(m.map),
    metallic: m.basic ? 0 : m.metalness,
    roughness: m.basic ? 1 : m.roughness,
    ...(m.roughnessMap ? { mrTex: image(m.roughnessMap) } : {}),
    ...(m.normalMap ? { normalTex: image(m.normalMap), normalScale: m.normalScale } : {}),
    ...(m.emissive.some((e) => e > 0) ? { emissive: m.emissive, emissiveTex: image(m.emissiveMap) } : {}),
    ...(m.basic ? { emissive: [m.color[0] * colour[0] * 0.6, m.color[1] * colour[1] * 0.6, m.color[2] * colour[2] * 0.6], emissiveTex: image(m.map) } : {}),
    ...(m.transparent && !cut ? { alpha: 'blend', ...(seeThrough ? { depthWrite: false } : {}) } : cut ? { alpha: 'mask', cutoff: cut } : {}),
    // (a cut card two-sided, unless the game stores it twice, front and back, and draws one side
    // of each (`twoFaced`, twoFacedMaterials): the street trees' leaves in the game's tree models,
    // tree-crowns.js frontAndBackFaces with foliage.ts setCrowns's FrontSide. Two-sided, both copies
    // showed on each side and fought for the same pixels: grey-white blotches over the crowns where
    // the copy facing away caught the sky's sheen)
    ...(m.side === 2 || (cut && !twoFaced) ? { doubleSided: true } : {}),
    ...(m.clearcoat > 0 ? { clearcoat: m.clearcoat } : {}),
    ...(tex && (tex.wrapS === 1001 && tex.wrapT === 1001) ? { wrap: 'clamp' } : {}),
  };
}

// ---------------------------------------------------------------------------------------------
// The capture run.

/**
 * What a capture reads from a slice: its stretch of the route (where the stations stand and what is
 * within reach of the road). A slice's other parts (its race, audio, landmarks) leave a capture current.
 */
export function corridorKey(slice) {
  const core = createDriveCore(slice);
  const hash = createHash('sha256').update(JSON.stringify([slice.sliceId, slice.drive.start, slice.drive.to]));
  for (let s = 0; s <= slice.drive.to; s += 2.5) { const p = core.route.at(s, 0); hash.update(`${p.x.toFixed(3)},${p.z.toFixed(3)},${core.route.lane(s).toFixed(3)};`); }
  // (and the park ride's way on from the course's line, where the slice carries one, and the held trials' courses)
  for (const way of sceneryWays(core, slice)) {
    hash.update(way.id + ':');
    for (let s = way.from; s <= way.to; s += 2.5) { const p = way.route.at(s, 0); hash.update(`${p.x.toFixed(3)},${p.z.toFixed(3)},${way.route.lane(s).toFixed(3)};`); }
  }
  return hash.digest('hex').slice(0, 16);
}

/**
 * The ways past the course the cab drives, as the core's ways are ({ id, route, from, to }): the park
 * ride's (the core's own), then each held time trial's course (`trialWays`).
 */
export function sceneryWays(core, slice) {
  return [...core.ways.slice(1), ...trialWays(core, slice)];
}

/**
 * The held time trials' courses (core/playground.mjs heldChallenges, as drive-core.mjs holds them:
 * within TRIAL_REACH_SHARE of the slice's buffer of the course), each `trial:<id>` from its first
 * metre to its last: the cab drives them in a run, and the Pier 39 to Ghirardelli trial runs a block
 * over from the course, 105 m off it for 800 m.
 */
export function trialWays(core, slice) {
  return heldChallenges(slice.roads, core.route, slice.drive, slice.drive.buffer * TRIAL_REACH_SHARE)
    .filter((c) => c.kind === 'trial')
    .map((c) => ({ id: `trial:${c.id}`, route: c.course.route, from: 0, to: c.course.route.length }));
}

/** The side of corridorOf's cells, metres. */
const CORRIDOR_CELL_M = 5;

/** Within reach of the drive's roads (a 5 m grid of the cells near the course, the park ride's way and the held trials' courses). */
export function corridorOf(core, slice, reach = REACH_M) {
  const cells = new Set(corridorCells(core, slice, reach));
  return (x, z) => cells.has(Math.floor(x / CORRIDOR_CELL_M) * 100003 + Math.floor(z / CORRIDOR_CELL_M));
}

/** corridorOf's cells: each 5 m cell within reach of the drive's roads, as `i * 100003 + j`. */
export function corridorCells(core, slice, reach) {
  const cell = CORRIDOR_CELL_M, cells = new Set();
  const r = Math.ceil(reach / cell);
  const near = (p) => {
    const ci = Math.floor(p.x / cell), cj = Math.floor(p.z / cell);
    for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) {
      if ((i * cell) ** 2 + (j * cell) ** 2 > (reach + cell) ** 2) continue;
      cells.add((ci + i) * 100003 + (cj + j));
    }
  };
  for (let s = 0; s <= slice.drive.to; s += 2.5) near(core.route.at(s, 0));
  for (const way of sceneryWays(core, slice)) for (let s = way.from; s <= way.to; s += 2.5) near(way.route.at(s, 0));
  return [...cells];
}

/**
 * Far models everywhere. The furniture, kit, hydrant, patio and bike-share layers draw whatever is
 * nearest the camera with a close-up model, which a capture leaves out for the far one. With the
 * taxi standing at a station, the bins, benches and hydrants round it were therefore in no capture
 * (from the next station they are out of reach). So the page is served the game with those switch
 * distances at nothing: [the file as the page asks for it, the game's line, the line served].
 */
const FAR_MODELS = [
  ['/waterfront/street-furniture-kit/index.js', 'const LOD0_M = 32,', 'const LOD0_M = 0,'],
  ['/waterfront/street-furniture-kit/index.js', "const NEAR_FOR = { 'bus-shelter': 48, 'tree-grate': 22 };", 'const NEAR_FOR = {};'],
  ['/waterfront/bike-share-layer.js', 'export const BIKE_SHARE_LOD1_M = 45;', 'export const BIKE_SHARE_LOD1_M = 0;'],
  ['/waterfront/roadside.js', 'const HYDRANT_HERO = { m: 24, n: 4 }', 'const HYDRANT_HERO = { m: 0, n: 4 }'],
  ['/waterfront/patio-placements.mjs', 'export const PATIO_LOD_M = 45;', 'export const PATIO_LOD_M = 0;'],
  ['/models/street/furniture.json', '"lodM": 32', '"lodM": 0.001'],
  // (Golden Gate Park's trees: the lightest model, which the game draws from 150 m off; the app draws the nearer levels, near-trees.mjs)
  ['/waterfront/golden-gate-park/groves.js', 'export const HERO_M = 34, NEAR_M = 150,', 'export const HERO_M = 0, NEAR_M = 0,'],
  // (and no tree as a picture (landscape/tree-cards.js, "impostors"): the street trees past 110 m, the park's past 230 m, the
  // Panhandle's and Alamo Square's far ones are the lightest models again, which the capture takes and the app draws in 3D)
  ['/waterfront/landscape/tree-cards.js', 'export const usesCard = (eyeY, treeY, height, flat) => eyeY - (treeY + height * 0.5) < STEEP * flat;', 'export const usesCard = () => false;'],
];

/** Serves the page FAR_MODELS. Returns a check for after the game has loaded: the lines not served changed. */
async function farModels(page) {
  const served = new Set(), wrong = [];
  for (const path of new Set(FAR_MODELS.map((line) => line[0]))) {
    await page.route((url) => url.pathname === path, async (route) => {
      const response = await route.fetch();
      let body = await response.text();
      for (const [file, from, to] of FAR_MODELS) {
        if (file !== path) continue;
        if (body.split(from).length !== 2) { wrong.push(`${file}: ${from}`); continue; }
        body = body.replace(from, to);
        served.add(`${file}: ${from}`);
      }
      await route.fulfill({ response, body });
    });
  }
  return () => [...wrong, ...FAR_MODELS.map(([file, from]) => `${file}: ${from}`).filter((line) => !served.has(line) && !wrong.includes(line))];
}

async function startVite(port) {
  const vite = spawn(process.execPath, [fileURLToPath(new URL('node_modules/vite/bin/vite.js', root)), '--port', String(port), '--strictPort', '--host', '127.0.0.1'], { cwd: ROOT_PATH, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  vite.stdout.on('data', (d) => { log += d; });
  vite.stderr.on('data', (d) => { log += d; });
  for (let i = 0; i < 120; i++) {
    try { const r = await fetch(`http://127.0.0.1:${port}/waterfront/`); if (r.ok) return vite; } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  vite.kill();
  throw new Error(`vite did not start:\n${log}`);
}

/**
 * Stations along the drive: every STATION_M from a little before the grid to the end of the course,
 * then along the park ride's way (`way` names it) from STATION_M past the course's line, where the
 * slice carries one.
 */
export function stations(slice, limit = Infinity) {
  const core = createDriveCore(JSON.stringify(slice));
  const out = [];
  for (let s = Math.max(0, slice.drive.start - 60); s <= slice.drive.to && out.length < limit; s += STATION_M) {
    const p = core.route.at(s, core.route.lane(s));
    out.push({ way: 'course', s, x: p.x, z: p.z, heading: p.heading });
  }
  for (const way of core.ways.slice(1)) {
    // (from where the way leaves the course's corridor of stations: its first metres run on the course's own streets)
    const from = way.route.nearest(core.route.at(slice.drive.to).x, core.route.at(slice.drive.to).z).s;
    for (let s = Math.max(way.from, from + STATION_M); s <= way.to && out.length < limit; s += STATION_M) {
      const p = way.route.at(s, way.route.lane(s));
      out.push({ way: way.id, s, x: p.x, z: p.z, heading: p.heading });
    }
  }
  // a held trial's course: a station each STATION_M along where it runs off the course's line (from
  // the first such metre), its last metre too; where it keeps to the course, the course's stations reach it
  for (const way of trialWays(core, slice)) {
    const off = (s) => { const p = way.route.at(s, 0); return core.route.nearest(p.x, p.z).dist > TRIAL_STATION_OFF_M; };
    let first = null;
    for (let s = way.from; s <= way.to && first === null; s += 5) if (off(s)) first = s;
    if (first === null) continue;
    const at = [];
    for (let s = first; s < way.to; s += STATION_M) if (off(s)) at.push(s);
    if (off(way.to) && way.to - (at.at(-1) ?? -Infinity) > STATION_M / 4) at.push(way.to);
    for (const s of at) {
      if (out.length >= limit) break;
      const p = way.route.at(s, way.route.lane(s));
      out.push({ way: way.id, s, x: p.x, z: p.z, heading: p.heading });
    }
  }
  return { list: out, core };
}

/** What a kept capture was taken from: the game's files, the route, and the page's side of this tool. */
function rawKey(slice, count) {
  const { 'visionos/tools/capture-scenery.mjs': tool, 'visionos/tools/fcmesh.mjs': mesh, 'visionos/tools/near-trees.mjs': near, ...game } = inputTrees();
  const page = createHash('sha256').update([pageCapture, pageDetailLayer, pageProps, pageStreetLife, pageHiddenBuildings, pageTrailSurface, captureRaw, farModels, JSON.stringify(FAR_MODELS), JSON.stringify([TRAIL_PAVING, TRAIL_MARKS, TRAIL_READOUT])].map(String).join('\n')).digest('hex').slice(0, 16);
  return JSON.stringify({ game, corridor: corridorKey(slice), page, stations: count, reach: REACH_M, trees: FAR_TREES_M, station: STATION_M });
}

/** A capture kept with --keep-raw, to bake again. */
export function readRaw(dir, id = 'embarcadero', { limit = Infinity } = {}) {
  const slice = JSON.parse(readFileSync(SLICE_FILE(id), 'utf8'));
  const { list, core } = stations(slice, limit);
  const at = (name) => new URL(name, dir);
  if (!existsSync(at('key.json')) || readFileSync(at('key.json'), 'utf8') !== rawKey(slice, list.length)) throw new Error('the kept capture is not of these game files, this route and this tool\'s page code: capture again');
  const captures = list.map((_, i) => JSON.parse(readFileSync(at(`station-${i}.json`), 'utf8')));
  return { slice, core, captures, props: JSON.parse(readFileSync(at('props.json'), 'utf8')), trailSurface: JSON.parse(readFileSync(at('trail-surface.json'), 'utf8')), seconds: 0 };
}

/** What the page sends: a capture per station, and what the game said of each of the slice's props. */
export async function captureRaw(id = 'embarcadero', { limit = Infinity, port = 5199, log = console.log, keep = null, resumeAt = 0 } = {}) {
  if (resumeAt && !keep) throw new Error('--resume-at goes on from the stations kept with --keep-raw');
  const slice = JSON.parse(readFileSync(SLICE_FILE(id), 'utf8'));
  const { list, core } = stations(slice, limit);
  const vite = await startVite(port);
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch({
    executablePath: existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined,
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
  const t0 = Date.now();
  try {
    const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
    page.setDefaultTimeout(600000);
    const notFar = await farModels(page);
    await page.addInitScript(() => {
      // the scene and renderer as three.js announces them (three's devtools hook)
      const cap = (window.__cap = { scenes: [], renderers: [] });
      const hub = new EventTarget();
      hub.addEventListener('observe', (e) => { const o = e.detail; if (o?.isScene) cap.scenes.push(o); else if (o?.isWebGLRenderer) cap.renderers.push(o); });
      window.__THREE_DEVTOOLS__ = hub;
      // no drawing: a software GPU need not paint frames nobody sees (uploads still run); the
      // capture's own drawing (pageTrailSurface) lets the draws through while it draws
      const P = self.WebGL2RenderingContext?.prototype;
      cap.draws = {};
      if (P) for (const k of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements']) if (P[k]) { cap.draws[k] = P[k]; P[k] = function () {}; }
    });
    // (texGate=0: pictures stay in memory after upload, at full size, so they can be read back;
    // waterfront/air-perf/texture-gate.js drops them in play)
    await page.goto(`http://127.0.0.1:${port}/waterfront/?perf=1&weather=clear&view=ferry&texGate=0`, { waitUntil: 'commit' });
    await page.waitForFunction(() => window.__waterfront?.info().mode === 'intro', null, { polling: 500 });
    log(`game at the menu after ${((Date.now() - t0) / 1000).toFixed(0)} s`);
    if (notFar().length) throw new Error(`the game's near-model distances are not where this tool changes them (FAR_MODELS):\n${notFar().join('\n')}`);
    await page.evaluate(() => {
      const scene = window.__cap.scenes.reduce((a, s) => (s.children.length > (a ? a.children.length : -1) ? s : a), null);
      // every pooled instance, not only those in the last view (src/render/pass-cull.ts)
      if (scene.userData.fcPassCull) scene.userData.fcPassCull.disabled = true;
      document.getElementById('drive')?.click();
    });
    // Palms at the game's middle detail tier everywhere (src/render/street-trees.ts PALM_TIER_M: the near
    // tier's crowns are seven times the triangles, and the whole drive is in view at once here). The
    // page's module is the game's own instance (Vite serves one module per URL).
    await page.evaluate(async () => { const trees = await import('/src/render/street-trees.ts'); trees.PALM_TIER_M[0] = 0; });
    await page.waitForFunction(() => window.__waterfront.info().mode !== 'intro', null, { polling: 500, timeout: 120000 }).catch(() => {});
    const signature = () => page.evaluate(() => {
      const scene = window.__cap.scenes.reduce((a, s) => (s.children.length > (a ? a.children.length : -1) ? s : a), null);
      let n = 0, k = 0;
      scene.traverse((o) => { if (o.isMesh) { n++; if (o.isInstancedMesh) k += o.count; } });
      return `${n}:${k}`;
    });
    // settle: the same meshes and instance counts for three looks in a row
    const settle = async () => {
      let last = '', same = 0;
      for (let k = 0; k < 24 && same < 2; k++) {
        await page.waitForTimeout(1500);
        const now = await signature();
        same = now === last ? same + 1 : 0; last = now;
      }
    };
    // the Marina trail's paving as its own shader paints it, once (its pieces stand from the game's start)
    const trailSurface = await page.evaluate(pageTrailSurface, { name: TRAIL_PAVING, readout: TRAIL_READOUT, waitMs: 120000 });
    if (trailSurface.error) throw new Error(`the Marina trail's paving: ${trailSurface.error}`);
    log(`the Marina trail's paving drawn by its own shader: ${trailSurface.width} x ${trailSurface.height}, ${trailSurface.painted} texels painted (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
    if (keep) writeFileSync(new URL('trail-surface.json', keep), JSON.stringify(trailSurface));
    const captures = [];
    let props = [];
    for (const [i, st] of list.entries()) {
      // (a capture cut short goes on from where it stopped: the stations it kept are read back as the page sent them)
      if (i < resumeAt) { captures.push(JSON.parse(readFileSync(new URL(`station-${i}.json`, keep), 'utf8'))); continue; }
      await page.evaluate(({ x, z, heading }) => window.__waterfront.placeCar(x, z, heading, 0), st);
      await settle();
      if (i === resumeAt) {
        // each of the slice's props, as the game builds it alone (once: the answer does not depend on where the taxi is)
        if (!await page.evaluate(pageDetailLayer)) throw new Error('the game\'s street detail layer did not step');
        props = await page.evaluate(pageProps, { props: slice.props.map(({ id, x, z }) => ({ id, x, z })) });
        log(`the game built ${props.filter((p) => p.built).length} of the slice's ${slice.props.length} props alone (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
        await settle();
      }
      // (trees from each station out to half a station past their reach, so the bake has all of theirs)
      const c = await page.evaluate(pageCapture, { station: st, reach: REACH_M, treeReach: FAR_TREES_M + STATION_M / 2, marks: TRAIL_MARKS });
      // the game's street life there: its kerb cars and the facade pieces of its ordinary buildings
      c.streetLife = await page.evaluate(pageStreetLife, { station: st, reach: REACH_M });
      if (!c.streetLife) throw new Error('the game did not hand out its street life (waterfront/street-life/index.js attach, on a ?perf page)');
      c.hiddenBuildings = await page.evaluate(pageHiddenBuildings);
      captures.push(c);
      if (keep) writeFileSync(new URL(`station-${i}.json`, keep), JSON.stringify(c));
      const life = c.streetLife;
      log(`station ${i + 1}/${list.length} at ${st.way === 'course' ? 'route' : st.way} metre ${st.s.toFixed(0)}: ${c.objects.length} objects, ${Object.keys(c.geometries).length} geometries, ${Object.keys(c.textures).length} images; ${life.cars.length} kerb cars, ${life.pieces.length} street-life pieces${life.planned ? '' : ' (a tile there is not planned)'}${life.moved ? `, ${life.moved} cars moved` : ''} (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
    }
    if (keep) {
      writeFileSync(new URL('props.json', keep), JSON.stringify(props));
      writeFileSync(new URL('key.json', keep), rawKey(slice, list.length));
    }
    return { slice, core, captures, props, trailSurface, seconds: (Date.now() - t0) / 1000 };
  } finally {
    await browser.close();
    vite.kill();
  }
}

/**
 * The Marina trail's sections as its paving stands in the game (pageTrailSurface `rows`), each row
 * where the game's own trail puts it (alignment.mjs makeMarinaTrail on its loaded city): a row every
 * `step` m, `count` steps, the top's height at the path's inner and outer edge ([inner, outer]), as
 * view.js makeSections keeps them for its riders' ground. `worst`: the rows' furthest corner from
 * the trail's own edge, in metres (the page's corners are float32).
 */
export function trailSections(rows, { trail, width }) {
  const count = rows.length - 1, step = trail.length / count, half = width / 2;
  let worst = 0;
  for (const [i, r] of rows.entries()) {
    const a = trail.at(i * step, -half), b = trail.at(i * step, half);
    worst = Math.max(worst, Math.hypot(r[0] - a.x, r[1] - a.z), Math.hypot(r[3] - b.x, r[4] - b.z));
  }
  if (!(worst < 0.005)) throw new Error(`the Marina trail's paving stands ${worst} m off the game's own trail`);
  const round = (v) => Math.round(v * 1e5) / 1e5;
  return { count, step, worst: Math.round(worst * 1e6) / 1e6, rows: rows.map((r) => [round(r[2]), round(r[5])]) };
}

export async function captureScenery(id = 'embarcadero', options = {}) {
  if (options.keep) mkdirSync(options.keep, { recursive: true });
  const { slice, core, captures, props, trailSurface, seconds } = options.from ? readRaw(options.from, id, options) : await captureRaw(id, options);
  // (the kerb cars the game keeps off their kerbs on every drive, main.js clearKerbCars([]) as the page loads: the
  // drive's own answer on a new drive, from the slice's `kerbClear`)
  const free = createDriveCore(slice), kerbAway = (point) => free.keptOut(point);
  // (the market's stalls the knocks take apart: the drive's own, over the people record's tents and the crowd's surface)
  const market = createDriveCore(slice);
  market.populate(readFileSync(PEOPLE_FILE(id), 'utf8'));
  // (which kerb cars the opening race keeps off its street: the game's own answer, from a race at its grid)
  let onCourse = null;
  if (slice.race) {
    const racing = createDriveCore(slice);
    racing.startRace({ rivals: 0 });
    onCourse = (point) => racing.keptOut(point);
  }
  // (every building the game had hidden at any station: the captures are of its models there)
  const hiddenBuildings = [...new Set(captures.flatMap((c) => c.hiddenBuildings ?? []))].sort();
  const sections = trailSections(trailSurface.rows, await gameTrail());
  // (the game's shader looks: on the pictures of the materials with a colour fit, as tints on the rest)
  const looks = readLooks(id), pictured = await lookPictures(captures, lookFits(looks), { log: options.log ?? console.log });
  return { sections, slice, pictures: pictured.pictures, baked: bake(pictured.captures, { looks: lookTints(looks), corridor: corridorOf(core, slice), treeCorridor: corridorOf(core, slice, FAR_TREES_M), nearChunk: corridorOf(core, slice, REACH_M + CHUNK_M), nearBand: corridorOf(core, slice, NEAR_TREE_BAND_M), ways: wayPoints(core, slice), props, onCourse, kerbAway, trailSurface, kit: slice.kit, market }), hiddenBuildings, seconds };
}

/**
 * The game's shader looks laid on the pictures of the materials they recolour (capture-shader-looks.mjs
 * lookFits: an affine colour fit each, from the picture's texel to what the game's shader makes of it
 * under the material's and the part's colours): the material's picture copied with every texel put
 * through its fit, in Chromium (the pictures are the JPEG and PNG the page sent), so the pack's colour
 * times the copy gives the game's. Returns copies of the captures whose such materials point at their
 * pictures' copies (`pictureLook`), and how many pictures were made.
 */
export async function lookPictures(captures, fits, { log = () => {} } = {}) {
  if (!fits?.size) return { captures, pictures: 0 };
  const latest = new Map();
  for (const c of captures) for (const [id, t] of Object.entries(c.textures)) latest.set(id, t);
  const copyOf = (m) => {
    const key = m.map && latest.has(m.map) ? lookKeyOf(m.name, m.color) : null;
    return key && fits.has(key) ? { id: `${m.map}~look~${createHash('sha256').update(key).digest('hex').slice(0, 10)}`, key } : null;
  };
  const jobs = new Map();
  for (const c of captures) for (const m of Object.values(c.materials)) { const copy = copyOf(m); if (copy) jobs.set(copy.id, { tex: m.map, fit: fits.get(copy.key) }); }
  const made = new Map();
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch({ executablePath: existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    for (const [id, { tex, fit }] of jobs) {
      const t = latest.get(tex);
      const bytes = await page.evaluate(async ({ bytes, mime, matrix, offset }) => {
        const bin = Uint8Array.from(atob(bytes), (ch) => ch.charCodeAt(0));
        const bmp = await createImageBitmap(new Blob([bin], { type: mime }), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
        const canvas = new OffscreenCanvas(bmp.width, bmp.height), ctx = canvas.getContext('2d');
        ctx.drawImage(bmp, 0, 0);
        const image = ctx.getImageData(0, 0, bmp.width, bmp.height), d = image.data;
        const lin = new Float32Array(256);
        for (let i = 0; i < 256; i++) { const v = i / 255; lin[i] = v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }
        const enc = (v) => { const x = Math.min(1, Math.max(0, v)); return Math.round(255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055)); };
        for (let i = 0; i < d.length; i += 4) {
          const x = [lin[d[i]], lin[d[i + 1]], lin[d[i + 2]]];
          for (let c = 0; c < 3; c++) d[i + c] = enc(matrix[c * 3] * x[0] + matrix[c * 3 + 1] * x[1] + matrix[c * 3 + 2] * x[2] + offset[c]);
        }
        ctx.putImageData(image, 0, 0);
        const blob = await canvas.convertToBlob(mime === 'image/png' ? { type: 'image/png' } : { type: 'image/jpeg', quality: 0.9 });
        const out = new Uint8Array(await blob.arrayBuffer());
        let text = '';
        for (let i = 0; i < out.length; i += 0x8000) text += String.fromCharCode(...out.subarray(i, i + 0x8000));
        return btoa(text);
      }, { bytes: t.bytes, mime: t.mime, matrix: fit.matrix, offset: fit.offset });
      made.set(id, { ...t, bytes });
    }
  } finally {
    await browser.close();
  }
  log(`shader looks: ${made.size} pictures in the game's colours (${fits.size} colour fits)`);
  return {
    pictures: made.size,
    captures: captures.map((c) => {
      const materials = {}, textures = { ...c.textures };
      for (const [id, m] of Object.entries(c.materials)) {
        const copy = copyOf(m);
        if (copy && made.has(copy.id)) { materials[id] = { ...m, map: copy.id, pictureLook: true }; textures[copy.id] = made.get(copy.id); } else materials[id] = m;
      }
      return { ...c, materials, textures };
    }),
  };
}

/** The shader looks record's hash (capture-shader-looks.mjs), or null without one. */
function looksHash(id) {
  const file = LOOKS_FILE(id);
  return existsSync(file) ? createHash('sha256').update(readFileSync(file)).digest('hex').slice(0, 16) : null;
}

/** Points along the drive's ways every `step` metres, as the cab drives them (the course from its grid, then the park ride's way and the held trials' courses). */
export function wayPoints(core, slice, step = 4) {
  const ways = [{ id: 'course', points: [] }];
  for (let s = Math.max(0, slice.drive.start - 60); s <= slice.drive.to; s += step) { const p = core.route.at(s, core.route.lane(s)); ways[0].points.push({ s, x: p.x, z: p.z }); }
  for (const way of sceneryWays(core, slice)) {
    const w = { id: way.id, points: [] };
    for (let s = way.from; s <= way.to; s += step) { const p = way.route.at(s, way.route.lane(s)); w.points.push({ s, x: p.x, z: p.z }); }
    ways.push(w);
  }
  return ways;
}

export async function writeScenery(id = 'embarcadero', options = {}) {
  const { slice, baked, hiddenBuildings, sections, seconds, pictures } = await captureScenery(id, options);
  const file = writeFCMesh({ materials: baked.materials, images: baked.images, nodes: baked.nodes, meta: { kind: 'scenery', id } });
  const dir = SCENERY_DIR(id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(new URL('scenery.fcm', dir), file);
  // the near trees' models and colours (near-trees.mjs), a file of their own the app streams nothing from: it is small
  let nearFile = null;
  if (baked.nearTrees) {
    nearFile = writeFCMesh({ materials: baked.nearTrees.materials, images: baked.nearTrees.images, nodes: baked.nearTrees.nodes, meta: { kind: 'near-trees', id } });
    writeFileSync(new URL('near-trees.fcm', dir), nearFile);
  }
  const manifest = {
    format: SCENERY_FORMAT, formatVersion: SCENERY_FORMAT_VERSION,
    slice: { id: slice.sliceId, corridor: corridorKey(slice) },
    capturedFrom: inputTrees(),
    capture: { stationM: STATION_M, reachM: REACH_M, treeReachM: FAR_TREES_M, chunkM: CHUNK_M, maxTexture: MAX_TEXTURE, weather: 'clear', complete: !Number.isFinite(options.limit ?? Infinity) },
    file: 'scenery.fcm', drawM: DRAW_M,
    chunks: baked.nodes.filter((n) => n.parent === undefined).length, materials: baked.materials.length, images: baked.images.length,
    // the chunks past the near ones, which hold only far trees (FAR_TREES_M): the app leaves them
    // out with -farTrees NO, to weigh them against the headset's frame time
    farTreeChunks: baked.farChunks,
    triangles: baked.stats.triangles, instances: baked.stats.instances, kinds: baked.stats.kinds,
    // The street props the pack draws as the game does (the app leaves their stand-ins out), and
    // how many of them the app can lift out of their chunk and tip over: `nodes` chunks have a
    // node under them ("scenery:<i>_<j>:props") for the parts that hold props, which says where
    // each one's triangles are (two signs on one post are lifted as the first of them).
    props: { nodes: baked.nodes.filter((n) => n.name.endsWith(':props')).length, liftable: baked.stats.props.liftable.length, triangles: baked.stats.props.triangles, drawn: baked.stats.props.drawn },
    // The buildings' relief (building-character.ts, the game's details of the buildings near its
    // camera): in a node of its own under its chunk's ("scenery:<i>_<j>:relief", `nodes` of them),
    // which the app draws while the cab is within `nearM` of the chunk's square (RELIEF_NEAR_M).
    relief: { nodes: baked.nodes.filter((n) => n.name.endsWith(':relief')).length, nearM: RELIEF_NEAR_M, triangles: baked.nodes.filter((n) => n.name.endsWith(':relief')).reduce((t, n) => t + n.parts.reduce((u, q) => u + q.indices.length / 3, 0), 0) },
    // The street's furnishings the pack draws, as the game stood them: its lamp posts and light
    // furniture (bins, benches, news and bike racks), each liftable like a prop and named in its
    // chunk's props node, and the Ferry Building's bollards, which stand fast. The app hands this
    // record to the drive core, which runs the game's rules on them (drive-core.mjs furnish).
    furnishings: baked.stats.furnishings,
    // The cars the game's street life parks at the kerbs within reach of the road, as the game
    // planned them (its records, read from the running game: a car is left out where traffic
    // stood as its street was planned, so no two captures need agree to the car). Each is drawn
    // from the game's kit of pieces and can be lifted out of its node: "scenery:<i>_<j>:kerb", or
    // "…:kerb-course" for the `course` of them the opening race keeps off its street (`nodes` of
    // both). The app hands this record to the drive core, which runs the game's rules on them
    // (drive-core.mjs furnish: street-life/kerb-cars.mjs).
    kerbCars: { nodes: baked.nodes.filter((n) => /:kerb(-course)?$/.test(n.name)).length, ...baked.stats.kerbCars },
    // The rest of the game's street life in the pack: the facade pieces of its ordinary buildings
    // (`unplanned`: stations where the game had not planned every street within reach).
    streetLife: baked.stats.streetLife,
    // The Marina trail (waterfront/marina-trail/view.js): its paving pieces in the picture of their own
    // shader's paint, the asphalt scan brightened and the worn yellow line's dashes (`surface`: the
    // picture's size and bytes, its texels the paint reaches), its bike symbols (`marks`), and its
    // sections as the paving stands, the riders' ground the whole trail's length (`sections`,
    // trailSections: the drive's own riders ride on them, export-scene.mjs exportTrailLife).
    trail: { ...baked.stats.trail, sections },
    // The game's shader edits of its models' colours (capture-shader-looks.mjs), laid as a tint over each
    // such material's colour: the record's hash (`record`, none without one) and the materials it tinted.
    looks: { record: looksHash(id), tinted: baked.stats.looks, pictures },
    // The cut-out materials drawn one side only: the game draws one side of each, and its models
    // hold their cards twice, front and back (twoFacedMaterials), by name. Every other cut card is
    // two-sided here.
    twoFaced: baked.stats.twoFaced,
    // The DataSF buildings the game hid in the tiles it had in at any station, because it draws a
    // model of its own there (the pack holds those models where they were within reach). The city
    // export leaves out each one that comes within reach of a station (export-scene.mjs exportCity).
    hiddenBuildings,
    // The street trees the cab can come near (NEAR_TREE_BAND_M of the drive's roads), each held tree
    // by tree in a trees node under its chunk's ("scenery:<i>_<j>:trees", `nodes` of them), under its
    // prop's id or its place's: the app picks which the game would draw near and close up (`rule`,
    // read from src/render/foliage.ts) and draws those from near-trees.fcm (a node of each
    // variant's level: `variants`), in the colours of their looks (`looks`), leaving their far cards
    // out of their trees node meanwhile. A tree's record (`trees`): [id, variant, x, y, z, yaw, the
    // leaves' scale x y z, the bark's scale x y z, tint r g b]. `most`: the most drawn near at once
    // along the drive. `groves`: Golden Gate Park's trees within the band, held the same way, which
    // the app draws at the levels the groves give them (`rule`, read from groves.js; `heights`, each
    // variant's; `trees`, as above; `capacity`, the room their mesh needs along the drive).
    ...(baked.nearTrees ? { nearTrees: { ...baked.nearTrees.manifest, nodes: baked.nodes.filter((n) => n.name.endsWith(':trees')).length } } : {}),
  };
  // (the near trees' records a line each, the groves' too, and the trail's sections ten rows a line)
  const rows = manifest.nearTrees?.trees, groveRows = manifest.nearTrees?.groves?.trees, sectionRows = manifest.trail.sections.rows;
  const text = JSON.stringify(manifest, function (key, value) {
    if (key === 'trees' && this === manifest.nearTrees) return '<near trees>';
    if (key === 'trees' && this === manifest.nearTrees?.groves) return '<grove trees>';
    if (key === 'triangles' && this === manifest.nearTrees?.groves?.capacity) return `<capacity ${JSON.stringify(value)}>`;
    return key === 'rows' && this === manifest.trail.sections ? '<trail rows>' : value;
  }, 1)
    .replace('"<near trees>"', () => (rows.length ? `[\n  ${rows.map((row) => JSON.stringify(row)).join(',\n  ')}\n ]` : '[]'))
    .replace('"<grove trees>"', () => (groveRows?.length ? `[\n   ${groveRows.map((row) => JSON.stringify(row)).join(',\n   ')}\n  ]` : '[]'))
    .replace(/"<capacity (\[[\d,]*\])>"/, '$1')
    .replace('"<trail rows>"', () => `[\n   ${Array.from({ length: Math.ceil(sectionRows.length / 10) }, (_, k) => sectionRows.slice(k * 10, k * 10 + 10).map((row) => JSON.stringify(row)).join(',')).join(',\n   ')}\n  ]`);
  writeFileSync(new URL('scenery.json', dir), text + '\n');
  return { manifest, detail: baked.stats.detail, props: baked.stats.props, resent: baked.stats.resent, bytes: file.length, seconds, sha256: createHash('sha256').update(file).digest('hex') };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
  const id = process.argv.slice(2).find((a) => !a.startsWith('-')) ?? 'embarcadero';
  if (process.argv.includes('--check')) {
    const file = new URL('scenery.json', SCENERY_DIR(id));
    const committed = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
    const now = inputTrees();
    const slice = JSON.parse(readFileSync(SLICE_FILE(id), 'utf8'));
    const stale = !committed ? ['scenery.json missing'] : [
      ...(committed.format !== SCENERY_FORMAT || committed.formatVersion !== SCENERY_FORMAT_VERSION ? ['another format'] : []),
      ...Object.keys(now).filter((k) => committed.capturedFrom?.[k] !== now[k]).map((k) => `${k} changed`),
      ...(committed.slice?.corridor !== corridorKey(slice) ? ['the slice\'s route changed'] : []),
      ...(committed.looks?.record !== looksHash(id) ? ['the shader looks changed (bake again: --from-raw, or capture)'] : []),
      ...(committed.capture?.complete ? [] : ['partial capture']),
    ];
    if (stale.length) { console.error(`scenery ${id} is stale (${stale.join(', ')}): run node visionos/tools/capture-scenery.mjs`); process.exit(1); }
    console.log(`scenery up to date (${committed.triangles} triangles in ${committed.chunks} chunks)`);
  } else {
    const limit = arg('stations') ? Number(arg('stations')) : Infinity;
    const folder = (name) => (arg(name) ? pathToFileURL(resolve(arg(name)) + '/') : null);
    const r = await writeScenery(id, { limit, port: Number(arg('port') ?? 5199), keep: folder('keep-raw'), from: folder('from-raw'), resumeAt: Number(arg('resume-at') ?? 0) });
    console.log(`wrote ${fileURLToPath(SCENERY_DIR(id))}scenery.fcm ${(r.bytes / 1e6).toFixed(1)} MB in ${r.seconds.toFixed(0)} s: ${r.manifest.triangles} triangles, ${r.manifest.chunks} chunks, ${r.manifest.materials} materials, ${r.manifest.images} images${r.resent ? ` (${r.resent} things a resumed page sent again, taken once)` : ''}`);
    console.log(JSON.stringify(r.manifest.kinds, null, 1));
    const { drawn, liftable, ...props } = r.props;
    console.log(`props: ${drawn.length} drawn as the game's own, ${liftable.length} of them liftable, ${JSON.stringify(props)}`);
    const f = r.manifest.furnishings;
    console.log(`furnishings: ${f.lamps.length} lamp posts, ${f.stones.length} bollards, ${f.knockables.length} light things (${JSON.stringify(f.knockables.reduce((n, k) => ({ ...n, [k.kind]: (n[k.kind] ?? 0) + 1 }), {}))}), ${f.kit.length} of the kit's (${JSON.stringify(f.kit.reduce((n, k) => ({ ...n, [k.kind]: (n[k.kind] ?? 0) + 1 }), {}))}), ${f.triangles} triangles to lift`);
    const k = r.manifest.kerbCars, life = r.manifest.streetLife;
    console.log(`street life: ${k.cars.length} kerb cars (${k.course} on the race's course) in ${k.nodes} nodes, ${k.triangles} triangles; ${life.facadePieces} facade pieces, ${life.facadeTriangles} triangles; ${life.unplanned} of ${life.stations} stations with a street not planned${life.moved ? `, ${life.moved} cars moved` : ''}`);
    if (process.argv.includes('--detail')) console.log(JSON.stringify(r.detail, null, 1));
  }
}
