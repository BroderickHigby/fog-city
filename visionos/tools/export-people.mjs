// Export the people on a drive's pavements from the web game itself: its promenade crowd
// (waterfront/promenade/crowd.mjs createCrowd) made as waterfront/main.js makes it at load, on the
// whole city and with the page's own kerbs and roadside (game-crowd.mjs), written as it stands
// before its first tick. The drive core puts that state back and steps it with the game's own
// stepCrowd (visionos/core/people.mjs). Nothing is written by hand: run this again after the game
// changes and commit the result (visionos/tests/people.spec-node.mjs fails while it is stale).
//
//   node visionos/tools/export-people.mjs            write visionos/FogCityVision/Resources/embarcadero.people.json
//   node visionos/tools/export-people.mjs --check    exit 1 if the committed record differs from a fresh export
//
// The record also carries what the game's step asks its page for along the drive, and the slice
// does not have:
//   decks      the tops of the south waterfront's decks (the Ferry Building's plaza) on an
//              eighth-metre lattice wherever a person within reach of the drive can stand on one
//   buildings  the buildings such a person can come within reach of past the slice's own
// and how each person looks, as the game's view picks it (game-figures.mjs):
//   figures    the body shapes and palette rows in use, a row [shape, palette row, height,
//              phase] a person, and the numbers of the clips the figures play
// and it is checked here that, as far as the drive reaches, nothing else of the page's kerbs is
// under anyone's feet (the harbour's decks and the Presidio's kerbs lie further on).
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadWorld } from '../../waterfront/world.mjs';
import { createTraffic } from '../../waterfront/traffic.mjs';
import { TRAFFIC_OPTIONS } from '../core/slice-traffic.mjs';
import { crowdDigest, SIM_RADIUS, DT } from '../../waterfront/promenade/crowd.mjs';
import { AREAS, makeFrame, framePoint } from '../../waterfront/promenade/places.mjs';
import { PEOPLE_FORMAT, PEOPLE_FORMAT_VERSION, ATTACHED, TRACK_ATTACHED, FRAME_MARGIN_M, encodeGraph, decodeGraph, bandOf, restoreCrosswalks, crosswalkPlain } from '../core/people.mjs';
import { SLICE_FILE } from './export-slice.mjs';
import { gameCrowd, gameCrosswalks } from './game-crowd.mjs';
import { figureRecord, FIGURE_SOURCES } from './game-figures.mjs';
import { walkersRecord } from './game-walkers.mjs';
import { createDriveCore, alongWays } from '../core/drive-core.mjs';
import { trailFliers } from '../core/trail-life.mjs';
import { addLagoonWalk } from '../../waterfront/fishermans-wharf/lagoon-walk.js';
import { shopVisitor } from '../../waterfront/marine-drive/shop-visitor.js';
import { shopLeaf } from '../../waterfront/marine-drive/west-bluff-site.mjs';
import { createNeighborhoodCurbs } from '../../waterfront/neighborhood-curbs.mjs';
import { curbRoads } from '../../waterfront/presidio-frontages/site.mjs';

const root = new URL('../../', import.meta.url);
const tilesDir = new URL('public/tiles/sf/', root);
export const PEOPLE_FILE = (id) => new URL(`visionos/FogCityVision/Resources/${id}.people.json`, root);

/**
 * How far past the drive's end, along the route, a person the crowd steps can be. The game steps
 * everyone within SIM_RADIUS of the cab east or west and north or south (crowd.mjs stepCrowd), so
 * along a street that runs between the two up to 1.42 times that; the core turns the cab back 20 m
 * short of the slice's end.
 */
export const PEOPLE_PAST_END_M = Math.ceil(SIM_RADIUS * Math.SQRT2) + 60;
/**
 * Where a person can stand is searched for decks every SEARCH_CELL_M, for DECK_MARGIN_M round it;
 * round each deck found, its top is then read every DECK_CELL_M (a whole fraction of the search's
 * cell), which is what the record keeps.
 */
const SEARCH_CELL_M = 0.5, DECK_FINE = 4;
export const DECK_CELL_M = SEARCH_CELL_M / DECK_FINE;
const DECK_MARGIN_M = 4;
/** Buildings within this of the route's centre line stand where a person on its pavements can reach. */
const BUILDING_REACH_M = 45;

/** The game's files the crowd is made from, hashed into the record's source. */
const SOURCE_FILES = ['world.colliders.bin', 'roads.json', 'boundary.json', 'signals.json', 'street-markings.json',
  'street-furniture.json', 'street-trees.json', 'street-signs.json', 'districts.json'];

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
function gitCommit() {
  try { return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: fileURLToPath(root), encoding: 'utf8' }).trim(); } catch { return null; }
}

/** Are two values the same data through and through (Object.is on what is not an object or array)? `held` pairs are taken as given. */
function sameData(a, b, held, path = 'state') {
  if (held.has(a)) return held.get(a) === b ? null : path;
  if (a === null || typeof a !== 'object') return Object.is(a, b) ? null : path;
  if (b === null || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return path;
  const ka = Object.keys(a), kb = Object.keys(b);
  if (ka.length !== kb.length || ka.some((k, i) => k !== kb[i])) return path + ' (keys)';
  for (const k of ka) {
    const at = sameData(a[k], b[k], held, `${path}.${k}`);
    if (at) return at;
  }
  return null;
}

/** A frame's five columns, bit for bit. */
function sameFrame(a, b) {
  return a.n === b.n && a.s0 === b.s0 && a.s1 === b.s1 && a.side === b.side
    && ['cx', 'cz', 'nx', 'nz', 'hw'].every((k) => a[k].length === b[k].length && a[k].every((v, i) => Object.is(v, b[k][i])));
}

const read = (file) => readFileSync(new URL(file, tilesDir));

/**
 * The record, with the game's crowd it was made from ({ record, game: game-crowd.mjs gameCrowd's
 * result, traffic: the game's traffic that crowd watches }). `loaded`: the game's city if it is
 * already loaded (world.mjs loadWorld).
 */
/**
 * The lagoon walk's walkers and West Bluff's shop visitor (main.js `lagoonVisitors`, `shopVisitors`,
 * among the crowd's guests), as their modules make them: their ids, which their looks go by.
 */
export function placeVisitors() {
  const lagoon = addLagoonWalk({ add() {} }, () => 0).people;
  const [lx, lz] = shopLeaf(0, .5), at = { x: lx, z: lz };
  return [...lagoon, ...shopVisitor(() => 0, () => {}).step(at, at, undefined, 0)].map((w) => ({ id: w.id }));
}

export async function gamePeople(id = 'embarcadero', loaded = null) {
  const slice = JSON.parse(readFileSync(SLICE_FILE(id), 'utf8'));
  loaded ??= await loadWorld(async (url) => new Response(read(url.split('/').at(-1))));
  const { world, roads, route } = loaded;
  // (main.js: `const traffic = createTraffic(world, route, roads, intersections, { ambientCars: 8 })`; the crowd holds its cars)
  const traffic = createTraffic(world, route, roads, loaded.intersections, TRAFFIC_OPTIONS);
  const game = await gameCrowd(loaded, { traffic: traffic.vehicles });
  const state = game.state;
  // The people at the crosswalks, made once the city has loaded (main.js `crossings`): where each
  // site is and each walker's path come from the whole city's buildings, props, kerbs and roadside,
  // so the record keeps what the game found and the core walks them from there with the game's code.
  const crossings = await gameCrosswalks(loaded, game);
  const crosswalks = {
    source: 'waterfront/promenade/crosswalks.mjs',
    sites: crossings.sites.map((site) => ({ node: site.node, edge: site.edge, s: site.s })),
    people: crossings.people.map((w) => ({ id: w.id, site: crossings.sites.indexOf(w.site), pace: w.pace, path: w.path })),
  };
  {
    // (put back on the game's own signals, the record stands everyone where the game made them)
    const back = restoreCrosswalks(JSON.parse(JSON.stringify(crosswalks)), loaded.intersections);
    if (JSON.stringify(crosswalkPlain(back)) !== JSON.stringify(crosswalkPlain(crossings))) throw Error('the crosswalks record does not give back the game\'s people at the crosswalks');
    if (crosswalks.people.some((w) => w.site < 0)) throw Error('a walker at a crosswalk has no site of the crosswalks\' own');
  }

  // The people who walk the side streets' pavements and the Ferry Building's market (main.js
  // `neighborhoodWalkers`): the game's own module walks them in the core, over the drive's kerb
  // stream and the slice's city; the record keeps the chunks where those give the game's own walks,
  // what they step round (the patios' plan, the docks' stations) and who they are, for their looks.
  const walkers = await (async () => {
    const sliceText = readFileSync(SLICE_FILE(id), 'utf8');
    const core = createDriveCore(sliceText);
    const markings = await loaded.streetJson('street-markings.json');
    // (along the course and the park ride's way: the drive's streets)
    const points = alongWays(core.ways, 4).map((p) => [p.x, p.z]);
    return walkersRecord({ loaded, buffer: slice.drive.buffer, points, game: createNeighborhoodCurbs(curbRoads(roads), world, { route, markings }), mine: core.sideCurbs, sliceWorld: core.world });
  })();

  // What the state holds by reference: exactly the parts the core knows how to give it.
  for (const key of Object.keys(state)) {
    const v = state[key], plain = v === null || typeof v !== 'object' && typeof v !== 'function' || Array.isArray(v) || Object.getPrototypeOf(v) === Object.prototype;
    if (!plain && !ATTACHED.includes(key)) throw Error(`the crowd's state holds \`${key}\` by reference: say in visionos/core/people.mjs how the core gives it`);
  }
  state.tracks.forEach((track, i) => {
    if (track.id !== i) throw Error('a track is not numbered by its place');
    for (const key of Object.keys(track)) {
      const v = track[key];
      if ((typeof v === 'function' || ArrayBuffer.isView(v) || key === 'frame') && !TRACK_ATTACHED.includes(key)) throw Error(`a track holds \`${key}\` by reference: say in visionos/core/people.mjs how the core gives it`);
    }
    // (crowd.mjs buildTracks: a stretch's strip and its plaza walk one frame, made for the stretch and the side)
    const area = AREAS.find((a) => a.id === track.area);
    if (!area || !sameFrame(track.frame, makeFrame(route, area.s[0] - FRAME_MARGIN_M, area.s[1] + FRAME_MARGIN_M, track.side)))
      throw Error(`the frame of track ${i} (${track.area}) is not makeFrame of its stretch and side`);
  });

  // Each track's walking band, as the core will answer for it: checked against the game's own every 5 cm.
  const bands = state.tracks.map((track) => {
    const f = track.frame;
    let entry;
    if (track.kind === 'strip') entry = { strip: [...track.band(f.s0)] };
    else {
      const area = AREAS.find((a) => a.id === track.area), [p0, p1] = area.plaza.s, from = Math.ceil(p0), table = [];
      for (let s = from; s <= p1; s++) table.push([...track.band(s)]);
      entry = { plaza: { from, table } };
    }
    const mine = bandOf(entry);
    for (let s = f.s0 - 5; s <= f.s1 + 5; s += 0.05) {
      const a = track.band(s), b = mine(s);
      if (a.length !== b.length || a.some((v, k) => !Object.is(v, b[k]))) throw Error(`the band of track ${track.id} (${track.area} ${track.kind}) at metre ${s.toFixed(2)} is not the record's`);
    }
    return entry;
  });

  const encoded = encodeGraph(state, (v, key, parent) => {
    if (parent === state && ATTACHED.includes(key)) return { $attach: key };
    if (state.tracks.includes(parent) && key === 'frame') return { $frame: [parent.area, parent.side] };
    if (state.tracks.includes(parent) && key === 'band') return { $band: parent.id };
    return undefined;
  });
  // The record's text gives the same state back.
  {
    const held = new Map(ATTACHED.map((key) => [state[key], key]));
    for (const track of state.tracks) { held.set(track.frame, 'frame:' + track.area + ':' + track.side); held.set(track.band, 'band:' + track.id); }
    const back = decodeGraph(JSON.parse(JSON.stringify(encoded)), (name, argument) => (name === '$attach' ? argument : name === '$frame' ? 'frame:' + argument[0] + ':' + argument[1] : 'band:' + argument));
    const at = sameData(state, back, held);
    if (at) throw Error('the encoded crowd does not decode to the game\'s state at ' + at);
    // (and what is one thing in two places is one thing again)
    const plaza = back.tracks.find((t) => t.kind === 'plaza');
    if (plaza && !(plaza.tents.length && plaza.tents.every((tent) => back.tents.includes(tent)))) throw Error('a plaza\'s tents are no longer the crowd\'s own');
  }

  // Where a person within reach of the drive can stand: each track's bands from its first run to
  // its last (the crossings between runs with them), as far as the drive's people go.
  const def = slice.drive, last = def.to + PEOPLE_PAST_END_M;
  const cells = new Map(), p = {};
  for (const track of state.tracks) {
    if (!track.runs.length) continue;
    const from = Math.max(track.frame.s0, track.runs[0][0] - DECK_MARGIN_M), to = Math.min(track.frame.s1, track.runs.at(-1)[1] + DECK_MARGIN_M, last);
    for (let s = from; s <= to; s += 0.25) {
      const band = track.band(s);
      for (let u = Math.min(-DECK_MARGIN_M, band[0] - DECK_MARGIN_M); u <= band[1] + DECK_MARGIN_M; u += 0.25) {
        framePoint(track.frame, s, u, p);
        const ix = Math.round(p.x / SEARCH_CELL_M), iz = Math.round(p.z / SEARCH_CELL_M);
        if (!cells.has(iz)) cells.set(iz, new Set());
        cells.get(iz).add(ix);
      }
    }
  }
  // The search: which of those points has a deck over it.
  let searched = 0;
  const found = new Set();
  for (const [iz, row] of cells) for (const ix of row) {
    searched++;
    const x = ix * SEARCH_CELL_M, z = iz * SEARCH_CELL_M;
    // (the page's kerbs put these before a deck or beside the route's own: none may lie where the drive's people walk)
    if (game.harbor.contact(x, z)) throw Error(`a deck of the harbour's grade lies at ${x}, ${z}, within reach of the drive's people: the core does not have it`);
    if (game.presidio.contact(x, z)) throw Error(`a kerb of the Presidio lies at ${x}, ${z}, within reach of the drive's people: the core does not have it`);
    if (game.wheelDeck(x, z) !== null) found.add(ix + ',' + iz);
  }
  // The record: round each point with a deck and each beside one, the deck's top on the fine
  // lattice, as rows of [iz, ix, top, count, top, count, ...] (`count` points in a row at one height).
  const fine = new Map();
  for (const [iz, row] of cells) for (const ix of row) {
    let near = false;
    for (let a = -1; a <= 1 && !near; a++) for (let b = -1; b <= 1 && !near; b++) near = found.has((ix + a) + ',' + (iz + b));
    if (!near) continue;
    // (the fine points whose nearest search point this is)
    for (let jz = DECK_FINE * iz - DECK_FINE / 2; jz < DECK_FINE * iz + DECK_FINE / 2; jz++) {
      if (!fine.has(jz)) fine.set(jz, new Set());
      for (let jx = DECK_FINE * ix - DECK_FINE / 2; jx < DECK_FINE * ix + DECK_FINE / 2; jx++) fine.get(jz).add(jx);
    }
  }
  const round = (h) => Math.round(h * 1e6) / 1e6;
  const rows = [];
  let lattice = 0, decked = 0;
  for (const jz of [...fine.keys()].sort((a, b) => a - b)) {
    let run = null, next = null;
    for (const jx of [...fine.get(jz)].sort((a, b) => a - b)) {
      lattice++;
      const top = game.wheelDeck(jx * DECK_CELL_M, jz * DECK_CELL_M);
      if (top === null) { run = null; continue; }
      decked++;
      const h = round(top);
      if (run && next === jx) {
        if (run.at(-2) === h) run[run.length - 1]++; else run.push(h, 1);
      } else { run = [jz, jx, h, 1]; rows.push(run); }
      next = jx + 1;
    }
  }

  // The buildings past the slice's own that stand within reach of those pavements.
  const have = new Map(slice.tiles.map((t) => [t.tileId, new Set(t.buildings.map((b) => b.id))]));
  // (the centre line every 4 m, by 64 m cell: a point is near it if a point of its own cell or the eight round it is)
  const CELL = 64, spine = new Map();
  for (let s = Math.max(0, def.from); s <= Math.min(route.length, last); s += 4) {
    const q = route.at(s, 0), key = Math.floor(q.x / CELL) + ',' + Math.floor(q.z / CELL);
    if (!spine.has(key)) spine.set(key, []);
    spine.get(key).push([q.x, q.z]);
  }
  const near = (x, z) => {
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++)
      for (const [sx, sz] of spine.get((cx + dx) + ',' + (cz + dz)) ?? []) if (Math.hypot(sx - x, sz - z) <= BUILDING_REACH_M + 4) return true;
    return false;
  };
  const reaches = (b) => {
    for (let i = 0; i < b.footprint.length; i++) {
      const [ax, az] = b.footprint[i], [bx, bz] = b.footprint[(i + 1) % b.footprint.length];
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 2));
      for (let k = 0; k <= n; k++) if (near(ax + (bx - ax) * k / n, az + (bz - az) * k / n)) return true;
    }
    return false;
  };
  const buildings = [];
  for (const tile of world.tiles) {
    const more = tile.buildings.filter((b) => !have.get(tile.tileId)?.has(b.id) && reaches(b));
    if (!more.length) continue;
    if (!have.has(tile.tileId)) throw Error(`people within reach of the drive walk by buildings of tile ${tile.tileId}, whose ground the slice does not have`);
    buildings.push({ tile: tile.tileId, buildings: more });
  }

  const record = {
    format: PEOPLE_FORMAT,
    formatVersion: PEOPLE_FORMAT_VERSION,
    slice: id,
    peopleVersion: null,
    source: {
      exporter: 'visionos/tools/export-people.mjs',
      commit: gitCommit(),
      files: {
        ...Object.fromEntries(SOURCE_FILES.map((f) => ['public/tiles/sf/' + f, sha256(read(f))])),
        [FIGURE_SOURCES.meta]: sha256(readFileSync(new URL(FIGURE_SOURCES.meta, root))),
      },
      // (the crowd as waterfront/main.js makes it: promenade/index.js createPromenade's own defaults, no fare)
      made: { density: game.options.density, lively: game.options.lively, doorMove: Boolean(game.options.doorMove), areas: AREAS.map((a) => a.id), roadsideCircles: game.obstacles.length },
    },
    dt: DT,
    simRadius: SIM_RADIUS,
    route: { length: route.length },
    reach: { pastEnd: PEOPLE_PAST_END_M, to: last },
    count: state.people.length,
    tracks: state.tracks.length,
    digest: crowdDigest(state),
    bands,
    state: encoded,
    decks: { cell: DECK_CELL_M, searched, lattice, decked, rows },
    buildings,
    crosswalks,
    walkers: walkers.record,
    // (the Marina trail's kite fliers: their looks go by their ids and role alone, wherever they stand)
    figures: figureRecord(state, undefined, { crosswalk: crossings.people, walkers: walkers.people, fliers: trailFliers(() => 0), visitors: placeVisitors() }),
  };
  record.peopleVersion = sha256(JSON.stringify({ ...record, source: { ...record.source, commit: null } })).slice(0, 16);
  return { record, game, traffic, slice, crossings };
}

export const exportPeople = async (id = 'embarcadero', loaded = null) => (await gamePeople(id, loaded)).record;

export const serialize = (record) => JSON.stringify(record) + '\n';

if (import.meta.url === `file://${process.argv[1]}`) {
  const id = process.argv.find((a) => a.startsWith('--slice='))?.slice(8) ?? 'embarcadero';
  const record = await exportPeople(id);
  const file = PEOPLE_FILE(id);
  if (process.argv.includes('--check')) {
    const committed = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
    if (committed?.peopleVersion !== record.peopleVersion) {
      console.error(`${fileURLToPath(file)} is stale: committed ${committed?.peopleVersion ?? 'none'}, fresh ${record.peopleVersion}. Run node visionos/tools/export-people.mjs`);
      process.exit(1);
    }
    console.log('people up to date', record.peopleVersion);
  } else {
    writeFileSync(file, serialize(record));
    console.log('wrote', fileURLToPath(file), record.peopleVersion, (serialize(record).length / 1e6).toFixed(2), 'MB',
      'people', record.count, 'tracks', record.tracks, 'digest', record.digest,
      'deck points', record.decks.decked, 'of', record.decks.lattice, 'read round the decks found among', record.decks.searched, 'in', record.decks.rows.length, 'rows',
      'buildings', record.buildings.reduce((n, b) => n + b.buildings.length, 0), 'in', record.buildings.length, 'tiles',
      'crosswalks', record.crosswalks.sites.length, 'sites and', record.crosswalks.people.length, 'people',
      'walkers', JSON.stringify(record.walkers.checked),
      'figures', record.figures.shapes.length, 'body shapes and', record.figures.palette.length, 'palette rows');
  }
  // (the page's parts leave timers and loaders behind)
  process.exit(0);
}
