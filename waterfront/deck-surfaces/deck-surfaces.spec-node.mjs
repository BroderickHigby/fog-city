// node --test waterfront/deck-surfaces/deck-surfaces.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {ringArea} from '../marina-landmarks/geometry.js';
import {addFishermansWharf} from '../fishermans-wharf/index.js';
import {decks} from '../fishermans-wharf/sites.mjs';
import {createDeckTop, deckAxis, deckMaterial, deckUVs, useDeckMaps, useDeckDetail, tintOf, DECK_TILE_M, DECK_MEAN, DECK_MEAN_LINEAR, DECK_FLAT} from './index.js';
import {createDockGeometry} from '../harbor/models.js';

const TOPS = {concrete: 'Fisherman’s Wharf concrete deck tops', timber: 'Fisherman’s Wharf timber deck tops'};

function triangles(mesh) {
  const p = mesh.geometry.attributes.position, uv = mesh.geometry.attributes.uv, out = [];
  for (let i = 0; i < p.count; i += 3) {
    const v = [0, 1, 2].map((k) => new T.Vector3().fromBufferAttribute(p, i + k));
    const t = uv ? [0, 1, 2].map((k) => new T.Vector2().fromBufferAttribute(uv, i + k)) : null;
    const normal = new T.Vector3().crossVectors(v[1].clone().sub(v[0]), v[2].clone().sub(v[0]));
    out.push({v, t, area: normal.length() / 2, up: normal.y / (normal.length() || 1)});
  }
  return out;
}
const polygonArea = (deck) => Math.abs(ringArea(deck.ring)) - deck.holes.reduce((sum, hole) => sum + Math.abs(ringArea(hole)), 0);

test('the wharf draws every deck top once, on a textured mesh, at its surveyed height', () => {
  const scene = new T.Scene();
  addFishermansWharf(scene);
  const byName = Object.fromEntries(scene.children.map((mesh) => [mesh.name, mesh]));
  assert.deepEqual(Object.keys(byName).sort(), ['Fisherman’s Wharf quays and pier decks', TOPS.concrete, TOPS.timber, 'Pier 39 timber boardwalk'].sort());
  assert.equal(byName[TOPS.concrete].material.name, 'deck-surface:concrete');
  assert.equal(byName[TOPS.timber].material.name, 'deck-surface:timber');
  assert.equal(byName['Pier 39 timber boardwalk'].material.name, 'deck-surface:boardwalk');
  assert.equal(byName['Pier 39 timber boardwalk'].material.vertexColors, false);

  const boardwalk = decks.filter((deck) => deck.kind === 'boardwalk');
  const timber = decks.filter((deck) => deck.kind !== 'boardwalk' && (deck.name === 'Hyde Street Pier' || deck.kind === 'floating' || deck.kind === 'fixed-landing'));
  const concrete = decks.filter((deck) => !boardwalk.includes(deck) && !timber.includes(deck));
  for (const [name, list] of [[TOPS.concrete, concrete], [TOPS.timber, timber], ['Pier 39 timber boardwalk', boardwalk]]) {
    const tris = triangles(byName[name]);
    const wanted = list.reduce((sum, deck) => sum + polygonArea(deck), 0);
    const drawn = tris.reduce((sum, tri) => sum + tri.area, 0);
    assert.ok(Math.abs(drawn - wanted) < wanted * 1e-4, `${name}: ${drawn.toFixed(1)} m2 drawn, ${wanted.toFixed(1)} m2 surveyed`);
    // Slivers between collinear survey points have no usable normal; every real triangle faces up.
    assert.ok(tris.every((tri) => tri.area < 0.01 || tri.up > 0.999), `${name} faces up`);
    const heights = new Set(list.map((deck) => deck.top));
    assert.ok(tris.every((tri) => tri.v.every((point) => [...heights].some((top) => Math.abs(point.y - top) < 1e-6))), `${name} sits on the surveyed deck heights`);
    assert.ok(byName[name].receiveShadow);
  }
  // The flat-colour structure mesh keeps the skirts, piles and fittings but no longer any deck top.
  const flat = triangles(byName['Fisherman’s Wharf quays and pier decks']);
  const tops = new Set(decks.map((deck) => deck.top));
  assert.equal(flat.filter((tri) => tri.up > 0.99 && tri.area > 0.5 && [...tops].some((top) => Math.abs(tri.v[0].y - top) < 1e-3)).length, 0);
  const colours = byName['Fisherman’s Wharf quays and pier decks'].geometry.attributes.color.array;
  assert.ok(flat.length > 20000);
  assert.ok(colours.length === flat.length * 9);
});

test('deck top UVs are world metres: one unit is one tile, with no stretch or shear', () => {
  const scene = new T.Scene();
  addFishermansWharf(scene);
  for (const kind of ['concrete', 'timber']) {
    const mesh = scene.children.find((child) => child.name === TOPS[kind]);
    const colour = mesh.geometry.attributes.color.array;
    assert.ok(colour.every((value) => Number.isFinite(value) && value > 0.3 && value < 2.2));
    let worst = 0;
    for (const tri of triangles(mesh)) {
      for (let i = 0; i < 3; i++) {
        const world = tri.v[i].distanceTo(tri.v[(i + 1) % 3]), mapped = tri.t[i].distanceTo(tri.t[(i + 1) % 3]) * DECK_TILE_M[kind];
        assert.ok(Number.isFinite(mapped));
        worst = Math.max(worst, Math.abs(world - mapped) / Math.max(world, 1));
      }
    }
    assert.ok(worst < 2e-3, `${kind} UV scale error ${worst}`);
  }
});

test('boards cross a timber deck and pour joints cross a concrete deck', () => {
  // A 30 m by 6 m pier that runs 30 degrees off the x axis.
  const c = Math.cos(Math.PI / 6), s = Math.sin(Math.PI / 6);
  const ring = [[0, 0], [30 * c, 30 * s], [30 * c - 6 * s, 30 * s + 6 * c], [-6 * s, 6 * c]];
  const [ax, az] = deckAxis(ring);
  assert.ok(Math.abs(Math.abs(ax * c + az * s) - 1) < 1e-9);
  for (const kind of ['timber', 'concrete']) {
    const top = createDeckTop(kind);
    top.add(ring, [], 1.5, tintOf(DECK_FLAT[kind], kind));
    assert.equal(top.triangles, 2);
    const mesh = top.mesh('test pier'), uv = mesh.geometry.attributes.uv, colour = mesh.geometry.attributes.color.array;
    assert.ok(colour.every((value) => Math.abs(value - 1) < 1e-6), 'a deck of the reference colour is not tinted');
    const u = [], v = [];
    for (let i = 0; i < uv.count; i++) { u.push(uv.getX(i)); v.push(uv.getY(i)); }
    const span = (list) => (Math.max(...list) - Math.min(...list)) * DECK_TILE_M[kind];
    // timber: u runs along the pier, so the boards (texture v) cross it. concrete: v runs along the pier.
    assert.ok(Math.abs(span(kind === 'timber' ? u : v) - 30) < 1e-4);
    assert.ok(Math.abs(span(kind === 'timber' ? v : u) - 6) < 1e-4);
  }
  assert.equal(createDeckTop('timber').mesh('empty'), null);
  assert.throws(() => createDeckTop('grass'));
});

test('a deck material starts as the flat stand-in and declares its kind', () => {
  for (const kind of ['timber', 'concrete', 'boardwalk']) {
    const material = deckMaterial(kind);
    assert.equal(material.name, 'deck-surface:' + kind);
    assert.equal(material.metalness, 0);
    assert.equal(material.map, null);
    assert.equal('#' + material.color.getHexString(), DECK_MEAN[kind]);
    // Concrete has no direction: its far view blends in a second, larger sample ("-far").
    assert.ok(material.customProgramCacheKey().endsWith(kind === 'concrete' ? '|deck-surface-macro-far' : '|deck-surface-macro'));
    material.dispose();
  }
  // A textured deck averages its old flat colour: the stand-in of timber and concrete is DECK_FLAT.
  for (const kind of ['timber', 'concrete']) assert.equal(DECK_MEAN[kind], DECK_FLAT[kind]);
  assert.equal(deckMaterial('timber', {macro: false, vertexColors: false}).vertexColors, false);
  assert.throws(() => deckMaterial('grass'));
});

// A shader stand-in close to three's: the include markers the deck chunks hook into.
const SHADER = () => ({
  vertexShader: '#include <common>\nvoid main(){\n#include <begin_vertex>\n}',
  fragmentShader: '#include <common>\nvoid main(){\n#include <map_fragment>\n#include <color_fragment>\n#include <roughnessmap_fragment>\n#include <normal_fragment_maps>\n}',
});

test('useDeckMaps keeps the material, chains its shader hooks and only adds detail', () => {
  const material = new T.MeshStandardMaterial({name: 'harbor-dock', vertexColors: true, roughness: 0.86});
  let earlier = 0;
  material.onBeforeCompile = () => { earlier++; };
  material.customProgramCacheKey = () => 'earlier';
  assert.equal(useDeckMaps(material, 'concrete', {skipColor: [.167, .183, .202]}), material);
  assert.equal(material.name, 'harbor-dock');
  assert.equal(material.vertexColors, true);
  assert.equal(material.roughness, 0.86);
  // Under node no file loads: the material keeps its flat look.
  assert.equal(material.map, null);
  assert.equal(material.color.getHex(), 0xffffff);
  assert.equal(material.userData.deckSurface, 'concrete');
  const shader = SHADER();
  material.onBeforeCompile(shader);
  assert.equal(earlier, 1);
  assert.match(shader.vertexShader, /deckWorldXZ = \(modelMatrix/);
  assert.match(shader.fragmentShader, /deckSkip = all\(lessThan\(abs\(vColor\.rgb - vec3\(0\.1670, 0\.1830, 0\.2020\)\)/);
  assert.match(shader.fragmentShader, /roughnessFactor = deckSkip \? 0\.860/);
  assert.match(shader.fragmentShader, /if \(deckSkip\) normal = nonPerturbedNormal;/);
  for (const marker of ['color_fragment', 'roughnessmap_fragment', 'normal_fragment_maps'])
    assert.equal(shader.fragmentShader.split(`#include <${marker}>`).length, 2, marker);
  // Concrete: three's map chunk is written out with the far sample added (27 degrees, 2.7 times larger, half weight).
  assert.ok(!shader.fragmentShader.includes('#include <map_fragment>'));
  assert.match(shader.fragmentShader, /sampledDiffuseColor = mix\(sampledDiffuseColor, texture2D\(map, \(mat2\(0\.3297, 0\.1680, -0\.1680, 0\.3297\) \* vMapUv \+ vec2\(0\.37, 0\.61\)\)\), 0\.5 \* smoothstep\(12\.0, 30\.0, length\(vViewPosition\)\)\);/);
  assert.equal(shader.fragmentShader.split('diffuseColor *= sampledDiffuseColor;').length, 2);
  assert.match(shader.fragmentShader, /float wide = deckNoise\(/);
  assert.ok(material.customProgramCacheKey().startsWith('earlier|deck-surface-macro-skip'));
  assert.ok(material.customProgramCacheKey().endsWith('-far'));
  // Timber has a direction: it keeps three's own map chunk.
  const boards = SHADER();
  useDeckMaps(new T.MeshStandardMaterial(), 'timber').onBeforeCompile(boards);
  assert.equal(boards.fragmentShader.split('#include <map_fragment>').length, 2);
  assert.throws(() => useDeckMaps(new T.MeshStandardMaterial(), 'grass'));
  // Relative detail: once loaded, colour = gain / mean, so the map's mean multiplies out to the vertex colour.
  for (const kind of ['timber', 'concrete']) assert.ok(DECK_MEAN_LINEAR[kind].every((v) => v > 0.1 && v < 0.5));
});

test('deckUVs maps tops along their own run and walls with vertical joints, in tile units', () => {
  const tile = DECK_TILE_M.concrete;
  const ring = [[0, 0], [20, 0], [20, 3], [0, 3]];
  const geometry = createDockGeometry([{top: 0.42, corners: ring}], [], [], 0);
  const tops = geometry.userData.deckTops;
  assert.equal(tops.length, 1);
  deckUVs(geometry, 'concrete', tops.map(({start, end, ring}) => ({start, end, origin: ring[0], axis: deckAxis(ring)})));
  const p = geometry.attributes.position, n = geometry.attributes.normal, uv = geometry.attributes.uv;
  assert.equal(uv.count, p.count);
  const top = [], walls = [];
  for (let i = 0; i < p.count; i++) (n.getY(i) > 0.7 ? top : walls).push(i);
  assert.equal(top.length, 4);
  const span = (list, get) => (Math.max(...list.map(get)) - Math.min(...list.map(get))) * tile;
  // Concrete: v runs along the 20 m walkway (pour joints cross it), u across its 3 m.
  assert.ok(Math.abs(span(top, (i) => uv.getY(i)) - 20) < 1e-4);
  assert.ok(Math.abs(span(top, (i) => uv.getX(i)) - 3) < 1e-4);
  // Walls: u follows height, v follows the wall, never stretched.
  for (const i of walls) assert.ok(Math.abs(uv.getX(i) * tile - p.getY(i)) < 1e-5);
  // Without ranges a top is projected from above in world metres.
  const flat = deckUVs(createDockGeometry([{top: 0.42, corners: ring}], [], [], 0), 'timber');
  const k = top[0];
  assert.ok(Math.abs(flat.attributes.uv.getX(k) * DECK_TILE_M.timber - flat.attributes.position.getX(k)) < 1e-5);
  assert.ok(Math.abs(flat.attributes.uv.getY(k) * DECK_TILE_M.timber - flat.attributes.position.getZ(k)) < 1e-5);
  assert.throws(() => deckUVs(geometry, 'grass'));
});

test('worldAxis maps a merged mesh from world x/z in the shader, across or along the run', () => {
  const shader = SHADER();
  const timber = useDeckMaps(new T.MeshStandardMaterial({name: 'marina:deck', vertexColors: true}), 'timber', {worldAxis: [0.98, 0.2]});
  timber.onBeforeCompile(shader);
  assert.match(shader.vertexShader, /deckP = \(modelMatrix \* vec4\(transformed, 1\.0\)\)\.xz \/ 4\.500000/);
  assert.match(shader.vertexShader, /deckUv = vec2\(deckAlong, deckAcross\)/);
  for (const v of ['vMapUv', 'vNormalMapUv', 'vAoMapUv', 'vRoughnessMapUv']) assert.ok(shader.vertexShader.includes(v + ' = deckUv;'), v);
  assert.ok(timber.customProgramCacheKey().includes('-world-timber-0.980000_0.200000'));
  const concrete = SHADER();
  useDeckMaps(new T.MeshStandardMaterial(), 'concrete', {worldAxis: [1, 0]}).onBeforeCompile(concrete);
  assert.match(concrete.vertexShader, /deckUv = vec2\(deckAcross, deckAlong\)/);
  assert.match(concrete.vertexShader, /\/ 4\.000000/);
});

test('useDeckDetail keeps a surface\'s own colour map and lays a set under it from world x/z', () => {
  const plan = new T.Texture();
  const material = new T.MeshStandardMaterial({name: 'hyde-pier-asphalt', color: '#938e82', roughness: 0.94, map: plan});
  assert.equal(useDeckDetail(material, 'asphalt', {worldAxis: [0.7, 0.714], strength: 1.3}), material);
  // Under node no file loads: same map, colour, roughness and no normal map.
  assert.equal(material.map, plan);
  assert.equal(material.color.getHexString(), '938e82');
  assert.equal(material.roughness, 0.94);
  assert.equal(material.normalMap, null);
  assert.equal(material.userData.deckSurface, 'asphalt');
  assert.equal(material.userData.deckDetail.deckDetailOn.value, 0);
  const shader = SHADER();
  shader.uniforms = {};
  material.onBeforeCompile(shader);
  assert.equal(shader.uniforms.deckDetailMap, material.userData.deckDetail.deckDetailMap);
  assert.match(shader.fragmentShader, /uniform sampler2D deckDetailMap;/);
  assert.match(shader.fragmentShader, /deckDp = deckWorldXZ \/ 4\.040000/);
  assert.match(shader.fragmentShader, /mix\(vec3\(1\.0\), deckD, deckDetailOn\)/);
  // The plan map keeps three's own chunk; the asphalt detail gets the far sample.
  assert.equal(shader.fragmentShader.split('#include <map_fragment>').length, 2);
  assert.match(shader.fragmentShader, /deckD = mix\(deckD, texture2D\(deckDetailMap, \(mat2\(0\.3297/);
  // The plan map keeps its own uv; the set's normal and ORM maps follow world x/z.
  assert.ok(!shader.vertexShader.includes('vMapUv = deckUv;'));
  for (const v of ['vNormalMapUv', 'vAoMapUv', 'vRoughnessMapUv']) assert.ok(shader.vertexShader.includes(v + ' = deckUv;'), v);
  assert.ok(material.customProgramCacheKey().includes('-keepmap-detail-asphalt'));
  assert.ok(DECK_MEAN_LINEAR.asphalt.every((v) => v > 0.1 && v < 0.5));
  assert.equal(DECK_TILE_M.asphalt, 4.04);
  assert.throws(() => useDeckDetail(new T.MeshStandardMaterial(), 'grass'));
});
