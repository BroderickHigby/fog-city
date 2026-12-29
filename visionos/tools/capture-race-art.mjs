// The race's pictures that the web game paints on a canvas at run time, taken from the game's own
// code in a browser rather than redrawn here:
//  - the NOS bottle's colour atlas (the anodised body, the white "NOS" label, the gauge face, chrome
//    and brass) and its roughness and metal map, for the boost and the gold cell
//    (waterfront/race/pickups-view.js createPickupsView; its materials carry the canvases);
//  - the finish gate's banner, the chequer with FINISH on Dax's paint (waterfront/race/index.js
//    finishGate, a function the module keeps to itself: its source text is run as it stands);
//  - the waypoints: the turn board's two chevrons and the arrow gate's three, with how the game
//    draws them (waterfront/race/waypoints-view.js createWaypoints over a stand-in course with one
//    turn; its two instanced meshes carry the canvases);
//  - the rivals' name tags, each name on a dark panel with its driver's paint down the left edge
//    (waterfront/race/field-game.js nameTag, a function the module keeps to itself: its source
//    text is run as it stands, for each of the field's drivers in race/field.mjs that the field
//    draws, every one but Dax), and how the game sizes and lifts the sprite that carries it; and
//    Dax's own, DAX on a dark panel over a strip of his paint (race/index.js nameTag: the race
//    draws him apart from the field).
// The pictures are small PNGs, committed in visionos/FogCityVision/Resources/RaceArt/ with a record
// (race-art.json) of what they were made from. export-scene.mjs puts them on the bottle and the gate.
// Text is drawn with the fonts of the machine that captures (the game names "Arial Black" and a
// sans-serif), so a capture on a Mac carries the Mac's typefaces as the game shows them there.
//
//   node visionos/tools/capture-race-art.mjs           capture and write the pictures and the record
//   node visionos/tools/capture-race-art.mjs --check   exit 1 if the game's drawing code changed since, or a picture did
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { FIELD } from '../../waterfront/race/field.mjs';

const root = new URL('../../', import.meta.url);
export const ART_DIR = new URL('visionos/FogCityVision/Resources/RaceArt/', root);
export const ART_FILE = new URL('race-art.json', ART_DIR);
export const ART_FORMAT = 'fog-city-vision-race-art';
export const ART_FORMAT_VERSION = 1;
const PICKUPS_VIEW = 'waterfront/race/pickups-view.js';
const WAYPOINTS_VIEW = 'waterfront/race/waypoints-view.js';
const RACE_INDEX = 'waterfront/race/index.js';
const FIELD_GAME = 'waterfront/race/field-game.js';
const TOOLS = ['visionos/tools/capture-race-art.mjs', 'visionos/tools/race-art-entry.mjs'];

const sha = (data) => createHash('sha256').update(data).digest('hex');
const read = (path) => readFileSync(new URL(path, root), 'utf8');

/** finishGate as race/index.js writes it, and the paint it names. */
export function gateSource() {
  const text = read(RACE_INDEX);
  const from = text.indexOf('function finishGate(route, s, ground) {');
  const to = from < 0 ? -1 : text.indexOf('\n}\n', from);
  const paint = /export const DAX_PAINT = '(#[0-9a-fA-F]{6})';/.exec(text)?.[1];
  if (from < 0 || to < 0 || !paint) throw new Error(`${RACE_INDEX}: finishGate or DAX_PAINT not found (the game's gate changed: update capture-race-art.mjs)`);
  return { source: text.slice(from, to + 2), paint };
}

/**
 * nameTag as race/field-game.js writes it, the height over a rival's car its frame() stands the tag
 * at, and the drivers it names (race/field.mjs FIELD: id, name, paint).
 */
export function tagSource() {
  const text = read(FIELD_GAME);
  const from = text.indexOf('function nameTag(text, colour) {');
  const to = from < 0 ? -1 : text.indexOf('\n}\n', from);
  const lift = /c\.tag\.position\.set\(p\.x, \(p\.y \?\? 0\) \+ ([\d.]+), p\.z\);/.exec(text)?.[1];
  if (from < 0 || to < 0 || !lift) throw new Error(`${FIELD_GAME}: nameTag or the tag's place not found (the game's tags changed: update capture-race-art.mjs)`);
  // (the field's views draw the race's others, field.slice(1): Dax, the first, is race/index.js's own)
  return { source: text.slice(from, to + 2), lift: Number(lift), field: FIELD.slice(1).map((f) => ({ id: f.id, name: f.name, paint: f.paint })) };
}

/**
 * Dax's name tag as race/index.js writes it (its own nameTag, a function the module keeps to
 * itself, in DAX_PAINT), where it stands it over his car and the distances it shows it between.
 */
export function daxTagSource() {
  const text = read(RACE_INDEX);
  const from = text.indexOf('function nameTag() {');
  const to = from < 0 ? -1 : text.indexOf('\n}\n', from);
  const lift = /tag\.position\.set\(pose\.x, pose\.y \+ ([\d.]+), pose\.z\);/.exec(text)?.[1];
  const shown = /tag\.visible = !trailerQuiet && d > ([\d.]+) && d < ([\d.]+);/.exec(text);
  const paint = /export const DAX_PAINT = '(#[0-9a-fA-F]{6})';/.exec(text)?.[1];
  if (from < 0 || to < 0 || !lift || !shown || !paint) throw new Error(`${RACE_INDEX}: Dax's nameTag or its place not found (the game's tag changed: update capture-race-art.mjs)`);
  return { id: FIELD[0].id, source: text.slice(from, to + 2), paint, lift: Number(lift), from: Number(shown[1]), to: Number(shown[2]) };
}

/** What the pictures are made from: the bottle view's file, the gate function's text and its paint, the tag function's and its drivers, and this tool. */
export function artInputs() {
  const gate = gateSource(), tag = tagSource(), dax = daxTagSource();
  return {
    [PICKUPS_VIEW]: sha(read(PICKUPS_VIEW)),
    [WAYPOINTS_VIEW]: sha(read(WAYPOINTS_VIEW)),
    [`${RACE_INDEX} finishGate`]: sha(gate.source + '\n' + gate.paint),
    [`${FIELD_GAME} nameTag`]: sha(tag.source + '\n' + tag.lift + '\n' + JSON.stringify(tag.field)),
    [`${RACE_INDEX} nameTag`]: sha(JSON.stringify(dax)),
    ...Object.fromEntries(TOOLS.map((t) => [t, sha(read(t))])),
  };
}

async function bundle() {
  const { build } = await import('vite');
  const result = await build({
    root: fileURLToPath(root),
    configFile: false,
    logLevel: 'silent',
    publicDir: false,
    build: {
      write: false, minify: false, sourcemap: false, target: 'es2022', reportCompressedSize: false,
      lib: { entry: fileURLToPath(new URL('visionos/tools/race-art-entry.mjs', root)), name: 'FogCityRaceArt', formats: ['iife'], fileName: () => 'race-art.js' },
    },
  });
  const chunk = (Array.isArray(result) ? result : [result]).flatMap((r) => r.output).find((o) => o.type === 'chunk');
  if (!chunk) throw new Error('no bundle output');
  return chunk.code;
}

/** Runs in the page (no closures: Playwright sends the source). */
function pageCapture({ gate, paint, tag, dax }) {
  const { T, createPickupsView, createWaypoints } = window.FogCityRaceArt;
  const png = (canvas) => canvas.toDataURL('image/png');
  /** The share of a canvas rectangle's pixels that `test` accepts. */
  const share = (canvas, [x, y, w, h], test) => {
    const d = canvas.getContext('2d').getImageData(x, y, w, h).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (test(d[i], d[i + 1], d[i + 2])) n++;
    return n / (w * h);
  };
  const hex = (canvas, x, y) => { const d = canvas.getContext('2d').getImageData(x, y, 1, 1).data; return '#' + [d[0], d[1], d[2]].map((v) => v.toString(16).padStart(2, '0')).join(''); };
  const red = (r, g, b) => r > 180 && g < 90 && b < 90, white = (r, g, b) => r > 225 && g > 225 && b > 225;
  const out = { images: {}, bottle: {}, gate: {}, arrows: {}, tags: {}, sizes: {}, probes: {} };
  const keep = (name, canvas) => { out.images[name] = png(canvas); out.sizes[name] = [canvas.width, canvas.height]; };

  // The bottles: the game's view over one cell of each type; its materials hold the canvases.
  const view = createPickupsView({ add() {} }, [{ id: 0, type: 'boost', x: 0, z: 0 }, { id: 1, type: 'gold', x: 3, z: 0 }], () => 0);
  for (const mesh of view.group.children) {
    const type = /^race:pickups:(\w+)$/.exec(mesh.name)?.[1];
    if (!type || type === 'glow') continue;
    const m = mesh.material, atlas = m.map.image, orm = m.roughnessMap.image;
    if (m.metalnessMap !== m.roughnessMap || m.emissiveMap !== m.map) throw new Error('the bottle\'s material is laid out another way now');
    keep(`nos-${type}.png`, atlas);
    keep(`nos-${type}-orm.png`, orm);
    out.bottle[type] = { colour: '#' + m.color.getHexString(), roughness: m.roughness, metalness: m.metalness, emissive: '#' + m.emissive.getHexString(), emissiveIntensity: m.emissiveIntensity, doubleSided: m.side === T.DoubleSide,
      triangles: (mesh.geometry.index ? mesh.geometry.index.count : mesh.geometry.attributes.position.count) / 3 };
    // (the label panel of pickups-view.js LABEL: x 34, y 50, 188 x 100, and again 256 px on)
    out.probes[`nos-${type}`] = { body: hex(atlas, 10, 100), labelWhite: share(atlas, [34, 50, 188, 100], white), labelRed: share(atlas, [34, 50, 188, 100], red), labelRedSecond: share(atlas, [290, 50, 188, 100], red) };
  }

  // The gate: the game's finishGate over a straight stand-in road; its banner's material holds the canvas.
  const finishGate = new Function('T', 'DAX_PAINT', 'document', `${gate}\nreturn finishGate;`)(T, paint, document);
  const route = { at: (s, d = 0) => ({ x: d, z: -s, heading: 0 }), street: () => ({ width: 10 }) };
  const group = finishGate(route, 100, () => 0);
  const banner = group.children.find((c) => c.material?.map?.image);
  if (!banner) throw new Error('finishGate made no banner picture');
  const canvas = banner.material.map.image;
  keep('finish-banner.png', canvas);
  const g = banner.geometry.parameters;
  out.gate = { width: g.width, height: g.height, lift: banner.position.y, doubleSided: banner.material.side === T.DoubleSide, unlit: Boolean(banner.material.isMeshBasicMaterial), posts: group.children.filter((c) => c !== banner).length };
  out.probes['finish-banner'] = { block: hex(canvas, 180, 12), letters: share(canvas, [176, 8, 160, 48], white), light: hex(canvas, 24, 8), dark: hex(canvas, 8, 8) };

  // The waypoints: the game's view over a stand-in course that runs north 300 m, turns right through
  // a quarter circle and runs east, so it has gates and one turn's boards; its meshes hold the canvases.
  const R = 20, arc = R * Math.PI / 2;
  const course = {
    at(s, d = 0) {
      if (s <= 300) return { x: d, z: -s, heading: 0 };
      if (s >= 300 + arc) return { x: R + (s - 300 - arc), z: -300 - R + d, heading: Math.PI / 2 };
      const a = (s - 300) / R;
      return { x: R - (R - d) * Math.cos(a), z: -300 - (R - d) * Math.sin(a), heading: a };
    },
    lane: () => 0, street: () => ({ width: 10 }), nearest: () => ({ s: 0, d: 0, dist: 0 }),
  };
  const drawn = [];
  const way = createWaypoints({ scene: { add: (m) => drawn.push(m) }, route: course, world: null, ground: () => 0, from: 0, to: 600 });
  const alphaShare = (c, rect, test) => {
    const d = c.getContext('2d').getImageData(...rect).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (test(d[i + 3])) n++;
    return n / (rect[2] * rect[3]);
  };
  for (const [name, file] of [['race:turn-boards', 'arrow-board.png'], ['race:gates', 'arrow-gate.png']]) {
    const mesh = drawn.find((m) => m.name === name), m = mesh?.material, picture = m?.map?.image;
    if (!picture) throw new Error(`createWaypoints made no picture for ${name}`);
    keep(file, picture);
    const g = mesh.geometry.parameters;
    out.arrows[file] = { mesh: name, width: g.width, height: g.height, unlit: Boolean(m.isMeshBasicMaterial), doubleSided: m.side === T.DoubleSide, transparent: m.transparent, opacity: m.opacity,
      depthWrite: m.depthWrite, toneMapped: m.toneMapped, fog: m.fog, castShadow: mesh.castShadow, instanced: Boolean(mesh.isInstancedMesh) };
  }
  out.arrows.course = { corners: way.corners.length, boards: way.boards.length, gates: way.gates.length, side: way.corners[0]?.side ?? 0 };
  const board = drawn.find((m) => m.name === 'race:turn-boards').material.map.image, gateArt = drawn.find((m) => m.name === 'race:gates').material.map.image;
  // (the board: its dark panel, its amber rim and a chevron's point, to the right of its base; the gate: a chevron, the clear top edge and the half-clear band)
  out.probes['arrow-board'] = { panel: hex(board, 30, 84), rim: hex(board, 128, 10), chevron: hex(board, 120, 84), chevronTip: hex(board, 205, 84), clearCorner: alphaShare(board, [0, 0, 5, 5], (a) => a === 0) };
  out.probes['arrow-gate'] = { chevron: hex(gateArt, 256, 40), bar: hex(gateArt, 256, 114), clearTop: alphaShare(gateArt, [0, 0, 512, 2], (a) => a < 8), band: alphaShare(gateArt, [0, 60, 20, 8], (a) => a > 120 && a < 160) };

  // The rivals' name tags: the game's nameTag for each driver; its sprite's material holds the canvas.
  const nameTag = new Function('T', 'document', `${tag.source}\nreturn nameTag;`)(T, document);
  for (const f of tag.field) {
    const sprite = nameTag(f.name, f.paint), m = sprite.material, picture = m.map?.image;
    if (!picture) throw new Error(`nameTag made no picture for ${f.name}`);
    keep(`tag-${f.id}.png`, picture);
    out.tags[f.id] = { name: f.name, paint: f.paint };
    // (the paint down the left edge, the panel past the name, the clear rows over and under it, the white letters)
    out.probes[`tag-${f.id}`] = { bar: hex(picture, 3, 32), panel: hex(picture, 250, 12), clearTop: alphaShare(picture, [0, 0, 256, 8], (a) => a === 0), clearBottom: alphaShare(picture, [0, 56, 256, 8], (a) => a === 0),
      panelAlpha: picture.getContext('2d').getImageData(250, 12, 1, 1).data[3], letters: share(picture, [18, 8, 238, 48], white) };
    out.tag = { width: sprite.scale.x, height: sprite.scale.y, lift: tag.lift, sprite: Boolean(sprite.isSprite), sizeAttenuation: m.sizeAttenuation, depthWrite: m.depthWrite, depthTest: m.depthTest, transparent: m.transparent, toneMapped: m.toneMapped, fog: m.fog, renderOrder: sprite.renderOrder };
  }
  // Dax's own tag (race/index.js nameTag, in his paint): its sprite's size is its own
  {
    const sprite = new Function('T', 'document', 'DAX_PAINT', `${dax.source}\nreturn nameTag;`)(T, document, dax.paint)(), m = sprite.material, picture = m.map?.image;
    if (!picture) throw new Error('nameTag made no picture for Dax');
    keep(`tag-${dax.id}.png`, picture);
    out.tags[dax.id] = { name: 'DAX', paint: dax.paint, source: 'waterfront/race/index.js', width: sprite.scale.x, height: sprite.scale.y, lift: dax.lift, from: dax.from, to: dax.to,
      sprite: Boolean(sprite.isSprite), sizeAttenuation: m.sizeAttenuation, depthWrite: m.depthWrite, depthTest: m.depthTest, transparent: m.transparent, renderOrder: sprite.renderOrder };
    // (the strip of his paint along the foot, the panel over it, the pale pink letters)
    out.probes[`tag-${dax.id}`] = { bar: hex(picture, 64, 46), panel: hex(picture, 4, 4), panelAlpha: picture.getContext('2d').getImageData(4, 4, 1, 1).data[3],
      letters: share(picture, [0, 0, 128, 44], (r, g, b) => r > 240 && g > 200 && b > 220) };
  }
  return out;
}

export async function captureRaceArt({ log = console.log } = {}) {
  const gate = gateSource();
  const code = await bundle();
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch({ executablePath: existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    // (a page with an address of its own, at the game's high quality: load-time/quality.js, which the views
    // import since Dec 24, writes its level into the address of a page that names none)
    await page.route('http://race-art.test/**', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><body></body></html>' }));
    await page.goto('http://race-art.test/?quality=high');
    await page.addScriptTag({ content: code });
    const tag = tagSource(), dax = daxTagSource();
    const got = await page.evaluate(pageCapture, { gate: gate.source, paint: gate.paint, tag, dax });
    const fonts = await page.evaluate(() => ['900 64px "Arial Black"', '900 64px "Helvetica Neue"', '900 64px Arial', '600 26px system-ui'].map((f) => [f, document.fonts.check(f)]));
    const files = new Map();
    for (const [name, url] of Object.entries(got.images)) files.set(name, Buffer.from(url.split(',')[1], 'base64'));
    // The pictures must be what the game means: a white label with red letters on each bottle, twice round; FINISH in white on the block.
    for (const [name, p] of Object.entries(got.probes)) {
      if (name.startsWith('nos-') && !(p.labelWhite > .3 && p.labelRed > .04 && p.labelRed < .6 && Math.abs(p.labelRed - p.labelRedSecond) < .01)) throw new Error(`${name}: the label did not draw (${JSON.stringify(p)})`);
      if (name === 'finish-banner' && !(p.letters > .08 && p.letters < .6 && p.block.toLowerCase() === gate.paint.toLowerCase())) throw new Error(`finish-banner: the word did not draw (${JSON.stringify(p)})`);
      if (name === 'arrow-board' && !(p.chevron === p.chevronTip && p.chevron !== p.panel && p.clearCorner === 1)) throw new Error(`arrow-board: the chevrons did not draw (${JSON.stringify(p)})`);
      if (name === 'arrow-gate' && !(p.chevron === p.bar && p.clearTop === 1 && p.band > .9)) throw new Error(`arrow-gate: the chevrons did not draw (${JSON.stringify(p)})`);
      if (name === `tag-${dax.id}` && !(p.bar === dax.paint.toLowerCase() && p.letters > .05 && p.letters < .5)) throw new Error(`${name}: DAX did not draw (${JSON.stringify(p)})`);
      else if (name.startsWith('tag-') && name !== `tag-${dax.id}` && !(p.bar === got.tags[name.slice(4)].paint.toLowerCase() && p.clearTop === 1 && p.clearBottom === 1 && p.letters > .02 && p.letters < .4)) throw new Error(`${name}: the name did not draw (${JSON.stringify(p)})`);
    }
    const record = {
      format: ART_FORMAT, formatVersion: ART_FORMAT_VERSION,
      inputs: artInputs(),
      images: Object.fromEntries([...files].map(([name, bytes]) => [name, { sha256: sha(bytes), bytes: bytes.length, size: got.sizes[name] }])),
      bottle: got.bottle, gate: got.gate, arrows: got.arrows, tags: got.tags, tag: got.tag, probes: got.probes,
      capturedWith: { browser: `${browser.browserType().name()} ${browser.version()}`, platform: process.platform, fonts: Object.fromEntries(fonts) },
    };
    log(`captured ${files.size} pictures (${[...files.values()].reduce((a, b) => a + b.length, 0)} bytes) with ${record.capturedWith.browser}`);
    return { record, files };
  } finally {
    await browser.close();
  }
}

/** The committed record and pictures, checked against each other; null when there is none. */
export function readRaceArt() {
  if (!existsSync(ART_FILE)) return null;
  const record = JSON.parse(readFileSync(ART_FILE, 'utf8'));
  const files = new Map();
  for (const [name, info] of Object.entries(record.images)) {
    const url = new URL(name, ART_DIR);
    if (!existsSync(url)) throw new Error(`race art: ${name} is missing (run node visionos/tools/capture-race-art.mjs)`);
    const bytes = readFileSync(url);
    if (sha(bytes) !== info.sha256) throw new Error(`race art: ${name} is not the picture its record names (run node visionos/tools/capture-race-art.mjs)`);
    files.set(name, bytes);
  }
  return { record, files };
}

/** Why the committed art is stale, or null when it is what the game's drawing code makes now. */
export function raceArtStale() {
  let art;
  try { art = readRaceArt(); } catch (e) { return e.message; }
  if (!art) return 'no race art yet';
  if (art.record.format !== ART_FORMAT || art.record.formatVersion !== ART_FORMAT_VERSION) return 'another format';
  const now = artInputs();
  const changed = Object.keys({ ...now, ...art.record.inputs }).filter((k) => now[k] !== art.record.inputs[k]);
  return changed.length ? `changed since the capture: ${changed.join(', ')}` : null;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes('--check')) {
    const why = raceArtStale();
    if (why) { console.error(`race art is stale (${why}): run node visionos/tools/capture-race-art.mjs`); process.exit(1); }
    console.log(`race art up to date (${Object.keys(readRaceArt().record.images).length} pictures)`);
  } else {
    const { record, files } = await captureRaceArt();
    mkdirSync(ART_DIR, { recursive: true });
    for (const [name, bytes] of files) writeFileSync(new URL(name, ART_DIR), bytes);
    writeFileSync(ART_FILE, JSON.stringify(record, null, 1) + '\n');
    console.log(`wrote ${fileURLToPath(ART_DIR)}`);
  }
}
