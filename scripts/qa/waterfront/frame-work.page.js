// Counts the work of a frame (issue 525). Injected by frame-work.mjs before the page's own code.
//
// It counts what the game asks of the graphics chip: draw calls, triangles, new shader programs and the memory of
// textures. The draw calls are counted and then left out, because a machine without a graphics chip needs seconds
// for each picture; everything else (streaming, culling, uploads, compiles) runs as it does for a player.
(() => {
  // (the built game leaves the names of the materials out of its programs: waterfront/load-time/three-thrift.mjs)
  globalThis.fcShaderNames = true;
  const P = WebGL2RenderingContext.prototype;
  const work = (window.__frameWork = { draws: 0, triangles: 0, programs: 0, textureBytes: 0, frames: [], late: [], on: false, scriptMs: 0 });
  const wrap = (name, make) => { const native = P[name]; if (native) P[name] = make(native); };

  const TRIANGLES = 4, STRIP = 5, FAN = 6;
  const count = (mode, n, copies) => {
    work.draws++;
    if (mode === TRIANGLES) work.triangles += (n / 3) * copies;
    else if (mode === STRIP || mode === FAN) work.triangles += Math.max(0, n - 2) * copies;
  };
  P.drawArrays = (mode, first, n) => count(mode, n, 1);
  P.drawElements = (mode, n) => count(mode, n, 1);
  P.drawRangeElements = (mode, start, end, n) => count(mode, n, 1);
  P.drawArraysInstanced = (mode, first, n, copies) => count(mode, n, copies);
  P.drawElementsInstanced = (mode, n, type, offset, copies) => count(mode, n, copies);

  // A race asks the chip which large objects stand behind others (race/grid-cost.js). Nothing is drawn here, so the honest
  // answer would be "all hidden"; every object counts as visible, which is the full work.
  const ANY_SAMPLES = new Set([0x8c2f, 0x8d6a]), RESULT = 0x8866, hides = new WeakSet();
  wrap('beginQuery', (native) => function (target, query) { if (ANY_SAMPLES.has(target)) hides.add(query); return native.call(this, target, query); });
  wrap('getQueryParameter', (native) => function (query, name) { const answer = native.call(this, query, name); return name === RESULT && hides.has(query) ? 1 : answer; });

  wrap('linkProgram', (native) => function (program) {
    work.programs++;
    if (work.on) {
      const source = (this.getAttachedShaders(program) ?? []).map((s) => this.getShaderSource(s) ?? '').join('\n');
      work.late.push(/#define SHADER_NAME (.+)/.exec(source)?.[1] ?? 'no name');
    }
    return native.call(this, program);
  });

  // Bytes of each texture's levels; a level that is given again replaces the old one.
  const bound = new Map(), sizes = new WeakMap();
  let unit = 0x84c0;
  wrap('activeTexture', (native) => function (u) { unit = u; return native.call(this, u); });
  wrap('bindTexture', (native) => function (target, texture) { bound.set(`${unit}:${target}`, texture); return native.call(this, target, texture); });
  const CUBE = 0x8513;
  const textureAt = (target) => bound.get(`${unit}:${target >= 0x8515 && target <= 0x851a ? CUBE : target}`);
  const put = (texture, key, bytes) => {
    if (!texture) return;
    const levels = sizes.get(texture) ?? sizes.set(texture, new Map()).get(texture);
    work.textureBytes += bytes - (levels.get(key) ?? 0);
    levels.set(key, bytes);
  };
  const WIDE = { 0x8814: 16, 0x881a: 8, 0x8c3a: 4, 0x8c3d: 4, 0x8229: 1, 0x822b: 2, 0x822d: 2, 0x822e: 4, 0x822f: 4, 0x8230: 8, 0x8231: 1, 0x81a5: 2, 0x81a6: 4, 0x8cac: 4, 0x88f0: 4, 0x8051: 3, 0x8c41: 3, 0x1909: 1, 0x1903: 1 };
  /** Bytes for w x h texels; compressed formats take 1 or 0.5 bytes a texel. */
  const bytesOf = (format, w, h) => {
    if ([0x83f0, 0x83f1, 0x8c4c, 0x8c4d, 0x9274, 0x9275, 0x9276, 0x9277].includes(format)) return Math.ceil(w / 4) * Math.ceil(h / 4) * 8;
    if ((format >= 0x83f2 && format <= 0x83f3) || (format >= 0x8c4e && format <= 0x8c4f) || (format >= 0x8e8c && format <= 0x8e8f) || (format >= 0x9278 && format <= 0x9279) || format === 0x93b0 || format === 0x93d0) return Math.ceil(w / 4) * Math.ceil(h / 4) * 16;
    return w * h * (WIDE[format] ?? 4);
  };
  wrap('texStorage2D', (native) => function (target, levels, format, w, h) {
    const faces = target === CUBE ? 6 : 1;
    for (let l = 0; l < levels; l++) put(textureAt(target), `s${l}`, faces * bytesOf(format, Math.max(1, w >> l), Math.max(1, h >> l)));
    return native.call(this, target, levels, format, w, h);
  });
  wrap('texStorage3D', (native) => function (target, levels, format, w, h, d) {
    for (let l = 0; l < levels; l++) put(textureAt(target), `s${l}`, d * bytesOf(format, Math.max(1, w >> l), Math.max(1, h >> l)));
    return native.call(this, target, levels, format, w, h, d);
  });
  wrap('texImage2D', (native) => function (target, level, format, ...rest) {
    const [w, h] = rest.length > 3 ? rest : [rest[2]?.width ?? 0, rest[2]?.height ?? 0];
    put(textureAt(target), `${target}:${level}`, bytesOf(format, w, h));
    return native.call(this, target, level, format, ...rest);
  });
  wrap('compressedTexImage2D', (native) => function (target, level, format, w, h, ...rest) {
    put(textureAt(target), `${target}:${level}`, bytesOf(format, w, h));
    return native.call(this, target, level, format, w, h, ...rest);
  });
  wrap('generateMipmap', (native) => function (target) {
    const texture = textureAt(target), levels = texture && sizes.get(texture);
    if (levels && !levels.has('s1')) put(texture, 'mips', [...levels].filter(([k]) => k !== 'mips').reduce((n, [, b]) => n + b, 0) / 3);
    return native.call(this, target);
  });
  wrap('deleteTexture', (native) => function (texture) {
    const levels = texture && sizes.get(texture);
    if (levels) { for (const b of levels.values()) work.textureBytes -= b; sizes.delete(texture); }
    return native.call(this, texture);
  });

  // One record for each animation frame: what it asked for, and the time its callbacks took.
  const clock = Performance.prototype.now.bind(performance);
  const ask = window.requestAnimationFrame.bind(window);
  let stamp = -1, open = null;
  window.requestAnimationFrame = (callback) => ask((t) => {
    if (t !== stamp) { if (open && work.on) work.frames.push(open); open = { draws: 0, triangles: 0, ms: 0 }; stamp = t; }
    const draws = work.draws, triangles = work.triangles, from = clock();
    try { callback(t); } finally { open.ms += clock() - from; open.draws += work.draws - draws; open.triangles += work.triangles - triangles; }
  });
  work.start = () => { work.frames = []; open = null; work.on = true; };
  work.stop = () => { work.on = false; return work.frames; };
})();
