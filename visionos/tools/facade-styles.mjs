// The web game's building facades sorted into the looks the app draws them in.
//
// The game's building shader (src/render/materials.ts BUILDING_FRAGMENT, with the facade kit of
// facade-textures.ts and the window atlas of window-atlas.ts wrapped round it) draws every wall
// from a few numbers a building carries: its parcel's finish colour and sash, its storey height
// and glazing, its year, its family (stone, deco, brick, home, modern) and a seed. RealityKit has
// no such shader, so capture-facades.mjs renders the game's own material over a piece of wall
// that repeats, once for each look here, and the city's walls wear those pictures
// (export-scene.mjs).
//
// A look is what changes the picture: the facade kit layer the shader picks (`fcKitLayerFor`), the
// glazing class (the shop band starts at 0.35, the tall shop band at 0.8), a home's dark trim
// (seed < 0.44), arched heads (stone seed > 0.35, homes seed > 0.72), a modern tower's glass stock
// (its tint, which also colours its reflection) and the narrower windows of a building from before
// 1910 (`vFcFacade.z` 0.01 to 0.37). Looks with little wall in the slice are folded into the
// nearest one of the same layer. Each look is drawn as its representative building would be (the
// member nearest the look's median storey and glazing): the rest of a look's buildings take its
// window rhythm at their own storey height and column width, and their own finish colour (a tint).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createTileLoader } from '../../src/render/gltf-loader.ts';
import { characterizeBuildings } from '../../src/render/building-character.ts';
import { tileLayer } from '../../src/render/materials.ts';
import { facadeGrid } from '../../src/render/tile-geometry.ts';

const root = new URL('../../', import.meta.url);

/** The facade kit's six layers (public/textures/facades/facade-kit.json), by the shader's index. */
export const FACADE_LAYERS = Object.freeze(['stone', 'deco', 'brick', 'stucco', 'lap', 'curtain']);
/** facade-textures.ts `fcKitLayerFor( family, seed )`. */
export const kitLayerFor = (family, seed, rows = 0) => (family < 0.5 ? 0 : family < 1.5 ? 1 : family < 2.5 ? 2 : family < 3.5 ? (seed > 0.55 && rows < 3.9 ? 4 : 3) : 5);
/** The rows of windows up a building's wall, as the shader counts them for the kit (`vFcBuilding.z / fcBaseGrid.y`): lap siding is for houses of fewer than 3.9. */
export const rowsOf = (b) => b.height / facadeGrid(b.storeyM, b.glazing).floorH;
/** Glazing classes: no windows (the shader draws none at 0.04 or less), wide-spaced (column 6 m below 0.2), plain, shop band (0.35), tall shop band (0.8). */
export const GLAZING_CLASSES = Object.freeze([
  { id: 'none', below: 0.04 }, { id: 'blank', below: 0.2 }, { id: 'low', below: 0.35 }, { id: 'mid', below: 0.8 }, { id: 'high', below: Infinity },
]);
export const glazingClass = (g) => GLAZING_CLASSES.findIndex((c) => g < c.below);
/** The shader's glass stock: `fract( fcSeed * 17.41 + fcSeed * fcSeed * 41.27 )` in quarters (bronze, green, blue, grey). */
export const GLASS_STOCKS = Object.freeze(['bronze', 'green', 'blue', 'grey']);
export function glassStock(seed) {
  const t = seed * 17.41 + seed * seed * 41.27, f = t - Math.floor(t);
  return f < 0.25 ? 0 : f < 0.52 ? 1 : f < 0.78 ? 2 : 3;
}
/** `historic` in the shader: windows narrowed for a year before about 1910. */
export const isOld = (date) => date > 0.01 && date < 0.37;
/** A look folds into another when it has less than this share of the slice's wall. */
export const FACADE_MIN_SHARE = 0.0075;

/**
 * waterfront/city-air/shaders.js `fcAirWall`, which waterfront/city.js wraps round the shared
 * building material after the facade kit and the window atlas (createCityAir, AIR_COLOR right
 * after the shader sets a wall to its parcel's finish): homes (family 3) and the masonry flats
 * from before 1945 (family 0) are moved toward North Beach's whites, creams and greys by their
 * seed, and the other families keep their finish. The class is picked in float32 as the GPU picks
 * it. A building's finish below is this colour; capture-facades.mjs renders sample buildings
 * through the game's own city-air shader and checks the two agree.
 */
export function airWall(c, seed, family) {
  if (family > 0.5 && (family < 2.5 || family > 3.5)) return [...c];
  const f = Math.fround, fract = (x) => f(x - Math.floor(x));
  const s = f(Math.min(Math.max(seed, 0), 1));
  const k = fract(f(f(s * f(13.71)) + f(0.31)));
  const mix = (to, t) => c.map((v, i) => v * (1 - t) + to[i] * t);
  if (k < 0.24) { const w = 0.9 + 0.16 * fract(f(s * f(91.3))); return mix([0.40 * w, 0.39 * w, 0.365 * w], 0.7); }
  if (k < 0.42) return mix([0.34, 0.335, 0.32], 0.7);
  if (k < 0.50) return mix([0.24, 0.175, 0.12], 0.65);
  const l = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  return mix([l, l, l], 0.35).map((v) => v * 0.84);
}
/** Which of fcAirWall's four repaints a seed takes (0 light cream-grey, 1 grey, 2 brown, 3 its own colour greyed a third). */
export function airWallClass(seed) {
  const f = Math.fround, s = f(Math.min(Math.max(seed, 0), 1)), t = f(f(s * f(13.71)) + f(0.31)), k = f(t - Math.floor(t));
  return k < 0.24 ? 0 : k < 0.42 ? 1 : k < 0.5 ? 2 : 3;
}

/** fcAirRoof's six roof finishes (linear): white membrane, light cap sheet, aged cap sheet, torch-down, tan gravel, red-brown coating. */
export const AIR_ROOFS = Object.freeze([[0.34, 0.345, 0.34], [0.225, 0.222, 0.215], [0.135, 0.133, 0.128], [0.062, 0.062, 0.064], [0.165, 0.138, 0.105], [0.135, 0.068, 0.048]]);
/** Which of the six a characterized building's roof takes (`k = fract( s * 7.31 + 0.137 )`, in float32). */
export function airRoofClass(seed) {
  const f = Math.fround, s = f(Math.min(Math.max(seed, 0), 1)), t = f(f(s * f(7.31)) + f(0.137)), k = f(t - Math.floor(t));
  return k < 0.16 ? 0 : k < 0.46 ? 1 : k < 0.70 ? 2 : k < 0.84 ? 3 : k < 0.95 ? 4 : 5;
}
/**
 * How light a building's roof is against its finish: fcAirRoof's `0.9 + 0.2 * fract( s * 53.7 )`, its
 * stains (`0.82 + 0.3 * stain`, a value noise of mean one half, so 0.97 over a roof) and the
 * parcel's shade the shader applies to every characterized surface after (`0.965 + fcSeed * 0.07`).
 * The gravel grain and the roof's joints and patches average out.
 */
export function airRoofShade(seed) {
  const f = Math.fround, s = f(Math.min(Math.max(seed, 0), 1)), t = f(s * f(53.7));
  return (0.9 + 0.2 * (t - Math.floor(t))) * 0.97 * (0.965 + s * 0.07);
}

/** The look a building wears, as a key. */
export function facadeKey(b) {
  const layer = kitLayerFor(b.family, b.seed, rowsOf(b));
  const parts = [FACADE_LAYERS[layer], GLAZING_CLASSES[glazingClass(b.glazing)].id];
  if (layer === 3 && b.seed < 0.44) parts.push('dark');
  if ((layer === 0 && b.seed > 0.35) || (layer === 4 && b.seed > 0.72)) parts.push('arched');
  if (layer === 5) parts.push(GLASS_STOCKS[glassStock(b.seed)]);
  if (isOld(b.date)) parts.push('old');
  return parts.join('-');
}
const keyParts = (key) => {
  const p = key.split('-');
  return { layer: p[0], glazing: GLAZING_CLASSES.findIndex((c) => c.id === p[1]), dark: p.includes('dark'), arched: p.includes('arched'), stock: GLASS_STOCKS.find((s) => p.includes(s)) ?? null, old: p.includes('old') };
};
function keyDistance(a, b) {
  const p = keyParts(a), q = keyParts(b);
  if (p.layer !== q.layer) return Infinity;
  return Math.abs(p.glazing - q.glazing) * 10 + (p.dark !== q.dark) * 3 + (p.arched !== q.arched) * 2 + (p.stock !== q.stock) + (p.old !== q.old);
}

/**
 * The slice's city tiles through the game's own tile loader and `characterizeBuildings`, as
 * waterfront/city.js streams them: per tile, the buildings and, per vertex of the tile's
 * building mesh, the `_building` and `_frontage` values the shader reads.
 */
export async function characterizeSlice(tiles) {
  const loader = createTileLoader();
  const out = new Map();
  for (const name of tiles) {
    const bytes = readFileSync(new URL(`public/tiles/sf/${name}.glb`, root));
    const gltf = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
    const colliders = new Map(JSON.parse(readFileSync(new URL(`public/tiles/sf/${name}.collider.json`, root), 'utf8')).buildings.map((b) => [b.id, b]));
    gltf.scene.updateMatrixWorld(true);
    const meshes = [];
    gltf.scene.traverse((mesh) => {
      if (!mesh.isMesh) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const geo = mesh.geometry;
      // (city.js: the node's ranges go to the geometry, for a building layer)
      if (!geo.userData.fcBuildings && Array.isArray(mesh.userData.buildings)) geo.userData.fcBuildings = mesh.userData.buildings;
      if (!Array.isArray(geo.userData.fcBuildings) || !mats.some((m) => tileLayer(m.name, mesh.name) === 'building')) return;
      const chars = characterizeBuildings(geo, mesh.matrixWorld, colliders);
      const building = geo.getAttribute('_building').array, frontage = geo.getAttribute('_frontage').array, facade = geo.getAttribute('_facade');
      const index = geo.getIndex();
      const ranges = new Map(geo.userData.fcBuildings.map(([id, first]) => [id, first]));
      const buildings = chars.map((c) => {
        const v = index.getX(ranges.get(c.id));
        return {
          id: c.id, seed: c.seed, family: c.family, height: c.height, baseY: c.baseY,
          storeyM: facade.getX(v) * 8, glazing: facade.getY(v), date: facade.getZ(v),
          // (the wall colour the game draws: the parcel's finish through city-air's repaint)
          parcelFinish: [0, 1, 2].map((k) => frontage[v * 4 + k] / 255),
          finish: airWall([0, 1, 2].map((k) => frontage[v * 4 + k] / 255), building[v * 4], c.family), sash: frontage[v * 4 + 3],
          area: c.walls.reduce((s, w) => s + Math.hypot(w.bx - w.ax, w.bz - w.az) * (w.top - w.bottom), 0),
        };
      });
      meshes.push({ node: mesh.name, vertices: geo.getAttribute('position').count, building, frontage, buildings });
    });
    out.set(name, meshes);
  }
  return out;
}

/** The facade kit's layer sizes (metres a repeat), from the game's manifest. */
export function kitSizes() {
  const kit = JSON.parse(readFileSync(new URL('public/textures/facades/facade-kit.json', root), 'utf8'));
  return kit.layers.map((l) => l.sizeM);
}

/** Area-weighted median of `value(b)` over buildings. */
function median(list, value) {
  const s = list.map((b) => [value(b), b.area]).sort((a, b) => a[0] - b[0]);
  const half = s.reduce((t, x) => t + x[1], 0) / 2;
  let acc = 0;
  for (const [v, a] of s) { acc += a; if (acc >= half) return v; }
  return s.at(-1)[0];
}

/**
 * The piece of wall that repeats for a representative: N columns by M floors, starting K floors
 * up (K covers the shop band; a look without one starts a floor up, clear of the shader's darker
 * foot of the wall), N a multiple of the shader's pier grouping (2 columns, 3 for seed > 0.55),
^ * at least 8 windows, and N, M picked so the facade kit's repeat fits the piece nearly a whole
 * number of times in a small picture (the capture stretches the kit by what is left: `kitStretch`).
 */
export function facadeTile(rep, kitSizeM) {
  const grid = facadeGrid(rep.storeyM, rep.glazing);
  const group = 2 + (rep.seed > 0.55 ? 1 : 0);
  const fit = (lengthM) => { const n = Math.max(1, Math.round(lengthM / kitSizeM)); return lengthM / n / kitSizeM; };
  // (a stretch within 3 % costs nothing; past it, 1 % costs about as much as 50 m2 more picture)
  const cost = (s) => Math.max(0, Math.abs(Math.log(s)) - 0.03) * 10;
  let best = null;
  for (let N = group; N <= 12; N += group) {
    for (const M of [2, 3, 4]) {
      const w = N * grid.colW, h = M * grid.floorH;
      if (w > 24.5 || h > 24.5 || N * M < 8) continue;
      const sx = fit(w), sy = fit(h);
      const c = cost(sx) + cost(sy) + (w * h) / 500;
      if (!best || c < best.c) best = { N, M, w, h, sx, sy, c };
    }
  }
  const K = grid.shopH > 0 ? Math.max(1, Math.ceil(grid.shopH / grid.floorH - 1e-6)) : 0;
  const upper = { x0: 0, y0: Math.max(K, 1) * grid.floorH, w: best.w, h: best.h, kitStretch: [best.sx, best.sy] };
  // (the ground piece is laid once up the wall, so only its width repeats: the kit keeps its height)
  const ground = K > 0 ? { x0: 0, y0: 0, w: best.w, h: K * grid.floorH, kitStretch: [best.sx, 1] } : null;
  return { columns: best.N, floors: best.M, shopFloors: K, colW: grid.colW, floorH: grid.floorH, shopH: grid.shopH, upper, ground };
}

/**
 * The looks of the slice's buildings: each with its representative, its tile, the finish the
 * capture paints it in (the brightest of its buildings' finishes per channel, so every building's
 * tint stays at or below one), and the keys folded into it.
 */
export function facadeStyles(characterized) {
  const all = [...characterized.values()].flat().flatMap((m) => m.buildings);
  const byKey = new Map();
  for (const b of all) { const k = facadeKey(b); (byKey.get(k) ?? byKey.set(k, []).get(k)).push(b); }
  const areaOf = (list) => list.reduce((s, b) => s + b.area, 0);
  const total = areaOf(all);
  const keys = [...byKey.keys()].sort();
  const kept = keys.filter((k) => areaOf(byKey.get(k)) >= total * FACADE_MIN_SHARE);
  const folds = {};
  for (const k of keys) {
    if (kept.includes(k)) { folds[k] = k; continue; }
    const into = [...kept].sort((a, b) => keyDistance(k, a) - keyDistance(k, b) || areaOf(byKey.get(b)) - areaOf(byKey.get(a)))[0];
    // a layer with no large look keeps its biggest look
    folds[k] = Number.isFinite(keyDistance(k, into)) ? into : k;
  }
  for (const k of keys) if (folds[k] === k && !kept.includes(k)) kept.push(k);
  kept.sort();
  const sizes = kitSizes();
  const styles = kept.map((key) => {
    const own = byKey.get(key), members = keys.filter((k) => folds[k] === key).flatMap((k) => byKey.get(k));
    const tStorey = median(own, (b) => b.storeyM), tGlazing = median(own, (b) => b.glazing);
    const rep = [...own].sort((a, b) =>
      (Math.abs(a.storeyM - tStorey) / tStorey + Math.abs(a.glazing - tGlazing) * 5) - (Math.abs(b.storeyM - tStorey) / tStorey + Math.abs(b.glazing - tGlazing) * 5)
      || b.area - a.area || (a.id < b.id ? -1 : 1))[0];
    const layer = kitLayerFor(rep.family, rep.seed, rowsOf(rep));
    const finish = [0, 1, 2].map((k) => Math.max(...members.map((b) => b.finish[k])));
    return {
      id: key, keys: keys.filter((k) => folds[k] === key), buildings: members.length, wallM2: Math.round(areaOf(members)),
      rep: { id: rep.id, seed: rep.seed, family: rep.family, storeyM: rep.storeyM, glazing: rep.glazing, date: rep.date, sash: rep.sash, height: rep.height, finish: rep.finish },
      layer: FACADE_LAYERS[layer], finish, tile: facadeTile(rep, sizes[layer]),
    };
  });
  return { styles, folds, total: Math.round(total) };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { SLICE_FILE } = await import('./export-slice.mjs');
  const slice = JSON.parse(readFileSync(SLICE_FILE('embarcadero'), 'utf8'));
  const { styles, total } = facadeStyles(await characterizeSlice(slice.render.tiles));
  for (const s of styles) console.log(s.id.padEnd(28), String(s.buildings).padStart(5), `${Math.round(s.wallM2 / total * 1000) / 10}%`.padStart(6), s.keys.length > 1 ? `(+${s.keys.filter((k) => k !== s.id).join(', ')})` : '', JSON.stringify({ g: s.rep.glazing.toFixed(3), st: s.rep.storeyM.toFixed(2), N: s.tile.columns, M: s.tile.floors, K: s.tile.shopFloors, w: s.tile.upper.w.toFixed(1), h: s.tile.upper.h.toFixed(1), kit: s.tile.upper.kitStretch.map((v) => v.toFixed(3)) }));
}
