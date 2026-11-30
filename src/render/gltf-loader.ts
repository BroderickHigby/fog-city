// The one GLTFLoader set-up for every glb the game and the waterfront app load.
//   EXT_meshopt_compression     the WebAssembly decoder three.js ships (the pipeline's tiles use it),
//                               decoding on MESHOPT_WORKERS web workers in a browser (off the main thread)
//   KHR_mesh_quantization       read natively by GLTFLoader
//   KHR_texture_basisu (KTX2)   one shared KTX2Loader; it transcodes once setGltfRenderer() has run
//   KHR_draco_mesh_compression  one shared DRACOLoader
// The KTX2 and Draco decoders fetch their files only when a glb needs them, so a glb without those
// extensions loads exactly as it did with a plain GLTFLoader. Every loader must come from here,
// or a compressed glb fails to load.

import { LoadingManager } from "three";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { KTX2Loader } from "three/addons/loaders/KTX2Loader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

// The decoder files of the installed three.js (examples/jsm/libs). Vite serves each one in place
// in dev and emits it as a build asset; in Node each is only a string, so modules that import
// this file still run under node --test. Keep every path a literal: Vite reads them statically.
// They are the files three's own loaders default to, so a build emits each one once.
const BASIS_JS = new URL("../../node_modules/three/examples/jsm/libs/basis/basis_transcoder.js", import.meta.url).href;
const BASIS_WASM = new URL("../../node_modules/three/examples/jsm/libs/basis/basis_transcoder.wasm", import.meta.url).href;
const DRACO_JS = new URL("../../node_modules/three/examples/jsm/libs/draco/draco_wasm_wrapper.js", import.meta.url).href;
const DRACO_WASM = new URL("../../node_modules/three/examples/jsm/libs/draco/draco_decoder.wasm", import.meta.url).href;

// KTX2Loader asks for "<path>basis_transcoder.js|.wasm". A build gives each file its own hashed
// name, so the transcoder path is a label and the loader's manager maps the two names to their URLs.
const BASIS_PATH = "three-basis/";
const BASIS_FILES: Record<string, string> = {
  [`${BASIS_PATH}basis_transcoder.js`]: BASIS_JS,
  [`${BASIS_PATH}basis_transcoder.wasm`]: BASIS_WASM,
};

export type GltfRenderer = Parameters<KTX2Loader["detectSupport"]>[0];

/** Meshopt decode workers. GLTFLoader decodes through them when they exist (decodeGltfBufferAsync). */
const MESHOPT_WORKERS = 2;
let meshoptWorkers = false;

/** Start the meshopt decode workers once, in a browser only (Node has no Worker; decode stays inline there). */
function startMeshoptWorkers(): void {
  if (meshoptWorkers) return;
  meshoptWorkers = true;
  if (typeof Worker !== "function" || typeof window === "undefined") return;
  try {
    MeshoptDecoder.useWorkers(MESHOPT_WORKERS);
  } catch (err) {
    console.warn(`[fog-city] meshopt workers unavailable, decoding inline: ${err instanceof Error ? err.message : String(err)}`);
  }
}

let ktx2: KTX2Loader | null = null;
let draco: DRACOLoader | null = null;
let renderer: GltfRenderer | null = null;

function sharedDecoders(): { ktx2: KTX2Loader; draco: DRACOLoader } {
  if (!ktx2 || !draco) {
    startMeshoptWorkers();
    const manager = new LoadingManager();
    manager.setURLModifier((url) => BASIS_FILES[url] ?? url);
    ktx2 = new KTX2Loader(manager).setTranscoderPath(BASIS_PATH);
    draco = new DRACOLoader().setDecoderPath({ js: DRACO_JS, wasm: DRACO_WASM });
  }
  return { ktx2, draco };
}

/** Tells the shared KTX2 decoder which compressed formats the GPU takes. Call once, after the renderer exists. */
export function setGltfRenderer(next: GltfRenderer): void {
  if (renderer === next) return;
  renderer = next;
  sharedDecoders().ktx2.detectSupport(next);
}

/**
 * A new GLTFLoader (its own path and plugins) on the shared decoders. Pass the renderer when you
 * have it; it does the same as setGltfRenderer().
 */
export function createGltfLoader(withRenderer?: GltfRenderer): GLTFLoader {
  if (withRenderer) setGltfRenderer(withRenderer);
  const { ktx2: k, draco: d } = sharedDecoders();
  return new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).setKTX2Loader(k).setDRACOLoader(d);
}

/** The loader for the pipeline's tiles (public/tiles/<world>/*.glb). Same set-up as createGltfLoader(). */
export function createTileLoader(): GLTFLoader {
  return createGltfLoader();
}
