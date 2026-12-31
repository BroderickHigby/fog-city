// Phones and tablets. iOS Safari stops a tab that uses too much memory, and GPU textures share that
// memory on iPhone and iPad. With no ?quality= flag and no saved menu choice, these devices start at Low
// (load-time/quality.js: no shadows, half-size large maps, light sky; HANDHELD_RATIO), draw the middle car
// meshes up close (family-models.js) and build the start queue's far districts only when the camera comes
// near, also on the menu (air-perf/start-queue.js, main.js), keep every picture small (HANDHELD_TEXTURE_PX and the
// sides below it) and let shapes go once the graphics chip holds them (air-perf/geometry-release.js).
// A Quality choice in the menu still wins.

/**
 * @param {{userAgent?: string, maxTouchPoints?: number}} nav navigator (or a test stand-in)
 * @param {{coarse?: boolean, shortSide?: number}} screenInfo coarse pointer, and the screen's short side in CSS px
 */
export function isHandheld(nav = {}, screenInfo = {}) {
  const ua = nav.userAgent ?? '';
  if (/iPhone|iPad|iPod|Android/i.test(ua)) return true;
  // iPadOS Safari reports a Mac user agent; only the touch points tell it apart.
  if (/Macintosh/.test(ua) && (nav.maxTouchPoints ?? 0) > 1) return true;
  return Boolean(screenInfo.coarse) && (screenInfo.shortSide ?? Infinity) < 600;
}

/** Whether the page runs on a phone or tablet (false in node). */
export function browserHandheld() {
  if (typeof window === 'undefined') return false;
  const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  const shortSide = globalThis.screen ? Math.min(screen.width, screen.height) : Infinity;
  return isHandheld(globalThis.navigator ?? {}, { coarse, shortSide });
}

/**
 * Pictures on a phone or tablet at Low. iPhone Safari stops a page near 2 GB (iPhone 17 Pro, iOS 26). Decoded pictures
 * count there, and so does the page's graphics memory: WebKit tells Metal which page each texture belongs to. At 1024 px
 * the settled city held 1.5 GB of textures. The canvas is up to some 1860 x 860 px (HANDHELD_RATIO), and a wall that
 * fills it repeats its picture a few times: 512 is enough. air-perf/texture-gate.js decodes the files at these sides; three scales down what comes another way (main.js).
 */
export const HANDHELD_TEXTURE_PX = 512;
/** Maps without colour (normals, roughness): load-time/data-maps.mjs names a model's. */
export const HANDHELD_DATA_PX = 256;
/** Pictures drawn from a canvas (signs, street names) keep their lettering. */
export const HANDHELD_CANVAS_PX = 1024;
/** Beyond this many metres a picture is a quarter of its size a side. */
export const HANDHELD_FAR_M = 120;
/** The side a walker's maps are read at (src/render/crowd-avatar-compact.ts). */
export const HANDHELD_CROWD_PX = 256;
/**
 * How finely a phone or tablet draws when nobody chose its quality. Its screen has three pixels for one CSS pixel: at 1,
 * edges were jagged and signs could not be read. No multisampling at Low, so the finer picture is also the smoother one.
 * HANDHELD_PIXELS holds a tablet, with up to four times a phone's area, to a phone's work. A player who picks Low gets 1.
 */
export const HANDHELD_RATIO = 2;
export const HANDHELD_PIXELS = 2_000_000;
/** Where the frame-rate watch goes first when frames are slow (half the pixels), before 1: air-perf/governor.js. */
export const HANDHELD_RATIO_SLOW = 1.4;
/** The canvas's pixels for one CSS pixel. most: HANDHELD_RATIO, or what the frame-rate watch has lowered it to. */
export function handheldRatio(width, height, deviceRatio, most = HANDHELD_RATIO) {
  return Math.min(deviceRatio, most, Math.max(1, Math.sqrt(HANDHELD_PIXELS / (width * height))));
}
/** ?texMax=<px> (256 to 4096) sets the longest side of a picture for measurements, with a phone's thrift; maps without colour keep half of it. (0 on a computer: every file as it is) */
export function handheldTexturePx(params = new URLSearchParams()) {
  const v = Number(params.get('texMax'));
  return v >= 256 && v <= 4096 ? v : HANDHELD_TEXTURE_PX;
}
export function handheldDataPx(params = new URLSearchParams()) {
  return Math.max(HANDHELD_DATA_PX, handheldTexturePx(params) / 2);
}
/** The side of a picture on a computer's small graphics chip, which shares its memory with the page (issues 909, 939). At Medium, and at a High that came by itself there
 * (load-time/quality.js: `raised`), a file that takes clearly more room than this squared is opened at that room. After the graphics stopped (`lighter`) it is the longest side. */
export const SMALL_CHIP_TEXTURE_PX = 1024;
/**
 * How large the texture gate opens a picture file: none over `capPx`, maps without colour none over `dataPx` (0: as the files are). byRoom: the room counts, not
 * the longest side (roomSize), and a file is such a map by its name (load-time/data-maps.mjs). wholeNumbers: what a shader reads as numbers (the distance to the shore) is whole.
 * thrifty (where a size is given, it is on unless this says no): a phone's way, which also keeps few pictures open and opens few at once.
 */
export function pictureSides(quality, params = new URLSearchParams()) {
  const asked = { capPx: handheldTexturePx(params), dataPx: handheldDataPx(params) }, px = SMALL_CHIP_TEXTURE_PX;
  if (quality.handheld) return asked;
  if (params.has('texMax')) return Number(params.get('texMax')) ? { ...asked, wholeNumbers: true } : { capPx: 0, dataPx: 0 };
  if (quality.lighter) return { capPx: px, dataPx: px / 2, wholeNumbers: true };
  return quality.level === 'medium' || quality.raised ? { capPx: px, dataPx: px / 2, byRoom: true, wholeNumbers: true, thrifty: false } : { capPx: 0, dataPx: 0 };
}
/**
 * Which pictures of the asphalt and concrete a phone or tablet at Low reads: none, until a real device shows that the
 * grain of the streets costs it no frames. ?streetGrain=1 reads the colour pictures alone (one read for each pixel).
 */
export function handheldStreetMaps(params = new URLSearchParams()) {
  return params.get('streetGrain') === '1' ? 'albedo' : 'none';
}
