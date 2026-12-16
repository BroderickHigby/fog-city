// Export the opening race's fans from the web game itself: the cast the game plans along the kerbs
// of the Ferry Building to Marina Boulevard course (waterfront/race/fans-city.mjs openingFans, "the
// Node export of the browser cast for the native game": the same corrected street trees, poles,
// junctions and graded ground the browser's race sees), and how each one looks, as the race's view
// (waterfront/race/fans-view.js createFans `member`) makes them from the game's own body, wardrobe
// and print modules. The drive core poses them with the game's own fanPose and solvePose
// (visionos/core/fans.mjs), and the app draws them as the game's Figures.person does, with shapes
// made from the game's Figures meshes (export-scene.mjs `fans`). Nothing is written by hand: run
// this again after the game changes and commit the result (the Node job runs --check).
//
//   node visionos/tools/export-fans.mjs            write visionos/FogCityVision/Resources/embarcadero.fans.json
//   node visionos/tools/export-fans.mjs --check    exit 1 if the committed record differs from a fresh export
//
// fans-view.js is page code (it imports three.js and draws on canvases), so the few lines of it the
// drive follows are copied here and in core/fans.mjs, and a drift guard holds each to the game's
// (FANS_VIEW_LINES, visionos/tests/drift-guard.spec-node.mjs).
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { openingFans } from '../../waterfront/race/fans-city.mjs';
import { SIGNS } from '../../waterfront/race/fans.mjs';
import { characterFor, CROWD_FILES } from '../../src/render/crowd-humans.ts';
import { lookFor } from '../../waterfront/park-life/figures.js';
import { parkPrint } from '../../waterfront/park-life/near-bodies.js';
import { bodyDims, rand } from '../../waterfront/park-life/rig.mjs';
import { OPENING_COURSE } from '../../waterfront/sticky/opening-course.mjs';
import { FANS_FORMAT, FANS_FORMAT_VERSION, FAN_ACTIONS, FAN_COLUMNS, FAN_FLAGS, FAN_LOOK, FAN_VIEW, FAN_CARD } from '../core/fans.mjs';

const root = new URL('../../', import.meta.url);
export const FANS_FILE = (id) => new URL(`visionos/FogCityVision/Resources/${id}.fans.json`, root);

/** The game's files the cast is planned from (fans-city.mjs loadWorld and streetJson), hashed into the record's source. */
const SOURCE_FILES = ['world.colliders.bin', 'roads.json', 'boundary.json', 'street-markings.json', 'street-furniture.json', 'street-trees.json', 'street-signs.json'];
/** The game's modules the cast and the looks come from. */
export const FANS_SOURCES = Object.freeze({
  cast: 'waterfront/race/fans-city.mjs openingFans',
  plan: 'waterfront/race/fans.mjs planFans',
  member: 'waterfront/race/fans-view.js member',
  look: 'waterfront/park-life/figures.js lookFor',
  print: 'waterfront/park-life/near-bodies.js parkPrint',
  body: 'waterfront/park-life/rig.mjs bodyDims',
});

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
function gitCommit() {
  try { return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: fileURLToPath(root), encoding: 'utf8' }).trim(); } catch { return null; }
}

/**
 * fans-view.js `member`, line for line (FANS_VIEW_LINES holds them): a fan's body and look. The
 * slot is the fan's place in the cast (createFans: `fans.forEach((f, slot) => { f.slot = slot; })`).
 * The record keeps the body's height and build (bodyDims's H and build, the numbers it was made
 * from), so the core makes the same body again with bodyDims.
 */
export function member(f) {
  const role = ['airGuitar', 'raiseRoof', 'robot'].includes(f.action) ? 'dancer' : 'visitor';
  const d = bodyDims({ height: 1.54 + .38 * rand(f.seed, 10), build: 2 * rand(f.seed, 11) - 1 });
  // Deal the skinned cast along the street in the same shuffled blocks as
  // the city walkers. near-bodies picks its GLB from (seed >>> 3) % length.
  const seed = f.seed + 8 * (characterFor(f.slot) - (f.seed >>> 3) % CROWD_FILES.length);
  const m = { kind: 'adult', role, seed, d };
  m.look = lookFor(m, parkPrint(m));
  return m;
}

/** The cast as the game plans it, each fan with its slot and its member. */
export async function gameFans() {
  const fans = await openingFans();
  fans.forEach((f, slot) => { f.slot = slot; });
  for (const f of fans) f.m = member(f);
  return fans;
}

export async function exportFans(id = 'embarcadero', given = null) {
  const fans = given ?? await gameFans();
  // (the looks' colours are three's linear numbers, kept once each in a palette)
  const colours = [], seen = new Map();
  const colour = (rgb) => {
    const key = rgb.join(',');
    if (!seen.has(key)) { seen.set(key, colours.length); colours.push([...rgb]); }
    return seen.get(key);
  };
  const rows = fans.map((f) => {
    const { look, d } = f.m;
    const flags = (look.skirt ? FAN_FLAGS.skirt : 0) | (look.shorts ? FAN_FLAGS.shorts : 0) | (look.shortSleeve ? FAN_FLAGS.shortSleeve : 0)
      | (look.skates ? FAN_FLAGS.skates : 0) | (look.print ? FAN_FLAGS.print : 0);
    const row = {
      x: f.x, y: f.y, z: f.z, s: f.s, heading: f.heading, side: f.side, seed: f.seed,
      action: FAN_ACTIONS.indexOf(f.action), sign: f.sign ? SIGNS.indexOf(f.sign) : -1,
      height: d.H, build: d.build, style: look.style, flags,
      ...Object.fromEntries(FAN_LOOK.map((k) => [k, colour(look[k])])),
    };
    if (row.action < 0 || (f.sign && row.sign < 0)) throw Error(`a fan the drive cannot name: ${f.action} ${f.sign}`);
    return FAN_COLUMNS.map((k) => row[k]);
  });
  const read = (f) => readFileSync(new URL('public/tiles/sf/' + f, root));
  const record = {
    format: FANS_FORMAT,
    formatVersion: FANS_FORMAT_VERSION,
    slice: id,
    fansVersion: null,
    source: {
      exporter: 'visionos/tools/export-fans.mjs',
      commit: gitCommit(),
      course: OPENING_COURSE.id ?? null,
      modules: FANS_SOURCES,
      files: Object.fromEntries(SOURCE_FILES.filter((f) => existsSync(new URL('public/tiles/sf/' + f, root))).map((f) => ['public/tiles/sf/' + f, sha256(read(f))])),
    },
    view: FAN_VIEW,
    card: FAN_CARD,
    signs: SIGNS,
    actions: FAN_ACTIONS,
    look: FAN_LOOK,
    flags: FAN_FLAGS,
    columns: FAN_COLUMNS,
    colours,
    count: rows.length,
    fans: rows,
  };
  record.fansVersion = sha256(JSON.stringify({ ...record, source: { ...record.source, commit: null } })).slice(0, 16);
  return record;
}

export const serialize = (record) => JSON.stringify(record) + '\n';

if (import.meta.url === `file://${process.argv[1]}`) {
  const id = process.argv.find((a) => a.startsWith('--slice='))?.slice(8) ?? 'embarcadero';
  const record = await exportFans(id);
  const file = FANS_FILE(id);
  if (process.argv.includes('--check')) {
    const committed = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
    if (committed?.fansVersion !== record.fansVersion) {
      console.error(`${fileURLToPath(file)} is stale: committed ${committed?.fansVersion ?? 'none'}, fresh ${record.fansVersion}. Run node visionos/tools/export-fans.mjs`);
      process.exit(1);
    }
    console.log('fans up to date', record.fansVersion);
  } else {
    writeFileSync(file, serialize(record));
    const by = (k) => record.fans.reduce((n, f) => ({ ...n, [record.actions[f[FAN_COLUMNS.indexOf(k)]]]: (n[record.actions[f[FAN_COLUMNS.indexOf(k)]]] ?? 0) + 1 }), {});
    console.log('wrote', fileURLToPath(file), record.fansVersion, (serialize(record).length / 1e6).toFixed(2), 'MB',
      'fans', record.count, JSON.stringify(by('action')), 'colours', record.colours.length);
  }
}
