// Export what the visionOS app draws for a slice, from the game's own files: the city tiles the
// web game streams (public/tiles/sf/t*.glb: ground, roads, buildings with their facade codes),
// the landmark models it places (public/models, placed by the slice), the open-top cab it drives
// (waterfront/assets/cab/cab-open.glb) and the clear-weather atmosphere preset. Nothing is drawn
// by hand; run this again after the game's assets change (visionos/tests/scene.spec-node.mjs).
//
//   node visionos/tools/export-scene.mjs           write visionos/FogCityVision/Resources/Scene/
//   node visionos/tools/export-scene.mjs --check   exit 1 if the committed scene is stale
//   node visionos/tools/export-scene.mjs --on-disk exit 1 unless every file scene.json names is on disk as recorded
//                                                  (the Xcode pre-build step exports again when it is not)
//
// The web renderer shades buildings with a procedural facade shader (src/render/materials.ts)
// fed by each wall's _FACADE code and the building's character (building-character.ts). RealityKit
// has no vertex colours or custom shaders on visionOS, so each wall wears the picture
// capture-facades.mjs renders of the game's own material for its look (facade-styles.mjs), at
// its own storey height and column width, tinted by the nearest of a few of its look's finish
// colours; a look with a shop band splits its walls where the band ends. Roofs (and any wall the
// game would not characterize) keep the tile colours clustered, the latter times a window-cell
// texture per glazing class drawn from the game's own facadeGrid() layout.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { lombardRibbonDrop } from '../../waterfront/lombard/site.mjs';
import { fileURLToPath } from 'node:url';
import { facadeGrid } from '../../src/render/tile-geometry.ts';
import { WEATHER_CHOICES } from '../../waterfront/art/presets.js';
import { writeFCMesh, encodePNG, computeTangents, weldFlat } from './fcmesh.mjs';
import { characterizeSlice, facadeKey, AIR_ROOFS, airRoofClass, airRoofShade } from './facade-styles.mjs';
import { readFacades, FACADES_FILE } from './capture-facades.mjs';
import { writeSkin } from './fcskin.mjs';
import { SLICE_FILE } from './export-slice.mjs';
import { restoreWorld } from '../core/slice-world.mjs';
import { meshGroundHeight, heightOnField } from '../../src/sim/world.ts';
import { loadWorld } from '../../waterfront/world.mjs';
import { buildMarkingMeshes, decodeJunction } from '../../src/render/street-markings.ts';
import { curbGeometry, withEndRamps, MARINA_WALK_WIDTH } from '../../waterfront/curbs.mjs';
import { CONCRETE_SRGB } from '../../waterfront/harbor-grade/concrete.js';
import { finishFerryCurb } from '../../waterfront/street-fixes/forecourt.mjs';
import { sidewalkFinish } from '../../waterfront/city-surfaces/neighborhoods.mjs';
import { isHowardMedianPaving } from '../../waterfront/embarcadero/median-paving.mjs';
import { createNeighborhoodCurbs, NEIGHBORHOOD_DEFAULTS, CHUNK_M as SIDE_CHUNK_M } from '../../waterfront/neighborhood-curbs.mjs';
import { curbRoads } from '../../waterfront/presidio-frontages/site.mjs';
import { COURSE } from '../../waterfront/race/course.mjs';
import { createDriveCore, alongWays, CONTACT_CLIPS, RENDERED_CLIPS, GRIND, GRIND_CLIPS, KNOCK_CLIPS, HORN, CONES, DRIVE_WEATHER, KERB_WHOLE, TRAFFIC_LAMPS, FARE_RIDER_IDS, DOG_VIEW } from '../core/drive-core.mjs';
import { gameAnimals, VIEW_FILE, DOG_FILE, PIGEON_FILE } from './game-animals.mjs';
import { addRoadMarkings, createNeighborhoodMarkings } from '../../waterfront/markings.js';
import { addStreetFixes } from '../../waterfront/street-fixes/index.js';
import { createMarinaBoulevard } from '../../waterfront/marina-boulevard/index.js';
import { makeSideCurbs } from '../core/side-curbs.mjs';
import { corridorOf, stations as sceneryStations, SCENERY_DIR, trialWays } from './capture-scenery.mjs';
import { readCuts, CUTS_FORMAT_VERSION } from './capture-building-cuts.mjs';
import { clipStripes } from '../../waterfront/embarcadero/markings.js';
import { roadGround } from '../../waterfront/crossings/streets.mjs';
import { bakeRoadWear, ROAD_WEAR_SOURCE, WEAR_LIFT, WEAR_LOOK, WEAR_SHAPES, WEAR_TEXEL, WEAR_MESH, WEAR_MATERIAL } from './road-wear.mjs';
import { addStreetRepairs } from '../../waterfront/street-repairs/index.js';
import { yellowPictures, yellowStrip, AIR_YELLOW, YELLOW_TEX, YELLOW_LIFT, ROAD_AIR_SOURCE, AIR_DARK, ROAD_ANISOTROPY, darkPictures, asphaltShare, readPNG } from './road-air.mjs';
import { bakeGreenLane, GREEN_LANE_SOURCE, GREEN_LOOK, GREEN_MESH, GREEN_MATERIAL, REPAIR_LINES, REPAIR_PAINT } from './green-lane.mjs';
import { roadPatchPack } from './road-patches.mjs';
import { oneWayIndex, COLLECTOR_RED } from '../../waterfront/city-air/center-line.mjs';
import { familyLamps, glowPicture, lampGlowRecord, LAMP_GLOW_PICTURE } from './lamp-glow.mjs';
import { maritimeModel, MARITIME_ID, MARITIME_SOURCE } from './maritime-tower.mjs';
import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, CylinderGeometry, DoubleSide, Float32BufferAttribute, Group, InstancedMesh, Matrix4, MeshPhysicalMaterial, Object3D, PlaneGeometry, Scene as ThreeScene, Texture } from 'three';
import { drapePavement } from '../../src/render/pavement-drape.ts';
import { dropWaterTriangles } from '../../src/render/tile-streamer.ts';
import { bottleGeometry, BOTTLE } from '../../waterfront/race/pickups-view.js';
import { readRaceArt, daxTagSource } from './capture-race-art.mjs';
import { readGameCab, gameCabPath } from './capture-game-cabs.mjs';
import { readContactSynth } from './capture-contact-synth.mjs';
import { readCabinContact } from './capture-cabin-contact.mjs';
import { readBayFmHost } from './capture-bay-fm-host.mjs';
import { readSurfaceScans, asphaltWeight, groundShares, warmPaving, SURFACE_SOURCE, SIDEWALK_SOURCE } from './capture-surface-scans.mjs';
import { readRoadPaint, PAINT, PAINT_WEAR, PAINT_FAR, paintWorn, levelOf, levelUv, ROAD_PAINT_SOURCE } from './capture-road-paint.mjs';
import { coverLayout, coverUv, COVER, gameRegrade } from './ground-cover.mjs';
import { readGroundCover, AMOUNT_SCALE } from './capture-ground-cover.mjs';
import { readGroundEdits, groundEditsStale } from './capture-ground-edits.mjs';
import { groundCuts, cutGround, groundPaints, paintPart, clipUnderPaint, blendShore, isWaterColour, CUT_SPLITS, PAINT_LIFT_M, PAINT_CUTOFF } from './ground-edits.mjs';
import { readCoastalGround, SITE_LIFT } from './capture-coastal-ground.mjs';
import { readParkGround, PARK_CUTOFF } from './capture-park-ground.mjs';
import { parkEdges, cityCurbs, wayLine, curbChunks, dressedBy, gridPieces, faceSplit, bandSplit, edgePart, edgeHash } from './park-edges.mjs';
import { readDoorSounds, DOOR_EVENTS, doorClip } from './capture-door-sounds.mjs';
import { readFootsteps, STEP_VARIANTS, STEP_PITCHES, stepClip, CUTOFF as STEP_CUTOFF } from './capture-footsteps.mjs';
import { readCableSounds, CLACK_TAKES } from './capture-cable-sounds.mjs';
import { readSoundBank, BANK_CLIPS } from './capture-sound-bank.mjs';
import { readNosSound, NOS_SOUNDS } from './capture-nos-sound.mjs';
import { readFinishSounds, FINISH_SOUNDS } from './capture-finish-sounds.mjs';
import { readLoopSounds, LOOP_SOUNDS } from './capture-loop-sounds.mjs';
import { readChaseSounds, CHASE_SOUNDS } from './capture-chase-sounds.mjs';
import { missionLines } from '../../waterfront/missions/lines.mjs';
import { lineId, voiceFor } from '../../waterfront/voices/lines.mjs';
import { fleetPaint } from '../../waterfront/taxi-lighting/fleet-materials.js';
import { parkedFinish } from '../../waterfront/parked-detail.mjs';
import { Figures as ParkFigures } from '../../waterfront/park-life/figures.js';
import { PARK_SHAPES, PARK_HAIR, PARK_PART, PARK_PROPS, PARK_PROP, parkPropTints } from '../core/park-life.mjs';
import { Props as ParkProps } from '../../waterfront/park-life/props.js';
import { readParkArt } from './capture-park-art.mjs';
import { readRunClubArt } from './capture-run-club-art.mjs';
import { gameRunClubThings, RUN_CLUB_TRUCK } from './game-run-club.mjs';
import { RUN_CLUB } from '../core/run-club.mjs';
import { gameKites } from './game-kites.mjs';
import { gameTrail, gameCyclists, gameTrailKites, cyclistRig, trailRecord, drawRecording, TRAIL_BIKES_FILE as TRAIL_BIKES_SOURCE, TRAIL_VIEW_FILE } from './game-trail-life.mjs';
import { pedalTime } from './cyclist-pose.mjs';
import { TRAIL_POOL, TRAIL_KITE_KINDS, TRAIL_KITE_PART, TRAIL_KITE_POINTS } from '../core/trail-life.mjs';
import { exportGrass } from './grass-scene.mjs';
import { exportThatch } from './thatch-scene.mjs';
import { wayStreets } from './capture-turf-tufts.mjs';
import { KITE_KINDS, KITE_PART, STAKES_ORIGIN, kiteTints } from '../core/kites.mjs';
import { EV_BASES, FLEET_TIER_FILES } from '../../waterfront/fleet-tiers.mjs';
import { bakeFigures, FIGURES_FILE, FIGURE_MATERIAL } from './game-figures.mjs';
import { CAB_MODEL, cabDoorNode } from './cab-model.mjs';
import { gameMarkers, markPictures, FARE_PIECES, FARE_KINDS } from './game-markers.mjs';
import { gamePlaygroundView } from './game-playground-view.mjs';
import { readBadges } from './capture-playground-badges.mjs';
import { FARE_MARK } from '../core/fare-session.mjs';
import { farLandPack } from './far-land.mjs';
import { farCityPack } from './far-city.mjs';
import { bayPack } from './bay-water.mjs';
import { SKY_IMAGE, LOOK_LEVEL, skyDay, readSky } from './capture-sky.mjs';
import { lookSettings, weatherLook } from '../../waterfront/look/settings.js';
import { shadowReach } from '../../waterfront/look/shadow-fit.js';
import { LIGHT_IMAGE, readLight, lightStale } from './sky-light.mjs';
import { gameRaceFx, RACE_FX_SOURCE, SMOKE_VIEW, TYRE_SMOKE, SKID, FX } from './game-race-fx.mjs';
import { gameRaceCells, GLOW_KINDS, RACE_CELLS_SOURCE } from './game-race-cells.mjs';
import { seatedRiders, seatedDriverEyes, seatedDriver, cabinRiders, RIDER_FILES, riderFileFor, HAIR_ALPHA_CUT } from './game-occupants.mjs';
import { buildCarParts, DOORS as STREETCAR_DOORS, HW as STREETCAR_HW } from '../../waterfront/streetcar/model.js';
import { buildCabin } from '../../waterfront/streetcar/cabin/furnish.js';
import { readStreetcarSigns } from './capture-streetcar-signs.mjs';
import { createWharfStreetcars } from '../../waterfront/wharf-streetcar/index.js';
import { createCablecars } from '../../waterfront/cable-car/index.js';
import { CLOTHES as CABLE_CLOTHES, SKIN as CABLE_SKIN, UNIFORM as CABLE_UNIFORM } from '../../waterfront/cable-car/model.js';
import * as turnaroundSite from '../../waterfront/hyde-pier/turnaround-site.mjs';
import * as THREE from 'three';
import { readCableBoards } from './capture-cable-boards.mjs';
import { restoreCableLine } from '../core/cable-cars.mjs';
import { gameWaterSplash, SPLASH_SOURCE } from './game-splash.mjs';
import { Figures } from '../../waterfront/park-life/figures.js';
import { FAN_PARTS } from '../core/fans.mjs';
import { gameBoats, BOATS_FILE } from './game-boats.mjs';
import { gameAirTaxis, AIR_TAXIS_FILE, AIR_TAXIS_MODEL_FILE } from './game-air-taxis.mjs';
import { BOAT_KINDS, DOCKED_LANE } from '../core/boats.mjs';
import { gamePublicArt, PUBLIC_ART_FILE, LOOP_GALLERY_FILE } from './game-public-art.mjs';
import { gameNearBodies, nearCore, writeNearClips, readNearClips, runnerRig, NEAR_CLIPS_FILE, NEAR_CORE_FILE } from './game-near-bodies.mjs';
import { FEET, TOTE_COLOURS } from './near-pose.mjs';
import { gameFigureHeights } from './game-figure-bodies.mjs';
import { CROWD_FILES } from '../../src/render/crowd-humans.ts';
import { createMarketBags } from '../../waterfront/promenade/market-bags.js';
import { readSkin } from './fcskin.mjs';
import { NEAR_VIEW } from '../core/near-bodies.mjs';
import { gameBoarding, BOARDING_FILE, BOARDING_SOURCE } from './game-boarding.mjs';
import { BOARDING_ROW, BOARDING_JOINT, BOARDING_MODES } from '../core/boarding.mjs';
import { SPILL } from '../../waterfront/knockables/knocks.mjs';
import { createSpillView } from '../../waterfront/knockables/spill-view.js';
import { HOP_CSS } from '../../waterfront/playground/hop.js';
import { HOP } from '../../waterfront/playground/hop.mjs';
import { POSTER } from '../../waterfront/menu-starts/pick.mjs';
import { FERRY_START } from '../../waterfront/sticky/opening-starts.mjs';

const root = new URL('../../', import.meta.url);
export const SCENE_DIR = (id) => new URL(`visionos/FogCityVision/Resources/Scene/${id}/`, root);
export const SCENE_FORMAT = 'fog-city-vision-scene';
export const SCENE_FORMAT_VERSION = 1;
/** The work zone's cone (waterfront/roadside.js: the textured model that replaces its three primitive cones). */
const CONE_MODEL = 'public/models/traffic-cone.glb';
/**
 * A rival's car as the web game draws the race's field (waterfront/race/field-game.js, a browser file:
 * the drift guard test reads these lines there): the street fleet's model of its family, or for the
 * taxi sedan the game's hard-top taxi (main.js rivalView: vehicle.js createCab with no open top), and
 * with no seated driver the glass goes dark. The race's Dax, the field's first, is not the field's
 * to draw: race/index.js draws him in its createView, main.js loadCab(true, 'riptide-spider'), the
 * Riptide Spider as vehicle.js createCab builds that sports ride. `cab` names the two cars the game
 * builds as cabs (capture-game-cabs.mjs takes each from the game's code). `lift`: how far the
 * hard-top's fleet numbers stand off its paint, where the game offsets their depth (polygonOffset),
 * which RealityKit has not.
 */
/**
 * A NOS cell as waterfront/race/pickups-view.js draws it: the game's own bottle (bottleGeometry) over
 * the road, floating and turning. These numbers are not exported there (the drift guard test reads
 * their lines). The bottle's material and its pictures are the game's own, captured from its code
 * in a browser (capture-race-art.mjs).
 */
export const CELL_VIEW = Object.freeze({ hover: .9, bob: .05, spin: Object.freeze({ boost: .75, gold: 1.05 }),
  // (update(): the float's rate and each cell's phase, the turn's phase; the fly-up when a cell is
  // collected (FLY s: spins 9 rad more, rises 1.4 m, swells by .35 and shrinks away) and the pop
  // when it comes back (POP s: to 1.15 of its size at .7 of the way, then back to 1))
  bobRate: 1.7, spinPhase: .7, fly: .3, flySpin: 9, flyLift: 1.4, flySwell: .35, pop: .25, popPeak: 1.15, popTurn: .7 });
/**
 * The far cue's shader in pickups-view.js glowMaterial (the drift guard reads its lines): the beam
 * fades in from `near` to `far` from the camera (smoothstep); the ring's glow is (base + swing *
 * sin(time * pulse + x * .37 + z * .23)) * ringGain; the core lays clamp(colour * shade + lift) at
 * min(1, alpha * glow) * core.alpha over the sky.
 */
export const CELL_GLOW = Object.freeze({ pulseBase: .68, pulseSwing: .32, pulseX: .37, pulseZ: .23, coreShade: .55, coreLift: .1 });
/**
 * The finish gate as waterfront/race/index.js finishGate builds it: two posts and a chequered banner
 * across the road, facing the road's way over ±`span` m. The banner's picture (the chequer and
 * FINISH on Dax's paint) is the one the game's own code paints: capture-race-art.mjs.
 */
export const GATE_VIEW = Object.freeze({
  margin: .6, span: 15,
  post: Object.freeze({ top: .16, bottom: .2, height: 6.2, sides: 10, colour: '#2a2f33', roughness: .6, metalness: .4 }),
  banner: Object.freeze({ height: 1.1, lift: 5.4 }),
});
/**
 * The waypoints as waterfront/race/waypoints-view.js draws them: floating quads with nothing under
 * them, unlit as the game's are (the picture as it is by day, at night and in fog: an FCMesh
 * material with `unlit`), seen from both sides; the next gate at full brightness and the ones after
 * it at `later` of it (its instance colour for those). Their places come from the slice (the game's
 * own createWaypoints) and their pictures from the game's own drawing code (capture-race-art.mjs).
 */
export const ARROW_VIEW = Object.freeze({ later: .42 });
export const RIVAL_VIEW = Object.freeze({
  cab: (entry) => (entry.key === 'race:dax' ? 'riptide-spider' : entry.model === 'taxi-sedan' ? 'hardtop' : null),
  model(entry) { const cab = this.cab(entry); return cab ? gameCabPath(cab) : `public/models/waterfront-fleet/${entry.model}.glb`; },
  darkGlass: Object.freeze({ color: '#0d1014', opacity: .92 }),
  numbers: Object.freeze({ node: 'fleet-number', lift: .002 }),
});
/**
 * The kerb-parked cars' models (the cars themselves are the core's: parkedInfo). The game draws a
 * family at three tiers by distance (waterfront/family-models.js vehicleFamilyTiers, fleet-tiers.mjs):
 * <id>.lod0.glb near, <id>.glb in the middle, and far the .lod2.glb of the family or, for an
 * electric variant, of the family it is based on; a tier with no file of its own is the middle one
 * (`near` is left out then: the app draws the middle model in its place).
 */
export const PARKED_MODELS = Object.freeze({
  dir: 'public/models/waterfront-fleet/',
  sources(id) {
    const [near, mid, far] = FLEET_TIER_FILES;
    const close = this.dir + id + near, own = this.dir + id + mid, distant = this.dir + (EV_BASES.get(id) ?? id) + far;
    return { ...(existsSync(new URL(close, root)) ? { near: close } : {}), mid: own, far: existsSync(new URL(distant, root)) ? distant : own };
  },
  file: (source) => 'parked-' + source.split('/').pop().replace(/\.glb$/, '').replace('.lod2', '-far').replace('.lod0', '-near') + '.fcm',
});
/**
 * The ghost car's look where waterfront/ghost/view.js has it in code rather than in GHOST_VIEW: its
 * material's roughness and metalness, and its tag, the canvas tagTexture draws (a band, a bar in the
 * ghost's colour, the label) and the sprite's size and lift; and the colours of its line under the
 * race's status (ghost/index.js STYLE). visionos/tests/drift-guard.spec-node.mjs reads these lines there.
 */
export const GHOST_LOOK = Object.freeze({
  roughness: .5, metalness: 0,
  tag: Object.freeze({
    canvas: [384, 64], band: [0, 8, 384, 48], bandColour: [12, 22, 28, .8], bar: [0, 8, 8, 48], barColour: '#9fe8ff',
    textX: 18, textY: 33, textMax: 384 - 26, textSize: 26, textWeight: 600, textColour: '#ffffff', width: 3, height: .5, lift: 2.05,
  }),
  // (index.js STYLE's pill: its words' colour, with the player ahead or behind; its fill #101d22e0; its edge the words' colour at 55)
  line: Object.freeze({ colour: '#9fe8ff', ahead: '#9ff0b4', behind: '#ffb3a1', fill: '#101d22', fillAlpha: 0xe0 / 255, edgeAlpha: 0x55 / 255 }),
});
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

let io;
async function reader() {
  if (io) return io;
  await MeshoptDecoder.ready;
  io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  return io;
}

// ---------- small maths ----------
const mat4Mul = (a, b) => {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
};
const xfPoint = (m, x, y, z) => [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
const xfDir = (m, x, y, z) => {
  // inverse-transpose of the 3x3 (adjugate is enough before normalising)
  const a = m[0], b = m[4], c = m[8], d = m[1], e = m[5], f = m[9], g = m[2], h = m[6], i = m[10];
  const n = [(e * i - f * h) * x + (f * g - d * i) * y + (d * h - e * g) * z,
    (c * h - b * i) * x + (a * i - c * g) * y + (b * g - a * h) * z,
    (b * f - c * e) * x + (c * d - a * f) * y + (a * e - b * d) * z];
  const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  const l = Math.hypot(...n) || 1;
  return n.map((v) => (v / l) * Math.sign(det || 1));
};
const round = (v, d = 6) => Math.round(v * 10 ** d) / 10 ** d;
const append = (to, from) => { for (let i = 0; i < from.length; i++) to.push(from[i]); };

/**
 * Deterministic k-means over weighted linear colours, in linear light or in `space` ({ to, back }:
 * a colour into the space and a point back to linear light). `centres` are linear; `inSpace` the
 * same in the space.
 */
function cluster(colors, k, space = null) {
  const to = space ? space.to : (c) => c, back = space ? space.back : (p) => p;
  const entries = [...colors.entries()].map(([key, w]) => { const c = key.split(',').map(Number); return { c, p: space ? to(c) : c, w }; }).sort((a, b) => b.w - a.w);
  if (entries.length <= k) { const inSpace = entries.map((e) => e.p); return { centres: space ? entries.map((e) => e.c) : inSpace, inSpace, of: (c) => nearest(inSpace, to(c)) }; }
  // seed: heaviest colour, then farthest-point
  const centres = [entries[0].p.slice()];
  while (centres.length < k) {
    let best = null, bestD = -1;
    for (const e of entries) { const d = Math.min(...centres.map((c) => dist2(c, e.p))) * Math.sqrt(e.w); if (d > bestD) { bestD = d; best = e; } }
    centres.push(best.p.slice());
  }
  for (let it = 0; it < 30; it++) {
    const sum = centres.map(() => [0, 0, 0, 0]);
    for (const e of entries) { const j = nearest(centres, e.p); for (let q = 0; q < 3; q++) sum[j][q] += e.p[q] * e.w; sum[j][3] += e.w; }
    centres.forEach((c, j) => { if (sum[j][3] > 0) for (let q = 0; q < 3; q++) c[q] = sum[j][q] / sum[j][3]; });
  }
  return { centres: space ? centres.map(back) : centres, inSpace: centres, of: (c) => nearest(centres, to(c)) };
}
const dist2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

/** Oklab (Björn Ottosson's) from linear sRGB, and back. */
export function oklab([r, g, b]) {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
export function fromOklab([L, a, b]) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
}
/**
 * The space the facade tints are clustered in: Oklab, its two colour axes weighted TINT_HUE times its
 * lightness. Clustered in linear light, near-grey walls took a tint of another hue: a green-grey
 * Marina block at metre 3,900 (finish 0.30/0.32/0.29) was drawn in its look's taupe, and 18% of the
 * slice's tinted wall area was turned more than 60 degrees of hue from its finish (2.5% here, for a
 * little more lightness miss: Oklab dE x100 at the 90th percentile 2.9 -> 3.6, the median 1.8 either way).
 */
const TINT_HUE = 2;
export const TINT_SPACE = Object.freeze({
  to: (c) => { const o = oklab(c); return [o[0], o[1] * TINT_HUE, o[2] * TINT_HUE]; },
  back: (p) => fromOklab([p[0], p[1] / TINT_HUE, p[2] / TINT_HUE]).map((v) => Math.min(1, Math.max(0, v))),
});

/**
 * Each look's number of tints, `total` in all and no look past `most`: one each; then, while any
 * look's typical miss (the root of the area-weighted mean squared distance from a building's finish
 * to its tint) passes TINT_MISS, one more to the look that misses most; then the rest where they
 * most lower the walls' summed miss (area x squared distance). Shared by wall area alone, a look of
 * few buildings in many finishes had one tint for all (the ochre brick block by Pier 39 drawn in the
 * red of its look); by the typical miss alone, the big stucco looks went short.
 */
function allotTints(finishes, total, most, space = TINT_SPACE) {
  const fits = new Map();
  const fit = (id, k) => {
    const key = `${id}|${k}`;
    if (!fits.has(key)) {
      const c = cluster(finishes.get(id), k, space);
      let sum = 0, area = 0;
      for (const [f, w] of finishes.get(id)) { const v = f.split(',').map(Number); sum += w * dist2(space.to(v), c.inSpace[c.of(v)]); area += w; }
      fits.set(key, { sum, typical: Math.sqrt(sum / Math.max(area, 1e-9)) });
    }
    return fits.get(key);
  };
  const count = new Map([...finishes.keys()].map((id) => [id, 1]));
  const open = (id) => count.get(id) < most && count.get(id) < finishes.get(id).size;
  let left = total - count.size;
  for (; left > 0; left--) {
    let worst = null;
    for (const id of count.keys()) if (open(id) && fit(id, count.get(id)).typical > TINT_MISS && (!worst || fit(id, count.get(id)).typical > fit(worst, count.get(worst)).typical)) worst = id;
    if (!worst) break;
    count.set(worst, count.get(worst) + 1);
  }
  for (; left > 0; left--) {
    let best = null, gain = 1e-12;
    for (const id of count.keys()) {
      if (!open(id)) continue;
      const g = fit(id, count.get(id)).sum - fit(id, count.get(id) + 1).sum;
      if (g > gain) { gain = g; best = id; }
    }
    if (!best) break;
    count.set(best, count.get(best) + 1);
  }
  return count;
}
function nearest(centres, c) { let j = 0, d = Infinity; centres.forEach((m, i) => { const e = dist2(m, c); if (e < d) { d = e; j = i; } }); return j; }

// ---------- generated textures ----------
function hash2(x, y, seed) { let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
/** Tileable value noise, 0..1. */
function noise(size, cells, seed) {
  const out = new Float32Array(size * size);
  for (let octave = 0, amp = 0.5, c = cells; octave < 4; octave++, amp *= 0.5, c *= 2) {
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const fx = (x / size) * c, fy = (y / size) * c, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
      const v = (i, j) => hash2(((x0 + i) % c + c) % c, ((y0 + j) % c + c) % c, seed + octave);
      const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
      out[y * size + x] += amp * ((v(0, 0) * (1 - sx) + v(1, 0) * sx) * (1 - sy) + (v(0, 1) * (1 - sx) + v(1, 1) * sx) * sy);
    }
  }
  return out;
}
function greyTexture(size, cells, seed, lo, hi) {
  const n = noise(size, cells, seed), px = new Uint8Array(size * size * 3);
  for (let i = 0; i < n.length; i++) { const v = Math.round(lo + (hi - lo) * n[i] / 0.9375); px[i * 3] = px[i * 3 + 1] = px[i * 3 + 2] = Math.max(0, Math.min(255, v)); }
  return encodePNG(size, size, 3, px);
}
/** One window cell of a glazing class (facadeGrid's layout), sRGB albedo to be tinted by the wall colour, and its roughness. */
function windowTextures(glazing, size = 128) {
  const grid = facadeGrid(3.6, glazing);
  const [x0, x1, y0, y1] = grid.win;
  const n = noise(size, 4, 11 + Math.round(glazing * 100));
  const albedo = new Uint8Array(size * size * 3), rough = new Uint8Array(size * size);
  const frame = 2.5 / size * (grid.colW / 1.7);
  for (let py = 0; py < size; py++) for (let px = 0; px < size; px++) {
    const u = (px + 0.5) / size, v = 1 - (py + 0.5) / size; // image row 0 is the top of the cell
    const i = py * size + px;
    const inWin = u > x0 && u < x1 && v > y0 && v < y1;
    const inFrame = !inWin && u > x0 - frame && u < x1 + frame && v > y0 - frame * 1.6 && v < y1 + frame;
    let rgb, r;
    if (inWin) {
      const sheen = 0.85 + 0.3 * (v - y0) / (y1 - y0);
      rgb = [58 * sheen, 70 * sheen, 82 * sheen]; r = 22;
    } else if (inFrame) { rgb = [208, 206, 200]; r = 120; } else {
      const w = 226 + 26 * (n[i] - 0.47); rgb = [w, w, w]; r = 215;
    }
    albedo[i * 3] = rgb[0]; albedo[i * 3 + 1] = rgb[1]; albedo[i * 3 + 2] = rgb[2]; rough[i] = r;
  }
  return { albedo: encodePNG(size, size, 3, albedo), roughness: encodePNG(size, size, 1, rough), colW: grid.colW };
}

/** Glazing classes: blank walls, then three window layouts. The class's own glazing picks the cell texture. */
const GLAZING = [{ id: 'blank', max: 0.2, g: 0 }, { id: 'low', max: 0.5, g: 0.35 }, { id: 'mid', max: 0.75, g: 0.62 }, { id: 'high', max: 1.01, g: 0.86 }];
const glazingClass = (g) => GLAZING.findIndex((c) => g < c.max);
/** How many tints the slice's facade looks share (allotTints), and the most one look takes. */
const FACADE_TINTS = 56, FACADE_TINT_MOST = 6;
/** A look's typical finish miss (in TINT_SPACE) above which it is given tints first (allotTints). */
const TINT_MISS = 0.03;
/** A wall polygon ({ p, uv }) cut where its uv v (metres above the wall's base) is `at`: [below, above]. */
function splitAtHeight(poly, at) {
  const below = [], above = [];
  for (let k = 0; k < poly.length; k++) {
    const a = poly[k], b = poly[(k + 1) % poly.length], da = a.uv[1] - at, db = b.uv[1] - at;
    (da < 0 ? below : above).push(a);
    if ((da < 0) !== (db < 0)) {
      const t = da / (da - db), lerp = (x, y) => x.map((v, i) => v + (y[i] - v) * t);
      const c = { p: lerp(a.p, b.p), uv: [lerp(a.uv, b.uv)[0], at] };
      below.push(c); above.push(c);
    }
  }
  return [below, above];
}

// ---------- city tiles ----------
const tileXY = (name) => name.slice(1).split('_').map(Number);

/** A city tile's layers as the export reads them (world positions and normals, colours as the tile has them). */
export async function readTile(name) {
  const doc = await (await reader()).read(fileURLToPath(new URL(`public/tiles/sf/${name}.glb`, root)));
  const out = {};
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const m = node.getWorldMatrix();
    for (const prim of mesh.listPrimitives()) {
      const get = (attr, size) => {
        const a = prim.getAttribute(attr);
        if (!a) return null;
        const n = a.getCount(), arr = new Float64Array(n * size), e = [];
        for (let i = 0; i < n; i++) { a.getElement(i, e); for (let k = 0; k < size; k++) arr[i * size + k] = e[k]; }
        return arr;
      };
      const pos = get('POSITION', 3);
      for (let i = 0; i < pos.length; i += 3) { const p = xfPoint(m, pos[i], pos[i + 1], pos[i + 2]); pos[i] = p[0]; pos[i + 1] = p[1]; pos[i + 2] = p[2]; }
      const nrm = get('NORMAL', 3);
      if (nrm) for (let i = 0; i < nrm.length; i += 3) { const d = xfDir(m, nrm[i], nrm[i + 1], nrm[i + 2]); nrm[i] = d[0]; nrm[i + 1] = d[1]; nrm[i + 2] = d[2]; }
      const idx = prim.getIndices();
      const indices = idx ? Array.from(idx.getArray()) : Array.from({ length: pos.length / 3 }, (_, i) => i);
      out[node.getName()] = { pos, nrm, col: get('COLOR_0', 4) ?? get('COLOR_0', 3), uv: get('TEXCOORD_0', 2), facade: get('_FACADE', 4), indices, extras: node.getExtras() };
    }
  }
  return out;
}

/** Smooth normals from triangles (roads carry none). */
function smoothNormals(pos, indices) {
  const n = new Float64Array(pos.length);
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [indices[i], indices[i + 1], indices[i + 2]];
    const e1 = [0, 1, 2].map((k) => pos[b * 3 + k] - pos[a * 3 + k]), e2 = [0, 1, 2].map((k) => pos[c * 3 + k] - pos[a * 3 + k]);
    const f = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    for (const v of [a, b, c]) for (let k = 0; k < 3; k++) n[v * 3 + k] += f[k];
  }
  for (let i = 0; i < n.length; i += 3) { const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1; n[i] /= l; n[i + 1] /= l; n[i + 2] /= l; if (!Number.isFinite(n[i + 1])) { n[i] = 0; n[i + 1] = 1; n[i + 2] = 0; } }
  return n;
}

// The city's blocks are chunks of 2 x 2 tiles. The road layers laid over them (junction patches
// and paint, kerbs, lane stripes, road wear) are cut by the same squares, by each triangle's centre, so the
// app can leave out what is too far to see (scene.json city.chunkM, drawM, detailM).
export const CITY_CHUNK_M = 1000;
/** City blocks are drawn while their square is within this of the cab; the road layers within `CITY_DETAIL_M`. */
export const CITY_DRAW_M = 2500;
export const CITY_DETAIL_M = 600;
export const CITY_LAYERS = Object.freeze(['junctions', 'curbs', 'lanes', 'wear', 'bike', 'air']);
function byChunk(layer, parts, keep = () => true) {
  const chunks = new Map();
  for (const part of parts) {
    const P = part.positions, I = part.indices;
    for (let f = 0; f < I.length; f += 3) {
      const tri = [I[f], I[f + 1], I[f + 2]];
      const x = (P[tri[0] * 3] + P[tri[1] * 3] + P[tri[2] * 3]) / 3, z = (P[tri[0] * 3 + 2] + P[tri[1] * 3 + 2] + P[tri[2] * 3 + 2]) / 3;
      if (!keep(x, z)) continue;
      const id = `${layer}_${Math.floor(x / CITY_CHUNK_M)}_${Math.floor(z / CITY_CHUNK_M)}`;
      const mats = chunks.get(id) ?? chunks.set(id, new Map()).get(id);
      const out = mats.get(part.material) ?? mats.set(part.material, { positions: [], normals: [], uvs: [], indices: [], seen: new Map() }).get(part.material);
      for (const v of tri) {
        let j = out.seen.get(v);
        if (j === undefined) {
          j = out.positions.length / 3; out.seen.set(v, j);
          out.positions.push(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]);
          out.normals.push(part.normals[v * 3], part.normals[v * 3 + 1], part.normals[v * 3 + 2]);
          out.uvs.push(part.uvs[v * 2], part.uvs[v * 2 + 1]);
        }
        out.indices.push(j);
      }
    }
  }
  return [...chunks.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([name, mats]) => ({
    name,
    parts: [...mats.entries()].sort(([a], [b]) => a - b).map(([material, { seen, ...p }]) => ({ material, ...p })),
  }));
}

/**
 * The sidewalks' look as the game draws its strips (waterfront/roadside.js createCurbView): one
 * material, harbor-grade/concrete.js's poured concrete, over CONCRETE_SRGB.deck (the strips' vertex
 * colours, curbs.mjs CURB_COLORS, are not read). Its pattern is baked by capture-surface-scans.mjs
 * (SIDEWALKS) over windows that repeat along a strip: the ordinary walk's (`deck`) and Marina Blvd's
 * (`marina`) and the Ferry Building forecourt's (`ferry`); Market St's brick (`brick`) is the
 * game's paver picture in world metres. `add(name, bytes)` takes a picture into the file and gives
 * its number; `windows`: the windows the file's strips take (the deck's always, for the faces).
 * Returns { record, materials: { deck, marina?, ferry?, brick?, face } (material records), finishOf(segment) }.
 */
function sidewalkLook(add, names, windows = ['deck', 'marina', 'ferry']) {
  const scans = readSurfaceScans(), sidewalk = scans?.record.scans.sidewalk;
  if (!sidewalk) throw new Error('no sidewalk pictures: run node visionos/tools/capture-surface-scans.mjs');
  const lin = (hex) => { const v = parseInt(hex.slice(1), 16); return [16, 8, 0].map((k) => ((v >> k) & 255) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)); };
  const deck = lin(CONCRETE_SRGB.deck), base = (scale) => [...deck.map((c) => round(c * sidewalk.colourScale * scale, 5)), 1];
  if (Math.max(...base(1)) > 1) throw new Error('the deck colour is too light to carry the sidewalk pictures\' factor in its tint');
  if (!windows.includes('deck')) windows = ['deck', ...windows];
  const pictures = Object.fromEntries(windows.flatMap((id) => ['colour', 'normal'].map((ch) => [`${id}-${ch}`, add(`sidewalk-${id}-${ch}`, scans.files.get(`sidewalk/${id}-${ch}`))])));
  // (Market St's brick: the paver's own colour times concrete.js's dry tint, its roughness)
  const brick = sidewalk.brick;
  const look = (id) => (id === 'brick'
    ? { base: [...brick.tint, 1], roughness: brick.roughness, metallic: 0, baseTex: pictures['brick-colour'], normalTex: pictures['brick-normal'], sidewalk: id }
    : { base: base(1), roughness: 0.9, metallic: 0, baseTex: pictures[`${id}-colour`], normalTex: pictures[`${id}-normal`], sidewalk: id });
  return {
    record: sidewalk,
    materials: {
      ...Object.fromEntries(windows.map((id) => [id, look(id)])),
      // (the kerb faces, `part` 3: the deck's pour at the strip's edge, `tint *= 0.9`; no relief: the picture's is the top's)
      face: { base: base(0.9), roughness: 0.9, metallic: 0, baseTex: pictures['deck-colour'], sidewalk: 'face' },
    },
    /** roadside.js's finish for a strip: Howard St's setts -4, Marina Blvd's walk -3, else sidewalkFinish (Market St's brick -1, Van Ness -2, 0). */
    finishOf: (segment) => (isHowardMedianPaving(segment) ? -4 : segment.width === MARINA_WALK_WIDTH ? -3 : sidewalkFinish(names.get(segment.edge), segment.a.x, segment.a.z)),
  };
}

/**
 * Kerbs and sidewalk slabs as the web game draws them (waterfront/roadside.js: curbGeometry over
 * curb segments), in parts by `mats` ({ deck, marina, ferry, face }: material numbers) and `look`
 * (sidewalkLook). The top of a strip on Marina Blvd's walk takes the marina window, one of the
 * Ferry Building forecourt's strips (`ferry`, forecourt.mjs createForecourt's `strips`) the ferry
 * window, with its feet lowered to the plaza as roadside.js lowers them (forecourt.mjs
 * finishFerryCurb, run on these vertices); one of Market St's (where `mats` has `brick`) the
 * deck's for its 0.22 m by the kerb and the brick past it, in world metres; every other top the
 * deck's (Howard St's setts are the deck's here); the faces take the deck's pour at the strip's edge.
 *
 * uvs: roadside.js's `slab` metres (along: the kerb point's `s`; across: 0 at the kerb line, the
 * strip's width at its back edge, on the faces too) over the window, v turned over as the road's
 * (row 0 of a picture at its window's first across metre). Along, each segment's u starts within
 * the window's first repeat (the picture repeats), and runs backwards on a strip whose across
 * direction lies to the left of its along: so every top's uvs are a turn, not a mirror, of the strip
 * (right-handed, as RealityKit reads a normal picture). A face reads the deck's picture at its edge,
 * held to the deck window's strip (Marina's back faces at 2.35 m).
 */
function curbParts(segments, mats, look, ferry = new Set()) {
  const g = curbGeometry(segments);
  // (roadside.js: `if (ferry.has(segment)) finishFerryCurb(positions, slab, part, vertex - 6);` at each end;
  // its slab and part go to the game's shader, which the pictures and the faces' edge row stand for here)
  const slabs = new Float32Array(segments.length * 24), partOf = new Float32Array(segments.length * 12);
  segments.forEach((seg, i) => { if (ferry.has(seg)) for (const end of [0, 6]) finishFerryCurb(g.positions, slabs, partOf, i * 12 + end); });
  // curbGeometry: 12 vertices per segment, the 6-point profile (inner foot, inner top, top
  // inner edge, top outer edge, outer top, outer foot) at each end; quads inner face, top,
  // outer face. The web draws it with computed normals; its winding flips with the side of the
  // road, so here each face is wound and lit by its own outward direction (RealityKit culls).
  const nrm = new Float32Array(g.positions.length);
  const facing = (v) => {
    const seg = segments[Math.floor(v / 12)], q = (v % 12) % 6;
    return q === 2 || q === 3 ? [0, 1, 0] : q < 2 ? [-seg.a.nx, 0, -seg.a.nz] : [seg.a.nx, 0, seg.a.nz];
  };
  for (let v = 0; v < g.positions.length / 3; v++) nrm.set(facing(v), v * 3);
  const P = g.positions, indices = Array.from(g.indices);
  for (let f = 0; f < indices.length; f += 3) {
    const [a, b, c] = [indices[f], indices[f + 1], indices[f + 2]];
    const e1 = [0, 1, 2].map((k) => P[b * 3 + k] - P[a * 3 + k]), e2 = [0, 1, 2].map((k) => P[c * 3 + k] - P[a * 3 + k]);
    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const want = facing(a);
    if (n[0] * want[0] + n[1] * want[1] + n[2] * want[2] < 0) { indices[f + 1] = c; indices[f + 2] = b; }
  }
  const windows = look.record.windows, brick = look.record.brick;
  const kinds = segments.map((seg) => {
    if (ferry.has(seg)) return 'ferry';
    const finish = look.finishOf(seg);
    return finish === -3 ? 'marina' : finish === brick.part && mats.brick !== undefined ? 'brick' : 'deck';
  });
  // (per segment: its along direction's sign, and its first repeat of the window)
  const slabX = (seg, end) => seg[end].s ?? (seg[end].x * seg.dx + seg[end].z * seg.dz) / seg.len;
  const turn = segments.map((seg) => {
    const ahead = slabX(seg, 'b') >= slabX(seg, 'a') ? 1 : -1;
    return (seg.a.nx * -seg.dz + seg.a.nz * seg.dx) * ahead > 0 ? 1 : -1;
  });
  const at = (i, end, kind, across) => {
    const seg = segments[i], win = windows[kind], span = win.slabM[0] * win.slabs, [y0, y1] = win.across;
    const start = Math.floor(Math.min(turn[i] * slabX(seg, 'a'), turn[i] * slabX(seg, 'b')) / span);
    return [turn[i] * slabX(seg, end) / span - start, -(across - y0) / (y1 - y0)];
  };
  // A brick strip's top is the pour for its first kerbBandM in from the kerb line, then the brick
  // (concrete.js: `vHgSlab.y > .22`): its top quad is cut there, the cut's two points (`split`) after
  // the strips' own, the slab's across running straight from 0 to the strip's width over the top.
  const base = P.length / 3, split = [];
  const pos = Float32Array.from([...P, ...segments.flatMap((seg, i) => (kinds[i] !== 'brick' ? [] : [0, 6].flatMap((end) => {
    split.push({ i, end: end ? 'b' : 'a' });
    const t = brick.kerbBandM / seg.width, p2 = i * 12 + end + 2, p3 = p2 + 1;
    return [0, 1, 2].map((k) => P[p2 * 3 + k] + (P[p3 * 3 + k] - P[p2 * 3 + k]) * t);
  })))]);
  const nrms = Float32Array.from([...nrm, ...split.flatMap(() => [0, 1, 0])]);
  const uv = (v) => {
    if (v >= base) { const { i, end } = split[v - base]; return at(i, end, 'deck', brick.kerbBandM); }
    const i = Math.floor(v / 12), seg = segments[i], q = (v % 12) % 6, end = v % 12 < 6 ? 'a' : 'b';
    const top = q === 2 || q === 3, kind = top && kinds[i] !== 'brick' ? kinds[i] : 'deck';
    const across = q < 3 ? 0 : seg.width, y = top ? across : Math.min(across, windows.deck.across[1] - 0.1);
    return at(i, end, kind, y);
  };
  // (the brick in world metres, as the ground's paving: (x, -z) over the paver's 3.2 m)
  const uvBrick = (v) => [pos[v * 3] / brick.sizeM, -pos[v * 3 + 2] / brick.sizeM];
  const tris = [], up = (a, b, c) => {
    const e1 = [0, 1, 2].map((k) => pos[b * 3 + k] - pos[a * 3 + k]), e2 = [0, 1, 2].map((k) => pos[c * 3 + k] - pos[a * 3 + k]);
    return e1[2] * e2[0] - e1[0] * e2[2] > 0 ? [a, b, c] : [a, c, b];
  };
  for (let f = 0; f < indices.length / 3; f++) {
    const v0 = indices[f * 3], q = (v0 % 12) % 6, kind = kinds[Math.floor(v0 / 12)], top = q === 2 || q === 3;
    if (top && kind === 'brick') continue;
    tris.push({ v: indices.slice(f * 3, f * 3 + 3), mat: top ? mats[kind] : mats.face, kind });
  }
  split.forEach(({ i, end }, k) => {
    if (end === 'b') return;
    const [a2, b2, ma, mb] = [i * 12 + 2, i * 12 + 8, base + k, base + k + 1], [a3, b3] = [a2 + 1, b2 + 1];
    tris.push({ v: up(a2, b2, mb), mat: mats.deck }, { v: up(a2, mb, ma), mat: mats.deck });
    tris.push({ v: up(ma, mb, b3), mat: mats.brick, kind: 'brick' }, { v: up(ma, b3, a3), mat: mats.brick, kind: 'brick' });
  });
  const src = { pos, nrm: nrms, indices: tris.flatMap((t) => t.v) };
  const byMat = new Map();
  tris.forEach((t, f) => {
    if (t.mat === undefined) throw new Error(`a strip takes the ${t.kind} window, which this file has no material for`);
    (byMat.get(t.mat) ?? byMat.set(t.mat, []).get(t.mat)).push(f);
  });
  return [...byMat.entries()].sort(([x], [y]) => x - y).map(([mat, list]) => ({ material: mat, ...gather(src, list, { uv: mat === mats.brick ? uvBrick : uv }) }));
}

/**
 * The game's lane paint besides the route's stripes that it wears as those (road-paint.js wearPaint
 * with markings.js paintMaterial's look): the side streets' markings (markings.js
 * createNeighborhoodMarkings, every 250 m cell it puts up round the cab as main.js steps it, here
 * every 100 m along the course, the park ride and the held trials' courses), the street fixes' 1800 Montgomery bike lane and
 * Pier 39 crossing (street-fixes/index.js addStreetFixes over the side streets' kerb stream, as
 * main.js gives it), Marina Blvd's lane paint (marina-boulevard/index.js createMarinaBoulevard). The
 * meshes, named as the game names them.
 */
export function gameLanePaint(core, slice) {
  const ground = (x, z) => roadGround(core.world, x, z);
  const meshes = new Map();
  const scene = new Group(), add = scene.add.bind(scene);
  scene.add = (...objects) => { for (const o of objects) meshes.set(o.uuid, o); return add(...objects); };
  const update = createNeighborhoodMarkings(scene, core.route, slice.roads, ground);
  for (const p of alongWays([...core.ways, ...trialWays(core, slice)], 100)) update({ x: p.x, z: p.z });
  const fixes = addStreetFixes(new Group(), { world: core.world, roads: slice.roads, routeCurbs: core.curbs, stream: makeSideCurbs(slice, core.world, core.route), footSurfaces: null, forecourt: core.forecourt });
  const marina = new Group();
  createMarinaBoulevard(marina, core.world, { quality: 'low' });
  const out = [...meshes.values()].filter((m) => m.isMesh && m.material?.name === 'fc:lane-paint');
  fixes.group.traverse((m) => { if (m.isMesh && m.material?.name === 'fc:lane-paint') out.push(m); });
  marina.traverse((m) => { if (m.isMesh && m.material?.name === 'fc:lane-paint') out.push(m); });
  for (const name of ['Neighborhood lane markings', 'The Embarcadero bike lane at 1800 Montgomery', 'Pier 39 crossing and lane lines', 'Marina Boulevard lane paint'])
    if (!out.some((m) => m.name === name)) throw new Error(`the game made no ${name} now`);
  return out;
}

/** Collect a part's triangles into compact vertex arrays (positions, normals, planar or given uvs). */
/**
 * The ground cover over a tile's ground (ground-cover.mjs): every triangle with a corner the game's
 * tintNear turned green, lifted COVER.liftM over the ground, its uvs in the atlas place of the 10 m cell
 * its middle is in (a corner shared by triangles in two places is two vertices).
 */
export function coverPart(ground, tile, plan) {
  if (tile.green.length !== ground.pos.length / 3) throw new Error(`${tile.name}: the cover's layout has ${tile.green.length} vertices, the ground ${ground.pos.length / 3}`);
  const P = [], N = [], U = [], I = [], at = new Map();
  for (let f = 0; f < ground.indices.length; f += 3) {
    const c = [ground.indices[f], ground.indices[f + 1], ground.indices[f + 2]];
    if (!c.some((v) => tile.green[v])) continue;
    const x = (ground.pos[c[0] * 3] + ground.pos[c[1] * 3] + ground.pos[c[2] * 3]) / 3, z = (ground.pos[c[0] * 3 + 2] + ground.pos[c[1] * 3 + 2] + ground.pos[c[2] * 3 + 2]) / 3;
    const place = plan.placeOf(x, z);
    if (!place) throw new Error(`${tile.name}: a covered triangle at ${x.toFixed(1)}, ${z.toFixed(1)} has no place in the cover's atlas`);
    for (const v of c) {
      const key = `${v}:${place.key}`;
      let j = at.get(key);
      if (j === undefined) {
        j = P.length / 3; at.set(key, j);
        const vx = ground.pos[v * 3], vz = ground.pos[v * 3 + 2];
        P.push(round(vx, 4), round(ground.pos[v * 3 + 1] + COVER.liftM, 4), round(vz, 4));
        N.push(round(ground.nrm[v * 3], 5), round(ground.nrm[v * 3 + 1], 5), round(ground.nrm[v * 3 + 2], 5));
        U.push(...coverUv(place, plan.atlas, vx, vz).map((u) => round(u, 7)));
      }
      I.push(j);
    }
  }
  return { positions: P, normals: N, uvs: U, indices: I };
}

/**
 * The part of a photographed coastal site (capture-coastal-ground.mjs: the game's own mesh, 4.5 cm over
 * its drawn ground) whose triangles' middles lie in one tile's square, with the site's normals (made
 * over the whole site, as the game's computeVertexNormals) and its uvs in the baked picture's bounds
 * (ground.js's uv over the site's bounds, cut to the picture's). Only what carries the site's outline is
 * kept (coastalOutline): a triangle at its edge is halved, and halved again, down to COASTAL_SPLITS (to
 * legs of COASTAL_LEG_M: the 2.5 m parts the game lays a cell in beside a street are not halved), each
 * half on the same plane, its normal the corners' blend.
 */
export function coastalPart(site, normals, picture, square, outline = () => 2, raise = 0) {
  const { positions: P0, indices: I0 } = site, [x0, z0, x1, z1] = square;
  const [lx, lz] = picture.lo, [hx, hz] = picture.hi;
  const P = [], N = [], U = [], I = [], at = new Map();
  // (a corner: [x, y, z, nx, ny, nz]; one vertex for each place, the lattice's and the halves', and its normal: where the
  // game's mesh joins a whole cell's triangle to a neighbour's parts of 2.5 m (landscape/patch.mjs, since main 00232d1e also
  // its larger triangles up to a tile's edge) a half of the whole cell's edge lands on a part's corner, and the game shades each
  // from its own normal, the whole cell's blended along its edge and the part's its own)
  const corner = (v) => [P0[v * 3], P0[v * 3 + 1], P0[v * 3 + 2], normals[v * 3], normals[v * 3 + 1], normals[v * 3 + 2]];
  const half = (a, b) => {
    const q = a.map((e, k) => (e + b[k]) / 2), n = Math.hypot(q[3], q[4], q[5]) || 1;
    return [q[0], q[1], q[2], q[3] / n, q[4] / n, q[5] / n];
  };
  const vertex = (q) => {
    const key = `${q[0]},${q[2]},${round(q[3], 5)},${round(q[4], 5)},${round(q[5], 5)}`;
    let j = at.get(key);
    if (j === undefined) {
      j = P.length / 3; at.set(key, j);
      P.push(round(q[0], 4), round(q[1] + raise, 4), round(q[2], 4));
      N.push(round(q[3], 5), round(q[4], 5), round(q[5], 5));
      U.push(round((q[0] - lx) / (hx - lx), 7), round(1 - (q[2] - lz) / (hz - lz), 7));
    }
    return j;
  };
  const emit = (tri, depth) => {
    const seen = outline(tri.map((q) => [q[0], q[2]]));
    if (!seen) return;
    const leg = Math.max(tri[0][0], tri[1][0], tri[2][0]) - Math.min(tri[0][0], tri[1][0], tri[2][0]);
    if (seen === 2 || depth === COASTAL_SPLITS || leg <= COASTAL_LEG_M + 1e-6) { for (const q of tri) I.push(vertex(q)); return; }
    const [a, b, c] = tri, ab = half(a, b), bc = half(b, c), ca = half(c, a);
    for (const t of [[a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]]) emit(t, depth + 1);
  };
  for (let t = 0; t < I0.length; t += 3) {
    const c = [I0[t], I0[t + 1], I0[t + 2]];
    const x = (P0[c[0] * 3] + P0[c[1] * 3] + P0[c[2] * 3]) / 3, z = (P0[c[0] * 3 + 2] + P0[c[1] * 3 + 2] + P0[c[2] * 3 + 2]) / 3;
    if (x >= x0 && x < x1 && z >= z0 && z < z1) emit(c.map(corner), 0);
  }
  return { positions: P, normals: N, uvs: U, indices: I };
}

/**
 * Where two sites overlap (the Great Meadow on Upper Fort Mason, Marina Green's west edge on Crissy
 * Field's), the game draws the later one over the earlier (ground.js makes them in its `surfaces`
 * order, three draws same-placed see-through meshes in the order made, neither writing depth); the
 * scene raises the later one this much over the one under it, so the depth RealityKit writes keeps
 * that order and the two never fight.
 */
export const COASTAL_STACK_M = 0.01;

/** Each site's raise over the game's 4.5 cm (COASTAL_STACK_M for each site under it), in the record's order. */
export function coastalStack(sites) {
  const over = (a, b) => a.lo[0] < b.hi[0] && b.lo[0] < a.hi[0] && a.lo[1] < b.hi[1] && b.lo[1] < a.hi[1];
  const level = [];
  for (const [k, s] of sites.entries()) level.push(Math.max(-1, ...sites.slice(0, k).map((e, j) => (over(e.picture, s.picture) ? level[j] : -1))) + 1);
  return level.map((n) => n * COASTAL_STACK_M);
}

/**
 * How many times a site's 10 m triangle is halved along its outline's edge: to 2.5 m legs (32,824
 * triangles over the course's tiles; one more halving takes about two and a half times as many for a
 * strip a metre narrower).
 */
export const COASTAL_SPLITS = 2;
/** The leg no halving goes under (a 10 m leg halved COASTAL_SPLITS times; the game's own parts, landscape/patch.mjs, are as small). */
export const COASTAL_LEG_M = 2.5;

/**
 * Whether a site's outline is whole (opaque) over all of a triangle, a texel round it too: a site drawn
 * under it shows nothing there in the game, so the scene leaves that out.
 */
export function coastalOpaque(picture, alpha) {
  const { lo, hi, width, height } = picture;
  const ti = (x) => (x - lo[0]) / (hi[0] - lo[0]) * width, tj = (z) => (z - lo[1]) / (hi[1] - lo[1]) * height;
  return (corners) => {
    const is = corners.map((q) => ti(q[0])), js = corners.map((q) => tj(q[1]));
    const i0 = Math.floor(Math.min(...is)) - 1, i1 = Math.floor(Math.max(...is)) + 1, j0 = Math.floor(Math.min(...js)) - 1, j1 = Math.floor(Math.max(...js)) + 1;
    if (i0 < 0 || j0 < 0 || i1 >= width || j1 >= height) return false;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (alpha.px[(j * alpha.width + i) * alpha.channels] < 255) return false;
    return true;
  };
}

/**
 * How much of a site's outline (its alpha picture, a texel round it kept for the picture's filtering
 * at the edge) a triangle carries: 0 none, 1 some, 2 all of it. The game draws the whole mesh without
 * writing depth, so the ground and its cover show through it outside the outline; RealityKit's blend
 * writes depth (PhysicallyBasedMaterial.writesDepth, true unless told; turning it off would let the
 * cover, drawn after the lawn in RealityKit's own order, cover the lawn), so the scene leaves out what
 * carries none and halves the triangles at the outline's edge (coastalPart), and the cover under the
 * rest stays. A triangle under the whole outline of a site drawn over this one (`over`) carries none.
 */
export function coastalOutline(picture, alpha, over = []) {
  const { lo, hi, width, height } = picture;
  const ti = (x) => (x - lo[0]) / (hi[0] - lo[0]) * width, tj = (z) => (z - lo[1]) / (hi[1] - lo[1]) * height;
  const hidden = over.map((o) => coastalOpaque(o.picture, o.alpha));
  return (corners) => {
    if (hidden.some((h) => h(corners))) return 0;
    const is = corners.map((q) => ti(q[0])), js = corners.map((q) => tj(q[1]));
    const i0 = Math.max(0, Math.floor(Math.min(...is)) - 1), i1 = Math.min(width - 1, Math.floor(Math.max(...is)) + 1);
    const j0 = Math.max(0, Math.floor(Math.min(...js)) - 1), j1 = Math.min(height - 1, Math.floor(Math.max(...js)) + 1);
    let some = false, all = true;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      if (alpha.px[(j * alpha.width + i) * alpha.channels] > 0) some = true; else all = false;
    }
    return some ? (all ? 2 : 1) : 0;
  };
}

/**
 * The part of a Golden Gate Park patch (capture-park-ground.mjs: the game's own lattice, 7.5 cm over its
 * drawn ground, 9.5 cm for the detailed two) whose triangles' middles lie in one tile's square and in
 * one of its kept blocks, with the patch's normals (made over the whole patch, as the game's
 * computeVertexNormals) and its uvs in the block's place in the patch's atlas. A triangle under none of
 * the outline (no texel round it at the alpha test or over) is left out: the material's test would
 * draw none of it.
 */
export function parkPart(site, normals, rec, alpha, square) {
  const { positions: P0, indices: I0 } = site, [x0, z0, x1, z1] = square;
  const { width: W, height: H } = rec.atlas, cut = Math.ceil(PARK_CUTOFF * 255);
  const P = [], N = [], U = [], I = [], at = new Map();
  const blockOf = (x, z) => rec.blocks.findIndex((b) => x >= b.bounds[0] && x < b.bounds[2] && z >= b.bounds[1] && z < b.bounds[3]);
  const texel = (b, x, z) => [b.at[0] + (x - b.bounds[0]) / b.texel, b.at[1] + (z - b.bounds[1]) / b.texel];
  const seen = (b, corners) => {
    const ts = corners.map(([x, z]) => texel(b, x, z));
    const i0 = Math.max(0, Math.floor(Math.min(...ts.map((t) => t[0]))) - 1), i1 = Math.min(W - 1, Math.floor(Math.max(...ts.map((t) => t[0]))) + 1);
    const j0 = Math.max(0, Math.floor(Math.min(...ts.map((t) => t[1]))) - 1), j1 = Math.min(H - 1, Math.floor(Math.max(...ts.map((t) => t[1]))) + 1);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (alpha.px[(j * alpha.width + i) * alpha.channels] >= cut) return true;
    return false;
  };
  const vertex = (k, v) => {
    const key = k + ':' + v;
    let j = at.get(key);
    if (j === undefined) {
      const b = rec.blocks[k], x = P0[v * 3], z = P0[v * 3 + 2], [u, w] = texel(b, x, z);
      j = P.length / 3; at.set(key, j);
      P.push(round(x, 4), round(P0[v * 3 + 1], 4), round(z, 4));
      N.push(round(normals[v * 3], 5), round(normals[v * 3 + 1], 5), round(normals[v * 3 + 2], 5));
      U.push(round(u / W, 7), round(1 - w / H, 7));
    }
    return j;
  };
  for (let t = 0; t < I0.length; t += 3) {
    const c = [I0[t], I0[t + 1], I0[t + 2]];
    const x = (P0[c[0] * 3] + P0[c[1] * 3] + P0[c[2] * 3]) / 3, z = (P0[c[0] * 3 + 2] + P0[c[1] * 3 + 2] + P0[c[2] * 3 + 2]) / 3;
    if (!(x >= x0 && x < x1 && z >= z0 && z < z1)) continue;
    const k = blockOf(x, z);
    if (k < 0 || !seen(rec.blocks[k], c.map((v) => [P0[v * 3], P0[v * 3 + 2]]))) continue;
    for (const v of c) I.push(vertex(k, v));
  }
  return { positions: P, normals: N, uvs: U, indices: I };
}

function gather(src, tris, { uv = null } = {}) {
  const map = new Map(), P = [], N = [], U = [], I = [];
  for (const t of tris) for (let k = 0; k < 3; k++) {
    const v = src.indices[t * 3 + k];
    let j = map.get(v);
    if (j === undefined) {
      j = P.length / 3; map.set(v, j);
      P.push(round(src.pos[v * 3], 4), round(src.pos[v * 3 + 1], 4), round(src.pos[v * 3 + 2], 4));
      N.push(round(src.nrm[v * 3], 5), round(src.nrm[v * 3 + 1], 5), round(src.nrm[v * 3 + 2], 5));
      const [u, w] = uv(v);
      U.push(round(u, 5), round(w, 5));
    }
    I.push(j);
  }
  return { positions: P, normals: N, uvs: U, indices: I };
}

/**
 * The game's worn paint (capture-road-paint.mjs) over a paint mesh: each triangle cut by the grid
 * of the world `look.cellM` a side (whole metres or halves), each piece reading, in the atlas, the 1 m tile of the level of wear the game's
 * noise gives its cell's middle (`paintWorn` for `look`), at (x, -z) within its metre as the asphalt
 * reads its scan. `normals` (the game's own at each corner, as street-markings.ts gives its bars the
 * ground's) go along with the cuts; without, the paint faces straight up. `keep(x, z)` keeps a polygon
 * by its centre. Returns the part's arrays and the levels' use.
 */
export function wornPaintPart(positions, indices, look, { normals = null, keep = () => true } = {}) {
  const P = [], N = [], U = [], I = [], cell = look.cellM, film = PAINT.filmM, levels = new Map(), used = new Array(PAINT.levels).fill(0);
  const levelAt = (cx, cz) => {
    const key = `${cx},${cz}`;
    let k = levels.get(key);
    if (k === undefined) { k = levelOf(paintWorn((cx + 0.5) * cell, (cz + 0.5) * cell, look)); levels.set(key, k); }
    return k;
  };
  // (Sutherland-Hodgman against one side of a grid line: axis 0 is x, 2 is z; sign +1 keeps >= at, -1 keeps <= at)
  const clip = (poly, axis, at, sign) => {
    const out = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length], da = (a[axis] - at) * sign, db = (b[axis] - at) * sign;
      if (da >= 0) out.push(a);
      if ((da >= 0) !== (db >= 0)) { const t = da / (da - db); out.push(a.map((v, k) => v + (b[k] - v) * t)); }
    }
    return out;
  };
  // (two triangles in a row that share an edge are the halves of one of the game's quads: a stripe,
  // or a cell of a bar's grid; each is cut whole, so fewer pieces come of it)
  const corner = (v) => [positions[v * 3], positions[v * 3 + 1], positions[v * 3 + 2], ...(normals ? [normals[v * 3], normals[v * 3 + 1], normals[v * 3 + 2]] : [0, 1, 0])];
  const polys = [];
  for (let t = 0; t < indices.length; t += 3) {
    const a = [indices[t], indices[t + 1], indices[t + 2]], b = t + 5 < indices.length ? [indices[t + 3], indices[t + 4], indices[t + 5]] : null;
    const shared = b ? a.filter((v) => b.includes(v)) : [];
    if (shared.length === 2) {
      // (a's edge u -> v that b runs v -> u: the quad is u, b's fourth corner, v, a's third)
      const i = [0, 1, 2].find((k) => shared.includes(a[k]) && shared.includes(a[(k + 1) % 3]));
      const u = a[i], v = a[(i + 1) % 3], w = a[(i + 2) % 3], x = b.find((c) => c !== u && c !== v);
      const j = b.indexOf(v);
      if (b[(j + 1) % 3] === u) {
        const quad = [u, x, v, w].map(corner);
        let turn = 0, convex = true;
        for (let k = 0; k < 4; k++) {
          const p = quad[k], q = quad[(k + 1) % 4], r = quad[(k + 2) % 4];
          const c = (q[0] - p[0]) * (r[2] - q[2]) - (q[2] - p[2]) * (r[0] - q[0]);
          if (Math.abs(c) < 1e-12) continue;
          if (turn === 0) turn = Math.sign(c); else if (Math.sign(c) !== turn) convex = false;
        }
        if (convex) { polys.push(quad); t += 3; continue; }
      }
    }
    polys.push(a.map(corner));
  }
  for (const tri of polys) {
    const cx0 = tri.reduce((sum, p) => sum + p[0], 0) / tri.length, cz0 = tri.reduce((sum, p) => sum + p[2], 0) / tri.length;
    if (!keep(cx0, cz0)) continue;
    const xs = tri.map((p) => p[0]), zs = tri.map((p) => p[2]);
    for (let cx = Math.floor(Math.min(...xs) / cell); cx * cell < Math.max(...xs); cx++) {
      for (let cz = Math.floor(Math.min(...zs) / cell); cz * cell < Math.max(...zs); cz++) {
        let poly = clip(clip(tri, 0, cx * cell, 1), 0, (cx + 1) * cell, -1);
        poly = clip(clip(poly, 2, cz * cell, 1), 2, (cz + 1) * cell, -1);
        if (poly.length < 3) continue;
        let area = 0;
        for (let i = 1; i + 1 < poly.length; i++) area += Math.abs((poly[i][0] - poly[0][0]) * (poly[i + 1][2] - poly[0][2]) - (poly[i][2] - poly[0][2]) * (poly[i + 1][0] - poly[0][0])) / 2;
        if (area < 1e-6) continue;
        const k = levelAt(cx, cz), mx = Math.floor((cx * cell) / film) * film, mz = Math.floor((cz * cell) / film) * film;
        used[k] += area;
        const off = P.length / 3;
        for (const q of poly) {
          P.push(round(q[0], 4), round(q[1], 4), round(q[2], 4));
          const nl = Math.hypot(q[3], q[4], q[5]) || 1;
          N.push(round(q[3] / nl, 5), round(q[4] / nl, 5), round(q[5] / nl, 5));
          const [u, v] = levelUv(k, Math.min(1, Math.max(0, (q[0] - mx) / film)), Math.min(1, Math.max(0, 1 - (q[2] - mz) / film)));
          U.push(round(u, 6), round(v, 6));
        }
        // (the piece keeps the triangle's turn: a fan from its first corner)
        for (let i = 1; i + 1 < poly.length; i++) I.push(off, off + i, off + i + 1);
      }
    }
  }
  return { part: { positions: P, normals: N, uvs: U, indices: I }, used };
}

// The web game lays each drawn tile on the ground the car drives, in two steps this mirrors.
//
// Conform (waterfront/city.js prepareTile: city/terrain.js conformField and conformGeometry): the
// driven lattice is the surveyed one with the course grade, the waterfront grades and each street
// correction applied (waterfront/world.mjs); every ground and road vertex takes the difference
// between the two under it, each read with the drawn ground's own triangle split (heightOnField).
//
// Drape (src/render/tile-streamer.ts gltfSteps: pavement-drape.ts drapePavement, the game's own
// function, called here): a road ribbon's 8 m samples can bridge a 10 m terrain crest or sag by
// most of a metre on a hill, so each ground-level ribbon triangle is cut on the lattice's cells
// and diagonals and every piece keeps the ribbon's own lift over the ground under it. The game
// drapes on the surveyed lattice and then conforms; draping the conformed ribbon on the driven
// lattice gives the same heights (a piece is the ground under it plus the lift carried across its
// triangle either way) and also covers the one tile whose lattice the game refines (Telegraph Hill).
//
// Two things the game's conform also does are left out, because neither place is on this drive or
// within sight of it: the road ribbons it lowers at the Third St crossing in SoMa
// (soma-streets/crossing.mjs crossingRibbonDrop) and the lift onto the Third St bridge's deck
// (crossings/streets.mjs deckLift). visionos/tests/drift-guard.spec-node.mjs holds the route clear
// of both, and the game's conform to the lines read here.
//
// Buildings stay as surveyed, as in the game.
const TILE_M = 500;
const NO_MOVE = new Matrix4();
async function drivenGround(names) {
  const read = (file) => readFileSync(new URL(`public/tiles/sf/${file}`, root));
  const { world } = await loadWorld(async (url) => new Response(read(url.split('/').at(-1))));
  const driven = new Map(world.tiles.filter((t) => t.ground).map((t) => [t.tileId, t.ground]));
  const fields = new Map();
  for (const name of names) {
    const file = new URL(`public/tiles/sf/${name}.collider.json`, root);
    const surveyed = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).ground : null;
    if (surveyed && driven.has(name)) fields.set(name, { surveyed, driven: driven.get(name) });
  }
  const x1 = (g) => g.x0 + (g.nx - 1) * g.cellSizeM, z1 = (g) => g.z0 + (g.nz - 1) * g.cellSizeM;
  const inField = (g, x, z) => x >= g.x0 && z >= g.z0 && x <= x1(g) && z <= z1(g);
  /** Metres the drawn surface moves at (x, z): 0 where no tile of the drive lies under it. */
  const deltaAt = (x, z) => {
    const f = fields.get(`t${Math.floor(x / TILE_M)}_${Math.floor(z / TILE_M)}`);
    if (!f || !inField(f.surveyed, x, z) || !inField(f.driven, x, z)) return 0;
    return heightOnField(f.driven, x, z) - heightOnField(f.surveyed, x, z);
  };
  /** The driven lattices a mesh lies over (tile-streamer.ts pavementFields: its own tile's and its neighbours'). */
  const over = (pos) => {
    let ax = Infinity, az = Infinity, bx = -Infinity, bz = -Infinity;
    for (let i = 0; i < pos.length; i += 3) { ax = Math.min(ax, pos[i]); bx = Math.max(bx, pos[i]); az = Math.min(az, pos[i + 2]); bz = Math.max(bz, pos[i + 2]); }
    return [...fields.values()].map((f) => f.driven).filter((g) => !(g.x0 > bx || g.z0 > bz || x1(g) < ax || z1(g) < az));
  };
  return { deltaAt, over, drivenField: (name) => fields.get(name)?.driven ?? null };
}

/**
 * The game cuts every ribbon triangle its drape moves 2 mm, into about fifteen pieces each: fine
 * for one eye on a desktop GPU, fifteen times the road triangles for two on the headset. Within
 * `nearM` of the drive's route (the road under and ahead of the cab, and the mouths of the streets
 * off it) that is done here as the game does it. Further off a triangle keeps its one flat face
 * unless that face would come within `clearM` of the ground under it (the game's ribbon floats
 * about 0.15 m over its ground; a flat one that sinks into a crest shows as a hole in the street)
 * or hang more than `floatM` over where the game draws it: those are cut as the game cuts them.
 */
export const DRAPE_KEEP = Object.freeze({ nearM: 120, clearM: 0.04, floatM: 0.5 });
/** The game's own threshold (src/render/pavement-drape.ts HEIGHT_EPS): pieces it moves less are the flat triangle. */
export const DRAPE_SAME_M = 0.002;

/** A tile's road or freeway ribbons after the game's drape: the same mesh where nothing needed it. */
function drapeRibbons(m, fields, stats, near) {
  const count = m.pos.length / 3, stride = m.col.length / count, tris = m.indices.length / 3;
  const geo = new BufferGeometry();
  const P0 = Float32Array.from(m.pos);
  geo.setAttribute('position', new BufferAttribute(P0, 3));
  geo.setAttribute('color', new BufferAttribute(Float32Array.from(m.col), stride));
  // (the kerb-to-kerb uvs ride along, for what is laid over the ribbons from them: road-air.mjs)
  if (m.uv) geo.setAttribute('uv', new BufferAttribute(Float32Array.from(m.uv), 2));
  geo.setIndex(m.indices);
  // one group a triangle: the drape keeps groups, so each triangle's pieces can be found again
  for (let f = 0; f < tris; f++) geo.addGroup(f * 3, 3, f);
  const draped = drapePavement(geo, NO_MOVE, fields);
  stats.ribbonTriangles += tris;
  if (!draped) { stats.drawnTriangles += tris; return m; }
  const P = draped.getAttribute('position').array, C = draped.getAttribute('color').array, U = m.uv ? draped.getAttribute('uv').array : null;
  // every drawn corner with its uv, unwelded (a ribbon's ends meet the next one's start at other uvs)
  const soup = U ? { pos: [], uv: [], col: [], indices: [] } : null;
  const soupCorner = (x, y, z, u, v, c) => { soup.indices.push(soup.pos.length / 3); soup.pos.push(x, y, z); soup.uv.push(u, v); soup.col.push(...c); };
  const boxed = fields.map((g) => ({ g, x1: g.x0 + (g.nx - 1) * g.cellSizeM, z1: g.z0 + (g.nz - 1) * g.cellSizeM }));
  const groundAt = (x, z) => {
    const f = boxed.find(({ g, x1, z1 }) => x >= g.x0 && z >= g.z0 && x <= x1 && z <= z1);
    return f ? heightOnField(f.g, x, z) : -Infinity;
  };
  // (the game draws the pieces unwelded; here equal corners are joined again so the ribbon shades smoothly)
  const seen = new Map(), pos = [], col = [], indices = [];
  const corner = (x, y, z, c) => {
    const key = `${round(x, 3)},${round(y, 3)},${round(z, 3)},${c.map((v) => round(v, 4)).join(',')}`;
    let j = seen.get(key);
    if (j === undefined) { j = pos.length / 3; seen.set(key, j); pos.push(x, y, z); col.push(...c); }
    indices.push(j);
  };
  const colour = (A, v) => Array.from({ length: stride }, (_, k) => A[v * stride + k]);
  for (const g of draped.groups) {
    const f = g.materialIndex, ids = [m.indices[f * 3], m.indices[f * 3 + 1], m.indices[f * 3 + 2]];
    const [a, b, c] = ids.map((v) => [P0[v * 3], P0[v * 3 + 1], P0[v * 3 + 2]]);
    // against the flat triangle's own height at each piece corner: how far the drape moves it,
    // how far the flat face would hang over the draped one, and its least clearance over the ground
    const det = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
    let moved = 0, float = 0, clear = Infinity;
    if (Math.abs(det) > 1e-12) for (let v = g.start; v < g.start + g.count; v++) {
      const x = P[v * 3], z = P[v * 3 + 2];
      const l1 = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / det, l2 = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / det;
      const flat = l1 * a[1] + l2 * b[1] + (1 - l1 - l2) * c[1];
      moved = Math.max(moved, Math.abs(P[v * 3 + 1] - flat)); float = Math.max(float, flat - P[v * 3 + 1]);
      clear = Math.min(clear, flat - groundAt(x, z));
    }
    const cut = moved > DRAPE_SAME_M && (near((a[0] + b[0] + c[0]) / 3, (a[2] + b[2] + c[2]) / 3) || clear < DRAPE_KEEP.clearM || float > DRAPE_KEEP.floatM);
    if (!cut) {
      stats.mostLeftFlat = Math.max(stats.mostLeftFlat, moved);
      ids.forEach((v, k) => corner(...[a, b, c][k], colour(m.col, v)));
      if (soup) ids.forEach((v, k) => soupCorner(...[a, b, c][k], m.uv[v * 2], m.uv[v * 2 + 1], colour(m.col, v)));
      continue;
    }
    stats.cut += 1;
    for (let v = g.start; v < g.start + g.count; v++) corner(P[v * 3], P[v * 3 + 1], P[v * 3 + 2], colour(C, v));
    if (soup) for (let v = g.start; v < g.start + g.count; v++) soupCorner(P[v * 3], P[v * 3 + 1], P[v * 3 + 2], U[v * 2], U[v * 2 + 1], colour(C, v));
  }
  stats.drawnTriangles += indices.length / 3;
  return { ...m, pos: Float64Array.from(pos), col: Float64Array.from(col), nrm: null, uv: null, indices, ribbons: soup };
}

async function exportCity(slice) {
  const tiles = slice.render.tiles;
  const replaced = new Set(slice.landmarks.flatMap((l) => l.replaces ?? []));
  const data = [];
  for (const name of tiles) data.push({ name, ...(await readTile(name)) });
  const gameModels = gameModelSites(slice, data, replaced);
  const cuts = buildingCuts(slice, data);
  const { deltaAt, over, drivenField } = await drivenGround(tiles);
  // A tile whose streets the game levels (road-level/), or grades on a finer lattice of its own (Telegraph Hill, the road
  // bench): city.js loadTile has prepareTelegraphMesh redraw the shipped ground's changed 10 m cells on the graded lattice
  // (the game's own regradeGround, ground-cover.mjs gameRegrade, which the cover's layout runs too) before the streamer's
  // drop and conform, on the cells the cover's layout picked (REGRADE_KEEP: the game's lattice near the drive, the shipped
  // ground farther off wherever it stays within 4 cm of the graded). Since main 00232d1e the game levels 26 more tiles'
  // streets, the Marina's, Bay St's and Beach St's among them, where a shipped 10 m triangle stood up to 16 cm off the
  // street the game draws.
  // (the ground's colours counted first, on the tiles' own triangles as shipped, less those the streamer drops on the
  // water: the regrade, the shore's blend and the cuts below keep those colours but split triangles into many pieces, which
  // would weigh the levelled streets' and the shore's in the count)
  const key = (col, v) => [col[v * 4], col[v * 4 + 1], col[v * 4 + 2]].map((c) => round(c, 4)).join(',');
  const groundColors = new Map();
  for (const t of data) {
    const m = t.ground; if (!m) continue;
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(Float32Array.from(m.pos), 3));
    geo.setIndex(new BufferAttribute(Uint32Array.from(m.indices), 1));
    dropWaterTriangles(geo, NO_MOVE);
    const kept = geo.getIndex().array;
    for (let i = 0; i < kept.length; i += 3) { const k = key(m.col, kept[i]); groundColors.set(k, (groundColors.get(k) ?? 0) + 1); }
  }
  const coverPlan = await coverLayout(slice);
  const regraded = { tiles: 0, removed: 0, added: 0 }, newCorners = new Map();
  for (const t of data) {
    const cells = coverPlan.regradedCells.get(t.name), g = t.ground, got = g && cells ? gameRegrade(g, drivenField(t.name), cells) : null;
    if (!got) continue;
    t.ground = { ...g, pos: Float64Array.from(got.pos), nrm: Float64Array.from(got.nrm), col: Float64Array.from(got.col), indices: Array.from(got.indices) };
    newCorners.set(t.name, got.shipped);
    regraded.tiles++; regraded.removed += got.removed; regraded.added += got.added;
  }
  const core = createDriveCore(slice);
  // metres from the drive's route lines (the course's, the park ride's), to the nearest of their points 5 m apart (a 100 m grid of them)
  const along = new Map();
  for (const p of alongWays(core.ways, 5)) {
    const k = `${Math.floor(p.x / 100)},${Math.floor(p.z / 100)}`;
    (along.get(k) ?? along.set(k, []).get(k)).push(p);
  }
  const nearRoute = (x, z, within) => {
    const i = Math.floor(x / 100), j = Math.floor(z / 100), n = Math.ceil(within / 100);
    for (let a = i - n; a <= i + n; a++) for (let b = j - n; b <= j + n; b++)
      for (const p of along.get(`${a},${b}`) ?? []) if (Math.hypot(p.x - x, p.z - z) <= within) return true;
    return false;
  };
  const near = (x, z) => nearRoute(x, z, DRAPE_KEEP.nearM);
  // Ground on the water plane is dropped so the bay shows through (src/render/tile-streamer.ts: the
  // game's own dropWaterTriangles, on the tile as surveyed, before its conform, as the streamer does it)
  // (with the plan area dropped, m²: the cuts and the shore's blend below split the ground's triangles, so
  // what is left on the water plane is measured by area, not counted)
  const water = { tiles: 0, triangles: 0, areaM2: 0 };
  const planArea = (pos, indices) => {
    let sum = 0;
    for (let f = 0; f < indices.length; f += 3) {
      const a = indices[f] * 3, b = indices[f + 1] * 3, c = indices[f + 2] * 3;
      sum += Math.abs((pos[b] - pos[a]) * (pos[c + 2] - pos[a + 2]) - (pos[c] - pos[a]) * (pos[b + 2] - pos[a + 2])) / 2;
    }
    return sum;
  };
  for (const t of data) {
    if (!t.ground) continue;
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(Float32Array.from(t.ground.pos), 3));
    geo.setIndex(new BufferAttribute(Uint32Array.from(t.ground.indices), 1));
    const dropped = dropWaterTriangles(geo, NO_MOVE);
    if (!dropped) continue;
    const before = planArea(t.ground.pos, t.ground.indices);
    t.ground.indices = Array.from(geo.getIndex().array);
    water.tiles++; water.triangles += dropped; water.areaM2 += before - planArea(t.ground.pos, t.ground.indices);
  }
  water.areaM2 = Math.round(water.areaM2);
  // (the regrade's new corners stand on the graded ground, where the game drops and tints them; the conform below adds
  // to every corner what the driven ground is over the surveyed, so here they are put back by that first, onto the
  // surveyed ground the shipped ones stand on, and after the conform they stand on the driven ground, as the game's do)
  for (const t of data) {
    const from = newCorners.get(t.name);
    if (from === undefined) continue;
    const P = t.ground.pos;
    for (let i = from * 3; i < P.length; i += 3) P[i + 1] -= deltaAt(P[i], P[i + 2]);
  }
  // The game's cuts into its ground (capture-ground-edits.mjs, from its own ground material: shore.js's
  // surveyed shorelines at Piers 1 to 7, Fisherman's Wharf and Pier 39, Rincon's seawall), on the tile as
  // surveyed: the lattice there stands over the bay as shelves where the game shows the water. The grass's
  // layout (ground-cover.mjs, a flag a vertex) grows with the pieces a cut makes.
  const edits = readGroundEdits();
  if (!edits) throw new Error('no ground edit pictures: run node visionos/tools/capture-ground-edits.mjs');
  const editsStale = groundEditsStale();
  if (editsStale.length) throw new Error(`the ground edit pictures are stale (${editsStale.join(', ')}): run node visionos/tools/capture-ground-edits.mjs`);
  const coverTiles = new Map(coverPlan.tiles.map((t) => [t.name, t]));
  const shoreCuts = groundCuts(edits.record, edits.files);
  const groundCut = { tiles: 0, dropped: 0, split: 0, pieces: 0 };
  // (then the shore's colours blended as the game blends them across a triangle, ground-edits.mjs blendShore)
  const shoreBlend = { tiles: 0, triangles: 0, pieces: 0 };
  for (const t of data) {
    if (!t.ground) continue;
    const cover = coverTiles.get(t.name);
    const got = blendShore(t.ground, cover?.green ?? null, isWaterColour);
    if (!got.ground) continue;
    t.ground = got.ground;
    if (cover) coverTiles.set(t.name, { ...cover, green: got.green });
    shoreBlend.tiles++; shoreBlend.triangles += got.blended; shoreBlend.pieces += got.pieces;
  }
  for (const t of data) {
    if (!t.ground) continue;
    const cover = coverTiles.get(t.name);
    const got = cutGround(t.ground, cover?.green ?? null, shoreCuts);
    if (!got.ground) continue;
    t.ground = got.ground;
    if (cover) coverTiles.set(t.name, { ...cover, green: got.green });
    groundCut.tiles++; groundCut.dropped += got.stats.dropped; groundCut.split += got.stats.split; groundCut.pieces += got.stats.pieces;
  }
  // (and its paints over the ground, after its grass: Pier ½'s panels, Pier 27's plaza, Rincon's pavers)
  const groundPaint = groundPaints(edits.record, edits.files);
  const paintTriangles = Object.fromEntries(groundPaint.map((p) => [p.area.id, 0]));
  const conformed = { vertices: 0, most: 0, ribbonTriangles: 0, cut: 0, drawnTriangles: 0, mostLeftFlat: 0, regraded };
  for (const t of data) for (const layer of ['ground', 'roads', 'freeways']) {
    const pos = t[layer]?.pos; if (!pos) continue;
    for (let i = 0; i < pos.length; i += 3) {
      // (city.js prepareTile: the lattice delta, and on the ground's roads Lombard's crooked block lowered between its kerbs)
      const d = deltaAt(pos[i], pos[i + 2]) + (layer === 'roads' ? lombardRibbonDrop(pos[i], pos[i + 2]) : 0);
      if (Math.abs(d) < 1e-9) continue;
      pos[i + 1] += d; conformed.vertices += 1; conformed.most = Math.max(conformed.most, Math.abs(d));
    }
    if (layer !== 'ground') t[layer] = drapeRibbons(t[layer], over(pos), conformed, near);
  }
  // colours across the whole slice (the ground's counted above)
  const buildingColors = new Map(), roadColors = new Map();
  for (const t of data) {
    for (const [name, map] of [['roads', roadColors], ['freeways', roadColors], ['buildings', buildingColors]]) {
      const m = t[name]; if (!m) continue;
      for (let i = 0; i < m.indices.length; i += 3) { const k = key(m.col, m.indices[i]); map.set(k, (map.get(k) ?? 0) + 1); }
    }
  }
  const groundK = cluster(groundColors, 8), roadK = cluster(roadColors, 8), buildingK = cluster(buildingColors, 14);
  const images = [], materials = [], matIndex = new Map();
  const image = (name, bytes) => { images.push({ name, bytes, mime: 'image/png' }); return images.length - 1; };
  const groundTex = image('ground-detail', greyTexture(256, 8, 3, 196, 255));
  const roadTex = image('asphalt', greyTexture(256, 32, 5, 200, 255));
  // The game's asphalt scan, as its shader lays it on a road (capture-surface-scans.mjs): on every
  // road colour it lays in full, in world metres, with the road's colour as the tint.
  const scans = readSurfaceScans();
  if (!scans?.record.scans.asphalt) throw new Error('no surface scans: run node visionos/tools/capture-surface-scans.mjs');
  const asphalt = scans.record.scans.asphalt, asphaltM = asphalt.sizeM;
  const asphaltTex = Object.fromEntries(['colour', 'normal', 'orm'].map((ch) => [ch, image(`asphalt-scan-${ch}`, scans.files.get(`asphalt/${ch}`))]));
  // The far asphalt's darkening (waterfront/city-air/shaders.js ROAD_AIR) in the colour picture's own
  // levels; the scan's factor over its mean is up to the picture's brightest texel times the colour scale.
  const asphaltDark = (() => {
    const picture = readPNG(scans.files.get('asphalt/colour'));
    if (picture.channels !== 3 || picture.width !== picture.height) throw new Error('the asphalt colour picture is not a square RGB picture');
    const levels = darkPictures(picture.px, picture.width, picture.height, asphaltM / picture.width);
    const brightest = picture.px.reduce((a, v) => Math.max(a, v), 0);
    return {
      levels, texelM: asphaltM / picture.width, brightest: ((brightest / 255 + 0.055) / 1.055) ** 2.4 * asphalt.colourScale,
      mips: levels.map((l) => image(`asphalt-scan-colour-air-${l.level}`, encodePNG(l.width, l.height, 3, l.rgb))),
      pictures: levels.map((l) => sha256(encodePNG(l.width, l.height, 3, l.rgb))),
    };
  })();
  // The game's concrete scan and paving on the pale ground (capture-surface-scans.mjs): the window
  // of its running bond, at the share of paving nearest the ground colour's own.
  const concrete = scans.record.scans.concrete;
  if (!concrete) throw new Error('no concrete scan: run node visionos/tools/capture-surface-scans.mjs');
  const pavingM = [concrete.window.slabM[0] * concrete.window.slabs[0], concrete.window.slabM[1] * concrete.window.slabs[1]];
  const pavingTex = Object.fromEntries(Object.keys(concrete.files).map((ch) => [ch, image(`concrete-scan-${ch}`, scans.files.get(`concrete/${ch}`))]));
  // The game's worn paint film (capture-road-paint.mjs): the lane stripes and the junctions' bars
  // take its colour, roughness, occlusion and relief, and its durability through their level of wear.
  const roadPaint = readRoadPaint();
  if (!roadPaint) throw new Error('no road paint pictures: run node visionos/tools/capture-road-paint.mjs');
  const paintTex = Object.fromEntries(['colour', 'opacity', 'normal', 'orm'].map((ch) => [ch, image(`road-paint-${ch}`, roadPaint.files.get(ch))]));
  // (the opacity's own mip levels, 1 to 8, which carry road-paint.js's far fade: capture-road-paint.mjs paintOpacityMips)
  const opacityMips = Object.entries(roadPaint.record.pictures).filter(([, p]) => p.level).sort((a, b) => a[1].level - b[1].level)
    .map(([ch, p], i) => { if (p.level !== i + 1) throw new Error(`the road paint's opacity has no mip level ${i + 1}`); return image(`road-paint-${ch}`, roadPaint.files.get(ch)); });
  const paintUse = Object.fromEntries(Object.keys(PAINT_WEAR).map((kind) => [kind, new Array(PAINT.levels).fill(0)]));
  const lanePaint = {};
  const paintMaterial = (id, rgb, kind) => material(id, () => ({ base: [...base(rgb).slice(0, 3), PAINT_WEAR[kind].opacity], roughness: 1, metallic: 0,
    baseTex: paintTex.colour, opacityTex: paintTex.opacity, opacityMips, normalTex: paintTex.normal, mrTex: paintTex.orm, occlusionTex: paintTex.orm, alpha: 'blend', paint: kind }));
  const wallPlain = image('wall-plain', greyTexture(128, 4, 7, 214, 250));
  const windowSets = GLAZING.map((c) => (c.g > 0 ? windowTextures(c.g) : null));
  const windowTex = windowSets.map((w, i) => (w ? { albedo: image(`windows-${GLAZING[i].id}`, w.albedo), rough: image(`windows-${GLAZING[i].id}-roughness`, w.roughness) } : null));
  const isWater = isWaterColour;
  function material(id, make) {
    if (!matIndex.has(id)) { materials.push({ name: id, ...make() }); matIndex.set(id, materials.length - 1); }
    return matIndex.get(id);
  }
  const base = (c) => [round(c[0], 5), round(c[1], 5), round(c[2], 5), 1];
  // (the road as drawn, the tiles' and the junction boxes': where the asphalt's saw-cut patches are cut)
  const patchSurfaces = [];
  // The game's grass and scrub on the ground (city/ground-cover.js), over the paving as much as the
  // game's cover is: capture-ground-cover.mjs's pictures of its own ground material, in ground-cover.mjs's places.
  const coverShot = readGroundCover();
  if (!coverShot) throw new Error('no ground cover pictures: run node visionos/tools/capture-ground-cover.mjs');
  if (coverShot.record.layout.hash !== coverPlan.hash) throw new Error('the ground cover pictures are of another layout: run node visionos/tools/capture-ground-cover.mjs');
  const coverStats = { triangles: 0, tiles: 0, underPaint: 0, cutByPaint: 0 };
  const matCover = () => material('ground-cover', () => {
    images.push({ name: 'ground-cover-colour', bytes: coverShot.files.get('colour'), mime: 'image/jpeg' });
    const baseTex = images.length - 1, opacityTex = image('ground-cover-amount', coverShot.files.get('amount'));
    // (the game's ground roughness where the scan does not reach: materials.ts fcSurfaceRoughness, mix( 0.87, 0.98, noise ))
    return { base: [1, 1, 1, 1], roughness: 0.925, metallic: 0, baseTex, opacityTex, alpha: 'blend', wrap: 'clamp', cover: true };
  });
  // the game's paint over its ground in a few places, cut out by how much it paints there (ground-edits.mjs)
  const matPaint = (rec) => material(`ground-paint-${rec.id}`, () => {
    images.push({ name: `ground-paint-${rec.id}-colour`, bytes: edits.files.get(rec.pictures.colour.file), mime: 'image/jpeg' });
    const baseTex = images.length - 1, opacityTex = image(`ground-paint-${rec.id}-alpha`, edits.files.get(rec.pictures.alpha.file));
    return { base: [1, 1, 1, 1], roughness: rec.roughness, metallic: 0, baseTex, opacityTex, alpha: 'mask', cutoff: PAINT_CUTOFF, wrap: 'clamp' };
  });
  // the photographed open ground by the Marina, each site in its own pictures (capture-coastal-ground.mjs)
  const coastal = readCoastalGround();
  if (!coastal) throw new Error('no coastal ground pictures: run node visionos/tools/capture-coastal-ground.mjs');
  const coastalRaise = coastalStack(coastal.record.sites);
  const coastalAlpha = coastal.record.sites.map((rec) => readPNG(coastal.files.get(rec.alpha.file)));
  const coastalSites = coastal.record.sites.map((rec, k) => {
    const site = coastal.geometry.find((g) => g.id === rec.id);
    if (!site) throw new Error(`coastal ground: no geometry for ${rec.id}`);
    // (the sites drawn over this one: what their whole outline covers shows nothing of this one)
    const over = coastal.record.sites.map((o, j) => ({ picture: o.picture, alpha: coastalAlpha[j] })).filter((_, j) => j > k && coastalRaise[j] > coastalRaise[k]);
    const outline = coastalOutline(rec.picture, coastalAlpha[k], over);
    return { rec, site, outline, raise: coastalRaise[k], normals: smoothNormals(site.positions, site.indices), triangles: 0 };
  });
  // Golden Gate Park's ground, each patch in its own atlas (capture-park-ground.mjs)
  const park = readParkGround();
  if (!park) throw new Error('no park ground pictures: run node visionos/tools/capture-park-ground.mjs');
  const parkSites = park.record.sites.map((rec) => {
    const site = park.geometry.find((g) => g.id === rec.id);
    if (!site) throw new Error(`park ground: no geometry for ${rec.id}`);
    return { rec, site, alpha: readPNG(park.files.get(rec.alpha.file)), normals: smoothNormals(site.positions, site.indices), triangles: 0 };
  });
  // the park drives' shoulders (park-edges.mjs: the game's kerbs.js tiles, within the scenery's corridor),
  // in the ground material's colour (capture-park-ground.mjs), each piece in the tile its block lies in
  if (!park.record.edges) throw new Error('no park edge pictures: run node visionos/tools/capture-park-ground.mjs');
  const edges = await parkEdges(slice);
  if (edgeHash(edges) !== park.record.edges.hash) throw new Error("the game's park edges are not the shapes their pictures were drawn on: run node visionos/tools/capture-park-ground.mjs");
  // (a drive that reaches no part of the park, park.record.none, has no shoulders and no patches)
  const shoulderRec = park.record.edges.families.shoulders ?? null, shoulderTiles = new Map(), shoulderStats = { triangles: 0, tiles: 0 };
  if (!shoulderRec && edges.tiles) throw new Error('no park shoulder pictures: run node visionos/tools/capture-park-ground.mjs');
  for (const piece of gridPieces(edges.shoulders, park.record.edges.blockM)) {
    const k = `${Math.floor((piece.i * park.record.edges.blockM) / TILE_M)},${Math.floor((piece.j * park.record.edges.blockM) / TILE_M)}`;
    (shoulderTiles.get(k) ?? shoulderTiles.set(k, []).get(k)).push(piece);
  }
  const matShoulders = () => material('park-edge-shoulders', () => {
    images.push({ name: 'park-edge-shoulders-colour', bytes: park.files.get(shoulderRec.colour.file), mime: 'image/jpeg' });
    // (ground-material.js: roughness 1, no outline: the shoulders draw the overview where a patch draws its aerial)
    return { base: [1, 1, 1, 1], roughness: 1, metallic: 0, baseTex: images.length - 1, wrap: 'clamp' };
  });
  const matPark = (rec) => material(`park-${rec.id}`, () => {
    images.push({ name: `park-${rec.id}-colour`, bytes: park.files.get(rec.colour.file), mime: 'image/jpeg' });
    const baseTex = images.length - 1, opacityTex = image(`park-${rec.id}-alpha`, park.files.get(rec.alpha.file));
    // (ground-material.js: a MeshStandardMaterial, roughness 1, the aerial's outline tested at 0.18)
    return { base: [1, 1, 1, 1], roughness: 1, metallic: 0, baseTex, opacityTex, alpha: 'mask', cutoff: PARK_CUTOFF, wrap: 'clamp' };
  });
  const matCoastal = (rec) => material(`coastal-${rec.id}`, () => {
    images.push({ name: `coastal-${rec.id}-colour`, bytes: coastal.files.get(rec.colour.file), mime: 'image/jpeg' });
    const baseTex = images.length - 1, opacityTex = image(`coastal-${rec.id}-alpha`, coastal.files.get(rec.alpha.file));
    // (ground.js material: roughness 1, metalness 0, the photograph's outline as its opacity)
    return { base: [1, 1, 1, 1], roughness: 1, metallic: 0, baseTex, opacityTex, alpha: 'blend', wrap: 'clamp' };
  });
  const matGround = (j) => material(`ground-${j}`, () => {
    const c = groundK.centres[j];
    // (the ground in the water's colours, beside the bay: the game draws it as any ground, matte, its
    // colour with no paving or scan, as groundShares gives it; until Dec 23 it shone like the bay)
    if (isWater(c)) return { base: base(c), roughness: 0.95, metallic: 0, baseTex: groundTex, water: true };
    // (materials.ts and surface-textures.ts: how much paving and scan the game gives this colour)
    const shares = groundShares(c);
    if (shares.weight < 0.001) return { base: base(c), roughness: 0.95, metallic: 0, baseTex: groundTex };
    const level = concrete.levels.reduce((a, b) => (Math.abs(b.paved - shares.paved) < Math.abs(a.paved - shares.paved) ? b : a));
    if (Math.abs(level.paved - shares.paved) > 0.05 || Math.abs(level.weight - shares.weight) > 0.02)
      throw new Error(`ground colour ${j} (${c.map((v) => v.toFixed(3))}) takes ${shares.paved.toFixed(3)} of the paving and ${shares.weight.toFixed(3)} of the scan in the game: no picture is made near that (capture-surface-scans.mjs GROUND_LEVELS)`);
    // (the warm cast at the colour's own share, then the picture's half taken back)
    const warm = warmPaving(shares.paved), tint = c.map((v, k) => v * warm[k] * concrete.colourScale);
    if (Math.max(...tint) > 1) throw new Error(`ground colour ${j} is too light to carry the paving's factor in its tint`);
    return { base: base(tint), roughness: 1, metallic: 1, baseTex: pavingTex[`${level.id}-colour`], normalTex: pavingTex.normal, mrTex: pavingTex.orm, occlusionTex: pavingTex.orm, scan: 'concrete', paving: level.id };
  });
  // (a road colour as the game lays it; with `air`, as on the ribbons the game's city-air shader
  // darkens far off: the scan's colour picture with its own darker mip levels, road-air.mjs)
  const roadMaterial = (j, air) => {
    const c = roadK.centres[j], w = asphaltWeight(c);
    // (the pictures are the scan as the shader lays it in full; a colour it would lay in part has none)
    if (w > 0.001 && w < 0.999) throw new Error(`road colour ${j} (${c.map((v) => v.toFixed(3))}) takes ${w.toFixed(3)} of the asphalt scan in the game: the pictures are made for all of it or none`);
    if (w < 0.999) return { base: base(c), roughness: 0.88, metallic: 0, baseTex: roadTex };
    const tint = c.map((v) => v * asphalt.colourScale);
    if (Math.max(...tint) > 1) throw new Error(`road colour ${j} is too light to carry the asphalt scan's factor in its tint`);
    // (roughness and metal: the scan's, as the shader holds them; the occlusion is its red, on the sky's light)
    const made = { base: base(tint), roughness: 1, metallic: 1, baseTex: asphaltTex.colour, normalTex: asphaltTex.normal, mrTex: asphaltTex.orm, occlusionTex: asphaltTex.orm, scan: 'asphalt' };
    if (air) {
      // (every scanned road colour is all asphalt to the shader: its brightest texel is under the share's start)
      const share = asphaltShare(c.map((v) => v * asphaltDark.brightest));
      if (share < 0.999) throw new Error(`road colour ${j} is only ${share.toFixed(3)} asphalt to the game's far darkening: the darker levels are made for all of it`);
      Object.assign(made, { baseMips: asphaltDark.mips, air: 'dark' });
    }
    return made;
  };
  const matRoad = (j) => material(`road-${j}`, () => roadMaterial(j, false));
  const matRoadAir = (j) => material(`road-${j}-air`, () => roadMaterial(j, true));
  const matRoof = (j) => material(`roof-${j}`, () => ({ base: base(buildingK.centres[j].map((v) => v * 0.9)), roughness: 0.9, metallic: 0, baseTex: wallPlain }));
  // (a characterized building's roof as the game's city-air shader paints it, whatever its tile
  // colour: one of fcAirRoof's six finishes by its seed, a little lighter or darker by its shade;
  // facade-styles.mjs airRoofClass / airRoofShade, the two shades the means of each half)
  const AIR_ROOF_SHADES = [0.925, 1.026];
  const matAirRoof = (cls, half) => material(`roof-air-${cls}-${half}`, () => ({ base: base(AIR_ROOFS[cls].map((v) => v * AIR_ROOF_SHADES[half])), roughness: 0.86, metallic: 0, baseTex: wallPlain }));
  const airRoofs = new Map();
  const matWall = (j, g) => material(`wall-${j}-${GLAZING[g].id}`, () => windowTex[g]
    ? { base: base(buildingK.centres[j]), roughness: 1, metallic: 0, baseTex: windowTex[g].albedo, roughnessTex: windowTex[g].rough }
    : { base: base(buildingK.centres[j]), roughness: 0.9, metallic: 0, baseTex: wallPlain });
  // The game's facades (capture-facades.mjs): each look's pictures, its buildings' finishes
  // clustered into a few tints (about FACADE_TINTS over the slice, by wall area), each tint the
  // cluster's finish over the finish the look was painted in (at or below one by construction).
  const facades = readFacades();
  if (!facades) throw new Error('no facade pictures: run node visionos/tools/capture-facades.mjs');
  const looks = new Map(facades.record.styles.map((st) => [st.id, st]));
  const characterized = await characterizeSlice(tiles);
  const lookOf = (info) => {
    const id = facades.record.folds[facadeKey(info)];
    if (!id) throw new Error(`building ${info.id} wears a look the facade capture never saw (${facadeKey(info)}): run node visionos/tools/capture-facades.mjs`);
    return looks.get(id);
  };
  const finishKey = (f) => f.map((v) => round(v, 5)).join(',');
  const lookFinishes = new Map();
  for (const meshes of characterized.values()) for (const m of meshes) for (const info of m.buildings) {
    const map = lookFinishes.get(lookOf(info).id) ?? lookFinishes.set(lookOf(info).id, new Map()).get(lookOf(info).id);
    map.set(finishKey(info.finish), (map.get(finishKey(info.finish)) ?? 0) + info.area);
  }
  const allotted = allotTints(lookFinishes, FACADE_TINTS, FACADE_TINT_MOST);
  const tints = new Map([...lookFinishes].map(([id, map]) => [id, cluster(map, allotted.get(id), TINT_SPACE)]));
  // (how far a building's own finish is from its tint: the largest channel's difference in levels of
  // 255, over the wall area, at the median and the 90th percentile)
  const tintMiss = [];
  for (const [id, map] of lookFinishes) for (const [f, w] of map) {
    const v = f.split(',').map(Number), c = tints.get(id).centres[tints.get(id).of(v)];
    tintMiss.push([Math.max(...v.map((x, k) => Math.abs(x - c[k]))) * 255, w]);
  }
  tintMiss.sort((a, b) => a[0] - b[0]);
  // (the wall area whose tint turns more than 60 degrees of hue from its finish, both with some colour)
  let hueTurned = 0, hueArea = 0;
  for (const [id, map] of lookFinishes) for (const [f, w] of map) {
    const v = f.split(',').map(Number), a = oklab(v), b = oklab(tints.get(id).centres[tints.get(id).of(v)]);
    hueArea += w;
    if (Math.hypot(a[1], a[2]) > 0.006 && Math.hypot(b[1], b[2]) > 0.006) {
      const d = Math.abs(Math.atan2(a[2], a[1]) - Math.atan2(b[2], b[1]));
      if (Math.min(d, 2 * Math.PI - d) > Math.PI / 3) hueTurned += w;
    }
  }
  const missAt = (q) => { const all = tintMiss.reduce((t, m) => t + m[1], 0); let run = 0; for (const [d, w] of tintMiss) if ((run += w) >= q * all) return Math.round(d * 10) / 10; return 0; };
  const facadeImages = new Map();
  const facadeImage = (file) => facadeImages.get(file) ?? facadeImages.set(file, image(`facade-${file.replace(/\.png$/, '')}`, facades.files.get(file))).get(file);
  const matFacade = (look, j, part) => material(`facade-${look.id}-${j}${part === 'ground' ? '-ground' : ''}`, () => {
    const piece = look.pieces[part], centre = tints.get(look.id).centres[j];
    const tint = centre.map((v, k) => Math.min(1, v / look.finish[k]));
    const peak = piece.files.glow.peak;
    return {
      base: base(tint), roughness: 1, metallic: 1, baseTex: facadeImage(piece.files.colour.file), mrTex: facadeImage(piece.files.mr.file),
      normalTex: facadeImage(piece.files.normal.file), emissive: [peak, peak, peak], emissiveTex: facadeImage(piece.files.glow.file), facade: look.id, piece: part,
    };
  });
  const facadeStats = { walls: 0, triangles: 0, split: 0, plain: 0, tints: [...allotted.values()].reduce((a, b) => a + b, 0), tintMiss: { median: missAt(0.5), p90: missAt(0.9), p99: missAt(0.99) }, hueTurned: Math.round((hueTurned / Math.max(hueArea, 1e-9)) * 1000) / 1000 };

  // chunks of 2 x 2 tiles
  const chunks = new Map();
  for (const t of data) {
    const [i, j] = tileXY(t.name);
    const id = `chunk_${Math.floor(i / 2)}_${Math.floor(j / 2)}`;
    if (!chunks.has(id)) chunks.set(id, new Map());
    const parts = chunks.get(id);
    const add = (mat, part) => {
      if (!part.indices.length) return;
      const p = parts.get(mat) ?? { positions: [], normals: [], uvs: [], indices: [] };
      const off = p.positions.length / 3;
      append(p.positions, part.positions); append(p.normals, part.normals); append(p.uvs, part.uvs);
      for (const x of part.indices) p.indices.push(x + off);
      parts.set(mat, p);
    };
    // ground: provided normals, colour per triangle, planar detail uvs
    if (t.ground) {
      const byMat = new Map();
      for (let f = 0; f < t.ground.indices.length / 3; f++) {
        const mat = matGround(groundK.of(key(t.ground.col, t.ground.indices[f * 3]).split(',').map(Number)));
        (byMat.get(mat) ?? byMat.set(mat, []).get(mat)).push(f);
      }
      for (const [mat, tris] of byMat) add(mat, gather(t.ground, tris, { uv: (v) => [t.ground.pos[v * 3] / pavingM[0], -t.ground.pos[v * 3 + 2] / pavingM[1]] }));
    }
    const cover = t.ground && coverTiles.get(t.name);
    if (cover) {
      // (none where the game's paint covers it: the paint is laid after the grass, over it)
      const { part, dropped, split } = clipUnderPaint(coverPart(t.ground, cover, coverPlan), groundPaint);
      coverStats.underPaint += dropped; coverStats.cutByPaint += split;
      if (part.indices.length) { add(matCover(), part); coverStats.triangles += part.indices.length / 3; coverStats.tiles++; }
    }
    if (t.ground) for (const p of groundPaint) {
      const part = paintPart(t.ground, p);
      if (part.indices.length) { add(matPaint(p.area), part); paintTriangles[p.area.id] += part.indices.length / 3; }
    }
    if (t.ground) {
      const [ti, tj] = t.name.match(/^t(-?\d+)_(-?\d+)$/).slice(1).map(Number);
      for (const c of coastalSites) {
        const part = coastalPart(c.site, c.normals, c.rec.picture, [ti * TILE_M, tj * TILE_M, (ti + 1) * TILE_M, (tj + 1) * TILE_M], c.outline, c.raise);
        if (part.indices.length) { add(matCoastal(c.rec), part); c.triangles += part.indices.length / 3; }
      }
      for (const p of parkSites) {
        const part = parkPart(p.site, p.normals, p.rec, p.alpha, [ti * TILE_M, tj * TILE_M, (ti + 1) * TILE_M, (tj + 1) * TILE_M]);
        if (part.indices.length) { add(matPark(p.rec), part); p.triangles += part.indices.length / 3; }
      }
      const shoulders = shoulderTiles.get(`${ti},${tj}`);
      if (shoulders) {
        const part = edgePart(shoulderRec, shoulders);
        add(matShoulders(), part); shoulderStats.triangles += part.indices.length / 3; shoulderStats.tiles++;
        shoulderTiles.delete(`${ti},${tj}`);
      }
    }
    for (const name of ['roads', 'freeways']) {
      const m = t[name]; if (!m) continue;
      m.nrm = smoothNormals(m.pos, m.indices);
      // (the surface the asphalt's saw-cut patches are cut from: road-patches.mjs, its linear vertex colours as the shader reads them)
      patchSurfaces.push({ pos: m.pos, nrm: m.nrm, indices: m.indices, colour: (v) => [m.col[v * 4], m.col[v * 4 + 1], m.col[v * 4 + 2]] });
      // (a tile's road ribbons with kerb-to-kerb uvs are the game's `roadUv`, which its city-air shader
      // darkens far off: road-air.mjs; the freeways' and roads' without uvs keep their colour)
      const air = name === 'roads' && Boolean(m.ribbons || m.uv), byMat = new Map();
      for (let f = 0; f < m.indices.length / 3; f++) {
        const j = roadK.of(key(m.col, m.indices[f * 3]).split(',').map(Number));
        const mat = air && asphaltWeight(roadK.centres[j]) >= 0.999 ? matRoadAir(j) : matRoad(j);
        (byMat.get(mat) ?? byMat.set(mat, []).get(mat)).push(f);
      }
      for (const [mat, tris] of byMat) add(mat, gather(m, tris, { uv: (v) => [m.pos[v * 3] / asphaltM, -m.pos[v * 3 + 2] / asphaltM] }));
    }
    if (t.buildings) {
      const b = t.buildings;
      const hidden = new Set(), owner = new Array(b.indices.length / 3).fill(null);
      for (const [id, first, count] of b.extras?.buildings ?? []) for (let i = first; i < first + count; i += 3) { owner[i / 3] = id; if (replaced.has(id) || gameModels.ids.has(id)) hidden.add(i / 3); }
      // (the walls the game takes out where it draws a front of its own, which the scenery holds)
      const gameCut = cuts.byTile.get(t.name);
      for (const f of gameCut?.hide ?? []) hidden.add(f);
      // (the game's character of each building: the same tile through the game's loader, vertex for vertex)
      const game = characterized.get(t.name)?.find((m) => m.node === 'buildings');
      if (!game || game.vertices !== b.pos.length / 3) throw new Error(`${t.name}: the game's loader reads another building mesh (${game?.vertices} vertices, here ${b.pos.length / 3})`);
      const infoOf = new Map(game.buildings.map((info) => [info.id, info]));
      // (and the pieces it puts in, after the file's triangles: the street-spanning buildings' pieces, the walls cut short)
      putGamePieces(b, gameCut?.adds ?? [], owner);
      const byMat = new Map(), faces = new Map();
      for (let f = 0; f < b.indices.length / 3; f++) {
        if (hidden.has(f)) continue;
        const v = b.indices[f * 3];
        const colour = buildingK.of(key(b.col, v).split(',').map(Number));
        const roof = b.facade[v * 4 + 3] > 0.5;
        // (a piece of a building the game cut where it spans a street, `<id>:span:<street>`, wears its
        // building's character: the same storeys, glazing, family and finish, which the facade capture
        // folded; the game seeds each piece by its own id, so its window profile may differ a little)
        const info = infoOf.get(owner[f]) ?? infoOf.get(String(owner[f]).split(':span:')[0]);
        if (info && roof) {
          const cls = airRoofClass(info.seed), half = airRoofShade(info.seed) < 0.98 ? 0 : 1, mat = matAirRoof(cls, half);
          airRoofs.set(`${cls}-${half}`, (airRoofs.get(`${cls}-${half}`) ?? 0) + 1);
          (byMat.get(mat) ?? byMat.set(mat, { g: -1, tris: [] }).get(mat)).tris.push(f);
          continue;
        }
        if (info) { (faces.get(info) ?? faces.set(info, []).get(info)).push(f); continue; }
        if (!roof) facadeStats.plain += 1;
        const g = roof ? -1 : glazingClass(b.facade[v * 4 + 1]);
        const mat = roof ? matRoof(colour) : matWall(colour, g);
        (byMat.get(mat) ?? byMat.set(mat, { g, tris: [] }).get(mat)).tris.push(f);
      }
      // Walls in the game's facades: the look's piece of wall at this building's own column width
      // and storey height (u along the wall, v up from the piece's first floor), the ground piece
      // below the shop band's top where the look has one, cut there.
      const facadeParts = new Map();
      for (const [info, tris] of faces) {
        const look = lookOf(info), tile = look.tile, grid = facadeGrid(info.storeyM, info.glazing);
        const j = tints.get(look.id).of(info.finish);
        const across = tile.columns * grid.colW, up = tile.floors * grid.floorH, from = Math.max(tile.shopFloors, 1) * grid.floorH;
        const band = look.pieces.ground ? tile.shopFloors * grid.floorH : null;
        const put = (part, poly) => {
          const mat = matFacade(look, j, part);
          const out = facadeParts.get(mat) ?? facadeParts.set(mat, { P: [], U: [], I: [] }).get(mat);
          const uvOf = ([u, v]) => [u / across, part === 'ground' ? v / band : (v - from) / up];
          for (let k = 1; k + 1 < poly.length; k++) for (const c of [poly[0], poly[k], poly[k + 1]]) {
            out.P.push(c.p[0], c.p[1], c.p[2]); out.U.push(...uvOf(c.uv)); out.I.push(out.I.length);
          }
        };
        facadeStats.walls += 1;
        for (const f of tris) {
          const poly = [0, 1, 2].map((k) => { const v = b.indices[f * 3 + k]; return { p: [b.pos[v * 3], b.pos[v * 3 + 1], b.pos[v * 3 + 2]], uv: [b.uv[v * 2], b.uv[v * 2 + 1]] }; });
          if (band === null) { put('upper', poly); continue; }
          const [below, above] = splitAtHeight(poly, band);
          if (below.length && above.length) facadeStats.split += 1;
          if (below.length >= 3) put('ground', below);
          if (above.length >= 3) put('upper', above);
        }
      }
      for (const [mat, { P, U, I }] of facadeParts) {
        const w = weldFlat(P.map((x) => round(x, 4)), U.map((x) => round(x, 6)), I);
        // (counted as written: weldFlat leaves out a sliver the 0.1 mm rounding flattens, as a foot the game set 16 mm
        // lower on the street at 640 Davis's equipment bay cut at its shop band makes since main 00232d1e)
        facadeStats.triangles += w.indices.length / 3;
        add(mat, { positions: w.positions, normals: w.normals.map((x) => round(x, 5)), uvs: w.uvs, indices: w.indices });
      }
      for (const [mat, { g, tris }] of byMat) {
        // walls: uv in window cells (facadeGrid of the class's glazing, the wall's own storey height)
        const P = [], U = [], I = [];
        for (const f of tris) for (let k = 0; k < 3; k++) {
          const v = b.indices[f * 3 + k];
          P.push(b.pos[v * 3], b.pos[v * 3 + 1], b.pos[v * 3 + 2]);
          if (g < 0) U.push(b.pos[v * 3] / 4, -b.pos[v * 3 + 2] / 4);
          else if (g === 0) U.push(b.uv[v * 2] / 4, b.uv[v * 2 + 1] / 4);
          else {
            const cell = facadeGrid(b.facade[v * 4] * 8, GLAZING[g].g);
            U.push(b.uv[v * 2] / cell.colW, b.uv[v * 2 + 1] / cell.floorH);
          }
          I.push(I.length);
        }
        const w = weldFlat(P.map((x) => round(x, 4)), U.map((x) => round(x, 5)), I);
        add(mat, { positions: w.positions, normals: w.normals.map((x) => round(x, 5)), uvs: w.uvs, indices: w.indices });
      }
    }
  }
  const nodes = [...chunks.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([name, parts]) => ({
    name,
    parts: [...parts.entries()].sort(([a], [b]) => a - b).map(([material, p]) => ({ material, ...p })),
  }));

  // Junctions, as the web game's street-detail layer draws them (src/render/street-detail.ts):
  // the asphalt patch over each junction box with the road material, then the crosswalks and
  // stop bars, built by the game's own buildMarkingMeshes from the slice's corrected records.
  const junctions = (slice.markings?.junctions ?? []).map(decodeJunction).filter(Boolean);
  if (junctions.length) {
    const world = restoreWorld(slice);
    const marks = buildMarkingMeshes(junctions, (x, z) => meshGroundHeight(world, x, z) ?? 0);
    const asMesh = (m) => ({ pos: m.positions, nrm: m.normals, indices: m.indices });
    const parts = new Map();
    const patch = asMesh(marks.patch), stride = marks.patch.colors.length / (marks.patch.positions.length / 3);
    const byMat = new Map();
    for (let f = 0; f < patch.indices.length / 3; f++) {
      const v = patch.indices[f * 3];
      const rgb = [0, 1, 2].map((k) => round(marks.patch.colors[v * stride + k] / 255, 4));
      const mat = matRoad(roadK.of(rgb));
      (byMat.get(mat) ?? byMat.set(mat, []).get(mat)).push(f);
    }
    for (const [mat, tris] of byMat) parts.set(mat, gather(patch, tris, { uv: (v) => [patch.pos[v * 3] / asphaltM, -patch.pos[v * 3 + 2] / asphaltM] }));
    // (the junction boxes are drawn in the game's road material too, which cuts its patches over them)
    patchSurfaces.push({ pos: patch.pos, nrm: patch.nrm, indices: patch.indices, colour: (v) => [0, 1, 2].map((k) => marks.patch.colors[v * stride + k] / 255) });
    const paint = asMesh(marks.paint);
    if (paint.indices.length) {
      const pc = marks.paint.colors, ps = pc.length / (marks.paint.positions.length / 3), n = pc.length / ps;
      const mean = [0, 1, 2].map((k) => { let t = 0; for (let i = 0; i < n; i++) t += pc[i * ps + k]; return t / n / 255; });
      // (worn as city.js paintForCell wears them: wornJunctionPaint)
      const mat = paintMaterial('road-paint', mean, 'junctions');
      const worn = wornPaintPart(paint.pos, paint.indices, PAINT_WEAR.junctions, { normals: paint.nrm });
      worn.used.forEach((a, k) => { paintUse.junctions[k] += a; });
      parts.set(mat, worn.part);
    }
    nodes.push(...byChunk('junctions', [...parts.entries()].sort(([a], [b]) => a - b).map(([material, p]) => ({ material, ...p }))));
  }

  // The route's kerbs and sidewalk slabs, as the web game draws them (waterfront/roadside.js:
  // curbGeometry over the route's curb segments), from the very segments the core's tyres touch, with a
  // ramp into the ground at each open end but the forecourt's (roadside.js `drawn`: withEndRamps, drawing only).
  const inSlice = new Set(slice.tiles.map((t) => `${t.ix},${t.iz}`));
  const segments = core.curbs.segments ?? [];
  const streetNames = new Map(slice.roads.edges.filter((e) => e.name === 'Market St' || e.name === 'Van Ness Ave').map((e) => [e.id, e.name]));
  const look = sidewalkLook(image, streetNames);
  const sidewalks = { finishes: {} };
  if (segments.length) {
    const mats = Object.fromEntries(Object.entries(look.materials).map(([id, m]) => [id, material(`sidewalk-${id}`, () => m)]));
    for (const seg of segments) { const k = look.finishOf(seg); sidewalks.finishes[k] = (sidewalks.finishes[k] ?? 0) + 1; }
    const ferry = new Set(core.forecourt?.strips ?? []);
    const parts = curbParts(withEndRamps(segments, (seg) => ferry.has(seg)), mats, look, ferry);
    // (the kerbs run on along the whole route; the drive draws those over the slice's own ground)
    nodes.push(...byChunk('curbs', parts, (x, z) => inSlice.has(`${Math.floor(x / 500)},${Math.floor(z / 500)}`)));
  }

  // A paint mesh's triangles by material (`lookOf(rgb)` names it from the game's vertex colour), the
  // game's corners shared as it shares them (so wornPaintPart finds its quads): those with every corner
  // on the ground and in the slice's squares, and their middle where `centre(x, z)` keeps it.
  const inSquares = (x, z) => inSlice.has(`${Math.floor(x / 500)},${Math.floor(z / 500)}`);
  const paintByLook = (geometry, lookOf, into, centre = () => true) => {
    const pos = geometry.getAttribute('position'), col = geometry.getAttribute('color'), index = geometry.getIndex(), seen = new Map();
    for (let i = 0; i < index.count; i += 3) {
      const v = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
      if (!v.every((k) => Number.isFinite(pos.getY(k)) && inSquares(pos.getX(k), pos.getZ(k)))) continue;
      if (!centre(v.reduce((a, k) => a + pos.getX(k), 0) / 3, v.reduce((a, k) => a + pos.getZ(k), 0) / 3)) continue;
      const rgb = [col.getX(v[0]), col.getY(v[0]), col.getZ(v[0])], id = lookOf(rgb);
      if (!into.has(id)) into.set(id, { rgb, positions: [], indices: [] });
      const t = into.get(id);
      if (rgb.some((c, k) => Math.abs(c - t.rgb[k]) > 1e-3)) throw new Error(`${id} in two colours: ${t.rgb} and ${rgb}`);
      for (const k of v) {
        let j = seen.get(`${id}|${k}`);
        if (j === undefined) { j = t.positions.length / 3; seen.set(`${id}|${k}`, j); t.positions.push(pos.getX(k), pos.getY(k), pos.getZ(k)); }
        t.indices.push(j);
      }
    }
    return into;
  };
  // The game's lane paint, worn as markings.js paintMaterial wears it (PAINT_WEAR.stripes) and in its
  // colours ('#eceada' white, '#e9b649' gold and the 1800 Montgomery bike lane's green, linear here):
  // the route's stripes (main.js addRoadMarkings over the route on the road's ground, clipped at the
  // corrected junctions), and the rest the game wears alike (gameLanePaint: the side streets'
  // markings round the course, the street fixes' bike lane and Pier 39 crossing, Marina Blvd's
  // paint), within the scenery capture's reach of the road, where it had kept them unworn.
  {
    const laneLook = (rgb) => {
      if (rgb[0] > rgb[2] * 2 && rgb[0] > rgb[1]) return 'lane-gold';
      if (rgb[1] > rgb[0] * 2) return 'lane-green';
      if (Math.min(...rgb) < 0.5) throw new Error(`the game paints its lanes in a colour of their own now: ${rgb}`);
      return 'lane-white';
    };
    const g = addRoadMarkings({ add() {} }, core.route, slice.roads, (x, z) => roadGround(core.world, x, z));
    clipStripes(g);
    const looks = paintByLook(g, laneLook, new Map());
    const near = corridorOf(core, slice);
    const others = gameLanePaint(core, slice);
    for (const mesh of others) paintByLook(mesh.geometry, laneLook, looks, near);
    for (const m of others) {
      const r = (lanePaint.meshes ??= {})[m.name] ??= { meshes: 0, triangles: 0 };
      r.meshes++; r.triangles += m.geometry.getIndex().count / 3;
    }
    const list = [...looks.entries()].map(([id, { rgb, positions, indices }]) => {
      const worn = wornPaintPart(positions, indices, PAINT_WEAR.stripes);
      worn.used.forEach((a, k) => { paintUse.stripes[k] += a; });
      return { material: paintMaterial(id, rgb, 'stripes'), ...worn.part };
    }).filter((p) => p.indices.length);
    nodes.push(...byChunk('lanes', list));
  }
  // The double yellow the game paints down the middle of its ribbons 8.5 to 15.5 m wide from about
  // ten metres off (waterfront/city-air/shaders.js ROAD_AIR, in the tile roads' own shader): the two
  // lines as see-through bands down each such ribbon's middle, cut from its triangles in their
  // kerb-to-kerb uvs, whose picture's own mip levels hold the fade-in (road-air.mjs). Under
  // the junctions' patches and the lane paint, as the game's is in the road under them.
  const roadAir = { triangles: 0 };
  {
    const levels = yellowPictures();
    const pictures = levels.map((l) => encodePNG(l.width, l.height, 1, l.grey));
    const opacityTex = image('road-air-yellow-0', pictures[0]);
    const opacityMips = pictures.slice(1).map((bytes, i) => image(`road-air-yellow-${i + 1}`, bytes));
    const mat = material('road-air-yellow', () => ({ base: [...AIR_YELLOW.colour, 1], roughness: 0.9, metallic: 0, opacityTex, opacityMips, alpha: 'blend', air: 'yellow' }));
    const strip = { material: mat, positions: [], normals: [], uvs: [], indices: [] };
    // (city.js: `const oneWay = oneWayIndex(options.roads?.edges ?? []);` over the game's streets)
    const oneWay = oneWayIndex(slice.roads.edges);
    for (const t of data) {
      // (the drawn ribbon with its uvs: draped where the drape cut it, else as the tile has it)
      const m = t.roads?.ribbons ?? (t.roads?.uv ? t.roads : null); if (!m) continue;
      // (each vertex's red and alpha as the game's shader reads them: alpha 0 where city.js's
      // markOneWay marks a one-way collector's ribbon, center-line.mjs)
      const cs = m.col.length / (m.pos.length / 3);
      const colourOf = (v) => {
        const r = m.col[v * cs], a = cs > 3 ? m.col[v * cs + 3] : 1;
        return [r, Math.round(r * 255) === COLLECTOR_RED && oneWay.at(m.pos[v * 3], m.pos[v * 3 + 2], m.uv[v * 2]) ? 0 : a];
      };
      const s = yellowStrip(m.pos, m.uv, m.indices, { why: roadAir.unjoined ??= {}, colour: colourOf }), off = strip.positions.length / 3;
      roadAir.pieces = (roadAir.pieces ?? 0) + s.pieces;
      strip.positions.push(...s.positions.map((v) => round(v, 4)));
      strip.normals.push(...s.normals.map((v) => round(v, 5)));
      strip.uvs.push(...s.uvs.map((v) => round(v, 6)));
      strip.indices.push(...s.indices.map((i) => i + off));
      roadAir.triangles += s.triangles;
    }
    if (!roadAir.triangles) throw new Error('no road ribbon of the slice takes the double yellow: the tiles have no kerb-to-kerb uvs now?');
    roadAir.pictures = pictures.map((bytes) => sha256(bytes));
    roadAir.levels = levels.map((l) => [l.width, l.height, round(l.fade, 4)]);
    // (a ribbon may lean a little over the last drawn tile: its bands stop at the drawn tiles' squares)
    const drawnTiles = new Set(data.map((t) => tileXY(t.name).join(',')));
    const air = byChunk('air', [strip], (x, z) => drawnTiles.has(`${Math.floor(x / 500)},${Math.floor(z / 500)}`));
    roadAir.triangles = air.reduce((n, node) => n + node.parts.reduce((m, q) => m + q.indices.length / 3, 0), 0);
    nodes.push(...air);
  }
  // The game's road wear (waterfront/street-repairs: oil lines down the lanes, patches, manholes,
  // drain grates, faded old crosswalk bars): the game's own mesh, as main.js makes it with
  // addStreetRepairs, its shader baked per decal into one atlas of colour and opacity (road-wear.mjs).
  // The scenery capture leaves that mesh out: a capture keeps a material's colour and opacity, not the
  // shape and wear its shader cuts.
  const repairs = addStreetRepairs({ add() {} }, { world: core.world, roads: slice.roads, routeCurbs: core.curbs, camera: null });
  const wearMesh = repairs.group.children.find((m) => WEAR_MESH.test(m.name) && m.material?.name === WEAR_MATERIAL);
  if (!wearMesh) throw new Error("the game's street repairs made no road wear");
  const wear = bakeRoadWear(wearMesh.geometry, (x, z) => inSlice.has(`${Math.floor(x / 500)},${Math.floor(z / 500)}`));
  const wearPictures = { colour: encodePNG(wear.width, wear.height, 3, wear.colour), opacity: encodePNG(wear.width, wear.height, 1, wear.opacity) };
  {
    const baseTex = image('road-wear-colour', wearPictures.colour), opacityTex = image('road-wear-opacity', wearPictures.opacity);
    const list = [];
    for (const [kind, quads] of Object.entries(wear.parts)) {
      if (!quads.length) continue;
      const metallic = WEAR_LOOK.metal[WEAR_SHAPES.indexOf(kind === 'plain' ? 'patch' : kind)];
      const mat = material(`road-wear-${kind}`, () => ({ base: [1, 1, 1, 1], roughness: WEAR_LOOK.roughness, metallic, baseTex, opacityTex, alpha: 'blend', wrap: 'clamp', wear: kind }));
      const p = { material: mat, positions: [], normals: [], uvs: [], indices: [] };
      for (const q of quads) {
        const off = p.positions.length / 3;
        p.positions.push(...q.positions.map((v) => round(v, 4)));
        p.normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
        p.uvs.push(...q.uvs.map((v) => round(v, 6)));
        p.indices.push(...q.indices.map((i) => i + off));
      }
      list.push(p);
    }
    nodes.push(...byChunk('wear', list));
  }
  // The asphalt's saw-cut repair patches, which the game's road shader darkens in near the eye
  // (waterfront/city/asphalt-wear.mjs; road-patches.mjs): their own file, by 100 m squares, made and
  // drawn only near the cab, along the course, the park ride and the held trials' courses.
  const patches = roadPatchPack(patchSurfaces, alongWays([...core.ways, ...trialWays(core, slice)], 5).map((p) => [p.x, p.z]), { writeFCMesh, encodePNG, sha256 });
  // The street repairs' green bike lanes along the Embarcadero (wear.mjs greenLaneMaterial: paler
  // wheel lines with the asphalt through in spots, a darker kerb side, chipped edges): the game's own
  // mesh, its shader baked per stripe into one atlas of colour and opacity (green-lane.mjs). And their
  // white lines, buffer hatching, stencils, Don Chee arrows, Pier 35 crosswalk and stop line and red
  // kerbs: the game's one mesh, worn by the paint film as index.js paintMesh wears it (PAINT_WEAR.repairs).
  // The scenery capture leaves both out: it would keep their colours, not their wear.
  const greenMesh = repairs.group.children.find((m) => GREEN_MESH.test(m.name) && m.material?.name === GREEN_MATERIAL);
  const repairLines = repairs.group.children.find((m) => REPAIR_LINES.test(m.name) && m.material?.name === REPAIR_PAINT);
  if (!greenMesh || !repairLines) throw new Error("the game's street repairs made no green lanes or no lines");
  const green = bakeGreenLane(greenMesh.geometry, (x, z) => inSlice.has(`${Math.floor(x / 500)},${Math.floor(z / 500)}`));
  const greenPictures = { colour: encodePNG(green.width, green.height, 3, green.colour), opacity: encodePNG(green.width, green.height, 1, green.opacity) };
  const bikeLines = { white: 0, red: 0 };
  {
    const baseTex = image('bike-lane-green-colour', greenPictures.colour), opacityTex = image('bike-lane-green-opacity', greenPictures.opacity);
    const mat = material('bike-lane-green', () => ({ base: [1, 1, 1, 1], roughness: GREEN_LOOK.roughness, metallic: 0, baseTex, opacityTex, alpha: 'blend', wrap: 'clamp', green: true }));
    const p = { material: mat, positions: [], normals: [], uvs: [], indices: [] };
    for (const q of green.quads) {
      const off = p.positions.length / 3;
      p.positions.push(...q.positions.map((v) => round(v, 4)));
      p.normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
      p.uvs.push(...q.uvs.map((v) => round(v, 6)));
      p.indices.push(...q.indices.map((i) => i + off));
    }
    // (paintMesh's colours: index.js COLORS white '#eceada' and red '#b0302a' for the kerbs, linear here)
    const looks = paintByLook(repairLines.geometry, (rgb) => {
      if (rgb[0] > rgb[1] * 4) return 'repair-paint-red';
      if (Math.min(...rgb) < 0.5) throw new Error(`the street repairs paint in a colour of their own now: ${rgb}`);
      return 'repair-paint-white';
    }, new Map());
    const list = [p];
    for (const [id, { rgb, positions, indices }] of looks) {
      bikeLines[id.slice('repair-paint-'.length)] += indices.length / 3;
      const worn = wornPaintPart(positions, indices, PAINT_WEAR.repairs);
      worn.used.forEach((a, k) => { paintUse.repairs[k] += a; });
      if (worn.part.indices.length) list.push({ material: paintMaterial(id, rgb, 'repairs'), ...worn.part });
    }
    nodes.push(...byChunk('bike', list));
  }
  // (a part with a normal picture carries tangents: along +x where its uvs are (x, -z) / 3 m)
  for (const node of nodes) for (const p of node.parts) {
    if (materials[p.material].normalTex != null && p.uvs?.length) p.tangents = Array.from(computeTangents(p.positions, p.normals, p.uvs, p.indices), (v) => round(v, 5));
  }
  const scanned = materials.filter((m) => m.scan === 'asphalt').map((m) => m.name);
  const paved = Object.fromEntries(materials.filter((m) => m.scan === 'concrete').map((m) => [m.name, m.paving]));
  return {
    file: writeFCMesh({ materials, images, nodes, meta: { kind: 'city', slice: slice.sliceId, chunkM: CITY_CHUNK_M, drawM: CITY_DRAW_M, detailM: CITY_DETAIL_M } }), materials: materials.length, chunks: nodes.length, conformed,
    patches,
    // (the coastal sites as drawn here, for the thatch among the blades: thatch-scene.mjs)
    coastal: { record: coastal.record, files: coastal.files, sites: coastalSites, alpha: coastalAlpha },
    // (the tiles' ground on the water plane, dropped as the game drops it)
    seaGround: { source: 'src/render/tile-streamer.ts dropWaterTriangles', ...water },
    // (the game's own cuts into its ground and paints over it: capture-ground-edits.mjs, ground-edits.mjs)
    // (and the shore's colours blended across the lattice's triangles as the game's vertex colours blend)
    shoreBlend,
    groundEdits: { source: edits.record.source, material: edits.record.material, splits: CUT_SPLITS, ...groundCut, paintLiftM: PAINT_LIFT_M, paintCutoff: PAINT_CUTOFF,
      areas: edits.record.areas.map((a) => ({ id: a.id, window: a.window, pxPerM: a.pxPerM, carry: a.carry, ...(a.roughness !== undefined ? { roughness: a.roughness, triangles: paintTriangles[a.id] } : {}) })),
      pictures: Object.fromEntries(edits.record.areas.flatMap((a) => Object.values(a.pictures).map((f) => [f.file, f.sha256]))) },
    asphalt: { source: SURFACE_SOURCE, sizeM: asphaltM, colourScale: asphalt.colourScale, pictures: Object.fromEntries(Object.entries(asphalt.files).map(([ch, f]) => [ch, f.sha256])), roads: scanned },
    paving: { source: 'src/render/materials.ts', scanM: concrete.sizeM, windowM: pavingM, colourScale: concrete.colourScale, pictures: Object.fromEntries(Object.entries(concrete.files).map(([ch, f]) => [ch, f.sha256])), grounds: paved },
    // (the strips' finishes by roadside.js's part: 0, -3 and the forecourt's -5 are carried; -1 and -4 take the deck's)
    sidewalks: { source: SIDEWALK_SOURCE, deckSrgb: CONCRETE_SRGB.deck, colourScale: look.record.colourScale,
      windowsM: Object.fromEntries(Object.entries(look.record.windows).map(([id, w]) => [id, [round(w.slabM[0] * w.slabs, 4), w.across]])),
      pictures: Object.fromEntries(Object.entries(look.record.files).map(([id, f]) => [id, f.sha256])), finishes: sidewalks.finishes, forecourtStrips: core.forecourt?.strips.length ?? 0 },
    bikeLane: { source: GREEN_LANE_SOURCE, look: GREEN_LOOK, stripes: green.stripes, atlas: [green.width, green.height],
      pictures: Object.fromEntries(Object.entries(greenPictures).map(([id, bytes]) => [id, sha256(bytes)])), lineTriangles: bikeLines },
    groundCover: { source: coverShot.record.source, layout: coverPlan.hash, liftM: COVER.liftM, atlas: [coverPlan.atlas.width, coverPlan.atlas.height], amountScale: AMOUNT_SCALE,
      places: coverPlan.slots.length, cells: coverPlan.stats.cells, greenVertices: coverPlan.stats.green, ...coverStats,
      pictures: Object.fromEntries(Object.entries(coverShot.record.pictures).map(([kind, f]) => [kind, f.sha256])) },
    parkGround: park.record.none ? { source: park.record.source, none: park.record.none } : { source: park.record.source, cutoff: PARK_CUTOFF, nearLawn: park.record.nearLawn,
      sites: parkSites.map((p) => ({ id: p.rec.id, liftM: p.rec.lift, atlas: [p.rec.atlas.width, p.rec.atlas.height], blocks: p.rec.blocks.length, triangles: p.triangles })),
      pictures: Object.fromEntries(park.record.sites.flatMap((r) => [[r.colour.file, r.colour.sha256], [r.alpha.file, r.alpha.sha256]])), geometry: park.record.geometry.sha256,
      shoulders: { source: 'waterfront/ggp-ground/kerbs.js buildShoulderTile (park-edges.mjs)', gameTiles: edges.tiles, ...shoulderStats, piecesOffTheSlice: [...shoulderTiles.values()].reduce((n, l) => n + l.length, 0), picture: [shoulderRec.colour.file, shoulderRec.colour.sha256], edges: park.record.edges.hash } },
    coastalGround: { source: coastal.record.source, lift: SITE_LIFT,
      sites: coastalSites.map((c) => ({ id: c.rec.id, picture: [c.rec.picture.width, c.rec.picture.height], texelM: round(c.rec.picture.texel[0], 4), raiseM: c.raise, triangles: c.triangles })),
      pictures: Object.fromEntries(coastal.record.sites.flatMap((r) => [[r.colour.file, r.colour.sha256], [r.alpha.file, r.alpha.sha256]])), geometry: coastal.record.geometry.sha256 },
    roadWear: { source: ROAD_WEAR_SOURCE, lift: WEAR_LIFT, decals: wear.counts, texelM: Object.fromEntries(WEAR_SHAPES.map((k, i) => [k, WEAR_TEXEL[i]])), atlas: [wear.width, wear.height],
      pictures: Object.fromEntries(Object.entries(wearPictures).map(([id, bytes]) => [id, sha256(bytes)])) },
    roadPaint: { source: ROAD_PAINT_SOURCE, levels: PAINT.levels, wear: PAINT_WEAR, far: PAINT_FAR,
      pictures: Object.fromEntries(Object.entries(roadPaint.record.pictures).map(([ch, f]) => [ch, f.sha256])),
      materials: materials.filter((m) => m.paint).map((m) => m.name), lanePaint: lanePaint.meshes,
      areaByLevel: Object.fromEntries(Object.entries(paintUse).map(([kind, list]) => [kind, list.map((a) => round(a, 1))])) },
    facades: { source: facades.record.source, record: sha256(readFileSync(FACADES_FILE)), looks: facades.record.styles.length, ppm: facades.record.ppm,
      materials: materials.filter((m) => m.facade).length, pictures: facadeImages.size, ...facadeStats,
      // (roof triangles of characterized buildings in city-air's finishes, by finish and shade)
      airRoofs: Object.fromEntries([...airRoofs].sort()) },
    roadAir: {
      source: ROAD_AIR_SOURCE, look: AIR_YELLOW, picture: YELLOW_TEX, lift: YELLOW_LIFT, ...roadAir,
      // (the far asphalt's darkening: the scanned road colours of the ribbons with uvs, in the colour picture's own levels)
      dark: {
        look: AIR_DARK, anisotropy: ROAD_ANISOTROPY, texelM: round(asphaltDark.texelM, 7),
        levels: asphaltDark.levels.map((l) => [l.width, l.height, round(l.dark, 4)]), pictures: asphaltDark.pictures,
        materials: materials.filter((m) => m.air === 'dark').map((m) => m.name),
      },
    },
    gameModels: { source: 'src/render/tile-streamer.ts hideBuildings, read by capture-scenery.mjs', reachM: gameModels.reachM,
      left: gameModels.left, beyondReach: gameModels.beyond },
    buildingCuts: { source: 'waterfront/city.js prepareBuildingGeometry, the fronts\' mount and src/render/street-spans.ts, read by capture-building-cuts.mjs', ...cuts.stats },
  };
}

/**
 * The DataSF buildings of the slice's tiles that the game hides because it draws a model of its own
 * there (Hillstone at 1800 Montgomery, the Rincon restaurants, the Marina's houses by the finish, ...:
 * src/render/tile-streamer.ts hideBuildings), as the scenery capture read them from the running game
 * (scenery.json hiddenBuildings). The capture holds the game's models within its reach of a station,
 * so a building is left out where some of it comes within that reach; farther ones stay as the
 * city's stand-in (`beyond`: the game draws its own model there, the app the plain building).
 */
function gameModelSites(slice, tiles, replaced) {
  const record = JSON.parse(readFileSync(new URL('scenery.json', SCENERY_DIR(slice.sliceId)), 'utf8'));
  const hiddenByGame = new Set(record.hiddenBuildings ?? []);
  const reachM = record.capture.reachM;
  const { list } = sceneryStations(slice);
  const ids = new Set(), beyond = new Set(), boxes = new Map();
  for (const t of tiles) {
    const b = t.buildings; if (!b) continue;
    for (const [id, first, count] of b.extras?.buildings ?? []) {
      if (!hiddenByGame.has(id) || replaced.has(id)) continue;
      let near = false;
      const box = boxes.get(id) ?? [Infinity, Infinity, -Infinity, -Infinity];
      for (let i = first; i < first + count; i++) {
        const v = b.indices[i], x = b.pos[v * 3], z = b.pos[v * 3 + 2];
        near ||= list.some((st) => Math.hypot(st.x - x, st.z - z) <= reachM);
        box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], z); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], z);
      }
      boxes.set(id, box);
      (near ? ids : beyond).add(id);
    }
  }
  for (const id of ids) beyond.delete(id);
  // (where each one left out stood, x and z from and to: the pack draws the game's model there)
  const left = [...ids].sort().map((id) => ({ id, box: boxes.get(id).map((q) => round(q, 1)) }));
  return { ids, left, beyond: beyond.size, reachM };
}

/**
 * The walls the game takes out of the slice's tiles' buildings where it draws a front of its own, and
 * the pieces it puts in (the piers' bulkheads, 640 Davis, the Agriculture Building's corner, the
 * harbour office's walls cut short, the buildings that span a street cut into pieces, ...:
 * waterfront/city.js prepareBuildingGeometry, the fronts' mount, src/render/street-spans.ts), as
 * capture-building-cuts.mjs read them from the running game against each tile's file: the file's
 * triangle numbers the game leaves out, and its own triangles with their corners. The scenery holds
 * the game's fronts within its reach of a station, so a building's cut goes or stays whole: made where
 * some corner of what it takes out or puts in comes within that reach (as gameModelSites leaves out
 * the buildings the game hides whole); farther, the plain stand-in stays as the file has it. A tile
 * the capture never had up (past 320 m of every stop) has no front in the scenery either. A building
 * the game cuts where it spans a street (street-spans.ts) is made wherever it stands: its pieces are
 * all in the record, none in the scenery.
 */
function buildingCuts(slice, tiles) {
  const record = readCuts(slice.sliceId);
  if (!record || record.formatVersion !== CUTS_FORMAT_VERSION) throw new Error('no building cuts of this format: run node visionos/tools/capture-building-cuts.mjs');
  const reachM = JSON.parse(readFileSync(new URL('scenery.json', SCENERY_DIR(slice.sliceId)), 'utf8')).capture.reachM;
  const { list } = sceneryStations(slice);
  const near = (x, z) => list.some((st) => Math.hypot(st.x - x, st.z - z) <= reachM);
  const byTile = new Map(), stats = { cut: 0, added: 0, left: 0, put: 0, buildings: [] };
  for (const t of tiles) {
    const b = t.buildings, entries = record.tiles.filter((m) => m.tile === t.name && (m.runs.length || m.added));
    if (!b || !entries.length) continue;
    const owner = new Map();
    for (const [id, first, count] of b.extras?.buildings ?? []) for (let i = first; i < first + count; i += 3) owner.set(i / 3, id);
    // (by building: a street-spanning one's pieces, `<id>:span:<street>`, go with it)
    const groups = new Map(), group = (id) => groups.get(id) ?? groups.set(id, { hide: [], add: [] }).get(id);
    for (const m of entries) {
      if (m.fileIndexCount !== (m.mesh === 'buildings' ? b.indices.length : 0)) throw new Error(`${t.name} ${m.mesh}: the game's cuts were read against ${m.fileIndexCount} indices of the file, here ${m.mesh === 'buildings' ? b.indices.length : 0}: capture the cuts again`);
      for (const [first, count] of m.runs) for (let f = first; f < first + count; f++) group(owner.get(f) ?? `triangle ${f}`).hide.push(f);
      m.added?.triangles.forEach((tri, k) => group(m.added.owners[k]?.split(':span:')[0] ?? `${m.mesh} ${k}`).add.push({ tri, owner: m.added.owners[k], v: m.added.vertices }));
    }
    const hide = new Set(), adds = [];
    for (const [id, g] of groups) {
      stats.cut += g.hide.length; stats.added += g.add.length;
      const reached = g.add.some(({ owner: o }) => o?.includes(':span:')) || g.hide.some((f) => [0, 1, 2].some((k) => { const v = b.indices[f * 3 + k]; return near(b.pos[v * 3], b.pos[v * 3 + 2]); }))
        || g.add.some(({ tri, v }) => tri.some((k) => near(v.position[k * 3], v.position[k * 3 + 2])));
      if (!reached) continue;
      stats.left += g.hide.length; stats.put += g.add.length; stats.buildings.push(`${t.name}:${id}`);
      for (const f of g.hide) hide.add(f);
      adds.push(...g.add);
    }
    byTile.set(t.name, { hide, adds });
  }
  return { byTile, stats };
}

/**
 * The game's own pieces put into a tile's building mesh (buildingCuts): their corners added to the
 * mesh's vertices as the game has them (position, colour, the facade attribute, uv), their triangles
 * after the file's, each with the building it belongs to in `owner`.
 */
function putGamePieces(b, adds, owner) {
  if (!adds.length) return;
  const at = new Map(), extra = { pos: [], col: [], uv: [], facade: [], nrm: [] }, tris = [];
  const colourSize = b.col.length / (b.pos.length / 3);
  for (const { tri, owner: id, v } of adds) {
    if (v.colorSize !== colourSize) throw new Error(`the game's pieces carry ${v.colorSize} colour channels, the tile ${colourSize}`);
    tris.push(tri.map((k) => {
      const key = `${k}|${v.position[k * 3]},${v.position[k * 3 + 1]},${v.position[k * 3 + 2]}|${v.uv?.[k * 2]},${v.uv?.[k * 2 + 1]}|${v.facade?.slice(k * 4, k * 4 + 4)}|${v.color?.slice(k * colourSize, k * colourSize + colourSize)}`;
      if (!at.has(key)) {
        at.set(key, b.pos.length / 3 + at.size);
        extra.pos.push(v.position[k * 3], v.position[k * 3 + 1], v.position[k * 3 + 2]);
        for (let c = 0; c < colourSize; c++) extra.col.push(v.color?.[k * colourSize + c] ?? 1);
        extra.uv.push(v.uv?.[k * 2] ?? 0, v.uv?.[k * 2 + 1] ?? 0);
        for (let c = 0; c < 4; c++) extra.facade.push(v.facade?.[k * 4 + c] ?? 0);
        extra.nrm.push(0, 1, 0);
      }
      return at.get(key);
    }));
    owner.push(id);
  }
  const grow = (a, more) => { if (!a) return a; const o = new a.constructor(a.length + more.length); o.set(a); o.set(more, a.length); return o; };
  b.pos = grow(b.pos, extra.pos); b.col = grow(b.col, extra.col); b.uv = grow(b.uv, extra.uv); b.facade = grow(b.facade, extra.facade);
  b.nrm = grow(b.nrm, extra.nrm);
  for (const t of tris) b.indices.push(...t);
}

// ---------- glTF models (landmarks, cab) ----------
/**
 * The cab's own finish, as waterfront/vehicle.js createCab gives the model's materials once it has
 * loaded them (the model file's factors are not what the game draws): the paint glossy and barely
 * metallic over its map (the map's metal reads 0.99 over the paint, so the file alone draws a rough
 * metal), the glass through cab-glass.js finishGlass for the open cab main.js drives (`openTop`
 * unless ?cab=sedan: its opacity, no metal, and no depth written, so it never hides the road's
 * paint behind it), the rear lens cover drawn without depth, and the headlamps' lens colour and
 * finish through taxi-lighting/lens.js fitHeadlight. createCab's paint lines are inline, so they
 * are kept here under the drift guard. Not carried: the glass's grazing-angle shader (finishGlass's
 * onBeforeCompile) and the lens's moulded optics.
 */
export const CAB_FINISH = Object.freeze({
  source: 'waterfront/vehicle.js createCab',
  convertible: true,
  paint: Object.freeze({ metallic: 0.16, roughness: 0.29, clearcoat: 0.87, clearcoatRoughness: 0.12 }),
  noDepth: Object.freeze(['rear_lens_cover']),
});
async function finishCab(model) {
  const { finishGlass } = await import('../../waterfront/cab-glass.js');
  const { fitHeadlight } = await import('../../waterfront/taxi-lighting/lens.js');
  const led = Boolean(model.nodes.find((n) => n.name === 'cab')?.extras?.lampPoints?.headBulbs);
  for (const m of model.materials) {
    if (m.name === 'paint') Object.assign(m, CAB_FINISH.paint);
    else if (CAB_FINISH.noDepth.includes(m.name)) m.depthWrite = false;
    else if (m.name === 'glass') {
      const glass = new MeshPhysicalMaterial({ transparent: true, opacity: m.base[3], metalness: m.metallic, roughness: m.roughness });
      finishGlass(glass, CAB_FINISH.convertible);
      Object.assign(m, { base: [...m.base.slice(0, 3), round(glass.opacity, 4)], metallic: round(glass.metalness, 4), depthWrite: glass.depthWrite });
    } else if (m.name === 'light_headlight') {
      const lens = new MeshPhysicalMaterial({ metalness: m.metallic, roughness: m.roughness });
      fitHeadlight(lens, [], led);
      Object.assign(m, { base: [round(lens.color.r, 5), round(lens.color.g, 5), round(lens.color.b, 5), m.base[3]], metallic: round(lens.metalness, 4), roughness: round(lens.roughness, 4) });
    }
  }
}

const LIGHT_MATERIAL = /^light_/; // lit by the web game at dusk and night only (the clear afternoon has them off)

/**
 * The fleet's own vertex colours as the app carries them (readModel's `vertexColours`). The game's
 * car models colour parts per corner (COLOR_0), and three multiplies that into the material's
 * colour (GLTFLoader gives a primitive with colours a material with vertexColors; fleetPaint and
 * parkedFinish clone it, and real-cars.js bake multiplies it into the merged kerb cars too): the
 * black bumpers, grille and trim on the white `fascia`, the wheels' shading on the `alloy`, and
 * the dark cladding, sills and arches painted into the body's `paint`. RealityKit draws no vertex
 * colours, so an untextured material takes them from a small palette picture (`paletteSide`
 * texels a side, read unfiltered at each corner's texel: every one of the fleet's untextured
 * triangles is one colour), and the mapped `paint` is cut by each triangle's mean shade into
 * `shadeSteps` + 1 levels, the white level the paint as it was and each darker one the same paint
 * over its level's mean colour (`shade`), so the car's own colour still goes on it, darkened. Not
 * carried: the game's blend across a triangle whose corners differ (one in eight of the paint's).
 */
export const VERTEX_COLOURS = Object.freeze({ paletteSide: 8, shadeSteps: 2 });
const textured = (m) => [m.baseTex, m.mrTex, m.normalTex, m.occlusionTex, m.emissiveTex].some((t) => t != null);

/** A traffic paint spot's own colour where it is a darker level of the paint (once shadeOver has made it its material's colour). */
const paintShade = (m) => (m?.name === 'paint' && m.base.slice(0, 3).some((v) => v !== 1) ? { shade: m.base.slice(0, 3) } : {});

/** A shaded material's own colour over the colour its user gives it (readModel's `vertexColours`); the `shade` is then dropped. */
function shadeOver(materials) {
  for (const m of materials) {
    if (!m.shade) continue;
    m.base = m.base.map((v, i) => (i < 3 ? round(v * m.shade[i], 5) : v));
    delete m.shade;
  }
}

/**
 * `gameImages`: the game model's own pictures for a model whose pictures stand in by name
 * (`game-image:<n>`, capture-game-cabs.mjs readGameCab). `vertexColours`: carry the model's
 * vertex colours as VERTEX_COLOURS says; a shaded `paint` material keeps its `shade` for the
 * caller, who sets its colour and then calls shadeOver.
 */
async function readModel(path, { keepNodes = false, gameImages = null, vertexColours = false } = {}) {
  const doc = await (await reader()).read(fileURLToPath(new URL(path, root)));
  const images = [], imageOf = new Map(), materials = [], matOf = new Map();
  const variants = new Map(), side = VERTEX_COLOURS.paletteSide;
  let palette = null, paletteImage = -1;
  /** A copy of material `mat` for vertex colours, made once a kind. */
  const variant = (mat, kind, make) => {
    const key = `${mat}:${kind}`;
    if (!variants.has(key)) { materials.push(make({ ...materials[mat] })); variants.set(key, materials.length - 1); }
    return variants.get(key);
  };
  /** The corners of `part` whose triangles are `tris` (first corners), as a part of its own in `material`. */
  const subset = (part, tris, material) => {
    const at = new Map(), out = { material, positions: [], normals: [], uvs: part.uvs ? [] : null, indices: [] };
    for (const t of tris) for (let j = 0; j < 3; j++) {
      const v = part.indices[t + j];
      if (!at.has(v)) {
        at.set(v, out.positions.length / 3);
        out.positions.push(...part.positions.slice(v * 3, v * 3 + 3)); out.normals.push(...part.normals.slice(v * 3, v * 3 + 3));
        if (out.uvs) out.uvs.push(part.uvs[v * 2], part.uvs[v * 2 + 1]);
      }
      out.indices.push(at.get(v));
    }
    return out;
  };
  /** An untextured part's corners over the palette picture, each at its colour's texel (a triangle whose corners differ takes their mean). */
  const overPalette = (part, col) => {
    palette ??= palettePicture(side, `${path}'s vertex colours`);
    if (paletteImage < 0) { images.push({ name: `${path.split('/').pop().replace(/\.glb$/, '')}-vertex-colours`, bytes: null, mime: 'image/png' }); paletteImage = images.length - 1; }
    const material = variant(part.material, 'palette', (m) => Object.assign(m, { baseTex: paletteImage, filter: 'nearest', wrap: 'clamp', uvSet: 0 }));
    const at = new Map(), out = { material, positions: [], normals: [], uvs: [], indices: [] };
    const rgb = (v) => [col[v * 3], col[v * 3 + 1], col[v * 3 + 2]];
    for (let t = 0; t < part.indices.length; t += 3) {
      const vs = [part.indices[t], part.indices[t + 1], part.indices[t + 2]];
      const one = vs.every((v) => rgb(v).every((c, k) => c === rgb(vs[0])[k]));
      const mean = [0, 1, 2].map((k) => (col[vs[0] * 3 + k] + col[vs[1] * 3 + k] + col[vs[2] * 3 + k]) / 3);
      for (const v of vs) {
        const texel = palette.texel(...(one ? rgb(v) : mean)), key = `${v} ${texel}`;
        if (!at.has(key)) {
          at.set(key, out.positions.length / 3);
          out.positions.push(...part.positions.slice(v * 3, v * 3 + 3)); out.normals.push(...part.normals.slice(v * 3, v * 3 + 3));
          out.uvs.push(round(((texel % side) + 0.5) / side, 6), round(1 - (Math.floor(texel / side) + 0.5) / side, 6));
        }
        out.indices.push(at.get(key));
      }
    }
    return [out];
  };
  /** A mapped part cut by its triangles' mean shade into levels; each darker level's material gathers its triangles' mean colour. */
  const byShade = (part, col) => {
    const steps = VERTEX_COLOURS.shadeSteps, levels = new Map();
    for (let t = 0; t < part.indices.length; t += 3) {
      const mean = [0, 1, 2].map((k) => (col[part.indices[t] * 3 + k] + col[part.indices[t + 1] * 3 + k] + col[part.indices[t + 2] * 3 + k]) / 3);
      const level = Math.min(steps, Math.round(((mean[0] + mean[1] + mean[2]) / 3) * steps));
      const l = levels.get(level) ?? { tris: [], sum: [0, 0, 0] };
      l.tris.push(t); for (let k = 0; k < 3; k++) l.sum[k] += mean[k];
      levels.set(level, l);
    }
    return [...levels].sort(([a], [b]) => b - a).map(([level, l]) => {
      if (level === steps) return subset(part, l.tris, part.material);
      const material = variant(part.material, `shade ${level}`, (m) => Object.assign(m, { shadeSum: [0, 0, 0], shadeOf: 0 }));
      const m = materials[material];
      for (let k = 0; k < 3; k++) m.shadeSum[k] += l.sum[k];
      m.shadeOf += l.tris.length;
      return subset(part, l.tris, material);
    });
  };
  const picture = (texture) => {
    const n = /^game-image:(\d+)$/.exec(texture.getName())?.[1];
    if (n == null) return { bytes: texture.getImage(), mime: texture.getMimeType() };
    if (!gameImages?.[n]) throw new Error(`${path}: picture ${n} of the game's model is not given`);
    return gameImages[n];
  };
  const tex = (texture, info) => {
    if (!texture) return null;
    if (!imageOf.has(texture)) { const { bytes, mime } = picture(texture); images.push({ name: texture.getName() || texture.getURI() || `image${images.length}`, bytes, mime }); imageOf.set(texture, images.length - 1); }
    return { image: imageOf.get(texture), texCoord: info?.getTexCoord() ?? 0, wrap: info?.getWrapS() === 33071 ? 'clamp' : 'repeat' };
  };
  function material(m) {
    if (!m) return -1;
    if (matOf.has(m)) return matOf.get(m);
    const name = m.getName();
    const base = tex(m.getBaseColorTexture(), m.getBaseColorTextureInfo());
    const mr = tex(m.getMetallicRoughnessTexture(), m.getMetallicRoughnessTextureInfo());
    const normal = tex(m.getNormalTexture(), m.getNormalTextureInfo());
    const occ = tex(m.getOcclusionTexture(), m.getOcclusionTextureInfo());
    const emis = tex(m.getEmissiveTexture(), m.getEmissiveTextureInfo());
    const uvSet = base?.texCoord ?? normal?.texCoord ?? mr?.texCoord ?? 0;
    const same = (t) => (t && t.texCoord === uvSet ? t : null);
    const strength = m.getExtension('KHR_materials_emissive_strength')?.getEmissiveStrength() ?? 1;
    const clearcoat = m.getExtension('KHR_materials_clearcoat');
    const lit = !LIGHT_MATERIAL.test(name);
    const out = {
      name,
      base: m.getBaseColorFactor().map((v) => round(v, 5)),
      baseTex: same(base)?.image ?? null,
      metallic: round(m.getMetallicFactor(), 4),
      roughness: round(m.getRoughnessFactor(), 4),
      mrTex: same(mr)?.image ?? null,
      normalTex: same(normal)?.image ?? null,
      normalScale: round(m.getNormalScale(), 4),
      occlusionTex: same(occ)?.image ?? null,
      emissive: lit ? m.getEmissiveFactor().map((v) => round(v * strength, 5)) : [0, 0, 0],
      emissiveTex: lit ? same(emis)?.image ?? null : null,
      alpha: m.getAlphaMode().toLowerCase(),
      // (three's GLTFLoader loads every blended material without depth writes, so a car's glass
      // never hides what is seen through it: RealityKit's blend writes depth unless told not to)
      ...(m.getAlphaMode() === 'BLEND' ? { depthWrite: false } : {}),
      cutoff: round(m.getAlphaCutoff(), 4),
      doubleSided: m.getDoubleSided(),
      clearcoat: clearcoat ? round(clearcoat.getClearcoatFactor(), 4) : 0,
      clearcoatRoughness: clearcoat ? round(clearcoat.getClearcoatRoughnessFactor(), 4) : 0,
      wrap: same(base)?.wrap ?? 'repeat',
      uvSet,
    };
    materials.push(out); matOf.set(m, materials.length - 1);
    return materials.length - 1;
  }
  function primitiveData(prim, m) {
    if (prim.getMode() !== 4) return []; // triangles only
    const mat = material(prim.getMaterial());
    const uvSet = mat >= 0 ? materials[mat].uvSet : 0;
    const read = (name, size) => {
      const a = prim.getAttribute(name); if (!a) return null;
      const n = a.getCount(), out = new Float64Array(n * size), e = [];
      for (let i = 0; i < n; i++) { a.getElement(i, e); for (let k = 0; k < size; k++) out[i * size + k] = e[k]; }
      return out;
    };
    const pos = read('POSITION', 3);
    const idx = prim.getIndices();
    const indices = idx ? Array.from(idx.getArray()) : Array.from({ length: pos.length / 3 }, (_, i) => i);
    let nrm = read('NORMAL', 3);
    if (!nrm) nrm = smoothNormals(pos, indices);
    const uv = read(`TEXCOORD_${uvSet}`, 2) ?? read('TEXCOORD_0', 2);
    const P = [], N = [];
    for (let i = 0; i < pos.length; i += 3) {
      const p = m ? xfPoint(m, pos[i], pos[i + 1], pos[i + 2]) : [pos[i], pos[i + 1], pos[i + 2]];
      const d = m ? xfDir(m, nrm[i], nrm[i + 1], nrm[i + 2]) : [nrm[i], nrm[i + 1], nrm[i + 2]];
      P.push(round(p[0], 5), round(p[1], 5), round(p[2], 5)); N.push(round(d[0], 5), round(d[1], 5), round(d[2], 5));
    }
    // glTF uv origin is top-left; FCMesh's is bottom-left
    const U = uv ? Array.from({ length: uv.length }, (_, i) => round(i % 2 ? 1 - uv[i] : uv[i], 6)) : null;
    const det = m ? m[0] * (m[5] * m[10] - m[9] * m[6]) - m[4] * (m[1] * m[10] - m[9] * m[2]) + m[8] * (m[1] * m[6] - m[5] * m[2]) : 1;
    const I = det < 0 ? indices.flatMap((_, i) => (i % 3 === 0 ? [indices[i], indices[i + 2], indices[i + 1]] : [])) : indices;
    const part = { material: mat, positions: P, normals: N, uvs: U, indices: I };
    const col = vertexColours && mat >= 0 ? read('COLOR_0', prim.getAttribute('COLOR_0')?.getElementSize() ?? 3) : null;
    if (!col) return [part];
    const rgb = col.length / (pos.length / 3) === 4 ? col.filter((_, i) => i % 4 !== 3) : col;
    return textured(materials[mat]) ? byShade(part, rgb) : overPalette(part, rgb);
  }
  const merge = (parts) => {
    const byMat = new Map();
    for (const p of parts) {
      if (!p) continue;
      const key = `${p.material}:${p.uvs ? 1 : 0}`;
      const q = byMat.get(key) ?? { material: p.material, positions: [], normals: [], uvs: p.uvs ? [] : null, indices: [] };
      const off = q.positions.length / 3;
      append(q.positions, p.positions); append(q.normals, p.normals); if (q.uvs) append(q.uvs, p.uvs);
      for (const x of p.indices) q.indices.push(x + off);
      byMat.set(key, q);
    }
    return [...byMat.values()].map((q) => {
      const mat = materials[q.material];
      if (q.uvs && mat?.normalTex != null) q.tangents = Array.from(computeTangents(q.positions, q.normals, q.uvs, q.indices), (v) => round(v, 5));
      if (q.material < 0) q.material = material(null);
      return q;
    });
  };
  const scene = doc.getRoot().getDefaultScene() ?? doc.getRoot().listScenes()[0];
  // (the palette picture once every colour is in it, and each shaded material's mean colour)
  const done = (nodes) => {
    if (paletteImage >= 0) images[paletteImage].bytes = palette.png();
    for (const m of materials) {
      if (!m.shadeSum) continue;
      m.shade = m.shadeSum.map((s) => round(s / m.shadeOf, 4));
      delete m.shadeSum; delete m.shadeOf;
    }
    return { images, materials, nodes };
  };
  if (!keepNodes) {
    const parts = [];
    scene.traverse((node) => { const mesh = node.getMesh(); if (mesh) for (const prim of mesh.listPrimitives()) parts.push(...primitiveData(prim, node.getWorldMatrix())); });
    return done([{ name: 'model', parts: merge(parts) }]);
  }
  // keep the node tree (local matrices), for parts the app moves (wheels, steering wheel)
  const nodes = [], index = new Map();
  scene.traverse((node) => {
    const parent = node.getParentNode();
    index.set(node, nodes.length);
    const parts = [];
    const mesh = node.getMesh();
    if (mesh) for (const prim of mesh.listPrimitives()) parts.push(...primitiveData(prim, null));
    nodes.push({ name: node.getName(), parent: parent ? index.get(parent) : -1, matrix: node.getMatrix().map((v) => round(v, 7)), extras: Object.keys(node.getExtras()).length ? node.getExtras() : null, parts: merge(parts) });
  });
  return done(nodes);
}

/**
 * The ghost car (waterfront/ghost/view.js): the fleet's model GHOST_VIEW names as the game loads it
 * (vehicleFamilyTiers: its middle tier), every part in the one see-through pale material the game
 * gives it (MeshStandardMaterial: GHOST_VIEW's colour, glow and opacity, GHOST_LOOK's roughness and
 * metalness); its textures and the model's own materials are not used, so they are left out.
 */
async function exportGhost() {
  const { GHOST_VIEW } = await import('../../waterfront/ghost/view.js');
  const hex = (n) => '#' + n.toString(16).padStart(6, '0');
  if (hex(GHOST_VIEW.colour) !== GHOST_LOOK.tag.barColour || hex(GHOST_VIEW.colour) !== GHOST_LOOK.line.colour) throw new Error('the ghost\'s colour is not its tag\'s bar or its line\'s now: update GHOST_LOOK');
  const source = PARKED_MODELS.sources(GHOST_VIEW.model).mid;
  const model = await readModel(source);
  const one = { material: 0, positions: [], normals: [], uvs: null, indices: [] };
  for (const node of model.nodes) for (const q of node.parts) {
    const at = one.positions.length / 3;
    append(one.positions, q.positions);
    append(one.normals, q.normals);
    for (const i of q.indices) one.indices.push(i + at);
  }
  const look = plainMaterial('ghost', linear(GHOST_VIEW.colour), { roughness: GHOST_LOOK.roughness, metallic: GHOST_LOOK.metalness, emissive: linear(GHOST_VIEW.glow), alpha: 'blend', depthWrite: false });
  look.base[3] = GHOST_VIEW.opacity;
  const file = writeFCMesh({ images: [], materials: [look], nodes: [{ name: 'ghost', parts: [one] }], meta: { kind: 'ghost', source } });
  return {
    file,
    view: { file: 'ghost-car.fcm', source, triangles: one.indices.length / 3, near: GHOST_VIEW.near, hide: GHOST_VIEW.hide, tagFrom: GHOST_VIEW.tagFrom, tagTo: GHOST_VIEW.tagTo,
      tag: GHOST_LOOK.tag, line: GHOST_LOOK.line },
  };
}

/** A three.js geometry as one FCMesh part (three's uvs are bottom-left, as FCMesh's), moved by (dx, dy, dz) after a turn of `yaw` about +y. */
function geometryPart(geo, material, { dx = 0, dy = 0, dz = 0, yaw = 0 } = {}) {
  const pos = geo.attributes.position, nrm = geo.attributes.normal, uv = geo.attributes.uv;
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const positions = [], normals = [], uvs = uv ? [] : null;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i), nx = nrm.getX(i), ny = nrm.getY(i), nz = nrm.getZ(i);
    positions.push(round(c * x + s * z + dx, 5), round(y + dy, 5), round(-s * x + c * z + dz, 5));
    normals.push(round(c * nx + s * nz, 5), round(ny, 5), round(-s * nx + c * nz, 5));
    if (uvs) uvs.push(round(uv.getX(i), 6), round(uv.getY(i), 6));
  }
  const indices = geo.index ? Array.from(geo.index.array) : Array.from({ length: pos.count }, (_, i) => i);
  return { material, positions, normals, uvs, indices };
}
const linear = (hex) => { const c = new Color().set(hex); return [round(c.r, 5), round(c.g, 5), round(c.b, 5)]; };
const plainMaterial = (name, base, extra = {}) => ({
  name, base: [...base, 1], baseTex: null, metallic: 0, roughness: 1, mrTex: null, normalTex: null, normalScale: 1, occlusionTex: null,
  emissive: [0, 0, 0], emissiveTex: null, alpha: 'opaque', cutoff: .5, doubleSided: false, clearcoat: 0, clearcoatRoughness: 0, wrap: 'repeat', uvSet: 0, ...extra,
});

/**
 * The race's NOS bottles: the game's bottle, one node for each type of cell, in the game's own
 * material: its colour atlas (body, "NOS" label, gauge, chrome, brass) and roughness and metal map
 * as the game paints them (capture-race-art.mjs), the label lit a little by itself as the game's is.
 */
function exportCells(def, art, core) {
  const types = Object.keys(def.cell.types);
  const images = [], materials = [];
  for (const type of types) {
    const look = art.record.bottle[type], atlas = art.files.get(`nos-${type}.png`), orm = art.files.get(`nos-${type}-orm.png`);
    if (!look || !atlas || !orm) throw new Error(`no race art for the ${type} cell: run node visionos/tools/capture-race-art.mjs`);
    const at = images.length;
    images.push({ name: `nos-${type}`, bytes: atlas, mime: 'image/png' }, { name: `nos-${type}-orm`, bytes: orm, mime: 'image/png' });
    const glow = linear(look.emissive).map((v) => round(v * look.emissiveIntensity, 5));
    // (the map packs roughness in green and metal in blue, as glTF does: FCMesh's mrTex)
    materials.push(plainMaterial(`nos-${type}`, linear(look.colour), { baseTex: at, mrTex: at + 1, metallic: look.metalness, roughness: look.roughness, emissive: glow, emissiveTex: at, doubleSided: look.doubleSided }));
  }
  const bottle = bottleGeometry();
  const nodes = types.map((type, i) => ({ name: type, parent: -1, matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], extras: null, parts: [geometryPart(bottle, i)] }));
  // The far cue (the game's glowGeometry and its picture, made by the game's own view for this course's cells)
  const g = gameRaceCells(def.cells, core.ground);
  const glowMaterials = [plainMaterial('race-cell-glow', [1, 1, 1], { unlit: true, alpha: 'blend', depthWrite: false, doubleSided: true })];
  const flat = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const glowNodes = Object.keys(GLOW_KINDS).map((name) => ({ name, parent: -1, matrix: flat, extras: null, parts: [geometryPart(g.parts[name], 0)] }));
  const G = g.GLOW, C = CELL_VIEW;
  return {
    file: writeFCMesh({ materials, images, nodes, meta: { kind: 'race-cells' } }),
    glowFile: writeFCMesh({ materials: glowMaterials, images: [], nodes: glowNodes, meta: { kind: 'race-cell-glow' } }),
    glowPicture: Buffer.from(g.picture.alpha),
    view: {
      file: 'race-cell.fcm', source: RACE_CELLS_SOURCE, types, hover: C.hover, bob: C.bob, spin: C.spin, bobRate: C.bobRate, spinPhase: C.spinPhase,
      fly: C.fly, flySpin: C.flySpin, flyLift: C.flyLift, flySwell: C.flySwell, pop: C.pop, popPeak: C.popPeak, popTurn: C.popTurn,
      radius: def.cell.radius, top: round(BOTTLE.foot + BOTTLE.top, 4), triangles: (bottle.index?.count ?? bottle.attributes.position.count) / 3,
      glow: {
        file: 'race-cell-glow.fcm', picture: { file: 'race-cell-glow.alpha', width: g.picture.width, height: g.picture.height },
        colour: Object.fromEntries(Object.entries(g.colour).map(([type, rgb]) => [type, rgb.map((v) => round(v, 5))])),
        near: G.near, far: G.far, pulse: G.pulse, ringGain: G.ringGain, coreAlpha: G.core.alpha, ...CELL_GLOW,
        rings: g.rings.map((r) => ({ id: r.id, position: r.position.map((v) => round(v, 5)), turn: r.turn.map((v) => round(v, 7)), scale: round(r.scale, 5) })),
      },
    },
  };
}

/**
 * The finish gate at the race's line, in the game's coordinates; its banner is the picture the game
 * paints (capture-race-art.mjs). `route` is the course's (race/index.js: each course its own gate,
 * `finishGate(c.route, c.closed ? c.start : c.finish, ground)`); `file` its name in the scene.
 */
function exportGate(def, core, art, route = core.route, file = 'race-gate.fcm') {
  const G = GATE_VIEW, s = def.closed ? def.start : def.finish;
  const p = route.at(s), half = route.street(s).width / 2 + G.margin;
  const pa = route.at(s - G.span), pb = route.at(s + G.span);
  const heading = Math.atan2(pb.x - pa.x, -(pb.z - pa.z));
  const y = core.ground(p.x, p.z);
  const picture = art.files.get('finish-banner.png');
  if (!picture) throw new Error('no race art for the finish banner: run node visionos/tools/capture-race-art.mjs');
  const images = [{ name: 'finish-banner', bytes: picture, mime: 'image/png' }];
  const materials = [
    plainMaterial('gate-post', linear(G.post.colour), { metallic: G.post.metalness, roughness: G.post.roughness }),
    // (the web's banner is unlit, MeshBasicMaterial: the picture as it is, whatever the light)
    plainMaterial('gate-banner', [1, 1, 1], { baseTex: 0, unlit: true, doubleSided: true, wrap: 'clamp' }),
  ];
  const parts = [];
  for (const side of [-1, 1]) {
    const q = route.at(s, side * half);
    parts.push(geometryPart(new CylinderGeometry(G.post.top, G.post.bottom, G.post.height, G.post.sides), 0, { dx: q.x, dy: core.ground(q.x, q.z) + G.post.height / 2, dz: q.z }));
  }
  parts.push(geometryPart(new PlaneGeometry(2 * half, G.banner.height), 1, { dx: p.x, dy: y + G.banner.lift, dz: p.z, yaw: -heading }));
  return {
    file: writeFCMesh({ materials, images, nodes: [{ name: 'finish-gate', parent: -1, matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], extras: null, parts }], meta: { kind: 'race-gate' } }),
    view: { file, s, x: round(p.x, 3), y: round(y, 3), z: round(p.z, 3), heading: round(heading, 5), width: round(2 * half, 3) },
  };
}

/**
 * The slice's other courses (slice.courses, the course list's picks): each one's own gate at its
 * line and its cells' rings on its road, as the game makes them for the course it races
 * (race/index.js: `finishGate(c.route, ...)`, and the pickups' glows over that course's cells).
 * Cell ids count from 0 on each course, so each course's rings are its own list.
 */
function exportCourses(slice, core, art) {
  const out = [];
  for (const record of slice.courses ?? []) {
    const way = core.ways.find((w) => w.id === record.course);
    if (!way) throw new Error(`the core has no way for the ${record.course} course: export the slice again`);
    const gate = exportGate(record, core, art, way.route, `race-gate-${record.course}.fcm`);
    const rings = gameRaceCells(record.cells, core.ground).rings
      .map((r) => ({ id: r.id, position: r.position.map((v) => round(v, 5)), turn: r.turn.map((v) => round(v, 7)), scale: round(r.scale, 5) }));
    out.push({ course: record.course, gate, rings });
  }
  return out;
}

/**
 * The race's waypoints: one quad for the next arrow gate, one for the gates after it and one for a
 * turn's chevron board, each centred on its origin and facing +z as three's plane does. The app
 * stands a copy at each place the slice names (race-session.mjs info().arrows).
 */
function exportArrows(def, art) {
  const A = def.arrows, looks = art.record.arrows ?? {};
  const pictures = [['arrow-gate.png', A.gate], ['arrow-board.png', A.board]];
  const images = pictures.map(([name, size]) => {
    const bytes = art.files.get(name), look = looks[name];
    if (!bytes || !look) throw new Error(`no race art for ${name}: run node visionos/tools/capture-race-art.mjs`);
    if (look.width !== size.w || look.height !== size.h) throw new Error(`${name} was captured for a ${look.width} by ${look.height} m quad, and the slice's is ${size.w} by ${size.h}: capture again`);
    if (!(look.unlit && look.doubleSided && look.transparent)) throw new Error(`${name}: the game draws it another way now (update ARROW_VIEW and exportArrows)`);
    return { name: name.replace('.png', ''), bytes, mime: 'image/png' };
  });
  // (the web's are unlit, MeshBasicMaterial: each picture as it is, times its level, and its alpha cuts it out)
  const drawn = (name, picture, level) => plainMaterial(name, [level, level, level], { baseTex: picture, unlit: true, alpha: 'blend', depthWrite: false, doubleSided: true, wrap: 'clamp' });
  const materials = [drawn('arrow-gate-next', 0, 1), drawn('arrow-gate-later', 0, ARROW_VIEW.later), drawn('arrow-board', 1, 1)];
  const flat = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const node = (name, size, material) => ({ name, parent: -1, matrix: flat, extras: null, parts: [geometryPart(new PlaneGeometry(size.w, size.h), material)] });
  return {
    file: writeFCMesh({ materials, images, nodes: [node('gate-next', A.gate, 0), node('gate-later', A.gate, 1), node('board', A.board, 2)], meta: { kind: 'race-arrows' } }),
    view: { file: 'race-arrows.fcm', gates: A.gates.length, boards: A.boards.length, later: ARROW_VIEW.later },
  };
}

/**
 * The rivals' name tags as race/field-game.js draws them: a sprite of the game's own picture
 * (capture-race-art.mjs: nameTag run as it stands) `lift` m over each car, between `from` and `to` m
 * of the camera (FIELD_VIEW.tagFrom and tagTo, on the ground). One quad a driver, `tag:<id>`, centred
 * on its origin and facing +z as three's plane does; the app turns it to the eye (BillboardComponent),
 * as a sprite faces the camera.
 */
function exportTags(def, art, FIELD_VIEW) {
  const look = art.record.tag;
  if (!look) throw new Error('no race art for the name tags: run node visionos/tools/capture-race-art.mjs');
  if (!(look.sprite && look.sizeAttenuation && look.transparent && !look.depthWrite && look.depthTest)) throw new Error('the name tags: the game draws them another way now (update exportTags)');
  const field = def.field ?? [];
  // (the race's Dax carries race/index.js's own tag, DAX in his paint, its own size; it stands and
  // shows as the field's do, which the app's one rule for all of them needs)
  const own = (f) => f.key === 'race:dax';
  const images = field.map((f) => {
    const bytes = art.files.get(`tag-${f.id}.png`), drawn = art.record.tags?.[f.id];
    const right = drawn && drawn.paint === f.paint && (own(f) ? drawn.source === 'waterfront/race/index.js' : drawn.name === f.name);
    if (!bytes || !right) throw new Error(`no race art for ${f.name}'s tag: run node visionos/tools/capture-race-art.mjs`);
    if (own(f) && !(drawn.lift === look.lift && drawn.from === FIELD_VIEW.tagFrom && drawn.to === FIELD_VIEW.tagTo)) throw new Error("Dax's tag stands or shows apart from the field's now (update exportTags and the app)");
    return { name: `tag-${f.id}`, bytes, mime: 'image/png' };
  });
  // (the game's sprite is unlit, SpriteMaterial: the picture as it is, its alpha cutting it out)
  const materials = field.map((f, i) => plainMaterial(`tag-${f.id}`, [1, 1, 1], { baseTex: i, unlit: true, alpha: 'blend', depthWrite: false, doubleSided: true, wrap: 'clamp' }));
  const flat = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const size = (f) => (own(f) ? [art.record.tags[f.id].width, art.record.tags[f.id].height] : [look.width, look.height]);
  const nodes = field.map((f, i) => ({ name: `tag:${f.id}`, parent: -1, matrix: flat, extras: null, parts: [geometryPart(new PlaneGeometry(...size(f)), i)] }));
  return {
    file: writeFCMesh({ materials, images, nodes, meta: { kind: 'race-tags' } }),
    view: { file: 'race-tags.fcm', from: FIELD_VIEW.tagFrom, to: FIELD_VIEW.tagTo, lift: look.lift, width: look.width, height: look.height, source: 'waterfront/race/field-game.js' },
  };
}

/** Where knockables/spill-view.js comes from, and the file the trash's shapes go in. */
export const SPILL_SOURCE = 'waterfront/knockables/spill-view.js', SPILL_FILE = 'bin-spill.fcm';
/**
 * The trash a struck litter bin spills (knocks.mjs SPILL: a tied bag, paper cups, crumpled paper and a takeout box),
 * as the game draws it: its own view (knockables/spill-view.js) made with a stand-in scene and drawn once from
 * stand-in knocks with one piece of each kind, so each kind's shape (crumpled as the view crumples it) and look are
 * taken off the meshes it builds, a node a kind standing on its base as the view's instances do. Where each piece
 * lies is the drive's ('spill' events); the game's pieces take shadow and cast none.
 */
export function exportSpill() {
  const meshes = [];
  const one = { x: 0, y: 0, z: 0, q: [0, 0, 0, 1], cy: 0, rest: true };
  createSpillView({ add: (mesh) => meshes.push(mesh) }, { changes: () => 1, moving: () => false, spilled: (fn) => { for (const kind of SPILL.kinds) fn(kind, one); } }).update();
  const kinds = [...new Set(SPILL.kinds)];
  if (meshes.map((m) => m.name).join() !== kinds.join()) throw new Error(`${SPILL_SOURCE}: made ${meshes.map((m) => m.name).join(', ')}, not a mesh for each of ${kinds.join(', ')}`);
  const flat = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  // (three keeps a material's colour linear: the view's hex, as the game's renderer lights it)
  const materials = meshes.map((m) => plainMaterial(m.name, [m.material.color.r, m.material.color.g, m.material.color.b].map((v) => round(v, 5)),
    { roughness: m.material.roughness, metallic: m.material.metalness }));
  const nodes = meshes.map((m, i) => ({ name: m.name, parent: -1, matrix: flat, extras: null, parts: [geometryPart(m.geometry, i)] }));
  const triangles = nodes.map((n) => n.parts[0].indices.length / 3);
  return {
    file: writeFCMesh({ images: [], materials, nodes, meta: { kind: 'spill', source: SPILL_SOURCE } }),
    view: { file: SPILL_FILE, source: SPILL_SOURCE, kinds, most: SPILL.most, triangles },
  };
}

/**
 * A taxi shift's stop, as the game draws it (waterfront/markers.js, a page file that needs only
 * three.js, made here as main.js makes it, with its stand-in rider): the band, the pool of light,
 * the curtain, the beam, the beacon and the stand-in rider's halo, each in the pickup's colour and
 * in the drop's, and the stand-in rider. Each piece is its own shape at its origin as markers.js
 * builds it (the band, the disc and the halo laid flat, the curtain standing on its foot, the
 * rider's parts where they stand in it); where each one is and how strong is the drive's
 * (fareMarks: the app poses each as markers.js does). The game's paint is unlit and see-through
 * and changes its strength each frame: here its alpha is whole and the app sets each piece's
 * opacity. The pool of light, the curtain and the beam are drawn by small shaders in the game: here
 * each carries a picture of its shader's light in its alpha (game-markers.mjs markPictures), the
 * curtain's shimmer at time 0 (the app turns the curtain as the shimmer moves), and the beam is a
 * strip as wide as the game's column that the app turns to the eye (the game's column lit along
 * its middle as seen). (The pool and the curtain add light in the game; RealityKit blends them.)
 */
export function exportFareMarks() {
  // (game-markers.mjs: markers.js as main.js makes it, here with its stand-in rider)
  const { pieces } = gameMarkers(() => 0, true), rider = pieces.rider;
  /** A mesh's own shape as it stands in its parent (its turn and place as made baked in; game-markers.mjs drawn() takes the turn out again). */
  const shaped = (mesh) => { mesh.updateMatrix(); return mesh.geometry.clone().applyMatrix4(mesh.matrix); };
  // (the beam: a strip as wide as the game's column, standing on its foot, facing +z; the app turns it to the eye)
  const B = FARE_MARK.beam, beam = new PlaneGeometry(B.radius * 2, B.height).translate(0, B.height / 2, 0);
  const shapes = { band: shaped(pieces.band), disc: shaped(pieces.disc), curtain: shaped(pieces.curtain), beam, beacon: shaped(pieces.beacon), halo: shaped(pieces.halo) };
  // (the three shaders' pictures, white with the shader's light in their alpha: each kind's colour tints them)
  const drawn = markPictures(), images = [], pictureOf = {};
  for (const name of ['disc', 'curtain', 'beam']) {
    const { width, height, alpha } = drawn[name], rgba = new Uint8Array(width * height * 4);
    for (let i = 0; i < width * height; i++) { rgba.fill(255, i * 4, i * 4 + 3); rgba[i * 4 + 3] = alpha[i]; }
    pictureOf[name] = images.push({ name: `fare-${name}`, bytes: encodePNG(width, height, 4, rgba), mime: 'image/png' }) - 1;
  }
  const materials = [], nodes = [];
  const flat = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const triangles = (parts) => parts.reduce((t, q) => t + q.indices.length / 3, 0);
  for (const kind of FARE_KINDS) {
    const colour = linear(FARE_MARK[kind]);
    const paint = materials.push(plainMaterial(`fare-${kind}`, colour, { unlit: true, alpha: 'blend', depthWrite: false, doubleSided: true })) - 1;
    const shaded = Object.fromEntries(Object.entries(pictureOf).map(([name, image]) => [name,
      materials.push(plainMaterial(`fare-${kind}-${name}`, colour, { baseTex: image, unlit: true, alpha: 'blend', depthWrite: false, doubleSided: true, wrap: 'clamp' })) - 1]));
    for (const name of FARE_PIECES) nodes.push({ name: `${name}-${kind}`, parent: -1, matrix: flat, extras: null, parts: [geometryPart(shapes[name], shaded[name] ?? paint)] });
  }
  // (the stand-in rider: three.js's own shapes in their standard finish, lit)
  const riderParts = rider.children.map((mesh) => {
    const c = mesh.material.color, name = `stand-in-${c.getHexString()}`;
    let m = materials.findIndex((q) => q.name === name);
    if (m < 0) m = materials.push(plainMaterial(name, [round(c.r, 5), round(c.g, 5), round(c.b, 5)], { roughness: mesh.material.roughness, metallic: mesh.material.metalness })) - 1;
    return geometryPart(shaped(mesh), m);
  });
  nodes.push({ name: 'stand-in-rider', parent: -1, matrix: flat, extras: null, parts: riderParts });
  return {
    file: writeFCMesh({ materials, images, nodes, meta: { kind: 'fare-marks' } }),
    view: {
      file: 'fare-marks.fcm', source: 'waterfront/markers.js', kinds: FARE_KINDS, pieces: FARE_PIECES, rider: 'stand-in-rider',
      // (the pieces the app turns to the eye about the vertical, and their pictures' sizes)
      facing: ['beam'],
      pictures: Object.fromEntries(Object.keys(pictureOf).map((name) => [name, { width: drawn[name].width, height: drawn[name].height }])),
      triangles: Object.fromEntries(nodes.filter((n) => n.name.endsWith('-pickup') || n.name === 'stand-in-rider').map((n) => [n.name.replace(/-pickup$/, ''), triangles(n.parts)])),
    },
  };
}

/**
 * The playground's markers as the game draws them (waterfront/playground/view.js, made as
 * playground/index.js makes it: game-playground-view.mjs, a marker for each thing to do the drive
 * carries): each kind's light beam (light-beam.js) and its ring on the road, in the kind's colour;
 * the target's beam and ring for a run; and each marker's badge, the picture the game paints
 * (capture-playground-badges.mjs) on a quad the sprite's size at scale 1 (1 by 1 m), its foot at
 * the sprite's centre (0.16 across, the bottom), facing +z as three's sprite faces the camera: the
 * app turns it to the eye (BillboardComponent) and scales it as view.js does. The beam is drawn by a
 * small shader in the game, lit along the cylinder's middle as seen and fading out up it: here a
 * strip as wide as the game's cylinder, standing on its foot, facing +z, with a picture of the
 * shader's light in its alpha (`middle² (1 - up)^power` across and up it); the app turns it to the
 * eye about the vertical. The ring is the game's shape as view.js places it (laid flat and lifted).
 * Where each marker is comes from the drive core (playgroundInfo), and how big, how strong and
 * whether each piece shows from the eye from the kit's PlaygroundMarks (view.js's update and
 * light-beam.js's updateBeam with the core's PLAYGROUND_VIEW). The game's paint is unlit and
 * see-through (the rings glow additively; RealityKit blends them): here its alpha is whole and the
 * app sets each piece's opacity. The drift zone's ring is not carried: no drift zone is on the drive.
 */
/**
 * The cover of a change of place (waterfront/playground/hop.js, over hop.mjs): main.js hands the playground `picture: startPicture`,
 * the poster in front of the start while it loads (menu-starts/index.js: `(POSTERS[startPick?.race] ?? POSTER)[posterSize(...)]`;
 * the drive's start, the Ferry Building's, has no poster of its own, so the game's poster.webp, the wide copy). Over it hop.js's #pg-hop
 * puts the place's name (`b`, 800) and the line of what ended (`small`) at its foot on a shade from 40 % down, and a thin bar whose
 * stripe slides to and fro; HOP_CSS's own colours and sizes are read here, and a change there stops the export.
 */
export function hopCover() {
  const take = (re, what) => { const m = HOP_CSS.match(re); if (!m) throw new Error(`the hop's ${what}: hop.js draws it another way now (update hopCover and the app)`); return m; };
  const starts = readFileSync(new URL('../../waterfront/menu-starts/index.js', import.meta.url), 'utf8');
  if (!/const POSTER = \{\s*wide: new URL\('\.\/poster\.webp'/.test(starts) || new RegExp(`'${FERRY_START}':|\\b${FERRY_START}:`).test(starts.slice(starts.indexOf('const POSTERS'))))
    throw new Error('the hop\'s poster: the Ferry Building start shows another picture now (update hopCover)');
  const source = 'waterfront/menu-starts/poster.webp', bytes = readFileSync(new URL(`../../${source}`, import.meta.url));
  const shade = take(/#pg-hop::before\{[^}]*inset:(\d+)% 0 0;background:linear-gradient\(transparent,rgba\((\d+),(\d+),(\d+),(\.?\d+)\)\)\}/, 'shade');
  const bar = take(/#pg-hop i::after\{[^}]*width:(\d+)%;background:(#[0-9a-f]{6});animation:pg-hop ([\d.]+)s ease-in-out infinite alternate\}/, 'bar');
  return {
    bytes,
    view: {
      poster: 'hop-poster.webp', source, from: 'waterfront/playground/hop.js', size: [...POSTER.wide], fade: HOP.fade,
      background: take(/#pg-hop\{[^}]*background:(#[0-9a-f]{6}) center\/cover/, 'background')[1],
      text: take(/#pg-hop\{[^}]*;color:(#[0-9a-f]{6});font:/, 'name colour')[1],
      small: take(/#pg-hop small\{font-size:15px;color:(#[0-9a-f]{6})\}/, 'line colour')[1],
      weight: Number(take(/#pg-hop b\{font:(\d+) /, 'name weight')[1]),
      shade: { from: Number(shade[1]) / 100, colour: [Number(shade[2]), Number(shade[3]), Number(shade[4])], alpha: Number(shade[5]) },
      bar: {
        colour: bar[2], width: Number(bar[1]) / 100, seconds: Number(bar[3]),
        travel: Number(take(/@keyframes pg-hop\{to\{transform:translateX\((\d+)%\)\}\}/, 'bar travel')[1]) / 100,
        height: Number(take(/#pg-hop i\{[^}]*height:(\d+)px;[^}]*background:#ffffff([0-9a-f]{2})\}/, 'bar track')[1]),
        track: Number.parseInt(take(/#pg-hop i\{[^}]*background:#ffffff([0-9a-f]{2})\}/, 'bar track')[1], 16) / 255,
      },
    },
  };
}

export function exportPlayground(core, badges) {
  const info = core.playgroundInfo();
  if (!info?.markers.length) return null;
  const look = badges.record.sprite, V = info.view, B = V.beam;
  if (!(look && look.transparent && !look.depthWrite && look.depthTest && look.sizeAttenuation && look.centre[0] === V.badge.centre[0] && look.centre[1] === V.badge.centre[1] && look.up === V.badge.up))
    throw new Error('the playground badges: the game stands or draws them another way now (update exportPlayground and the app)');
  const game = gamePlaygroundView(info.markers, core.ground);
  const kinds = [...new Set(info.markers.map((m) => m.kind))];
  /** A mesh's own shape as it stands in its marker (its turn and lift baked in). */
  const shaped = (mesh) => { mesh.updateMatrix(); return mesh.geometry.clone().applyMatrix4(mesh.matrix); };
  /** The game's beam as made: light-beam.js's shader on an open cylinder `radius` round and COLUMN_H tall, standing on its foot, see-through, writing no depth, not added. */
  const beamOk = (mesh, colour) => {
    const q = mesh.geometry.parameters, m = mesh.material;
    return Math.abs(q.radiusTop - B.radius) < 1e-9 && q.radiusBottom === q.radiusTop && q.height === V.columnH && q.openEnded && q.radialSegments === B.segments
      && m.transparent && !m.depthWrite && m.blending !== AdditiveBlending && '#' + m.uniforms.color.value.getHexString() === colour && mesh.position.y === 0;
  };
  const materials = [], images = [], nodes = [];
  const flat = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const paint = (name, colour, extra = {}) => materials.push(plainMaterial(name, linear(colour), { unlit: true, alpha: 'blend', depthWrite: false, doubleSided: true, ...extra })) - 1;
  // (the beam's light: white, the shader's alpha across the strip and up it; each beam's colour tints it)
  const W = 64, H = 256, rgba = new Uint8Array(W * H * 4);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const across = ((i + 0.5) / W) * 2 - 1, up = 1 - (j + 0.5) / H, k = (j * W + i) * 4;
    rgba.fill(255, k, k + 3);
    rgba[k + 3] = Math.max(0, Math.min(255, Math.round((1 - across * across) * (1 - up) ** B.power * 255)));
  }
  const light = images.push({ name: 'playground-beam', bytes: encodePNG(W, H, 4, rgba), mime: 'image/png' }) - 1;
  const strip = new PlaneGeometry(B.radius * 2, V.columnH).translate(0, V.columnH / 2, 0);
  const opacity = {};
  for (const kind of kinds) {
    const marker = info.markers.find((m) => m.kind === kind), p = game.pieces.get(marker.id);
    if (!beamOk(p.beam, marker.colour)) throw new Error(`the playground's ${kind} beam: not light-beam.js's column in the kind's colour now (update exportPlayground)`);
    if ('#' + p.ring.material.color.getHexString() !== marker.colour || p.ring.material.blending !== AdditiveBlending || p.ring.material.depthWrite) throw new Error(`the playground's ${kind} ring: not the kind's colour glowing additively now (update exportPlayground)`);
    nodes.push({ name: `beam-${kind}`, parent: -1, matrix: flat, extras: null, parts: [geometryPart(strip, paint(`playground-${kind}-beam`, marker.colour, { baseTex: light, wrap: 'clamp' }))] },
      { name: `ring-${kind}`, parent: -1, matrix: flat, extras: null, parts: [geometryPart(shaped(p.ring), paint(`playground-${kind}`, marker.colour))] });
    opacity.ring = p.ring.material.opacity;
  }
  const t = game.target;
  if (!beamOk(t.beam, B.target.colour)) throw new Error('the playground\'s target beam: not light-beam.js\'s column in its gold now (update exportPlayground)');
  nodes.push({ name: 'target-beam', parent: -1, matrix: flat, extras: null, parts: [geometryPart(strip, paint('playground-target-beam', B.target.colour, { baseTex: light, wrap: 'clamp' }))] },
    { name: 'target-ring', parent: -1, matrix: flat, extras: null, parts: [geometryPart(shaped(t.ring), paint('playground-target', '#' + t.ring.material.color.getHexString()))] });
  const target = { ring: t.ring.material.opacity };
  // (the badges: the game's sprite is unlit, SpriteMaterial, the picture as it is, its alpha cutting it out)
  const [cx, cy] = look.centre;
  const quad = new PlaneGeometry(1, 1).translate(0.5 - cx, 0.5 - cy, 0);
  for (const m of info.markers) {
    const drawn = badges.record.badges[m.id], bytes = drawn && badges.files.get(drawn.file);
    if (!bytes || drawn.kind !== m.kind || drawn.name !== m.name) throw new Error(`no playground badge for ${m.id}: run node visionos/tools/capture-playground-badges.mjs`);
    const i = images.push({ name: `badge-${m.id}`, bytes, mime: 'image/png' }) - 1;
    const b = materials.push(plainMaterial(`badge-${m.id}`, [1, 1, 1], { baseTex: i, unlit: true, alpha: 'blend', depthWrite: false, doubleSided: true, wrap: 'clamp' })) - 1;
    nodes.push({ name: `badge-${m.id}`, parent: -1, matrix: flat, extras: null, parts: [geometryPart(quad, b)] });
  }
  const triangles = (node) => node.parts.reduce((n, q) => n + q.indices.length / 3, 0);
  return {
    file: writeFCMesh({ materials, images, nodes, meta: { kind: 'playground' } }),
    view: {
      file: 'playground.fcm', source: 'waterfront/playground/view.js', kinds, pieces: ['beam', 'ring'], opacity, target,
      // (the pieces the app turns to the eye about the vertical, and the beam's picture's size)
      facing: ['beam'], picture: { width: W, height: H },
      badges: Object.fromEntries(info.markers.map((m) => [m.id, `badge-${m.id}`])),
      triangles: Object.fromEntries(nodes.filter((n) => !n.name.startsWith('badge-')).map((n) => [n.name, triangles(n)])),
    },
  };
}

/**
 * The splash where the cab goes into the bay (waterfront/water-crash-view.js, made as main.js makes
 * it: game-splash.mjs): its two shapes, the cloud's sphere (three's IcosahedronGeometry(1, 2), the
 * one shape of the core, the stem and the ten lobes) and the ring of spray (its TorusGeometry, the
 * view's turn to lie flat baked in), at their own size. Unlit and see-through, as the view's are;
 * where each part is, how big, in what colour and how faded at each moment is the view's draw,
 * mirrored in the kit (WaterSplash) and held to the game's numbers (reference-splash.json).
 */
export function exportWaterSplash() {
  const { parts: { core, ring } } = gameWaterSplash();
  ring.updateMatrix();
  const flat = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const materials = [plainMaterial('water-splash', [1, 1, 1], { unlit: true, alpha: 'blend', depthWrite: false })];
  const nodes = [
    { name: 'sphere', parent: -1, matrix: flat, extras: null, parts: [geometryPart(core.geometry, 0)] },
    { name: 'ring', parent: -1, matrix: flat, extras: null, parts: [geometryPart(ring.geometry.clone().applyMatrix4(ring.matrix), 0)] },
  ];
  const triangles = (node) => node.parts.reduce((t, q) => t + q.indices.length / 3, 0);
  return {
    file: writeFCMesh({ materials, images: [], nodes, meta: { kind: 'water-splash' } }),
    view: { file: 'water-splash.fcm', source: SPLASH_SOURCE, sphere: 'sphere', ring: 'ring', triangles: Object.fromEntries(nodes.map((n) => [n.name, triangles(n)])) },
  };
}

/**
 * The race's own effects (race/fx.js, made by game-race-fx.mjs as race/index.js makes them): the
 * flames' outer and inner cone and their light on the road as flameGroup builds them (each cone's
 * base at the rear bumper, trailing +z of the car; the light flat on the road), each part where the
 * group puts it; the smoke's four billows (tyre-smoke-view.js shapesTexture) and the rubber's band
 * (skid-marks-view.js markTexture) as the game paints them, one byte of alpha a texel, top row first;
 * and the numbers the game's views draw with. When and where is the drive's (raceFx readings).
 */
export function exportRaceFx() {
  const g = gameRaceFx();
  const [outer, inner] = g.cones;
  if (outer.geometry.parameters.radius !== .2 || inner.geometry.parameters.radius !== .1 || outer.material.uniforms.uCore.value !== 0 || inner.material.uniforms.uCore.value !== 1)
    throw new Error('the game\'s flame: not an outer cone then a white-hot inner one');
  const materials = [plainMaterial('race-flame', [1, 1, 1], { unlit: true, alpha: 'blend', depthWrite: false, doubleSided: true })];
  const flat = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  g.spill.updateMatrix();
  const light = g.spill.geometry.clone().applyMatrix4(new Matrix4().makeRotationFromEuler(g.spill.rotation));
  const nodes = [
    { name: 'flame-outer', parent: -1, matrix: flat, extras: null, parts: [geometryPart(outer.geometry, 0)] },
    { name: 'flame-inner', parent: -1, matrix: flat, extras: null, parts: [geometryPart(inner.geometry, 0)] },
    { name: 'flame-light', parent: -1, matrix: flat, extras: null, parts: [geometryPart(light, 0)] },
  ];
  const hex = (c) => '#' + c.getHexString();
  const part = (c) => ({
    node: c.isSprite ? null : c.userData.spill ? 'flame-light' : c.geometry.parameters.radius === outer.geometry.parameters.radius ? 'flame-outer' : 'flame-inner',
    kind: c.isSprite ? 'halo' : c.userData.spill ? 'light' : 'cone', core: c.isMesh && !c.userData.spill ? c.material.uniforms.uCore.value : null,
    position: c.position.toArray().map((v) => round(v, 6)), scale: c.scale.toArray().map((v) => round(v, 6)),
    ...(c.isSprite || c.userData.spill ? { opacity: c.material.opacity } : {}),
  });
  const files = new Map([['race-fx.fcm', writeFCMesh({ materials, images: [], nodes, meta: { kind: 'race-fx' } })],
    ['race-smoke-shapes.alpha', Buffer.from(g.shapes.alpha)], ['race-skid-mark.alpha', Buffer.from(g.mark.alpha)]]);
  const V = SMOKE_VIEW;
  return {
    files,
    view: {
      file: 'race-fx.fcm', source: RACE_FX_SOURCE,
      flames: {
        player: hex(g.fx.flames.player.children[0].material.uniforms.uColor.value),
        dax: hex(g.fx.flames.dax.children[0].material.uniforms.uColor.value),
        parts: g.flame.children.map(part),
      },
      smoke: {
        shapes: { file: 'race-smoke-shapes.alpha', width: g.shapes.width, height: g.shapes.height, cells: 2 },
        smoke: V.smoke, spray: V.spray, scatter: V.scatter, near: V.near, zone: V.zone, along: V.along, veil: V.veil, far: V.far, shade: V.shade, dimLift: V.dimLift,
        caps: TYRE_SMOKE.caps,
      },
      skid: { mark: { file: 'race-skid-mark.alpha', width: g.mark.width, height: g.mark.height }, count: SKID.count, hold: SKID.hold, life: SKID.life, lift: SKID.lift, pull: SKID.pull,
        colour: hex(g.fx.marks.material.color), opacity: g.fx.marks.material.opacity },
      sparks: { ...FX.sparks, colour: hex(g.fx.sparks.material.color) },
      smokeFar: FX.smokeFar,
    },
  };
}

/**
 * The finish of waterfront/park-life/figures.js Figures's materials: `mat` for every part but the
 * hair, `hairMat` for the hair (both vertex-coloured, metalness 0). The drift guard holds the lines.
 */
export const FAN_FINISH = Object.freeze({ roughness: 0.82, hairRoughness: 0.6, metalness: 0 });
/** The fans' palette picture's side, in texels: one texel for each of the shapes' tints. */
const FAN_PALETTE = 8;

/**
 * The shapes the game draws its race fans with (waterfront/park-life/figures.js Figures, made here
 * as the game makes them: the head with its eyes, brows, nose, mouth and ears; the three hair caps;
 * the torso, hips and skirt shells; the limb, ball, shoe and skate boot), a node each named as
 * FAN_PARTS names them. The game colours each instance and tints a few faces darker by their
 * vertices (the eyes, brows, mouth, the soles); RealityKit has neither, so the tints are texels of
 * one small palette picture read unfiltered, and the app multiplies them by the fan's colour.
 */
function exportFans() {
  const figures = new Figures(1);
  const colours = new Map();
  const texel = (r, g, b) => {
    const seen = new Color(...[r, g, b].map((c) => Math.min(1, Math.max(0, c)))).convertLinearToSRGB();
    const key = [seen.r, seen.g, seen.b].map((c) => Math.round(c * 255)).join(',');
    if (!colours.has(key)) colours.set(key, colours.size);
    if (colours.size > FAN_PALETTE * FAN_PALETTE) throw new Error('fans palette full');
    return colours.get(key);
  };
  const images = [{ bytes: null, mime: 'image/png', name: 'fan-palette' }];
  const finish = (name, roughness) => plainMaterial(name, [1, 1, 1], { baseTex: 0, filter: 'nearest', wrap: 'clamp', roughness, metallic: FAN_FINISH.metalness });
  const materials = [finish('fan', FAN_FINISH.roughness), finish('fan-hair', FAN_FINISH.hairRoughness)];
  const flat = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const nodes = FAN_PARTS.map((name) => {
    const entry = figures.m[name];
    if (!entry) throw new Error(`figures.js has no ${name} now`);
    const mesh = entry.mesh;
    const geo = mesh.geometry, pos = geo.attributes.position, nrm = geo.attributes.normal, col = geo.attributes.color;
    if (geo.index) throw new Error(`figures.js's ${name} is indexed now`);
    const positions = [], normals = [], uvs = [];
    for (let i = 0; i < pos.count; i++) {
      positions.push(round(pos.getX(i), 6), round(pos.getY(i), 6), round(pos.getZ(i), 6));
      normals.push(round(nrm.getX(i), 6), round(nrm.getY(i), 6), round(nrm.getZ(i), 6));
      const t = texel(col.getX(i), col.getY(i), col.getZ(i));
      uvs.push(round(((t % FAN_PALETTE) + 0.5) / FAN_PALETTE, 6), round(1 - (Math.floor(t / FAN_PALETTE) + 0.5) / FAN_PALETTE, 6));
    }
    const material = mesh.material.roughness === FAN_FINISH.hairRoughness ? 1 : 0;
    if (mesh.material.roughness !== (material ? FAN_FINISH.hairRoughness : FAN_FINISH.roughness)) throw new Error(`figures.js's ${name} has another finish now`);
    return { name, parent: -1, matrix: flat, extras: null, parts: [{ material, positions, normals, uvs, indices: Array.from({ length: pos.count }, (_, i) => i) }] };
  });
  const rgb = new Uint8Array(FAN_PALETTE * FAN_PALETTE * 3);
  for (const [key, i] of colours) rgb.set(key.split(',').map(Number), i * 3);
  images[0].bytes = encodePNG(FAN_PALETTE, FAN_PALETTE, 3, rgb);
  const triangles = (node) => node.parts.reduce((t, q) => t + q.indices.length / 3, 0);
  return {
    file: writeFCMesh({ materials, images, nodes, meta: { kind: 'fans' } }),
    view: {
      file: 'fans.fcm', source: 'waterfront/park-life/figures.js Figures', record: 'embarcadero.fans.json',
      parts: [...FAN_PARTS], roughness: FAN_FINISH.roughness, hairRoughness: FAN_FINISH.hairRoughness, tints: colours.size,
      triangles: Object.fromEntries(nodes.map((n) => [n.name, triangles(n)])),
    },
  };
}

/** The animals' palette picture's side, in texels: one texel for each of the shapes' colours. */
const ANIMAL_PALETTE = 8;

/**
 * The promenade's animals as the game's view draws them (waterfront/promenade/view.js; the shapes
 * made by its own flatten: tools/game-animals.mjs): the dog and the pigeon, each welded back to
 * shared corners and written as its standing shape (node `dog`, `pigeon`) and one node for each
 * of its keys at full weight (`dog-0`…`dog-7`: the trot's keys; `pigeon-0`: the peck), with the
 * same corners, normals and colours (the view keeps the keys' position offsets only), so the app
 * mixes any pose from them as the game's shader does: the standing shape plus each key's offset
 * at its weight. The dog's coat (the view's `tint` mask: the parts of the materials named
 * dog_coat…) is its first part and the rest its second; the game tints the coat by the dog's
 * coat colour, the app the coat's material. RealityKit has no vertex colours, so the colours are
 * texels of one small palette picture read unfiltered, as the fans' are.
 */
export async function exportAnimals() {
  const game = await gameAnimals();
  const colours = new Map();
  const texel = (r, g, b) => {
    const seen = new Color(...[r, g, b].map((c) => Math.min(1, Math.max(0, c)))).convertLinearToSRGB();
    const key = [seen.r, seen.g, seen.b].map((c) => Math.round(c * 255)).join(',');
    if (!colours.has(key)) colours.set(key, colours.size);
    if (colours.size > ANIMAL_PALETTE * ANIMAL_PALETTE) throw new Error('animals palette full');
    return colours.get(key);
  };
  const images = [{ bytes: null, mime: 'image/png', name: 'animal-palette' }];
  const finish = (name, roughness) => plainMaterial(name, [1, 1, 1], { baseTex: 0, filter: 'nearest', wrap: 'clamp', roughness, metallic: 0 });
  const materials = [finish('dog-coat', game.dog.roughness), finish('dog', game.dog.roughness), finish('pigeon', game.pigeon.roughness)];
  const flat = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const nodes = [], view = {};
  // (one shape's parts, welded: a corner every attribute and every key's offset of which is the same is one)
  function shape(name, geometry, partOf, partMaterials) {
    const pos = geometry.attributes.position, nrm = geometry.attributes.normal, col = geometry.attributes.color;
    const keys = geometry.morphAttributes.position ?? [];
    if (geometry.index) throw new Error(`the view's ${name} is indexed now`);
    if (!geometry.morphTargetsRelative) throw new Error(`the view's ${name} keys are not offsets now`);
    const parts = partMaterials.map((material) => ({ material, seen: new Map(), base: [], keys: keys.map(() => []), normals: [], uvs: [], indices: [] }));
    for (let i = 0; i < pos.count; i++) {
      const part = parts[partOf(i)];
      const values = [pos.getX(i), pos.getY(i), pos.getZ(i), nrm.getX(i), nrm.getY(i), nrm.getZ(i), col.getX(i), col.getY(i), col.getZ(i)];
      for (const k of keys) values.push(k.getX(i), k.getY(i), k.getZ(i));
      const key = values.join(',');
      let at = part.seen.get(key);
      if (at === undefined) {
        at = part.base.length / 3;
        part.seen.set(key, at);
        part.base.push(pos.getX(i), pos.getY(i), pos.getZ(i));
        keys.forEach((k, j) => part.keys[j].push(pos.getX(i) + k.getX(i), pos.getY(i) + k.getY(i), pos.getZ(i) + k.getZ(i)));
        part.normals.push(round(nrm.getX(i), 6), round(nrm.getY(i), 6), round(nrm.getZ(i), 6));
        const t = texel(col.getX(i), col.getY(i), col.getZ(i));
        part.uvs.push(round(((t % ANIMAL_PALETTE) + 0.5) / ANIMAL_PALETTE, 6), round(1 - (Math.floor(t / ANIMAL_PALETTE) + 0.5) / ANIMAL_PALETTE, 6));
      }
      part.indices.push(at);
    }
    const used = parts.filter((p) => p.indices.length);
    if (used.length !== parts.length) throw new Error(`the view's ${name} lacks a part now`);
    const node = (nodeName, positions) => ({
      name: nodeName, parent: -1, matrix: flat, extras: null,
      parts: parts.map((p, i) => ({ material: p.material, positions: positions(p, i).map((v) => round(v, 6)), normals: p.normals, uvs: p.uvs, indices: p.indices })),
    });
    nodes.push(node(name, (p) => p.base));
    keys.forEach((_, j) => nodes.push(node(`${name}-${j}`, (p) => p.keys[j])));
    return {
      stand: name, keys: keys.map((_, j) => `${name}-${j}`),
      vertices: parts.map((p) => p.base.length / 3), triangles: parts.reduce((t, p) => t + p.indices.length / 3, 0),
    };
  }
  const tint = game.dog.geometry.attributes.tint;
  if (!tint) throw new Error("the view's dog has no coat mask now");
  view.dog = {
    ...shape('dog', game.dog.geometry, (i) => (tint.getX(i) > 0.5 ? 0 : 1), [0, 1]),
    coat: 0, roughness: game.dog.roughness, metalness: 0,
    strideM: game.dog.strideM, coatTints: game.dog.coatTints.map((hex) => `#${hex}`),
  };
  view.pigeon = { ...shape('pigeon', game.pigeon.geometry, () => 0, [2]), roughness: game.pigeon.roughness, metalness: 0 };
  if (view.dog.keys.length !== DOG_VIEW.keys) throw new Error(`the view's dog has ${view.dog.keys.length} keys, the core's trot ${DOG_VIEW.keys}`);
  if (view.dog.strideM !== DOG_VIEW.strideM) throw new Error(`the dog's stride is ${view.dog.strideM} m, the core's ${DOG_VIEW.strideM}`);
  if (view.dog.coatTints.length !== DOG_VIEW.coats) throw new Error(`the dog has ${view.dog.coatTints.length} coats, the core's ${DOG_VIEW.coats}`);
  const rgb = new Uint8Array(ANIMAL_PALETTE * ANIMAL_PALETTE * 3);
  for (const [key, i] of colours) rgb.set(key.split(',').map(Number), i * 3);
  images[0].bytes = encodePNG(ANIMAL_PALETTE, ANIMAL_PALETTE, 3, rgb);
  return {
    file: writeFCMesh({ materials, images, nodes, meta: { kind: 'animals' } }),
    view: { file: 'animals.fcm', source: `${VIEW_FILE} (${DOG_FILE}, ${PIGEON_FILE})`, colours: colours.size, ...view },
  };
}

/** The game's park figures' file (waterfront/park-life/figures.js), for the scene's `parkLife.source`. */
export const PARK_FIGURES_SOURCE = 'waterfront/park-life/figures.js';

/**
 * The park's figures as the game draws them (waterfront/park-life/figures.js Figures: a head, three
 * hair styles, torso, hips, skirt, limb, ball, shoe, skate boot and cone, each one shared shape
 * drawn for every part that wears it), made by the game's own geometry code in Node and welded
 * back (a corner whose place, normal and colour are the same is one). Each shape keeps its
 * vertex colours (`colors`): a part is drawn in its colour times them, as three's instanced
 * vertex colours are; the app turns each product into a texel of a group's palette picture. The
 * hair shapes wear the game's hair finish, the rest its figure finish.
 *
 * And their props as the game makes them (waterfront/park-life/props.js Props, made here): each
 * kind's shape with its vertex colours, welded, in its finish (rough .7, metal .05, both sides
 * drawn; the headphones' glowing rings and bars drawn as they are, whatever the light); the
 * bubbles' sphere see-through at the film's mean opacity over a sphere (its rim and colours not
 * carried); the easel's chart board with the chart the game paints (capture-park-art.mjs); and a
 * kite string as a thin cord of the game's line colour (three draws a line a pixel wide). Each
 * kind's tints (parkPropTints) are the scene's, which a prop's tint picks.
 */
export function exportParkLife() {
  const figures = new ParkFigures(1);
  const finishes = [figures.m.head.mesh.material, figures.m.hair0.mesh.material];
  for (const key of PARK_SHAPES) {
    const want = PARK_HAIR.includes(key) ? finishes[1] : finishes[0];
    if (figures.m[key]?.mesh.material !== want) throw new Error(`the game's park figures draw ${key} in another finish now`);
  }
  if (Object.keys(figures.m).join() !== PARK_SHAPES.join()) throw new Error(`the game's park figures are drawn from ${Object.keys(figures.m)} now`);
  const materials = [
    plainMaterial('park-figure', [1, 1, 1], { roughness: finishes[0].roughness, metallic: finishes[0].metalness }),
    plainMaterial('park-hair', [1, 1, 1], { roughness: finishes[1].roughness, metallic: finishes[1].metalness }),
  ];
  const flat = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const shapes = {};
  const nodes = PARK_SHAPES.map((key) => {
    const geometry = figures.m[key].mesh.geometry;
    const pos = geometry.attributes.position, nrm = geometry.attributes.normal, col = geometry.attributes.color;
    if (geometry.index || !nrm || !col) throw new Error(`the game's park ${key} is not a plain coloured shape now`);
    const seen = new Map(), positions = [], normals = [], colors = [], indices = [];
    for (let i = 0; i < pos.count; i++) {
      const values = [pos.getX(i), pos.getY(i), pos.getZ(i), nrm.getX(i), nrm.getY(i), nrm.getZ(i), col.getX(i), col.getY(i), col.getZ(i)];
      const k = values.join(',');
      let at = seen.get(k);
      if (at === undefined) {
        at = positions.length / 3;
        seen.set(k, at);
        positions.push(...values.slice(0, 3).map((v) => round(v, 6)));
        normals.push(...values.slice(3, 6).map((v) => round(v, 6)));
        colors.push(...values.slice(6, 9).map((v) => round(v, 6)));
      }
      indices.push(at);
    }
    const material = PARK_HAIR.includes(key) ? 1 : 0;
    shapes[key] = { node: `park-figure:${key}`, material, vertices: positions.length / 3, triangles: indices.length / 3 };
    return { name: `park-figure:${key}`, parent: -1, matrix: flat, extras: null, parts: [{ material, positions, normals, colors, indices }] };
  });
  const props = exportParkProps(materials, nodes);
  return {
    file: writeFCMesh({ materials, images: props.images, nodes, meta: { kind: 'park-figures' } }),
    view: { file: 'park-figures.fcm', source: PARK_FIGURES_SOURCE, shapes: PARK_SHAPES, hair: PARK_HAIR, part: PARK_PART, nodes: shapes, props: props.view },
  };
}

/** A shape welded: a corner whose place, normal, uv and colour are the same is one. */
function weldShape(geometry, { uvs = false, colours = true } = {}) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  const pos = g.attributes.position, nrm = g.attributes.normal, uv = g.attributes.uv, col = g.attributes.color;
  if (!nrm || (colours && !col) || (uvs && !uv)) throw new Error('a park shape without its normals, colours or uvs');
  const seen = new Map(), out = { positions: [], normals: [], uvs: uvs ? [] : null, colors: colours ? [] : null, indices: [] };
  for (let i = 0; i < pos.count; i++) {
    const values = [pos.getX(i), pos.getY(i), pos.getZ(i), nrm.getX(i), nrm.getY(i), nrm.getZ(i)].map((v) => round(v, 6));
    const extra = [...(uvs ? [uv.getX(i), uv.getY(i)] : []), ...(colours ? [col.getX(i), col.getY(i), col.getZ(i)] : [])].map((v) => round(v, 6));
    const k = [...values, ...extra].join(',');
    let at = seen.get(k);
    if (at === undefined) {
      at = out.positions.length / 3;
      seen.set(k, at);
      out.positions.push(...values.slice(0, 3));
      out.normals.push(...values.slice(3, 6));
      if (uvs) out.uvs.push(extra[0], extra[1]);
      if (colours) out.colors.push(...extra.slice(uvs ? 2 : 0));
    }
    out.indices.push(at);
  }
  return out;
}

/** The cord the app draws a kite's line by: the game's line is a pixel wide; a cord this thick is about a pixel 80 m off. */
export const KITE_LINE_RADIUS = 0.02;

/**
 * Marina Green's kites as the game makes them (marina-boulevard/index.js createKites, run in Node by
 * tools/game-kites.mjs on the slice's road ground): each kite's own shape (kiteGeometry, its colours
 * a triangle each), a tail's ribbon piece (a unit quad from one node to the next, its colour the
 * drive's tint), a line's cord and the stakes with their reels (the game's own geometry, about
 * STAKES_ORIGIN), in the game's finishes: the cloth (both sides, roughness .78, a share of its own
 * colour glowing through as the shader's kiteGlow adds it), the stakes' and the lines'. Where each
 * piece is and its turn are the drive's (core/kites.mjs, kitesPacked), as the park's props are.
 */
export async function exportKites(slice) {
  const core = createDriveCore(slice);
  const game = await gameKites((x, z) => roadGround(core.world, x, z));
  const cloth = game.meshes[0].material, line = game.lineMaterial(), stakesMesh = game.stakes();
  if (!cloth.isMeshStandardMaterial || !cloth.vertexColors || cloth.side !== DoubleSide || cloth.metalness !== 0 || cloth.color.getHex() !== 0xffffff) throw new Error('the game\'s kites are finished another way now');
  // (the cloth's glow: its shader adds diffuseColor x kiteGlow; read from the game's own compile hook)
  const shader = { fragmentShader: 'void main() {\n#include <emissivemap_fragment>\n}', uniforms: {} };
  cloth.onBeforeCompile(shader);
  const glow = shader.uniforms.kiteGlow?.value;
  if (!(glow > 0) || !shader.fragmentShader.includes('totalEmissiveRadiance += diffuseColor.rgb * kiteGlow;')) throw new Error('the kites\' cloth glows another way now');
  const materials = [
    plainMaterial('kite-cloth', [1, 1, 1], { roughness: cloth.roughness, metallic: cloth.metalness, doubleSided: true, emissive: [glow, glow, glow] }),
    plainMaterial('kite-stakes', [1, 1, 1], { roughness: stakesMesh.material.roughness, metallic: stakesMesh.material.metalness }),
    plainMaterial('kite-line', [line.color.r, line.color.g, line.color.b].map((c) => round(c, 6)), { base: [...[line.color.r, line.color.g, line.color.b].map((c) => round(c, 6)), line.opacity], unlit: true, alpha: 'blend' }),
  ];
  const flat = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const nodes = [], kinds = {};
  const add = (kind, shape, material) => {
    const name = `kite-piece:${kind}`;
    kinds[kind] = { node: name, material, vertices: shape.positions.length / 3, triangles: shape.indices.length / 3 };
    nodes.push({ name, parent: -1, matrix: flat, extras: null, parts: [{ material, positions: shape.positions, normals: shape.normals, colors: shape.colors, indices: shape.indices }] });
  };
  game.meshes.forEach((mesh, i) => add(KITE_KINDS[i], weldShape(mesh.geometry), 0));
  // (a tail's piece: node j's two corners at x 0, node j + 1's at x 1, y up and down its half width; its triangles as index.js lists them)
  const ribbon = new BufferGeometry();
  ribbon.setAttribute('position', new Float32BufferAttribute([0, 1, 0, 0, -1, 0, 1, 1, 0, 0, -1, 0, 1, -1, 0, 1, 1, 0], 3));
  ribbon.setAttribute('normal', new Float32BufferAttribute(Array.from({ length: 6 }, () => [0, 0, 1]).flat(), 3));
  ribbon.setAttribute('color', new Float32BufferAttribute(new Array(18).fill(1), 3));
  add('tail', weldShape(ribbon), 0);
  add('line', weldShape(new CylinderGeometry(KITE_LINE_RADIUS, KITE_LINE_RADIUS, 1, 6, 1, true).translate(0, 0.5, 0), { colours: false }), 2);
  add('stakes', weldShape(stakesMesh.geometry.clone().translate(-STAKES_ORIGIN[0], -STAKES_ORIGIN[1], -STAKES_ORIGIN[2])), 1);
  return {
    file: writeFCMesh({ materials, nodes, meta: { kind: 'kites' } }),
    view: {
      file: 'kites.fcm', source: 'waterfront/marina-boulevard/index.js createKites',
      pieces: { source: 'waterfront/marina-boulevard/kites.mjs', kinds: KITE_KINDS, part: KITE_PART, firstMaterial: 0,
        tints: { tail: kiteTints().linear.map((c) => c.map((v) => round(v, 6))) }, nodes: kinds },
    },
  };
}

/** The palette picture's side, in texels: one texel for each of the run club's colours. */
const RUN_CLUB_PALETTE = 8;

/**
 * The Marina run club's things (waterfront/marina-trail/run-club.js), each a node about its own
 * base, turned as it stands: `run-club:truck` and `run-club:truck-board`, the coffee truck's model
 * as the club loads it (RUN_CLUB_TRUCK: the truck's own board lifted out of the file and centred
 * on its base, `sign.position.set(-TRUCK_BOARD[0],0,-TRUCK_BOARD[1])`, both turned TRUCK_YAW);
 * `run-club:board`, the club's chalkboard and its lettered sign as buildProps builds them
 * (tools/game-run-club.mjs, the lettering captured from the game's canvas: capture-run-club-art.mjs);
 * and `run-club:towel`, the lead runner's towel and bottles about the bench's foot, which the club
 * hides once the bench is knocked away. Where each stands is the drive core's (its run club's
 * `items`: the ground under it and its lift); once struck, where it lies is the drive's 'knock'
 * events, as the knocks move the game's pieces (knockables/piece-view.js). Colours in a palette
 * picture, as the boats'.
 */
export async function exportRunClub(slice) {
  const art = readRunClubArt();
  if (!art) throw new Error('no run club art: run node visionos/tools/capture-run-club-art.mjs');
  const game = await gameRunClubThings();
  const [frame, sign] = game.board.meshes;
  const finish = frame.material;
  if (game.board.meshes.length !== 2 || !finish.isMeshStandardMaterial || !finish.vertexColors || finish.color.getHex() !== 0xffffff || game.towel.material !== finish) throw new Error('the run club finishes its things another way now');
  if (!sign.material.map || sign.material.roughness !== art.record.sign.roughness || sign.material.metalness !== art.record.sign.metalness || sign.material.color.getHex() !== 0xffffff) throw new Error('the run club\'s lettered sign changed: run node visionos/tools/capture-run-club-art.mjs');
  const truck = await readModel(RUN_CLUB_TRUCK.file, { keepNodes: true });
  const identity = (m) => m.every((v, i) => Math.abs(v - (i % 5 === 0 ? 1 : 0)) < 1e-9);
  if (!truck.nodes.every((n) => identity(n.matrix))) throw new Error(`${RUN_CLUB_TRUCK.file} turns or moves its nodes now: the run club's truck board is placed from the file's own frame`);
  const images = [...truck.images], materials = [...truck.materials];
  const paletteImage = images.push({ name: 'run-club-palette', bytes: null, mime: 'image/png' }) - 1;
  const letterImage = images.push({ name: 'run-club-board', bytes: art.files.get('run-club-board.png'), mime: 'image/png' }) - 1;
  const props = materials.push(plainMaterial('run-club-props', [1, 1, 1], { baseTex: paletteImage, filter: 'nearest', wrap: 'clamp', roughness: finish.roughness, metallic: finish.metalness })) - 1;
  const lettered = materials.push(plainMaterial('run-club-sign', [1, 1, 1], { baseTex: letterImage, wrap: 'clamp', roughness: sign.material.roughness, metallic: sign.material.metalness })) - 1;
  const palette = palettePicture(RUN_CLUB_PALETTE, 'run club');
  const L = RUN_CLUB.loose;
  // (the truck's board's middle in the file: run-club.js TRUCK_BOARD, from where the club stands it beside the truck)
  const board = [round(L.truckBoard.z - L.truck.z, 6), round(L.truck.x - L.truckBoard.x, 6)];
  // (a file part turned about +y by `yaw` after moving it by dx, dz, as three's rotation.y turns it)
  const turned = (q, yaw, dx = 0, dz = 0) => {
    const c = Math.cos(yaw), s = Math.sin(yaw), positions = [], normals = [];
    for (let i = 0; i < q.positions.length; i += 3) {
      const x = q.positions[i] + dx, y = q.positions[i + 1], z = q.positions[i + 2] + dz, nx = q.normals[i], ny = q.normals[i + 1], nz = q.normals[i + 2];
      positions.push(round(c * x + s * z, 5), round(y, 5), round(-s * x + c * z, 5));
      normals.push(round(c * nx + s * nz, 5), round(ny, 5), round(-s * nx + c * nz, 5));
    }
    const out = { material: q.material, positions, normals, uvs: q.uvs, indices: q.indices };
    if (q.uvs && materials[q.material].normalTex != null) out.tangents = Array.from(computeTangents(positions, normals, q.uvs, q.indices), (v) => round(v, 5));
    return out;
  };
  const truckParts = [], boardParts = [];
  for (const n of truck.nodes) for (const q of n.parts) {
    if (n.name === RUN_CLUB_TRUCK.board) boardParts.push(turned(q, L.truckBoard.yaw, -board[0], -board[1]));
    else truckParts.push(turned(q, L.truck.yaw));
  }
  if (!truckParts.length || !boardParts.length) throw new Error(`${RUN_CLUB_TRUCK.file} has no ${RUN_CLUB_TRUCK.board} beside the truck now`);
  const club = (geometry, yaw) => ({ material: props, ...paletteWeld(geometry.clone().rotateY(yaw), palette, RUN_CLUB_PALETTE) });
  const nodes = [
    { name: 'run-club:truck', parts: truckParts },
    { name: 'run-club:truck-board', parts: boardParts },
    { name: 'run-club:board', parts: [club(frame.geometry, L.clubBoard.yaw), geometryPart(sign.geometry.clone().rotateY(L.clubBoard.yaw), lettered)] },
    { name: 'run-club:towel', parts: [club(game.towel.geometry, 0)] },
  ].map((n) => ({ ...n, parent: -1, matrix: [...FLAT], extras: null }));
  images[paletteImage].bytes = palette.png();
  // (where each stands: the drive core's own run club, on its ground; the towel at the bench's foot, where the leader stands less the club's 5 cm)
  const core = createDriveCore(slice), [bx, bz] = RUN_CLUB.bench;
  core.runClub.step({ x: bx, z: bz }, 0);
  const benchFoot = core.runClub.people()[0].y - 0.05;
  const nodeOf = { [L.truck.key]: 'run-club:truck', [L.truckBoard.key]: 'run-club:truck-board', [L.clubBoard.key]: 'run-club:board' };
  const triangles = Object.fromEntries(nodes.map((n) => [n.name, n.parts.reduce((t, q) => t + q.indices.length / 3, 0)]));
  return {
    file: writeFCMesh({ materials, images, nodes, meta: { kind: 'run-club' } }),
    view: {
      file: 'run-club.fcm', source: `waterfront/marina-trail/run-club.js (buildProps), ${RUN_CLUB_TRUCK.file}`,
      things: core.runClub.items.map((it) => ({ node: nodeOf[it.key], key: it.key, x: round(it.x, 4), y: round(it.y, 4), z: round(it.z, 4) })),
      towel: { node: 'run-club:towel', x: bx, y: round(benchFoot, 4), z: bz, hiddenBy: RUN_CLUB.benchKey },
      lettering: { image: 'run-club-board.png', sha256: art.record.images['run-club-board.png'].sha256 },
      colours: palette.colours.size, triangles,
    },
  };
}

/** The park's props (see exportParkLife): their materials and nodes added to the figures' file. */
function exportParkProps(materials, nodes) {
  const props = new ParkProps();
  const art = readParkArt();
  if (!art) throw new Error('no park art: run node visionos/tools/capture-park-art.mjs');
  const flat = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const finish = props.kinds.cup.mesh.material, glow = props.kinds.headphones.mesh.material;
  if (!finish.isMeshStandardMaterial || !finish.vertexColors || finish.side !== DoubleSide) throw new Error('the game\'s props are finished another way now');
  if (!glow.isMeshBasicMaterial || !glow.vertexColors) throw new Error('the game\'s headphones glow another way now');
  // (the bubbles' film: props.js's shader sets `diffuseColor.a = a + b * fres` with `fres = pow(rim, k)`,
  // rim = 1 - |cos| of the view on the normal; seen across a sphere, cos (the projected area) weighs
  // each ring: the mean of fres is 2 / ((k + 1) (k + 2)))
  const film = props.bubbles.material, filmText = film.onBeforeCompile.toString();
  const alpha = /diffuseColor\.a = ([\d.]+) \+ ([\d.]+) \* fres;/.exec(filmText), power = /float fres = pow\(rim, ([\d.]+)\);/.exec(filmText);
  if (!alpha || !power || !film.transparent || film.depthWrite !== false) throw new Error('the bubbles\' film is drawn another way now');
  const k = Number(power[1]), filmOpacity = Number(alpha[1]) + Number(alpha[2]) * 2 / ((k + 1) * (k + 2));
  const board = props.board.material, line = props.lines.material;
  if (art.record.board.roughness !== board.roughness || art.record.board.metalness !== board.metalness) throw new Error('the chart board\'s finish changed: run node visionos/tools/capture-park-art.mjs');
  const first = materials.length;
  materials.push(
    plainMaterial('park-prop', [1, 1, 1], { roughness: finish.roughness, metallic: finish.metalness, doubleSided: true }),
    plainMaterial('park-prop-glow', [1, 1, 1], { unlit: true }),
    plainMaterial('park-bubble', [film.color.r, film.color.g, film.color.b].map((c) => round(c, 6)), { base: [...[film.color.r, film.color.g, film.color.b].map((c) => round(c, 6)), round(filmOpacity, 4)], roughness: film.roughness, metallic: film.metalness, alpha: 'blend', depthWrite: false }),
    plainMaterial('park-board', [1, 1, 1], { baseTex: 0, roughness: board.roughness, metallic: board.metalness, wrap: 'clamp' }),
    plainMaterial('park-string', [line.color.r, line.color.g, line.color.b].map((c) => round(c, 6)), { base: [...[line.color.r, line.color.g, line.color.b].map((c) => round(c, 6)), line.opacity], unlit: true, alpha: 'blend' }),
  );
  const images = [{ name: 'park-chart', bytes: art.files.get('park-chart.png'), mime: 'image/png' }];
  const kinds = {};
  for (const kind of PARK_PROPS) {
    let shape, material;
    if (kind === 'bubble') { shape = weldShape(props.bubbles.geometry, { colours: false }); material = first + 2; }
    else if (kind === 'board') { shape = weldShape(props.board.geometry, { uvs: true, colours: false }); material = first + 3; }
    else if (kind === 'string') {
      // (a cord along y from 0 to 1, a centimetre and a bit across: its place and length are the drive's)
      shape = weldShape(new CylinderGeometry(0.006, 0.006, 1, 6, 1, true).translate(0, 0.5, 0), { colours: false });
      material = first + 4;
    } else {
      const mesh = props.kinds[kind].mesh;
      shape = weldShape(mesh.geometry);
      material = mesh.material === glow ? first + 1 : first;
      if (mesh.material !== glow && mesh.material !== finish) throw new Error(`the game's ${kind} is finished another way now`);
    }
    const name = `park-prop:${kind}`;
    kinds[kind] = { node: name, material: material - first, vertices: shape.positions.length / 3, triangles: shape.indices.length / 3 };
    nodes.push({ name, parent: -1, matrix: flat, extras: null, parts: [{ material, positions: shape.positions, normals: shape.normals, uvs: shape.uvs, colors: shape.colors, indices: shape.indices }] });
  }
  return {
    images,
    view: {
      source: 'waterfront/park-life/props.js', kinds: PARK_PROPS, part: PARK_PROP,
      // (the finishes in the file, from its `firstMaterial`: prop, glow, bubble, board, string)
      firstMaterial: first, tints: parkPropTints(), nodes: kinds,
      chart: { image: 'park-chart.png', sha256: art.record.images['park-chart.png'].sha256 },
    },
  };
}

/**
 * A palette picture of `side` by `side` texels, a texel for each colour handed to `texel` (linear
 * red, green, blue, as three's vertex colours hold them; written as the sRGB the game shows).
 */
function palettePicture(side, label) {
  const colours = new Map();
  return {
    colours,
    texel(r, g, b) {
      const seen = new Color(...[r, g, b].map((c) => Math.min(1, Math.max(0, c)))).convertLinearToSRGB();
      const key = [seen.r, seen.g, seen.b].map((c) => Math.round(c * 255)).join(',');
      if (!colours.has(key)) colours.set(key, colours.size);
      if (colours.size > side * side) throw new Error(`${label} palette full`);
      return colours.get(key);
    },
    png() {
      const rgb = new Uint8Array(side * side * 3);
      for (const [key, i] of colours) rgb.set(key.split(',').map(Number), i * 3);
      return encodePNG(side, side, 3, rgb);
    },
  };
}

/**
 * A vertex-coloured geometry as one part over a palette picture: its corners welded where place,
 * normal and colour agree, each corner's colour the centre of its texel.
 */
function paletteWeld(geometry, palette, side) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  const pos = g.attributes.position, nrm = g.attributes.normal, col = g.attributes.color;
  const seen = new Map(), positions = [], normals = [], uvs = [], indices = [];
  for (let i = 0; i < pos.count; i++) {
    const values = [pos.getX(i), pos.getY(i), pos.getZ(i), nrm.getX(i), nrm.getY(i), nrm.getZ(i), col.getX(i), col.getY(i), col.getZ(i)];
    const k = values.join(',');
    let at = seen.get(k);
    if (at === undefined) {
      at = positions.length / 3;
      seen.set(k, at);
      positions.push(round(pos.getX(i), 6), round(pos.getY(i), 6), round(pos.getZ(i), 6));
      normals.push(round(nrm.getX(i), 6), round(nrm.getY(i), 6), round(nrm.getZ(i), 6));
      const t = palette.texel(col.getX(i), col.getY(i), col.getZ(i));
      uvs.push(round(((t % side) + 0.5) / side, 6), round(1 - (Math.floor(t / side) + 0.5) / side, 6));
    }
    indices.push(at);
  }
  return { positions, normals, uvs, indices };
}

const FLAT = Object.freeze([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

/** The trail's riders' scene files: the core's record, the bikes, the pedalling keys, and each body's mesh and skin. */
export const TRAIL_LIFE_CORE = 'trail-life.json';
export const TRAIL_BIKES = 'trail-bikes.fcm';
export const TRAIL_PEDAL = 'trail-pedal.json';
export const TRAIL_KITES = 'trail-kites.fcm';
/** The cyclists' bodies as bikes.js loads them (`[teal, orange]`, its imports), the pool's place picks one (`bodies[i % 2]`). */
export const TRAIL_BODY_FILES = Object.freeze(['waterfront/promenade/runners/models/tee-teal.glb', 'waterfront/promenade/runners/models/tee-orange.glb']);
/** The palette picture's side, in texels: one texel for each of the bikes' colours. */
const TRAIL_PALETTE = 8;

/**
 * The Marina trail's riders as the game draws them (waterfront/marina-trail: view.js createTrailLife,
 * bikes.js createBicycle and loadCyclists, run in Node by tools/game-trail-life.mjs):
 *  - the core's record (TRAIL_LIFE_CORE, core/trail-life.mjs): the trail's own points, as the game
 *    fits them to its whole city, and the heights its paving was drawn at (the scenery capture
 *    reads them off the drawn paving: scenery.json `trail.sections`); and each rider body's
 *    skeleton and pedalling, which the core poses a thrown rider on (core/trail-falls.mjs);
 *  - the bikes (TRAIL_BIKES): each frame paint (`frame-<n>`, the pool's place n % 3), the wheel, the
 *    cranks, the pedal, each helmet (`helmet-<n>`, n % 2) in the game's own geometry and its one
 *    finish (vertex colours over a palette picture, roughness and metalness the game's), and the
 *    contact shadow, the game's canvas drawn (game-trail-life.mjs drawRecording) on its plane, unlit
 *    and see-through without depth writes;
 *  - each rider's body (`cyclist-<n>.fcm` and `.skin`, n % 2 of the pool's place: TRAIL_BODY_FILES),
 *    the runner model with its own pictures and finishes, skinned, and the pedalling keys
 *    (TRAIL_PEDAL: game-trail-life.mjs cyclistRig `pedal`) the app poses it from (TrailRiders.swift,
 *    as tools/cyclist-pose.mjs does);
 *  - the two kite fliers' kites (TRAIL_KITES: view.js createKites, trailKites): each kite's own shape
 *    and colours in its finish (vertex colours, both sides, no glow) and a piece of a line (unlit,
 *    see-through, in the line's colour), listed as the Green's kites are (`kites.pieces`).
 * Where the bikes are, their turns, phases and rolls are the drive's (core/trail-life.mjs, trailBikes);
 * where the kites fly too (trailKitesPacked).
 */
export async function exportTrailLife(slice) {
  const sections = JSON.parse(readFileSync(new URL('scenery.json', SCENERY_DIR(slice.sliceId)), 'utf8')).trail?.sections;
  if (!sections) throw new Error('no heights for the Marina trail\'s paving: run node visionos/tools/capture-scenery.mjs');
  const files = new Map();
  const { prototypes, bikes } = await gameCyclists(6);
  // (each bike's parts in the order createBicycle adds them: the machine, which tips over with a
  // thrown rider, holding the frame, two wheels, the cranks and two pedals; the shadow, the body
  // and the helmet)
  const partsOf = (bike) => {
    const [machine, shadow, body, helmet] = bike.group.children, [frame, front, back, cranks, left, right] = machine?.children ?? [];
    if (machine?.isMesh || machine?.children.length !== 6 || !shadow.material?.isMeshBasicMaterial || body.isMesh || !helmet.isMesh || bike.group.children.length !== 4) throw new Error('bikes.js builds its bicycles another way now');
    if (machine.position.lengthSq() !== 0 || machine.rotation.z !== 0) throw new Error('a bicycle is drawn tipped over');
    if (front.geometry !== back.geometry || left.geometry !== right.geometry) throw new Error('bikes.js\'s wheels or pedals are no longer one shape');
    return { shadow, frame, wheels: [front, back], cranks, pedals: [left, right], helmet };
  };
  const first = partsOf(bikes[0]), finish = first.frame.material;
  if (!finish.isMeshStandardMaterial || !finish.vertexColors || finish.color.getHex() !== 0xffffff || finish.map) throw new Error('bikes.js finishes its bicycles another way now');
  const palette = palettePicture(TRAIL_PALETTE, 'bikes');
  // (the shadow's picture: the canvas bikes.js draws it on once, as the recording document took it down)
  const shadowMap = first.shadow.material, shadowCanvas = shadowMap.map?.image;
  if (!Array.isArray(shadowCanvas?.calls)) throw new Error('bikes.js no longer draws its contact shadow on a canvas');
  const shadowPicture = drawRecording(shadowCanvas);
  const images = [{ bytes: null, mime: 'image/png', name: 'bike-palette' }, { bytes: Buffer.from(encodePNG(shadowCanvas.width, shadowCanvas.height, 4, shadowPicture)), mime: 'image/png', name: 'bike-shadow' }];
  if (shadowMap.color.getHex() !== 0xffffff || !shadowMap.transparent || shadowMap.depthWrite !== false) throw new Error('bikes.js draws its contact shadow another way now');
  const materials = [
    plainMaterial('bike', [1, 1, 1], { baseTex: 0, filter: 'nearest', wrap: 'clamp', roughness: finish.roughness, metallic: finish.metalness }),
    plainMaterial('bike-shadow', [1, 1, 1], { baseTex: 1, unlit: true, alpha: 'blend', depthWrite: false, wrap: 'clamp' }),
  ];
  const nodes = [], meshes = {};
  const put = (name, geometry) => {
    const part = paletteWeld(geometry, palette, TRAIL_PALETTE);
    nodes.push({ name, parent: -1, matrix: [...FLAT], extras: null, parts: [{ material: 0, ...part }] });
    meshes[name] = { vertices: part.positions.length / 3, triangles: part.indices.length / 3 };
  };
  for (let n = 0; n < 3; n++) put(`frame-${n}`, partsOf(bikes[n]).frame.geometry);
  put('wheel', first.wheels[0].geometry);
  put('cranks', first.cranks.geometry);
  put('pedal', first.pedals[0].geometry);
  for (let n = 0; n < 2; n++) put(`helmet-${n}`, partsOf(bikes[n]).helmet.geometry);
  for (let n = 0; n < 6; n++) {
    const p = partsOf(bikes[n]);
    if (p.frame.geometry !== partsOf(bikes[n % 3]).frame.geometry || p.helmet.geometry !== partsOf(bikes[n % 2]).helmet.geometry) throw new Error('bikes.js no longer paints its frames by the place % 3 and its helmets % 2');
  }
  // (the shadow's plane laid where createBicycle lays it, in the bike's frame)
  first.shadow.updateMatrix();
  const plane = first.shadow.geometry.clone().applyMatrix4(first.shadow.matrix);
  const pos = plane.getAttribute('position'), nrm = plane.getAttribute('normal'), uv = plane.getAttribute('uv');
  nodes.push({ name: 'shadow', parent: -1, matrix: [...FLAT], extras: null, parts: [{ material: 1,
    positions: Array.from(pos.array, (v) => round(v, 6)), normals: Array.from(nrm.array, (v) => round(v, 6)), uvs: Array.from(uv.array, (v) => round(v, 6)), indices: Array.from(plane.index.array) }] });
  images[0].bytes = palette.png();
  files.set(TRAIL_BIKES, writeFCMesh({ materials, images, nodes, meta: { kind: 'trail-bikes', source: TRAIL_BIKES_SOURCE } }));
  // (the moving parts' places in the bike, and the pedals on their cranks: read off the game's bike
  // at two phases, then held to it at others)
  const bike = bikes[0], at = (o) => o.position.toArray();
  bike.pose(0, 0);
  const p0 = first.pedals[0].position.clone();
  bike.pose(Math.PI / 2, 0);
  const p1 = first.pedals[0].position.clone();
  const pedals = { pedalSide: -p0.x, crankY: p0.y, pedalZ: p1.z, crankRadius: p1.z - p0.z };
  for (let n = 0; n < 40; n++) {
    const phase = n * 0.913 - 7, roll = n * 1.7;
    bike.pose(phase, roll);
    const want = [-1, 1].map((side) => [side * pedals.pedalSide, pedals.crankY - side * pedals.crankRadius * Math.sin(phase), pedals.pedalZ + side * pedals.crankRadius * Math.cos(phase)]);
    const gap = Math.max(...first.pedals.flatMap((p, i) => p.position.toArray().map((v, k) => Math.abs(v - want[i][k]))));
    if (gap > 1e-12 || first.cranks.rotation.x !== phase || first.wheels.some((w) => w.rotation.x !== roll) || first.helmet.rotation.x !== 0) throw new Error('bikes.js turns its cranks, wheels or pedals another way now');
  }
  const parts = { wheels: first.wheels.map(at), cranks: at(first.cranks), pedals };
  // (the riders' bodies: their skins and pedalling)
  const bodies = [], pedal = [], rigs = [];
  for (const [n, file] of TRAIL_BODY_FILES.entries()) {
    const rig = await cyclistRig(prototypes[n]);
    const model = await readModel(file);
    const byName = new Map(model.materials.map((m, i) => [m.name, i]));
    const drawn = rig.parts.map((p) => {
      const material = byName.get(p.material);
      if (material === undefined) throw new Error(`${file}: no material ${p.material}`);
      const tangents = p.uvs && model.materials[material].normalTex != null ? computeTangents(p.positions, p.normals, p.uvs, p.indices) : null;
      return { ...p, materialIndex: material, tangents };
    });
    const name = `cyclist-${n}`;
    files.set(`${name}.fcm`, writeFCMesh({ images: model.images, materials: model.materials, meta: { kind: name, source: file },
      nodes: [{ name: 'cyclist', parent: -1, matrix: [...FLAT], extras: null, parts: drawn.map((p) => ({ material: p.materialIndex, positions: p.positions, normals: p.normals, uvs: p.uvs, ...(p.tangents ? { tangents: Array.from(p.tangents) } : {}), indices: p.indices })) }] }));
    files.set(`${name}.skin`, writeSkin({ node: 'cyclist', joints: rig.joints, parts: drawn.map((p) => ({ positions: p.positions, normals: p.normals, tangents: p.tangents, joints: p.joints, weights: p.weights })), meta: { kind: name, source: file } }));
    bodies.push({ file: `${name}.fcm`, skin: `${name}.skin`, source: file, joints: rig.joints.length, triangles: drawn.reduce((t, p) => t + p.indices.length / 3, 0) });
    pedal.push(rig.pedal);
    rigs.push(rig);
  }
  // (the core's record, with the bodies' skeletons and pedalling a thrown rider is posed on: core/trail-falls.mjs)
  const core = trailRecord(await gameTrail(), sections.rows, rigs);
  files.set(TRAIL_LIFE_CORE, Buffer.from(JSON.stringify(core) + '\n'));
  files.set(TRAIL_PEDAL, Buffer.from(JSON.stringify({ format: 'fog-city-trail-pedal', version: 1, source: TRAIL_BIKES_SOURCE, bodies: pedal }) + '\n'));
  // (the pedals' share of a turn, as the record's times count it, checked once against the game's: pedalTime)
  if (pedalTime(-Math.PI / 2) !== 0.75) throw new Error('the pedals\' phase is read another way');
  const kites = await exportTrailKites();
  files.set(TRAIL_KITES, kites.file);
  return {
    files,
    view: {
      kites: kites.view,
      core: TRAIL_LIFE_CORE, bikes: TRAIL_BIKES, pedal: TRAIL_PEDAL, node: 'cyclist', pool: TRAIL_POOL,
      sources: { trail: 'waterfront/marina-trail/view.js', bikes: TRAIL_BIKES_SOURCE },
      riders: 26, metres: round(core.length, 3), colours: palette.colours.size,
      frames: [0, 1, 2].map((n) => `frame-${n}`), helmets: [0, 1].map((n) => `helmet-${n}`), wheel: 'wheel', cranks: 'cranks', pedalNode: 'pedal', shadow: 'shadow',
      parts, bodies, meshes,
    },
  };
}

/**
 * The trail's kite fliers' kites as view.js createKites makes them (game-trail-life.mjs
 * gameTrailKites): each kite's wing (its four triangles in the flier's colour and the sand panels)
 * in its finish, and a piece of a line from 0 to 1 up y, as the Green's kites' lines are (the app
 * draws the game's one-pixel line a pixel wide from the eye).
 */
async function exportTrailKites() {
  // (the shapes stand anywhere: the fliers' ground is the drive's)
  const { drawn } = await gameTrailKites(() => 0);
  const wings = drawn.map(({ kite }) => kite.children);
  if (wings.some((c) => c.length !== 1 || !c[0].isMesh)) throw new Error('view.js builds its kites another way now');
  const cloth = wings[0][0].material, line = drawn[0].line.material;
  if (!cloth.isMeshStandardMaterial || !cloth.vertexColors || cloth.side !== DoubleSide || cloth.color.getHex() !== 0xffffff || cloth.map || cloth.emissive.getHex() !== 0
    || wings.some((c) => c[0].material.roughness !== cloth.roughness || c[0].material.metalness !== cloth.metalness)) throw new Error('view.js finishes its kites another way now');
  if (!line.isLineBasicMaterial || !line.transparent || drawn.some((d) => d.line.material.color.getHex() !== line.color.getHex() || d.line.material.opacity !== line.opacity
    || d.line.geometry.getAttribute('position').count !== TRAIL_KITE_POINTS)) throw new Error('view.js draws its kites\' lines another way now');
  const colour = [line.color.r, line.color.g, line.color.b].map((c) => round(c, 6));
  const materials = [
    plainMaterial('trail-kite-cloth', [1, 1, 1], { roughness: cloth.roughness, metallic: cloth.metalness, doubleSided: true }),
    plainMaterial('trail-kite-line', colour, { base: [...colour, line.opacity], unlit: true, alpha: 'blend' }),
  ];
  const nodes = [], kinds = {};
  const add = (kind, shape, material) => {
    const name = `trail-kite-piece:${kind}`;
    kinds[kind] = { node: name, material, vertices: shape.positions.length / 3, triangles: shape.indices.length / 3 };
    nodes.push({ name, parent: -1, matrix: [...FLAT], extras: null, parts: [{ material, positions: shape.positions, normals: shape.normals, colors: shape.colors, indices: shape.indices }] });
  };
  wings.forEach((c, i) => add(TRAIL_KITE_KINDS[i], weldShape(c[0].geometry), 0));
  add('line', weldShape(new CylinderGeometry(KITE_LINE_RADIUS, KITE_LINE_RADIUS, 1, 6, 1, true).translate(0, 0.5, 0), { colours: false }), 1);
  if (Object.keys(kinds).join() !== TRAIL_KITE_KINDS.join()) throw new Error('the trail\'s kites have other kinds than the core packs');
  return {
    file: writeFCMesh({ materials, nodes, meta: { kind: 'trail-kites', source: TRAIL_VIEW_FILE } }),
    view: {
      file: TRAIL_KITES, source: `${TRAIL_VIEW_FILE} createKites`,
      pieces: { source: TRAIL_VIEW_FILE, kinds: TRAIL_KITE_KINDS, part: TRAIL_KITE_PART, firstMaterial: 0, tints: {}, nodes: kinds },
    },
  };
}

/** The palette picture's side, in texels: one texel for each of the boats' colours. */
const BOAT_PALETTE = 8;

/**
 * The Bay's boats as the game builds them (tools/game-boats.mjs: boats.js createBoats run in
 * Node): one node a mesh of its view, `ferry` (also the catamaran at the Ferry Building's float),
 * `ship`, `sail` (the sloop's hull and rig), `sails-port` and `sails-starboard` (its sails on
 * either tack; the view shows one) and `motor`, each in its view's finish: the ferry's own (drawn
 * from both sides), the hulls' and the sails'. RealityKit has no vertex colours: each colour is a
 * texel of one small palette picture, read unfiltered.
 */
export function exportBoats() {
  const game = gameBoats();
  const palette = palettePicture(BOAT_PALETTE, 'boats');
  const images = [{ bytes: null, mime: 'image/png', name: 'boat-palette' }];
  const materials = [], finishes = new Map();
  const nodes = [], view = {};
  for (const { name, geometry, finish } of game.meshes) {
    // (the view's material's own colour multiplies the vertices': white in each)
    if (finish.colour !== 'ffffff') throw new Error(`boats.js tints its ${name} now`);
    const key = JSON.stringify([finish.roughness, finish.metalness, finish.doubleSided]);
    if (!finishes.has(key)) {
      finishes.set(key, materials.length);
      materials.push(plainMaterial(`boat-${finish.name}`, [1, 1, 1], { baseTex: 0, filter: 'nearest', wrap: 'clamp', roughness: finish.roughness, metallic: finish.metalness, doubleSided: finish.doubleSided }));
    }
    const part = paletteWeld(geometry, palette, BOAT_PALETTE);
    nodes.push({ name, parent: -1, matrix: [...FLAT], extras: null, parts: [{ material: finishes.get(key), ...part }] });
    view[name] = { vertices: part.positions.length / 3, triangles: part.indices.length / 3, roughness: finish.roughness, metalness: finish.metalness, doubleSided: finish.doubleSided };
  }
  images[0].bytes = palette.png();
  return {
    file: writeFCMesh({ materials, images, nodes, meta: { kind: 'boats' } }),
    view: {
      file: 'boats.fcm', source: `${BOATS_FILE} (waterfront/ferries/model.js, waterfront/harbor/models.js)`, colours: palette.colours.size,
      // (the rows' kinds, which node draws each, and the lane the float's catamaran has)
      kinds: Object.fromEntries(Object.entries(BOAT_KINDS).map(([k, v]) => [v, k])), docked: DOCKED_LANE, sails: { port: 'sails-port', starboard: 'sails-starboard' },
      meshes: view,
    },
  };
}

/** The palette picture's side, in texels: one texel for each of the air taxis' colours. */
const AIR_TAXI_PALETTE = 8;

/**
 * The electric air taxis as the game builds them (tools/game-air-taxis.mjs: model.js buildFleet,
 * the full fleet, run in Node): nodes `far-0`, `far-1`, `near-0` and `near-1` (the bodies in
 * each livery, in the fleet's paint), `lamps` (the navigation lamps, unlit as the game's are) and
 * `prop`, one of the six propeller discs centred on its motor, in the fleet's own turning picture,
 * unlit, see-through and seen from both sides; `propCentres` says where the six stand on the
 * aircraft. The game turns the one picture they share; the app turns each disc about its centre,
 * which shows the same (the picture is round). Colours in a palette picture as the boats'.
 */
export function exportAirTaxis() {
  const { batches } = gameAirTaxis();
  const mesh = (name) => batches.find((b) => b.name === name).mesh;
  const paint = mesh('near-0').material;
  for (const name of ['far-0', 'far-1', 'near-1']) if (mesh(name).material !== paint) throw new Error(`model.js paints its ${name} apart now`);
  const palette = palettePicture(AIR_TAXI_PALETTE, 'air taxis');
  const images = [{ bytes: null, mime: 'image/png', name: 'air-taxi-palette' }, { bytes: null, mime: 'image/png', name: 'air-taxi-propeller' }];
  const materials = [
    plainMaterial('air-taxi-paint', [1, 1, 1], { baseTex: 0, filter: 'nearest', wrap: 'clamp', roughness: paint.roughness, metallic: paint.metalness }),
    plainMaterial('air-taxi-lamps', [1, 1, 1], { baseTex: 0, filter: 'nearest', wrap: 'clamp', unlit: true }),
    plainMaterial('air-taxi-propeller', [1, 1, 1], { baseTex: 1, wrap: 'clamp', unlit: true, alpha: 'blend', depthWrite: false, doubleSided: true }),
  ];
  const nodes = [], meshes = {};
  for (const name of ['far-0', 'far-1', 'near-0', 'near-1', 'lamps']) {
    const part = paletteWeld(mesh(name).geometry, palette, AIR_TAXI_PALETTE);
    nodes.push({ name, parent: -1, matrix: [...FLAT], extras: null, parts: [{ material: name === 'lamps' ? 1 : 0, ...part }] });
    meshes[name] = { vertices: part.positions.length / 3, triangles: part.indices.length / 3 };
  }
  // (the discs: model.js lays one square a motor, each side of the aircraft, all alike)
  const props = mesh('props'), pos = props.geometry.attributes.position, uv = props.geometry.attributes.uv;
  if (pos.count % 6 !== 0) throw new Error('model.js\'s propeller discs are not squares of two triangles now');
  const propCentres = [], corners = new Map();
  let disc = null;
  for (let q = 0; q < pos.count / 6; q++) {
    const xs = [], ys = [], zs = [];
    for (let i = q * 6; i < q * 6 + 6; i++) { xs.push(pos.getX(i)); ys.push(pos.getY(i)); zs.push(pos.getZ(i)); }
    const centre = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2, zs[0]];
    if (zs.some((z) => z !== zs[0])) throw new Error('a propeller disc is not square to the motor now');
    propCentres.push(centre.map((v) => round(v, 6)));
    const own = [];
    for (let i = q * 6; i < q * 6 + 6; i++) own.push([round(pos.getX(i) - centre[0], 6), round(pos.getY(i) - centre[1], 6), uv.getX(i), uv.getY(i)]);
    if (disc && JSON.stringify(own) !== JSON.stringify(disc)) throw new Error('model.js\'s propeller discs are not all alike now');
    disc = own;
  }
  const positions = [], normals = [], uvs = [], indices = [];
  for (const [x, y, u, v] of disc) {
    const key = `${x},${y},${u},${v}`;
    if (!corners.has(key)) {
      corners.set(key, positions.length / 3);
      positions.push(x, y, 0);
      normals.push(0, 0, 1);
      uvs.push(u, v);
    }
    indices.push(corners.get(key));
  }
  nodes.push({ name: 'prop', parent: -1, matrix: [...FLAT], extras: null, parts: [{ material: 2, positions, normals, uvs, indices }] });
  meshes.prop = { vertices: positions.length / 3, triangles: indices.length / 3 };
  // (the picture as three samples it: its first row at the bottom, v = 0; a PNG's first row is its top)
  const map = props.material.map, n = map.image.width, data = map.image.data;
  if (map.image.height !== n || map.flipY || data.length !== n * n * 4) throw new Error('model.js\'s propeller picture is not square RGBA now');
  const rows = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) rows.set(data.subarray((n - 1 - y) * n * 4, (n - y) * n * 4), y * n * 4);
  images[0].bytes = palette.png();
  images[1].bytes = encodePNG(n, n, 4, rows);
  return {
    file: writeFCMesh({ materials, images, nodes, meta: { kind: 'air-taxis' } }),
    view: {
      file: 'air-taxis.fcm', source: `${AIR_TAXIS_MODEL_FILE} buildFleet (${AIR_TAXIS_FILE})`, colours: palette.colours.size,
      // (the body each row's `near` and `livery` pick: [far, near] by livery)
      bodies: [['far-0', 'near-0'], ['far-1', 'near-1']], lamps: 'lamps', prop: 'prop', propCentres,
      paint: { roughness: paint.roughness, metalness: paint.metalness },
      meshes,
    },
  };
}

/** The palette picture's side, in texels: one texel for each of the public art's colours. */
const ART_PALETTE = 16;

/**
 * The public art beside the course as the game makes it (tools/game-public-art.mjs: main.js's
 * createPublicArt on the whole city, the gallery's works on main.js's sculpture ground), one node
 * a mesh of the game's, in its own place: the Promenade Ribbon's paving and glass as index.js
 * drapes them on the drawn ground (`ribbon-paving`, `ribbon-glass`, in the city's metres);
 * Coralee's and Got Framed's near and far models (index.js's own mesh names) and the near and far
 * models of each loop gallery work the slice names (`<id>-near`, `<id>-far`), each about its
 * piece's origin. `items` says, in the order the core lists their levels, where each piece stands
 * (its group's place and turn about +y) and which nodes its near and far models are. Each mesh in
 * its own material's colour, roughness, metal and sides, read from the game's; RealityKit has no
 * vertex colours: a vertex-coloured mesh's colours are texels of one small palette picture, read
 * unfiltered. Not carried: the shaders index.js and coralee-finish.js add to the ribbon's paving
 * and Coralee's metal and glass (wear, hammered panels, the enamel's lozenges). In the drive's
 * weather the frame's light and the ribbon's glass give no light, as the game's.
 */
export async function exportPublicArt(slice) {
  const record = slice.publicArt;
  const read = (file) => readFileSync(new URL(`public/tiles/sf/${file}`, root));
  const loaded = await loadWorld(async (url) => new Response(read(url.split('/').at(-1))));
  const { art } = await gamePublicArt(loaded);
  // (main.js applyWeather: `publicArt.setWeather(lamps)`)
  art.setWeather(WEATHER_CHOICES[DRIVE_WEATHER].lamps);
  const group = art.group, loopRoot = group.children.find((o) => o.name === 'city public art');
  const loop = new Map();
  for (const w of record.loop) {
    // (loop-gallery.js update: a work gets its near model within reach, its far one further out)
    const shown = { near: null, far: null };
    for (const [level, dx] of [['near', 0], ['far', 200]]) {
      art.update({ x: w.x + dx, z: w.z }, 0);
      const mesh = loopRoot.children.find((o) => o.name === 'public-art:' + w.id);
      if (!mesh?.visible) throw new Error(`loop-gallery.js does not show ${w.id} from ${dx} m now`);
      shown[level] = { geometry: mesh.geometry, material: mesh.material, mesh };
    }
    loop.set(w.id, shown);
  }
  const palette = palettePicture(ART_PALETTE, 'public art');
  const images = [{ bytes: null, mime: 'image/png', name: 'public-art-palette' }];
  const materials = [], looks = new Map(), nodes = [], meshes = {};
  const look = (m, coloured) => {
    if (m.emissiveIntensity && m.emissive.getHex()) throw new Error(`the art's ${m.name} glows in the drive's weather now`);
    if (coloured !== Boolean(m.vertexColors)) throw new Error(`the art's ${m.name} reads its vertex colours ${m.vertexColors ? '' : 'not '}now`);
    if (m.map || m.transparent) throw new Error(`the art's ${m.name} has a picture or is see-through now`);
    if (!looks.has(m.name)) {
      looks.set(m.name, materials.length);
      materials.push(plainMaterial(m.name, coloured ? [1, 1, 1] : [m.color.r, m.color.g, m.color.b].map((c) => round(c, 5)), {
        ...(coloured ? { baseTex: 0, filter: 'nearest', wrap: 'clamp' } : {}), roughness: m.roughness, metallic: m.metalness, doubleSided: m.side === DoubleSide }));
      if (coloured && m.color.getHexString() !== 'ffffff') throw new Error(`the art tints its ${m.name} now`);
    }
    return looks.get(m.name);
  };
  const add = (name, geometry, material) => {
    const coloured = Boolean(material.vertexColors);
    const part = coloured ? paletteWeld(geometry, palette, ART_PALETTE) : geometryPart(geometry, null);
    nodes.push({ name, parent: -1, matrix: [...FLAT], extras: null, parts: [{ ...part, material: look(material, coloured) }] });
    meshes[name] = { vertices: part.positions.length / 3, triangles: part.indices.length / 3 };
    return name;
  };
  const items = [];
  const piece = (id) => {
    const node = group.children.find((o) => o.name === 'public-art:' + id);
    if (!node) throw new Error(`index.js makes no ${id} now`);
    return node;
  };
  // the ribbon: its two meshes, in the city's metres
  const ribbon = piece(record.ribbon);
  if (!ribbon.matrixWorld.equals(new Matrix4())) throw new Error('index.js moves the ribbon now');
  items.push({ id: record.ribbon, position: [0, 0, 0], yaw: 0, near: ribbon.children.map((m) => add(m.name, m.geometry, m.material)), far: [] });
  // the sculptures: their near and far groups' meshes about the group's origin
  for (const { id } of record.anchors) {
    const node = piece(id), [near, far] = node.children;
    if (near.name !== 'near' || far.name !== 'far') throw new Error(`index.js's ${id} has no near and far models now`);
    if (node.rotation.x || node.rotation.z || !node.scale.equals({ x: 1, y: 1, z: 1 }) || !near.matrix.equals(new Matrix4()) || !far.matrix.equals(new Matrix4())) throw new Error(`index.js places ${id} otherwise now`);
    items.push({
      id, position: node.position.toArray().map((v) => round(v, 6)), yaw: node.rotation.y,
      near: near.children.map((m) => add(m.name, m.geometry, m.material)), far: far.children.map((m) => add(m.name, m.geometry, m.material)),
    });
  }
  // the gallery's works the drive sees: the mesh its update made, near and far
  for (const w of record.loop) {
    const { near, far } = loop.get(w.id), mesh = near.mesh;
    if (mesh.rotation.x || mesh.rotation.z || !mesh.scale.equals({ x: 1, y: 1, z: 1 })) throw new Error(`loop-gallery.js places ${w.id} otherwise now`);
    if (near.material !== far.material) throw new Error(`loop-gallery.js paints ${w.id}'s far model apart now`);
    items.push({
      id: w.id, position: mesh.position.toArray().map((v) => round(v, 6)), yaw: mesh.rotation.y,
      near: [add(`${w.id}-near`, near.geometry, near.material)], far: [add(`${w.id}-far`, far.geometry, far.material)],
    });
  }
  images[0].bytes = palette.png();
  return {
    file: writeFCMesh({ materials, images, nodes, meta: { kind: 'public-art' } }),
    view: { file: 'public-art.fcm', source: `${PUBLIC_ART_FILE} (waterfront/public-art/models.js, ${LOOP_GALLERY_FILE})`, colours: palette.colours.size, items, meshes },
  };
}

/**
 * How index.js finishes the streetcar's parts (its materials, mirrored under a drift guard): the
 * vertex-coloured paint (body and door leaves), metal and cabin in their roughness and metal, the
 * glass one tint, clear and lightly reflecting, drawn from both sides, and the lights unlit.
 * (The glass's and the cabin's glow are 0 in clear weather, the drive's.)
 */
export const STREETCAR_FINISH = Object.freeze({
  paint: { roughness: 0.38, metalness: 0.08 },
  metal: { roughness: 0.55, metalness: 0.55 },
  cabin: { roughness: 0.78, metalness: 0.04 },
  glass: { color: '#4d6168', roughness: 0.06, metalness: 0.25, opacity: 0.3 },
});
/** The palette picture's side, in texels: one texel for each of the streetcar's colours. */
const STREETCAR_PALETTE = 16;

/**
 * The Fisherman's Wharf loop's cars (waterfront/wharf-streetcar/index.js, since Dec 30): the same
 * model.js car and sign quad as the Embarcadero's, drawn with no cabin and in materials of their own,
 * taken here off the meshes its build() makes (index.js built as main.js builds it and viewed from
 * the loop): its paint, metal and lamps must be the Embarcadero's finishes, and its glass, with no
 * seats behind it, is darker (`opacity`), which the app sets on the body's glass part (`glassPart`).
 * Its sign is model.js's canvas for 'Fisherman’s Wharf' (capture-streetcar-signs.mjs `wharf`).
 */
export function wharfStreetcarLook() {
  const scene = new ThreeScene();
  const wharf = createWharfStreetcars(scene, { ground: () => 0, quality: 'high' });
  wharf.view({ position: { x: (WHARF_VIEW_AT[0]), z: WHARF_VIEW_AT[1] } });
  const group = scene.getObjectByName('Wharf F-line streetcars');
  const cars = group?.children.filter((m) => m.isInstancedMesh) ?? [];
  // (index.js build: body, glass, metal, lights, doors, then the signs)
  if (cars.length !== 6) throw new Error(`wharf-streetcar/index.js no longer builds its cars as it did (${cars.length} instanced meshes)`);
  const [body, glass, metal, lights, doors] = cars, F = STREETCAR_FINISH;
  const same = (m, f) => Math.abs(m.roughness - f.roughness) < 1e-9 && Math.abs(m.metalness - f.metalness) < 1e-9;
  if (!same(body.material, F.paint) || doors.material !== body.material || !same(metal.material, F.metal) || !lights.material.isMeshBasicMaterial) throw new Error('the Wharf loop\'s cars are no longer finished as the Embarcadero\'s: export their own');
  const g = glass.material;
  if (!same(g, F.glass) || g.color.getHexString() !== new Color(F.glass.color).getHexString() || g.depthWrite !== false || !g.transparent) throw new Error('the Wharf loop\'s glass changed: export it');
  return { source: 'waterfront/wharf-streetcar/index.js', cabin: false, glassPart: 1, glassOpacity: round(g.opacity, 4), sign: 'wharf' };
}
/** Where wharfStreetcarLook views the loop from (on Jefferson St), so that index.js builds its meshes. */
const WHARF_VIEW_AT = [-1800, -1420];

/**
 * The F line's streetcar as the game builds it (waterfront/streetcar/model.js buildCarParts, run
 * here as it stands: a procedural PCC car, every face coloured by its vertices) with its cabin's
 * furnishings (cabin/furnish.js buildCabin) and its destination signs (the game's canvases, as
 * capture-streetcar-signs.mjs took them): nodes `body` (paint, glass, metal, lights), `cabin`,
 * `door` (one folding leaf, hinged at its origin; the app places eight on each car as index.js
 * does) and `sign-<leg>` (model.js's sign quad for each leg's destination). RealityKit has no
 * vertex colours: each colour is a texel of one small palette picture, read unfiltered.
 */
function exportStreetcar() {
  const signs = readStreetcarSigns();
  if (!signs) throw new Error('no streetcar signs: run node visionos/tools/capture-streetcar-signs.mjs');
  const parts = buildCarParts(), cabin = buildCabin();
  const colours = new Map();
  const texel = (r, g, b) => {
    const seen = new Color(...[r, g, b].map((c) => Math.min(1, Math.max(0, c)))).convertLinearToSRGB();
    const key = [seen.r, seen.g, seen.b].map((c) => Math.round(c * 255)).join(',');
    if (!colours.has(key)) colours.set(key, colours.size);
    if (colours.size > STREETCAR_PALETTE * STREETCAR_PALETTE) throw new Error('streetcar palette full');
    return colours.get(key);
  };
  const images = [{ bytes: null, mime: 'image/png', name: 'streetcar-palette' }];
  /** A model.js Mesh (flat arrays of positions, normals and linear colours, three a vertex) as a part on the palette. */
  const palettePart = (mesh, material) => {
    const positions = [], normals = [], uvs = [];
    for (let i = 0; i < mesh.p.length / 3; i++) {
      positions.push(round(mesh.p[3 * i], 5), round(mesh.p[3 * i + 1], 5), round(mesh.p[3 * i + 2], 5));
      normals.push(round(mesh.n[3 * i], 5), round(mesh.n[3 * i + 1], 5), round(mesh.n[3 * i + 2], 5));
      const t = texel(mesh.c[3 * i], mesh.c[3 * i + 1], mesh.c[3 * i + 2]);
      uvs.push(round(((t % STREETCAR_PALETTE) + 0.5) / STREETCAR_PALETTE, 6), round(1 - (Math.floor(t / STREETCAR_PALETTE) + 0.5) / STREETCAR_PALETTE, 6));
    }
    return { material, positions, normals, uvs, indices: Array.from({ length: positions.length / 3 }, (_, i) => i) };
  };
  const palette = (name, finish, extra = {}) => plainMaterial(name, [1, 1, 1], { baseTex: 0, filter: 'nearest', wrap: 'clamp', roughness: finish.roughness, metallic: finish.metalness, ...extra });
  const F = STREETCAR_FINISH;
  const materials = [
    palette('streetcar-paint', F.paint), palette('streetcar-metal', F.metal), palette('streetcar-cabin', F.cabin),
    plainMaterial('streetcar-lights', [1, 1, 1], { baseTex: 0, filter: 'nearest', wrap: 'clamp', unlit: true }),
    // (without depth writes, as index.js draws it: the near and far panes both tint what is behind them)
    { ...plainMaterial('streetcar-glass', linear(F.glass.color), { roughness: F.glass.roughness, metallic: F.glass.metalness, alpha: 'blend', doubleSided: true, depthWrite: false }), base: [...linear(F.glass.color), F.glass.opacity] },
  ];
  const [paint, metal, furnish, lights, glass] = materials.keys();
  // (the glass's own colours are not drawn: index.js's glass material takes no vertex colours)
  const glassPart = (mesh) => { const q = palettePart(mesh, glass); delete q.uvs; q.uvs = null; return q; };
  const flat = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const nodes = [
    { name: 'body', parent: -1, matrix: flat, extras: null, parts: [palettePart(parts.paint, paint), glassPart(parts.glass), palettePart(parts.metal, metal), palettePart(parts.lights, lights)] },
    { name: 'cabin', parent: -1, matrix: flat, extras: null, parts: [palettePart(cabin, furnish)] },
    { name: 'door', parent: -1, matrix: flat, extras: null, parts: [palettePart(parts.door, paint)] },
  ];
  // (index.js: a PlaneGeometry of signSize for each leg, its own picture, unlit)
  for (const leg of signs.record.legs) {
    const image = images.push({ bytes: signs.files.get(`sign-${leg.id}.png`), mime: 'image/png', name: `streetcar-sign-${leg.id}` }) - 1;
    const m = materials.push(plainMaterial(`streetcar-sign-${leg.id}`, [1, 1, 1], { baseTex: image, unlit: true, wrap: 'clamp' })) - 1;
    nodes.push({ name: `sign-${leg.id}`, parent: -1, matrix: flat, extras: null, parts: [geometryPart(new PlaneGeometry(...parts.signSize), m)] });
  }
  const rgb = new Uint8Array(STREETCAR_PALETTE * STREETCAR_PALETTE * 3);
  for (const [key, i] of colours) rgb.set(key.split(',').map(Number), i * 3);
  images[0].bytes = encodePNG(STREETCAR_PALETTE, STREETCAR_PALETTE, 3, rgb);
  const triangles = (node) => node.parts.reduce((t, q) => t + q.indices.length / 3, 0);
  return {
    file: writeFCMesh({ materials, images, nodes, meta: { kind: 'streetcar' } }),
    view: {
      file: 'streetcar.fcm', source: 'waterfront/streetcar/model.js', cabinSource: 'waterfront/streetcar/cabin/furnish.js', signs: 'waterfront/streetcar/model.js signTexture',
      halfWidth: STREETCAR_HW,
      doors: STREETCAR_DOORS.map(([z0, z1, side]) => [round(z0, 5), round(z1, 5), side]),
      sign: { y: parts.signY, z: round(parts.signZ, 5), size: parts.signSize, nodes: Object.fromEntries(signs.record.legs.map((l) => [l.id, `sign-${l.id}`])) },
      colours: colours.size,
      triangles: Object.fromEntries(nodes.map((n) => [n.name, triangles(n)])),
      // (the Wharf loop's two cars: this model without its cabin, their glass darker, the `wharf` sign)
      wharf: wharfStreetcarLook(),
    },
  };
}

/** The cable cars' palette picture's side, in texels: one texel for each colour of the track, the tables, the cars and the people. */
const CABLE_PALETTE = 16;
/** The side of the squares the cable car track is cut into (m), so the app draws only the pieces in sight. */
export const CABLE_TRACK_CELL = 250;

/**
 * The Powell–Hyde cable car line as the game draws it: `createCablecars` (waterfront/cable-car/
 * index.js) made as main.js makes it on the whole city (main.js's ground, the Hyde pier's site, high
 * quality) and its meshes taken as they are built, in the game's own finishes (each mesh's material
 * read off it, in the drive's weather): the track and slot, flush in the street over the line's 6.8
 * km (`track-<i>_<j>`: its triangles cut into CABLE_TRACK_CELL squares by their middles), the two
 * turntables' decks (`table-<id>`, in the deck's frame; the core turns them), the near car's paint,
 * metal and glass (`car`), its route boards (`boards-outbound`, `boards-inbound`: model.js's board
 * geometry with the picture of its leg, taken from the game's canvas by capture-cable-boards.mjs),
 * the far car (`car-far`), and the standing and seated figures (`person-stand`, `person-sit`: their
 * clothes and skin, which the app tints for each person as index.js tints each instance). The
 * vertex colours are texels of one palette. The line must be the one the slice carries.
 */
export async function exportCableCars(slice) {
  if (!slice.cableCars) return null;
  const boards = readCableBoards();
  if (!boards) throw new Error('no cable car boards: run node visionos/tools/capture-cable-boards.mjs');
  const read = (file) => readFileSync(new URL(`public/tiles/sf/${file}`, root));
  const loaded = await loadWorld(async (url) => new Response(read(url.split('/').at(-1))));
  const ground = (x, z) => roadGround(loaded.world, x, z);
  const scene3 = new ThreeScene();
  const game = createCablecars(scene3, { roads: loaded.roads, ground, site: turnaroundSite, quality: 'high' });
  // (main.js applyWeather: `cablecars.setWeather(lamps)`)
  game.setWeather(WEATHER_CHOICES[DRIVE_WEATHER].lamps);
  // (index.js's api: `route: () => route`, the built line, read only)
  const built = game.route();
  const line = restoreCableLine(slice.cableCars), path = built.path;
  if (line.route.path.count !== path.count || line.route.length !== built.length || line.route.path.xs.some((v, i) => v !== path.xs[i]) || line.route.path.ys.some((v, i) => v !== path.ys[i])) {
    throw new Error('the slice\'s cable car line is not the game\'s: run node visionos/tools/export-slice.mjs');
  }
  // (index.js's group: the track, the two tables, the near car's paint, metal and glass, the
  // outbound and inbound boards, the far car, then the standing clothes and skin and the seated
  // clothes and skin)
  const kids = scene3.children[0].children;
  const [band, ...rest] = kids;
  // (since Dec 2026 the game draws its track at the high quality as one flat band its shader paints
  // the rails, slot and bays on, track.mjs trackBand; not carried yet: the track here is the strips the
  // game keeps for a phone, from its own low-quality line)
  const lowScene = new ThreeScene();
  createCablecars(lowScene, { roads: loaded.roads, ground, site: turnaroundSite, quality: 'low' });
  const track = lowScene.children[0].children[0];
  if (band.name !== 'cable-car-track' || band.material.name !== 'cable-car-band' || !band.geometry.getAttribute('across')) throw new Error('cable-car/index.js no longer draws its track as track.mjs\'s band');
  const tables = rest.slice(0, built.tables.length);
  const [paint, metal, glass, boardsOut, boardsIn, far, standClothes, standSkin, sitClothes, sitSkin] = rest.slice(tables.length);
  if (track.name !== 'cable-car-track' || !track.material.vertexColors || tables.some((t, i) => t.name !== `turntable ${built.tables[i].name}`)
    || ![paint, metal, glass, boardsOut, boardsIn, far, standClothes, standSkin, sitClothes, sitSkin].every((m) => m instanceof InstancedMesh)
    || boardsOut.material === boardsIn.material || standClothes.geometry === sitClothes.geometry) {
    throw new Error('cable-car/index.js no longer builds its group as export-scene.mjs reads it');
  }
  const colours = new Map();
  const texel = (r, g, b) => {
    const seen = new Color(...[r, g, b].map((c) => Math.min(1, Math.max(0, c)))).convertLinearToSRGB();
    const key = [seen.r, seen.g, seen.b].map((c) => Math.round(c * 255)).join(',');
    if (!colours.has(key)) colours.set(key, colours.size);
    if (colours.size > CABLE_PALETTE * CABLE_PALETTE) throw new Error('cable car palette full');
    return colours.get(key);
  };
  const images = [{ bytes: null, mime: 'image/png', name: 'cable-car-palette' }];
  /** A Builder geometry (positions, normals and linear colours, three a triangle) as a part on the palette, `keep(triangle)` choosing its triangles. */
  const palettePart = (geo, material, keep = null) => {
    const pos = geo.attributes.position, nrm = geo.attributes.normal, col = geo.attributes.color;
    const positions = [], normals = [], uvs = [];
    for (let tri = 0; tri < pos.count / 3; tri++) {
      if (keep && !keep(tri)) continue;
      for (let i = tri * 3; i < tri * 3 + 3; i++) {
        positions.push(round(pos.getX(i), 5), round(pos.getY(i), 5), round(pos.getZ(i), 5));
        normals.push(round(nrm.getX(i), 5), round(nrm.getY(i), 5), round(nrm.getZ(i), 5));
        const t = texel(col.getX(i), col.getY(i), col.getZ(i));
        uvs.push(round(((t % CABLE_PALETTE) + 0.5) / CABLE_PALETTE, 6), round(1 - (Math.floor(t / CABLE_PALETTE) + 0.5) / CABLE_PALETTE, 6));
      }
    }
    return { material, positions, normals, uvs, indices: Array.from({ length: positions.length / 3 }, (_, i) => i) };
  };
  /** The game's MeshStandardMaterial as an FCMesh material on the palette (its roughness, metal and glow). */
  const finish = (name, m, extra = {}) => plainMaterial(name, [1, 1, 1], {
    baseTex: 0, filter: 'nearest', wrap: 'clamp', roughness: m.roughness, metallic: m.metalness,
    emissive: [m.emissive.r, m.emissive.g, m.emissive.b].map((c) => round(c * m.emissiveIntensity, 5)), ...extra,
  });
  const materials = [
    finish('cable-track', track.material), finish('cable-table', tables[0].material),
    finish('cable-paint', paint.material), finish('cable-metal', metal.material), finish('cable-glass', glass.material),
    finish('cable-far', far.material),
    // (index.js: one figure material, tinted for each instance; two here, so that the app tints the clothes and the skin apart)
    finish('cable-person-clothes', standClothes.material), finish('cable-person-skin', standSkin.material),
  ];
  const [mTrack, mTable, mPaint, mMetal, mGlass, mFar, mClothes, mSkin] = materials.keys();
  const flat = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const nodes = [];
  // The track, cut into squares by each triangle's middle.
  const cells = new Map(), tp = track.geometry.attributes.position;
  for (let tri = 0; tri < tp.count / 3; tri++) {
    let x = 0, z = 0;
    for (let i = tri * 3; i < tri * 3 + 3; i++) { x += tp.getX(i) / 3; z += tp.getZ(i) / 3; }
    const key = `${Math.floor(x / CABLE_TRACK_CELL)}_${Math.floor(z / CABLE_TRACK_CELL)}`;
    if (!cells.has(key)) cells.set(key, new Set());
    cells.get(key).add(tri);
  }
  const trackNodes = [...cells.keys()].sort().map((key) => {
    const name = `track-${key}`, keep = cells.get(key);
    nodes.push({ name, parent: -1, matrix: flat, extras: null, parts: [palettePart(track.geometry, mTrack, (tri) => keep.has(tri))] });
    return name;
  });
  // The decks, in their own frames (index.js: the mesh at the table's centre, its deck height).
  const tableView = tables.map((mesh, i) => {
    const t = built.tables[i], name = `table-${t.id}`;
    nodes.push({ name, parent: -1, matrix: flat, extras: null, parts: [palettePart(mesh.geometry, mTable)] });
    return { id: t.id, node: name, x: mesh.position.x, y: mesh.position.y, z: mesh.position.z };
  });
  nodes.push({ name: 'car', parent: -1, matrix: flat, extras: null, parts: [palettePart(paint.geometry, mPaint), palettePart(metal.geometry, mMetal), palettePart(glass.geometry, mGlass)] });
  // The boards: model.js's quads with their rows of the picture (a canvas texture: its uv origin bottom left, as FCMesh's)
  const boardNodes = {};
  for (const [id, mesh] of [['outbound', boardsOut], ['inbound', boardsIn]]) {
    const bytes = boards.files.get(`board-${id}.png`);
    if (!bytes) throw new Error(`no cable car board ${id}: run node visionos/tools/capture-cable-boards.mjs`);
    const image = images.push({ bytes, mime: 'image/png', name: `cable-board-${id}` }) - 1, m = mesh.material;
    const material = materials.push(plainMaterial(`cable-board-${id}`, [1, 1, 1], {
      baseTex: image, wrap: 'clamp', roughness: m.roughness, metallic: m.metalness, doubleSided: m.side === DoubleSide,
      anisotropy: boards.record.texture[id].anisotropy,
      // (index.js: the board glows with its own picture, `emissiveMap = map`, at the weather's intensity)
      ...(m.emissiveIntensity > 0 ? { emissive: [m.emissive.r, m.emissive.g, m.emissive.b].map((c) => round(c * m.emissiveIntensity, 5)), emissiveTex: image } : {}),
    })) - 1;
    boardNodes[id] = `boards-${id}`;
    nodes.push({ name: `boards-${id}`, parent: -1, matrix: flat, extras: null, parts: [geometryPart(mesh.geometry, material)] });
  }
  nodes.push({ name: 'car-far', parent: -1, matrix: flat, extras: null, parts: [palettePart(far.geometry, mFar)] });
  nodes.push({ name: 'person-stand', parent: -1, matrix: flat, extras: null, parts: [palettePart(standClothes.geometry, mClothes), palettePart(standSkin.geometry, mSkin)] });
  nodes.push({ name: 'person-sit', parent: -1, matrix: flat, extras: null, parts: [palettePart(sitClothes.geometry, mClothes), palettePart(sitSkin.geometry, mSkin)] });
  const rgb = new Uint8Array(CABLE_PALETTE * CABLE_PALETTE * 3);
  for (const [key, i] of colours) rgb.set(key.split(',').map(Number), i * 3);
  images[0].bytes = encodePNG(CABLE_PALETTE, CABLE_PALETTE, 3, rgb);
  const triangles = (node) => node.parts.reduce((t, q) => t + q.indices.length / 3, 0);
  const count = Object.fromEntries(nodes.filter((n) => !n.name.startsWith('track-')).map((n) => [n.name, triangles(n)]));
  count.track = nodes.filter((n) => n.name.startsWith('track-')).reduce((t, n) => t + triangles(n), 0);
  return {
    file: writeFCMesh({ materials, images, nodes, meta: { kind: 'cable-car' } }),
    view: {
      file: 'cable-car.fcm', source: 'waterfront/cable-car/index.js createCablecars', boards: 'waterfront/cable-car/model.js boardTexture',
      track: { cell: CABLE_TRACK_CELL, nodes: trackNodes },
      tables: tableView,
      nodes: { near: 'car', far: 'car-far', boards: boardNodes, stand: 'person-stand', sit: 'person-sit' },
      // (model.js: the figures' clothes, then UNIFORM, and their skin, in linear light as index.js's instance colours)
      colours: { clothes: [...CABLE_CLOTHES, CABLE_UNIFORM].map(linear), skin: CABLE_SKIN.map(linear) },
      palette: colours.size,
      triangles: count,
    },
  };
}

/**
 * A body as the game seats it (game-occupants.mjs: `b.file` and its drawn `skins`, in the car body's
 * frame) as one FCMesh node `node`: the GLB's own materials and pictures, the seated shape the
 * game's, drawn from both sides and the hair cut at HAIR_ALPHA_CUT as the game's compacted crowd
 * avatar draws them.
 */
async function seatedBodyMesh(b, node, more = []) {
  const model = await readModel('public/' + b.file);
  const byName = new Map(model.materials.map((m, i) => [m.name, i]));
  const partsOf = (skins) => skins.map((skin) => {
    const material = byName.get(skin.material);
    if (material === undefined) throw new Error(`${b.file}: no material ${skin.material}`);
    const positions = Array.from(skin.positions, (v) => round(v, 5)), normals = Array.from(skin.normals, (v) => round(v, 5));
    // (glTF's uv origin is top-left, FCMesh's bottom-left; three.js keeps glTF's)
    const uvs = skin.uvs ? Array.from(skin.uvs, (v, i) => round(i % 2 ? 1 - v : v, 6)) : null;
    const part = { material, positions, normals, uvs, indices: skin.indices };
    if (uvs && model.materials[material].normalTex != null) part.tangents = Array.from(computeTangents(positions, normals, uvs, skin.indices), (v) => round(v, 5));
    return part;
  });
  const parts = partsOf(b.skins);
  // (`more`: other poses of the same body, [{ name, skins }], nodes of the same file sharing its pictures)
  const others = more.map((m) => ({ name: m.name, parts: partsOf(m.skins) }));
  const materials = model.materials.map(({ depthWrite, ...m }) => ({ ...m, doubleSided: true, ...(m.alpha === 'blend' ? { alpha: 'mask', cutoff: HAIR_ALPHA_CUT } : { ...(depthWrite === false ? { depthWrite } : {}) }) }));
  const count = (list) => list.reduce((t, q) => t + q.indices.length / 3, 0);
  return {
    bytes: writeFCMesh({ images: model.images, materials, nodes: [{ name: node, parts }, ...others], meta: { kind: node, source: 'public/' + b.file } }),
    triangles: count(parts),
    others: Object.fromEntries(others.map((o) => [o.name, count(o.parts)])),
  };
}

/**
 * A seated body's skin (game-occupants.mjs seatedRig) for node `node` of its FCMesh file
 * (seatedBodyMesh of the same body): part for part the node's, its vertices before skinning, with
 * tangents where the node's part has them (a material with a normal picture), and the joints that
 * move them (fcskin.mjs).
 */
async function seatedBodySkin(b, node) {
  const model = await readModel('public/' + b.file);
  const byName = new Map(model.materials.map((m, i) => [m.name, i]));
  if (b.rig.parts.length !== b.skins.length) throw new Error(`${b.file}: a skin for every drawn part`);
  const parts = b.rig.parts.map((p, i) => {
    const drawn = b.skins[i];
    if (p.name !== drawn.name || p.positions.length !== drawn.positions.length) throw new Error(`${b.file}: the skin's ${p.name} is not the drawn ${drawn.name}`);
    // (the FCMesh node drops a part with no triangles: then the parts would no longer pair)
    if (!drawn.indices.length) throw new Error(`${b.file}: ${p.name} has no triangles`);
    const material = byName.get(drawn.material);
    const uvs = drawn.uvs ? Array.from(drawn.uvs, (v, k) => round(k % 2 ? 1 - v : v, 6)) : null;
    const tangents = uvs && model.materials[material].normalTex != null ? computeTangents(p.positions, p.normals, uvs, drawn.indices) : null;
    return { positions: p.positions, normals: p.normals, tangents, joints: p.joints, weights: p.weights };
  });
  return writeSkin({ node, joints: b.rig.joints, parts, look: b.rig.look, meta: { kind: node, source: 'public/' + b.file } });
}

/**
 * The fare's rider seated beside the driver (waterfront/occupants; game-occupants.mjs): each body
 * the game can seat, as the game seats it in the cab's curbside seat (`cabin`: the cab's seat
 * contract) on its first seated frame, in the cab's frame: one file a body, with the GLB's own
 * materials and pictures, drawn from both sides and the hair cut at HAIR_ALPHA_CUT as the game's
 * compacted crowd avatar draws them. And the body each look wears (`byLook`, by the place in
 * peopleInfo().looks: occupants riderFileFor of the person's id, a resident's id their place and a
 * dispatched rider's from FARE_RIDER_IDS.from), given `residents` and `riders` looks. Each body's
 * skin too (`rider-<body>.skin`, seatedBodySkin) and the game's look about (`look`:
 * game-occupants.mjs riderLook), so that the head turns as the game's seated rider's does.
 */
async function exportRiders(cabin, residents, riders) {
  const seated = await seatedRiders(cabin);
  // (and each body as the F line's cabin poses it, seated on its seat and standing: two more nodes of the body's file)
  const inCars = await cabinRiders();
  const files = new Map(), bodies = [];
  for (const [i, b] of seated.bodies.entries()) {
    const file = `rider-${b.file.split('/').pop().replace(/\.glb$/, '')}.fcm`;
    const car = inCars[i];
    if (car.file !== b.file) throw new Error(`the cabin's bodies are not the cab's: ${car.file}, ${b.file}`);
    const made = await seatedBodyMesh(b, 'rider', [{ name: CABIN_RIDER_NODES.seated, skins: car.seated.skins }, { name: CABIN_RIDER_NODES.standing, skins: car.standing.skins }]);
    files.set(file, made.bytes);
    const skin = file.replace(/\.fcm$/, '.skin');
    files.set(skin, await seatedBodySkin(b, 'rider'));
    bodies.push({
      file, skin, source: 'public/' + b.file, triangles: made.triangles,
      streetcar: { triangles: { seated: made.others[CABIN_RIDER_NODES.seated], standing: made.others[CABIN_RIDER_NODES.standing] }, headTop: round(car.seated.measures.headTop, 4), height: round(car.standing.measures.headTop, 4) },
    });
  }
  const byLook = Array.from({ length: residents + riders }, (_, i) => RIDER_FILES.indexOf(riderFileFor(i < residents ? i : FARE_RIDER_IDS.from + (i - residents))));
  return { files, view: { source: 'waterfront/occupants', seat: seated.seat, node: 'rider', bodies, byLook, look: seated.look, streetcar: { source: 'waterfront/streetcar/cabin/pose.mjs', nodes: CABIN_RIDER_NODES } } };
}
/** The node of a jogger's body in its file (`runner-<id>.fcm`, exportNearBodies). */
const RUNNER_NODE = 'runner';

/**
 * A jogger's body as the view's runners draw it (promenade/runners/index.js createRunnerBodies:
 * CrowdHumans loading the runner model compacted, crowd-avatar-compact.ts), one FCMesh node
 * RUNNER_NODE in its bind pose, and its skin (game-near-bodies.mjs runnerRig: the model's own
 * skinned meshes, their vertices before skinning, joints and weights): the GLB's own materials and
 * pictures, drawn from both sides and the hair cut at HAIR_ALPHA_CUT as the compacted avatar
 * draws them (the compaction's one atlas aside, as for the riders' bodies).
 */
async function runnerBodyFiles(kind, file, name) {
  const rig = runnerRig(kind);
  const model = await readModel(file);
  const byName = new Map(model.materials.map((m, i) => [m.name, i]));
  const drawn = rig.parts.map((p) => {
    const material = byName.get(p.material);
    if (material === undefined) throw new Error(`${file}: no material ${p.material}`);
    if (!p.indices.length) throw new Error(`${file}: ${p.name} has no triangles`);
    const tangents = p.uvs && model.materials[material].normalTex != null ? computeTangents(p.positions, p.normals, p.uvs, p.indices) : null;
    return { ...p, materialIndex: material, tangents };
  });
  const materials = model.materials.map(({ depthWrite, ...m }) => ({ ...m, doubleSided: true, ...(m.alpha === 'blend' ? { alpha: 'mask', cutoff: HAIR_ALPHA_CUT } : { ...(depthWrite === false ? { depthWrite } : {}) }) }));
  const mesh = writeFCMesh({ images: model.images, materials, meta: { kind: name, source: file },
    nodes: [{ name: RUNNER_NODE, parent: -1, matrix: [...FLAT], extras: null, parts: drawn.map((p) => ({ material: p.materialIndex, positions: p.positions.map((v) => round(v, 5)), normals: p.normals.map((v) => round(v, 5)), uvs: p.uvs ? p.uvs.map((v) => round(v, 6)) : null, ...(p.tangents ? { tangents: Array.from(p.tangents, (v) => round(v, 5)) } : {}), indices: p.indices })) }] });
  const skin = writeSkin({ node: RUNNER_NODE, joints: rig.joints, parts: drawn.map((p) => ({ positions: p.positions, normals: p.normals, tangents: p.tangents, joints: p.joints, weights: p.weights })), meta: { kind: name, source: file } });
  return { mesh, skin, triangles: drawn.reduce((t, p) => t + p.indices.length / 3, 0) };
}

/** The canvas totes' file (exportTotes). */
export const TOTES_FILE = 'totes.fcm';

/**
 * The canvas totes the game hangs from shoppers' hands (waterfront/promenade/market-bags.js
 * createMarketBags: one sewn tote, instanced, coloured by the person's id): the bag as the game
 * makes it, split by the colours sewn into it (each of its parts one colour), a node for each of
 * the five tote colours (`tote:<k>`), each part's colour the bag's own times that tote's (three.js:
 * the vertex colour times the instance colour, both linear), rough and two-sided as its material.
 * Each id's colour and size are read off the game's own instances. `bodies`: the near clips' bodies,
 * to count those with a grip bone in each hand (market-bags.js hangs no bag from a hand without).
 */
function exportTotes(header) {
  const group = new Group(), bags = createMarketBags(group, TOTE_COLOURS.length), mesh = group.children[0];
  const { material, geometry } = mesh;
  if (!mesh.isInstancedMesh || !material.isMeshStandardMaterial || !material.vertexColors || material.color.getHex() !== 0xffffff || material.side !== DoubleSide
    || material.map || material.metalness !== 0 || geometry.index || !mesh.castShadow) throw new Error('market-bags.js makes or finishes its totes another way now');
  // (each id's colour and size off the game's own instances: a bare root with both hands' grips)
  const root = new Object3D();
  for (const side of ['L', 'R']) { const grip = new Object3D(); grip.name = `Bip01_${side}_Finger21`; root.add(grip); }
  bags.begin();
  for (let id = 0; id < TOTE_COLOURS.length; id++) bags.add({ id }, root);
  bags.end();
  const colours = [], scales = [], c = new Color(), e = mesh.instanceMatrix.array;
  for (let k = 0; k < TOTE_COLOURS.length; k++) {
    // (three.js keeps its instance colours in float32)
    mesh.getColorAt(k, c);
    const want = new Color().set(TOTE_COLOURS[k]);
    if (Math.abs(c.r - want.r) + Math.abs(c.g - want.g) + Math.abs(c.b - want.b) > 1e-6) throw new Error(`market-bags.js colours tote ${k} otherwise than ${TOTE_COLOURS[k]} now`);
    colours.push([want.r, want.g, want.b]);
    scales.push(round(Math.hypot(e[k * 16], e[k * 16 + 1], e[k * 16 + 2]), 6));
  }
  // (the bag's sewn parts: its triangles by their colour, each part's one)
  const pos = geometry.attributes.position, nrm = geometry.attributes.normal, col = geometry.attributes.color, sewn = new Map();
  for (let i = 0; i < pos.count; i += 3) {
    const rgb = [col.getX(i), col.getY(i), col.getZ(i)], key = rgb.map((v) => v.toFixed(6)).join();
    for (let v = i + 1; v < i + 3; v++) if ([col.getX(v), col.getY(v), col.getZ(v)].map((n) => n.toFixed(6)).join() !== key) throw new Error('a tote triangle of two colours');
    let part = sewn.get(key);
    if (!part) sewn.set(key, part = { rgb, positions: [], normals: [] });
    for (let v = i; v < i + 3; v++) {
      part.positions.push(round(pos.getX(v), 5), round(pos.getY(v), 5), round(pos.getZ(v), 5));
      part.normals.push(round(nrm.getX(v), 5), round(nrm.getY(v), 5), round(nrm.getZ(v), 5));
    }
  }
  const parts = [...sewn.values()], materials = [], nodes = [];
  for (const [k, tint] of colours.entries()) {
    nodes.push({
      name: `tote:${k}`, parent: -1, matrix: [...FLAT], extras: null,
      parts: parts.map((q, i) => ({
        material: materials.push(plainMaterial(`tote-${k}-${i}`, q.rgb.map((v, n) => round(v * tint[n], 5)), { roughness: material.roughness, doubleSided: true })) - 1,
        positions: q.positions, normals: q.normals, uvs: null, indices: Array.from({ length: q.positions.length / 3 }, (_, n) => n),
      })),
    });
  }
  const gripped = header.bodies.filter((body) => ['L', 'R'].every((side) => body.skeleton.some((g) => header.bones[g] === `Bip01_${side}_Finger21` || header.bones[g] === `Bip01_${side}_Finger2`))).length;
  return {
    file: writeFCMesh({ materials, images: [], nodes, meta: { kind: 'totes' } }),
    view: {
      file: TOTES_FILE, source: 'waterfront/promenade/market-bags.js (createMarketBags)', nodes: nodes.map((n) => n.name),
      colours: TOTE_COLOURS, scales, cant: 0.14, parts: parts.length, triangles: pos.count / 3, gripped, castsShadow: true,
    },
  };
}

/** The filming people's phone's file (exportPhone). */
export const PHONE_FILE = 'phone.fcm';
/** How view.js's line that makes its phones starts (exportPhone runs that line as it is). */
export const PHONE_LINE = 'const phones=new T.InstancedMesh(';

/**
 * The phone a person filming a car holds up (waterfront/promenade/view.js: `const phones=new
 * T.InstancedMesh(new T.BoxGeometry(...),[...].map(lit=>new T.MeshStandardMaterial(...)),nearCap);`,
 * set where gestures.mjs puts it between the filming hands): view.js's own line run as it is, so
 * the box, its faces' materials (a dark slab, the screen lit toward its owner) and their colours
 * are the game's. A part for each face, a material for each of the game's looks (colours linear,
 * as three.js keeps them; the screen's glow its emissive times its intensity); no shadow, as the
 * game's casts none. `header`: the near clips' header, to count the bodies with both arms
 * (gestures.mjs lays no gesture on a body without).
 */
function exportPhone(header) {
  const view = readFileSync(new URL('../../waterfront/promenade/view.js', import.meta.url), 'utf8');
  const lines = view.split('\n').map((l) => l.trim()).filter((l) => l.startsWith(PHONE_LINE));
  if (lines.length !== 1) throw new Error('view.js makes its phones another way now');
  // (view.js's names: `T` its three.js, `nearCap` how many it keeps)
  const phones = new Function('T', 'nearCap', `${lines[0]}\nreturn phones;`)(THREE, 1);
  const { geometry } = phones, faces = Array.isArray(phones.material) ? phones.material : [phones.material];
  if (!phones.isInstancedMesh || phones.castShadow || !geometry.index || !geometry.groups.length
    || faces.some((m) => !m.isMeshStandardMaterial || m.map || m.emissiveMap || m.side !== THREE.FrontSide || m.transparent)) throw new Error('view.js makes or finishes its phones another way now');
  const looks = new Map(), materials = [], parts = [];
  let face = null;
  const pos = geometry.attributes.position, nrm = geometry.attributes.normal, index = geometry.index.array;
  for (const group of geometry.groups) {
    const m = faces[group.materialIndex], glow = [m.emissive.r, m.emissive.g, m.emissive.b].map((v) => round(v * m.emissiveIntensity, 5));
    const key = [m.color.getHexString(), m.emissive.getHexString(), m.emissiveIntensity, m.roughness, m.metalness].join();
    const lit = glow.some((v) => v > 0);
    // (which way the lit face looks, in the phone's own frame)
    if (lit) face = [nrm.getX(index[group.start]), nrm.getY(index[group.start]), nrm.getZ(index[group.start])].map((v) => round(v, 5));
    if (!looks.has(key)) {
      looks.set(key, materials.length);
      materials.push(plainMaterial(lit ? 'phone-screen' : 'phone-case', [m.color.r, m.color.g, m.color.b].map((v) => round(v, 5)), { roughness: m.roughness, metallic: m.metalness, emissive: glow }));
    }
    // (each face's own vertices, in the order its triangles first use them)
    const used = new Map(), positions = [], normals = [], indices = [];
    for (let i = group.start; i < group.start + group.count; i++) {
      const v = index[i];
      if (!used.has(v)) {
        used.set(v, used.size);
        positions.push(round(pos.getX(v), 6), round(pos.getY(v), 6), round(pos.getZ(v), 6));
        normals.push(round(nrm.getX(v), 5), round(nrm.getY(v), 5), round(nrm.getZ(v), 5));
      }
      indices.push(used.get(v));
    }
    parts.push({ material: looks.get(key), positions, normals, uvs: null, indices });
  }
  const box = geometry.parameters;
  const armed = header.bodies.filter((body) => ['R', 'L'].every((side) => ['UpperArm', 'Forearm', 'Hand'].every((n) => body.skeleton.some((g) => header.bones[g] === `Bip01_${side}_${n}`)))).length;
  return {
    file: writeFCMesh({ materials, images: [], nodes: [{ name: 'phone', parent: -1, matrix: [...FLAT], extras: null, parts }], meta: { kind: 'phone' } }),
    view: {
      file: PHONE_FILE, source: 'waterfront/promenade/view.js (phones), waterfront/promenade/gestures.mjs', node: 'phone',
      size: [box.width, box.height, box.depth], screen: face, triangles: index.length / 3, armed, castsShadow: false,
    },
  };
}

/**
 * The people nearest the cab as the game draws those nearest its camera (waterfront/promenade/
 * view.js: CrowdHumans' skinned bodies, RIDER_FILES, posed by PlayerBodies' mixer): the bodies are
 * the ones the fare's riders wear (exportRiders' files, node `rider`, and their skins: the same
 * triangles, materials and bones as the game's crowd body), their clips' keyframes are
 * NEAR_CLIPS_FILE (game-near-bodies.mjs writeNearClips) and what the drive core needs to run the
 * game's own choice of clips is NEAR_CORE_FILE (nearCore). `files`: the riders' files, to check
 * each skin's bones against the clips file's body. And the joggers' bodies after them (the view's
 * runners: `runner-<id>.fcm`, node RUNNER_NODE, and `.skin`, runnerBodyFiles), listed with their
 * node; then the crowd's bodies the riders leave out, which Marina Green's visitors wear
 * (green-visitors.js: a couple in two of CROWD_FILES; `visitor-<id>.fcm`, made as a runner's).
 * And the canvas totes some of them carry (exportTotes: TOTES_FILE), and the phone one who
 * films a car holds up (exportPhone: PHONE_FILE). Each of the crowd's bodies has its own `height`
 * (the figure crowds' bodies, park-life/near-bodies.js: game-figure-bodies.mjs gameFigureHeights).
 */
async function exportNearBodies(rider, riderFiles) {
  const near = await gameNearBodies();
  if (near.files.join() !== RIDER_FILES.join()) throw new Error('the near bodies are not the riders\' bodies');
  const clips = writeNearClips(near);
  const { header } = readNearClips(clips);
  const files = new Map([[NEAR_CLIPS_FILE, clips]]);
  const runners = [];
  for (const [i, kind] of near.runners.kinds.entries()) {
    const name = `runner-${near.runners.ids[i]}`, made = await runnerBodyFiles(kind, near.runners.files[i], name);
    files.set(`${name}.fcm`, made.mesh);
    files.set(`${name}.skin`, made.skin);
    runners.push({ file: `${name}.fcm`, skin: `${name}.skin`, source: near.runners.files[i], node: RUNNER_NODE, triangles: made.triangles });
  }
  const visitors = [];
  for (const [i, kind] of near.visitors.kinds.entries()) {
    const source = 'public/' + near.visitors.files[i], id = source.split('/').at(-1).replace('.glb', ''), name = `visitor-${id}`, made = await runnerBodyFiles(kind, source, name);
    files.set(`${name}.fcm`, made.mesh);
    files.set(`${name}.skin`, made.skin);
    visitors.push({ file: `${name}.fcm`, skin: `${name}.skin`, source, node: RUNNER_NODE, triangles: made.triangles, id });
  }
  const bodies = [...rider.bodies.map((b) => ({ file: b.file, skin: b.skin, source: b.source })), ...runners.map(({ triangles, ...b }) => b), ...visitors.map(({ triangles, id, ...b }) => b)];
  if (header.bodies.length !== bodies.length) throw new Error('the near clips\' bodies are not the riders\', the runners\' and the visitors\'');
  const runnersEnd = rider.bodies.length + runners.length;
  for (const [i, b] of bodies.entries()) {
    const body = header.bodies[i];
    if ((i < rider.bodies.length || i >= runnersEnd ? 'public/' : '') + body.file !== b.source) throw new Error(`the near clips' body ${i} is ${body.file}, the scene's ${b.source}`);
    const skin = readSkin(i < rider.bodies.length ? riderFiles.get(b.skin) : files.get(b.skin));
    const bones = body.skeleton.map((g) => header.bones[g]);
    if (skin.header.joints.map((j) => j.name).join() !== bones.join()) throw new Error(`${b.skin}: its joints are not the near clips' bones of ${body.file}`);
    if (skin.header.joints.some((j, k) => j.parent !== body.parents[k])) throw new Error(`${b.skin}: its joints hang otherwise than ${body.file}'s bones`);
    // (the app draws the body at the root, lifted: the game's content has no turn, scale or offset of its own)
    const { t, r, s } = body.content;
    if (t.some((v) => v !== 0) || r.join() !== '0,0,0,1' || s.join() !== '1,1,1') throw new Error(`${body.file}: its scene is moved within the body`);
  }
  // (each crowd body's own height as near-bodies.js load() measures it, which scales a figure crowd's person
  // in that body to their own height: the kit's CrowdBodyPose)
  const heights = await gameFigureHeights();
  for (const [i, b] of bodies.entries()) {
    const height = heights.get(header.bodies[i].file);
    if (height !== undefined) b.height = height;
  }
  if (CROWD_FILES.some((file) => !header.bodies.some((b, i) => b.file === file && bodies[i].height > 0))) throw new Error('a crowd body has no height');
  files.set(NEAR_CORE_FILE, Buffer.from(JSON.stringify(nearCore(near)) + '\n'));
  const totes = exportTotes(header);
  files.set(TOTES_FILE, totes.file);
  const phone = exportPhone(header);
  files.set(PHONE_FILE, phone.file);
  return {
    files,
    view: {
      source: 'waterfront/promenade/view.js, src/render/crowd-humans.ts, src/render/player-body.ts, src/render/human-feet.ts, waterfront/promenade/runners/index.js, waterfront/marina-trail/green-visitors.js, waterfront/park-life/near-bodies.js',
      file: NEAR_CLIPS_FILE, core: NEAR_CORE_FILE, node: rider.node,
      cap: NEAR_VIEW.cap, nearM: NEAR_VIEW.nearM, keepM: NEAR_VIEW.keepM,
      feet: { clearance: FEET.clearance, most: FEET.most },
      bodies, runners: { from: rider.bodies.length, ids: near.runners.ids, triangles: runners.map((r) => r.triangles) },
      visitors: { from: runnersEnd, ids: visitors.map((v) => v.id), triangles: visitors.map((v) => v.triangles) },
      tracks: header.tracks, keys: header.keys,
      totes: totes.view,
      phone: phone.view,
    },
  };
}

/**
 * The fare's rider getting into and out of the cab (waterfront/boarding), for the core: every body
 * the game seats as the boarding takes it (tools/game-boarding.mjs), each body's joints the rider's
 * skin's, in its order, so the app poses the seated rider's skinned body with them.
 */
async function exportBoarding(rider, riderFiles, cabin) {
  const record = await gameBoarding(cabin);
  for (const [i, b] of rider.bodies.entries()) {
    const body = record.bodies[i];
    if ('public/' + body.file !== b.source) throw new Error(`the boarding's body ${i} is ${body.file}, the riders' ${b.source}`);
    const skin = readSkin(riderFiles.get(b.skin));
    if (skin.header.joints.map((j) => j.name).join() !== body.joints.join()) throw new Error(`${b.skin}: its joints are not the boarding's bones of ${body.file}`);
  }
  return {
    files: new Map([[BOARDING_FILE, Buffer.from(JSON.stringify(record) + '\n')]]),
    view: { source: BOARDING_SOURCE, file: BOARDING_FILE, row: BOARDING_ROW, joint: BOARDING_JOINT, modes: BOARDING_MODES, bodies: record.bodies.length },
  };
}

/** The nodes of a rider body's file that the F line's cabin draws (export-scene exportRiders). */
export const CABIN_RIDER_NODES = Object.freeze({ seated: 'streetcar-seated', standing: 'streetcar-standing' });

/**
 * How near and how far across the ground a landmark comes to the course (metres, whole): from the
 * nearest point of its footprint (the box round its vertices where the game places it) to the
 * farthest corner of that box, over every point of the course. The app draws a landmark that comes
 * farther than the land's knee placed for the eye as the land is (FarModelView).
 */
export function landmarkReach(model, matrix, route) {
  const world = model.nodes.map(() => null);
  const mul = (a, b) => { const o = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };
  const of = (i) => world[i] ?? (world[i] = mul(model.nodes[i].parent >= 0 ? of(model.nodes[i].parent) : matrix, model.nodes[i].matrix ?? [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]));
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  model.nodes.forEach((n, i) => {
    const m = of(i);
    for (const p of n.parts ?? []) for (let v = 0; v < p.positions.length; v += 3) {
      const x = m[0] * p.positions[v] + m[4] * p.positions[v + 1] + m[8] * p.positions[v + 2] + m[12];
      const z = m[2] * p.positions[v] + m[6] * p.positions[v + 1] + m[10] * p.positions[v + 2] + m[14];
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
    }
  });
  let near = Infinity, far = 0;
  for (const [x, z] of route) {
    near = Math.min(near, Math.hypot(Math.max(x0 - x, x - x1, 0), Math.max(z0 - z, z - z1, 0)));
    far = Math.max(far, Math.hypot(Math.max(x - x0, x1 - x), Math.max(z - z0, z1 - z)));
  }
  return { near: Math.round(near), far: Math.round(far) };
}

function placement(l) {
  const c = Math.cos(l.rotationY), s = Math.sin(l.rotationY), k = l.scale ?? 1;
  // translate * rotateY * scale, column-major
  return [c * k, 0, -s * k, 0, 0, k, 0, 0, s * k, 0, c * k, 0, round(l.x, 4), round(l.y, 4), round(l.z, 4), 1].map((v) => round(v, 7));
}

/**
 * The cab's door the rider's boarding swings, as vehicle.js names it (cab-model.mjs cabDoorNode) and
 * turns it: `door.rotation.y = door.userData.openAngle * doorFraction`, the frame's `door` its
 * fraction. The node is a hinge's place and no turn of its own (a test holds that), so the app's
 * turn about the hinge's axis after the node's own place is three.js's rotation.y.
 */
function cabDoor(cab, cabin, files) {
  const node = cab.nodes.find((n) => n.name === cabDoorNode(cabin));
  if (!node?.extras?.hingeAxis || !Number.isFinite(node.extras.openAngle)) return null;
  // Its sounds as the game's street audio plays them for the door's events (capture-door-sounds.mjs),
  // heard from the middle of the door's panel, in the door's own frame (it swings with the door).
  const doorSounds = readDoorSounds();
  if (!doorSounds) throw new Error('no door sounds: run node visionos/tools/capture-door-sounds.mjs');
  const sounds = {};
  for (const event of DOOR_EVENTS) {
    const clip = doorClip(event), bytes = doorSounds.files.get(clip);
    if (!bytes) throw new Error(`no rendered clip for the door's ${event}: run node visionos/tools/capture-door-sounds.mjs`);
    const file = `audio/door/${doorSounds.record.clips[clip].file}`;
    files.set(file, bytes);
    sounds[event] = file;
  }
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const part of node.parts) for (let i = 0; i < part.positions.length; i += 3) for (let k = 0; k < 3; k++) {
    lo[k] = Math.min(lo[k], part.positions[i + k]); hi[k] = Math.max(hi[k], part.positions[i + k]);
  }
  if (!lo.every(Number.isFinite)) throw new Error(`the cab's ${node.name} has no panel to be heard from`);
  return {
    node: node.name, hingeAxis: node.extras.hingeAxis, openAngle: node.extras.openAngle, source: 'waterfront/vehicle.js',
    sounds, soundAt: lo.map((v, k) => round((v + hi[k]) / 2, 3)),
  };
}

/**
 * Where the horn is heard, in the cab's frame: behind its nose (the body's front, 20 cm in), 20 cm
 * over the front wheels' hubs, on the middle line. The game plays it unplaced (street-audio.js:
 * straight into the street's bus); the headset hears it from the cab.
 */
function hornAt(cab) {
  const body = cab.nodes.find((n) => n.name === 'body'), wheel = cab.nodes.find((n) => n.name === 'wheel_FL');
  if (!body || !wheel) throw new Error('the cab has no body or front wheel to place the horn by');
  if (body.matrix.some((v, i) => Math.abs(v - (i % 5 === 0 ? 1 : 0)) > 1e-6)) throw new Error("the cab's body node is moved: place the horn in its frame");
  let front = Infinity;
  for (const part of body.parts) for (let i = 2; i < part.positions.length; i += 3) front = Math.min(front, part.positions[i]);
  return [0, round(wheel.matrix[13] + 0.2, 3), round(front + 0.2, 3)];
}

/**
 * The side streets' kerbs (core/side-curbs.mjs), as the game's curb view draws a chunk its stream
 * puts up (waterfront/roadside.js createCurbView onAdd: curbGeometry over the chunk's strips, in the
 * route's poured concrete: sidewalkLook). One node a chunk with strips, named by the game's key ("cx,cz"), for every
 * chunk the stream can put up while the cab is within COURSE.onRoute of the course (within the
 * stream's load radius of such a cab): the whole city's own strips, made by the game's stream on
 * the whole city. The app shows a node while the core's stream has its chunk up ('curbView' events).
 */
async function exportSideCurbs(slice) {
  const curbs = await cityCurbs(), { stream, roads } = curbs;
  // (the same roads the stream reads; main.js gives roadside.js these too)
  const { reach, chunks: around } = curbChunks(wayLine(slice));
  // Inside Golden Gate Park the game dresses its strips (park-edges.mjs: waterfront/ggp-ground/kerbs.js, which
  // roadside.js calls for each chunk) in a walk and a verge, drawn here from capture-park-ground.mjs's
  // pictures of its own shaders; the strip under the walk is all hidden there, and is left out
  const edges = await parkEdges(slice, curbs), park = readParkGround();
  if (!park?.record.edges) throw new Error('no park edge pictures: run node visionos/tools/capture-park-ground.mjs');
  if (edgeHash(edges) !== park.record.edges.hash) throw new Error("the game's park edges are not the shapes their pictures were drawn on: run node visionos/tools/capture-park-ground.mjs");
  const fam = park.record.edges.families, blockM = park.record.edges.blockM;
  // (the side streets' strips are 2.35 m, the deck's window and the faces, but for Marina Blvd's walk
  // past the course, which the drive to Fort Point now passes: its own window)
  const images = [], add = (name, bytes) => images.push({ name, bytes, mime: 'image/png' }) - 1;
  const look = sidewalkLook(add, new Map(roads.edges.filter((e) => e.name === 'Market St' || e.name === 'Van Ness Ave').map((e) => [e.id, e.name])), ['deck', 'marina', 'brick']);
  const materials = Object.entries(look.materials).map(([id, m]) => ({ name: `sidewalk-${id}`, ...m }));
  const mats = Object.fromEntries(Object.keys(look.materials).map((id, i) => [id, i]));
  // (walk-material.js: the walk a MeshStandardMaterial of roughness 0.88; the verges the ground material, roughness 1)
  const parkMaterial = (family, roughness) => {
    images.push({ name: `park-edge-${family}-colour`, bytes: park.files.get(fam[family].colour.file), mime: 'image/jpeg' });
    materials.push({ name: `park-edge-${family}`, base: [1, 1, 1, 1], roughness, metallic: 0, baseTex: images.length - 1, wrap: 'clamp' });
    return materials.length - 1;
  };
  // (a drive that reaches no part of the park dresses nothing: park.record.none)
  const dresses = Boolean(fam.walks && fam.verges);
  if (!dresses && edges.dressed) throw new Error('no park edge pictures for the dressed strips: run node visionos/tools/capture-park-ground.mjs');
  const walkMat = dresses ? parkMaterial('walks', 0.88) : -1, vergeMat = dresses ? parkMaterial('verges', 1) : -1;
  const finishes = {}, dressing = { chunks: 0, segments: 0, walkTriangles: 0, vergeTriangles: 0 };
  const nodes = [];
  let strips = 0;
  for (const [cx, cz] of around) {
    const chunk = stream.inspectChunk(cx, cz);
    if (!chunk.segments.length) continue;
    strips += chunk.segments.length;
    // (roadside.js onAdd: `return chunk.segments.length ? drawn(chunk.segments) : null;`, its drawn list the chunk's
    // strips and a ramp at each open end, withEndRamps; a ramp is dressed with the strip it closes)
    const plain = withEndRamps(chunk.segments).filter((seg) => !dressedBy(seg));
    for (const seg of plain) { const k = look.finishOf(seg); finishes[k] = (finishes[k] ?? 0) + 1; }
    const parts = plain.length ? curbParts(plain, mats, look) : [];
    // (the tops' normal pictures read along the tangent their uvs give)
    for (const p of parts) if (materials[p.material].normalTex != null) p.tangents = Array.from(computeTangents(p.positions, p.normals, p.uvs, p.indices), (v) => round(v, 5));
    const dressed = edges.chunks.get(chunk.key);
    if (dressed) {
      // (the walk's top from its picture, its kerb band and face from their swatches)
      const { face } = faceSplit(dressed.walks), { band, rest } = bandSplit(dressed.walks);
      const walk = edgePart(fam.walks, gridPieces(rest, blockM), { face: { g: dressed.walks, tris: face }, swatch: park.record.edges.faceSwatch, band: { g: band }, bandSwatch: park.record.edges.bandSwatch });
      const verge = edgePart(fam.verges, gridPieces(dressed.verges, blockM));
      parts.push({ material: walkMat, ...walk }, { material: vergeMat, ...verge });
      dressing.chunks++; dressing.segments += dressed.segments; dressing.walkTriangles += walk.indices.length / 3; dressing.vergeTriangles += verge.indices.length / 3;
    }
    // (counted on the chunk's own strips: the end ramps come on top of them)
    if (chunk.segments.filter((seg) => dressedBy(seg)).length !== (dressed?.segments ?? 0)) throw new Error(`side kerbs: chunk ${chunk.key}'s dressed strips are not the park edges'`);
    if (!parts.length) continue;
    nodes.push({ name: chunk.key, parent: -1, matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], extras: null, parts });
  }
  const near = around.length;
  return {
    file: writeFCMesh({ materials, images, nodes, meta: { kind: 'side-curbs', slice: slice.sliceId } }),
    view: { file: 'side-curbs.fcm', source: 'waterfront/neighborhood-curbs.mjs', chunkM: SIDE_CHUNK_M, reachM: reach, chunks: near, drawn: nodes.length, strips,
      parkDressing: { source: 'waterfront/ggp-ground/kerbs.js dressParkWalks (park-edges.mjs)', ...dressing, pictures: dresses ? Object.fromEntries(['walks', 'verges'].map((f) => [fam[f].colour.file, fam[f].colour.sha256])) : {} },
      sidewalk: { source: SIDEWALK_SOURCE, finishes, brick: look.record.brick.file, pictures: Object.fromEntries(['deck-colour', 'deck-normal', 'brick-colour', 'brick-normal'].map((id) => [id, look.record.files[id].sha256])) } },
  };
}

export async function exportScene(id = 'embarcadero') {
  const slice = JSON.parse(readFileSync(SLICE_FILE(id), 'utf8'));
  const files = new Map();
  const city = await exportCity(slice);
  files.set('city.fcm', city.file);
  files.set(city.patches.view.file, city.patches.bytes);
  const sideCurbs = await exportSideCurbs(slice);
  files.set(sideCurbs.view.file, sideCurbs.file);
  // The land round the bay (far-land.mjs), drawn past the city as the game draws it
  const farLand = await farLandPack(slice);
  // The far city past the course's tiles (far-city.mjs), as the game's far skyline draws it
  const farCity = await farCityPack(slice);
  if (farCity) files.set(farCity.view.file, farCity.bytes);
  if (farLand) files.set(farLand.view.file, farLand.bytes);
  // The bay as the game's water shader draws it (bay-water.mjs): its body by its shore distance in
  // squares round the course, its own waves and wave light, the far mirror's cap in the sky it reflects
  const bay = await bayPack();
  files.set(bay.view.file, bay.bytes);
  const landmarks = [];
  const route = slice.itinerary.edges.flatMap((e) => e.points);
  for (const l of slice.landmarks) {
    const model = await readModel(`public/${l.model}`);
    const file = `landmark-${l.id}.fcm`;
    files.set(file, writeFCMesh({ ...model, meta: { kind: 'landmark', id: l.id } }));
    const matrix = placement(l);
    landmarks.push({ id: l.id, file, matrix, source: `public/${l.model}`, reachM: landmarkReach(model, matrix, route) });
  }
  // One Maritime Plaza's braced steel frame and curtain wall, which the game builds in code over the
  // tower's survey footprint when its tile is in (city-facades/index.js, maritime-tower.mjs)
  const maritime = maritimeModel();
  if (slice.tiles.some((t) => t.tileId === maritime.tile)) {
    const file = 'maritime-tower.fcm';
    files.set(file, writeFCMesh({ ...maritime.model, meta: { kind: 'landmark', id: MARITIME_ID, source: MARITIME_SOURCE } }));
    const matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, round(maritime.centre[0], 4), 0, round(maritime.centre[2], 4), 1];
    landmarks.push({ id: MARITIME_ID, file, matrix, source: MARITIME_SOURCE, reachM: landmarkReach(maritime.model, matrix, route) });
  }
  const cab = await readModel(CAB_MODEL, { keepNodes: true });
  await finishCab(cab);
  files.set('cab.fcm', writeFCMesh({ ...cab, meta: { kind: 'cab' } }));
  const cabNode = cab.nodes.find((n) => n.name === 'cab');
  // (the driver's eyes: where the game's own seated driver has theirs, game-occupants.mjs)
  const driverEyes = await seatedDriverEyes(cabNode.extras.cabin);
  const wheelNode = (n) => ({ node: n.name, ...n.extras });
  // The race's field (slice.race.field, the game's own): each rival's car is the fleet's middle model
  // of its family in the driver's paint, with the game's paint finish (taxi-lighting/fleet-materials.js
  // fleetPaint) and dark glass; Moss's is the game's hard-top taxi in his paint and Dax's the game's
  // Riptide Spider in DAX_PAINT (race/index.js setPaint), the finish createCab gives a cab's paint
  // kept (setPaint changes only its colour), one model at every distance as the game's cabs are.
  // Wheels stay nodes, so the app turns them. A rival in a family with
  // tier files (race/field-game.js TIERED, createTieredView) is drawn as the game draws it: its
  // close-up model within FIELD_VIEW.nearTier m of the camera, the middle one to midTier, the far
  // one beyond, each in the driver's paint and with its wheels turning; `rivalView` carries those
  // distances and the one past which the game draws no rival at all.
  const { FIELD_VIEW, TIERED, FIELD_CABINS } = await import('../../waterfront/race/field-game.js');
  // A rival's driver as the game seats one (field-game.js frame: within FIELD_VIEW.far of the camera
  // driver-takeover seats a civilian, civilianFile of the record's seed, in a tiered car with a cabin
  // (FIELD_CABINS), until it is FIELD_VIEW.far * 1.25 away; a car with no cabin has dark glass and no
  // one in it). Moss's hard-top taxi carries the cab's own driver (vehicle.js createCab's occupants,
  // the taxi driver, seated always); the civilian the game also seats there within 30 m sits where
  // he sits, and is not drawn. Each body seated by the game's own occupants code (game-occupants.mjs).
  // Dax's is his own body (DAX_FILE, a fixed civilian race/index.js seats through driver-takeover in
  // his car's cabin while he races, always), and his car's own driver hidden (driverSeated: false).
  const { civilianFile } = await import('../../waterfront/driver-takeover/index.js');
  const { DAX_FILE } = await import('../../waterfront/occupants/roster.mjs');
  const { paint: DAX_PAINT } = daxTagSource();
  const gameCab = (entry) => {
    const cab = RIVAL_VIEW.cab(entry);
    if (!cab) return null;
    const made = readGameCab(cab);
    if (!made) throw new Error(`no ${cab} cab: run node visionos/tools/capture-game-cabs.mjs`);
    return { car: cab, ...made };
  };
  const seatsDriver = (entry) => RIVAL_VIEW.cab(entry) !== null || Boolean(TIERED.has(entry.model) && FIELD_CABINS[entry.model]);
  const rivalSeed = (key) => 101 + [...key].reduce((a, ch) => a + ch.charCodeAt(0), 0);
  const rivalDriver = async (entry) => {
    if (!seatsDriver(entry)) return null;
    const cab = gameCab(entry);
    let cabin = FIELD_CABINS[entry.model];
    if (cab) {
      const glb = cab.bytes, n = glb.readUInt32LE(12);
      cabin = JSON.parse(glb.subarray(20, 20 + n).toString()).nodes.find((x) => x.name === 'cab')?.extras?.cabin;
      if (!cabin) throw new Error(`the ${cab.car} cab has no seat contract`);
    }
    // (the taxi: the cab's own driver; Dax: his own body; the field's: the civilian of the record's seed)
    const body = !cab ? civilianFile(rivalSeed(entry.key)) : cab.car === 'riptide-spider' ? DAX_FILE : undefined;
    const seated = await seatedDriver(cabin, body);
    const file = `rival-${entry.id}-driver.fcm`, made = await seatedBodyMesh(seated, 'driver');
    files.set(file, made.bytes);
    return { file, source: 'public/' + seated.file, triangles: made.triangles, byDistance: !cab };
  };
  const rivalModel = async (source, file, entry) => {
    const cab = gameCab(entry);
    const model = await readModel(source, { keepNodes: true, gameImages: cab?.images, vertexColours: true });
    const paint = cab?.car === 'riptide-spider' ? DAX_PAINT : entry.paint;
    for (const m of model.materials) {
      if (m.name === 'paint' && cab) {
        const c = new Color().set(paint);
        m.base = [round(c.r, 5), round(c.g, 5), round(c.b, 5), 1];
      } else if (m.name === 'paint') {
        const map = m.mrTex != null ? new Texture() : null;
        const finish = fleetPaint(new MeshPhysicalMaterial({ roughness: m.roughness, metalness: m.metallic, roughnessMap: map, metalnessMap: map, clearcoat: m.clearcoat, clearcoatRoughness: m.clearcoatRoughness }));
        const c = new Color().set(entry.paint);
        Object.assign(m, { base: [round(c.r, 5), round(c.g, 5), round(c.b, 5), 1], roughness: round(finish.roughness, 4), metallic: round(finish.metalness, 4), clearcoatRoughness: round(finish.clearcoatRoughness, 4) });
      } else if (/glass/.test(m.name) && !seatsDriver(entry)) {
        const c = new Color().set(RIVAL_VIEW.darkGlass.color);
        Object.assign(m, { base: [round(c.r, 5), round(c.g, 5), round(c.b, 5), RIVAL_VIEW.darkGlass.opacity], baseTex: null, alpha: 'blend' });
      }
    }
    // (the paint's darker levels: the driver's colour over the model's own vertex colours)
    shadeOver(model.materials);
    // (the fleet numbers off the paint they were cut from, along their own normals)
    for (const node of model.nodes) {
      if (node.name !== RIVAL_VIEW.numbers.node) continue;
      for (const part of node.parts) for (let k = 0; k < part.positions.length; k++) part.positions[k] = round(part.positions[k] + RIVAL_VIEW.numbers.lift * part.normals[k], 5);
    }
    files.set(file, writeFCMesh({ ...model, meta: { kind: 'rival', id: entry.id } }));
    return {
      file, source,
      wheels: model.nodes.filter((n) => /^wheel_[FR][LR]$/.test(n.name)).map((n) => ({ node: n.name, radius: round(n.matrix[13], 4), steer: /^wheel_F/.test(n.name) })),
      triangles: model.nodes.reduce((sum, n) => sum + n.parts.reduce((t, q) => t + q.indices.length / 3, 0), 0),
      ...(cab ? { lamps: cabLamps(cab, model) } : {}),
    };
  };
  // A cab's lamps (capture-game-cabs.mjs read each lens of the game's lighting): the lenses that
  // light, each a part of its node, the lamp it is ('brake' or 'reverse'), its glow at that lamp's
  // full level (its emissive intensity as taxi-lighting/index.js apply() sets it) and its colour
  // ("#rrggbb", the material's emissive); `led`: the car's stop lamps are LED banks, which follow
  // their target at once where a filament rises and fades. The file keeps every lens dark.
  // `flares`: the soft flares the game's lighting draws round its lamps (glow.js points), each in
  // the body's frame with its lamp, colour, size and its level dark, at a full brake and backing;
  // drawn as traffic.glow says the shader lights them.
  const cabLamps = (cab, model) => {
    const lenses = cab.record.lamps.lenses.map((l) => {
      const nodes = model.nodes.filter((n) => n.name === l.node);
      const parts = nodes[0]?.parts.flatMap((q, i) => (model.materials[q.material]?.name === l.material ? [i] : [])) ?? [];
      if (nodes.length !== 1 || parts.length !== 1) throw new Error(`the ${cab.car} cab: its lens ${l.node} (${l.material}) is not one part of one node`);
      return { node: l.node, part: parts[0], lamp: l.lamp, full: l.full, colour: l.emissive };
    });
    return { led: cab.record.lamps.led, source: 'waterfront/taxi-lighting/index.js', lenses, flares: cab.record.lamps.flares };
  };
  const rivals = [];
  for (const entry of slice.race?.field ?? []) {
    const mid = await rivalModel(RIVAL_VIEW.model(entry), `rival-${entry.id}.fcm`, entry);
    const tiers = !RIVAL_VIEW.cab(entry) && TIERED.has(entry.model) ? PARKED_MODELS.sources(entry.model) : null;
    const driver = await rivalDriver(entry);
    rivals.push({
      id: entry.id, key: entry.key, name: entry.name, ...mid, paint: entry.paint,
      ...(tiers?.near ? { near: await rivalModel(tiers.near, `rival-${entry.id}-near.fcm`, entry) } : {}),
      ...(tiers && tiers.far !== tiers.mid ? { far: await rivalModel(tiers.far, `rival-${entry.id}-far.fcm`, entry) } : {}),
      ...(driver ? { driver } : {}),
    });
  }
  const rivalView = { nearTier: FIELD_VIEW.nearTier, midTier: FIELD_VIEW.midTier, hide: FIELD_VIEW.hide, seat: FIELD_VIEW.far, standDown: FIELD_VIEW.far * 1.25, source: 'waterfront/race/field-game.js' };
  // The kerb-parked cars: one file a model and tier, each material through the game's own parked
  // finish (waterfront/parked-detail.mjs parkedFinish: the paint white under each car's own tint,
  // the glass see-through, the cabin matt). The cars are whole here: nothing of a parked car turns.
  let parked = null;
  const fleet = createDriveCore(slice).parkedInfo();
  const made = new Map();
  /** A whole car of the fleet in the parked finish, written once a source: its file and the parts that take a car's paint. */
  async function wholeCar(source) {
    if (made.has(source)) return made.get(source);
    const model = await readModel(source, { vertexColours: true });
    for (const m of model.materials) {
      const map = m.mrTex != null ? new Texture() : null;
      const from = new MeshPhysicalMaterial({ roughness: m.roughness, metalness: m.metallic, roughnessMap: map, metalnessMap: map, clearcoat: m.clearcoat, clearcoatRoughness: m.clearcoatRoughness,
        opacity: m.base[3], transparent: m.alpha === 'blend' });
      from.name = m.name;
      from.color.setRGB(m.base[0], m.base[1], m.base[2]);
      const finish = parkedFinish(from);
      if (finish === from) continue;
      Object.assign(m, {
        base: [round(finish.color.r, 5), round(finish.color.g, 5), round(finish.color.b, 5), round(finish.opacity, 4)],
        roughness: round(finish.roughness, 4), metallic: round(finish.metalness, 4), clearcoatRoughness: round(finish.clearcoatRoughness, 4),
        alpha: finish.transparent ? 'blend' : m.alpha,
        // (the glass drawn without depth, as parkedFinish draws it)
        ...(finish.depthWrite === false ? { depthWrite: false } : {}),
      });
    }
    // (the paint's darker levels under the car's tint: ParkedPaint tints a paint part over its own colour)
    shadeOver(model.materials);
    const file = PARKED_MODELS.file(source), parts = model.nodes[0].parts;
    files.set(file, writeFCMesh({ ...model, meta: { kind: 'parked', source } }));
    const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
    for (const q of parts) for (let i = 0; i < q.positions.length; i++) { low[i % 3] = Math.min(low[i % 3], q.positions[i]); high[i % 3] = Math.max(high[i % 3], q.positions[i]); }
    made.set(source, {
      // (the model's own size: how long and wide it is, and how far under its origin it reaches)
      box: { length: round(high[2] - low[2], 4), width: round(high[0] - low[0], 4), low: round(low[1], 4) },
      file, source, node: model.nodes[0].name, triangles: parts.reduce((t, q) => t + q.indices.length / 3, 0),
      // (the parts that take a car's tint: the node's parts whose material is the fleet's `paint`)
      paint: parts.map((q, i) => (model.materials[q.material]?.name === 'paint' ? i : -1)).filter((i) => i >= 0),
      // (each paint part's own colour where it is a darker level, for the traffic's far tier)
      shades: parts.map((q) => paintShade(model.materials[q.material])),
      // (the stop lamps' lenses, which the moving traffic lights: traffic-view.js buildCar's test of the material's name)
      tail: parts.map((q, i) => (model.materials[q.material]?.name?.startsWith(TRAFFIC_LAMPS.material) ? i : -1)).filter((i) => i >= 0),
    });
    return made.get(source);
  }
  if (fleet) {
    const models = {};
    for (const id of [...new Set(fleet.cars.map((c) => c.model))].sort()) {
      const sources = PARKED_MODELS.sources(id), entry = {};
      for (const tier of ['near', 'mid', 'far']) { if (!sources[tier]) continue; const { node, tail, box, shades, ...whole } = await wholeCar(sources[tier]); entry[tier] = whole; }
      models[id] = entry;
    }
    parked = { cars: fleet.cars.length, view: fleet.view, models };
  }
  // The neighbourhood's kerb cars drawn whole (KERB_WHOLE). The game draws the kerb cars nearest
  // its camera from the fleet's own models in place of the kit's box car (street-life/real-cars.js
  // mergeFleetModel: a kit body's model at its middle tier, the paint white under each car's own
  // colour, the glass dark and see-through, the car set on its wheels at y = 0 and fitted to its
  // parking space by its length). That is the car the parked fleet draws, so each kit body takes
  // its family's parked file; `length`, `width` and `low` are the model's own, for the fit and
  // the wheels. Not carried: the game takes these cars' glass and lamp meshes from the close-up
  // model, and gives its lamps one plain finish.
  const kerbView = { models: {} };
  for (const [type, id] of Object.entries(KERB_WHOLE.models).sort(([a], [b]) => (a < b ? -1 : 1))) {
    const { node, tail, box, shades, ...whole } = await wholeCar(PARKED_MODELS.sources(id).mid);
    if (!whole.paint.length || !(box.length > 0)) throw Error(`the kerb cars' ${type} (${id}) has no paint or no length`);
    kerbView.models[type] = { ...whole, ...box };
  }
  // The moving traffic (the cars themselves are the core's: trafficInfo). The game draws each in
  // its family's tiers with the car's own paint (waterfront/traffic-view.js buildCar: fleetPaint in
  // `v.paint`) and turns its wheels. Here the near and middle tiers are the family's own files with
  // their wheels kept as nodes, as the rivals' cars, their paint white under each car's colour (the
  // near file, the close-up model within 25 m, only where the family has one: family-models.js
  // vehicleFamilyTiers draws the middle model there otherwise); the far tier is the whole far car
  // the parked fleet draws. `tail`: the stop lamps' lenses, which the game lights while a car
  // brakes or stands (buildCar: the meshes whose material's name starts `light_taillight`, in every
  // tier that has them; the lightest far files have none). How bright is the drive's (trafficPacked).
  let trafficView = null;
  const moving = createDriveCore(slice, { traffic: true }).trafficInfo();
  if (moving) {
    const models = {};
    const keptTier = async (source, file) => {
      const model = await readModel(source, { keepNodes: true, vertexColours: true });
      for (const m of model.materials) {
        if (m.name !== 'paint') continue;
        const map = m.mrTex != null ? new Texture() : null;
        const finish = fleetPaint(new MeshPhysicalMaterial({ roughness: m.roughness, metalness: m.metallic, roughnessMap: map, metalnessMap: map, clearcoat: m.clearcoat, clearcoatRoughness: m.clearcoatRoughness }));
        Object.assign(m, { base: [1, 1, 1, 1], roughness: round(finish.roughness, 4), metallic: round(finish.metalness, 4), clearcoatRoughness: round(finish.clearcoatRoughness, 4) });
      }
      shadeOver(model.materials);
      files.set(file, writeFCMesh({ ...model, meta: { kind: 'traffic', source } }));
      const partsOf = (nodes, is) => nodes.flatMap((n) => n.parts.map((q, part) => (is(model.materials[q.material]?.name ?? '') ? { node: n.name, part, ...paintShade(model.materials[q.material]) } : null)).filter(Boolean));
      const tier = {
        file, source, triangles: model.nodes.reduce((sum, n) => sum + n.parts.reduce((t, q) => t + q.indices.length / 3, 0), 0),
        // (a darker level of the paint names its own colour, the game's vertex colours, which the car's goes over)
        paint: partsOf(model.nodes, (name) => name === 'paint'),
        tail: partsOf(model.nodes, (name) => name.startsWith(TRAFFIC_LAMPS.material)),
        wheels: model.nodes.filter((n) => /^wheel_[FR][LR]$/.test(n.name)).map((n) => ({ node: n.name, radius: round(n.matrix[13], 4), steer: /^wheel_F/.test(n.name) })),
      };
      if (!tier.paint.length || tier.wheels.length !== 4) throw Error(`the traffic's ${source} has no paint or not four wheels`);
      if (!tier.tail.length) throw Error(`the traffic's ${source} has no stop lamp lens`);
      return tier;
    };
    for (const id of [...new Set(moving.cars.map((c) => c.model))].sort()) {
      const sources = PARKED_MODELS.sources(id);
      const far = await wholeCar(sources.far);
      models[id] = {
        ...(sources.near ? { near: await keptTier(sources.near, `traffic-${id}-near.fcm`) } : {}),
        mid: await keptTier(sources.mid, `traffic-${id}.fcm`),
        far: { file: far.file, source: far.source, triangles: far.triangles, paint: far.paint.map((part) => ({ node: far.node, part, ...far.shades[part] })),
          tail: far.tail.map((part) => ({ node: far.node, part })), wheels: [] },
      };
      // (the close-up model's wheels where the middle model's are: a tier swap moves no wheel)
      if (models[id].near) for (const w of models[id].near.wheels) {
        const m = models[id].mid.wheels.find((v) => v.node === w.node);
        if (!m || Math.abs(m.radius - w.radius) > 0.01) throw Error(`the traffic's ${id}: the close-up model's ${w.node} is not the middle model's`);
      }
    }
    // The soft flare the game draws round each car's lit lamps (lamp-glow.mjs: taxi-lighting/glow.js
    // placed by fleet.js): each family's lamp anchors as the game's own refineFamily finds them on its
    // middle model, used for every tier as traffic-view.js does, and the flare's numbers and picture.
    const anchors = await familyLamps(Object.keys(models));
    for (const [id, lamps] of Object.entries(anchors)) {
      if (lamps.tail.length < 2 || lamps.head.length < 2) throw Error(`the traffic's ${id}: the game finds ${lamps.tail.length} stop and ${lamps.head.length} head lamps on its model`);
      models[id].lamps = { tail: lamps.tail, head: lamps.head };
    }
    const picture = glowPicture();
    files.set(LAMP_GLOW_PICTURE, Buffer.from(picture.bytes));
    // (the scene's fog as the running game has it, the weather's haze laid on: capture-sky.mjs)
    const glow = lampGlowRecord(DRIVE_WEATHER, { fogDensity: readSky()?.record.fogDensity ?? 0, picture });
    trafficView = { cars: moving.cars.length, view: moving.view, models, glow };
  }
  // The people on the pavements (export-people.mjs writes who they are and how each looks): the
  // game's humanoid figure for the body shapes they have, one mesh frame after another for the
  // walk, idle and talk clips (game-figures.mjs bakeFigures). The game poses that figure in its
  // vertex shader from animation textures; RealityKit has no custom vertex shaders on visionOS,
  // so the app shows the frame a person's clip is at. Who is in sight, in which tier and clip, is
  // the drive's (peoplePacked).
  let peopleView = null;
  const peopleFile = new URL(`visionos/FogCityVision/Resources/${id}.people.json`, root);
  const figures = existsSync(peopleFile) ? JSON.parse(readFileSync(peopleFile, 'utf8')).figures : null;
  if (figures) {
    const baked = await bakeFigures(figures.shapes);
    files.set(FIGURES_FILE, baked.file);
    peopleView = {
      file: FIGURES_FILE, sources: figures.sources, model: baked.header.model, shapes: figures.shapes, slots: figures.slots,
      clips: baked.header.clips, frames: baked.header.frames,
      lods: baked.header.lods.map((l) => ({ lod: l.lod, vertices: l.vertices, triangles: l.triangles })),
      material: FIGURE_MATERIAL,
    };
  }
  // The promenade's animals, drawn among the people: the dogs its dog walkers lead and the
  // pigeons of the Ferry Building's plaza (view.js), in the shapes the game draws them with;
  // where each is and its pose is the drive's (animalsPacked)
  let animalsView = null;
  if (figures) {
    const animals = await exportAnimals();
    files.set(animals.view.file, animals.file);
    animalsView = animals.view;
  }
  // The groups of people doing things together on Marina Green and in Golden Gate Park, in the
  // shapes the game draws them with (where each part is and its colour are the drive's: parkLifePacked)
  const parkLife = exportParkLife();
  files.set(parkLife.view.file, parkLife.file);
  // Marina Green's kites (where each flies and its turn are the drive's: kitesPacked)
  const kites = await exportKites(slice);
  files.set(kites.view.file, kites.file);
  // The Marina trail's riders on their bikes (where each bike is, its turn, its pedals' phase and its
  // wheels' roll are the drive's: trailBikes, from the record it is handed here)
  const trailLife = await exportTrailLife(slice);
  for (const [name, bytes] of trailLife.files) files.set(name, bytes);
  // The grass blades near the cab on the coastal meadows and Pier 39's beds: the game's own tufts near
  // the drive's streets (capture-turf-tufts.mjs), their leaf colours and the blades' finish (the app makes
  // the blades, as the game's field keeps them)
  const grass = exportGrass();
  if (!grass) throw new Error('no grass tufts: run node visionos/tools/capture-turf-tufts.mjs');
  for (const [name, bytes] of grass.files) files.set(name, bytes);
  // The coastal shader's darker thatch among those blades: the lawns' lattice and visible turf near the
  // streets, and the layer's materials (the app lays the layer over the lawn near the cab)
  const thatch = exportThatch({ coastal: city.coastal, segments: wayStreets(createDriveCore(slice).ways), radius: grass.view.spec.radius });
  for (const [name, bytes] of thatch.files) files.set(name, bytes);
  // The Bay's boats and the catamaran at the Ferry Building's float (where each floats and its turn
  // are the drive's: boatsPacked)
  const boats = exportBoats();
  files.set(boats.view.file, boats.file);
  // The air taxis over the city
  const airTaxis = exportAirTaxis();
  files.set(airTaxis.view.file, airTaxis.file);
  // The public art beside the course (which model of each piece shows is the drive's: publicArtPacked)
  const publicArt = slice.publicArt ? await exportPublicArt(slice) : null;
  if (publicArt) files.set(publicArt.view.file, publicArt.file);
  // The race's NOS bottles and the gate at its line
  let raceView = null;
  if (slice.race) {
    const art = readRaceArt();
    if (!art) throw new Error('no race art: run node visionos/tools/capture-race-art.mjs');
    const raceCore = createDriveCore(slice);
    const cells = exportCells(slice.race, art, raceCore), gate = exportGate(slice.race, raceCore, art);
    files.set(cells.view.file, cells.file);
    files.set(cells.view.glow.file, cells.glowFile);
    files.set(cells.view.glow.picture.file, cells.glowPicture);
    files.set(gate.view.file, gate.file);
    raceView = { rivals, rivalView, cell: cells.view, gate: gate.view };
    // (the course list's other courses: each its own gate and its cells' rings)
    const others = exportCourses(slice, raceCore, art);
    if (others.length) {
      raceView.courses = others.map((c) => ({ course: c.course, gate: c.gate.view, rings: c.rings }));
      for (const c of others) files.set(c.gate.view.file, c.gate.file);
    }
    const tags = exportTags(slice.race, art, FIELD_VIEW);
    files.set(tags.view.file, tags.file);
    raceView.tags = tags.view;
    const ghost = await exportGhost();
    files.set(ghost.view.file, ghost.file);
    raceView.ghost = ghost.view;
    // (the opening race's fans: the shapes the game draws them with; who stands where is the fans record's)
    const fans = exportFans();
    files.set(fans.view.file, fans.file);
    raceView.fans = fans.view;
    if (slice.race.arrows) {
      const arrows = exportArrows(slice.race, art);
      files.set(arrows.view.file, arrows.file);
      raceView.arrows = arrows.view;
    }
  }
  // Bay FM and the city guide (waterfront/radio.js, bay-fm): the slice's playlist and the guide's
  // lines for the places along it and its general lines, both hosts; copied so the app bundle carries only these.
  const audio = { radio: [], guide: {} };
  for (const t of slice.audio.bayFm.playlist) {
    const src = new URL(t.file, root);
    if (!existsSync(src)) throw Error(`Bay FM's ${t.title} has no file at ${t.file}`);
    const file = `audio/radio/${t.file.split('/').pop()}`;
    files.set(file, readFileSync(src));
    audio.radio.push({ title: t.title, file, level: t.level });
  }
  // The host's lines as the driver hears them: each recording through the game's radio tone
  // (capture-bay-fm-host.mjs), for the places along the course and the general lines, with how long
  // the game's audio decodes each to be (core/bay-fm.mjs runs the game's host on those lengths).
  const host = readBayFmHost();
  if (!host) throw new Error("no Bay FM host lines as heard in the cab: run node visionos/tools/capture-bay-fm-host.mjs");
  audio.guideSeconds = {};
  for (const { id } of slice.audio.bayFm.hosts) {
    audio.guide[id] = {};
    audio.guideSeconds[id] = {};
    for (const [line, info] of Object.entries(host.record.clips[id] ?? {})) {
      const file = `audio/guide/${id}/${line}.m4a`;
      files.set(file, host.files.get(`${id}/${line}`));
      audio.guide[id][line] = file;
      audio.guideSeconds[id][line] = info.seconds;
    }
  }
  // The recorded kerb and crash clips the core's 'sound' events name (waterfront/street-audio.js
  // fetches them as audio/<clip>.mp3 from public/), as the driver hears them: through the lowpass
  // the game's impact voice puts them through inside the cab (capture-cabin-contact.mjs).
  const cabin = readCabinContact();
  if (!cabin) throw new Error('no contact clips as heard in the cab: run node visionos/tools/capture-cabin-contact.mjs');
  audio.contact = {};
  for (const clip of CONTACT_CLIPS) {
    const bytes = cabin.files.get(clip);
    if (!bytes) throw new Error(`no clip as heard in the cab for the contact sound ${clip}: run node visionos/tools/capture-cabin-contact.mjs`);
    const file = `audio/contact/${cabin.record.clips[clip].file}`;
    files.set(file, bytes);
    audio.contact[clip] = file;
  }
  audio.contactShade = { ...cabin.record.shade, source: 'waterfront/contact-effects/voices.js' };
  // The sound bank's clips the headset plays as they are, sliced from the bank as the game slices it
  // (capture-sound-bank.mjs): the horn, the motor and road loops, the start beeps and the cues
  const bankClips = readSoundBank();
  if (!bankClips) throw new Error('no sound bank clips: run node visionos/tools/capture-sound-bank.mjs');
  audio.bank = { source: 'waterfront/sound-bank.mjs' };
  for (const id of BANK_CLIPS) {
    const bytes = bankClips.files.get(id);
    if (!bytes) throw new Error(`no sound bank clip ${id}: run node visionos/tools/capture-sound-bank.mjs`);
    files.set(`audio/bank/${id}.wav`, bytes);
    audio.bank[id] = `audio/bank/${id}.wav`;
  }
  // The NOS's own sounds, which nos-sound.mjs makes on the fly, rendered by it (capture-nos-sound.mjs):
  // the bang, the surge, the dry click, the purge, the jet's start and its loop; the core says when each plays
  const nosSounds = readNosSound();
  if (!nosSounds) throw new Error('no NOS sounds: run node visionos/tools/capture-nos-sound.mjs');
  audio.nos = { source: 'waterfront/nos-sound.mjs' };
  for (const id of NOS_SOUNDS) {
    const bytes = nosSounds.files.get(id);
    if (!bytes) throw new Error(`no NOS sound ${id}: run node visionos/tools/capture-nos-sound.mjs`);
    files.set(`audio/nos/${id}.wav`, bytes);
    audio.nos[id] = `audio/nos/${id}.wav`;
  }
  // The end of a race's three cues (finish/look.mjs TRIUMPH, PODIUM, HOME), rendered by the game's own
  // cue player (capture-finish-sounds.mjs, float WAV: the triumph's chord peaks over 1 before the bus);
  // the core's 'finish-show' event names the one to play (`score`), in the car
  const finishSounds = readFinishSounds();
  if (!finishSounds) throw new Error('no finish sounds: run node visionos/tools/capture-finish-sounds.mjs');
  audio.finish = { source: 'waterfront/finish/look.mjs' };
  for (const id of FINISH_SOUNDS) {
    const bytes = finishSounds.files.get(id);
    if (!bytes) throw new Error(`no finish sound ${id}: run node visionos/tools/capture-finish-sounds.mjs`);
    files.set(`audio/finish/${id}.wav`, bytes);
    audio.finish[id] = `audio/finish/${id}.wav`;
  }
  // The loops' cues (loop-sounds/score.mjs: the flow chain's ticks, lifts, losses and banks, and the other loops'),
  // rendered by the game's own cue player (capture-loop-sounds.mjs, float WAV); the core's loop cues name the clip
  // to play, `<id>-<p>`, in the car
  const loopSounds = readLoopSounds();
  if (!loopSounds) throw new Error('no loop sounds: run node visionos/tools/capture-loop-sounds.mjs');
  audio.loop = { source: 'waterfront/loop-sounds/score.mjs' };
  for (const clip of LOOP_SOUNDS) {
    const bytes = loopSounds.files.get(clip);
    if (!bytes) throw new Error(`no loop sound ${clip}: run node visionos/tools/capture-loop-sounds.mjs`);
    files.set(`audio/loop/${clip}.wav`, bytes);
    audio.loop[clip] = `audio/loop/${clip}.wav`;
  }
  // The getaway's chase (missions/chase/sounds.mjs HONK, SCREECH, BUMP), rendered by the game's own cue
  // player at each cue's own level (capture-chase-sounds.mjs); the core's 'street-sound' events name the
  // cue and give the level sound.js plays it at, so the app plays a clip at that level over `chaseLevel`'s
  const chaseSounds = readChaseSounds();
  if (!chaseSounds) throw new Error('no chase sounds: run node visionos/tools/capture-chase-sounds.mjs');
  audio.chase = { source: 'waterfront/missions/chase/sounds.mjs' };
  audio.chaseLevel = {};
  for (const id of CHASE_SOUNDS) {
    const bytes = chaseSounds.files.get(id);
    if (!bytes) throw new Error(`no chase sound ${id}: run node visionos/tools/capture-chase-sounds.mjs`);
    files.set(`audio/chase/${id}.wav`, bytes);
    audio.chase[id] = `audio/chase/${id}.wav`;
    audio.chaseLevel[id] = chaseSounds.record.clips[id].level;
  }
  // What is said out loud in the getaway (missions/lines.mjs LINES.getaway: the passenger, Bay FM's call),
  // the game's own recordings (voices/clips.js: assets/voices/<voice>/<lineId(text)>.mp3; Bay FM as the
  // core's speaker has it, host 'a'); the core's 'voice-line' events name the voice and the line's id
  audio.voices = {};
  for (const { mission, who, voice: own, text } of missionLines()) {
    if (mission !== 'getaway') continue;
    const voice = own ?? voiceFor(who, { host: 'a' }), id = lineId(text), from = new URL(`waterfront/assets/voices/${voice}/${id}.mp3`, root);
    if (!existsSync(from)) continue;
    files.set(`audio/voices/${voice}/${id}.mp3`, readFileSync(from));
    (audio.voices[voice] ??= {})[id] = `audio/voices/${voice}/${id}.mp3`;
  }
  if (!Object.keys(audio.voices.passenger ?? {}).length) throw new Error('no recorded passenger lines for the getaway (waterfront/assets/voices/passenger)');
  // The horn: the bank's recording street-audio.js loops while it is held, and how it plays it
  audio.horn = { file: audio.bank[HORN.clip], gain: HORN.gain, attack: HORN.attack, release: HORN.release, stop: HORN.stop, loop: HORN.loop, at: hornAt(cab), source: 'waterfront/street-audio.js' };
  // The people's footsteps: each recording at each walker's pitch, dulled as heard from the bonnet,
  // as the game's street audio plays them (capture-footsteps.mjs); the core's 'footstep' events name
  // the recording and the rate, and give the gain and the walker's feet.
  const steps = readFootsteps();
  if (!steps) throw new Error('no footsteps: run node visionos/tools/capture-footsteps.mjs');
  audio.footsteps = { clips: [], cutoff: STEP_CUTOFF, source: 'waterfront/promenade/footsteps.mjs' };
  for (const variant of STEP_VARIANTS) for (let pitch = 0; pitch < STEP_PITCHES; pitch++) {
    const name = stepClip(variant, pitch), bytes = steps.files.get(name), info = steps.record.clips[name];
    if (!bytes) throw new Error(`no rendered footstep ${name}: run node visionos/tools/capture-footsteps.mjs`);
    const file = `audio/steps/${info.file}`;
    files.set(file, bytes);
    audio.footsteps.clips.push({ clip: info.clip, rate: info.rate, file });
  }
  // The cable cars' bell, their wheels' clatter and the cable's hum, which the game synthesises
  // (waterfront/cable-car/audio.js): as rendered from its code (capture-cable-sounds.mjs), heard on
  // the source; the app gives each the game's earshot from its eye (audio-rules.mjs) and plays the
  // bell's strikes and the clatter's axles as frame() spaces them (`play`).
  if (slice.cableCars) {
    const sounds = readCableSounds();
    if (!sounds) throw new Error('no cable car sounds: run node visionos/tools/capture-cable-sounds.mjs');
    const put = (name) => {
      const info = sounds.record.clips[name], bytes = sounds.files.get(name);
      if (!info || !bytes) throw new Error(`no rendered cable car sound ${name}: run node visionos/tools/capture-cable-sounds.mjs`);
      const file = `audio/cable/${info.file}`;
      files.set(file, bytes);
      return file;
    };
    audio.cable = {
      source: sounds.record.source, bell: put('bell'), clacks: Array.from({ length: CLACK_TAKES }, (_, k) => put(`clack-${k}`)), hum: put('hum'),
      play: sounds.record.play,
    };
  }
  // A sign or a cone going over, and the splash of a cab going into the bay, which the game
  // synthesises: its own recipes as rendered from its code (capture-contact-synth.mjs), the knock
  // one clip for each step of the strike's speed.
  const synth = readContactSynth();
  for (const clip of RENDERED_CLIPS) {
    const bytes = synth?.files.get(clip);
    if (!bytes) throw new Error(`no rendered clip for the contact sound ${clip}: run node visionos/tools/capture-contact-synth.mjs`);
    const file = `audio/contact/${synth.record.clips[clip].file}`;
    files.set(file, bytes);
    audio.contact[clip] = file;
  }
  // The grind of the cab sliding along something (drive-core.mjs GRIND): its loops in the order the
  // frame's grindClip counts them (1 + the index here), and how the game's voice fades one out when
  // the grind ends (`fade`, the time constant, stopped after `stop` s) or changes material (`swap`).
  audio.grind = { clips: [...GRIND_CLIPS], knocks: [...KNOCK_CLIPS], fade: GRIND.fade, stop: GRIND.stop, swap: GRIND.swap, source: 'waterfront/contact-effects/voices.js' };
  // The work zone's cones (drive-core.mjs CONES): the game's cone model whole, as roadside.js
  // clones it for each; the core's 'cone' events say where each one is.
  const coneModel = await readModel(CONE_MODEL);
  files.set('traffic-cone.fcm', writeFCMesh({ ...coneModel, meta: { kind: 'cone' } }));
  const cones = {
    file: 'traffic-cone.fcm', source: CONE_MODEL, count: CONES.at.length,
    triangles: coneModel.nodes.reduce((sum, n) => sum + n.parts.reduce((t, q) => t + q.indices.length / 3, 0), 0),
  };
  // The trash a struck bin spills (knockables/spill-view.js): where each piece lies is the drive's ('spill' events)
  const spill = exportSpill();
  files.set(spill.view.file, spill.file);
  // The Marina run club's truck, boards, towel and bottles (run-club.js): where each stands or lies is the drive's ('knock' events)
  const runClub = await exportRunClub(slice);
  files.set(runClub.view.file, runClub.file);
  // A taxi shift's stop and chevrons (markers.js): where each is is the drive's (fareMarks)
  const fareMarks = exportFareMarks();
  files.set(fareMarks.view.file, fareMarks.file);
  // The playground's markers (playground/view.js): where each is is the drive core's (playgroundInfo), how each shows the kit's (PlaygroundMarks)
  const badges = readBadges();
  if (!badges) throw new Error('no playground badges: run node visionos/tools/capture-playground-badges.mjs');
  const playground = exportPlayground(createDriveCore(slice), badges);
  if (playground) files.set(playground.view.file, playground.file);
  // The cover of a change of place ("Start now" from the list after a race, playground/hop.js): the start's poster, the place's
  // name and the bar, in hop.js's colours; when it stands and fades is the drive's (playgroundText's hop)
  const hop = playground ? hopCover() : null;
  if (hop) files.set(hop.view.poster, hop.bytes);
  // The splash where the cab goes into the bay (water-crash-view.js): when and where is the drive's ('water' events, the frame's waterAge)
  const waterSplash = exportWaterSplash();
  files.set(waterSplash.view.file, waterSplash.file);
  // The race's smoke, rubber, sparks and flames (race/fx.js): what and where is the drive's (raceFx readings)
  const raceFx = exportRaceFx();
  for (const [name, bytes] of raceFx.files) files.set(name, bytes);
  // The F line's two streetcars in the median (waterfront/streetcar)
  const streetcar = exportStreetcar();
  files.set(streetcar.view.file, streetcar.file);
  // The Powell–Hyde cable cars, which the race crosses at Hyde & Bay (waterfront/cable-car)
  const cableCars = await exportCableCars(slice);
  if (cableCars) files.set(cableCars.view.file, cableCars.file);
  // The fare's rider seated beside the driver while aboard (waterfront/occupants); whose look the
  // rider has is the drive's (the frame's riderLook)
  const seatedRider = await exportRiders(cabNode.extras.cabin, figures ? JSON.parse(readFileSync(peopleFile, 'utf8')).count : 0, figures?.riders?.length ?? 0);
  for (const [name, bytes] of seatedRider.files) files.set(name, bytes);
  // The people nearest the cab as the game's skinned bodies (view.js's near tier), in the riders' bodies
  const nearBodies = figures ? await exportNearBodies(seatedRider.view, seatedRider.files) : null;
  for (const [name, bytes] of nearBodies?.files ?? []) files.set(name, bytes);
  // The fare's rider getting in and out of the cab on that body (waterfront/boarding)
  const boarding = figures ? await exportBoarding(seatedRider.view, seatedRider.files, cabNode.extras.cabin) : null;
  for (const [name, bytes] of boarding?.files ?? []) files.set(name, bytes);
  // Street props (the core's obstacles, which it may topple) on the game's ground
  const world = restoreWorld(slice);
  const props = slice.props.map((p) => ({ id: p.id, kind: p.kind, x: p.x, y: round(meshGroundHeight(world, p.x, p.z) ?? 0, 3), z: p.z, ...(p.height ? { height: p.height } : {}) }));
  // The drive weather's light as the game has it once the look has laid its time of day over the
  // presets (look/index.js applyDay, before main.js makes the atmosphere: the clear look's 16:30 sun,
  // the bay's deep colour), and its sky in that day (capture-sky.mjs)
  const preset = await skyDay(DRIVE_WEATHER);
  const sky = readSky();
  if (!sky) throw new Error('no sky picture: run node visionos/tools/capture-sky.mjs');
  if (JSON.stringify(sky.record.sun) !== JSON.stringify({ azimuth: preset.sun.azimuth, elevation: preset.sun.elevation, color: preset.sun.color, intensity: preset.sun.intensity }))
    throw new Error('the sky picture was drawn with another sun than the look\'s: run node visionos/tools/capture-sky.mjs');
  // The game's light beside the sun round the sphere, which the app lights its world from (sky-light.mjs)
  const lightWhy = lightStale();
  if (lightWhy) throw new Error(`the sky's light picture is stale (${lightWhy}): run node visionos/tools/sky-light.mjs`);
  const light = readLight();
  // How far ahead the sun's shadows reach, as the game's look fits its one shadow map to what the
  // camera sees (look/index.js applyShadow: shadow-fit.js shadowReach for the camera's height over
  // the ground, the weather's multiplier on it, never under 30 m), for the driver's eye in the cab
  const shadowLook = lookSettings(LOOK_LEVEL), eyeHeight = round(driverEyes.eye[1], 2);
  const sunShadow = {
    source: 'waterfront/look/index.js applyShadow with look/settings.js and shadow-fit.js shadowReach', lookLevel: LOOK_LEVEL, eyeHeight,
    reach: round(Math.max(30, shadowReach(shadowLook.shadow, eyeHeight) * (weatherLook(shadowLook, DRIVE_WEATHER).shadowReach ?? 1)), 2),
  };
  // The rear door the rider's boarding swings, and its sounds
  const door = cabDoor(cab, cabNode.extras.cabin, files);
  const hashes = Object.fromEntries([...files.entries()].map(([name, bytes]) => [name, sha256(bytes)]));
  const scene = {
    format: SCENE_FORMAT,
    formatVersion: SCENE_FORMAT_VERSION,
    slice: { id: slice.sliceId, version: slice.sliceVersion },
    sceneVersion: sha256(JSON.stringify(hashes)).slice(0, 16),
    exporter: 'visionos/tools/export-scene.mjs',
    city: { file: 'city.fcm', materials: city.materials, chunks: city.chunks, chunkM: CITY_CHUNK_M, drawM: CITY_DRAW_M, detailM: CITY_DETAIL_M, seaGround: city.seaGround, shoreBlend: city.shoreBlend, groundEdits: city.groundEdits, asphalt: city.asphalt, paving: city.paving, sidewalks: city.sidewalks, roadWear: city.roadWear, bikeLane: city.bikeLane, groundCover: city.groundCover, coastalGround: city.coastalGround, parkGround: city.parkGround, roadPaint: city.roadPaint, roadAir: city.roadAir, facades: city.facades, gameModels: city.gameModels, buildingCuts: city.buildingCuts },
    sideCurbs: sideCurbs.view,
    roadPatches: city.patches.view,
    ...(farLand ? { farLand: farLand.view } : {}),
    ...(farCity ? { farCity: farCity.view } : {}),
    bay: bay.view,
    landmarks,
    cab: {
      file: 'cab.fcm', source: CAB_MODEL,
      eye: driverEyes.eye.map((v) => round(v, 4)),
      eyes: { source: 'waterfront/occupants', right: driverEyes.right.map((v) => round(v, 4)), left: driverEyes.left.map((v) => round(v, 4)) },
      cabin: cabNode.extras.cabin,
      door,
      lengthM: cabNode.extras.lengthM, wheelbaseM: cabNode.extras.wheelbaseM,
      steeringWheel: cab.nodes.find((n) => n.name === 'steering_wheel')?.extras ?? null,
      wheels: cab.nodes.filter((n) => /^wheel_/.test(n.name)).map(wheelNode),
    },
    atmosphere: {
      weather: DRIVE_WEATHER, source: 'waterfront/art/presets.js with look/day.js applyDay (the look\'s time of day)', day: preset.day,
      sun: preset.sun, sunShadow, hemi: preset.hemi, envIntensity: preset.envIntensity,
      water: preset.water, fog: preset.fog,
      sky: { image: SKY_IMAGE, sha256: sha256(sky.bytes), source: 'visionos/tools/capture-sky.mjs: waterfront/art/sky.js in the look\'s day' },
      // (`scale`: the picture's light for one unit of the game's, so 1 / scale lights a three.js page
      // as the game is lit; `sunLook`: the look's multiplier on the sun, look/index.js)
      light: { image: LIGHT_IMAGE, sha256: sha256(light.bytes), source: 'visionos/tools/sky-light.mjs: the game\'s hemisphere light and street reflection map (atmosphere.js, main.js, vehicle.js) with the look\'s multipliers', scale: light.record.picture.scale, sunLook: light.record.sun.look },
    },
    audio,
    props,
    parked,
    kerb: kerbView,
    traffic: trafficView,
    people: peopleView,
    animals: animalsView,
    parkLife: parkLife.view,
    kites: kites.view,
    trailLife: trailLife.view,
    grass: grass.view,
    thatch: thatch.view,
    boats: boats.view,
    airTaxis: airTaxis.view,
    ...(publicArt ? { publicArt: publicArt.view } : {}),
    cones,
    spill: spill.view,
    runClub: runClub.view,
    fare: fareMarks.view,
    ...(playground ? { playground: playground.view } : {}),
    ...(hop ? { hop: hop.view } : {}),
    streetcars: streetcar.view,
    ...(cableCars ? { cableCars: cableCars.view } : {}),
    rider: seatedRider.view,
    ...(nearBodies ? { nearBodies: nearBodies.view } : {}),
    ...(boarding ? { boarding: boarding.view } : {}),
    waterSplash: waterSplash.view,
    raceFx: raceFx.view,
    race: raceView,
    files: hashes,
  };
  return { scene, files, conformed: city.conformed };
}

/** Whether the scene on disk is the one scene.json records: every file it names, with its hash. */
export function sceneOnDisk(id = 'embarcadero') {
  const dir = SCENE_DIR(id), file = new URL('scene.json', dir);
  if (!existsSync(file)) return false;
  const scene = JSON.parse(readFileSync(file, 'utf8'));
  if (scene.format !== SCENE_FORMAT) return false;
  return Object.entries(scene.files).every(([name, hash]) => { const url = new URL(name, dir); return existsSync(url) && sha256(readFileSync(url)) === hash; });
}

export async function writeScene(id = 'embarcadero') {
  const { scene, files } = await exportScene(id);
  const dir = SCENE_DIR(id);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  for (const [name, bytes] of files) {
    mkdirSync(new URL('.', new URL(name, dir)), { recursive: true });
    writeFileSync(new URL(name, dir), bytes);
  }
  writeFileSync(new URL('scene.json', dir), JSON.stringify(scene, null, 1) + '\n');
  return scene;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const id = process.argv.find((a) => !a.startsWith('-') && a !== process.argv[0] && a !== process.argv[1]) ?? 'embarcadero';
  if (process.argv.includes('--on-disk')) {
    const whole = sceneOnDisk(id);
    console.log(whole ? `scene ${id} is on disk as recorded` : `scene ${id} is not on disk as scene.json records it: run node visionos/tools/export-scene.mjs`);
    process.exit(whole ? 0 : 1);
  } else if (process.argv.includes('--check')) {
    const { scene } = await exportScene(id);
    const file = new URL('scene.json', SCENE_DIR(id));
    const committed = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
    if (committed?.sceneVersion !== scene.sceneVersion) {
      console.error(`scene ${id} is stale: committed ${committed?.sceneVersion ?? 'none'}, fresh ${scene.sceneVersion}. Run node visionos/tools/export-scene.mjs`);
      process.exit(1);
    }
    // (sceneVersion hashes the files only: what scene.json itself says, such as how many cars the
    // drive parks, which the app checks before it draws them, must be the fresh export's too)
    if (readFileSync(file, 'utf8') !== JSON.stringify(scene, null, 1) + '\n') {
      const fresh = JSON.parse(JSON.stringify(scene));
      const stale = Object.keys({ ...committed, ...fresh }).filter((k) => JSON.stringify(committed[k]) !== JSON.stringify(fresh[k]));
      console.error(`scene ${id}: scene.json is stale (its files are current; it differs in ${stale.join(', ')}). Run node visionos/tools/export-scene.mjs`);
      process.exit(1);
    }
    console.log(`scene up to date ${scene.sceneVersion}`);
  } else {
    const t0 = Date.now();
    const scene = await writeScene(id);
    console.log(`wrote ${fileURLToPath(SCENE_DIR(id))} ${scene.sceneVersion} in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    for (const [name] of Object.entries(scene.files)) if (!name.startsWith('audio/')) console.log(' ', name, (readFileSync(new URL(name, SCENE_DIR(id))).length / 1e6).toFixed(2), 'MB');
    console.log('  audio', Object.keys(scene.files).filter((n) => n.startsWith('audio/')).length, 'files');
  }
}
