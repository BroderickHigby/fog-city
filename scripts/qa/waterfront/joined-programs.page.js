// In the page: draws the same random shapes with a program as three.js wrote it and with its joined one, and compares every pixel.
// Injected by joined-programs.mjs, which says what for.
(SWITCH) => {
  const canvas = document.createElement('canvas'), gl = canvas.getContext('webgl2', { antialias: false, alpha: true });
  if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('no float pictures');
  gl.getExtension('OES_texture_float_linear'); gl.getExtension('WEBGL_multi_draw');
  window.__graphicsChip = gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
  /** Points on a side of the picture, triangles, and what stands where nothing was drawn. */
  const SIZE = 48, TRIANGLES = 160, NOTHING = -7;
  /** The same number from 0 to 1 for the same name, whoever asks. */
  function chance(name, i = 0) {
    let x = 2166136261 ^ i * 374761393;
    for (let k = 0; k < name.length; k++) x = Math.imul(x ^ name.charCodeAt(k), 16777619);
    x ^= x >>> 13; x = Math.imul(x, 1274126177); x ^= x >>> 16; x = Math.imul(x, 2246822519); x ^= x >>> 13;
    return (x >>> 0) / 4294967296;
  }
  const many = (n, make) => Array.from({ length: n }, (_, i) => make(i));

  // The pictures that are drawn into: numbers as they come, nothing is rounded.
  const colors = many(4, () => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, SIZE, SIZE); return t; }), frames = new Map();
  function drawInto(n) {
    if (!frames.has(n)) {
      frames.set(n, gl.createFramebuffer());
      gl.bindFramebuffer(gl.FRAMEBUFFER, frames.get(n));
      for (let i = 0; i < n; i++) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, colors[i], 0);
      gl.drawBuffers(many(n, (i) => gl.COLOR_ATTACHMENT0 + i));
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('no picture to draw into');
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, frames.get(n));
  }

  // The pictures that are read: noise, another one for each name.
  const { TEXTURE_2D: FLAT, TEXTURE_3D: DEEP, TEXTURE_CUBE_MAP: CUBE, TEXTURE_2D_ARRAY: LAYERS } = gl;
  const TARGET = { 0x8b5e: FLAT, 0x8b5f: DEEP, 0x8b60: CUBE, 0x8dc1: LAYERS, 0x8b62: FLAT, 0x8dc5: CUBE, 0x8dc4: LAYERS, 0x8dca: FLAT, 0x8dcb: DEEP, 0x8dcc: CUBE, 0x8dcf: LAYERS, 0x8dd2: FLAT, 0x8dd3: DEEP, 0x8dd4: CUBE, 0x8dd7: LAYERS };
  const pictures = new Map();
  function pictureOf(type, name) {
    const key = `${type} ${name}`;
    if (pictures.has(key)) return pictures.get(key);
    gl.activeTexture(gl.TEXTURE0 + gl.getParameter(gl.MAX_COMBINED_TEXTURE_IMAGE_UNITS) - 1); // (a place that no program reads)
    const target = TARGET[type], texture = gl.createTexture(), shadow = [0x8b62, 0x8dc5, 0x8dc4].includes(type), whole = type >= 0x8dca, size = target === FLAT ? 32 : 8, depth = 4;
    const [inside, format, kind, Numbers, parts, most] = shadow ? [gl.DEPTH_COMPONENT32F, gl.DEPTH_COMPONENT, gl.FLOAT, Float32Array, 1, 1] : type >= 0x8dd2 ? [gl.R32UI, gl.RED_INTEGER, gl.UNSIGNED_INT, Uint32Array, 1, 4]
      : whole ? [gl.R32I, gl.RED_INTEGER, gl.INT, Int32Array, 1, 4] : [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, Uint8Array, 4, 256];
    const noise = (seed, n) => Numbers.from({ length: n * parts }, (_, i) => chance(seed, i) * most);
    gl.bindTexture(target, texture);
    if (target === DEEP || target === LAYERS) gl.texImage3D(target, 0, inside, size, size, depth, 0, format, kind, noise(key, size * size * depth));
    else for (let i = 0; i < (target === CUBE ? 6 : 1); i++) gl.texImage2D(target === CUBE ? gl.TEXTURE_CUBE_MAP_POSITIVE_X + i : target, 0, inside, size, size, 0, format, kind, noise(key + i, size * size));
    if (shadow) { gl.texParameteri(target, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE); gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, gl.LINEAR); }
    else if (whole) { gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, gl.NEAREST); } else gl.generateMipmap(target);
    pictures.set(key, [target, texture]);
    return pictures.get(key);
  }

  // The numbers that a program reads: a camera that looks at the shapes, and for all other names something between 0 and 1.
  const times = (a, b) => many(16, (n) => many(4, (k) => a[k * 4 + n % 4] * b[(n >> 2) * 4 + k]).reduce((x, y) => x + y));
  const [c, s, f] = [Math.cos(0.3), Math.sin(0.3), 1 / Math.tan(0.55)], lens = [f, 0, 0, 0, 0, f, 0, 0, 0, 0, -1.0002, -1, 0, 0, -0.20002, 0], view = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, -6, 1], model = [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0.2, 0.1, 0, 1];
  const seen = times(view, model), turned = [0, 1, 2, 4, 5, 6, 8, 9, 10].map((i) => seen[i]);
  const KNOWN = { projectionMatrix: lens, viewMatrix: view, modelMatrix: model, modelViewMatrix: seen, normalMatrix: turned, projectionViewMatrix: times(lens, view), cameraPosition: [0, 0, 6], isOrthographic: [0], cameraNear: [0.1], cameraFar: [900], fogNear: [3], fogFar: [40], fogDensity: [0.05], alphaTest: [0.2], opacity: [0.8] };
  const some = (n) => (seed, size) => many(n * size, (i) => 0.05 + chance(seed, i) * 1.1), whole = (n, from = 0) => (seed, size) => many(n * size, (i) => from + Math.floor(chance(seed, i) * 3)), yes = (n) => (seed, size) => many(n * size, (i) => (chance(seed, i) > 0.5 ? 1 : 0));
  const near = (n) => (seed, size) => many(size, (m) => many(n * n, (k) => (k % (n + 1) === 0 ? 1 : 0) + (chance(seed, m * 16 + k) - 0.5) * 0.2)).flat(); // (a matrix that changes little)
  const KIND = {
    FLOAT: ['1fv', some(1)], FLOAT_VEC2: ['2fv', some(2)], FLOAT_VEC3: ['3fv', some(3)], FLOAT_VEC4: ['4fv', some(4)], INT: ['1iv', whole(1, 1)], INT_VEC2: ['2iv', whole(2)], INT_VEC3: ['3iv', whole(3)], INT_VEC4: ['4iv', whole(4)],
    UNSIGNED_INT: ['1uiv', whole(1, 1)], UNSIGNED_INT_VEC2: ['2uiv', whole(2)], UNSIGNED_INT_VEC3: ['3uiv', whole(3)], UNSIGNED_INT_VEC4: ['4uiv', whole(4)], BOOL: ['1iv', yes(1)], BOOL_VEC2: ['2iv', yes(2)], BOOL_VEC3: ['3iv', yes(3)], BOOL_VEC4: ['4iv', yes(4)],
    FLOAT_MAT2: ['Matrix2fv', near(2)], FLOAT_MAT3: ['Matrix3fv', near(3)], FLOAT_MAT4: ['Matrix4fv', near(4)],
  }, kindOf = new Map(Object.entries(KIND).map(([name, how]) => [gl[name], how])), blocks = new Map(), corners = new Map();

  /** The numbers of the shapes: triangles all over the picture, some of them behind the eye's edge. */
  function cornersOf(name, size) {
    const key = name + size;
    if (corners.has(key)) return corners.get(key);
    const at = (i, k) => {
      const t = Math.floor(i / 3);
      if (name === 'position') return k === 3 ? 1 : (chance('t' + k, t) - 0.5) * [7, 5, 6][k] + (chance('p' + k, i) - 0.5) * 3.2;
      if (/^normal/.test(name)) return chance(name + k, t) - 0.5 + (chance(name + k, i) - 0.5) * 0.3;
      if (/^tangent/.test(name)) return k === 3 ? 1 : chance(name + k, t) - 0.5;
      return chance(name + k, i) * (/^uv/.test(name) ? 2 : 1);
    };
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(many(TRIANGLES * 3 * size, (n) => at(Math.floor(n / size), n % size))), gl.STATIC_DRAW);
    corners.set(key, buffer);
    return buffer;
  }

  function link({ vertex, pixel }, first) {
    const program = gl.createProgram(), shaders = [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, pixel]].map(([kind, text]) => { const shader = gl.createShader(kind); gl.shaderSource(shader, text); gl.compileShader(shader); gl.attachShader(program, shader); return shader; });
    if (first) gl.bindAttribLocation(program, 0, first);
    gl.linkProgram(program);
    const why = gl.getProgramParameter(program, gl.LINK_STATUS) ? null : [gl.getProgramInfoLog(program), ...shaders.map((shader) => gl.getShaderInfoLog(shader))].filter(Boolean).join(' ').slice(0, 400) || 'it does not link';
    for (const shader of shaders) gl.deleteShader(shader);
    return { program, why };
  }
  const uniformsOf = (program) => many(gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS), (i) => gl.getActiveUniform(program, i));
  /** Draws the shapes with it: the numbers of each picture. on: its switches. seed: other numbers for another round. own: the names that the program has by itself: what only
   *  the others of its text read gets other pictures, and may not matter. */
  function draw(program, { on = 0, seed, outputs, own = null }) {
    gl.useProgram(program);
    const read = [];
    for (const { name, type, size } of uniformsOf(program)) {
      const place = gl.getUniformLocation(program, name), bare = name.replace(/\[0\]$/, '');
      if (!place) continue; // (in a block)
      if (name.startsWith(SWITCH)) { gl.uniform1i(place, on >> name.slice(SWITCH.length) & 1); continue; }
      const how = kindOf.get(type);
      if (!how) { read.push([name, type, size, place]); continue; }
      const numbers = KNOWN[bare] ?? how[1](seed + name, size);
      if (how[0].startsWith('Matrix')) gl[`uniform${how[0]}`](place, false, numbers); else gl[`uniform${how[0]}`](place, numbers);
    }
    let unit = 0;
    for (const [name, type, size, place] of read) gl.uniform1iv(place, many(size, (k) => { const [target, texture] = pictureOf(type, own && !own.has(name) ? 'of the others' : name + k); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(target, texture); return unit++; }));
    for (let i = gl.getProgramParameter(program, gl.ACTIVE_UNIFORM_BLOCKS) - 1; i >= 0; i--) {
      const name = gl.getActiveUniformBlockName(program, i);
      if (!blocks.has(name)) { blocks.set(name, gl.createBuffer()); gl.bindBuffer(gl.UNIFORM_BUFFER, blocks.get(name)); gl.bufferData(gl.UNIFORM_BUFFER, new Float32Array(many(gl.getActiveUniformBlockParameter(program, i, gl.UNIFORM_BLOCK_DATA_SIZE) / 4, (k) => chance(name, k))), gl.STATIC_DRAW); }
      gl.uniformBlockBinding(program, i, i); gl.bindBufferBase(gl.UNIFORM_BUFFER, i, blocks.get(name));
    }
    const layout = gl.createVertexArray(), WIDTH = new Map([[gl.FLOAT, 1], [gl.FLOAT_VEC2, 2], [gl.FLOAT_VEC3, 3], [gl.FLOAT_VEC4, 4]]);
    gl.bindVertexArray(layout);
    for (let i = gl.getProgramParameter(program, gl.ACTIVE_ATTRIBUTES) - 1; i >= 0; i--) {
      const { name, type } = gl.getActiveAttrib(program, i), at = gl.getAttribLocation(program, name), columns = type === gl.FLOAT_MAT4 ? 4 : type === gl.FLOAT_MAT3 ? 3 : 0;
      if (at < 0) continue;
      if (columns) for (let k = 0; k < columns; k++) gl.vertexAttrib4f(at + k, ...many(4, (r) => (r === k ? 1 : 0) + (k === 3 && r < 3 ? chance(name + r) * 0.5 : 0)));
      else if (!WIDTH.has(type)) { if ([gl.UNSIGNED_INT, gl.UNSIGNED_INT_VEC2, gl.UNSIGNED_INT_VEC3, gl.UNSIGNED_INT_VEC4].includes(type)) gl.vertexAttribI4ui(at, 1, 0, 2, 1); else gl.vertexAttribI4i(at, 1, 0, 2, 1); }
      else if (/^instance/.test(name)) gl.vertexAttrib4f(at, chance(name), chance(name, 1), chance(name, 2), 1);
      else { gl.bindBuffer(gl.ARRAY_BUFFER, cornersOf(name, WIDTH.get(type))); gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, WIDTH.get(type), gl.FLOAT, false, 0, 0); }
    }
    drawInto(outputs);
    gl.viewport(0, 0, SIZE, SIZE);
    for (let i = 0; i < outputs; i++) gl.clearBufferfv(gl.COLOR, i, [NOTHING, NOTHING, NOTHING, NOTHING]);
    gl.drawArrays(gl.TRIANGLES, 0, TRIANGLES * 3);
    gl.deleteVertexArray(layout);
    return many(outputs, (i) => { const numbers = new Float32Array(SIZE * SIZE * 4); gl.readBuffer(gl.COLOR_ATTACHMENT0 + i); gl.readPixels(0, 0, SIZE, SIZE, gl.RGBA, gl.FLOAT, numbers); return numbers; });
  }
  const outputsOf = (pixel) => Math.max(1, ...[...pixel.matchAll(/layout\s*\(\s*location\s*=\s*(\d)\s*\)\s*out/g)].map(([, n]) => Number(n) + 1));
  /** How long each of them takes (ms) until its first picture is there, one after the other. */
  window.__makePrograms = (programs) => programs.map(({ vertex, pixel, first, on }) => {
    const from = performance.now(), { program, why } = link({ vertex, pixel }, first);
    if (why) throw new Error(why);
    draw(program, { on, seed: 'one', outputs: outputsOf(pixel) });
    return performance.now() - from;
  });
  /** How far two pictures are apart at most (as a part of the number), and which part of them was drawn at all. */
  function compare(a, b) {
    let most = 0, drawn = 0;
    a.forEach((numbers, k) => numbers.forEach((x, i) => {
      const y = b[k][i];
      if (x !== NOTHING) drawn++;
      if (Object.is(x, y) || x === y) return;
      const apart = Math.abs(x - y) / Math.max(1, Math.abs(x), Math.abs(y));
      most = Math.max(most, Number.isFinite(apart) ? apart : Infinity); // (one of them is no number: they are not the same)
    }));
    return { most, drawn: drawn / (a.length * SIZE * SIZE * 4) };
  }
  /** One program, own and joined, in two rounds. met: the switches of its text that another program of it has shown already. Each other one is turned, too:
   *  does the picture change? (So a wrong one would be seen.) */
  window.__comparePrograms = ({ vertex, pixel, first, made, met }) => {
    const own = link({ vertex, pixel }, first), joined = link(made, first), out = { why: null, most: 0, drawn: 0, turned: [], noticed: [] };
    if (own.why || joined.why) out.why = own.why ? `its own text: ${own.why}` : `the joined text: ${joined.why}`;
    else {
      const names = new Set(uniformsOf(own.program).map(({ name }) => name)), switches = uniformsOf(joined.program).map(({ name }) => name).filter((name) => name.startsWith(SWITCH)).map((name) => Number(name.slice(SWITCH.length)));
      const outputs = outputsOf(pixel);
      for (const seed of ['one', 'two']) {
        const a = draw(own.program, { seed, outputs }), b = draw(joined.program, { on: made.on, seed, outputs, own: names }), { most, drawn } = compare(a, b);
        out.most = Math.max(out.most, most); out.drawn = Math.max(out.drawn, drawn);
        if (seed === 'one') for (const n of switches) { out.turned.push(n); if (!met.includes(n) && compare(b, draw(joined.program, { on: made.on ^ 1 << n, seed, outputs, own: names })).most > 1e-3) out.noticed.push(n); }
      }
      const error = gl.getError();
      if (error) out.why = `the chip says error ${error}`;
    }
    gl.deleteProgram(own.program); gl.deleteProgram(joined.program);
    return out;
  };
}
