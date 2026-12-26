// Which triangles can one see from the road? Each triangle gets a number as its color, and a browser draws the street from many
// places along the course, to four sides. What is left on the pictures is what one sees.
import http from 'node:http';
import { chromium } from '@playwright/test';

/** Runs in the page. It draws the numbers from every eye and sends three lists: lo and hi (the stretches of the course that see a triangle, one bit each) and px (how many pixels it had in all). */
async function drawNumbers() {
  const { cells, eyes, size, near, count } = await (await fetch('/job')).json(), places = new Float32Array(await (await fetch('/triangles')).arrayBuffer());
  const gl = document.createElement('canvas').getContext('webgl2', { antialias: false }), program = gl.createProgram();
  for (const [kind, code] of [[gl.VERTEX_SHADER, `#version 300 es
    layout(location = 0) in vec3 place; uniform mat4 view; flat out highp uint number;
    void main() { number = uint(gl_VertexID / 3) + 1u; gl_Position = view * vec4(place, 1.); }`], [gl.FRAGMENT_SHADER, `#version 300 es
    precision highp float; flat in highp uint number; layout(location = 0) out highp uint solid; layout(location = 1) out highp uint over;
    void main() { solid = number; over = number; }`]]) {
    const shader = gl.createShader(kind); gl.shaderSource(shader, code); gl.compileShader(shader); gl.attachShader(program, shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
  }
  gl.linkProgram(program); gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, places, gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
  // Two pictures of numbers: solid things, and what lies on them or lets one look through (paint, glass, leaves). The second hides nothing.
  gl.bindFramebuffer(gl.FRAMEBUFFER, gl.createFramebuffer());
  for (const to of [gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]) { const picture = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, picture); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R32UI, size, size); gl.framebufferTexture2D(gl.FRAMEBUFFER, to, gl.TEXTURE_2D, picture, 0); }
  const depth = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, depth); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT32F, size, size); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw Error('This browser draws no whole numbers');
  gl.viewport(0, 0, size, size); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.polygonOffset(-3, -12);

  const lo = new Uint32Array(count + 1), hi = new Uint32Array(count + 1), px = new Float32Array(count + 1), picture = new Uint32Array(size * size), where = gl.getUniformLocation(program, 'view'), M = new Float32Array(16), from = performance.now();
  const N = .4, F = 16000, lens = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, (F + N) / (N - F), -1, 0, 0, 2 * F * N / (N - F), 0]; // (90 degrees to each side)
  /** Whether a box is in the picture, and near enough. */
  function inView(box, x, z, far) {
    const dx = Math.max(box[0] - x, 0, x - box[3]), dz = Math.max(box[2] - z, 0, z - box[5]);
    if (!far && dx * dx + dz * dz > near * near) return false;
    for (let side = 0; side < 6; side++) {
      const i = side >> 1, sign = side & 1 ? -1 : 1, [A, B, C, D] = [0, 4, 8, 12].map((c) => M[c + 3] + sign * M[c + i]);
      if (A * box[A > 0 ? 3 : 0] + B * box[B > 0 ? 4 : 1] + C * box[C > 0 ? 5 : 2] + D < 0) return false;
    }
    return true;
  }
  function read(which, stretch) {
    gl.readBuffer(gl.COLOR_ATTACHMENT0 + which); gl.readPixels(0, 0, size, size, gl.RED_INTEGER, gl.UNSIGNED_INT, picture);
    const a = stretch < 32 ? (1 << stretch) >>> 0 : 0, b = stretch >= 32 ? (1 << (stretch - 32)) >>> 0 : 0;
    for (const number of picture) if (number) { lo[number] |= a; hi[number] |= b; px[number]++; }
  }
  for (const [e, [x, y, z, stretch, far]] of eyes.entries()) {
    for (let side = 0; side < 4; side++) {
      const angle = side * Math.PI / 2 + (e % 7) * .13, s = Math.sin(angle), c = Math.cos(angle), V = [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, -(c * x + s * z), -y, s * x - c * z, 1]; // (it looks along (s, 0, -c))
      for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { let sum = 0; for (let k = 0; k < 4; k++) sum += lens[k * 4 + j] * V[i * 4 + k]; M[i * 4 + j] = sum; }
      gl.uniformMatrix4fv(where, false, M);
      gl.depthMask(true); gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]); gl.clearBufferuiv(gl.COLOR, 0, [0, 0, 0, 0]); gl.clearBufferuiv(gl.COLOR, 1, [0, 0, 0, 0]); gl.clearBufferfv(gl.DEPTH, 0, [1]);
      let over = false;
      for (let group = 0; group < 3; group++) { // 0: one side only, 1: both sides, 2: lies on something or is seen through
        gl.drawBuffers(group < 2 ? [gl.COLOR_ATTACHMENT0, gl.NONE] : [gl.NONE, gl.COLOR_ATTACHMENT1]); gl.depthMask(group < 2);
        gl[group === 2 ? 'enable' : 'disable'](gl.POLYGON_OFFSET_FILL); gl[group === 0 ? 'enable' : 'disable'](gl.CULL_FACE);
        for (const cell of cells) if (cell.group === group && inView(cell.box, x, z, far)) { gl.drawArrays(gl.TRIANGLES, cell.start * 3, cell.count * 3); over ||= group === 2; }
      }
      read(0, stretch); if (over) read(1, stretch);
    }
    if (e % 60 === 59) { console.log(`${e + 1} of ${eyes.length} places, ${Math.round((performance.now() - from) / 1000)} s`); await new Promise((next) => setTimeout(next)); }
  }
  for (const [name, list] of Object.entries({ lo, hi, px })) await fetch(`/${name}`, { method: 'POST', body: list });
}

/**
 * places: nine numbers a triangle, sorted by cell; cells: [{ group, start, count, box: [x, y, z, x, y, z] }]; eyes: [[x, y, z, stretch, far], ...]
 * (far: it sees the whole city, the others `near` metres). Gives { lo, hi, px }, one number a triangle.
 */
export async function seenFrom(places, cells, eyes, { size = 768, near = 420, say = console.log } = {}) {
  const count = places.length / 9, got = {}, server = http.createServer((ask, answer) => {
    if (ask.method === 'POST') { const parts = []; ask.on('data', (part) => parts.push(part)).on('end', () => { got[ask.url.slice(1)] = Buffer.concat(parts); answer.end(); }); return; }
    if (ask.url === '/triangles') return answer.end(Buffer.from(places.buffer, places.byteOffset, places.byteLength));
    if (ask.url === '/job') return answer.end(JSON.stringify({ cells, eyes, size, near, count }));
    answer.setHeader('content-type', 'text/html'); answer.end('<!doctype html><title>What one sees</title>');
  });
  await new Promise((ready) => server.listen(0, '127.0.0.1', ready));
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--js-flags=--max-old-space-size=4000', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  try {
    const page = await browser.newPage(); page.on('console', (m) => say(m.text())); page.on('pageerror', (e) => say('error in the page:', e.message));
    await page.goto(`http://127.0.0.1:${server.address().port}/`); await page.evaluate(drawNumbers);
  } finally { await browser.close(); server.close(); }
  const list = (name, Kind) => { const b = got[name]; return new Kind(b.buffer.slice(b.byteOffset + 4, b.byteOffset + b.byteLength)); }; // (number 0 is the sky)
  return { lo: list('lo', Uint32Array), hi: list('hi', Uint32Array), px: list('px', Float32Array) };
}
