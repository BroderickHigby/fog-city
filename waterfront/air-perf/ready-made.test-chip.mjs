// A graphics chip for the tests of the programs that are made ahead of time (ready-made.spec-node.mjs, ../load-time/early-programs.spec-node.mjs).
import assert from 'node:assert/strict';

const SAMPLER = 0x8b5e, SHADOW = 0x8b62;
export const DONE = 0x91b1;
/** A chip that keeps its state, says what it was asked, and links and draws when the test says so. */
export function chip() {
  let next = 0, busy = false;
  const thing = (kind) => ({ kind, id: ++next }), names = {}, log = [], linked = new Set(), refused = new Set(), signs = new Set(), problems = [];
  const state = { program: null, layout: null, array: null, draws: null, reads: null, box: null, unit: 0x84c0, mask: [true, true, true, true], blends: [1, 0, 1, 0], how: [1, 1], on: new Set(['SCISSOR_TEST']), textures: {} };
  const said = {
    CURRENT_PROGRAM: () => state.program, VERTEX_ARRAY_BINDING: () => state.layout, ARRAY_BUFFER_BINDING: () => state.array, DRAW_FRAMEBUFFER_BINDING: () => state.draws, READ_FRAMEBUFFER_BINDING: () => state.reads,
    RENDERBUFFER_BINDING: () => state.box, ACTIVE_TEXTURE: () => state.unit, TEXTURE_BINDING_2D: () => state.textures[`${state.unit} TEXTURE_2D`] ?? null,
    ...Object.fromEntries(['TEXTURE_IMAGE_UNITS', 'VERTEX_TEXTURE_IMAGE_UNITS', 'COMBINED_TEXTURE_IMAGE_UNITS', 'TEXTURE_SIZE', 'CUBE_MAP_TEXTURE_SIZE', 'VERTEX_ATTRIBS', 'VERTEX_UNIFORM_VECTORS', 'VARYING_VECTORS', 'FRAGMENT_UNIFORM_VECTORS', 'SAMPLES', 'UNIFORM_BUFFER_BINDINGS'].map((name) => ['MAX_' + name, () => 16])),
  }; // (what the browser knows by itself)
  // (what it asks the graphics process for, each time)
  const told = { VERSION: 'WebGL 2.0', SAMPLES: 4, SCISSOR_BOX: [0, 0, 300, 150], VIEWPORT: [0, 0, 300, 150], MAX_TEXTURE_MAX_ANISOTROPY_EXT: 16, UNMASKED_RENDERER_WEBGL: 'a chip' }, extensions = new Map();
  // (a question to the graphics process waits for the draws before it: the page would stand still)
  const question = (what) => { if (busy) problems.push(`${what} asked while the last draws are made`); };
  // (each program has these three, and the switches of a joined text)
  const uniforms = (p) => [{ name: 'map', type: SAMPLER, size: 1 }, { name: 'color', type: 0x8b51, size: 1 }, { name: 'shade[0]', type: SHADOW, size: 2 }, ...new Set(p.shaders[1].text.match(/fcOn\d+/g))].map((u) => u.name ? u : { name: u, type: 0x8b56, size: 1 });
  const own = {
    TEXTURE0: 0x84c0, COLOR_ATTACHMENT0: 0x8ce0,
    createProgram: () => ({ ...thing('program'), shaders: [], first: null }), createShader: (kind) => ({ ...thing('shader'), type: kind, text: null }),
    shaderSource: (s, text) => { s.text = text; }, compileShader() {}, attachShader: (p, s) => { p.shaders.push(s); }, detachShader: (p, s) => { assert.ok(p.shaders.includes(s)); p.shaders = p.shaders.filter((one) => one !== s); },
    bindAttribLocation: (p, place, name) => { p.first = name; }, linkProgram: (p) => { p.known = false; log.push(['link', p.shaders[1].text]); }, getProgramInfoLog: (p) => { question('a log'); return refused.has(p.shaders[1].text) ? 'Fragment shader is not compiled.' : ''; }, getShaderInfoLog: (s) => (refused.has(s.text) ? 'too many words' : ''),
    getProgramParameter(p, what) { if (what === DONE) return linked.has(p.shaders[1].text); if (what === 'DELETE_STATUS') return Boolean(p.gone); assert.ok(!p.gone, 'this program is gone'); if (!p.known) question('a program'); p.known = true; return what === 'LINK_STATUS' ? !refused.has(p.shaders[1].text) : what === 'ACTIVE_UNIFORMS' ? uniforms(p).length : 0; },
    getActiveUniform: (p, i) => uniforms(p)[i],
    getUniformLocation: (p, name) => name, useProgram: (p) => { assert.ok(!p?.gone, 'this program is gone'); state.program = p; }, uniform1iv: (place, units) => { state.program[place] = units; },
    activeTexture: (unit) => { state.unit = unit; }, createTexture: () => thing('texture'), bindTexture: (target, t) => { state.textures[`${state.unit} ${target}`] = t; }, texImage2D() {}, texImage3D() {}, texParameteri() {},
    createFramebuffer: () => ({ ...thing('frame'), at: {} }), bindFramebuffer(target, f) { if (target !== 'READ_FRAMEBUFFER') state.draws = f; if (target !== 'DRAW_FRAMEBUFFER') state.reads = f; },
    createRenderbuffer: () => thing('box'), bindRenderbuffer: (target, b) => { state.box = b; }, renderbufferStorageMultisample(target, samples, format) { state.box.is = [format, samples]; },
    framebufferRenderbuffer: (target, place, what, b) => { state.draws.at[place] = b.is; }, drawBuffers: (list) => { state.draws.colors = list; }, checkFramebufferStatus: () => { question('a picture'); const { 0x8d00: depth, 0x8d20: stencil } = state.draws.at; return depth && stencil && depth !== stencil ? 'FRAMEBUFFER_UNSUPPORTED' : 'FRAMEBUFFER_COMPLETE'; }, deleteFramebuffer() {},
    enable: (what) => { state.on.add(what); }, disable: (what) => { state.on.delete(what); }, isEnabled: (what) => state.on.has(what),
    blendFuncSeparate: (...a) => { state.blends = a; }, blendFunc: (a, b) => { state.blends = [a, b, a, b]; }, blendEquation: (a) => { state.how = [a, a]; }, blendEquationSeparate: (...a) => { state.how = a; }, colorMask: (...a) => { state.mask = a; },
    createVertexArray: () => ({ ...thing('layout'), rows: [] }), bindVertexArray: (l) => { state.layout = l; }, deleteVertexArray: (l) => { l.gone = true; },
    getAttribLocation: (p, name) => ({ position: 0, normal: 1 })[name] ?? -1, enableVertexAttribArray: (i) => { state.layout.rows.push(i); }, vertexAttribPointer() {}, vertexAttribIPointer() {}, vertexAttribDivisor() {},
    drawArraysInstanced(kind) {
      busy = true;
      log.push(['draw', state.program.shaders[1].text, { kind, at: state.draws.at, colors: state.draws.colors, blend: state.on.has('BLEND') ? [...state.blends, ...state.how] : null, mask: state.mask, cut: state.on.has('SCISSOR_TEST'), rows: state.layout.rows, reads: [state.program.map, state.program['shade[0]']] }]);
    },
    getParameter(what) { if (said[what]) return said[what](); question(what); return told[what] ?? assert.fail(`nobody knows ${what}`); },
    // (the first one who asks for a name has it switched on: from then on the browser knows it)
    getExtension(name) { if (!extensions.has(name)) { question(name); extensions.set(name, { MAX_TEXTURE_MAX_ANISOTROPY_EXT: 'MAX_TEXTURE_MAX_ANISOTROPY_EXT', UNMASKED_RENDERER_WEBGL: 'UNMASKED_RENDERER_WEBGL', getSupportedProfiles: () => [] }); } return extensions.get(name); },
    getShaderPrecisionFormat(shader, number) { question(number); return { precision: 23 }; },
    createBuffer: () => thing('numbers'), bindBuffer: (target, b) => { state.array = b; }, bufferData() {},
    fenceSync: () => thing('fence'), getSyncParameter: (f) => (signs.has(f.id) ? 'SIGNALED' : 'UNSIGNALED'), deleteSync() {}, flush() {}, isContextLost: () => false,
    deleteProgram: (p) => { p.gone = true; log.push(['delete', p.shaders[1].text]); }, deleteShader() {},
  };
  // (its functions belong to its kind, as in a browser: somebody may put one of its own in front, and take it away)
  const gl = new Proxy(Object.create(own), { get: (o, name) => (name in o ? o[name] : (names[name] ??= name)) });
  return { gl, log, state, problems, link: (...texts) => { for (const t of texts) linked.add(t); }, /** Texts that its compiler does not take. */ refuse: (...texts) => { for (const t of texts) refused.add(t); }, done() { busy = false; for (let i = 1; i <= next; i++) signs.add(i); }, rest() { busy = false; } };
}
export const state = (more = {}) => ({ kind: 4, blend: null, mask: 15, cover: false, into: { at: { 0x8ce0: ['RGBA16F', 4], 0x8d00: ['DEPTH24', 4] }, colors: [true, false] }, shape: [['position', 0, 3, 5126, false, false, 0, 0, 0], ['gone', 0, 3, 5126, false, false, 0, 0, 0], ['normal', 0, 3, 5120, true, false, 4, 0, 1]], ...more });
export const program = (pixel, states = [state()], first = 'position') => ({ vertex: 'v', pixel, first, states });
export const of = (log, what) => log.filter(([kind]) => kind === what).map(([, text]) => text);

/**
 * The same chip with a clock (ms): a graphics process that does one thing after the other, and linkers beside it, with the times of a Mac. Who asks it
 * something waits for all before. drawMs: a number, or one for each program in the order of their draws. askMs: so long waits the first question about
 * each program besides. A fence answers anew in the next task only.
 */
export function timedChip({ linkers = 8, linkMs = 110, sendMs = 0.5, drawMs = 34, againMs = 0.9, askMs = 0 } = {}) {
  const stage = chip(), workers = new Array(linkers).fill(0), drawn = new Set(), draws = [];
  let t = 0, free = 0, task = 0, waited = 0;
  const does = (ms) => { const from = Math.max(free, t); free = from + ms; return from; }, asks = () => { if (free > t) { waited += free - t; t = free; } };
  const own = {
    linkProgram(p) { stage.gl.linkProgram(p); const at = does(sendMs) + sendMs, w = workers.indexOf(Math.min(...workers)); p.linkedAt = workers[w] = Math.max(at, workers[w]) + linkMs; },
    getProgramParameter(p, what) { if (what === DONE) return p.linkedAt <= t; if (!p.known) { asks(); t += askMs; } return stage.gl.getProgramParameter(p, what); },
    checkFramebufferStatus() { asks(); return stage.gl.checkFramebufferStatus(); },
    drawArraysInstanced(...how) {
      const p = stage.state.program, ms = drawn.has(p) ? againMs : typeof drawMs === 'function' ? drawMs(drawn.size) : drawMs;
      stage.gl.drawArraysInstanced(...how); drawn.add(p); draws.push([does(ms), ms]);
    },
    fenceSync: () => ({ at: free }), getSyncParameter: (f) => (f.at <= task ? 'SIGNALED' : 'UNSIGNALED'),
  };
  return {
    gl: new Proxy(stage.gl, { get: (o, name) => own[name] ?? o[name] }), log: stage.log, draws, now: () => t,
    /** The game sends it something else: pictures. */
    send(ms) { does(ms); },
    /** The page does something else for so long: in the same task, or a new one begins then. */
    pass(ms) { t += ms; }, newTask(ms = 0) { t += ms; task = t; },
    get onItsWay() { return Math.max(0, free - t); }, get waited() { return waited; },
    /** The part of the time from the first draw to the last in which the process had one to do. */
    get busy() { const last = draws.at(-1); return draws.reduce((ms, d) => ms + d[1], 0) / (last[0] + last[1] - draws[0][0]); },
  };
}
