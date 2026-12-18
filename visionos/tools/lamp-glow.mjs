// The soft flare the web game draws round a moving car's lit lamps (waterfront/taxi-lighting/glow.js,
// placed by fleet.js createFleetLighting update for every car traffic-view.js adopts).
//
// The game: one additive point a lamp, `lampSize * spread` metres across on the screen (its
// gl_PointSize is that size over the distance, held to 2..420 px), at the lamp's anchor 3 cm out
// along the lamp's normal and drawn up to 22 cm nearer the camera; its light is the lamp's colour
// times `level * facing * gain * (1 - .55 fog)` times a soft round profile. The anchors are fleet.js
// `anchors`: the lens meshes' bulbs (lens.js lensBulbs) of each lamp role (fleet-materials.js
// classifyFamily) on each side, averaged by area, worked out once a family's middle model is loaded
// (refineFamily) and used for every tier (traffic-view.js buildCar). A stop lamp's level is
// `.2 tail (1 - brake) + brake` from the car's filament levels, a headlamp's `.55` times the
// weather's head level; the weather's `glow` and `spread` scale every flare (conditions.mjs
// WEATHER_LAMPS: on the clear afternoon a tail lamp is dark, so only braking lights a flare, and
// headlamps glow at a tenth).
//
// Here the anchors come from the game's own code: refineFamily run in Node on each family's middle
// model (its pictures left out, which the anchors do not read). The numbers inside fleet.js's and
// glow.js's functions are written out below; the drift guard pins those lines.
import { readFileSync } from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { refineFamily } from '../../waterfront/taxi-lighting/fleet.js';
import { GLOW_COLORS } from '../../waterfront/taxi-lighting/glow.js';
import { WEATHER_LAMPS, FLEET_EMISSIVE } from '../../waterfront/taxi-lighting/conditions.mjs';
import { streetModel } from '../../waterfront/street-vehicles.mjs';
import { sportsVehicles } from '../../waterfront/street-vehicles.mjs';

const root = new URL('../../', import.meta.url);
export const LAMP_GLOW_SOURCE = 'waterfront/taxi-lighting/glow.js createGlow, fleet.js createFleetLighting (anchors from refineFamily)';

/** fleet.js and glow.js, number for number (drift-guard.spec-node.mjs pins their lines). */
export const LAMP_GLOW = Object.freeze({
  /** adopt: a tail anchor's size, a headlamp's (metres, before the weather's spread) */
  size: Object.freeze({ tail: 0.3, head: 0.42 }),
  /** update: each glow 3 cm out along the lamp's normal */
  liftM: 0.03,
  /** update: a stop lamp's level `stopShare * tail * (1 - brake) + brake`; a headlamp's `headShare * headLevel` */
  stopShare: 0.2, headShare: 0.55,
  /** update: a glow under this level is not drawn */
  minLevel: 0.01,
  /** createGlow's default pull toward the camera (metres, at most half the distance) */
  pullM: 0.22,
  /** the vertex shader: facing = smoothstep(facing[0], facing[1], n . toEye); a = level * facing * gain * (1 - fog * fogShare) */
  facing: Object.freeze([-0.05, 0.5]), fogShare: 0.55,
  /** gl_PointSize held to these pixels; a point under `minAlpha` is not drawn */
  px: Object.freeze([2, 420]), minAlpha: 0.004,
  /** the fragment shader: g = (a0 exp(-r2 k0) + a1 exp(-r2 k1)) (1 - r2), r2 the square of the distance from the middle over the radius */
  profile: Object.freeze([Object.freeze([0.85, 10]), Object.freeze([0.2, 3])]),
});

/** The flare's profile at r2 (the square of the distance from its middle over its radius; nothing from 1). */
export function glowProfile(r2, look = LAMP_GLOW) {
  if (!(r2 < 1)) return 0;
  return look.profile.reduce((s, [a, k]) => s + a * Math.exp(-r2 * k), 0) * (1 - r2);
}

/** The profile as a square picture, one byte a texel (top row first), its brightest texel at `peak` of 255. */
export function glowPicture(size = 64, look = LAMP_GLOW) {
  const peak = glowProfile(0, look), bytes = new Uint8Array(size * size);
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const x = (2 * (i + 0.5)) / size - 1, y = (2 * (j + 0.5)) / size - 1;
    bytes[j * size + i] = Math.round((255 * glowProfile(x * x + y * y, look)) / peak);
  }
  return { width: size, height: size, peak, bytes };
}

/**
 * The flare of one lamp as the game's shader lights it: `level` the lamp's (fleet.js update), `normal`
 * and `toEye` (from the glow to the eye) in one frame, `distance` from the eye, `weather` the lamps'
 * weather (conditions.mjs), `fogDensity` the scene's FogExp2 density. The light's share at the
 * flare's middle is `alpha * profile(0)`.
 */
export function glowAlpha({ level, normal, toEye, distance, weather, fogDensity = 0 }, look = LAMP_GLOW) {
  const len = Math.hypot(...toEye) || 1, n = Math.hypot(...normal) || 1;
  const dot = (normal[0] * toEye[0] + normal[1] * toEye[1] + normal[2] * toEye[2]) / (len * n);
  const t = Math.min(1, Math.max(0, (dot - look.facing[0]) / (look.facing[1] - look.facing[0])));
  const facing = t * t * (3 - 2 * t);
  const d = Math.max(0.2, distance);
  const fog = 1 - Math.exp(-fogDensity * fogDensity * d * d);
  return level * facing * weather.glow * (1 - look.fogShare * fog);
}

/** A stop lamp's flare level from the car's filament levels (fleet.js update). */
export const stopLevel = (tail, brake, look = LAMP_GLOW) => look.stopShare * tail * (1 - brake) + brake;

/**
 * A stop lamp's flare level from its lens's glow as the drive core tells it (stopTail of the car's
 * tail and brake levels, FLEET_EMISSIVE), the tail level being the weather's: as the app's
 * LampGlow.stopLevel(lens:) works it back (the core starts every car's tail at the weather's level
 * and its filament's target is the weather's, so only the brake is read from the glow).
 */
export function stopFromLens(glow, record) {
  const t = record.weather.tail, lit = t * record.emissive.tail, span = record.emissive.brake - lit;
  const brake = span > 0 ? Math.min(Math.max((glow - lit) / span, 0), 1) : 0;
  return record.stopShare * t * (1 - brake) + brake;
}

async function loadRoot(id) {
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  const doc = await io.read(new URL(`public/models/waterfront-fleet/${id}.glb`, root).pathname);
  // (the anchors read the meshes and their materials' names, not their pictures, which Node cannot decode)
  for (const t of doc.getRoot().listTextures()) t.dispose();
  const bytes = await io.writeBinary(doc);
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const gltf = await new Promise((ok, no) => new GLTFLoader().parse(buffer, '', ok, no));
  // (family-models.js decoded: the node named after the family, else the scene)
  return gltf.scene.getObjectByName(id) ?? gltf.scene;
}

const specOf = (id) => streetModel(id) ?? sportsVehicles.find((s) => s.id === id);

/**
 * Each family's lamp anchors as the game's fleet lighting finds them on its middle model
 * (refineFamily): `{ tail: [{ centre, normal }], head: [...] }`, in the family root's frame, which
 * the game lays on the car's own frame (traffic-view.js: the tiers' group takes the middle tier's
 * anchors). Also whether that root stands at the model's origin (`placed`: its own matrix is the
 * identity, so the frame is the model file's).
 */
export async function familyLamps(ids) {
  const out = {};
  for (const id of ids) {
    const spec = specOf(id);
    if (!spec) throw new Error(`no street vehicle spec for the family ${id}`);
    const family = await loadRoot(id);
    const lamps = refineFamily(family, spec);
    family.updateMatrixWorld(true);
    const placed = family.matrixWorld.elements.every((v, i) => Math.abs(v - (i % 5 === 0 ? 1 : 0)) < 1e-9);
    const plain = (list) => list.map((a) => ({ centre: a.centre.map((v) => +v.toFixed(5)), normal: a.normal.map((v) => +v.toFixed(5)) }));
    out[id] = { tail: plain(lamps.tail), head: plain(lamps.head), placed };
  }
  return out;
}

/** The record scene.json carries for the app (beside the traffic's models), for `weather` (DRIVE_WEATHER). */
export function lampGlowRecord(weatherId, { fogDensity = 0, picture = glowPicture() } = {}) {
  const weather = WEATHER_LAMPS[weatherId];
  if (!weather) throw new Error(`no lamp weather ${weatherId}`);
  return {
    source: LAMP_GLOW_SOURCE,
    weather: { id: weatherId, ...weather },
    colours: { tail: [...GLOW_COLORS.red], head: [...GLOW_COLORS.white] },
    size: { ...LAMP_GLOW.size },
    liftM: LAMP_GLOW.liftM, pullM: LAMP_GLOW.pullM,
    stopShare: LAMP_GLOW.stopShare, headShare: LAMP_GLOW.headShare, minLevel: LAMP_GLOW.minLevel,
    facing: [...LAMP_GLOW.facing], fogShare: LAMP_GLOW.fogShare, fogDensity,
    px: [...LAMP_GLOW.px], minAlpha: LAMP_GLOW.minAlpha,
    // (the stop lamp lens's glow as the core tells it, stopTail(tail, brake, FLEET_EMISSIVE.tail, .brake): the brake level is read back from it)
    emissive: { tail: FLEET_EMISSIVE.tail, brake: FLEET_EMISSIVE.brake },
    picture: { file: LAMP_GLOW_PICTURE, width: picture.width, height: picture.height, peak: +picture.peak.toFixed(6) },
  };
}
export const LAMP_GLOW_PICTURE = 'lamp-glow.alpha';

/** The text of a game file, for the drift guard. */
export const gameText = (path) => readFileSync(new URL(path, root), 'utf8');
