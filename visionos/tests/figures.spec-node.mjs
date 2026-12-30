// The figures of the people on the pavements. The web game draws its promenade crowd in tiers
// (waterfront/promenade/view.js, a page file): past a few skinned bodies nearest the camera,
// everyone is the humanoid vertex-animation figure, one body shape, palette row, height and place
// in the walking cycle a person, posed in the vertex shader from animation textures. The drive
// carries that figure three ways, each held here to the game's own code and data:
//   the looks     visionos/tools/game-figures.mjs figureLooks follows view.js `lookOf` with the
//                 game's own wardrobe, runner, print and silhouette modules; export-people.mjs
//                 writes them into the people record (the drift guard holds view.js's lines)
//   the frames    bakeFigures poses the figure with the game's own decoder of its animation data
//                 (assets/blender/runtime/humanoid-vat.ts VatData, the CPU twin of the shader);
//                 export-scene.mjs writes them as a scene file
//   who is drawn  the drive core's peoplePacked lists the people in sight as view.js does
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createDriveCore, PEOPLE_VIEW, PEOPLE_CLIPS, PEOPLE_MOVING, PEOPLE_JOG, PEOPLE_ROW, CORE_VERSION } from '../core/drive-core.mjs';
import { createBridge, MODES } from '../core/bridge.mjs';
import { decodeGraph } from '../core/people.mjs';
import { PEOPLE_FILE, placeVisitors } from '../tools/export-people.mjs';
import { SCENE_DIR } from '../tools/export-scene.mjs';
import { figureMeta, figureLooks, figureRecord, bakeFigures, readFigures, figureLevels, blendFigureFrames, shaderPose, FIGURE_CLIPS, FIGURE_MODEL, FIGURE_SOURCES, FIGURE_FORMAT, FIGURES_FILE, FIGURE_MATERIAL, TRANSIT_RIDERS } from '../tools/game-figures.mjs';
import { ID_BASE as RIDER_ID_BASE, ID_SPAN as RIDER_ID_SPAN } from '../../waterfront/streetcar/riders/riders.mjs';
import { exportFiguresReference, FIGURES_REFERENCE_FILE, PEOPLE_REFERENCE_FILE, REFERENCE_PEOPLE } from '../tools/export-reference.mjs';
import { VatData, variantWeights, clipFrame, paletteTable } from '../../assets/blender/runtime/humanoid-vat.ts';
import { stepStride } from '../../waterfront/promenade/gait.mjs';
import { leapDrawOffset } from '../../src/render/human-motion.ts';
import { sliceText } from './traffic-city.mjs';
import { LOCAL_WALKER_IDS } from '../core/walkers.mjs';
import { trailFliers, TRAIL_KITES } from '../core/trail-life.mjs';

const root = new URL('../../', import.meta.url);
const recordText = readFileSync(PEOPLE_FILE('embarcadero'), 'utf8');
const committed = JSON.parse(recordText);
const prepared = figureMeta();
/** The figure file as export-scene.mjs writes it for the people's body shapes (baked once for the file). */
const baked = bakeFigures(committed.figures.shapes, prepared);
const W = PEOPLE_ROW.length;
const rowsOf = (packed) => Array.from({ length: packed.length / W }, (_, i) => Object.fromEntries(PEOPLE_ROW.map((name, k) => [name, packed[i * W + k]])));

test('everyone on the pavements has the look the game\'s view gives them', () => {
  const figures = committed.figures;
  assert.ok(figures, 'the people record has figures: run node visionos/tools/export-people.mjs');
  // (the committed record is today's export: people.spec-node.mjs; here, what the looks are)
  const state = decodeGraph(committed.state, () => null);
  // (and the people at the crosswalks, by the ids and the role the record's crosswalks give them)
  const atCrosswalks = committed.crosswalks.people.map((w) => ({ id: w.id, role: 'crosswalk' }));
  // (and the walkers of the side streets and the market, by the ids the record keeps looks for: a
  // side street's walker is a 'neighborhood resident' (neighborhood-walks.mjs), the market's a
  // 'market shopper' or 'market vendor' (ferry-shoppers.mjs), and view.js canDress takes all three alike)
  const streetWalkers = figures.walkers.map(([id]) => ({ id, role: id >= LOCAL_WALKER_IDS.from ? 'neighborhood resident' : 'market shopper' }));
  // (and the Marina trail's two kite fliers, by view.js createKites' ids and role)
  const fliers = trailFliers(() => 0);
  assert.deepEqual(fliers.map((w) => [w.id, w.role]), [[906201, 'kite flier'], [906202, 'kite flier']]);
  // (and the lagoon walk's ten walkers and West Bluff's shop visitor, by the ids their modules give them)
  const visitors = placeVisitors();
  assert.deepEqual(visitors.map((w) => w.id), [760100, 760101, 760102, 760103, 760104, 760105, 760106, 760107, 760108, 760109, 760210]);
  assert.deepEqual(figureRecord(state, prepared, { crosswalk: atCrosswalks, walkers: streetWalkers, fliers, visitors }), figures, 'the looks picked again from the record\'s own people');
  const { meta, palette } = prepared, { looks } = figureLooks(state, prepared);
  assert.equal(looks.length, committed.count);
  assert.equal(figures.looks.length, committed.count);
  assert.deepEqual(figures.sources, FIGURE_SOURCES);
  assert.equal(figures.model, FIGURE_MODEL);
  assert.deepEqual(figures.slots, meta.slots);
  assert.equal(figures.slots.length, 10);
  // -- the clips are the game's own three, with their own numbers
  assert.deepEqual(figures.clips.map((c) => c.name), FIGURE_CLIPS);
  assert.deepEqual(Object.keys(PEOPLE_CLIPS), FIGURE_CLIPS, 'the drive numbers the clips in the record\'s order');
  for (const c of figures.clips) {
    const own = meta.clips[FIGURE_MODEL].find((entry) => entry.name === c.name);
    assert.deepEqual(c, { name: own.name, fps: own.fps, frames: own.frameCount, duration: own.durationS });
    assert.ok(own.loop && Math.abs(own.frameCount / own.fps - own.durationS) < 1e-9, `${c.name} loops over its whole length`);
  }
  assert.deepEqual(figures.walk, { mps: 1.287, duration: 1 });
  // -- every person: a grown-up body shape of the game's, a palette row of ten colours, a height
  // within the shape's own range, a place in the cycle
  assert.ok(figures.shapes.length >= 6 && figures.shapes.length <= meta.variants.length);
  assert.ok(figures.palette.length > 100, `${figures.palette.length} palette rows`);
  for (const row of figures.palette) assert.ok(row.length === 10 && row.every((c) => /^#[0-9a-f]{6}$/.test(c)), JSON.stringify(row));
  const used = new Set(), dressed = new Set();
  state.people.forEach((w, i) => {
    const [shape, row, height, phase] = figures.looks[i], look = looks[i];
    const variant = meta.variants.find((v) => v.id === figures.shapes[shape]);
    assert.ok(variant && variant.model === FIGURE_MODEL && !variant.child, `person ${i}: ${figures.shapes[shape]}`);
    assert.equal(meta.variants.indexOf(variant), look.variant);
    assert.deepEqual(figures.palette[row], palette.rows[look.palette]);
    assert.equal(height, look.height);
    assert.equal(phase, look.phase);
    // (a street print, a runner's kit or a stand-in's look changes the shape and keeps the height first picked)
    assert.ok(height >= 0.85 && height <= 1.1, `person ${i} is ${height} tall`);
    assert.ok(phase >= 0 && phase < 4.5, `person ${i} phase ${phase}`);
    if (w.jog) assert.equal(variant.id, 'runner', `jogger ${i}`);
    used.add(shape); dressed.add(row);
  });
  // (and the 997 riders a taxi fare's dispatch may send: view.js lookOf({ id }) for their ids)
  for (const [shape, row] of figures.riders) { used.add(shape); dressed.add(row); }
  // (and the F line's first riders, TRANSIT_RIDERS.from + k (riders.mjs `id:ID_BASE+serial%ID_SPAN`):
  // view.js lookOf({ id }) too, for they carry no look of their own and never jog; the rows only
  // they wear come after the others', which keep their numbers)
  assert.deepEqual(TRANSIT_RIDERS, { from: RIDER_ID_BASE, count: 1000 });
  assert.ok(TRANSIT_RIDERS.count <= RIDER_ID_SPAN);
  assert.equal(figures.transit.length, TRANSIT_RIDERS.count);
  const { lookOf: viewLook } = figureLooks(state, prepared);
  const onlyTransit = new Set();
  figures.transit.forEach(([shape, row, height, phase], k) => {
    const look = viewLook({ id: TRANSIT_RIDERS.from + k });
    assert.equal(meta.variants.findIndex((v) => v.id === figures.shapes[shape]), look.variant, `transit rider ${k}`);
    assert.deepEqual(figures.palette[row], palette.rows[look.palette], `transit rider ${k}`);
    assert.deepEqual([height, phase], [look.height, look.phase], `transit rider ${k}`);
    used.add(shape);
    if (!dressed.has(row)) onlyTransit.add(row);
  });
  for (const row of onlyTransit) dressed.add(row);
  assert.ok(new Set(figures.transit.map((l) => l[1])).size > 100, 'the F line\'s riders are not all dressed alike');
  // (and the people at the crosswalks, in the record's order: view.js lookOf of each, whom it dresses
  // in a street print where it has one for the id (`w.role==='crosswalk'`); the rows only they wear come last)
  const walkers = committed.crosswalks.people;
  assert.equal(figures.crosswalk.length, walkers.length);
  assert.ok(walkers.length >= 20, `${walkers.length} people at the crosswalks`);
  const onlyCrossers = new Set();
  figures.crosswalk.forEach(([shape, row, height, phase], k) => {
    const look = viewLook({ id: walkers[k].id, role: 'crosswalk' });
    assert.equal(meta.variants.findIndex((v) => v.id === figures.shapes[shape]), look.variant, `at a crosswalk ${k}`);
    assert.deepEqual(figures.palette[row], palette.rows[look.palette], `at a crosswalk ${k}`);
    assert.deepEqual([height, phase], [look.height, look.phase], `at a crosswalk ${k}`);
    used.add(shape);
    if (!dressed.has(row)) onlyCrossers.add(row);
  });
  for (const row of onlyCrossers) dressed.add(row);
  // (and the walkers of the side streets and the market, by their ids: view.js lookOf of each, every
  // one of whom it may dress in a street print; the rows only they wear come after all the others')
  assert.ok(figures.walkers.length > 500, `${figures.walkers.length} walkers of the side streets and the market`);
  const onlyWalkers = new Set();
  figures.walkers.forEach(([id, shape, row, height, phase], k) => {
    const look = viewLook(streetWalkers[k]);
    assert.equal(meta.variants.findIndex((v) => v.id === figures.shapes[shape]), look.variant, `walker ${id}`);
    assert.deepEqual(figures.palette[row], palette.rows[look.palette], `walker ${id}`);
    assert.deepEqual([height, phase], [look.height, look.phase], `walker ${id}`);
    used.add(shape);
    if (!dressed.has(row)) onlyWalkers.add(row);
  });
  for (const row of onlyWalkers) dressed.add(row);
  // (and the trail's kite fliers, by their ids: view.js lookOf of each, which it does not dress; the
  // rows only they wear come after the walkers')
  assert.equal(figures.fliers.length, TRAIL_KITES.spots.length);
  const onlyFliers = new Set();
  figures.fliers.forEach(([id, shape, row, height, phase], k) => {
    const look = viewLook(fliers[k]);
    assert.equal(id, fliers[k].id);
    assert.equal(meta.variants.findIndex((v) => v.id === figures.shapes[shape]), look.variant, `kite flier ${id}`);
    assert.deepEqual(figures.palette[row], palette.rows[look.palette], `kite flier ${id}`);
    assert.deepEqual([height, phase], [look.height, look.phase], `kite flier ${id}`);
    used.add(shape);
    if (!dressed.has(row)) onlyFliers.add(row);
  });
  const last = figures.palette.length - onlyFliers.size - onlyWalkers.size - onlyCrossers.size - [...new Set(figures.visitors.map((v) => v[2]))].filter((row) => !dressed.has(row) && !onlyFliers.has(row)).length;
  assert.ok([...onlyTransit].every((row) => row >= last - onlyTransit.size && row < last), 'the rows only the F line\'s riders wear come after the others\'');
  assert.ok([...onlyCrossers].every((row) => row >= last && row < last + onlyCrossers.size), 'the rows only the people at the crosswalks wear come next');
  assert.ok([...onlyWalkers].every((row) => row >= last + onlyCrossers.size && row < last + onlyCrossers.size + onlyWalkers.size), 'the rows only the walkers wear come next');
  assert.ok([...onlyFliers].every((row) => row >= last + onlyCrossers.size + onlyWalkers.size), 'the rows only the kite fliers wear come last');
  for (const row of onlyFliers) dressed.add(row);
  // (and the lagoon walk's walkers and West Bluff's shop visitor, by their ids: view.js lookOf of each,
  // undressed; any row only they wear comes last)
  const onlyVisitors = new Set();
  figures.visitors.forEach(([id, shape, row, height, phase], k) => {
    const look = viewLook(visitors[k]);
    assert.equal(id, visitors[k].id);
    assert.equal(meta.variants.findIndex((v) => v.id === figures.shapes[shape]), look.variant, `visitor ${id}`);
    assert.deepEqual(figures.palette[row], palette.rows[look.palette], `visitor ${id}`);
    assert.deepEqual([height, phase], [look.height, look.phase], `visitor ${id}`);
    used.add(shape);
    if (!dressed.has(row)) onlyVisitors.add(row);
  });
  assert.ok([...onlyVisitors].every((row) => row >= figures.palette.length - onlyVisitors.size), 'the rows only the visitors wear come last');
  for (const row of onlyVisitors) dressed.add(row);
  assert.equal(used.size, figures.shapes.length, 'every shape listed is someone\'s');
  assert.equal(dressed.size, figures.palette.length, 'every palette row listed is someone\'s');
  assert.ok(state.people.some((w) => w.jog), 'there are joggers on the promenade');
  // (two people side by side do not start in step: gait.mjs crowdPhase)
  assert.ok(new Set(figures.looks.map((l) => l[3])).size > committed.count * 0.9);
});

test('the figure\'s frames are the game\'s own poses, for every body shape the people have', async () => {
  const { header, file } = await baked;
  const back = readFigures(file);
  const { meta } = prepared;
  assert.equal(header.format, FIGURE_FORMAT);
  assert.equal(header.model, FIGURE_MODEL);
  assert.equal(header.slots, meta.slots.length);
  assert.equal(file.length % 4, 0);
  // -- the clips, one after another in the file, are the game's own frames
  let first = 0;
  header.clips.forEach((c, k) => {
    const own = prepared.clip(FIGURE_CLIPS[k]);
    assert.deepEqual(c, { name: own.name, first, frames: own.frameCount, fps: own.fps, duration: own.durationS });
    first += own.frameCount;
  });
  assert.equal(header.frames, first);
  assert.equal(header.frames, 62);
  assert.deepEqual(header.lods.map((l) => l.lod), [0, 1]);
  let worst = 0, worstNormal = 0, compared = 0;
  header.lods.forEach((l, lod) => {
    const own = meta.models[FIGURE_MODEL].lods[String(l.lod)];
    assert.equal(l.vertices, own.vertexCount);
    assert.equal(l.triangles, own.triangles);
    const indices = back.indices(lod), slots = back.slots(lod);
    assert.equal(indices.length, l.triangles * 3);
    assert.ok(indices.every((i) => i < l.vertices));
    assert.ok(slots.every((s) => s < header.slots));
    // (a triangle is one colour: its corners share a palette slot, so the palette is read unblended)
    for (let t = 0; t < indices.length; t += 3) assert.ok(slots[indices[t]] === slots[indices[t + 1]] && slots[indices[t + 1]] === slots[indices[t + 2]], `lod ${lod} triangle ${t / 3}`);
    assert.deepEqual(l.shapes.map((s) => s.id), committed.figures.shapes);
    const data = new VatData(own, readFileSync(new URL('public/models/' + own.file, root)));
    l.shapes.forEach((s, shape) => {
      const weights = variantWeights(meta, meta.variants.find((v) => v.id === s.id));
      header.clips.forEach((c, k) => {
        const clip = prepared.clip(FIGURE_CLIPS[k]);
        for (let f = 0; f < c.frames; f += (lod === 0 && shape === 0 ? 1 : 5)) {
          const frame = back.frame(lod, shape, c.first + f);
          let low = Infinity;
          for (let i = 0; i < l.vertices; i++) low = Math.min(low, frame.positions[i * 3 + 1]);
          // (feet on the ground the whole clip through: the figure's origin is between them)
          assert.ok(low > -0.02 && low < 0.06, `${s.id} lod ${lod} ${c.name} ${f}: lowest point ${low}`);
          for (let i = (f * 7) % 13; i < l.vertices; i += 13) {
            // (the vertex's place in the animation data is its own number in the game's mesh: checked by the bake)
            const want = data.decodeFrames(clip.startFrame + f, clip.startFrame + f, 0, weights, i).position;
            for (let a = 0; a < 3; a++) worst = Math.max(worst, Math.abs(frame.positions[i * 3 + a] - want[a]));
            const n = [frame.normals[i * 3], frame.normals[i * 3 + 1], frame.normals[i * 3 + 2]];
            worstNormal = Math.max(worstNormal, Math.abs(Math.hypot(...n) / 127 - 1));
            compared++;
          }
        }
      });
      // (a person's size: the shapes differ, all are a grown-up's)
      assert.ok(s.size[1] > 1.6 && s.size[1] < 2 && s.size[0] < 1.4 && s.size[2] < 1.6, `${s.id} ${s.size}`);
    });
  });
  assert.ok(compared > 20000, `${compared} vertices compared`);
  // (stored to a 65,535th of the shape's box: well under a tenth of a millimetre)
  assert.ok(worst < 5e-5, `worst position error ${worst} m`);
  assert.ok(worstNormal < 0.02, `worst normal length error ${worstNormal}`);
  // -- the figure faces -Z with its feet at the origin, as the game turns it (`rotation.set(0,-w.heading,0)`)
  const slots = back.slots(0), idle = back.frame(0, 0, header.clips[1].first);
  let eyes = 0, n = 0, centre = 0;
  for (let i = 0; i < slots.length; i++) { centre += idle.positions[i * 3] / slots.length; if (slots[i] === meta.slots.indexOf('eyes')) { eyes += idle.positions[i * 3 + 2]; n++; } }
  assert.ok(n > 0 && eyes / n < -0.05, `the eyes are ${eyes / n} m along z`);
  assert.ok(Math.abs(centre) < 0.02);
});

test('a full figure between two stored frames is drawn where the game\'s shader draws it at that pose, which the nearest frame alone misses by centimetres', async () => {
  const { header, file } = await baked;
  const back = readFigures(file), levels = await figureLevels(prepared);
  const deg = (a, b) => Math.acos(Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])) * 180 / Math.PI;
  const worst = {}, nearest = {};
  let compared = 0;
  header.lods.forEach((l, lod) => {
    const level = levels[lod];
    assert.equal(level.texel.length, l.vertices);
    l.shapes.forEach((s, shape) => {
      const weights = variantWeights(prepared.meta, prepared.meta.variants.find((v) => v.id === s.id));
      header.clips.forEach((c, k) => {
        const clip = prepared.clip(FIGURE_CLIPS[k]);
        worst[c.name] ??= { position: 0, normal: 0 };
        nearest[c.name] ??= 0;
        for (let f = shape % 4; f < c.frames; f += 4) {
          // (looping: the clip's last frame is on its way to its first, as clipFrame has it)
          const g = (f + 1) % c.frames;
          // (at a share of 0 the blend is the stored frame itself)
          const at = blendFigureFrames(back, lod, shape, c.first + f, c.first + g, 0), stored = back.frame(lod, shape, c.first + f);
          assert.deepEqual([...at.positions], [...stored.positions]);
          for (const t of [0.3, 0.7]) {
            const app = blendFigureFrames(back, lod, shape, c.first + f, c.first + g, t);
            const near = back.frame(lod, shape, c.first + (t < 0.5 ? f : g));
            for (let i = (f * 5 + shape) % 11; i < l.vertices; i += 11) {
              const want = shaderPose(level.data, weights, level.normal[i], level.texel[i], clip.startFrame + f, clip.startFrame + g, t);
              for (let a = 0; a < 3; a++) {
                worst[c.name].position = Math.max(worst[c.name].position, Math.abs(app.positions[i * 3 + a] - want.position[a]));
                nearest[c.name] = Math.max(nearest[c.name], Math.abs(near.positions[i * 3 + a] - want.position[a]));
              }
              worst[c.name].normal = Math.max(worst[c.name].normal, deg([app.normals[i * 3], app.normals[i * 3 + 1], app.normals[i * 3 + 2]], want.normal));
              compared++;
            }
          }
        }
      });
    });
  });
  assert.ok(compared > 20000, `${compared} vertices compared`);
  for (const name of FIGURE_CLIPS) {
    // (mixing the stored, already posed frames where the shader mixes the bones' rotations: under
    // a millimetre, and under a degree of the way a face looks)
    assert.ok(worst[name].position < 1e-3, `${name}: the blend is ${worst[name].position * 1000} mm from the game's shader`);
    assert.ok(worst[name].normal < 1, `${name}: a blended normal is ${worst[name].normal} degrees from the game's`);
  }
  // (a whole stored frame at a time: a walking or talking hand is up to 7 cm from where the game draws it)
  assert.ok(nearest.walk > 0.04 && nearest.talk > 0.04, `the nearest frame is ${nearest.walk} m off in a walk, ${nearest.talk} m in a talk`);
  console.log(`blended between stored frames, the figures are within ${Object.entries(worst).map(([n, w]) => `${n} ${(w.position * 1000).toFixed(2)} mm and ${w.normal.toFixed(2)} deg`).join(', ')} of the game's shader; the nearest frame alone is up to ${Object.entries(nearest).map(([n, e]) => `${n} ${(e * 1000).toFixed(0)} mm`).join(', ')} off (${compared} vertices)`);
});

test('the scene\'s figure file and its record are today\'s bake', async () => {
  const { header, file } = await baked;
  const scene = JSON.parse(readFileSync(new URL('scene.json', SCENE_DIR('embarcadero')), 'utf8'));
  assert.ok(scene.people, 'the scene has the people\'s figures: run node visionos/tools/export-scene.mjs');
  assert.equal(scene.people.file, FIGURES_FILE);
  assert.equal(scene.files[FIGURES_FILE], createHash('sha256').update(file).digest('hex'), 'visionos/FogCityVision/Resources/Scene is stale: run node visionos/tools/export-scene.mjs');
  assert.deepEqual(scene.people.shapes, committed.figures.shapes);
  assert.deepEqual(scene.people.slots, committed.figures.slots);
  assert.deepEqual(scene.people.clips, header.clips);
  assert.equal(scene.people.frames, header.frames);
  assert.deepEqual(scene.people.lods, header.lods.map((l) => ({ lod: l.lod, vertices: l.vertices, triangles: l.triangles })));
  assert.deepEqual(scene.people.material, { ...FIGURE_MATERIAL });
  // (the file on disk, where the scene has been exported here)
  const onDisk = new URL(FIGURES_FILE, SCENE_DIR('embarcadero'));
  if (existsSync(onDisk)) assert.ok(readFileSync(onDisk).equals(file));
  // -- and the numbers the app's figure code is tested against are the game's (PeopleTests)
  const fresh = JSON.stringify(await exportFiguresReference()) + '\n';
  assert.equal(readFileSync(FIGURES_REFERENCE_FILE, 'utf8'), fresh, 'reference-figures.json is stale: run node visionos/tools/export-reference.mjs');
  const ref = JSON.parse(fresh);
  assert.equal(ref.people, committed.peopleVersion);
  assert.equal(ref.bytes, file.length);
});

/** The people the view would list for its figures from where the cab is: view.js render, written out plainly. */
function listed(core) {
  const car = core.frame(), crowd = core.crowd, offset = { x: 0, z: 0 };
  const list = [];
  for (const [index, w] of crowd.people.entries()) {
    if (w.onFare || !(Math.abs(w.x - car.x) < 175) || !(Math.abs(w.z - car.z) < 175)) continue;
    const d = Math.hypot(w.x - car.x, w.z - car.z);
    if (d > 175) continue;
    list.push({ w, d, index });
  }
  // (`for(const w of otherPeople)if(w.visible!==false)consider(w);`: the F line's riders on foot,
  // each with the look of their serial among the record's first ones)
  const looks = core.peopleInfo().looks.length - committed.figures.walkers.length - committed.figures.fliers.length - committed.figures.visitors.length, transit = committed.figures.transit.length, crossers = committed.figures.crosswalk.length;
  for (const w of core.transitPeople) {
    if (w.visible === false) continue;
    const d = Math.hypot(w.x - car.x, w.z - car.z);
    if (d > 175) continue;
    list.push({ w, d, index: looks - crossers - transit + ((w.id - TRANSIT_RIDERS.from) % transit) });
  }
  // (and the people at the crosswalks, each with the record's look for their place among them)
  for (const [k, w] of (core.crossings?.people ?? []).entries()) {
    if (w.visible === false) continue;
    const d = Math.hypot(w.x - car.x, w.z - car.z);
    if (d > 175) continue;
    list.push({ w, d, index: looks - crossers + k });
  }
  // (and the walkers of the side streets and the market, main.js `residents`, each with the record's
  // look for their id: those after the people at the crosswalks')
  const walkerAt = new Map(committed.figures.walkers.map((row, k) => [row[0], looks + k]));
  for (const w of core.residents) {
    if (w.visible === false || !walkerAt.has(w.id)) continue;
    const d = Math.hypot(w.x - car.x, w.z - car.z);
    if (d > 175) continue;
    list.push({ w, d, index: walkerAt.get(w.id) });
  }
  list.sort((a, b) => a.d - b.d || a.w.id - b.w.id);
  let n0 = 0, n1 = 0;
  const out = [];
  for (const { w, d, index } of list) {
    const tier = d < 70 && n0 < 56 ? 0 : n1 < 170 ? 1 : -1;
    if (tier < 0) continue;
    if (tier === 0) n0++; else n1++;
    leapDrawOffset(w.dodge, 0, offset);
    const speed = w.dodge ? Math.hypot(w.dodge.vx, w.dodge.vz) : w.groundSpeed ?? w.v ?? 0;
    const moving = speed > 0.2;
    out.push({
      index, tier, clip: moving ? 0 : w.chat ? 2 : 1, speed: moving ? (w.jog && speed >= 1.85 ? speed * 0.6 : speed) : 0,
      x: w.x + offset.x, y: (w.y ?? crowd.surface(w.x, w.z, w.base)) + (w.dodge?.hop ?? 0), z: w.z + offset.z, heading: w.heading, d,
    });
  }
  return out;
}

test('the drive tells who is in sight as the game\'s view lists them: the nearest first, in two tiers, each on the ground with the clip they play', () => {
  assert.ok(CORE_VERSION >= 17);
  assert.deepEqual({ ...PEOPLE_VIEW, caps: [...PEOPLE_VIEW.caps] }, { lod0M: 70, farM: 175, caps: [56, 170] });
  assert.equal(PEOPLE_MOVING, 0.2);
  assert.deepEqual({ ...PEOPLE_JOG }, { from: 1.85, share: 0.6 });
  const core = createDriveCore(sliceText, { traffic: true });
  assert.equal(core.peopleInfo(), null, 'no figures on empty pavements');
  assert.deepEqual(core.peoplePacked(), []);
  core.populate(recordText);
  const info = core.peopleInfo();
  assert.equal(info.count, committed.count);
  assert.deepEqual(info.view, PEOPLE_VIEW);
  for (const key of ['clips', 'walk', 'slots', 'shapes', 'palette']) assert.deepEqual(info[key], committed.figures[key], key);
  // (the residents' looks, then those of the 997 riders a taxi fare's dispatch may send: fare-session.mjs)
  assert.equal(committed.figures.riders.length, 997);
  assert.deepEqual(info.looks, [...committed.figures.looks, ...committed.figures.riders, ...committed.figures.transit, ...committed.figures.crosswalk, ...committed.figures.walkers.map((row) => row.slice(1)), ...committed.figures.fliers.map((row) => row.slice(1)), ...committed.figures.visitors.map((row) => row.slice(1))], 'looks');
  // (a record without figures still walks its people; the app then draws no one and hands no one over)
  const bare = createDriveCore(sliceText, { traffic: true });
  const { figures: _, ...without } = committed;
  assert.equal(bare.populate(without).people, committed.count);
  assert.equal(bare.peopleInfo(), null);

  const cruise = { cruise: 13.41, gas: 0, brake: 0, lane: 0 };
  const seen = new Set(), clips = [0, 0, 0];
  let most = 0, mostFull = 0, jogging = 0, compared = 0, riding = 0, strolling = 0;
  const fromWalkers = info.looks.length - committed.figures.walkers.length - committed.figures.fliers.length - committed.figures.visitors.length;
  const check = (tick) => {
    const rows = rowsOf(core.peoplePacked()), want = listed(core);
    assert.equal(rows.length, want.length, `tick ${tick}: how many`);
    rows.forEach((row, i) => {
      const w = want[i];
      for (const name of PEOPLE_ROW) assert.equal(row[name], w[name], `tick ${tick} row ${i} ${name}`);
      assert.ok(w.d <= PEOPLE_VIEW.farM && (i === 0 || w.d >= want[i - 1].d), `tick ${tick}: the nearest first`);
      if (row.tier === 0) assert.ok(w.d < PEOPLE_VIEW.lod0M);
      // (on the surface the walkers stand on: pavement, a plaza's stones or a pier's deck, never under the road)
      assert.ok(Number.isFinite(row.y) && row.y > -1 && row.y < 30, `tick ${tick} row ${i} y ${row.y}`);
      seen.add(row.index); clips[row.clip]++;
      if (row.index >= fromWalkers) strolling++;
      else if (row.index >= committed.count) riding++;
      else if (row.clip === 0 && core.crowd.people[row.index].jog && row.speed > 0) jogging++;
      compared++;
    });
    most = Math.max(most, rows.length);
    mostFull = Math.max(mostFull, rows.filter((r) => r.tier === 0).length);
  };
  check(-1);
  for (let tick = 0; tick < 4200; tick++) {
    core.stepAssist(cruise);
    core.takeEvents();
    if (tick % 7 === 0 || tick < 120) check(tick);
  }
  assert.ok(compared > 30000 && seen.size > 150, `${compared} rows of ${seen.size} people`);
  assert.ok(most > 60 && mostFull > 20 && mostFull <= PEOPLE_VIEW.caps[0], `${most} at most, ${mostFull} in full`);
  assert.ok(clips[0] > 1000 && clips[1] > 1000 && clips[2] > 100, `walk, idle, talk: ${clips}`);
  assert.ok(jogging > 0, 'a jogger went by');
  // (and the F line's riders on its platforms and on their way to and from them)
  assert.ok(riding > 300, `${riding} rows of the F line's riders`);
  // (and the market's people in the Ferry Building and the side streets' walkers beyond it)
  assert.ok(strolling > 3000, `${strolling} rows of the walkers of the side streets and the market`);
  console.log(`in sight: ${riding} rows of the F line's riders, ${strolling} of the walkers of the side streets and the market`);
  // -- a new drive: everyone where they stood, at the height they stood at (the heights kept are let go)
  const before = core.peoplePacked();
  core.reset();
  assert.deepEqual(rowsOf(core.peoplePacked()).map(({ index, y }) => [index, y]), listed(core).map(({ index, y }) => [index, y]));
  assert.notDeepEqual(core.peoplePacked(), before);
  const fresh = createDriveCore(sliceText, { traffic: true });
  fresh.populate(recordText);
  assert.deepEqual(core.peoplePacked(), fresh.peoplePacked());
});

test('a crowd round the cab keeps to the view\'s two caps, and a leap out of the way is drawn as the view draws it', () => {
  const core = createDriveCore(sliceText, { traffic: true });
  core.populate(recordText);
  const car = core.frame(), people = core.crowd.people;
  // (the whole promenade gathers within 60 m of the cab: more than the full figure's cap, more than both)
  people.forEach((w, i) => { const a = i * 2.399963, r = 4 + 56 * Math.sqrt((i + 0.5) / people.length); w.x = car.x + Math.cos(a) * r; w.z = car.z + Math.sin(a) * r; });
  let rows = rowsOf(core.peoplePacked());
  assert.equal(rows.length, PEOPLE_VIEW.caps[0] + PEOPLE_VIEW.caps[1]);
  assert.deepEqual(rows.slice(0, 56).map((r) => r.tier), Array(56).fill(0), 'the nearest 56 in full');
  assert.ok(rows.slice(56).every((r) => r.tier === 1), 'then the light figure, to its cap');
  assert.deepEqual(rows.map((r) => r.index), listed(core).map((r) => r.index));
  // (someone a fare has aboard is not on the pavement)
  const nearest = people[rows[0].index];
  nearest.onFare = true;
  assert.ok(!rowsOf(core.peoplePacked()).some((r) => r.index === rows[0].index));
  nearest.onFare = false;
  // -- a leap: the view draws the body `leapDrawOffset` aside and `hop` up, walking at the leap's own speed
  // (crowd.mjs: `w.dodge={phase:'dive',sx:w.x,sz:w.z,tx:best.x,tz:best.z,t:0,dur,peak,hop:0,leap:true,vx:0,vz:0,vmax:PROFILE.speed};`)
  nearest.dodge = { phase: 'dive', sx: nearest.x + 0.8, sz: nearest.z - 0.4, tx: nearest.x, tz: nearest.z, t: 6, dur: 30, peak: 0.3, hop: 0.21, leap: true, vx: 3, vz: -1.5, vmax: 4 };
  const offset = { x: 0, z: 0 };
  leapDrawOffset(nearest.dodge, 0, offset);
  assert.ok(Math.hypot(offset.x, offset.z) > 0.1 && Math.hypot(offset.x, offset.z) < 0.9, `drawn ${Math.hypot(offset.x, offset.z)} m from where the leap lands`);
  rows = rowsOf(core.peoplePacked());
  const row = rows.find((r) => r.index === people.indexOf(nearest));
  assert.equal(row.x, nearest.x + offset.x);
  assert.equal(row.z, nearest.z + offset.z);
  assert.equal(row.y, core.crowd.surface(nearest.x, nearest.z, nearest.base) + 0.21);
  assert.equal(row.clip, PEOPLE_CLIPS.walk);
  assert.equal(row.speed, Math.hypot(3, -1.5));
  // -- a jogger's legs turn at 0.6 of their speed from 1.85 m/s (the walk clip, the only one this tier has)
  delete nearest.dodge;
  Object.assign(nearest, { jog: true, groundSpeed: 3.2, chat: false });
  assert.equal(rowsOf(core.peoplePacked()).find((r) => r.index === people.indexOf(nearest)).speed, 3.2 * 0.6);
  nearest.groundSpeed = 1.5;
  assert.equal(rowsOf(core.peoplePacked()).find((r) => r.index === people.indexOf(nearest)).speed, 1.5);
  // -- standing: talking in a chat, else idle; nothing paces a clip that does not walk
  Object.assign(nearest, { jog: false, groundSpeed: 0.1, chat: true });
  assert.deepEqual((({ clip, speed }) => [clip, speed])(rowsOf(core.peoplePacked()).find((r) => r.index === people.indexOf(nearest))), [PEOPLE_CLIPS.talk, 0]);
  nearest.chat = false;
  assert.equal(rowsOf(core.peoplePacked()).find((r) => r.index === people.indexOf(nearest)).clip, PEOPLE_CLIPS.idle);
});

test('the people at the crosswalks are in sight as the view lists its guests, each in the look the record keeps for them', () => {
  const core = createDriveCore(sliceText, { traffic: true });
  core.populate(recordText);
  const info = core.peopleInfo(), crossers = committed.figures.crosswalk.length, from = info.looks.length - committed.figures.visitors.length - committed.figures.fliers.length - committed.figures.walkers.length - crossers;
  assert.equal(core.crossings.people.length, crossers);
  let rows = 0, ticks = 0, most = 0, walking = 0;
  const cruise = { cruise: 13.41, gas: 0, brake: 0, lane: 0 };
  // (along Beach St, Bay St and on to Marina Blvd, where the course's signals with crosswalks are)
  for (let tick = 0; tick < 60 * 540; tick++) {
    const f = core.stepAssist(cruise);
    core.takeEvents();
    if (f.routeS < 2100 || tick % 15) continue;
    const got = rowsOf(core.peoplePacked()), want = listed(core);
    assert.equal(got.length, want.length, `tick ${tick}: how many`);
    got.forEach((row, i) => { for (const name of PEOPLE_ROW) assert.equal(row[name], want[i][name], `tick ${tick} row ${i} ${name}`); });
    const at = got.filter((r) => r.index >= from && r.index < from + crossers);
    rows += at.length; most = Math.max(most, at.length);
    walking += at.filter((r) => r.clip === PEOPLE_CLIPS.walk).length;
    ticks++;
    if (f.finished) break;
  }
  assert.ok(ticks > 500 && rows > 1000 && most >= 4 && walking > 100, `${rows} rows of the people at the crosswalks over ${ticks} looks, ${most} at once, ${walking} walking`);
  console.log(`the people at the crosswalks: ${rows} rows over ${ticks} looks along Beach St to Marina Blvd, ${most} at once, ${walking} walking`);
});

test('the bridge hands the app the figures and those in sight, and the reference drive\'s are today\'s', () => {
  const bridge = createBridge(sliceText, { traffic: true });
  assert.equal(bridge.people(), 'null');
  assert.deepEqual(bridge.peoplePoses(), []);
  bridge.populate(recordText);
  const info = JSON.parse(bridge.people());
  assert.equal(info.count, committed.count);
  assert.deepEqual(info.looks, [...committed.figures.looks, ...committed.figures.riders, ...committed.figures.transit, ...committed.figures.crosswalk, ...committed.figures.walkers.map((row) => row.slice(1)), ...committed.figures.fliers.map((row) => row.slice(1)), ...committed.figures.visitors.map((row) => row.slice(1))]);
  const ref = JSON.parse(readFileSync(PEOPLE_REFERENCE_FILE, 'utf8'));
  assert.deepEqual(ref.row, PEOPLE_ROW);
  assert.deepEqual(ref.sight.map((s) => s.tick), [-1, ...REFERENCE_PEOPLE.sightAt]);
  assert.deepEqual(bridge.peoplePoses(), ref.sight[0].rows, 'before the first tick');
  const call = [MODES.assist, REFERENCE_PEOPLE.cruise, 0, 0, 0, 0];
  for (let tick = 0; tick < 600; tick++) {
    bridge.tick(...call); bridge.events();
    const kept = ref.sight.find((s) => s.tick === tick);
    if (kept) assert.deepEqual(bridge.peoplePoses(), kept.rows, `tick ${tick}`);
  }
  // (the whole fixture is held to today's code by `node visionos/tools/export-reference.mjs --check`)
  assert.ok(ref.seen.most > 60 && ref.seen.mostFull > 20 && ref.seen.counts.length === ref.frames.length);
  // -- the walk's pace and the clip's frame, which the app works out a drawn frame at a time, are
  // the game's functions' (the fixture's numbers are theirs; the kit's FigureGait is held to them)
  const look = { phase: 0.9155994371697307, height: 1.0513770664948972 };
  const stride = stepStride(look, 1.34, 1 / 90, 1.287, 1);
  assert.equal(stride, (0.9155994371697307 + (1 / 90) * Math.min(2.2, 1.34 / (1.287 * 1.0513770664948972))) % 1);
  const walk = prepared.clip('walk');
  assert.deepEqual(clipFrame(walk, 0.26), { f0: walk.startFrame + 5, f1: walk.startFrame + 6, t: 0.26 * 20 - 5 });
  assert.equal(paletteTable(prepared.meta).rows.length >= committed.figures.palette.length, true);
});
