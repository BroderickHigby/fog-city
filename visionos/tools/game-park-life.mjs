// The web game's park life as it stands, run in Node: waterfront/park-life/index.js built by vite
// for Node (its pictures and data imported as the page's bundler imports them), its figures written
// into its own instanced meshes and never drawn. The drive's own park life (visionos/core/park-life.mjs)
// is held to it part for part (tests/park-life.spec-node.mjs), and the Swift kit's drawing of the
// drive's parts to its matrices and colours (export-reference.mjs exportParkLifeReference).
//
// Its venues paint a few pictures on a canvas and load a few models and textures; in Node there is
// no page, so a canvas here draws nothing and an image never arrives (the figures need neither).
// Run alone, it never meets the near bodies' models either: everyone is drawn as a figure, as the
// drive draws them (no group comes within NEAR_M of the road).
import { build } from 'vite';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../../', import.meta.url);
export const PARK_LIFE_FILE = 'waterfront/park-life/index.js';
export const PARK_FIGURES_FILE = 'waterfront/park-life/figures.js';
export const parkLifeText = () => readFileSync(new URL(PARK_LIFE_FILE, root), 'utf8');
export const parkFiguresText = () => readFileSync(new URL(PARK_FIGURES_FILE, root), 'utf8');
/** Where the Node build is written (under node_modules, so that its `three` resolves to the repository's). */
const BUILT = new URL('node_modules/.cache/fog-city-vision/park-life.mjs', root);

/** The game's figures' instanced meshes by name (figures.js Figures `make`), and the shape each draws. */
export const PARK_FIGURE_MESHES = Object.freeze({
  'park-life heads': 'head', 'park-life hair short': 'hair0', 'park-life hair long': 'hair1', 'park-life hair bun': 'hair2',
  'park-life torsos': 'torso', 'park-life hips': 'hips', 'park-life skirts': 'skirt', 'park-life limbs': 'limb',
  'park-life balls': 'ball', 'park-life shoes': 'shoe', 'park-life skates': 'skate', 'park-life cones': 'cone',
});

let made = null;
/** The game's index.js module (its createParkLife(scene, ground) and the page's parkLife), built once a process. */
export function gameParkLifeModule() {
  made ??= (async () => {
    const result = await build({
      root: fileURLToPath(root), configFile: false, logLevel: 'warn', publicDir: false,
      build: {
        ssr: fileURLToPath(new URL(PARK_LIFE_FILE, root)), write: false, minify: false, target: 'node22',
        rollupOptions: { output: { format: 'es', codeSplitting: false } },
      },
      ssr: { noExternal: [] },
    });
    const chunk = (Array.isArray(result) ? result : [result]).flatMap((r) => r.output).find((o) => o.type === 'chunk');
    mkdirSync(new URL('.', BUILT), { recursive: true });
    writeFileSync(BUILT, chunk.code);
    // (a canvas that draws nothing, an image that never arrives)
    if (typeof globalThis.document === 'undefined') {
      const inert = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : inert), apply: () => inert, set: () => true });
      const element = () => ({ width: 1, height: 1, style: {}, getContext: () => inert, toDataURL: () => '', addEventListener() {}, removeEventListener() {}, setAttribute() {} });
      globalThis.document = { createElement: element, createElementNS: element };
    }
    return import(`${BUILT.href}?t=${Date.now()}`);
  })();
  return made;
}

/**
 * The game's park life made as main.js makes it (`createParkLife(scene, ground)` under a scene),
 * with `update(dt, camera, state)` and `figures()`: its figures' instanced meshes as the last update
 * left them, by shape (count, the float32 instance matrices and colours).
 */
export async function gameParkLife(ground) {
  const T = await import('three');
  const { createParkLife } = await gameParkLifeModule();
  const scene = new T.Group();
  const life = createParkLife(scene, ground);
  // (a camera that looks straight down: index.js viewOf gives it no one way it looks, so no sidewalk group
  // waits out of its picture, as on the headset, whose eye is all round)
  const camera = new T.PerspectiveCamera();
  camera.rotation.set(-Math.PI / 2, 0, 0);
  return {
    life,
    /**
     * index.js update for an eye ({ x, y, z }) and the player's car ({ x, z, speed }); `sidewalk(x, z)`
     * main.js's (the kerbs' stone top or null), which the sidewalk acts stand on.
     */
    update(dt, eye, car, sidewalk = null) {
      camera.position.set(eye.x, eye.y, eye.z);
      camera.updateMatrixWorld();
      return life.update(dt, camera, sidewalk ? { car, sidewalk } : { car });
    },
    figures() {
      const top = scene.children.find((c) => c.name === 'park life');
      const group = top?.children.find((c) => c.name === 'park-life figures');
      const out = {};
      for (const mesh of group?.children ?? []) {
        const key = PARK_FIGURE_MESHES[mesh.name];
        if (!key) throw new Error(`the game's park figures draw ${mesh.name} now`);
        out[key] = { count: mesh.visible === false ? 0 : mesh.count, matrices: mesh.instanceMatrix.array, colours: mesh.instanceColor.array, geometry: mesh.geometry };
      }
      return out;
    },
    /**
     * Its props' instanced meshes as the last update left them (props.js Props): by kind (PARK_PROPS
     * names: its kinds, 'bubble', 'board'), the count and the float32 instance matrices and colours;
     * and 'string': its kite strings' ends (count, the line buffer's positions).
     */
    props() {
      const top = scene.children.find((c) => c.name === 'park life');
      const group = top?.children.find((c) => c.name === 'park-life props');
      const out = {};
      for (const mesh of group?.children ?? []) {
        const visible = mesh.visible !== false;
        if (mesh.name === 'park-life kite strings') {
          const range = mesh.geometry.drawRange.count;
          out.string = { count: visible && Number.isFinite(range) ? range / 2 : 0, positions: mesh.geometry.getAttribute('position').array };
          continue;
        }
        const key = mesh.name === 'park-life bubbles' ? 'bubble' : mesh.name === 'park-life easel chart' ? 'board' : mesh.name.replace(/^park-life /, '');
        out[key] = { count: visible ? mesh.count : 0, matrices: mesh.instanceMatrix.array, colours: mesh.instanceColor?.array ?? null, geometry: mesh.geometry, material: mesh.material };
      }
      return out;
    },
  };
}

/**
 * The drive's parts (core/park-life.mjs info and packed) in the game's drawing order, by shape:
 * the groups by their distance from the eye (index.js `live`), each member's parts in order; each
 * part [X (3), Y (3), Z (3), P (3, world), r, g, b]. `core` the drive's park life.
 */
export function coreFigureParts(core, shapes, partSize) {
  const info = core.info(), packed = core.packed();
  const at = new Map();
  let o = 0;
  for (const g of info.groups) { at.set(g.id, { g, o }); for (const m of g.members) o += m.length * partSize; }
  const out = Object.fromEntries(shapes.map((k) => [k, []]));
  for (const live of core.groups.filter((g) => g.live).sort((a, b) => a.d - b.d)) {
    const e = at.get(live.id);
    if (!e) continue;
    let q = e.o;
    for (const member of e.g.members) for (const [shape, r, g, b] of member) {
      const v = packed.subarray(q, q + partSize);
      q += partSize;
      if (v.every((n) => n === 0)) continue;
      out[shapes[shape]].push([...v.subarray(0, 9), v[9] + e.g.origin[0], v[10] + e.g.origin[1], v[11] + e.g.origin[2], r, g, b]);
    }
  }
  return out;
}
