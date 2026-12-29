// What the start asks the graphics process is asked before the first program goes there (2026-12-29).
//
// On a first visit that process has seconds of work: the first draw of each program (ready-made.mjs). The answer to a question waits
// for all that is on its way there. While three.js made its renderer and the page built the street, it asked some 25 times, and stood
// still for 2 s in all at the Ferry Building. Nothing of it needs to be asked then:
//   - an extension is switched on by the graphics process when somebody asks for its name first. After that the browser knows it;
//   - what the chip can do, and the state of a canvas that nobody has drawn into: the browser asks for these anew each time, so the
//     page keeps the answers until the game has its renderer.

/** How one hears that a program is linked. */
const LINKED = 'KHR_parallel_shader_compile', FILTER = 'EXT_texture_filter_anisotropic', CHIP = 'WEBGL_debug_renderer_info';
/** What the texts of the list name, what three.js switches on for itself, the kinds of packed pictures (three's KTX2Loader), and the clock of the wet streets. */
const NAMES = [LINKED, FILTER, CHIP, 'WEBGL_multi_draw', 'EXT_color_buffer_float', 'WEBGL_clip_cull_distance', 'OES_texture_float_linear', 'EXT_color_buffer_half_float', 'WEBGL_multisampled_render_to_texture',
  'WEBGL_render_shared_exponent', 'WEBGL_compressed_texture_astc', 'WEBGL_compressed_texture_etc1', 'WEBGL_compressed_texture_etc', 'WEBGL_compressed_texture_s3tc', 'EXT_texture_compression_bptc',
  'WEBGL_compressed_texture_pvrtc', 'WEBKIT_WEBGL_compressed_texture_pvrtc', 'EXT_disjoint_timer_query_webgl2'];
/** The questions whose answers are kept. */
const KEPT = ['getParameter', 'getShaderPrecisionFormat'];

/** Before the first program goes out. False: this browser does not say when a program is linked. */
export function askFirst(gl) { return Boolean(NAMES.map((name) => gl.getExtension(name))[0]); }

/** In a canvas that nobody has drawn into: the answers that the game's renderer will ask for (main.js), kept until forgetAnswers(). */
export function keepAnswers(gl) {
  const kept = new Map(), keep = (how, ...what) => { if (!what.includes(undefined)) kept.set([how, ...what].join(), gl[how](...what)); };
  for (const what of [gl.VERSION, gl.SAMPLES, gl.SCISSOR_BOX, gl.VIEWPORT, gl.getExtension(FILTER)?.MAX_TEXTURE_MAX_ANISOTROPY_EXT, gl.getExtension(CHIP)?.UNMASKED_RENDERER_WEBGL]) keep('getParameter', what);
  for (const shader of [gl.VERTEX_SHADER, gl.FRAGMENT_SHADER]) for (const number of [gl.HIGH_FLOAT, gl.MEDIUM_FLOAT]) keep('getShaderPrecisionFormat', shader, number);
  for (const how of KEPT) { const asks = gl[how]; gl[how] = (...what) => kept.get([how, ...what].join()) ?? asks.apply(gl, what); }
}
/** The game has its renderer: the canvas answers for itself again. (the last one first: that leaves the browser's object as it was) */
export function forgetAnswers(gl) { for (const how of [...KEPT].reverse()) delete gl[how]; }
