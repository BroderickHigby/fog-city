// Bundle the drive core (visionos/core/drive-core.mjs and the game modules it imports) into one
// script for JavaScriptCore: visionos/FogCityVision/Resources/DriveCore.js defines
// globalThis.FogCityDriveCore. The bundle is committed; visionos/tests/bundle.spec-node.mjs fails
// while it differs from a fresh build, so the app always runs the game's current rules.
//
//   node visionos/tools/build-core.mjs           write the bundle
//   node visionos/tools/build-core.mjs --check   exit 1 if the committed bundle is stale
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const root = fileURLToPath(new URL('../../', import.meta.url));
export const BUNDLE_FILE = new URL('../FogCityVision/Resources/DriveCore.js', import.meta.url);
/** The modules that import the real three.js into the bundle (the near bodies: core/near-bodies.mjs), and what of it they may import. */
export const REAL_THREE = Object.freeze([
  'visionos/core/near-bodies.mjs', 'src/render/crowd-humans.ts', 'src/render/player-body.ts', 'src/render/crowd-activities.ts',
  'src/render/human-feet.ts', 'src/render/renderer-warmup.ts', 'waterfront/promenade/glances.mjs',
  'node_modules/three/examples/jsm/utils/SkeletonUtils.js',
  // (the fare's boarding: the game's own rig, IK and keyed poses on the bodies the game seats)
  'visionos/core/boarding.mjs', 'waterfront/boarding/index.js', 'waterfront/boarding/pose.mjs',
  // (and the move through the open taxi's own door: door-move.mjs's keys sampled into driver-door's frame of hips, feet and hands)
  'waterfront/driver-door/frame.mjs',
  // (the tyres' marks: the game's own view of them and of the soil they lift, core/tyre-marks.mjs)
  'waterfront/tire-trails.js', 'waterfront/contact-effects/soil-view.js',
  // (and the core's reading of the soil view's meshes: their material's side against three's DoubleSide)
  'visionos/core/tyre-marks.mjs',
  // (the park's figures: figures.js lookFor's colours, three's Color from the hex in sRGB to linear)
  'waterfront/park-life/figures.js',
  // (and the pass culling figures.js imports for its CulledSet: its module-level Box3 and Vector3s)
  'src/render/pass-cull.ts',
  // (and their props: props.js's own placing, by three's Matrix4, Quaternion and Euler, and headphones.js's)
  'visionos/core/park-life.mjs', 'waterfront/park-life/props.js', 'waterfront/park-life/headphones.js',
  // (Marina Green's kites: createKites' turn by three's Euler, its tails by applyEuler, its colours by Color)
  'visionos/core/kites.mjs',
  // (the Marina trail's kites: view.js createKites turns each by three's Euler)
  'visionos/core/trail-life.mjs',
  // (a cyclist thrown off: bikes.js poses the body to the fall on the game's own tumble-body.js and skateboard/body.js, by three's
  // scene graph, Quaternion and Vector3, on each bike's skeleton of three's bones)
  'visionos/core/trail-falls.mjs', 'waterfront/promenade/tumble-body.js', 'waterfront/skateboard/body.js',
  // (the Ferry Plaza market's stalls the knocks take apart: ferry-stalls.js makes its colours and the fruit's shell with three at
  // its module's load, though stallSource and ferryStallContacts, all the drive asks of it, are plain sums)
  'waterfront/promenade/ferry-stalls.js',
  // (the bike-share stations' bikes: core/bike-share.mjs places each by three's scene graph, as bike-share-layer.js's root, the
  // model's nodes and localToWorld place them)
  'visionos/core/bike-share.mjs',
  // (the getaway's hunters: missions/chase/cars.js turns each borrowed car and its light bar by three's Quaternion and Euler)
  'waterfront/missions/chase/cars.js',
]);
const ASSET_URL = /new URL\(\s*(['"])([^'"`]+)\1\s*,\s*import\.meta\.url\s*\)/g;
export const REAL_THREE_NAMES = Object.freeze(['three', 'three/addons/utils/SkeletonUtils.js']);

export async function bundleCore() {
  const result = await build({
    root,
    configFile: false,
    logLevel: 'silent',
    publicDir: false,
    // (no three.js in JavaScriptCore, visionos/core/no-three.mjs, but for the near bodies' choices:
    // the game's CrowdHumans and PlayerBodies, which keep their clips' times and weights in three's
    // AnimationMixer and their bodies in its scene graph, get the real three.js: REAL_THREE)
    plugins: [{
      name: 'drive-core-three',
      enforce: 'pre',
      async resolveId(source, importer, options) {
        // (the render modules' model loader is never called here: core/no-gltf-loader.mjs)
        if (/(^|\/)gltf-loader\.ts$/.test(source) && importer && /[\\/]src[\\/]render[\\/]/.test(importer))
          return fileURLToPath(new URL('../core/no-gltf-loader.mjs', import.meta.url));
        // (of the missions' table only the getaway runs on the drive: the others' files, which import() would put in the
        // bundle, stand as core/no-mission.mjs)
        if (importer && importer.replace(/\\/g, '/').endsWith('waterfront/missions/table.mjs') && /\/mission\.js$/.test(source) && source !== '../getaway/mission.js')
          return fileURLToPath(new URL('../core/no-mission.mjs', import.meta.url));
        if (!/^three(\/.*)?$/.test(source)) return null;
        if (importer && REAL_THREE.some((file) => importer.replace(/\\/g, '/').endsWith(file)) && REAL_THREE_NAMES.includes(source))
          return this.resolve(source, importer, { ...options, skipSelf: true });
        return fileURLToPath(new URL('../core/no-three.mjs', import.meta.url));
      },
      // (a game module's own asset addresses, new URL('./x.webp', import.meta.url), are not the drive's: JavaScriptCore
      // has no URL, and vite would inline each picture into the bundle (alamo-square/park.js's four, 1.1 MB). Each
      // stands as an object with the asset's name for its href, so an address nothing reads is left out)
      transform(code, id) {
        if (!/[\\/](waterfront|src)[\\/]/.test(id) || !code.includes('import.meta.url')) return null;
        const out = code.replace(ASSET_URL, (_, quote, name) => `({ href: ${JSON.stringify(`asset:${name}`)} })`);
        return out === code ? null : { code: out, map: null };
      },
    }],
    build: {
      write: false,
      minify: false,
      sourcemap: false,
      target: 'es2022',
      reportCompressedSize: false,
      // (the render modules' other three.js names are never used by the drive: they resolve to undefined)
      // (and the render modules' own module-level setup is not the drive's: it is left out)
      rollupOptions: { shimMissingExports: true, treeshake: { moduleSideEffects: (id) => !/[\\/]src[\\/](render|audio)[\\/]|no-three/.test(id) } },
      lib: {
        entry: fileURLToPath(new URL('../core/bundle-entry.mjs', import.meta.url)),
        name: 'FogCityDriveCore',
        formats: ['iife'],
        fileName: () => 'DriveCore.js',
      },
    },
  });
  const outputs = (Array.isArray(result) ? result : [result]).flatMap((r) => r.output);
  const chunk = outputs.find((o) => o.type === 'chunk');
  if (!chunk) throw Error('no bundle output');
  const header = '// Generated by visionos/tools/build-core.mjs from visionos/core/ and the web game\'s modules. Do not edit.\n'
    // JavaScriptCore has no URLSearchParams: car-sound.mjs reads ?engine= at load (no address here, so the taxi's default engine).
    + 'if (typeof globalThis.URLSearchParams === "undefined") globalThis.URLSearchParams = class { get() { return null; } };\n';
  return header + chunk.code.replace(/\/\/# sourceMappingURL=.*\n?$/, '');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const code = await bundleCore();
  if (process.argv.includes('--check')) {
    const committed = existsSync(BUNDLE_FILE) ? readFileSync(BUNDLE_FILE, 'utf8') : '';
    if (committed !== code) { console.error('DriveCore.js is stale. Run node visionos/tools/build-core.mjs'); process.exit(1); }
    console.log('bundle up to date');
  } else {
    writeFileSync(BUNDLE_FILE, code);
    console.log('wrote', fileURLToPath(BUNDLE_FILE), (code.length / 1024).toFixed(0), 'KB');
  }
}
