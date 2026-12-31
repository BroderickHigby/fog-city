// The opening race's fans, as the web game cheers them on (waterfront/race/fans-view.js createFans,
// drawn by race/index.js drawFans): the cast the game plans along the course's kerbs
// (export-fans.mjs writes it, with each fan's look, from the game's own modules), and every tick the
// race cheers, those nearest the cab within the view's reach posed by the game's own fanPose and
// solvePose. The app draws each posed fan as the game's Figures.person does (its torso, hips, head,
// hair, limbs, balls and shoes, each one of the shapes export-scene.mjs takes from the game's
// Figures, in the colour the look gives it: the kit's FanFigure, a Swift copy of person under a
// drift guard, held to the game's own person by a fixture), and the cardboard signs as the view
// holds them up. (person runs in the app, not here: it is most of the work, and here it would run
// in JavaScriptCore without a JIT.)
//
// The view's own numbers and lines that the drive follows (createFans's budget and reach, member,
// holdCard, the cheering rule of race/index.js drawFans) are page code, copied here under a drift
// guard (FANS_VIEW_LINES in visionos/tests/drift-guard.spec-node.mjs).
//
// What the drive leaves out of the view: its camera's frustum (the headset looks all round, so the
// nearest are drawn whichever way the rider looks; nearness is from the cab, not the camera), the
// skinned bodies it swaps in for the nearest few within 32 m (all are figures here), their contact
// shadows, and main.js footSupportHeight under their feet (a fan stands on the stone top the plan
// found under them, which on this course is where the game's floor puts them too).
import { fanPose, furnitureBlocksFans, SIGNS } from '../../waterfront/race/fans.mjs';
import { bodyDims, solvePose } from '../../waterfront/park-life/rig.mjs';

export const FANS_FORMAT = 'fog-city-vision-fans';
export const FANS_FORMAT_VERSION = 1;

/** planFans's actions, in the order the record numbers them. */
// (since Dec 30 planFans points where it danced the robot: "its arms held out in front, hands hanging, read as zombies")
export const FAN_ACTIONS = Object.freeze(['wave', 'cheer', 'clap', 'airGuitar', 'point', 'raiseRoof', 'sign']);
/** The colours of a look (figures.js lookFor) the record keeps for each fan, as places in its palette. */
export const FAN_LOOK = Object.freeze(['skin', 'hair', 'torso', 'sleeve', 'pants', 'shoes']);
/** The look's switches, as bits of a fan's `flags` (print: the look comes from a print, near-bodies.js parkPrint). */
export const FAN_FLAGS = Object.freeze({ skirt: 1, shorts: 2, shortSleeve: 4, skates: 8, print: 16 });
/** A fan's numbers in the record, in order. */
export const FAN_COLUMNS = Object.freeze(['x', 'y', 'z', 's', 'heading', 'side', 'seed', 'action', 'sign', 'height', 'build', 'style', 'flags', ...FAN_LOOK]);

/**
 * fans-view.js createFans: how many fans are drawn and how far (`const budget = light ? 32 : 60,
 * reach = light ? 83 : 132;`, light on a low setting or a coarse pointer), the height of the sphere
 * it tests round each one (`sphere.center.set(f.x, f.y + 1.25, f.z)`), and the skinned bodies'
 * distance (`visible.filter(f => f.distance < (light ? 25 : 32))`, not carried).
 */
export const FAN_VIEW = Object.freeze({
  full: Object.freeze({ budget: 60, reach: 132, skinned: 32 }),
  light: Object.freeze({ budget: 32, reach: 83, skinned: 25 }),
  centre: 1.25,
});

/**
 * race/index.js drawFans: the fans cheer in the race's phases (ACTIVE) on the opening course, and
 * after a paid finish while the viewer is within finishM of the line (`atFinish`).
 */
export const FAN_CHEER = Object.freeze({ phases: Object.freeze(['grid', 'countdown', 'racing', 'banner', 'result']), finishM: 172 });

/**
 * fans-view.js makeCard and holdCard: a card for each slogan, drawn on a 512 x 256 canvas (its
 * paper by the slogan's place in SIGNS, a border, the two lines in heavy type), on a plane
 * 1.06 x .53 m lifted .21 m so its lower edge is at the hands, with a plain cardboard back; held
 * between the wrists, .043 m in front of them.
 */
export const FAN_CARD = Object.freeze({
  canvas: Object.freeze([512, 256]),
  paper: Object.freeze(['#ffe065', '#fc9882', '#80e2d1', '#fff1d7']),
  ink: '#191c2c',
  line: 7,
  border: Object.freeze([12, 12, 488, 232]),
  font: Object.freeze({ weight: 900, px: 98, family: 'sans-serif' }),
  centre: 256,
  baseline: 111,
  leading: 106,
  maxWidth: 451,
  size: Object.freeze([1.06, 0.53]),
  lift: 0.21,
  back: '#b89564',
  ahead: 0.043,
});

/**
 * The parts Figures.person draws, as the kit's FanFigure numbers them (figures.js `this.m`, its
 * shapes in the scene's fans file).
 */
export const FAN_PARTS = Object.freeze(['torso', 'hips', 'skirt', 'head', 'hair0', 'hair1', 'hair2', 'limb', 'ball', 'shoe', 'skate']);
/**
 * fansPacked(): for each fan drawn, the nearest first, a row of FAN_ROW numbers: FAN_HEAD, the
 * numbers of its body that person reads (FAN_BODY: bodyDims's), then its joints as solvePose gives
 * them (FAN_JOINTS: P, the pelvis's, chest's and head's turns as nine numbers each, row by row, and
 * the other joints' places, in the fan's own frame). `card` is the slogan's place in SIGNS when this
 * fan holds the card (-1 otherwise), then where its centre is and how it turns (holdCard's YXZ
 * angles: yaw about the vertical, then roll); `y` is where the fan stands (the view's wy).
 */
export const FAN_HEAD = Object.freeze(['fan', 'x', 'y', 'z', 'heading', 'card', 'cardX', 'cardY', 'cardZ', 'cardYaw', 'cardRoll', 'distance']);
export const FAN_BODY = Object.freeze(['H', 'girth', 'torso', 'headR', 'ankleY', 'footLen']);
export const FAN_JOINTS = Object.freeze([['P', 3], ['Rp', 9], ['Rc', 9], ['Rh', 9], ...['hipL', 'hipR', 'neck', 'shL', 'shR', 'head', 'elL', 'elR', 'wrL', 'wrR', 'knL', 'knR', 'anL', 'anR', 'toL', 'toR'].map((k) => [k, 3])]);
export const FAN_ROW = FAN_HEAD.length + FAN_BODY.length + FAN_JOINTS.reduce((n, [, k]) => n + k, 0);

/** The record (or its JSON text) back as the game's cast: planFans's fans with their slot and look. */
export function restoreFans(given) {
  let record = given;
  if (typeof record === 'string') { try { record = JSON.parse(record); } catch { record = null; } }
  if (!record || record.format !== FANS_FORMAT || record.formatVersion !== FANS_FORMAT_VERSION || !Array.isArray(record.fans)) return null;
  const col = Object.fromEntries((record.columns ?? FAN_COLUMNS).map((k, i) => [k, i]));
  // (each colour of the palette one array: a part's colour is known by which array the look hands Figures.put)
  const palette = (record.colours ?? []).map((c) => Object.freeze([c[0], c[1], c[2]]));
  const fans = record.fans.map((row, slot) => {
    const at = (k) => row[col[k]];
    const flags = at('flags') | 0;
    const look = {
      ...Object.fromEntries(FAN_LOOK.map((k) => [k, palette[at(k)]])),
      style: at('style'),
      skirt: Boolean(flags & FAN_FLAGS.skirt), shorts: Boolean(flags & FAN_FLAGS.shorts), shortSleeve: Boolean(flags & FAN_FLAGS.shortSleeve),
      skates: Boolean(flags & FAN_FLAGS.skates), print: flags & FAN_FLAGS.print ? true : null,
    };
    return {
      x: at('x'), y: at('y'), z: at('z'), s: at('s'), heading: at('heading'), side: at('side'), seed: at('seed'),
      action: FAN_ACTIONS[at('action')], sign: at('sign') >= 0 ? SIGNS[at('sign')] : null, slot,
      height: at('height'), build: at('build'), look, d: null,
    };
  });
  return { fans, palette, signs: record.signs ?? SIGNS };
}

/**
 * fans-view.js holdCard (FANS_VIEW_LINES holds it): the card's lower edge follows both wrists,
 * including the tilt when one arm dips. `e`: where the fan stands (wx, wy, wz) and faces (wh).
 * Returns the card's place and its YXZ turn ([0, yaw, roll]: the view sets x to 0).
 */
export function holdCard(e, { wrL: l, wrR: r }) {
  const x = (l[0] + r[0]) / 2, z = (l[2] + r[2]) / 2 - FAN_CARD.ahead;
  const c = Math.cos(e.wh), s = Math.sin(e.wh);
  const position = [e.wx + c * x - s * z, e.wy + (l[1] + r[1]) / 2, e.wz + s * x + c * z];
  const dx = r[0] - l[0], dz = r[2] - l[2];
  return { position, yaw: Math.PI - e.wh - Math.atan2(dz, dx), roll: Math.atan2(l[1] - r[1], Math.hypot(dx, dz)) };
}

/**
 * The fans of a restored record, as createFans keeps them: their clock (it runs only while they
 * cheer), the furniture that hides those standing where it is (the game's furnitureBlocksFans over
 * the street furniture the app draws), and each tick's drawing. `light`: the view's light setting.
 */
/** The side of the square cells the stand keeps the cast in, metres. */
const CELL_M = 32;

export function createFanStand(restored, { light = false } = {}) {
  const { fans, palette } = restored;
  const view = light ? FAN_VIEW.light : FAN_VIEW.full;
  const out = new Float64Array(view.budget * FAN_ROW);
  let time = 0, ticks = 0, occupied = null;
  const stats = { total: fans.length, budget: view.budget, drawn: 0, signs: 0, posed: 0 };
  // (the cast in square cells, so that a tick looks only at those near the eye; the view looks at all)
  const cells = new Map(), key = (i, j) => i * 65536 + j;
  for (const f of fans) {
    const k = key(Math.floor(f.x / CELL_M), Math.floor(f.z / CELL_M));
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push(f);
  }

  /**
   * createFans frame's choice: those within reach of the eye, not where furniture stands, the
   * nearest first, as many as the budget. (The view's sort keeps the cast's order between fans at
   * the same distance; so does the slot here.)
   */
  function visibleFrom(eye) {
    const { reach } = view, visible = [];
    for (let i = Math.floor((eye.x - reach) / CELL_M); i <= Math.floor((eye.x + reach) / CELL_M); i++) {
      for (let j = Math.floor((eye.z - reach) / CELL_M); j <= Math.floor((eye.z + reach) / CELL_M); j++) {
        for (const f of cells.get(key(i, j)) ?? []) {
          if (Math.abs(f.x - eye.x) > reach || Math.abs(f.z - eye.z) > reach) continue;
          const distance = Math.hypot(f.x - eye.x, f.y + FAN_VIEW.centre - eye.y, f.z - eye.z);
          if (distance > reach || occupied?.(f.x, f.z)) continue;
          f.distance = distance;
          visible.push(f);
        }
      }
    }
    visible.sort((a, b) => a.distance - b.distance || a.slot - b.slot);
    if (visible.length > view.budget) visible.length = view.budget;
    return visible;
  }

  /**
   * A fan posed as createFans frame poses the fans it draws (fanPose and solvePose at the view's
   * clock, turned to the viewer), into its own row; the card as holdCard holds it.
   */
  function pose(f, viewer, joints) {
    f.d ??= bodyDims({ height: f.height, build: f.build });
    f.pose = fanPose(f, f.d, time, viewer);
    f.wx = f.x; f.wz = f.z; f.wh = f.heading;
    f.wy = f.y;
    const j = solvePose(f.d, f.pose);
    joints?.(f, j);
    const row = f.row ??= new Float64Array(FAN_ROW);
    let n = 0;
    row[n++] = f.slot; row[n++] = f.x; row[n++] = f.wy; row[n++] = f.z; row[n++] = f.heading;
    if (f.sign) {
      const card = holdCard(f, j);
      row[n++] = SIGNS.indexOf(f.sign);
      row[n++] = card.position[0]; row[n++] = card.position[1]; row[n++] = card.position[2];
      row[n++] = card.yaw; row[n++] = card.roll;
    } else for (let i = 0; i < 6; i++) row[n++] = i ? 0 : -1;
    n++; // (the distance, each tick)
    for (const k of FAN_BODY) row[n++] = f.d[k];
    for (const [k, size] of FAN_JOINTS) for (let i = 0; i < size; i++) row[n++] = j[k][i];
    f.posedAt = ticks;
  }

  return {
    fans, view, stats, palette, signs: restored.signs,
    /** The street furniture drawn round the course ({ kind, x, z } each; none: no spot is taken). */
    occupy(items) { occupied = Array.isArray(items) && items.length ? furnitureBlocksFans(items) : null; },
    /** The clock, which createFans runs while the fans cheer, a tick at a time. */
    tick(dt) { time += dt; ticks++; },
    time: () => time,
    /**
     * This tick's drawing (FAN_ROW numbers a fan), round `viewer` (the car: fanPose turns heads to
     * it) seen from `eye` ({ x, y, z }, the viewer's own place lifted to the sphere's height by
     * default). The game poses every fan it draws each frame; here half are posed on one tick and
     * half on the next (by their place in the cast; one just come into view at once), so each is at
     * most a tick behind the game's pose of it, which is out of sight at the headset's 90 Hz.
     * `every`: pose each fan drawn every tick (the game's own way, for tests). `joints(f, joints)`,
     * when given, is handed each fan's solved joints as it is posed (for tests).
     */
    packed(viewer, eye = { x: viewer.x, y: (viewer.y ?? 0) + FAN_VIEW.centre, z: viewer.z }, { every = false, joints = null } = {}) {
      const visible = visibleFrom(eye);
      const holder = new Map();
      let n = 0;
      stats.posed = 0;
      for (const f of visible) {
        if (every || f.posedAt === undefined || f.posedAt < ticks - 1 || (f.slot & 1) === (ticks & 1)) { pose(f, viewer, joints); stats.posed++; }
        out.set(f.row, n);
        out[n + 11] = f.distance;
        // (one card for each slogan: the last fan drawn with it holds it)
        if (f.sign) {
          if (holder.has(f.sign)) out[holder.get(f.sign) + 5] = -1;
          holder.set(f.sign, n);
        }
        n += FAN_ROW;
      }
      stats.drawn = visible.length;
      stats.signs = holder.size;
      return out.slice(0, n);
    },
  };
}
