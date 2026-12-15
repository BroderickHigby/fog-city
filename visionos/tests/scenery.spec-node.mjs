// The street scenery captured from the running web game (visionos/tools/capture-scenery.mjs):
// the committed record names the game files it came from, the baking keeps the game's geometry
// (winding, texture orientation, colours), and the pack itself (when captured on this machine)
// holds the street things the drive passes and nothing that moves.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { bake, corridorKey, corridorOf, inputTrees, SCENERY_DIR, SCENERY_FORMAT, SCENERY_FORMAT_VERSION } from '../tools/capture-scenery.mjs';
import { readFCMesh } from '../tools/fcmesh.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { createDriveCore } from '../core/drive-core.mjs';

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

test('the committed record names the slice\'s props the pack draws as the game does', () => {
  // (the app leaves its stand-in out for each of these, so each must be a prop of the slice)
  const ids = new Set(slice.props.map((p) => p.id));
  const { drawn, liftable, nodes, triangles } = manifest.props;
  assert.equal(new Set(drawn).size, drawn.length, 'each once');
  assert.deepEqual(drawn, [...drawn].sort());
  for (const id of drawn) assert.ok(ids.has(id), `${id} is one of the slice's props`);
  assert.ok(drawn.length > 600 && drawn.length < ids.size, `the props within the capture's reach of the road (${drawn.length} of ${ids.size})`);
  assert.ok(liftable > 600 && liftable <= drawn.length, `${liftable} of them can be knocked over`);
  assert.ok(nodes > 30 && nodes <= manifest.chunks && triangles > 100000);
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
  const baked = bake([tinyCapture()], { chunk: 150 });
  assert.equal(baked.stats.triangles, 2);
  assert.equal(baked.nodes.length, 1);
  assert.equal(baked.nodes[0].name, 'scenery:0_0');
  const parts = baked.nodes[0].parts;
  // two colours (red, and red at half through the second instance's colour) make two materials
  assert.equal(parts.length, 2);
  const bases = parts.map((p) => baked.materials[p.material].base.slice(0, 3)).sort((a, b) => b[0] - a[0]);
  assert.deepEqual(bases, [[0.5, 0, 0], [0.25, 0, 0]]);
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
  assert.deepEqual(baked.nodes.map(triangles), [1, 7, 0, 3, 0, 2], 'the bench | three props and the stray blade of their stuff || the palm and the shared post || the far sign');
  // (nothing more to draw: a material is one part of a chunk, in the one node or the other)
  // (the props' node of the first chunk: the paint of posts, faces and trees, and the blades' plain colour)
  assert.deepEqual(baked.nodes.map((n) => n.parts.length), [1, 2, 0, 1, 0, 1]);
  assert.ok(!baked.nodes[1].parts.some((q) => q.material === baked.nodes[0].parts[0].material), 'the bench\'s slats are not among them');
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

const packFile = new URL(manifest.file, dir);
/** The chunk square a node of the pack is in, and whether it is the node of that chunk's props. */
const square = (name) => {
  const m = /^scenery:(-?\d+)_(-?\d+)(:props)?$/.exec(name);
  assert.ok(m, `${name}: a chunk, or the props of one`);
  return { i: Number(m[1]), j: Number(m[2]), props: !!m[3] };
};

test('the captured pack holds the street scenery along the route and nothing that moves', { skip: !existsSync(packFile) && 'scenery.fcm not captured here' }, () => {
  const pack = readFCMesh(readFileSync(packFile));
  const h = pack.header;
  // the chunks, and under those with props the parts that hold them
  const chunks = h.nodes.filter((n) => n.parent === -1);
  assert.equal(chunks.length, manifest.chunks);
  assert.equal(h.nodes.length - chunks.length, manifest.props.nodes);
  for (const n of h.nodes) {
    const at = square(n.name);
    if (n.parent === -1) assert.ok(!at.props && n.extras == null, `${n.name}: a chunk holds no props itself`);
    else assert.ok(at.props && n.name === `${h.nodes[n.parent]?.name}:props` && n.extras.props.length > 0 && n.parts.length > 0, `${n.name}: under its chunk`);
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
  // the Embarcadero's palms, street trees, signals and lamps as the game draws them
  for (const want of [/palm-fronds/, /palm-trunk/, /sf-tree-leaves/, /signal_kit/]) assert.ok([...byMaterial.keys()].some((k) => want.test(k)), `has ${want}`);
  // nobody walking or riding, no cars
  for (const k of byMaterial.keys()) assert.ok(!/humanoid|vat_|body_glass|body_paint|tyre|wheel_/.test(k), `nothing that moves: ${k}`);
  for (const k of Object.keys(manifest.kinds)) assert.ok(!/^waterfront:bicycles|cyclist|humanoid|vat-lod|pedestrian(?! heads)/.test(k), `nothing that moves: ${k}`);
  // everything near the drive's road
  const core = createDriveCore(sliceText);
  const near = corridorOf(core, slice, manifest.capture.reachM + manifest.capture.chunkM);
  for (const n of h.nodes) {
    const { i, j } = square(n.name);
    assert.ok(near((i + 0.5) * manifest.capture.chunkM, (j + 0.5) * manifest.capture.chunkM), `${n.name} is by the route`);
  }
  // a frame's worth: what the app draws at once (chunks whose square is within drawM of the cab, as
  // SceneryCulling does) stays a headset-sized load; the frame time itself needs the headset
  const c = manifest.capture.chunkM;
  let worst = 0, parts = 0, where = 0;
  for (let s = 0; s <= slice.drive.to; s += 25) {
    const p = core.route.at(s, 0);
    let t = 0, k = 0;
    for (const n of h.nodes) {
      // (a chunk's props are drawn with their chunk)
      const { i, j } = square(n.name);
      const dx = Math.max(Math.abs(p.x - (i + 0.5) * c) - c / 2, 0), dz = Math.max(Math.abs(p.z - (j + 0.5) * c) - c / 2, 0);
      if (Math.hypot(dx, dz) < manifest.drawM) { k += n.parts.length; for (const q of n.parts) t += q.indexCount / 3; }
    }
    if (t > worst) { worst = t; where = s; }
    parts = Math.max(parts, k);
  }
  console.log(`scenery drawn at once: most ${worst} triangles (at route metre ${where}), most ${parts} parts`);
  // (the most is by the Marina's grocery, whose car park the game fills with whole car models:
  // 1.40 M on Dec 15 2026. Up to the wharf it is under 0.9 M.)
  assert.ok(worst < 1.5e6, `at most 1.5 M scenery triangles drawn at once (worst ${worst}, at route metre ${where})`);
  assert.ok(parts < 900, `at most 900 scenery draw parts at once (worst ${parts})`);
});

test('the captured pack draws the game\'s own trees, signals and signs, and says which triangles are whose', { skip: !existsSync(packFile) && 'scenery.fcm not captured here' }, () => {
  const pack = readFCMesh(readFileSync(packFile));
  const h = pack.header, props = manifest.props, c = manifest.capture.chunkM;
  // what the pack draws as the game does: props of the slice, each once; the rest keep the app's stand-ins
  const place = new Map(slice.props.map((p) => [p.id, p]));
  const drawn = new Set(props.drawn);
  assert.equal(drawn.size, props.drawn.length);
  for (const id of drawn) assert.ok(place.has(id), `${id} is one of the slice's props`);
  assert.ok(drawn.size > 600 && drawn.size < place.size, `the props within the capture's reach of the road (${drawn.size} of ${place.size})`);

  const held = new Map(), kinds = {};
  let triangles = 0, largest = 0, most = 0;
  for (const n of h.nodes) {
    if (!n.extras?.props) continue;
    const at = square(n.name), parts = new Map();
    const part = (k) => { if (!parts.has(k)) parts.set(k, pack.part(n.parts[k])); return parts.get(k); };
    const claimed = new Set();
    let own = 0;
    for (const q of n.extras.props) {
      assert.ok(drawn.has(q.id) && !held.has(q.id), `${q.id}: drawn, and held once`);
      held.set(q.id, q);
      // it stands where the slice's prop stands (that is the one the car's knock names), in this chunk's square
      const p = place.get(q.id);
      assert.ok(Math.hypot(p.x - q.foot[0], p.z - q.foot[2]) < 0.06, `${q.id} at its prop's place`);
      assert.ok(Math.floor(q.foot[0] / c) === at.i && Math.floor(q.foot[2] / c) === at.j, `${q.id} in ${n.name}`);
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
            if (Math.abs(dx) > 20 || Math.abs(dz) > 20 || dy < -3 || dy > 45) assert.fail(`${q.id}: a corner ${[dx, dy, dz].map((x) => x.toFixed(1))} from its foot`);
          }
        }
        count += length / 3;
      }
      // the game's own thing, not a part of one
      const has = (re) => [...names].some((name) => re.test(name));
      const kind = q.id.split(':')[0];
      if (kind === 'sig') assert.ok(has(/signal_kit/) && has(/signal-head/) && count > 3000, `${q.id}: a signal's pole and heads (${count} triangles)`);
      else if (kind === 'tree') assert.ok((has(/sf-tree-leaves/) || (has(/palm-fronds/) && has(/palm-trunk/))) && count > 100, `${q.id}: a tree's leaves (${count} triangles)`);
      else if (kind === 'stop') assert.ok(has(/stop-sign/), `${q.id}: a stop sign's face`);
      else assert.ok(has(/sign-|street-blade|one-way/), `${q.id}: a sign's face or its post`);
      kinds[kind] = (kinds[kind] ?? 0) + 1;
      triangles += count;
      own += count;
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
  console.log(`props: ${drawn.size} of the slice's ${place.size} drawn as the game's own, ${held.size} to knock over (${JSON.stringify(kinds)}), ${triangles} triangles; a knock builds at most ${largest} triangles again, of which at most ${most} are not props'`);
  assert.ok(largest < 100000, `a knock builds a mesh of at most 100,000 triangles again (${largest})`);
});
