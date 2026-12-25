// Street furniture kit: an instanced layer for the textured street props in public/models/street/
// (benches, litter bins, bike racks, news racks, cabinets, planters, bus shelters, tree grates).
// One InstancedMesh per GLB mesh and LOD; instances move between LOD0 (near), LOD1 (mid) and
// hidden (far) four times a second. Each model loads only when the camera first comes within
// LOAD_M of one of its instances: the light LOD1 first, which also stands in close by until LOD0 is in.
// Variation: some kinds ship a second look (<kind>_b.glb); every instance gets a seeded shade and
// a slight warm or cool cast; symmetric props turn; the single news rack takes a body colour.
// Placement: hand-placed SITES, sites from other modules (south-waterfront benches) and a pattern along
// the guided route's curb runs inside ROUTE_ZONES (placements.mjs: clear of run ends, so clear of
// junction stubs, and clear of every marked crossing landing from street-markings.json `junctions`). With waterfront/street-furniture-layer.js adopted too, pass
// { leave: LAYER_KINDS } and give that layer footprints() as obstacles: see CHANGE.md "Two layers".
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CITY_ASSET_ROOT } from '../asset-root.mjs';
import { usedAt } from '../load-time/used-at.mjs';
import { decodeJunction } from '../../src/render/street-markings.ts';
import { SITES, ROUTE_ZONES, placementsFromCurbs, crossingLandings, modelFor, seedOf, TURN, HALF_LEN } from './placements.mjs';
import { KNOCKABLE_KINDS } from '../knockables/knocks.mjs';
import { knockedMatrix } from '../knockables/pose.js';

const LOD0_M = 32, LOD1_M = 230, LOAD_M = 320;
const NEAR_FOR = { 'bus-shelter': 48, 'tree-grate': 22 };
const FAR_FOR = { 'tree-grate': 70 };        // a flat prop 8 mm above the paving fights the depth buffer beyond this
const CARD_FADE_M = [22, 30];                // the contact-shadow card fades out before the LOD switch
const CARD_LIFT_M = 0.006, CARD_FIT_M = 0.012;
/** Body colours for the tintable news rack (its paint faces are pale enamel; the colour multiplies it). */
const RACK_PAINT = ['#ffffff', '#3d6fbd', '#c2392f', '#e6b021', '#3f9658', '#30343a'].map((c) => new T.Color(c));
/** Collision circles per kind in the model's own frame (x, z, r): enough for walkers and the cab. */
const BLOCK = {
  'bench-promenade': [[-0.8, 0, 0.42], [0, 0, 0.42], [0.8, 0, 0.42]],
  'bench-city': [[-0.55, 0, 0.4], [0.55, 0, 0.4]],
  'litter-bin': [[0, 0, 0.34]],
  'bike-rack-u': [[-0.35, 0, 0.06], [0, 0, 0.06], [0.35, 0, 0.06]],
  'bike-rack-ring': [[0, 0, 0.22]],
  'news-rack': [[0, 0, 0.3]],
  'news-rack-row': [[-0.75, 0, 0.27], [-0.25, 0, 0.27], [0.25, 0, 0.27], [0.75, 0, 0.27]],
  'planter-concrete': [[0, 0, 0.61]],
  'utility-cabinet': [[-0.25, 0, 0.3], [0.25, 0, 0.3]],
  'signal-cabinet': [[0, 0, 0.5]],
  'tree-grate': [],
  // posts on the back line (z +0.70) and the open front corners (z -0.45), plus the bench legs
  'bus-shelter': [[-2, 0.7, 0.12], [0, 0.7, 0.12], [2, 0.7, 0.12], [2, -0.45, 0.12], [-2, -0.45, 0.12], [-0.95, 0.42, 0.2], [0.95, 0.42, 0.2]],
};

export function createStreetFurniture(scene, { ground, surface = null, segments = null, zones = ROUTE_ZONES, sites = [], shadows = true, leave = [], junctions = [], knocks = null } = {}) {
  const group = new T.Group();
  group.name = 'street-furniture-kit';
  scene.add(group);
  // Height of the thing a site stands on: given, the grass (drawn ground + 0.05, as the run club),
  // or the walking surface (route strips, streamed side-street strips, waterfront decks), else the drawn ground.
  // Streamed strips can be missing when the layer starts, so heights resolve on first approach.
  const surfaceY = (p, final) => {
    if (p.y != null) return p.y;
    if (p.ground === 'grass') return ground(p.x, p.z) + 0.05;
    const top = surface ? surface(p.x, p.z) : null;
    return top != null ? top : final ? ground(p.x, p.z) : null;
  };
  /** Height of the drawn surface near a site, or null when it is not known there. */
  const drawnY = (p, x, z) => (p.ground === 'grass' ? ground(x, z) + 0.05 : surface ? surface(x, z) ?? null : null);
  // Marked crossings near the zones (raw street-markings.json junction records; 60 m margin).
  const nearZone = (r) => (zones ?? []).some(([x0, z0, x1, z1]) => r?.x >= x0 - 60 && r.x <= x1 + 60 && r.z >= z0 - 60 && r.z <= z1 + 60);
  const crossings = crossingLandings((junctions ?? []).filter(nearZone).map(decodeJunction));
  const fromRoute = zones && zones.length ? placementsFromCurbs(segments, { zones, leave, crossings }) : [];
  const placed = [...SITES, ...sites, ...fromRoute].map((p) => {
    const seed = seedOf(p);
    // symmetric props turn (a half turn, or any angle for round ones) so a row never repeats exactly
    const turn = p.id && !String(p.id).startsWith('route:') ? 0 : TURN[p.kind] === 'any' ? seed * Math.PI * 2 : TURN[p.kind] === 'half' && seed > 0.5 ? Math.PI : 0;
    return { ...p, heading: p.heading + turn, seed, model: modelFor(p.kind, seed) };
  });
  // Litter bins, benches, bike racks and news racks are knockables (knockables/knocks.mjs): the car
  // knocks them over; walkers still walk round them while they stand.
  const knockKey = (p) => 'kit:' + (p.id ?? Math.round(p.x * 10) + ',' + Math.round(p.z * 10)) + ':' + p.kind;
  for (const p of placed) if (KNOCKABLE_KINDS.includes(p.kind)) p.knock = knockKey(p);
  knocks?.add({
    near(point, reach) {
      const out = [];
      for (const it of placed) {
        if (!it.knock || Math.abs(it.x - point.x) > reach + 1.5 || Math.abs(it.z - point.z) > reach + 1.5) continue;
        out.push({ key: it.knock, kind: it.kind, x: it.x, z: it.z, y: it.y ?? surfaceY(it, true), yaw: -it.heading });
      }
      return out;
    },
  });
  const byModel = new Map();
  for (const p of placed) {
    if (!byModel.has(p.model)) byModel.set(p.model, []);
    byModel.get(p.model).push(p);
  }
  const loader = new GLTFLoader();
  const kinds = new Map();         // model -> { kind, state, lods: [[InstancedMesh...], [...]], items, card }
  const matrix = new T.Matrix4(), q = new T.Quaternion(), up = new T.Vector3(0, 1, 0), one = new T.Vector3(1, 1, 1), pos = new T.Vector3();
  const frac = (v) => v - Math.floor(v);
  for (const [model, items] of byModel) {
    for (const it of items) {
      // a per-instance shade (value +-6 %) and a slight warm or cool cast (about +-3 degrees of hue)
      const v = 0.94 + 0.12 * frac(it.seed * 7.31), w = (frac(it.seed * 13.7) - 0.5) * 0.06;
      it.tint = new T.Color(v * (1 + w), v, v * (1 - w));
      it.paint = RACK_PAINT[Math.floor(frac(it.seed * 3.17) * RACK_PAINT.length)].clone().multiplyScalar(v);
    }
    kinds.set(model, { kind: items[0].kind, state: 'idle', lods: [[], []], items, card: null });
  }

  function instance(gltf, count, lod, entry) {
    const out = [];
    gltf.scene.updateMatrixWorld(true);
    const flush = !!gltf.scene.children[0]?.userData.flush;
    gltf.scene.traverse((o) => {
      if (!o.isMesh) return;
      const mesh = new T.InstancedMesh(o.geometry, o.material, count);
      mesh.name = `${gltf.scene.children[0]?.name ?? 'prop'}:${o.name}:lod${lod}`;
      mesh.userData.local = o.matrixWorld.clone();
      const contact = o.name === 'contact' || !!o.userData.contactShadow;
      const glass = !!o.userData.glass || (o.material.transparent && !contact);
      mesh.castShadow = shadows && lod === 0 && !contact && !glass && !flush;
      mesh.receiveShadow = !contact;
      mesh.frustumCulled = false;
      mesh.userData.contact = contact;
      mesh.userData.tint = !contact && !glass && !String(o.material.name).startsWith('light_');
      mesh.userData.paint = mesh.userData.tint && /_paint$/.test(String(o.material.name));
      if (mesh.userData.tint) mesh.setColorAt(0, new T.Color(1, 1, 1));
      if (contact) {
        // The card is a soft dark decal on the ground: it never writes depth, wins the depth test
        // against the surface it lies on, and fades with distance so it is gone before LOD1.
        mesh.renderOrder = -1;
        const m = o.material;
        m.depthWrite = false;
        m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -4;
        m.envMapIntensity = 0;
        m.onBeforeCompile = (shader) => {
          shader.fragmentShader = shader.fragmentShader.replace('#include <dithering_fragment>',
            `#include <dithering_fragment>\n\tgl_FragColor.a *= 1.0 - smoothstep(${CARD_FADE_M[0].toFixed(1)}, ${CARD_FADE_M[1].toFixed(1)}, length(vViewPosition));`);
        };
        o.geometry.computeBoundingBox();
        const b = o.geometry.boundingBox.clone().applyMatrix4(mesh.userData.local);
        entry.card = { x0: b.min.x, x1: b.max.x, z0: b.min.z, z1: b.max.z };
      } else if (flush) {
        for (const m of [].concat(o.material)) { m.polygonOffset = true; m.polygonOffsetFactor = -1; m.polygonOffsetUnits = -2; }
      }
      mesh.count = 0;
      mesh.visible = false;
      for (const m of [].concat(o.material)) {
        for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap']) if (m[k]) m[k].anisotropy = 8;
      }
      group.add(mesh);
      out.push(mesh);
    });
    return out;
  }

  async function load(model, entry) {
    entry.state = 'loading';
    const file = `models/street/${model}`, at = entry.items.map((it) => [it.x, it.z]), n = entry.items.length;
    usedAt([file + '_lod1.glb'], at, { reach: FAR_FOR[entry.kind] ?? LOD1_M });
    usedAt([file + '.glb'], at, { reach: NEAR_FOR[entry.kind] ?? LOD0_M, light: true });
    const light = loader.loadAsync(CITY_ASSET_ROOT + file + '_lod1.glb'), full = loader.loadAsync(CITY_ASSET_ROOT + file + '.glb');
    full.catch(() => {}); // (told below)
    try {
      const g1 = await light;
      entry.lods = [instance(g1, n, 0, entry), instance(g1, n, 1, entry)];
      entry.state = 'ready';
      entry.dirty = true;
    } catch (err) {
      entry.state = 'failed';
      console.warn('street furniture kit:', model, err);
      return;
    }
    try {
      const lod0 = instance(await full, n, 0, entry);
      for (const mesh of entry.lods[0]) { mesh.removeFromParent(); mesh.dispose(); }
      entry.lods[0] = lod0;
      entry.dirty = true;
    } catch (err) { console.warn('street furniture kit: the light model stays close by', model, err); }
  }

  // Lay the contact card on the drawn surface: sample it under the card's corners and centre, fit a
  // plane, shear the card onto it. Where the surface is unknown or not flat (a curb edge, a deck
  // seam) the card would cut through it as a hard-edged patch, so that instance gets no card.
  const shear = new T.Matrix4(), hidden = new T.Matrix4().makeScale(0, 0, 0);
  function fitCard(it, r) {
    const c = Math.cos(-it.heading), s = Math.sin(-it.heading);
    const xc = (r.x0 + r.x1) / 2, zc = (r.z0 + r.z1) / 2;
    const pts = [[r.x0, r.z0], [r.x1, r.z0], [r.x0, r.z1], [r.x1, r.z1], [xc, zc]];
    const h = [];
    for (const [lx, lz] of pts) {
      const y = drawnY(it, it.x + lx * c + lz * s, it.z - lx * s + lz * c);
      if (y == null) return null;
      h.push(y - it.y);
    }
    const a = (h[1] + h[3] - h[0] - h[2]) / (2 * (r.x1 - r.x0)), b = (h[2] + h[3] - h[0] - h[1]) / (2 * (r.z1 - r.z0));
    const mean = (h[0] + h[1] + h[2] + h[3]) / 4;
    for (let i = 0; i < 5; i++) if (Math.abs(h[i] - (mean + a * (pts[i][0] - xc) + b * (pts[i][1] - zc))) > CARD_FIT_M) return null;
    shear.set(1, 0, 0, 0, a, 1, b, mean - a * xc - b * zc + CARD_LIFT_M, 0, 0, 1, 0, 0, 0, 0, 1);
    return new T.Matrix4().multiplyMatrices(it.matrix, shear);
  }

  const world = new T.Matrix4(), knockPose = new T.Matrix4();
  let clock = 0, last = -1;
  function place(camera) {
    for (const [model, entry] of kinds) {
      if (entry.state === 'idle') {
        if (entry.items.some((it) => Math.hypot(it.x - camera.x, it.z - camera.z) < LOAD_M)) load(model, entry);
        continue;
      }
      if (entry.state !== 'ready') continue;
      const near = NEAR_FOR[entry.kind] ?? LOD0_M, far = FAR_FOR[entry.kind] ?? LOD1_M;
      const n = [0, 0];
      for (const it of entry.items) {
        const d = Math.hypot(it.x - camera.x, it.z - camera.z);
        const lod = d < near ? 0 : d < far ? 1 : -1;
        if (lod < 0) continue;
        if (!it.matrix) {
          const y = surfaceY(it, d < 90);
          if (y == null) continue;
          it.y = y;
          it.matrix = matrix.compose(pos.set(it.x, y, it.z), q.setFromAxisAngle(up, -it.heading), one).clone();
        }
        if (lod === 0 && it.card === undefined && entry.card) it.card = fitCard(it, entry.card);
        const knocked = it.knock ? knocks?.pose(it.knock) : null;
        const pose = knocked ? knockedMatrix(knocked, knockPose) : it.matrix;
        for (const mesh of entry.lods[lod]) {
          const base = mesh.userData.contact ? (knocked ? null : it.card ?? null) : pose;
          mesh.setMatrixAt(n[lod], base ? world.multiplyMatrices(base, mesh.userData.local) : hidden);
          if (mesh.userData.tint) mesh.setColorAt(n[lod], mesh.userData.paint ? it.paint : it.tint);
        }
        n[lod]++;
      }
      for (const lod of [0, 1]) for (const mesh of entry.lods[lod]) {
        mesh.count = n[lod];
        mesh.visible = n[lod] > 0;
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
    }
  }

  // Where the kit stands, as circles another placer keeps clear of (x, z, reach in metres).
  const footprints = placed.map((p) => ({ x: p.x, z: p.z, reach: (HALF_LEN[p.kind] ?? 0.5) + 0.3, kind: p.kind }));

  return {
    group,
    placements: placed,
    footprints: () => footprints,
    update(dt, camera) {
      clock += dt;
      // (a knocked object in flight is drawn every frame)
      const anyDirty = [...kinds.values()].some((e) => e.dirty) || Boolean(knocks?.moving());
      if (!anyDirty && clock - last < 0.25) return;
      last = clock;
      for (const e of kinds.values()) e.dirty = false;
      place(camera);
    },
    nearby(point) {
      const out = [];
      for (const it of placed) {
        if (Math.hypot(it.x - point.x, it.z - point.z) > 28) continue;
        if (it.knock && knocks?.knocked(it.knock)) continue;
        const c = Math.cos(-it.heading), s = Math.sin(-it.heading);
        for (const [lx, lz, r] of BLOCK[it.kind] ?? [[0, 0, 0.4]]) {
          out.push({ x: it.x + lx * c + lz * s, z: it.z - lx * s + lz * c, r, prop: it.kind, ...(it.knock && knocks ? { knock: it.knock } : {}) });
        }
      }
      return out;
    },
    info: () => ({
      placed: placed.length,
      crossings: crossings.length,
      cards: placed.filter((it) => it.card).length,
      kinds: Object.fromEntries([...kinds].map(([k, e]) => [k, { state: e.state, n: e.items.length }])),
    }),
  };
}
