// The web game's Marina Green kites as they stand, run in Node: waterfront/marina-boulevard/index.js
// built by vite for Node, with its own createKites and kiteGeometry handed out (the module keeps them
// to itself: the build's text gains an export line for them, nothing else changes). The drive's
// kites (visionos/core/kites.mjs) are held to its update piece for piece (tests/kites.spec-node.mjs),
// and the scene takes each kite's shape and the stakes from it (export-scene.mjs exportKites).
import { build } from 'vite';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../../', import.meta.url);
export const BOULEVARD_FILE = 'waterfront/marina-boulevard/index.js';
export const boulevardText = () => readFileSync(new URL(BOULEVARD_FILE, root), 'utf8');
/** Where the Node build is written (under node_modules, so that its `three` resolves to the repository's). */
const BUILT = new URL('node_modules/.cache/fog-city-vision/marina-boulevard.mjs', root);

let made = null;
/** The game's index.js module with its createKites and kiteGeometry, built once a process. */
export function gameBoulevardModule() {
  made ??= (async () => {
    const result = await build({
      root: fileURLToPath(root), configFile: false, logLevel: 'warn', publicDir: false,
      build: {
        ssr: fileURLToPath(new URL(BOULEVARD_FILE, root)), write: false, minify: false, target: 'node22',
        rollupOptions: { output: { format: 'es', codeSplitting: false } },
      },
      ssr: { noExternal: [] },
    });
    const chunk = (Array.isArray(result) ? result : [result]).flatMap((r) => r.output).find((o) => o.type === 'chunk');
    for (const name of ['createKites', 'kiteGeometry']) {
      if (!new RegExp(`\\bfunction ${name}\\(`).test(chunk.code)) throw new Error(`the build of ${BOULEVARD_FILE} has no function ${name}`);
    }
    mkdirSync(new URL('.', BUILT), { recursive: true });
    writeFileSync(BUILT, `${chunk.code}\nexport { createKites as gameCreateKites, kiteGeometry as gameKiteGeometry };\n`);
    return import(`${BUILT.href}?t=${Date.now()}`);
  })();
  return made;
}

/**
 * The game's kites made as createMarinaBoulevard makes them (`createKites(root, ground)`), with
 * update(t) (its own, the page's clock in seconds) and frame(): each kite mesh's place and turn
 * (its matrix), the lines' points and the tails' corners and their colours as the update left them.
 */
export async function gameKites(ground) {
  const T = await import('three');
  const { gameCreateKites, gameKiteGeometry } = await gameBoulevardModule();
  const scene = new T.Group();
  const kites = gameCreateKites(scene, ground);
  const top = kites.root;
  const named = (name) => top.children.find((c) => c.name === name);
  const meshes = top.children.filter((c) => /^kite (diamond|delta|box|sled) \d+$/.test(c.name));
  return {
    kites,
    meshes,
    geometry: gameKiteGeometry,
    stakes: () => named('kite stakes'),
    lineMaterial: () => named('kite lines').material,
    update: (t) => kites.update(t),
    frame() {
      return {
        kites: meshes.map((m) => { m.updateMatrix(); return { position: m.position.toArray(), matrix: [...m.matrix.elements] }; }),
        lines: [...named('kite lines').geometry.attributes.position.array],
        tails: [...named('kite tails').geometry.attributes.position.array],
        tailColours: [...named('kite tails').geometry.attributes.color.array],
      };
    },
  };
}
