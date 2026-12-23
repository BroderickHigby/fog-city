// The web game's Golden Gate Park trees made in Node as its page makes them: the groves' own module
// (waterfront/golden-gate-park/groves.js createGroves: its trees planted from trees.json and the
// park's infill, its models read from the vegetation GLBs and its eucalyptus made, its bucket() run
// from its update(eye)), on the trees the scenery pack holds near the drive's ways. What it draws
// at each level is read back off its instanced meshes, so the app's picks and places
// (near-trees.mjs pickGroveTrees and groveFillPlace, kit GrovePicker and Groves.fill) can be held
// to the game's own.
//
// Two things stand in for the page: the ground under each tree is the pack's (its foot as the page
// placed it, 0.15 m higher), and only the pack's trees are planted (the page clears the others off
// the city's streets, clearTreeSite, which needs the city's tiles). Its pictures are not loaded
// (three.js loads none in Node), and its clock is the caller's.
import { readFileSync } from 'node:fs';
import * as T from 'three';

const root = new URL('../../', import.meta.url);

/** The level a placed tree is drawn at, as the groves name their meshes: `Golden Gate Park tree <species>.<n> level <0|1|2>[ fill]`. */
export const GROVE_MESH = /^Golden Gate Park tree (\S+) level ([0-2])( fill)?$/;

/** The page's ways of loading, made inert or read from the checkout's public directory. */
function standIns(clock) {
  const saved = { fetch: globalThis.fetch, document: globalThis.document, performance: globalThis.performance };
  globalThis.fetch = async (url) => {
    const path = String(url).replace(/^.*?city-assets\//, '').replace(/^\//, '');
    const bytes = readFileSync(new URL('public/' + path, root));
    return { ok: true, status: 200, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) };
  };
  // (an image that never loads: the textures stay empty, which the picks do not look at)
  globalThis.document = { createElementNS: () => ({ style: {}, addEventListener() {}, removeEventListener() {}, setAttribute() {} }) };
  Object.defineProperty(globalThis, 'performance', { value: { now: () => clock.ms }, configurable: true, writable: true });
  return () => {
    globalThis.fetch = saved.fetch;
    if (saved.document === undefined) delete globalThis.document; else globalThis.document = saved.document;
    Object.defineProperty(globalThis, 'performance', { value: saved.performance, configurable: true, writable: true });
  };
}

/**
 * The game's groves on the pack's grove trees (scenery.json `nearTrees.groves.trees` rows: [id,
 * variant, x, y, z, yaw, leaves xyz, bark xyz, tint rgb]). Returns `update(eye, seconds)`, which runs
 * the groves' update with the page's clock at `seconds` (true when it bucketed again), `drawn()`,
 * what it draws at its near levels now ([{ row (the pack row's place in `rows`), level (0 the full
 * model, 1 the light one), matrix, fill (the fill's matrix, or null), tint }]), and `done()`, which
 * puts the page's stand-ins away.
 */
export async function gameGroves(rows) {
  const clock = { ms: 0 };
  const restore = standIns(clock);
  try {
    const { createGroves } = await import('../../waterfront/golden-gate-park/groves.js');
    // (the pack's trees by their place, to the centimetre: the ground under each, and which tree a placed one is)
    const cell = (x, z) => `${Math.round(x * 20)},${Math.round(z * 20)}`;
    const byPlace = new Map();
    rows.forEach((r, i) => byPlace.set(cell(r[2], r[4]), i));
    const find = (x, z) => {
      const cx = Math.round(x * 20), cz = Math.round(z * 20);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
        const k = byPlace.get(`${cx + i},${cz + j}`);
        if (k !== undefined && Math.hypot(rows[k][2] - x, rows[k][4] - z) < 0.02) return k;
      }
      return -1;
    };
    const ground = (x, z) => { const k = find(x, z); return k < 0 ? 0 : rows[k][3] + 0.15; };
    // (a holder that is no scene: the groves cull nothing by the page's passes)
    let group = null;
    const holder = { add: (o) => { group = o; } };
    const groves = createGroves(holder, ground, (x, z) => find(x, z) >= 0);
    // (the models load at the first update near the park; the groves bucket again once they have)
    const first = rows[0] ? new T.Vector3(rows[0][2], rows[0][3] + 2, rows[0][4]) : new T.Vector3(-7770, 2, 2900);
    groves.update(first);
    for (let i = 0; i < 2000 && !groves.info().loaded; i++) await new Promise((r) => setTimeout(r, 5));
    if (!groves.info().loaded) throw new Error('the groves did not load their models');
    const versions = () => group.children.map((m) => (m.isInstancedMesh ? m.instanceMatrix.version : 0)).join(',');
    return {
      groves,
      update(eye, seconds) {
        clock.ms = seconds * 1000;
        // (it buckets when the eye has gone 8 m or a second has passed: told by its meshes, each written again when it does)
        const mark = versions();
        groves.update(new T.Vector3(eye[0], eye[1], eye[2]));
        return versions() !== mark;
      },
      drawn() {
        const out = new Map(), m = new T.Matrix4(), c = new T.Color();
        for (const mesh of group.children) {
          const name = GROVE_MESH.exec(mesh.name);
          if (!mesh.isInstancedMesh || !name || name[2] === '2') continue;
          const level = Number(name[2]), fill = !!name[3];
          // (bark and leaves stand alike: the leaves are the ones tinted)
          const leaves = !fill && mesh.instanceColor;
          for (let i = 0; i < mesh.count; i++) {
            mesh.getMatrixAt(i, m);
            const e = m.elements;
            if (fill) {
              // (a fill stands on its tree's spot, lower)
              const k = find(e[12], e[14]);
              if (k < 0) throw new Error(`a fill at ${e[12]}, ${e[14]} under no tree of the pack`);
              const entry = out.get(k) ?? { row: k, level, matrix: null, fill: null, tint: null };
              entry.fill = [...e];
              out.set(k, entry);
              continue;
            }
            const k = find(e[12], e[14]);
            if (k < 0) throw new Error(`a tree at ${e[12]}, ${e[14]} the pack does not hold`);
            const entry = out.get(k) ?? { row: k, level, matrix: null, fill: null, tint: null };
            entry.level = level;
            entry.matrix = [...e];
            if (leaves) { mesh.getColorAt(i, c); entry.tint = [c.r, c.g, c.b]; }
            out.set(k, entry);
          }
        }
        return [...out.values()].sort((a, b) => a.row - b.row);
      },
      done: restore,
    };
  } catch (error) {
    restore();
    throw error;
  }
}
