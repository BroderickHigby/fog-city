// The picture of the small phone game: renderer, light, sky, water and the surface materials of the full game.
// The looks come from the full game's own modules (atmosphere.js, city/surface.js), so both show the same city.
import * as T from 'three';
import { evenLight } from './looks/even-light.mjs';
import { loadReflection } from './looks/reflection.mjs';
import { createPhoneSky } from './looks/sky.js';
import { createCityMaterials } from '../city/surface.js';
import { installFirstVertex } from '../air-perf/first-vertex.js';
import { readShadowLess } from './shadow-read.js';
import { fcUniforms } from '../../src/render/materials.ts';
import { loadSurfaceTextures } from '../../src/render/surface-textures.ts';
import { loadFacadeTextures } from '../../src/render/facade-textures.ts';
import { loadWindowAtlas } from '../../src/render/window-atlas.ts';
import { looseAssets } from '../../src/io/assets.ts';
import { CITY_ASSET_ROOT } from '../asset-root.mjs';
import reflectionUrl from './looks/reflection.webp?url';

const SHADOW = Object.freeze({ px: 2048, half: 46, ahead: 24 });

/** At most this many pixels are drawn: an iPad's whole screen (5.6 million) needs 200 MB for smooth edges alone. A new device
 *  begins with fewer, two for each point of the screen, and grows from there when it holds 60 frames a second (governor.mjs). */
const PIXELS = 3.2e6, FIRST = 2.4e6;
/** A phone held upright shows at least as much to the sides as an iPad held upright (its picture is .75 times as wide as high). */
const UPRIGHT = 1.34;

export function createScene(canvas, { ratio = 3, pixels = PIXELS, antialias = true, shadows = true, plainShadows = false } = {}) {
  if (!plainShadows) readShadowLess();
  const renderer = new T.WebGLRenderer({ canvas, antialias, alpha: false, stencil: false, powerPreference: 'high-performance' });
  installFirstVertex(renderer);
  renderer.toneMapping = T.ACESFilmicToneMapping; renderer.toneMappingExposure = 1;
  renderer.shadowMap.enabled = shadows; renderer.shadowMap.type = T.PCFShadowMap;
  renderer.info.autoReset = false;
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(56, 1, .15, 14000);
  let budget = pixels;
  function size() {
    const width = canvas.clientWidth || innerWidth, height = canvas.clientHeight || innerHeight;
    if (!width || !height) return;
    camera.aspect = width / height; camera.zoom = Math.min(1, camera.aspect * UPRIGHT); camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, ratio, Math.sqrt(budget / (width * height)))); renderer.setSize(width, height, false);
  }
  size();
  const view = {
    renderer, scene, camera, size,
    /** Called when the window has another size. */
    onResize: null,
    /** The most pixels it would draw in this window. */
    get most() { return Math.min(pixels, (canvas.clientWidth || innerWidth) * (canvas.clientHeight || innerHeight) * Math.min(devicePixelRatio || 1, ratio) ** 2); },
    /** The pixels a new device begins with. */
    get first() { return Math.min(pixels, FIRST, (canvas.clientWidth || innerWidth) * (canvas.clientHeight || innerHeight) * Math.min(devicePixelRatio || 1, ratio, 2) ** 2); },
    /** The pixels drawn now, and how many from now on (governor.mjs). */
    get pixels() { return renderer.domElement.width * renderer.domElement.height; },
    set pixels(n) { budget = n; size(); },
  };
  new ResizeObserver(() => { size(); view.onResize?.(); }).observe(canvas);
  return view;
}

/** Sky, clouds, sun, far hills and the Bay. */
export async function createSky({ scene, renderer }, { shadows = true, land = true, plain = true } = {}) {
  const sky = plain ? await createPhoneSky(scene, { shadows }) : (await import('../atmosphere.js')).createAtmosphere(scene, renderer, { surveyedIsland: true, environment: false, shadows, landforms: land });
  sky.setWeather?.('clear', { instant: true });
  fcUniforms.fcWet.value = .06; fcUniforms.fcNight.value = .04;
  const sun = scene.getObjectByName('atmosphere-sun');
  if (shadows && sun) {
    const { px, half } = SHADOW, c = sun.shadow.camera;
    sun.shadow.mapSize.set(px, px);
    Object.assign(c, { left: -half, right: half, top: half, bottom: -half, near: 480, far: 1000 });
    c.updateProjectionMatrix();
    sun.shadow.bias = -.0002; sun.shadow.normalBias = .03; sun.shadow.intensity = .82;
    // three makes this picture with 4 bytes of color that nobody reads and 4 bytes of depth: 1 and 2 are enough (5 mm steps).
    const depthTexture = new T.DepthTexture(px, px, T.UnsignedShortType);
    Object.assign(depthTexture, { name: 'sun.shadowMap', compareFunction: T.LessEqualCompare, minFilter: T.LinearFilter, magFilter: T.LinearFilter });
    sun.shadow.map = new T.WebGLRenderTarget(px, px, { format: T.RedFormat, type: T.UnsignedByteType, depthTexture });
  }
  const right = new T.Vector3(), up = new T.Vector3(), at = new T.Vector3();
  return {
    sky,
    /** After sky.update(): the shadow lies around the car, and moves in whole shadow pixels (its edges do not swim). Gives what its camera sees. */
    aimShadow(car) {
      if (!shadows || !sun) return null;
      const d = sky.sunDirection;
      right.set(0, 1, 0).cross(d).normalize(); up.copy(d).cross(right).normalize();
      at.set(car.x + Math.sin(car.heading) * SHADOW.ahead, car.y, car.z - Math.cos(car.heading) * SHADOW.ahead);
      const texel = 2 * SHADOW.half / SHADOW.px, a = Math.round(at.dot(right) / texel) * texel - at.dot(right), b = Math.round(at.dot(up) / texel) * texel - at.dot(up);
      at.addScaledVector(right, a).addScaledVector(up, b);
      sun.target.position.copy(at); sun.position.copy(at).addScaledVector(d, 740);
      sun.updateMatrixWorld(); sun.target.updateMatrixWorld(); sun.shadow.updateMatrices(sun);
      return sun.shadow.getFrustum();
    },
  };
}

/** The street mirrored in car paint and glass (Poly Haven, CC0). */
export async function addReflection({ scene, renderer }, { strength = .34, even = true } = {}) {
  const hdr = await loadReflection(reflectionUrl), generator = new T.PMREMGenerator(renderer), target = generator.fromEquirectangular(hdr);
  if (even) evenLight(hdr);
  hdr.dispose(); generator.dispose();
  scene.environment = target.texture; scene.environmentIntensity = strength;
  return target;
}

/** What the light walls never read (looks/walls.js LEFT_OUT): rooms at night, and the older rooms. A gray square of 8 points stands in. */
const UNREAD = /\/(window-atlas-night-1k|room-test-(day|night))\.webp$/, SQUARE = 'UklGRh4AAABXRUJQVlA4TBEAAAAvB8ABAAdQwAIWsP+BiOh/AAA=';

/** The city's road, ground and wall materials with their pictures. pictures: 'high' or 'low'; lightWalls: looks/walls.js draws the walls. */
export async function loadSurfaces({ pictures = 'high', anisotropy = 8, scans = true, lightWalls = false } = {}) {
  const materials = createCityMaterials({ streetWear: true }), shared = materials.shared, assets = looseAssets(CITY_ASSET_ROOT);
  const bytes = async (path) => (lightWalls && UNREAD.test(path) ? Uint8Array.from(atob(SQUARE), (c) => c.charCodeAt(0)) : assets.bytes(path));
  const surfaces = scans ? loadSurfaceTextures(shared, bytes, { anisotropy, tier: pictures }) : null; // (six pictures of asphalt and concrete, only for the full city's road and ground)
  const facades = loadFacadeTextures(shared, bytes, { anisotropy, tier: 'low' }); // (no wall is nearer than 8 m: its finer pictures, 50 MB, were never seen)
  const windows = loadWindowAtlas(shared, bytes, { anisotropy, tier: 'low' });
  await Promise.all([surfaces?.ready, facades.ready, windows.ready]);
  return shared;
}
