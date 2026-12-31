// Which graphics programs a start draws, and with which state of the chip. Injected by program-list.mjs before the page's own code.
//
// On a Mac the graphics process makes one more version of a program for each layout of a shape's numbers, each blending, color
// mask, kind of picture and kind of shape that it is drawn with. So a program of the list is only ready when it was drawn once
// with the same state:
//   { kind: 0 points, 1 lines, 4 triangles; blend: null or [source, target, source alpha, target alpha, how, how alpha]; mask: 0 to 15;
//     cover: alpha to coverage; into: { at: { place: [format, samples] }, colors: [drawn or not] };
//     shape: [[name, column, size, type, normalized, whole numbers, stride, offset, step]] }
// At the lowest picture level the game draws straight to the screen (window.__programsToScreen): such a program is noted as if it drew
// into a picture of the same kind, for the page's early draws must not touch the screen. At the others only the last step draws there.
// Nothing is drawn on this computer: it has no graphics chip, and only what is asked for counts.
(() => {
  const P = WebGL2RenderingContext.prototype, DONE = 0x91b1, BESIDE = 'KHR_parallel_shader_compile';
  const wrap = (name, make) => { const native = P[name]; P[name] = make(native); };
  // (the game's own pace needs a browser that makes programs beside the page, as those on a Mac do)
  wrap('getSupportedExtensions', (native) => function () { return [...native.call(this), BESIDE]; });
  wrap('getExtension', (native) => function (name) { return name === BESIDE ? { COMPLETION_STATUS_KHR: DONE } : many(this, native.call(this, name)); });
  wrap('getProgramParameter', (native) => function (program, what) { return what === DONE ? true : native.call(this, program, what); });

  const texts = new WeakMap(), kinds = new WeakMap(), programs = new WeakMap(), formats = new WeakMap(), chips = new WeakMap(), seen = [];
  const chipOf = (gl) => chips.get(gl) ?? chips.set(gl, { program: null, blend: false, blends: [1, 0, 1, 0], how: [0x8006, 0x8006], mask: 15, cover: false, bound: {}, box: null }).get(gl);
  window.__programsSeen = () => seen.map(({ keys, active, ...p }) => p);
  wrap('createShader', (native) => function (kind) { const shader = native.call(this, kind); if (shader) kinds.set(shader, kind); return shader; });
  wrap('shaderSource', (native) => function (shader, text) { texts.set(shader, text); return native.call(this, shader, text); });
  wrap('attachShader', (native) => function (program, shader) {
    const p = programs.get(program) ?? programs.set(program, { vertex: '', pixel: '', first: null, at: null, asideAt: null, states: [], keys: new Set() }).get(program);
    p[kinds.get(shader) === this.VERTEX_SHADER ? 'vertex' : 'pixel'] = texts.get(shader) ?? '';
    return native.call(this, program, shader);
  });
  wrap('bindAttribLocation', (native) => function (program, place, name) { const p = programs.get(program); if (p && place === 0) p.first = name; return native.call(this, program, place, name); });
  wrap('linkProgram', (native) => function (program) { const p = programs.get(program); if (p && !seen.includes(p)) seen.push(p); return native.call(this, program); });
  wrap('useProgram', (native) => function (program) { chipOf(this).program = program; return native.call(this, program); });

  // the chip's state that belongs to a program's version
  const flags = { 0x0be2: 'blend', 0x809e: 'cover' };
  wrap('enable', (native) => function (what) { if (flags[what]) chipOf(this)[flags[what]] = true; return native.call(this, what); });
  wrap('disable', (native) => function (what) { if (flags[what]) chipOf(this)[flags[what]] = false; return native.call(this, what); });
  wrap('blendFunc', (native) => function (a, b) { chipOf(this).blends = [a, b, a, b]; return native.call(this, a, b); });
  wrap('blendFuncSeparate', (native) => function (...a) { chipOf(this).blends = a; return native.apply(this, a); });
  wrap('blendEquation', (native) => function (a) { chipOf(this).how = [a, a]; return native.call(this, a); });
  wrap('blendEquationSeparate', (native) => function (...a) { chipOf(this).how = a; return native.apply(this, a); });
  wrap('colorMask', (native) => function (...a) { chipOf(this).mask = a.reduce((sum, on, i) => sum + (on ? 1 << i : 0), 0); return native.apply(this, a); });

  // the format of each picture that something is drawn into
  const CUBE = 0x8513, side = (target) => (target >= 0x8515 && target <= 0x851a ? CUBE : target);
  wrap('bindTexture', (native) => function (target, texture) { chipOf(this).bound[target] = texture; return native.call(this, target, texture); });
  wrap('bindRenderbuffer', (native) => function (target, box) { chipOf(this).box = box; return native.call(this, target, box); });
  const keep = (thing, format, samples) => { if (thing) formats.set(thing, [format, samples]); };
  wrap('renderbufferStorage', (native) => function (target, format, w, h) { keep(chipOf(this).box, format, 0); return native.call(this, target, format, w, h); });
  wrap('renderbufferStorageMultisample', (native) => function (target, samples, format, w, h) { keep(chipOf(this).box, format, samples); return native.call(this, target, samples, format, w, h); });
  for (const name of ['texStorage2D', 'texStorage3D']) wrap(name, (native) => function (target, levels, format, ...a) { keep(chipOf(this).bound[target], format, 0); return native.call(this, target, levels, format, ...a); });
  for (const name of ['texImage2D', 'texImage3D']) wrap(name, (native) => function (target, level, format, ...a) { if (level === 0) keep(chipOf(this).bound[side(target)], format, 0); return native.call(this, target, level, format, ...a); });

  const KIND = [0, 1, 1, 1, 4, 4, 4];
  /** The page's own canvas, as three.js asks for it at Low: four bytes for the color, and depth. */
  const SCREEN = { at: { 0x8ce0: [0x8058, 0], 0x8d00: [0x81a6, 0] }, colors: [true, false, false, false] };
  function into(gl) {
    const at = {};
    for (const place of [0x8ce0, 0x8ce1, 0x8ce2, 0x8ce3, 0x8d00, 0x8d20]) {
      if (!gl.getFramebufferAttachmentParameter(gl.FRAMEBUFFER, place, gl.FRAMEBUFFER_ATTACHMENT_OBJECT_TYPE)) continue;
      at[place] = formats.get(gl.getFramebufferAttachmentParameter(gl.FRAMEBUFFER, place, gl.FRAMEBUFFER_ATTACHMENT_OBJECT_NAME)) ?? null;
    }
    return { at, colors: [0x8825, 0x8826, 0x8827, 0x8828].map((buffer) => gl.getParameter(buffer) !== gl.NONE) };
  }
  function shapeOf(gl, program, active) {
    const rows = [];
    for (const [name, columns] of active) for (let c = 0; c < columns; c++) {
      const i = gl.getAttribLocation(program, name) + c, is = (what) => gl.getVertexAttrib(i, what);
      if (!is(gl.VERTEX_ATTRIB_ARRAY_ENABLED)) continue;
      const stride = is(gl.VERTEX_ATTRIB_ARRAY_STRIDE);
      rows.push([name, c, is(gl.VERTEX_ATTRIB_ARRAY_SIZE), is(gl.VERTEX_ATTRIB_ARRAY_TYPE), is(gl.VERTEX_ATTRIB_ARRAY_NORMALIZED), is(gl.VERTEX_ATTRIB_ARRAY_INTEGER), stride,
        gl.getVertexAttribOffset(i, gl.VERTEX_ATTRIB_ARRAY_POINTER) % (stride || 4), is(gl.VERTEX_ATTRIB_ARRAY_DIVISOR)]);
    }
    return rows;
  }
  const ids = new WeakMap();
  let next = 1;
  const idOf = (thing) => (thing ? ids.get(thing) ?? ids.set(thing, next++).get(thing) : 0);
  function see(gl, mode) {
    const chip = chipOf(gl), p = programs.get(chip.program);
    if (!p) return;
    // (a thing that is made ready out of the picture is drawn too: air-perf/look-around.js, shader-gate.js)
    p[globalThis.__fcAirPhase?.aside ? 'asideAt' : 'at'] ??= performance.now();
    const target = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING), blend = chip.blend ? [...chip.blends, ...chip.how] : null;
    const key = [idOf(gl.getParameter(gl.VERTEX_ARRAY_BINDING)), idOf(target), KIND[mode], blend, chip.mask, chip.cover].join('|');
    if (p.keys.has(key)) return;
    p.keys.add(key);
    if (!target && !window.__programsToScreen) return;
    p.active ??= Array.from({ length: gl.getProgramParameter(chip.program, gl.ACTIVE_ATTRIBUTES) }, (_, i) => gl.getActiveAttrib(chip.program, i)).filter((a) => !a.name.startsWith('gl_'))
      .flatMap((a) => Array.from({ length: a.size }, (_, n) => [a.size > 1 ? a.name.replace(/\[0\]$/, `[${n}]`) : a.name, { 0x8b5a: 2, 0x8b5b: 3, 0x8b5c: 4 }[a.type] ?? 1]));
    p.states.push({ kind: KIND[mode], blend, mask: chip.mask, cover: chip.cover, into: target ? into(gl) : SCREEN, shape: shapeOf(gl, chip.program, p.active) });
  }
  for (const name of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'drawRangeElements']) P[name] = function (mode) { see(this, mode); };
  function many(gl, extension) {
    if (extension && typeof extension.multiDrawArraysWEBGL === 'function') for (const name of ['multiDrawArraysWEBGL', 'multiDrawElementsWEBGL', 'multiDrawArraysInstancedWEBGL', 'multiDrawElementsInstancedWEBGL']) extension[name] = (mode) => see(gl, mode);
    return extension;
  }
  // (and so nobody needs what is in the pictures and shapes: half of the memory that a play takes)
  for (const name of ['texSubImage2D', 'texSubImage3D', 'compressedTexSubImage2D', 'compressedTexSubImage3D', 'compressedTexImage2D', 'compressedTexImage3D', 'generateMipmap', 'bufferSubData']) P[name] = function () {};
  wrap('bufferData', (native) => function (target, data, usage) { return native.call(this, target, typeof data === 'number' ? data : 4, usage); });
  // (nothing is drawn, so every object counts as visible for the question which ones stand behind others: race/grid-cost.js)
  const hides = new WeakSet();
  wrap('beginQuery', (native) => function (target, query) { if (target === 0x8c2f || target === 0x8d6a) hides.add(query); return native.call(this, target, query); });
  wrap('getQueryParameter', (native) => function (query, what) { return what === 0x8866 && hides.has(query) ? 1 : native.call(this, query, what); });
})();
