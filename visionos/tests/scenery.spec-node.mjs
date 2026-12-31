// The street scenery captured from the running web game (visionos/tools/capture-scenery.mjs):
// the committed record names the game files it came from, the baking keeps the game's geometry
// (winding, texture orientation, colours), and the pack itself (when captured on this machine)
// holds the street things the drive passes and nothing that moves.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { bake, corridorKey, corridorOf, inputTrees, RELIEF_NEAR_M, SCENERY_DIR, SCENERY_FORMAT, SCENERY_FORMAT_VERSION, TRAIL_MARKS, TRAIL_PAVING, TRAIL_SURFACE } from '../tools/capture-scenery.mjs';
import { readFCMesh } from '../tools/fcmesh.mjs';
import { lookKeyOf } from '../tools/capture-shader-looks.mjs';
import { readPNG } from '../tools/road-air.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { createDriveCore, alongWays } from '../core/drive-core.mjs';

const dir = SCENERY_DIR('embarcadero');
const manifest = JSON.parse(readFileSync(new URL('scenery.json', dir), 'utf8'));
const sliceText = readFileSync(SLICE_FILE('embarcadero'), 'utf8');
const slice = JSON.parse(sliceText);

test('the committed scenery record is a whole-route capture from the current game files', () => {
  assert.equal(manifest.format, SCENERY_FORMAT);
  assert.equal(manifest.formatVersion, SCENERY_FORMAT_VERSION);
  assert.equal(manifest.slice.id, slice.sliceId);
  assert.equal(manifest.slice.corridor, corridorKey(slice), 'captured along the route the slice drives');
  assert.ok(manifest.capture.complete, 'every station of the route');
  assert.deepEqual(manifest.capturedFrom, inputTrees(), 'stale: run node visionos/tools/capture-scenery.mjs');
  const out = execFileSync(process.execPath, [fileURLToPath(new URL('../tools/capture-scenery.mjs', import.meta.url)), '--check'], { encoding: 'utf8' });
  assert.match(out, /scenery up to date/);
});

test('the committed record names the DataSF buildings the game hid for models of its own', () => {
  // (src/render/tile-streamer.ts hideBuildings, read in the page as collapsed ranges: export-scene.mjs
  // leaves out of the city each one within the capture's reach, facades.spec-node.mjs)
  const ids = manifest.hiddenBuildings;
  assert.deepEqual(ids, [...new Set(ids)].sort());
  assert.ok(ids.length > 150, `${ids.length} along the course's tiles`);
  // (a building split in the tile keeps its parts apart: `-tower`, `:span:garage`)
  for (const id of ids) assert.match(id, /^201006\.\d{7}(-tower|:span:[a-z]+)?$/);
  assert.ok(ids.includes('201006.0004314'), 'Hillstone at 1800 Montgomery (waterfront/businesses/hillstone/site.json)');
});

test('the committed record names the slice\'s props and the street\'s furnishings the pack draws as the game does', () => {
  // (the app leaves its stand-in out for each of these, so each must be a prop of the slice)
  const ids = new Set(slice.props.map((p) => p.id));
  const { drawn, liftable, nodes, triangles } = manifest.props;
  assert.equal(new Set(drawn).size, drawn.length, 'each once');
  assert.deepEqual(drawn, [...drawn].sort());
  for (const id of drawn) assert.ok(ids.has(id), `${id} is one of the slice's props`);
  assert.ok(drawn.length > 600 && drawn.length < ids.size, `the props within the capture's reach of the road (${drawn.length} of ${ids.size})`);
  assert.ok(liftable > 600 && liftable <= drawn.length, `${liftable} of them can be knocked over`);
  assert.ok(nodes > 30 && nodes <= manifest.chunks && triangles > 100000);
  // (the street's furnishings have names of their own, never a prop's: the core is told of both)
  const street = manifest.furnishings;
  const named = [...street.lamps, ...street.stones, ...street.knockables].map((e) => e.id);
  assert.equal(new Set(named).size, named.length);
  for (const id of named) assert.ok(!ids.has(id) && /^[a-z-]+@-?\d+\.\d,-?\d+\.\d$/.test(id), `${id}: what it is and where`);
  assert.ok(street.triangles > 0);
});

// One textured triangle, drawn twice: once plainly, once through a mirroring instance matrix.
const b64 = (typed) => Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength).toString('base64');
function tinyCapture() {
  const position = new Float32Array([0, 0, 0, 1, 0, 0, 0, 0, -1]);
  const uv = new Float32Array([0, 0, 1, 0, 0, 0.25]);
  const color = new Float32Array([1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1]);
  const ident = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 10, 0, 20, 1];
  const mirror = [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 30, 0, 20, 1];
  return {
    geometries: { g: { position: b64(position), normal: null, uv: b64(uv), uv1: null, color: b64(color), index: null, count: 3, groups: [], drawRange: [0, null] } },
    materials: { m: { name: 'paint', type: 'MeshStandardMaterial', color: [0.5, 0.5, 0.5], opacity: 1, roughness: 0.7, metalness: 0, emissive: [0, 0, 0], map: 't', normalMap: null, normalScale: 1, roughnessMap: null, metalnessMap: null, emissiveMap: null, alphaTest: 0, transparent: false, side: 0, vertexColors: true, clearcoat: 0, basic: false } },
    textures: { t: { w: 1, h: 1, alpha: false, bytes: b64(new Uint8Array([1, 2, 3])), mime: 'image/jpeg', flipY: false, matrix: [1, 0, 0, 0, 1, 0, 0, 0, 1], wrapS: 1000, wrapT: 1000 } },
    objects: [{ path: 'test/thing', name: 'tri', instanced: true, radius: 1, center: null, geometry: 'g', materials: ['m'], instances: [{ m: ident, c: null }, { m: mirror, c: [0.5, 1, 1] }] }],
  };
}

test('baking keeps the game\'s winding, texture orientation and colours', () => {
  const cap = tinyCapture();
  cap.objects[0].instances[1].c = [0.25, 1, 1];
  const baked = bake([cap], { chunk: 150 });
  assert.equal(baked.stats.triangles, 2);
  assert.equal(baked.nodes.length, 1);
  assert.equal(baked.nodes[0].name, 'scenery:0_0');
  const parts = baked.nodes[0].parts;
  // two colours (red, and red at a quarter through the second instance's colour) make two materials
  assert.equal(parts.length, 2);
  const bases = parts.map((p) => baked.materials[p.material].base.slice(0, 3)).sort((a, b) => b[0] - a[0]);
  assert.deepEqual(bases, [[0.5, 0, 0], [0.125, 0, 0]]);
  for (const p of parts) {
    const P = p.positions, [a, b, c] = p.indices;
    const ux = P[b * 3] - P[a * 3], uz = P[b * 3 + 2] - P[a * 3 + 2], vx = P[c * 3] - P[a * 3], vz = P[c * 3 + 2] - P[a * 3 + 2];
    // seen from above, counter-clockwise like the source triangle: its normal (+y) still faces out
    assert.ok(uz * vx - ux * vz > 0, 'front face kept through the mirror');
    // a glTF texture (flipY false) has its v measured from the top: the pack's origin is the bottom
    assert.deepEqual([...p.uvs].map((v) => +v.toFixed(3)).filter((_, i) => i % 2).sort(), [0.75, 1, 1]);
  }
  assert.equal(baked.materials[0].baseTex, 0);
  assert.equal(baked.images[0].mime, 'image/jpeg');
});

test('a cut card the game stores front and back and draws one side of is drawn one side; any other cut card two-sided', () => {
  // (tree-crowns.js frontAndBackFaces: each leaf card twice, the second wound the other way, and
  // foliage.ts setCrowns draws them FrontSide; drawn two-sided, both copies showed on each side)
  const leafCap = (side, twice) => {
    const cap = tinyCapture();
    Object.assign(cap.materials.m, { name: 'leaves', alphaTest: 0.42, side });
    cap.objects[0].instances = [cap.objects[0].instances[0]];
    if (twice) cap.geometries.g = { ...cap.geometries.g, index: b64(new Uint32Array([0, 1, 2, 0, 2, 1])) };
    return bake([cap], { chunk: 150 });
  };
  const sides = (baked) => baked.materials.filter((m) => m.name === 'leaves').map((m) => !!m.doubleSided);
  const twoFaced = leafCap(0, true);
  assert.deepEqual(sides(twoFaced), [false], 'stored front and back, drawn FrontSide: one side here');
  assert.deepEqual(twoFaced.stats.twoFaced, ['leaves'], 'and the record names it');
  assert.equal(twoFaced.stats.triangles, 2, 'both copies kept: one for each side');
  assert.deepEqual(sides(leafCap(0, false)), [true], 'a card stored once stays two-sided');
  assert.deepEqual(sides(leafCap(2, true)), [true], 'a card the game draws DoubleSide stays two-sided');
  assert.deepEqual(leafCap(0, false).stats.twoFaced, []);
});

test('a material the game recolours in its shader bakes under its look\'s tint, by its name and colour, within one', () => {
  const cap = tinyCapture();
  cap.objects[0].instances[1].c = [0.25, 1, 1];
  // (the tiny capture's paint: vertex colours over a grey of 0.5)
  cap.geometries.g.color = b64(new Float32Array([1, 0.5, 0.25, 1, 1, 0.5, 0.25, 1, 1, 0.5, 0.25, 1]));
  const looks = new Map([[lookKeyOf('paint', [0.5, 0.5, 0.5]), [2.4, 0.8, 1.5]], [lookKeyOf('paint', [0.6, 0.5, 0.5]), [0.1, 0.1, 0.1]]]);
  const baked = bake([cap], { chunk: 150, looks });
  assert.deepEqual(baked.stats.looks, ['paint']);
  const bases = baked.nodes[0].parts.map((p) => baked.materials[p.material].base.slice(0, 3).map((c) => +c.toFixed(4))).sort((a, b) => b[0] - a[0]);
  // (the tint's red takes the grey past one, the parts' colours back under it: held within one only after)
  assert.deepEqual(bases, [[1, 0.2, 0.1875], [0.3, 0.2, 0.1875]]);
  // (another colour under the same name is another material: untouched)
  const other = tinyCapture();
  other.materials.m.color = [0.7, 0.5, 0.5];
  assert.deepEqual(bake([other], { chunk: 150, looks }).stats.looks, []);
});

test('the Marina trail\'s paving bakes with the picture of its own shader\'s paint, and a see-through cut drawn without depth is blended so', () => {
  const cap = tinyCapture();
  cap.objects[0].name = TRAIL_PAVING;
  cap.materials.m.vertexColors = false;
  // (the trail's bike symbols: see-through, cut at 0.12, no depth writes)
  cap.materials.marks = { ...cap.materials.m, name: TRAIL_MARKS.name, transparent: true, alphaTest: 0.12, depthWrite: false, map: 'a' };
  cap.textures.a = { ...cap.textures.t, alpha: true, mime: 'image/png' };
  cap.objects.push({ ...cap.objects[0], name: TRAIL_MARKS.name, materials: ['marks'], instances: [cap.objects[0].instances[0]] });
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 7, 7]);
  const meta = { flipY: true, matrix: [1, 0, 0, 0, 1, 0, 0, 0, 1], wrapS: 1000, wrapT: 1000, channel: 0, name: '' };
  const baked = bake([cap], { chunk: 150, trailSurface: { width: 4, height: 4, painted: 3, png: png.toString('base64'), meta } });
  const paving = baked.materials.find((m) => m.name === TRAIL_PAVING);
  assert.ok(paving, 'the paving keeps a material of its own, by the trail\'s name');
  assert.equal(baked.images[paving.baseTex].mime, 'image/png');
  assert.deepEqual([...baked.images[paving.baseTex].bytes], [...png], 'the picture is the shader\'s, not the bare scan');
  assert.equal(baked.images[paving.baseTex].name, TRAIL_SURFACE);
  assert.ok(!baked.images.some((im) => im.mime === 'image/jpeg'), 'the bare scan is not in the pack');
  // the scan's own orientation (flipY): v measured from the bottom as the source's, not turned over (both instances)
  const part = baked.nodes[0].parts.find((p) => baked.materials[p.material] === paving);
  assert.deepEqual([...part.uvs].map((v) => +v.toFixed(3)).filter((_, i) => i % 2).sort(), [0, 0, 0, 0, 0.25, 0.25]);
  assert.deepEqual(baked.stats.trail, { surface: { width: 4, height: 4, painted: 3, sha256: createHash('sha256').update(png).digest('hex') }, pieces: 1, marks: 1 });
  const marks = baked.materials.find((m) => m.name === TRAIL_MARKS.name);
  assert.equal(marks.alpha, 'blend');
  assert.equal(marks.depthWrite, false);
  assert.equal(marks.cutoff, undefined);
  // (a cut that writes depth, as a leaf's, stays a cut)
  cap.materials.marks.depthWrite = true;
  const leaf = bake([cap], { chunk: 150 }).materials.find((m) => m.name === TRAIL_MARKS.name);
  assert.equal(leaf.alpha, 'mask');
  assert.equal(leaf.cutoff, 0.12);
  assert.equal(leaf.depthWrite, undefined);
});

test('a small part takes a near tint\'s material, a far tint and a large part keep their own', () => {
  // The game gives every street tree a tint of its own, and a far tree's trunk is fifty triangles:
  // drawn a part a tint, a row of trees is hundreds of draws for a few thousand triangles.
  const ident = (x) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, 0, 20, 1];
  const street = (tints, big = []) => {
    const cap = tinyCapture();
    cap.objects[0].instances = tints.map((c, i) => ({ m: ident(10 + i * 5), c }));
    if (big.length) {
      // (a mesh of 400 triangles, the size from which a tint is always worth its own part)
      const n = 400, position = new Float32Array(n * 9), uv = new Float32Array(n * 6), color = new Float32Array(n * 12);
      for (let t = 0; t < n; t++) { position.set([0, t, 0, 1, t, 0, 0, t, -1], t * 9); uv.set([0, 0, 1, 0, 0, 0.25], t * 6); for (let v = 0; v < 3; v++) color.set([1, 0, 0, 1], t * 12 + v * 4); }
      cap.geometries.wall = { ...cap.geometries.g, position: b64(position), uv: b64(uv), color: b64(color), count: n * 3 };
      cap.objects.push({ ...cap.objects[0], name: 'wall', geometry: 'wall', instances: big.map((c, i) => ({ m: ident(60 + i * 5), c })) });
    }
    const baked = bake([cap], { chunk: 150 });
    return baked.nodes[0].parts.map((p) => [baked.materials[p.material].base[0], p.indices.length / 3]).sort((a, b) => b[0] - a[0]).concat([['materials', baked.materials.length]]);
  };
  // three trunks a shade apart are one part, in the colour of the first of them (each one triangle here; a tie keeps the first made)
  assert.deepEqual(street([[1, 1, 1], [0.9375, 1, 1], [0.875, 1, 1]]), [[0.5, 3], ['materials', 1]]);
  // a dark trunk among light ones stays dark: two parts
  assert.deepEqual(street([[1, 1, 1], [0.9375, 1, 1], [0.25, 1, 1], [0.21875, 1, 1]]), [[0.5, 2], [0.125, 2], ['materials', 2]]);
  // a large part keeps its own tint beside another large one however near, and a small one joins the nearer of them
  assert.deepEqual(street([[0.90625, 1, 1]], [[1, 1, 1], [0.875, 1, 1]]), [[0.5, 400], [0.4375, 401], ['materials', 2]]);
  assert.deepEqual(street([[0.96875, 1, 1]], [[1, 1, 1], [0.875, 1, 1]]), [[0.5, 401], [0.4375, 400], ['materials', 2]]);
  // no material is left in the file that nothing is drawn with
  assert.deepEqual(street([[1, 1, 1], [0.25, 1, 1], [0.28125, 1, 1], [0.96875, 1, 1]]).at(-1), ['materials', 2]);
});

test('untextured materials share one palette image: a part per surface look, a texel per triangle colour', () => {
  const cap = tinyCapture();
  const plain = (name, color, roughness) => ({ ...cap.materials.m, name, color, roughness, map: null });
  cap.materials = { a: plain('bark', [0.5, 0.5, 0.5], 0.9), b: plain('kerb', [1, 1, 1], 0.92), c: plain('steel', [0.2, 0.2, 0.2], 0.3) };
  cap.textures = {};
  cap.objects = ['a', 'b', 'c'].map((mid) => ({ ...cap.objects[0], name: mid, materials: [mid] }));
  const baked = bake([cap], { chunk: 150 });
  // bark and kerb (roughness 0.9) share a part; steel (0.3) has its own; six triangles in all
  const parts = baked.nodes[0].parts;
  assert.equal(parts.length, 2);
  assert.equal(parts.reduce((n, p) => n + p.indices.length / 3, 0), 6);
  const rough = parts.map((p) => baked.materials[p.material]).find((m) => m.roughness === 0.9);
  assert.equal(rough.name, 'palette: bark, kerb');
  assert.equal(rough.filter, 'nearest');
  assert.deepEqual(rough.base, [1, 1, 1, 1]);
  const png = baked.images[rough.baseTex];
  assert.equal(png.mime, 'image/png');
  assert.deepEqual([...png.bytes.subarray(1, 4)], [0x50, 0x4e, 0x47]);
  // every triangle's three uvs sit on one texel centre
  for (const p of parts) for (let t = 0; t < p.indices.length; t += 3) {
    const uv = [0, 1, 2].map((k) => [p.uvs[p.indices[t + k] * 2], p.uvs[p.indices[t + k] * 2 + 1]]);
    assert.deepEqual(uv[1], uv[0]); assert.deepEqual(uv[2], uv[0]);
    assert.equal(((uv[0][0] * 256) % 1).toFixed(3), '0.500');
  }
});

test('aggregate meshes are cut to the road corridor and chunked where their triangles are', () => {
  const core = createDriveCore(sliceText);
  const corridor = corridorOf(core, slice);
  const start = core.route.at(slice.drive.start, 0);
  assert.ok(corridor(start.x, start.z));
  assert.ok(!corridor(start.x + 400, start.z), '400 m east of the grid is out in the bay');
  const cap = tinyCapture();
  // one big mesh (an aggregate) with a triangle on the route and one far from it
  cap.geometries.g.position = b64(new Float32Array([start.x, 0, start.z, start.x + 1, 0, start.z, start.x, 0, start.z - 1, start.x + 900, 0, start.z, start.x + 901, 0, start.z, start.x + 900, 0, start.z - 1]));
  cap.geometries.g.uv = null; cap.geometries.g.color = null; cap.geometries.g.count = 6;
  cap.objects = [{ path: 'waterfront-city/building-character-details', name: 'relief', instanced: false, radius: 600, center: [start.x + 450, 0, start.z], geometry: 'g', materials: ['m'], instances: [{ m: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], c: null }] }];
  const baked = bake([cap], { chunk: 150, corridor });
  assert.equal(baked.stats.triangles, 1);
  assert.equal(baked.nodes[0].name, `scenery:${Math.floor(start.x / 150)}_${Math.floor(start.z / 150)}`);
  // the next station's batch of the buildings' relief (the game's nearest 36, built again round its
  // camera): the street they share comes once, what it adds comes too
  const next = tinyCapture();
  next.geometries = { g2: { ...cap.geometries.g, position: b64(new Float32Array([start.x, 0, start.z, start.x + 1, 0, start.z, start.x, 0, start.z - 1, start.x + 2, 0, start.z, start.x + 3, 0, start.z, start.x + 2, 0, start.z - 1])), count: 6 } };
  next.objects = [{ ...cap.objects[0], center: [start.x + 1, 0, start.z], geometry: 'g2' }];
  const both = bake([cap, next], { chunk: 150, corridor });
  assert.equal(both.stats.triangles, 2, 'the shared triangle once, the new one');
  assert.equal(both.stats.repeated, 1);
  // a pier shed's long side as one triangle: its middle far out in the bay, its end on the street
  // (the shed past Pier 19, south-waterfront.js): kept, and filed where it is within reach
  const shed = tinyCapture();
  shed.geometries.g.position = b64(new Float32Array([start.x, 0, start.z, start.x + 600, 0, start.z, start.x + 600, 10, start.z]));
  shed.geometries.g.uv = null; shed.geometries.g.color = null; shed.geometries.g.count = 3;
  shed.objects = [{ ...cap.objects[0], name: 'shed', center: [start.x + 300, 0, start.z] }];
  const kept = bake([shed], { chunk: 150, corridor });
  assert.equal(kept.stats.triangles, 1, 'the shed\'s side kept');
  const [ci, cj] = /^scenery:(-?\d+)_(-?\d+)/.exec(kept.nodes[0].name).slice(1).map(Number);
  assert.ok(Math.abs((ci + 0.5) * 150 - start.x) < 150 + 75 && cj === Math.floor(start.z / 150), `filed within reach of the street: ${kept.nodes[0].name}`);
});

// A street's props as the page sends them: the game's pooled instances by name, and what the game
// said of each prop when it built it alone (pageProps).
function propCapture() {
  const cap = tinyCapture();
  const at = (x, y, z) => ({ m: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1], c: null });
  const pooled = (name, instances) => ({ path: 'waterfront-city/street-detail/street-detail instances', name, instanced: true, radius: 1, center: null, geometry: 'g', materials: ['m'], instances });
  // two triangles in one merged mesh: a corner's street-name blade at (100, 5, 20), and one that is nobody's
  cap.geometries.blades = { ...cap.geometries.g, position: b64(new Float32Array([100, 5, 20, 101, 5, 20, 100, 5, 19, 130, 5, 20, 131, 5, 20, 130, 5, 19])), uv: null, color: null, count: 6 };
  cap.objects = [
    pooled('sign posts', [at(10, 0, 20), at(40, 0, 20), at(300, 0, 20), at(100, 0, 20), at(200, 0, 20)]),
    // (the second stop sign's face was beyond the station's reach: that sign was caught in part)
    pooled('stop signs', [at(10, 2.15, 20)]),
    pooled('cleaning signs', [at(300, 2, 20), at(200, 2, 20)]),
    // a palm's crown comes at a detail tier ("... 1"); the game's own build may name another
    pooled('palm crown feather-a 1', [at(160, 9, 20)]),
    { path: 'waterfront-city/sf:foliage', name: 'sf:foliage:0.2:1:bark', instanced: true, radius: 1, center: null, geometry: 'g', materials: ['m'], instances: [at(70, 1, 20), at(85, 1, 20)] },
    { path: 'waterfront-city/sf:foliage', name: 'sf:foliage:0.2:1:leaves', instanced: true, radius: 1, center: null, geometry: 'g', materials: ['m'], instances: [at(70, 1, 20)] },
    { path: 'waterfront-city/street-detail/street signs 0,0', name: 'street-name blades', instanced: false, radius: 20, center: [115, 5, 20], geometry: 'blades', materials: ['m'], instances: [at(0, 0, 0)] },
    // a bench is nobody's prop, though it stands by the first sign (and it is of a stuff of its own,
    // which comes before the props' among the chunk's parts)
    { path: 'street-furniture', name: 'street-furniture-bench-lod1', instanced: true, radius: 1, center: null, geometry: 'g', materials: ['bench'], instances: [at(10, 0, 21)] },
  ];
  cap.materials.bench = { ...cap.materials.m, name: 'slats', color: [0.3, 0.2, 0.1] };
  const props = [
    { id: 'stop:a', built: true, foot: [10, 0, 20], parts: [['sign posts', 10, 0, 20], ['stop signs', 10, 2.15, 20]], triangles: [], tree: null },
    { id: 'stop:b', built: true, foot: [40, 0, 20], parts: [['sign posts', 40, 0, 20], ['stop signs', 40, 2.15, 20]], triangles: [], tree: null },
    { id: 'curb:far', built: true, foot: [300, 0, 20], parts: [['sign posts', 300, 0, 20], ['cleaning signs', 300, 2, 20]], triangles: [], tree: null },
    { id: 'corner:c', built: true, foot: [100, 0, 20], parts: [['sign posts', 100.004, 0, 20]], triangles: [['street-name blades', 100 + 1 / 3, 5, 20 - 1 / 3]], tree: null },
    // two kerbside signs on one post, piece for piece
    { id: 'curb:t2', built: true, foot: [200, 0, 20], parts: [['sign posts', 200, 0, 20], ['cleaning signs', 200, 2, 20]], triangles: [], tree: null },
    { id: 'curb:t1', built: true, foot: [200, 0, 20], parts: [['sign posts', 200, 0, 20], ['cleaning signs', 200, 2, 20]], triangles: [], tree: null },
    { id: 'tree:palm', built: true, foot: [160, 0, 20], parts: [['palm crown feather-a 0', 160, 9, 20]], triangles: [], tree: null },
    // street trees of the foliage layer stand on their record (the prop's own place is rounded)
    { id: 'tree:whole', built: true, foot: [70.04, 0.9, 20.03], parts: [], triangles: [], tree: [70, 20] },
    { id: 'tree:trunk-only', built: true, foot: [85, 0.9, 20], parts: [], triangles: [], tree: [85, 20] },
    { id: 'tree:unseen', built: true, foot: [500, 0, 20], parts: [], triangles: [], tree: [500, 20] },
    { id: 'sig:gone', built: false },
  ];
  return { cap, props };
}

test('a street prop the game can knock over stays in its chunk\'s mesh, which says exactly which triangles are its own', () => {
  const { cap, props } = propCapture();
  const baked = bake([cap], { chunk: 150, props });
  const p = baked.stats.props;
  // drawn as the game's own: whole props only; the two caught in part are left out, pieces and all
  assert.deepEqual(p.drawn, ['corner:c', 'curb:far', 'curb:t1', 'curb:t2', 'stop:a', 'tree:palm', 'tree:whole']);
  assert.equal(p.partial, 2, 'stop:b (no face) and tree:trunk-only (no leaves)');
  assert.equal(p.droppedTriangles, 2, 'their post and trunk are not drawn: the app\'s stand-ins are');
  assert.deepEqual([p.asked, p.built], [11, 10]);
  // a chunk's parts that hold props are a node under the chunk's, and its other parts stay the chunk's own
  assert.deepEqual(baked.nodes.map((n) => [n.name, n.parent]), [
    ['scenery:0_0', undefined], ['scenery:0_0:props', 0], ['scenery:1_0', undefined], ['scenery:1_0:props', 2], ['scenery:2_0', undefined], ['scenery:2_0:props', 4],
  ]);
  assert.equal(baked.stats.triangles, 13, 'every captured triangle but the two left out, once');
  const triangles = (n) => n.parts.reduce((k, q) => k + q.indices.length / 3, 0);
  assert.deepEqual(baked.nodes.map(triangles), [2, 6, 0, 3, 0, 2], 'the bench and the stray blade | three props || the palm and the shared post || the far sign');
  // (the props' node of the first chunk: the paint of posts, faces and trees, and the blades' plain
  // colour; the stray blade wears that colour too, and is a part of the chunk's own: a props node
  // holds the props' triangles and no others, so that is all the app builds again after a knock)
  assert.deepEqual(baked.nodes.map((n) => n.parts.length), [2, 2, 0, 1, 0, 1]);
  assert.ok(!baked.nodes[1].parts.some((q) => q.material === baked.nodes[0].parts[0].material), 'the bench\'s slats are not among them');
  assert.ok(baked.nodes[1].parts.some((q) => q.material === baked.nodes[0].parts[1].material), 'the blades\' colour is in both nodes');
  // a prop drawn can be lifted out: its chunk names its foot and its own triangles
  // (of two signs on one post, the first by id holds the pieces and the other has none to lift)
  assert.deepEqual(p.liftable, ['corner:c', 'curb:far', 'curb:t1', 'stop:a', 'tree:palm', 'tree:whole']);
  assert.equal(p.triangles, 11);
  assert.equal(p.stretches, 8, 'triangles of one prop that follow one another in a part are one stretch');
  const held = new Map(baked.nodes.flatMap((n) => (n.extras?.props ?? []).map((h) => [h.id, { ...h, node: n }])));
  assert.deepEqual([...held.keys()].sort(), p.liftable);
  assert.deepEqual(baked.nodes.map((n) => (n.extras?.props ?? []).map((h) => h.id)), [[], ['corner:c', 'stop:a', 'tree:whole'], [], ['curb:t1', 'tree:palm'], [], ['curb:far']], 'each in its chunk, by id');
  // the corners of a prop's own triangles, measured from its foot
  const own = (id) => {
    const h = held.get(id), out = [];
    for (const [part, first, count] of h.ranges) {
      const q = h.node.parts[part];
      assert.ok(first % 3 === 0 && count % 3 === 0 && count > 0 && first + count <= q.indices.length, `${id}: whole triangles of part ${part}`);
      for (let i = first; i < first + count; i++) out.push([0, 1, 2].map((k) => +(q.positions[q.indices[i] * 3 + k] - h.foot[k]).toFixed(3)));
    }
    return out;
  };
  const tri = (y) => [[0, y, 0], [1, y, 0], [0, y, -1]];
  const sorted = (list) => list.map((v) => v.join(',')).sort();
  for (const [id, chunk, foot, pieces] of [
    ['stop:a', 'scenery:0_0:props', [10, 0, 20], [...tri(0), ...tri(2.15)]],
    ['corner:c', 'scenery:0_0:props', [100, 0, 20], [...tri(0), ...tri(5)]],
    ['curb:t1', 'scenery:1_0:props', [200, 0, 20], [...tri(0), ...tri(2)]],
    ['curb:far', 'scenery:2_0:props', [300, 0, 20], [...tri(0), ...tri(2)]],
    ['tree:palm', 'scenery:1_0:props', [160, 0, 20], tri(9)],
    // (a street tree turns about its record's place, on the ground the game found under the prop)
    ['tree:whole', 'scenery:0_0:props', [70, 0.9, 20], [...tri(0.1), ...tri(0.1)]],
  ]) {
    const h = held.get(id);
    assert.equal(h.node.name, chunk, `${id} under the chunk its foot stands in`);
    assert.deepEqual(h.foot, foot, `${id}: its foot`);
    assert.deepEqual(sorted(own(id)), sorted(pieces), `${id}: its own triangles, all of them and no other's`);
  }
  // no triangle is two props', and the bench and the stray blade are nobody's
  const claimed = new Set();
  for (const h of held.values()) for (const [part, first, count] of h.ranges) for (let t = first; t < first + count; t += 3) {
    const key = `${h.node.name}/${part}/${t}`;
    assert.ok(!claimed.has(key), key);
    claimed.add(key);
  }
  assert.equal(claimed.size, 11);
  // with no props asked about, the same street is baked whole and nothing is liftable
  const plain = bake([cap], { chunk: 150 });
  assert.equal(plain.stats.triangles, 15);
  assert.deepEqual(plain.nodes.map((n) => [n.name, n.extras]), [['scenery:0_0', undefined], ['scenery:1_0', undefined], ['scenery:2_0', undefined]]);
  assert.deepEqual([plain.stats.props.drawn, plain.stats.props.liftable], [[], []]);
  // and a prop outside the road's corridor is not the pack's to draw
  const narrow = bake([cap], { chunk: 150, props, corridor: (x) => x < 150 });
  assert.deepEqual(narrow.stats.props.drawn, ['corner:c', 'stop:a', 'tree:whole']);
});

test('the street\'s lamp posts and light furniture are named where they stand, and theirs to lift out', () => {
  const cap = tinyCapture();
  // (as three.js turns a thing about +y: makeRotationY)
  const at = (x, y, z, yaw = 0) => ({ m: [Math.cos(yaw), 0, -Math.sin(yaw), 0, 0, 1, 0, 0, Math.sin(yaw), 0, Math.cos(yaw), 0, x, y, z, 1], c: null });
  const batch = (path, instances, material = 'm') => ({ path, name: path.split('/').at(-1), instanced: true, radius: 1, center: null, geometry: 'g', materials: [material], instances });
  cap.materials.steel = { ...cap.materials.m, name: 'steel', color: [0.5, 0.5, 0.6] };
  cap.objects = [
    // two masts (a frame and a lens each), a lantern whose lens was out of a station's reach, a Ferry Building pendant
    batch('waterfront-mast-frames', [at(10, 0.38, 20), at(39.96, 0.4, 20)], 'steel'),
    batch('waterfront-mast-lenses', [at(10, 0.38, 20), at(39.96, 0.4, 20)]),
    batch('waterfront-lantern-frames', [at(200, 0.32, 20)], 'steel'),
    batch('Ferry Building twin pendants', [at(60, 0.38, 20)], 'steel'),
    batch('Ferry Building lamp glass', [at(60, 0.38, 20)]),
    batch('Ferry Building granite bollards', [at(70, 0, 20), at(72.65, 0, 20)]),
    // a bin; a hydrant (one model at every distance); a news rack of two parts; a bench turned a quarter; a bike rack beyond the road's reach
    batch('street-furniture/street-furniture-litter-bin-lod1', [at(20, 0.16, 22)]),
    batch('street-furniture/street-furniture-hydrant-0', [at(21, 0.16, 22)]),
    batch('street-furniture/street-furniture-news-rack-lod1-0', [at(25, 0.16, 22, 0.5)], 'steel'),
    batch('street-furniture/street-furniture-news-rack-lod1-1', [at(25, 0.16, 22, 0.5)]),
    batch('street-furniture/street-furniture-bench-lod1', [at(170, 0.16, 22, Math.PI / 2)]),
    batch('street-furniture/street-furniture-bike-rack-lod1', [at(900, 0.16, 22)]),
    // things that are not furnishings: the kit's bench, a steel fence of the lamps' stuff
    batch('street-furniture-kit/bench_city:body:lod1', [at(22, 0.16, 22)]),
    batch('harbor-grade/railing', [at(30, 0, 25)], 'steel'),
  ];
  // (without the slice's record of the kit, its bench stays in the chunk's mesh: below, with it)
  const baked = bake([cap], { chunk: 150, corridor: (x) => x < 500 });
  const f = baked.stats.furnishings;
  assert.deepEqual(f.lamps, [
    { id: 'lamp@10.0,20.0', x: 10, y: 0.38, z: 20, style: 'mast' }, { id: 'lamp@200.0,20.0', x: 200, y: 0.32, z: 20, style: 'lantern' },
    { id: 'lamp@40.0,20.0', x: 39.96, y: 0.4, z: 20, style: 'mast' }, { id: 'lamp@60.0,20.0', x: 60, y: 0.38, z: 20, style: 'ferry' },
  ], 'each lamp once, where its pieces stand (its pivot as it falls), by name');
  assert.deepEqual(f.stones, [{ id: 'stone@70.0,20.0', x: 70, y: 0, z: 20 }, { id: 'stone@72.7,20.0', x: 72.65, y: 0, z: 20 }]);
  assert.deepEqual(f.knockables, [
    { id: 'bench@170.0,22.0', x: 170, y: 0.16, z: 22, kind: 'bench', yaw: 1.570796 },
    { id: 'hydrant@21.0,22.0', x: 21, y: 0.16, z: 22, kind: 'hydrant', yaw: 0 },
    { id: 'litter-bin@20.0,22.0', x: 20, y: 0.16, z: 22, kind: 'litter-bin', yaw: 0 },
    { id: 'news-rack@25.0,22.0', x: 25, y: 0.16, z: 22, kind: 'news-rack', yaw: 0.5 },
  ], 'the light things within reach of the road, each with the turn the game gave it');
  assert.equal(f.triangles, 12, 'four lamps of seven pieces, a bin, a hydrant, a rack of two parts, a bench');
  assert.equal(baked.stats.triangles, 16, 'and the two bollards, the kit\'s bench and the fence');
  // each is held under its chunk like a prop: its place, and its own triangles alone
  const held = new Map(baked.nodes.flatMap((n) => (n.extras?.props ?? []).map((h) => [h.id, { ...h, node: n }])));
  assert.deepEqual([...held.keys()].sort(), [...f.lamps, ...f.knockables].map((e) => e.id).sort(), 'the bollards stand fast: they are not held');
  assert.deepEqual(baked.nodes.map((n) => [n.name, n.parent]), [['scenery:0_0', undefined], ['scenery:0_0:props', 0], ['scenery:1_0', undefined], ['scenery:1_0:props', 2]]);
  const triangles = (n) => n.parts.reduce((k, q) => k + q.indices.length / 3, 0);
  assert.deepEqual(baked.nodes.map(triangles), [4, 10, 0, 2], 'a props node holds the liftable things\' triangles and no others');
  for (const [id, pieces] of [['lamp@10.0,20.0', 2], ['lamp@40.0,20.0', 2], ['lamp@60.0,20.0', 2], ['lamp@200.0,20.0', 1], ['news-rack@25.0,22.0', 2], ['litter-bin@20.0,22.0', 1], ['hydrant@21.0,22.0', 1], ['bench@170.0,22.0', 1]]) {
    const h = held.get(id), place = [...f.lamps, ...f.knockables].find((e) => e.id === id);
    assert.deepEqual(h.foot, [place.x, place.y, place.z], `${id}: its place`);
    let n = 0;
    for (const [part, first, count] of h.ranges) {
      const q = h.node.parts[part];
      assert.ok(first % 3 === 0 && count % 3 === 0 && count > 0 && first + count <= q.indices.length, `${id}: whole triangles of part ${part}`);
      n += count / 3;
      // (the test's one triangle has a corner at the instance's own place)
      for (let t = first; t < first + count; t += 3) assert.deepEqual([0, 1, 2].map((k) => +(q.positions[q.indices[t] * 3 + k] - h.foot[k]).toFixed(3) || 0), [0, 0, 0], `${id}: a triangle of its own`);
    }
    assert.equal(n, pieces, `${id}: every piece of it`);
  }
  // the fence wears the lamps' steel: that is a part of the chunk's own, and no stretch of a props node is unclaimed
  for (const n of baked.nodes.filter((x) => x.parent !== undefined)) {
    const claimed = n.parts.map(() => 0);
    for (const h of n.extras.props) for (const [part, , count] of h.ranges) claimed[part] += count;
    assert.deepEqual(claimed, n.parts.map((q) => q.indices.length), `${n.name}: all of it is somebody's`);
  }
  // With the slice's record of the street furniture kit, its bench is held too, under the knock key
  // the record gives it, and listed with the kit's; one the record does not have stops the bake.
  const kit = { items: [['kit:test-seat:bench-city', 'bench-city', 22, 22, 0.16, 0], [null, 'bus-shelter', 30, 30, 0.16, 0]] };
  const withKit = bake([cap], { chunk: 150, corridor: (x) => x < 500, kit });
  assert.deepEqual(withKit.stats.furnishings.kit, [{ id: 'kit:test-seat:bench-city', x: 22, y: 0.16, z: 22, kind: 'bench-city', yaw: 0 }]);
  assert.equal(withKit.stats.furnishings.triangles, 13, 'and its triangle lifts with the rest');
  const kitHeld = withKit.nodes.flatMap((n) => n.extras?.props ?? []).find((q) => q.id === 'kit:test-seat:bench-city');
  assert.deepEqual(kitHeld?.foot, [22, 0.16, 22]);
  assert.throws(() => bake([cap], { chunk: 150, corridor: (x) => x < 500, kit: { items: [] } }), /none of the things the slice's kit has/);
});

const packFile = new URL(manifest.file, dir);
/**
 * The chunk square a node of the pack is in, and what of that chunk it holds, if not the chunk
 * itself: its `props` (and furnishings), its `kerb` cars, or those of them the race keeps off its
 * street (`kerb-course`; kerb-cars.spec-node.mjs has the cars), or the street `trees` the cab can
 * come near, tree by tree (near-trees.spec-node.mjs has them), or the buildings' `relief`, drawn
 * near the cab only.
 */
const square = (name) => {
  const m = /^scenery:(-?\d+)_(-?\d+)(?::(props|kerb|kerb-course|trees|relief))?$/.exec(name);
  assert.ok(m, `${name}: a chunk, or the props, the kerb cars, the street trees or the buildings' relief of one`);
  return { i: Number(m[1]), j: Number(m[2]), props: m[3] === 'props', held: m[3] ?? null };
};

test('the captured pack holds the street scenery along the route and nothing that moves', { skip: !existsSync(packFile) && 'scenery.fcm not captured here' }, () => {
  const pack = readFCMesh(readFileSync(packFile));
  const h = pack.header;
  // the chunks, and under those with props the parts that hold them
  const chunks = h.nodes.filter((n) => n.parent === -1);
  assert.equal(chunks.length, manifest.chunks);
  assert.equal(h.nodes.length - chunks.length, manifest.props.nodes + manifest.kerbCars.nodes + manifest.nearTrees.nodes + manifest.relief.nodes);
  assert.equal(h.nodes.filter((n) => square(n.name).held === 'trees').length, manifest.nearTrees.nodes);
  // the buildings' relief (building-character.ts, the nearest 36 buildings within 140 m of the game's
  // camera) in nodes of its own, its material alone, drawn near the cab only (RELIEF_NEAR_M)
  const reliefNodes = h.nodes.filter((n) => square(n.name).held === 'relief');
  assert.equal(reliefNodes.length, manifest.relief.nodes);
  assert.ok(manifest.relief.nodes > 30, 'the relief of the buildings along the drive');
  assert.equal(manifest.relief.nearM, RELIEF_NEAR_M);
  assert.equal(manifest.relief.triangles, reliefNodes.reduce((t, n) => t + n.parts.reduce((u, q) => u + q.indexCount / 3, 0), 0));
  // (a material is named for every look it draws: one the relief shares with nothing else is its alone)
  for (const n of reliefNodes) for (const q of n.parts) assert.match(h.materials[q.material].name, /(^|: |, )building-character-relief(,|$)/, `${n.name}: the relief's material`);
  for (const n of h.nodes) if (square(n.name).held !== 'relief') for (const q of n.parts) assert.doesNotMatch(h.materials[q.material].name, /^(palette: )?building-character-relief$/, `${n.name}: no relief outside the relief nodes`);
  assert.equal(h.nodes.filter((n) => square(n.name).props).length, manifest.props.nodes);
  for (const n of h.nodes) {
    const at = square(n.name);
    if (n.parent === -1) assert.ok(!at.held && n.extras == null, `${n.name}: a chunk holds no props itself`);
    // (a relief node holds nothing to lift out)
    else assert.ok(at.held && n.name === `${h.nodes[n.parent]?.name}:${at.held}` && (at.held === 'relief' ? n.extras == null : n.extras.props.length > 0) && n.parts.length > 0, `${n.name}: under its chunk`);
  }
  assert.equal(h.materials.length, manifest.materials);
  let triangles = 0;
  const byMaterial = new Map();
  for (const n of h.nodes) for (const p of n.parts) {
    triangles += p.indexCount / 3;
    const name = h.materials[p.material].name;
    byMaterial.set(name, (byMaterial.get(name) ?? 0) + p.indexCount / 3);
  }
  assert.equal(triangles, manifest.triangles);
  // a cut-out (leaves, fronds) without its picture would draw solid cards
  for (const m of h.materials) if (m.alpha === 'mask') assert.ok(m.baseTex != null, `${m.name}: cut-out with its picture`);
  // the Embarcadero's palms, street trees, signals and lamps as the game draws them (its signals since Dec 24 are
  // src/render/street-furniture.ts's own poles, hooded heads and lenses: the signal kit model is no longer loaded)
  for (const want of [/palm-fronds/, /palm-trunk/, /sf-tree-leaves/, /fc:signal-pole/, /fc:signal-head/, /fc:signal-lens/]) assert.ok([...byMaterial.keys()].some((k) => want.test(k)), `has ${want}`);
  // nobody walking or riding, no cars but those parked at the kerbs (the game's street-life kit: plain paint)
  for (const k of byMaterial.keys()) assert.ok(!/humanoid|vat_|body_glass|body_paint|tyre|wheel_/.test(k), `nothing that moves: ${k}`);
  // (nor the game's moving traffic, the run club's loose things the car knocks about, the wild plane and wave,
  // the uprising's effects or the relics' beams: capture-scenery.mjs EXCLUDE_TOP; nor the Fisherman's Wharf loop's
  // streetcars, whose rails and overhead it keeps)
  for (const k of Object.keys(manifest.kinds)) assert.ok(!/^waterfront:bicycles|^park life|cyclist|humanoid|vat-lod|pedestrian(?! heads)|^traffic(\/|$)|^Marina Run Club|^wild (plane|wave)|^uprising:|^Relics(\/|$)|^Wharf F-line streetcars\/(?!wharf-streetcar-(rails|overhead)$)/.test(k), `nothing that moves: ${k}`);
  // everything near the drive's road, and the street trees within their own reach of it (the
  // game's far trees: capture-scenery.mjs FAR_TREES_M)
  const core = createDriveCore(sliceText);
  const near = corridorOf(core, slice, manifest.capture.reachM + manifest.capture.chunkM);
  const treesNear = corridorOf(core, slice, manifest.capture.treeReachM + manifest.capture.chunkM);
  assert.ok(manifest.capture.treeReachM >= manifest.capture.reachM && manifest.capture.treeReachM <= manifest.drawM, 'trees reach as far as the app draws, no further');
  const treeChunks = [];
  for (const n of h.nodes) {
    const { i, j } = square(n.name);
    const x = (i + 0.5) * manifest.capture.chunkM, z = (j + 0.5) * manifest.capture.chunkM;
    if (near(x, z)) continue;
    // (a far chunk can hold props of its own too: trees whose foot stands there, the game's own drawn whole)
    if (n.parent === -1) treeChunks.push(n.name);
    assert.ok(treesNear(x, z), `${n.name} is by the route`);
    // (a bark of one plain colour draws from the shared palette, whose name lists every look it holds)
    // (Golden Gate Park's trees, named by the capture: their own materials have no names)
    for (const q of n.parts) assert.match(h.materials[q.material].name, /(^|: |, )(sf|park)-tree-(bark|leaves)(,|$)/, `${n.name}: only trees stand that far off the route`);
  }
  assert.ok(treeChunks.length > 0, 'the far trees are in chunks of their own past the rest');
  assert.deepEqual(treeChunks.sort(), [...manifest.farTreeChunks].sort(), 'the manifest names those chunks (the app leaves them out with -farTrees NO)');
  // a frame's worth: what the app draws at once (chunks whose square is within drawM of the cab, as
  // SceneryCulling does, and their relief within the relief's nearM) stays a headset-sized load; the
  // frame time itself needs the headset
  const c = manifest.capture.chunkM;
  let worst = 0, parts = 0, where = 0, racing = 0;
  // (along the course and the park ride's way, every 25 m: `where` names the way and the metre)
  for (const p of alongWays(core.ways, 25)) {
    const s = `${p.way} ${Math.round(p.s)}`;
    let t = 0, k = 0, away = 0;
    for (const n of h.nodes) {
      // (a chunk's props and kerb cars are drawn with their chunk; the race hides the kerb cars on its own street)
      const { i, j, held } = square(n.name);
      const dx = Math.max(Math.abs(p.x - (i + 0.5) * c) - c / 2, 0), dz = Math.max(Math.abs(p.z - (j + 0.5) * c) - c / 2, 0);
      if (Math.hypot(dx, dz) >= (held === 'relief' ? manifest.relief.nearM : manifest.drawM)) continue;
      k += n.parts.length;
      for (const q of n.parts) { t += q.indexCount / 3; if (held === 'kerb-course') away += q.indexCount / 3; }
    }
    if (t > worst) { worst = t; where = s; }
    racing = Math.max(racing, t - away);
    parts = Math.max(parts, k);
  }
  console.log(`scenery drawn at once: most ${worst} triangles (at ${where} m; ${racing} in the race, its street clear of kerb cars), most ${parts} parts`);
  // (the most is by the Marina's grocery, whose car park the game fills with whole car models:
  // 1.46 M on Dec 15 2026, and 1.57 M with the neighbourhood's kerb cars and facade pieces. As far
  // as Pier 39 it is under 0.9 M. Parts: 582 at most, since small parts share near tints; a part a
  // tree's tint had made it 941. The street trees out to 450 m off the route, as the game draws its
  // far trees (Dec 17), made it 1.94 M and 947 parts: 1.81 M and 803 parts without the chunks of
  // far trees alone, which -farTrees NO leaves out. Every one of these counts the whole circle
  // round the cab, of which the headset draws the part in view. With the park ride (Dec 18) the
  // course by the Marina is 2.05 M and 1,074 parts (the ride's scenery on Marina Blvd past the line
  // is in reach there), and the most is in Golden Gate Park: 2.12 M at park metre 8,000, where the
  // park's own trees had made it 3.68 M and 2,241 parts before the light level was kept within 30 m of the road and their few tints
  // a chunk; the most parts, 1,217, are among the Marina's street trees at park metre 775. With the
  // street trees the cab comes near held in trees nodes of their own, Dec 18: 2.08 M at park metre
  // 8,000 and 1,141 parts; the near trees drawn in their place are near-trees.spec-node.mjs's.
  // With the Ghirardelli trial's street (Dec 22) the course by Ghirardelli came to 2.38 M, 1.3 M of
  // it the buildings' relief that each station had sent again; taken once, the most is 1.98 M, at
  // park metre 8,000, and 1,145 parts. Since Dec 23 the park's trees are all at their lightest in
  // the scenery (PARK_TREE_NEAR_M gone: the app draws the near ones at the groves' own levels, whose
  // load is near-trees.spec-node.mjs's): the most is 1.87 M by the Marina, course metre 4,950, and
  // 1,124 parts. On Dec 30, with today's game, every station's relief drawn out to 450 m made it
  // 2.28 M by Fort Mason, course metre 3,325, 0.89 M of it relief; the relief drawn within 140 m only,
  // as the game details its buildings, the most is 1.81 M at course metre 3,225, and 1,295 parts at
  // course metre 3,100, 619 of them the trees nodes' street trees. On Dec 31, captured in one run (a
  // capture resumed part way had drawn some buildings' relief twice) and without the cars of the
  // game's new Fisherman's Wharf streetcar loop: 1.71 M at course metre 3,325 and 1,118 parts.)
  assert.ok(worst < 2.2e6, `at most 2.2 M scenery triangles drawn at once (worst ${worst}, at ${where} m)`);
  assert.ok(parts < 1300, `at most 1,300 scenery draw parts at once (worst ${parts})`);
});

test('the captured pack draws the Marina trail\'s paving in its own shader\'s paint, the yellow line in dashes down its middle, and its bike symbols', { skip: !existsSync(packFile) && 'scenery.fcm not captured here' }, () => {
  const pack = readFCMesh(readFileSync(packFile));
  const h = pack.header;
  const paving = h.materials.findIndex((m) => m.name === TRAIL_PAVING);
  assert.ok(paving >= 0, 'the trail\'s paving has a material of its own');
  const bytes = Buffer.from(pack.image(h.materials[paving].baseTex));
  assert.equal(createHash('sha256').update(bytes).digest('hex'), manifest.trail.surface.sha256, 'its picture is the one the record names');
  const { width: W, height: H, channels: C, px } = readPNG(bytes);
  assert.deepEqual([W, H], [manifest.trail.surface.width, manifest.trail.surface.height]);
  // uv 0..1 across the path's 3.6 m and along 7.5 m of it (view.js makePaving), rows from v = 1 (the scan's file, flipY)
  const at = (u, v) => { const x = Math.min(W - 1, Math.floor(u * W)), y = Math.min(H - 1, Math.floor((1 - v) * H)), i = (y * W + x) * C; return [px[i], px[i + 1], px[i + 2]]; };
  const yellow = ([r, g, b]) => r - b > 40 && g - b > 20;
  // view.js trailPavement: the line within 4.2 cm of the middle (`edge`, metres), in dashes within 1.06 m of v = .22 + k (`cycle`, metres)
  for (const dv of [0, 0.9, -0.9]) assert.ok(yellow(at(0.5, 0.22 + dv / 7.5)), `paint on the line ${dv} m from a dash's middle: ${at(0.5, 0.22 + dv / 7.5)}`);
  for (const dv of [1.3, -1.3, 3.75]) assert.ok(!yellow(at(0.5, 0.22 + dv / 7.5)), `none ${dv} m from a dash's middle`);
  for (const du of [0.08, -0.08, 1, -1]) assert.ok(!yellow(at(0.5 + du / 3.6, 0.22)), `none ${du} m off the line`);
  // the texels it reaches: 8.4 cm of the 3.6 m across, 2.12 m of every 7.5 m along (each edge's ramp aside)
  const share = manifest.trail.surface.painted / (W * H), want = (0.084 / 3.6) * (2.12 / 7.5);
  assert.ok(Math.abs(share / want - 1) < 0.25, `paint on ${(share * 100).toFixed(3)} % of the picture, ${(want * 100).toFixed(3)} % in the game's sums`);
  // drawn: the paving, and the symbols blended without depth, with their picture, two triangles each
  let paved = 0, marked = 0;
  for (const n of h.nodes) for (const p of n.parts) {
    if (p.material === paving) paved += p.indexCount / 3;
    if (h.materials[p.material].name === TRAIL_MARKS.name) marked += p.indexCount / 3;
  }
  assert.ok(paved > 1000 && manifest.trail.pieces > 0, `the trail's paving drawn (${paved} triangles, ${manifest.trail.pieces} pieces)`);
  const marks = h.materials.find((m) => m.name === TRAIL_MARKS.name);
  assert.ok(marks && marks.alpha === 'blend' && marks.depthWrite === false && marks.baseTex != null, 'its symbols blended without depth, with their picture');
  assert.ok(manifest.trail.marks > 0 && marked === 2 * manifest.trail.marks, `its ${manifest.trail.marks} symbols drawn (${marked} triangles)`);
  console.log(`the Marina trail: ${manifest.trail.pieces} paving pieces (${paved} triangles), ${manifest.trail.marks} symbols, paint on ${(share * 100).toFixed(3)} % of its picture`);
});

test('the captured pack draws the game\'s own trees, signals, signs, lamp posts and light furniture, and says which triangles are whose', { skip: !existsSync(packFile) && 'scenery.fcm not captured here' }, () => {
  const pack = readFCMesh(readFileSync(packFile));
  const h = pack.header, props = manifest.props, c = manifest.capture.chunkM;
  // (the leaves of the game's tree and palm models are drawn one side, as the game draws them: its
  // models hold each card front and back; every other cut card is two-sided)
  assert.deepEqual(manifest.twoFaced, ['fc:palm-fronds', 'sf-tree-leaves'], 'the street trees\' and palms\' model leaves');
  // (the generated crowns the game draws DoubleSide share the leaves' name and stay two-sided)
  for (const name of manifest.twoFaced) assert.ok(h.materials.some((m) => m.name === name && m.alpha === 'mask' && !m.doubleSided), `${name}: drawn one side`);
  for (const m of h.materials) if (m.alpha === 'mask' && !m.doubleSided) assert.ok(manifest.twoFaced.includes(m.name), `${m.name}: one side only as a model's leaves`);
  // (the street's furnishings are held the same way, under their own names: furnishings.spec-node.mjs has where they stand)
  const street = manifest.furnishings;
  // (the street furniture kit's benches, bins and racks are held as the light furniture is, under their knock keys;
  // so are Jefferson Street's crab stands, under theirs: jefferson.spec-node.mjs has where they stand; and the Ferry Plaza market's
  // stall parts, under their knock keys: market.spec-node.mjs; and the bike-share stations' bikes and rows of docks, under theirs:
  // bike-share.spec-node.mjs; and the café patios' sets, under theirs: patio.spec-node.mjs)
  const lampAt = new Map(street.lamps.map((e) => [e.id, e])), lightAt = new Map([...street.knockables, ...(street.kit ?? []), ...(street.jefferson ?? []), ...(street.market ?? []), ...(street.bikeShare ?? []), ...(street.patio ?? [])].map((e) => [e.id, e]));
  const standAt = new Set((street.jefferson ?? []).map((e) => e.id)), stallAt = new Set((street.market ?? []).map((e) => e.id));
  const dockAt = new Set((street.bikeShare ?? []).filter((e) => e.kind === 'bike-dock-row').map((e) => e.id)), bikeAt = new Set((street.bikeShare ?? []).filter((e) => e.kind === 'share-bike').map((e) => e.id));
  const furnished = new Map(), furnishedKinds = {};
  let furnishedTriangles = 0;
  // what the pack draws as the game does: props of the slice, each once; the rest keep the app's stand-ins
  const place = new Map(slice.props.map((p) => [p.id, p]));
  const drawn = new Set(props.drawn);
  assert.equal(drawn.size, props.drawn.length);
  for (const id of drawn) assert.ok(place.has(id), `${id} is one of the slice's props`);
  assert.ok(drawn.size > 600 && drawn.size < place.size, `the props within the capture's reach of the road (${drawn.size} of ${place.size})`);

  const held = new Map(), kinds = {};
  let triangles = 0, largest = 0, most = 0;
  for (const n of h.nodes) {
    // (the kerb cars' nodes hold cars alone: kerb-cars.spec-node.mjs; a trees node holds the
    // street trees the cab can come near, the slice's props among them under their ids, the rest
    // under their places, and Golden Gate Park's under theirs, `grove@x,z`: near-trees.spec-node.mjs)
    if (!n.extras?.props || !['props', 'trees'].includes(square(n.name).held)) continue;
    const at = square(n.name), parts = new Map();
    const part = (k) => { if (!parts.has(k)) parts.set(k, pack.part(n.parts[k])); return parts.get(k); };
    const claimed = new Set();
    let own = 0;
    for (const q of n.extras.props) {
      if (q.id.startsWith('tree@') || q.id.startsWith('grove@')) {
        assert.equal(at.held, 'trees', `${q.id}: a tree that is not a prop is held among the street trees`);
        for (const [k, first, length] of q.ranges) for (let t = first; t < first + length; t += 3) {
          assert.ok(!claimed.has(k * 1e8 + t), `${q.id}: a triangle of part ${k} is another's too`);
          claimed.add(k * 1e8 + t);
        }
        continue;
      }
      if (at.held === 'trees') assert.match(q.id, /^tree:/, `${n.name} holds street trees alone`);
      const thing = lampAt.get(q.id) ?? lightAt.get(q.id);
      if (thing) assert.ok(!furnished.has(q.id), `${q.id}: held once`);
      else assert.ok(drawn.has(q.id) && !held.has(q.id), `${q.id}: drawn, and held once`);
      (thing ? furnished : held).set(q.id, q);
      // it stands where the slice's prop stands (that is the one the car's knock names), or where
      // the record of the street says the furnishing stands, in this chunk's square
      const p = thing ?? place.get(q.id);
      assert.ok(Math.hypot(p.x - q.foot[0], p.z - q.foot[2]) < (thing ? 1e-5 : 0.06), `${q.id} at its place`);
      if (thing) assert.ok(Math.abs(thing.y - q.foot[1]) < 1e-5, `${q.id}: its foot is the height the core is told`);
      assert.ok(Math.floor(q.foot[0] / c) === at.i && Math.floor(q.foot[2] / c) === at.j, `${q.id} in ${n.name}`);
      // (how far a corner may be from the foot: a tree; a lamp post with its arm; a crab stand with its awning and
      // sign, its foot at its lowest corner on the sloping pavement; a stall's canopy, 3.25 m up its poles; a row of docks, 16.3 m
      // long on its kerb's tilt, with its kiosk; a bike, 1.75 m long; a bench)
      const reach = !thing ? [20, -3, 45] : lampAt.has(q.id) ? [6, -1.5, 16] : standAt.has(q.id) ? [3, -0.01, 4.5] : stallAt.has(q.id) ? [2.5, -0.01, 3.5]
        : dockAt.has(q.id) ? [9, -0.5, 3.5] : bikeAt.has(q.id) ? [1.5, -0.3, 1.6] : [2.5, -0.6, 3];
      const names = new Set();
      let count = 0;
      for (const [k, first, length] of q.ranges) {
        const meta = n.parts[k];
        assert.ok(meta && first % 3 === 0 && length % 3 === 0 && length > 0 && first + length <= meta.indexCount, `${q.id}: whole triangles of part ${k}`);
        names.add(h.materials[meta.material].name);
        const g = part(k);
        for (let t = first; t < first + length; t += 3) {
          assert.ok(!claimed.has(k * 1e8 + t), `${q.id}: a triangle of part ${k} is another prop's too`);
          claimed.add(k * 1e8 + t);
          // its corners are about its foot: a pole, a sign or a tree, not a street's worth
          for (let v = 0; v < 3; v++) {
            const o = g.indices[t + v] * 3;
            const dx = g.positions[o] - q.foot[0], dy = g.positions[o + 1] - q.foot[1], dz = g.positions[o + 2] - q.foot[2];
            if (Math.abs(dx) > reach[0] || Math.abs(dz) > reach[0] || dy < reach[1] || dy > reach[2]) assert.fail(`${q.id}: a corner ${[dx, dy, dz].map((x) => x.toFixed(1))} from its foot`);
          }
        }
        count += length / 3;
      }
      own += count;
      if (thing) {
        const kind = lampAt.has(q.id) ? `lamp (${thing.style})` : thing.kind;
        furnishedKinds[kind] = (furnishedKinds[kind] ?? 0) + 1;
        furnishedTriangles += count;
        assert.ok(count >= 12, `${q.id}: a whole thing (${count} triangles)`);
        continue;
      }
      // the game's own thing, not a part of one
      const has = (re) => [...names].some((name) => re.test(name));
      const kind = q.id.split(':')[0];
      // (a pole and its hooded heads, with their lenses: about 580 triangles for a pole with one head, 2,000 with a mast arm)
      if (kind === 'sig') assert.ok(has(/fc:signal-pole/) && has(/fc:signal-head/) && has(/fc:signal-lens/) && count > 500, `${q.id}: a signal's pole and heads (${count} triangles)`);
      else if (kind === 'tree') assert.ok((has(/sf-tree-leaves/) || (has(/palm-fronds/) && has(/palm-trunk/))) && count > 100, `${q.id}: a tree's leaves (${count} triangles)`);
      else if (kind === 'stop') assert.ok(has(/stop-sign/), `${q.id}: a stop sign's face`);
      else assert.ok(has(/sign-|street-blade|one-way/), `${q.id}: a sign's face or its post`);
      kinds[kind] = (kinds[kind] ?? 0) + 1;
      triangles += count;
    }
    // what a knock builds again is this node, the props' own parts: small beside a chunk
    const all = n.parts.reduce((k, q) => k + q.indexCount / 3, 0);
    largest = Math.max(largest, all);
    most = Math.max(most, all - own);
  }
  assert.equal(held.size, props.liftable);
  assert.equal(triangles, props.triangles);
  assert.deepEqual(Object.keys(kinds).sort(), ['corner', 'curb', 'sig', 'stop', 'tree'], 'every kind of prop can be knocked over');
  // a drawn prop that holds nothing shares its post and faces with one that does (two kerb signs on one post)
  const feet = new Set([...held.values()].map((q) => `${q.foot[0].toFixed(2)},${q.foot[2].toFixed(2)}`));
  for (const id of drawn) {
    if (held.has(id)) continue;
    const p = place.get(id);
    assert.ok(feet.has(`${p.x.toFixed(2)},${p.z.toFixed(2)}`), `${id} holds nothing, so it stands on another's post`);
  }
  // every lamp post, bin, bench and rack of the record can be lifted out (DriveSession lifts by the record's ids)
  assert.deepEqual([...furnished.keys()].sort(), [...lampAt.keys(), ...lightAt.keys()].sort());
  assert.equal(furnishedTriangles, street.triangles);
  console.log(`props: ${drawn.size} of the slice's ${place.size} drawn as the game's own, ${held.size} to knock over (${JSON.stringify(kinds)}), ${triangles} triangles; furnishings: ${furnished.size} to knock over (${JSON.stringify(furnishedKinds)}), ${furnishedTriangles} triangles; a knock builds at most ${largest} triangles again, of which at most ${most} are not the liftable things'`);
  // (101,642 since today's game: its hooded signals, 580 to 2,000 triangles each, and the Embarcadero's twin pendants)
  assert.ok(largest < 120000, `a knock builds a mesh of at most 120,000 triangles again (${largest})`);
});
