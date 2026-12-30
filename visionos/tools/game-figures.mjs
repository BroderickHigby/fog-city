// The figures of the people on the pavements, from the web game's own files and code.
//
// The game draws its promenade crowd in tiers (waterfront/promenade/view.js). Past its few skinned
// bodies nearest the camera, everyone is the humanoid vertex-animation figure
// (public/models/humanoid-crowd.glb with public/models/humanoid-vat.json and its animation data,
// decoded by assets/blender/runtime/humanoid-vat.ts): one body shape (variant), palette row, height
// and place in the walking cycle a person, picked from the person's id by view.js `lookOf`. That
// figure is what the Vision Pro drive draws for everyone.
//
// This module is the two halves of that, for the exporters:
//   figureLooks(state)   each person's look as view.js picks it, with the game's own wardrobe,
//                        runner, print and silhouette modules (export-people.mjs writes them into
//                        the people record)
//   bakeFigures(ids)     the figure's frames for the walk, idle and talk clips as the game's
//                        shader poses them (VatData, the CPU version of that shader), one mesh
//                        frame after another, for the body shapes the people use
//                        (export-scene.mjs writes them as a scene file)
// view.js keeps `lookOf` and the tiers inline in its page code, so the lines followed here are
// held by a drift guard (VIEW_LINES, visionos/tests/drift-guard.spec-node.mjs).
import { readFileSync } from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { createWalkingLooks, streetPrint } from '../../waterfront/promenade/wardrobe.mjs';
import { registerPrints } from '../../waterfront/promenade/disco.mjs';
import { addRunnerOutfits, runnerVatLook } from '../../waterfront/promenade/runners/index.js';
import { shapeSilhouettes } from '../../waterfront/promenade/silhouettes.mjs';
import { createStandbyLooks } from '../../waterfront/promenade/standby.mjs';
import { crowdPhase } from '../../waterfront/promenade/gait.mjs';
import { paletteTable, variantWeights, VatData, quatRotate } from '../../assets/blender/runtime/humanoid-vat.ts';

const root = new URL('../../', import.meta.url);

/** The game's files the figures come from. */
export const FIGURE_SOURCES = Object.freeze({
  meta: 'public/models/humanoid-vat.json',
  model: 'public/models/humanoid-crowd.glb',
  /** The animation data of the adult model's two levels of detail (meta.models.adult.lods[n].file). */
  data: Object.freeze(['public/models/humanoid-vat-adult-lod0.bin', 'public/models/humanoid-vat-adult-lod1.bin']),
});
/** The clips view.js plays on these tiers, in the order the drive numbers them (PEOPLE_CLIPS in drive-core.mjs). */
export const FIGURE_CLIPS = Object.freeze(['walk', 'idle', 'talk']);
/** The model whose figure every grown-up is (view.js: `createHumanoidVat(meta,'adult',lod,…)`). */
export const FIGURE_MODEL = 'adult';

/**
 * The lines of waterfront/promenade/view.js this module follows (a drift guard holds each):
 * how the metadata is prepared, and `lookOf`.
 */
export const VIEW_LINES = Object.freeze([
  "const meta = fetch(url('models/humanoid-vat.json')).then(r=>r.json()).then(shapeSilhouettes);",
  'addRunnerOutfits(meta);\n  registerPrints(meta);\n  const standby=createStandbyLooks(meta,first);',
  "const vat=createHumanoidVat(meta,'adult',lod,bin);",
  "const geo=crowdGlb.scene.getObjectByName('adult_lod'+lod).geometry;",
  'function hash(n){let h=n>>>0;h=Math.imul(h^(h>>>16),0x85ebca6b);h=Math.imul(h^(h>>>13),0xc2b2ae35);return (h^(h>>>16))>>>0;}\nconst unit=(n,salt)=>hash(n^salt)/4294967296;',
  'const variants=meta.variants.map((v,i)=>({...v,i})).filter(v=>!v.child);\n  const hairs=Object.keys(meta.palette.hair),walkingLook=createWalkingLooks(variants);\n  const runner=variants.find(v=>v.id===\'runner\');',
  "const canDress=w=>w.dog||w.leader>=0||w.mate>=0||state.tracks[w.track]?.kind==='plaza'||\n    w.role==='neighborhood resident'||w.role==='market shopper'||w.role==='market vendor'||w.role==='crosswalk';",
  `    const seed=w.look??hash(w.id);
    const {variant,outfit}=w.jog&&runner?{variant:runner,outfit:runner.outfits[0]}:walkingLook(w.id,unit(seed,1));
    const vh=variant.hair??hairs,hair=vh[Math.floor(unit(seed,3)*vh.length)];
    const skin=Math.floor(unit(seed,4)*meta.palette.skinTones.length);
    const [h0,h1]=variant.heightScale??[.96,1.04];
    l={variant:variant.i,palette:vat.palette.rowOf(outfit,hair,skin),height:h0+(h1-h0)*unit(seed,5),phase:crowdPhase(w.id,unit(seed,6))};
    if(w.jog)Object.assign(l,runnerVatLook(vat,w));
    else {
      const print=canDress(w)&&streetPrint(w.id);
      if(print){
        l.palette=vat.palette.rowOf(print.name,'dark_brown',skin);
        l.variant=vat.variantIndex('local');
      }else Object.assign(l,standby(vat,w.id));
    }`,
  'const walkMps=vat.clips[walk].speedMps??1.287,walkDuration=vat.clips[walk].durationS??1;',
]);

// (view.js: its own two functions)
function hash(n) { let h = n >>> 0; h = Math.imul(h ^ (h >>> 16), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); return (h ^ (h >>> 16)) >>> 0; }
const unit = (n, salt) => hash(n ^ salt) / 4294967296;

/**
 * The figure's metadata as the game's view has it once it is set up: the shipped file through
 * `shapeSilhouettes`, with the runners' outfits and the street prints added, and the looks kept
 * for the people by the opening camera (`standby`: none here; in the game they match the skinned
 * bodies that stand in for those few, a tier the drive does not draw).
 */
export function figureMeta() {
  const meta = shapeSilhouettes(JSON.parse(readFileSync(new URL(FIGURE_SOURCES.meta, root), 'utf8')));
  addRunnerOutfits(meta);
  registerPrints(meta);
  const standby = createStandbyLooks(meta, undefined);
  const palette = paletteTable(meta);
  // (humanoid-vat-three.ts createHumanoidVat: what `lookOf` asks of it)
  const vat = {
    palette,
    variantIndex(id) {
      const i = meta.variants.findIndex((v) => v.id === id);
      if (i < 0) throw new Error(`no variant ${id}`);
      return i;
    },
  };
  const clips = meta.clips[FIGURE_MODEL];
  const clip = (name) => { const c = clips.find((entry) => entry.name === name); if (!c) throw new Error(`no clip ${name} for ${FIGURE_MODEL}`); return c; };
  return { meta, standby, palette, vat, clip };
}

/**
 * Everyone's look, as view.js `lookOf` picks it for a person of the crowd's state (crowd.mjs):
 * { variant: the body shape's place in meta.variants, palette: its row in the palette table,
 * height: the figure's scale, phase: where in its cycle it starts }. Returned with what the looks
 * are picked from.
 */
export function figureLooks(state, prepared = figureMeta()) {
  const { meta, standby, vat } = prepared;
  const variants = meta.variants.map((v, i) => ({ ...v, i })).filter((v) => !v.child);
  const hairs = Object.keys(meta.palette.hair), walkingLook = createWalkingLooks(variants);
  const runner = variants.find((v) => v.id === 'runner');
  const canDress = (w) => w.dog || w.leader >= 0 || w.mate >= 0 || state.tracks[w.track]?.kind === 'plaza'
    || w.role === 'neighborhood resident' || w.role === 'market shopper' || w.role === 'market vendor' || w.role === 'crosswalk';
  function lookOf(w) {
    const seed = w.look ?? hash(w.id);
    const { variant, outfit } = w.jog && runner ? { variant: runner, outfit: runner.outfits[0] } : walkingLook(w.id, unit(seed, 1));
    const vh = variant.hair ?? hairs, hair = vh[Math.floor(unit(seed, 3) * vh.length)];
    const skin = Math.floor(unit(seed, 4) * meta.palette.skinTones.length);
    const [h0, h1] = variant.heightScale ?? [0.96, 1.04];
    const l = { variant: variant.i, palette: vat.palette.rowOf(outfit, hair, skin), height: h0 + (h1 - h0) * unit(seed, 5), phase: crowdPhase(w.id, unit(seed, 6)) };
    if (w.jog) Object.assign(l, runnerVatLook(vat, w));
    else {
      const print = canDress(w) && streetPrint(w.id);
      if (print) {
        l.palette = vat.palette.rowOf(print.name, 'dark_brown', skin);
        l.variant = vat.variantIndex('local');
      } else Object.assign(l, standby(vat, w.id));
    }
    return l;
  }
  return { ...prepared, looks: state.people.map(lookOf), lookOf };
}

/**
 * A fare's rider who is not one of the residents (the dispatch's own): promenade/crowd.mjs gives
 * them one of 997 ids from a million up, by where they are picked up
 * (`id:resident?.id??(1000000+(hash(Math.round(fare.pickup.s*10))%997))`; a drift guard holds the line).
 */
export const FARE_RIDERS = Object.freeze({ from: 1000000, count: 997 });

/**
 * The F line's riders (waterfront/streetcar/riders/riders.mjs): each new rider takes the next
 * serial, `id:ID_BASE+serial%ID_SPAN` from 810,000, and view.js picks their look by their id alone
 * (they carry no `look`, never jog, and no role it dresses). The first `count` serials' looks are
 * kept, about a hundred minutes of the line (a drive spawns about ten a minute); a rider past them
 * wears the look of their serial less a multiple of `count` (drive-core.mjs TRANSIT_RIDER_IDS).
 */
export const TRANSIT_RIDERS = Object.freeze({ from: 810000, count: 1000 });

/**
 * The looks as the people record keeps them: the body shapes and palette rows in use, each
 * numbered from 0 in the game's own order, and a row [shape, palette row, height, phase] a person.
 * `clips`: the three clips' own numbers (frames a second, how many, how long; the walk's ground
 * speed, which keeps a planted foot still).
 */
export function figureRecord(state, prepared = figureMeta(), { crosswalk = [], walkers = [], fliers = [], visitors = [] } = {}) {
  const { meta, palette, looks, clip, lookOf } = figureLooks(state, prepared);
  // (a fare's rider the dispatch sends is no resident: view.js picks their look by their id alone)
  const riders = Array.from({ length: FARE_RIDERS.count }, (_, k) => lookOf({ id: FARE_RIDERS.from + k }));
  const transit = Array.from({ length: TRANSIT_RIDERS.count }, (_, k) => lookOf({ id: TRANSIT_RIDERS.from + k }));
  // (the people at the crosswalks, `crosswalk`: crosswalks.mjs's own, by their id and their role,
  // which view.js dresses in a street print where it has one for the id)
  const crossers = crosswalk.map((w) => lookOf({ id: w.id, role: w.role }));
  // (the people who walk the side streets and the Ferry Building's market, `walkers`: by their id
  // and their role, which view.js dresses in a street print where it has one for the id)
  const walking = walkers.map((w) => lookOf({ id: w.id, role: w.role }));
  // (the Marina trail's two kite fliers, `fliers`: view.js createKites' own, by their id and their
  // role, which view.js does not dress)
  const flying = fliers.map((w) => lookOf({ id: w.id, role: w.role }));
  // (the lagoon walk's walkers and West Bluff's shop visitor, `visitors`: main.js's lagoonVisitors and
  // shopVisitors among the view's otherPeople, by their id, which view.js does not dress)
  const visiting = visitors.map((w) => lookOf({ id: w.id, role: w.role }));
  const everyone = [...looks, ...riders, ...transit, ...crossers, ...walking, ...flying, ...visiting];
  const shapes = [...new Set(everyone.map((l) => l.variant))].sort((a, b) => a - b);
  // (the residents' and the dispatch's rows in the game's order, then the rows only the F line's
  // riders wear, then those only the people at the crosswalks wear, each in the game's order
  // after the others: the others keep the numbers they had)
  const sorted = (list) => [...new Set(list.map((l) => l.palette))].sort((a, b) => a - b);
  const kept = sorted([...looks, ...riders]);
  const rows = [...kept, ...sorted(transit).filter((r) => !kept.includes(r))];
  rows.push(...sorted(crossers).filter((r) => !rows.includes(r)));
  rows.push(...sorted(walking).filter((r) => !rows.includes(r)));
  rows.push(...sorted(flying).filter((r) => !rows.includes(r)));
  rows.push(...sorted(visiting).filter((r) => !rows.includes(r)));
  for (const l of everyone) {
    if (!(l.height > 0.5 && l.height < 1.5) || !Number.isFinite(l.phase) || !meta.variants[l.variant] || !palette.rows[l.palette]) throw new Error('a person has no figure: ' + JSON.stringify(l));
    if (meta.variants[l.variant].model !== FIGURE_MODEL) throw new Error(`a person is a ${meta.variants[l.variant].model}, which the drive has no figure for`);
  }
  const walk = clip('walk');
  return {
    sources: FIGURE_SOURCES,
    model: FIGURE_MODEL,
    slots: meta.slots,
    clips: FIGURE_CLIPS.map((name) => { const c = clip(name); return { name, fps: c.fps, frames: c.frameCount, duration: c.durationS }; }),
    // (view.js: `const walkMps=vat.clips[walk].speedMps??1.287,walkDuration=vat.clips[walk].durationS??1;`)
    walk: { mps: walk.speedMps ?? 1.287, duration: walk.durationS ?? 1 },
    shapes: shapes.map((i) => meta.variants[i].id),
    // (sRGB, a colour a slot of meta.slots)
    palette: rows.map((r) => palette.rows[r]),
    looks: looks.map((l) => [shapes.indexOf(l.variant), rows.indexOf(l.palette), l.height, l.phase]),
    // (and a row for each rider the dispatch can send, FARE_RIDERS.from + k: the drive lists them after the residents)
    riders: riders.map((l) => [shapes.indexOf(l.variant), rows.indexOf(l.palette), l.height, l.phase]),
    // (and one for each of the F line's first riders, TRANSIT_RIDERS.from + k: after the dispatch's)
    transit: transit.map((l) => [shapes.indexOf(l.variant), rows.indexOf(l.palette), l.height, l.phase]),
    // (and one for each person at the crosswalks, in crosswalks.mjs's order: after the F line's)
    crosswalk: crossers.map((l) => [shapes.indexOf(l.variant), rows.indexOf(l.palette), l.height, l.phase]),
    // (and one for each person who walks the side streets or the market, [id, shape, palette row, height, phase], by their id)
    walkers: walking.map((l, k) => [walkers[k].id, shapes.indexOf(l.variant), rows.indexOf(l.palette), l.height, l.phase]),
    // (and one for each of the Marina trail's kite fliers, [id, shape, palette row, height, phase], by their id: after the walkers')
    fliers: flying.map((l, k) => [fliers[k].id, shapes.indexOf(l.variant), rows.indexOf(l.palette), l.height, l.phase]),
    // (and one for each of the lagoon walk's walkers and West Bluff's shop visitor, [id, shape, palette row, height, phase]: after the fliers')
    visitors: visiting.map((l, k) => [visitors[k].id, shapes.indexOf(l.variant), rows.indexOf(l.palette), l.height, l.phase]),
  };
}

export const FIGURE_FORMAT = 'fog-city-vision-figures';
export const FIGURE_FORMAT_VERSION = 1;
/** The scene's file of figure frames (export-scene.mjs). */
export const FIGURES_FILE = 'figures.fcfig';
/**
 * The figure's material as the game makes it (assets/blender/runtime/humanoid-vat-three.ts
 * createHumanoidVat: `new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0 })`, its colour
 * the palette row's by the vertex's slot; a drift guard holds the line).
 */
export const FIGURE_MATERIAL = Object.freeze({ roughness: 0.8, metallic: 0 });
const MAGIC = 'FCFG';

let reading = null;
async function crowdModel() {
  reading ??= (async () => {
    await MeshoptDecoder.ready;
    const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
    return io.read(new URL(FIGURE_SOURCES.model, root).pathname);
  })();
  return reading;
}

/**
 * The figure's frames for body shapes `ids` (meta.variants ids), as one file:
 *
 *   "FCFG", the header's byte length (uint32), the header (JSON, padded with spaces to a multiple
 *   of 4), then the data the header's offsets count into from its own start, all little-endian.
 *
 * Header: { format, version, slots, clips: [{ name, first, frames, fps, duration }] (`first`: the
 * clip's first frame among the file's frames), frames, lods: [{ lod, vertices, triangles,
 * indices (uint16 x 3 a triangle), slots (uint8 a vertex: its place in the palette),
 * shapes: [{ id, min, size (the box all its frames lie in), positions (uint16 x 3 a vertex a
 * frame, 0..65535 across the box), normals (int8 x 3 a vertex a frame, 127 long) }] }] }.
 *
 * A frame is the game's own pose: VatData.decodeFrames at the clip's stored frame (the baked
 * position with the shape's rest deltas turned by the vertex's bone rotation) and the shader's
 * normal (`vatRotate(vatQ, normalize(normal + vatDn))`).
 */
export async function bakeFigures(ids, prepared = figureMeta()) {
  const { meta, clip } = prepared;
  const doc = await crowdModel();
  const clips = [];
  const frames = [];
  for (const name of FIGURE_CLIPS) {
    const c = clip(name);
    if (!c.loop) throw new Error(`the ${name} clip does not loop`);
    clips.push({ name, first: frames.length, frames: c.frameCount, fps: c.fps, duration: c.durationS });
    for (let k = 0; k < c.frameCount; k++) frames.push(c.startFrame + k);
  }
  const chunks = [];
  let at = 0;
  const put = (typed) => {
    const bytes = Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength);
    const offset = at;
    chunks.push(bytes);
    at += bytes.length;
    const pad = (4 - (at % 4)) % 4;
    if (pad) { chunks.push(Buffer.alloc(pad)); at += pad; }
    return offset;
  };
  const lods = [];
  for (const [key, lod] of Object.entries(meta.models[FIGURE_MODEL].lods).sort((a, b) => Number(a[0]) - Number(b[0]))) {
    const mesh = doc.getRoot().listMeshes().find((m) => m.getName() === lod.mesh);
    const prim = mesh?.listPrimitives()[0];
    if (!prim || mesh.listPrimitives().length !== 1) throw new Error(`no single mesh ${lod.mesh} in ${FIGURE_SOURCES.model}`);
    const vid = prim.getAttribute('_VID'), slot = prim.getAttribute('_SLOT'), rest = prim.getAttribute('NORMAL'), index = prim.getIndices();
    const n = vid.getCount();
    if (n !== lod.vertexCount || n > 65535) throw new Error(`${lod.mesh}: ${n} vertices, ${lod.vertexCount} in the animation data`);
    if (index.getCount() !== lod.triangles * 3) throw new Error(`${lod.mesh}: ${index.getCount() / 3} triangles, ${lod.triangles} recorded`);
    const data = new VatData(lod, readFileSync(new URL('public/models/' + lod.file, root)));
    const texel = Array.from({ length: n }, (_, i) => Math.round(vid.getScalar(i)));
    const normal = Array.from({ length: n }, (_, i) => rest.getElement(i, [0, 0, 0]));
    const shapes = [];
    for (const id of ids) {
      const variant = meta.variants.find((v) => v.id === id);
      if (!variant || variant.model !== FIGURE_MODEL) throw new Error(`no ${FIGURE_MODEL} body shape ${id}`);
      const weights = variantWeights(meta, variant);
      const all = new Float64Array(frames.length * n * 3), normals = new Int8Array(frames.length * n * 3);
      const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
      frames.forEach((frame, f) => {
        for (let i = 0; i < n; i++) {
          const v = texel[i], { position, rotation } = data.decodeFrames(frame, frame, 0, weights, v);
          // (the shader: `vatDn += w * texelFetch(vatMorph, vatTexel(float(2 * k + 1)), 0).xyz;` then
          // `vec3 objectNormal = vatRotate(vatQ, normalize(normal + vatDn));`)
          const d = [normal[i][0], normal[i][1], normal[i][2]];
          for (let k = 0; k < weights.length; k++) {
            if (!weights[k]) continue;
            const m = data.morph(k, v, 1);
            d[0] += weights[k] * m[0]; d[1] += weights[k] * m[1]; d[2] += weights[k] * m[2];
          }
          const length = Math.hypot(d[0], d[1], d[2]) || 1;
          const turned = quatRotate(rotation, [d[0] / length, d[1] / length, d[2] / length]);
          const long = Math.hypot(turned[0], turned[1], turned[2]) || 1;
          const o = (f * n + i) * 3;
          for (let c = 0; c < 3; c++) {
            all[o + c] = position[c];
            min[c] = Math.min(min[c], position[c]);
            max[c] = Math.max(max[c], position[c]);
            normals[o + c] = Math.round(turned[c] / long * 127);
          }
        }
      });
      const size = max.map((m, c) => Math.max(1e-6, m - min[c]));
      const positions = new Uint16Array(all.length);
      for (let o = 0; o < all.length; o++) positions[o] = Math.round((all[o] - min[o % 3]) / size[o % 3] * 65535);
      shapes.push({ id, min, size, positions: put(positions), normals: put(normals) });
    }
    const indices = new Uint16Array(index.getCount());
    for (let i = 0; i < indices.length; i++) indices[i] = index.getScalar(i);
    const slots = new Uint8Array(n);
    for (let i = 0; i < n; i++) slots[i] = Math.round(slot.getScalar(i));
    if (slots.some((s) => s >= meta.slots.length)) throw new Error(`${lod.mesh}: a vertex names a palette slot the figure does not have`);
    lods.push({ lod: Number(key), vertices: n, triangles: lod.triangles, indices: put(indices), slots: put(slots), shapes });
  }
  const header = { format: FIGURE_FORMAT, version: FIGURE_FORMAT_VERSION, model: FIGURE_MODEL, slots: meta.slots.length, clips, frames: frames.length, lods };
  let text = JSON.stringify(header);
  text += ' '.repeat((4 - (Buffer.byteLength(text) % 4)) % 4);
  const head = Buffer.alloc(8);
  head.write(MAGIC, 0, 'latin1');
  head.writeUInt32LE(Buffer.byteLength(text), 4);
  return { header, file: Buffer.concat([head, Buffer.from(text, 'utf8'), ...chunks]) };
}

/**
 * The game's figure at each level of detail as its shader reads it: the level's animation data
 * (VatData), each vertex's place in it (`_VID`) and its rest normal, in the order the bake keeps the
 * vertices.
 */
export async function figureLevels(prepared = figureMeta()) {
  const { meta } = prepared;
  const doc = await crowdModel();
  return Object.entries(meta.models[FIGURE_MODEL].lods).sort((a, b) => Number(a[0]) - Number(b[0])).map(([, lod]) => {
    const prim = doc.getRoot().listMeshes().find((m) => m.getName() === lod.mesh).listPrimitives()[0];
    const vid = prim.getAttribute('_VID'), rest = prim.getAttribute('NORMAL'), n = vid.getCount();
    return {
      data: new VatData(lod, readFileSync(new URL('public/models/' + lod.file, root))),
      texel: Array.from({ length: n }, (_, i) => Math.round(vid.getScalar(i))),
      normal: Array.from({ length: n }, (_, i) => rest.getElement(i, [0, 0, 0])),
    };
  });
}

/**
 * A figure on its way from one stored frame to the next as the app draws a full figure (the kit's
 * FigureFile.blend, in single precision there): each vertex the share `t` of the way between file
 * frames `f0` and `f1` (the stored 65,535ths mixed, then put in the shape's box), its normal the two
 * stored normals made 1 long, mixed by the same share and made 1 long again. `read`: readFigures'.
 */
export function blendFigureFrames(read, lod, shape, f0, f1, t) {
  const l = read.header.lods[lod], s = l.shapes[shape], n = l.vertices;
  const a = read.frame(lod, shape, f0), b = read.frame(lod, shape, f1);
  const positions = new Float64Array(n * 3), normals = new Float64Array(n * 3);
  for (let o = 0; o < n * 3; o++) positions[o] = a.positions[o] + (b.positions[o] - a.positions[o]) * t;
  for (let i = 0; i < n; i++) {
    const u = [0, 1, 2].map((c) => a.normals[i * 3 + c]), v = [0, 1, 2].map((c) => b.normals[i * 3 + c]);
    const lu = Math.hypot(...u), lv = Math.hypot(...v);
    const p = lu > 0 ? u.map((x) => x / lu) : [0, 1, 0], q = lv > 0 ? v.map((x) => x / lv) : [0, 1, 0];
    const m = p.map((x, c) => x + (q[c] - x) * t), lm = Math.hypot(...m);
    for (let c = 0; c < 3; c++) normals[i * 3 + c] = lm > 1e-6 ? m[c] / lm : p[c];
  }
  return { positions, normals, box: { min: s.min, size: s.size } };
}

/**
 * What the game's shader draws of a figure on its way between two of its stored frames (game frames,
 * as clipFrame gives them): VatData.decodeFrames at (f0, f1, t), the shape's rest deltas turned by the
 * mixed rotation, and the normal turned by it (`vatRotate(vatQ, normalize(normal + vatDn))`): the
 * bake's pose at a share between two frames. `data`: the level's VatData, `normal`: the mesh's rest
 * normals, `weights`: the shape's.
 */
export function shaderPose(data, weights, normal, vertex, f0, f1, t) {
  const { position, rotation } = data.decodeFrames(f0, f1, t, weights, vertex);
  const d = [normal[0], normal[1], normal[2]];
  for (let k = 0; k < weights.length; k++) {
    if (!weights[k]) continue;
    const m = data.morph(k, vertex, 1);
    d[0] += weights[k] * m[0]; d[1] += weights[k] * m[1]; d[2] += weights[k] * m[2];
  }
  const length = Math.hypot(d[0], d[1], d[2]) || 1;
  const turned = quatRotate(rotation, [d[0] / length, d[1] / length, d[2] / length]);
  const long = Math.hypot(turned[0], turned[1], turned[2]) || 1;
  return { position, normal: turned.map((c) => c / long) };
}

/** A baked file read back (what the app's reader does, FigureFile in the kit): its header and typed views of a shape's frames. */
export function readFigures(file) {
  if (file.subarray(0, 4).toString('latin1') !== MAGIC) throw new Error('not a figures file');
  const length = file.readUInt32LE(4), header = JSON.parse(file.subarray(8, 8 + length).toString('utf8'));
  if (header.format !== FIGURE_FORMAT || header.version !== FIGURE_FORMAT_VERSION) throw new Error('not a figures file this reader knows');
  const data = file.subarray(8 + length);
  const copy = (offset, bytes) => { const out = new Uint8Array(bytes); out.set(data.subarray(offset, offset + bytes)); return out.buffer; };
  return {
    header,
    indices: (lod) => new Uint16Array(copy(header.lods[lod].indices, header.lods[lod].triangles * 6)),
    slots: (lod) => new Uint8Array(copy(header.lods[lod].slots, header.lods[lod].vertices)),
    /** A frame's vertices in metres, and its normals as they are stored. */
    frame(lod, shape, frame) {
      const l = header.lods[lod], s = l.shapes[shape], n = l.vertices;
      const q = new Uint16Array(copy(s.positions + frame * n * 6, n * 6)), normals = new Int8Array(copy(s.normals + frame * n * 3, n * 3));
      const positions = new Float64Array(n * 3);
      for (let o = 0; o < positions.length; o++) positions[o] = s.min[o % 3] + q[o] / 65535 * s.size[o % 3];
      return { positions, normals };
    },
  };
}
