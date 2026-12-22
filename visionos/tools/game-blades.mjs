// The web game's grass blade field run in Node on the captured tufts: waterfront/landscape/blades.js
// built by vite for Node, its createBladeField as it stands, with only where its chunks come from changed
// (turf.mjs's chunkTufts, which reads the rasters the page makes from its photographs, answers with the
// tufts capture-turf-tufts.mjs kept of that chunk; everything else of turf.mjs is the game's own). With
// the cab on the drive's streets the field keeps what the game's does in its page (the capture's
// reference, held in tests/turf.spec-node.mjs), and the scene's export and the app's reference take it
// from here.
import { build } from 'vite';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BLADES_FILE, TUFT_STRIDE } from './capture-turf-tufts.mjs';

const root = new URL('../../', import.meta.url);
const TURF = fileURLToPath(new URL('waterfront/landscape/turf.mjs', root));
const SHIM = '\0vision-turf-chunks';
const BUILT = new URL('node_modules/.cache/fog-city-vision/blades.mjs', root);

let made = null;
/** The game's blades.js with its chunks from the capture, built once a process. */
export function gameBladesModule() {
  made ??= (async () => {
    const result = await build({
      root: fileURLToPath(root), configFile: false, logLevel: 'warn', publicDir: false,
      plugins: [{
        name: 'vision-turf-chunks', enforce: 'pre',
        resolveId(id, importer) { return id === './turf.mjs' && importer?.endsWith('/landscape/blades.js') ? SHIM : null; },
        load(id) {
          if (id !== SHIM) return null;
          return `export * from ${JSON.stringify(TURF)};\n`
            + 'export function chunkTufts(raster, cx, cz) { return raster.chunk(cx, cz); }\n';
        },
      }],
      build: {
        ssr: fileURLToPath(new URL(BLADES_FILE, root)), write: false, minify: false, target: 'node22',
        rollupOptions: { output: { format: 'es', codeSplitting: false } },
      },
      ssr: { noExternal: [] },
    });
    const chunk = (Array.isArray(result) ? result : [result]).flatMap((r) => r.output).find((o) => o.type === 'chunk');
    for (const name of ['createBladeField', 'tuftGeometry']) {
      if (!new RegExp(`\\bfunction ${name}\\(`).test(chunk.code)) throw new Error(`the build of ${BLADES_FILE} has no function ${name}`);
    }
    if (!/raster\.chunk\(cx, cz\)/.test(chunk.code)) throw new Error(`the build of ${BLADES_FILE} does not take its chunks from the capture`);
    mkdirSync(new URL('.', BUILT), { recursive: true });
    writeFileSync(BUILT, `${chunk.code}\nexport { tuftGeometry as gameTuftGeometry };\n`);
    return import(`${BUILT.href}?t=${Date.now()}`);
  })();
  return made;
}

/**
 * The captured rasters (capture-turf-tufts.mjs decodeTufts) as the field's sites, in the page's order:
 * each with its id and bounds, and its kept tufts by chunk.
 */
export function capturedSites(rasters) {
  const empty = new Float32Array(0);
  return rasters.map((r) => {
    const chunks = new Map(r.chunks.map((c) => [c.cx + ',' + c.cz, c.tufts]));
    return { site: { id: r.id }, bounds: r.bounds, chunk: (cx, cz) => chunks.get(cx + ',' + cz) ?? empty };
  });
}

/**
 * The game's blade field on the captured tufts, at the game's look level: update(focus, seconds, eyeY)
 * as the game calls it, and frame(): the instances it keeps now (TUFT_STRIDE floats each, its order).
 */
export async function gameBladeField(rasters, quality = 'high') {
  const { createBladeField } = await gameBladesModule();
  const field = createBladeField({ add() {} }, { ground: () => 0, quality });
  for (const site of capturedSites(rasters)) field.addSite(site);
  const storage = field.mesh.geometry.getAttribute('tuftA').data.array;
  return {
    field,
    update: (focus, seconds, eyeY) => field.update(focus, seconds, eyeY),
    frame: () => storage.slice(0, field.mesh.geometry.instanceCount * TUFT_STRIDE),
  };
}
