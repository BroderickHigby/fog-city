// The colours the web game's own shaders give the materials of its models, for the street scenery.
//
// Many of the game's models recolour their materials in the shader (onBeforeCompile): Pier 19's
// stone keeps only a fifth of the rough stone scan's yellow-brown for a pale mineral coat
// (embarcadero/pier-nine-south.js applyPierNineStoneCoating), 640 Davis turns the pressed-brick
// scan's yellow clay red-brown (davis-east-front.js), the bulkheads darken their feet and belts, and
// some sixty modules more. The scenery capture reads a material's colour, picture and vertex colours
// (capture-scenery.mjs), which is what the material holds before its shader: so on the headset
// Pier 19 stood khaki where the game draws it pale grey.
//
// This runs the game in Chromium, stands the taxi along the drive's ways (the building cuts' stops,
// capture-building-cuts.mjs), and at each draws every model there whose material has a shader edit of
// the game's (not the tiles' own buildings, which the app draws from the facade captures; not the
// instanced crowds of trees and furniture), twice, alone, flat on from five sides: once with the
// game's shader and once with the material's plain one, each stopped where the light would begin and
// writing the colour the material hands the light (`diffuseColor`, after the picture, the vertex
// colours and the game's edits). The game's colour over the plain one, channel by channel, summed
// over every pixel both drew, is the material's look: a tint the scenery's bake lays over the
// material's own colour (capture-scenery.mjs bake `looks`). The edits that hang on where a pixel is
// (a darker foot, a belt) come in as their share of the whole.
//
//   node visionos/tools/capture-shader-looks.mjs           capture and write the record (about 15 minutes)
//   node visionos/tools/capture-shader-looks.mjs --check   exit 1 if the game's files, the route or this tool changed since
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { SLICE_FILE } from './export-slice.mjs';
import { corridorKey, SCENERY_DIR } from './capture-scenery.mjs';
import { cutStops } from './capture-building-cuts.mjs';

const root = new URL('../../', import.meta.url);
const ROOT_PATH = fileURLToPath(root);
export const LOOKS_FORMAT = 'fog-city-vision-shader-looks';
export const LOOKS_FORMAT_VERSION = 2;
export const LOOKS_FILE = (id) => new URL('shader-looks.json', SCENERY_DIR(id));
const TOOL = 'visionos/tools/capture-shader-looks.mjs';
/** The game's folders whose code and pictures decide the looks, and this tool. */
const INPUTS = ['waterfront', 'src/render', 'public/models', 'public/textures', TOOL];
/** Pixels a side of each flat view. */
const VIEW_PX = 96;
/** At most this many models a material is drawn from. */
const MODELS_A_MATERIAL = 6;
/** A look the bake lays: a channel off one by more than this. */
export const LOOK_MIN = 0.02;

/** Git object ids of the inputs: the committed trees of the game's folders, this tool's file as it is. */
export function lookInputs() {
  const out = {};
  for (const path of INPUTS) {
    try {
      out[path] = execFileSync('git', path.endsWith('.mjs') ? ['hash-object', path] : ['rev-parse', `HEAD:${path}`], { cwd: ROOT_PATH, encoding: 'utf8' }).trim();
    } catch { out[path] = null; }
  }
  return out;
}

/**
 * Runs in the game's page (no closures: Playwright sends the source). Each model in the scene whose
 * material carries a shader edit of the game's, not yet drawn `perMaterial` times: drawn alone with
 * its material as the game's shader has it and as the plain one, five flat views, the colour handed to
 * the light summed over the pixels both drew. `seen`: per material uuid, the models drawn so far.
 */
async function pageLooks({ seen, perMaterial, px }) {
  const cap = window.__cap;
  const lookKeyOf = (name, colour) => `${name}|${colour.map((c) => c.toFixed(3)).join(',')}`;
  const scene = cap.scenes.reduce((a, s) => (s.children.length > (a ? a.children.length : -1) ? s : a), null);
  let T = null;
  for (const url of performance.getEntriesByType('resource').map((e) => e.name).filter((n) => /\/node_modules\/\.vite\/deps\/three(\.module)?\.js/.test(n))) {
    const M = await import(url);
    if (scene instanceof M.Scene) { T = M; break; }
  }
  if (!T) return { error: 'the game\'s three module is not among its resources' };
  const renderer = cap.renderers.find((r) => r.getContext && !r.getContext().isContextLost());
  const plainKey = T.Material.prototype.customProgramCacheKey;
  const edited = (m) => typeof m.onBeforeCompile === 'function' && m.onBeforeCompile !== T.Material.prototype.onBeforeCompile && !m.isShaderMaterial && !m.isRawShaderMaterial;
  // (the models: meshes, not a city tile's own (its buildings, ground and roads: the fronts the game mounts
  // in a tile's group are models), not batched or skinned; of an instanced one, one instance)
  const TILE_BASE = /^t-?\d+_-?\d+$/;
  const work = [];
  scene.traverse((o) => {
    if (!o.isMesh || o.isBatchedMesh || o.isSkinnedMesh || !o.visible || !o.geometry?.attributes?.position || (o.isInstancedMesh && !o.count)) return;
    // (nor one that morphs: its shape is the game's of the moment)
    if (Object.keys(o.geometry.morphAttributes ?? {}).length) return;
    let top = o;
    for (let p = o; p; p = p.parent) {
      if ((TILE_BASE.test(p.name) && /^tile:/.test(p.parent?.name ?? '')) || p.visible === false) return;
      if (p.parent === scene) top = p;
    }
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    mats.forEach((m, slot) => {
      if (!m || !edited(m) || (seen[m.uuid] ?? 0) >= perMaterial) return;
      if (m.map && !(m.map.image?.width > 0)) return;
      seen[m.uuid] = (seen[m.uuid] ?? 0) + 1;
      work.push({ o, m, slot, many: Array.isArray(o.material), group: top.name || top.type });
    });
  });
  const hidden = new T.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
  const target = new T.WebGLRenderTarget(px, px, { type: T.FloatType, depthBuffer: true, generateMipmaps: false, minFilter: T.NearestFilter, magFilter: T.NearestFilter });
  const read = [new Float32Array(px * px * 4), new Float32Array(px * px * 4)];
  // (a window of a picture's own texels, one a pixel: the colour fit's samples, which the models' small
  // views, drawn from the picture's smallest levels, cannot give)
  const WINDOW = 128;
  const windowTarget = new T.WebGLRenderTarget(WINDOW, WINDOW, { type: T.FloatType, depthBuffer: true, generateMipmaps: false, minFilter: T.NearestFilter, magFilter: T.NearestFilter });
  const windowRead = [new Float32Array(WINDOW * WINDOW * 4), new Float32Array(WINDOW * WINDOW * 4)];
  const solo = new T.Scene(), camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.01, 1000);
  const P = self.WebGL2RenderingContext.prototype, off = {};
  for (const [k, f] of Object.entries(cap.draws ?? {})) { off[k] = P[k]; P[k] = f; }
  const prior = renderer.getRenderTarget(), shadows = renderer.shadowMap.autoUpdate, clear = new T.Color(), clearAlpha = renderer.getClearAlpha();
  renderer.getClearColor(clear);
  const out = {}, failed = [];
  try {
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(target);
    renderer.setClearColor(0x000000, 0);
    for (const { o, m, slot, many, group } of work) try {
      let hooked = 0;
      const hook = (shader) => {
        const before = shader.fragmentShader;
        // (the colour handed to the light over the material's own colour and the vertex or instance colour:
        // what the picture and the shader's edits make of it, which the pack's picture is to carry)
        shader.fragmentShader = before.replace('#include <dithering_fragment>', `#include <dithering_fragment>
	vec3 lookOut = diffuseColor.rgb / max( diffuse, vec3( 1e-4 ) );
	#if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )
		lookOut /= max( vColor.rgb, vec3( 1e-3 ) );
	#endif
	gl_FragColor = vec4( lookOut, 1.0 );`);
        if (shader.fragmentShader !== before) hooked++;
      };
      const game = m.clone();
      game.onBeforeCompile = function (shader, r) { m.onBeforeCompile.call(this, shader, r); hook(shader); };
      game.customProgramCacheKey = () => `${m.customProgramCacheKey()}|vision-look`;
      const plain = m.clone();
      plain.onBeforeCompile = (shader) => hook(shader);
      plain.customProgramCacheKey = () => `${plainKey.call(plain)}|vision-plain`;
      for (const v of [game, plain]) { v.transparent = false; v.blending = T.NoBlending; v.depthTest = true; v.depthWrite = true; }
      o.updateWorldMatrix(true, false);
      const place = o.matrixWorld.clone(), one = new T.Matrix4();
      if (o.isInstancedMesh) { o.getMatrixAt(o.count >> 1, one); place.multiply(one); }
      const box = (o.geometry.boundingBox ?? (o.geometry.computeBoundingBox(), o.geometry.boundingBox)).clone().applyMatrix4(place);
      const mid = box.getCenter(new T.Vector3()), size = box.getSize(new T.Vector3()), reach = size.length() / 2 + 1;
      const sums = [[0, 0, 0], [0, 0, 0]];
      // (for the colour fit: over [plain r, g, b, 1] x, the sums of x x' (4 x 4), x game' (4 x 3) and game squared)
      const xx = new Array(16).fill(0), xy = new Array(12).fill(0), gg = [0, 0, 0];
      let pixels = 0;
      for (const dir of [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0]]) {
        camera.position.set(mid.x + dir[0] * reach * 2, mid.y + dir[1] * reach * 2, mid.z + dir[2] * reach * 2);
        camera.up.set(dir[1] ? 0 : 0, dir[1] ? 0 : 1, dir[1] ? -1 : 0);
        camera.lookAt(mid);
        camera.left = -reach; camera.right = reach; camera.top = reach; camera.bottom = -reach; camera.near = 0.01; camera.far = reach * 4;
        camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
        [game, plain].forEach((v, k) => {
          const look = many ? o.material.map((x, i) => (i === slot ? v : hidden)) : v;
          let copy;
          if (o.isInstancedMesh) {
            // (an instanced copy of one, so the material's instancing code stays as the game compiles it)
            copy = new T.InstancedMesh(o.geometry, look, 1);
            copy.setMatrixAt(0, one);
            if (o.instanceColor) { const c = new T.Color(); o.getColorAt(o.count >> 1, c); copy.setColorAt(0, c); }
          } else copy = new T.Mesh(o.geometry, look);
          copy.frustumCulled = false;
          copy.matrixAutoUpdate = false; copy.matrix.copy(o.matrixWorld); copy.matrixWorldNeedsUpdate = true;
          solo.add(copy);
          renderer.clear();
          renderer.render(solo, camera);
          renderer.readRenderTargetPixels(target, 0, 0, px, px, read[k]);
          solo.remove(copy);
          if (copy.isInstancedMesh) copy.dispose();
        });
        for (let i = 0; i < px * px * 4; i += 4) {
          if (read[0][i + 3] < 0.999 || read[1][i + 3] < 0.999) continue;
          // (a near-black vertex colour divides out to a colour that says nothing: left out)
          if (read[0][i] > 4 || read[0][i + 1] > 4 || read[0][i + 2] > 4 || read[1][i] > 4 || read[1][i + 1] > 4 || read[1][i + 2] > 4) continue;
          pixels++;
          for (let c = 0; c < 3; c++) { sums[0][c] += read[0][i + c]; sums[1][c] += read[1][i + c]; }
          const x = [read[1][i], read[1][i + 1], read[1][i + 2], 1];
          for (let a = 0; a < 4; a++) {
            for (let b = 0; b < 4; b++) xx[a * 4 + b] += x[a] * x[b];
            for (let c = 0; c < 3; c++) xy[a * 3 + c] += x[a] * read[0][i + c];
          }
          for (let c = 0; c < 3; c++) gg[c] += read[0][i + c] * read[0][i + c];
        }
      }
      // (a program that would not compile draws nothing: said, not read)
      const broken = [game, plain].some((v) => renderer.properties.get(v).currentProgram?.diagnostics?.runnable === false);
      // The picture's window: a square in the model's own plane at its middle (so a shade that hangs on
      // where a pixel is reads as it does mid-model), its texture coordinates a WINDOW-texel square at
      // the picture's middle, seen straight on, a texel a pixel.
      const texel = { xx: new Array(16).fill(0), xy: new Array(12).fill(0), gg: [0, 0, 0], pixels: 0 };
      const image = m.map?.image;
      if (!broken && image?.width > 0) {
        const mid = o.geometry.boundingBox.getCenter(new T.Vector3());
        const repeat = m.map.repeat ?? { x: 1, y: 1 };
        const du = WINDOW / (image.width * Math.max(1e-6, Math.abs(repeat.x))), dv = WINDOW / (image.height * Math.max(1e-6, Math.abs(repeat.y)));
        const u0 = 0.5 - du / 2, v0 = 0.5 - dv / 2;
        // (the model's own attributes, so the game's program is the one it compiled: a colour of one, the
        // window's coordinates in every uv set, and any other attribute as the model's vertex nearest its middle)
        const quad = new T.BufferGeometry(), own = o.geometry.attributes, corners = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]];
        let near = 0;
        for (let i = 0, best = Infinity; i < own.position.count; i++) {
          const d = (own.position.getX(i) - mid.x) ** 2 + (own.position.getY(i) - mid.y) ** 2 + (own.position.getZ(i) - mid.z) ** 2;
          if (d < best) { best = d; near = i; }
        }
        for (const [name, a] of Object.entries(own)) {
          const n = a.itemSize, values = [];
          for (const [cu, cv] of corners) {
            if (name === 'position') values.push(mid.x + cu, mid.y + cv, mid.z);
            else if (name === 'normal') values.push(0, 0, 1);
            else if (/^uv\d?$/.test(name)) values.push(u0 + (cu + 0.5) * du, v0 + (cv + 0.5) * dv);
            else if (name === 'color') for (let c = 0; c < n; c++) values.push(1);
            else for (let c = 0; c < n; c++) values.push(a.getComponent(near, c));
          }
          quad.setAttribute(name, new T.Float32BufferAttribute(values, n));
        }
        if (!own.uv) quad.setAttribute('uv', new T.Float32BufferAttribute([u0, v0, u0 + du, v0, u0 + du, v0 + dv, u0, v0 + dv], 2));
        quad.setIndex([0, 1, 2, 0, 2, 3]);
        const at = (x, y, z) => new T.Vector3(x, y, z).applyMatrix4(place);
        const centre = at(mid.x, mid.y, mid.z), right = at(mid.x + 0.5, mid.y, mid.z).sub(centre), up = at(mid.x, mid.y + 0.5, mid.z).sub(centre);
        const facing = new T.Vector3().crossVectors(right, up).normalize();
        camera.position.copy(centre).addScaledVector(facing, 2);
        camera.up.copy(up).normalize();
        camera.lookAt(centre);
        camera.left = -right.length(); camera.right = right.length(); camera.top = up.length(); camera.bottom = -up.length(); camera.near = 0.01; camera.far = 4;
        camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
        renderer.setRenderTarget(windowTarget);
        [game, plain].forEach((v, k) => {
          const sheet = new T.Mesh(quad, v);
          sheet.frustumCulled = false;
          sheet.matrixAutoUpdate = false; sheet.matrix.copy(place); sheet.matrixWorldNeedsUpdate = true;
          solo.add(sheet);
          renderer.clear();
          renderer.render(solo, camera);
          renderer.readRenderTargetPixels(windowTarget, 0, 0, WINDOW, WINDOW, windowRead[k]);
          solo.remove(sheet);
        });
        renderer.setRenderTarget(target);
        quad.dispose();
        const [g, q] = windowRead;
        for (let i = 0; i < WINDOW * WINDOW * 4; i += 4) {
          if (g[i + 3] < 0.999 || q[i + 3] < 0.999 || Math.max(g[i], g[i + 1], g[i + 2], q[i], q[i + 1], q[i + 2]) > 4) continue;
          texel.pixels++;
          const x = [q[i], q[i + 1], q[i + 2], 1];
          for (let a = 0; a < 4; a++) {
            for (let b = 0; b < 4; b++) texel.xx[a * 4 + b] += x[a] * x[b];
            for (let c = 0; c < 3; c++) texel.xy[a * 3 + c] += x[a] * g[i + c];
          }
          for (let c = 0; c < 3; c++) texel.gg[c] += g[i + c] * g[i + c];
        }
      }
      game.dispose(); plain.dispose();
      if (broken) failed.push(`${m.name || m.type}: its shader did not compile with the read-out`);
      // (both programs edited: the window's draw may compile each again, so at least twice)
      if (hooked < 2 || !pixels || broken) continue;
      // (by the name and colour the scenery capture records the material under: capture-scenery.mjs pageCapture)
      const name = m.name || m.type, colour = [m.color?.r ?? 1, m.color?.g ?? 1, m.color?.b ?? 1];
      const r = (out[lookKeyOf(name, colour)] ??= { name, colour, map: !!m.map, game: [0, 0, 0], plain: [0, 0, 0], xx: new Array(16).fill(0), xy: new Array(12).fill(0), gg: [0, 0, 0], texel: { xx: new Array(16).fill(0), xy: new Array(12).fill(0), gg: [0, 0, 0], pixels: 0 }, pixels: 0, models: 0, materials: [], groups: [] });
      for (let k = 0; k < 16; k++) r.texel.xx[k] += texel.xx[k];
      for (let k = 0; k < 12; k++) r.texel.xy[k] += texel.xy[k];
      for (let c = 0; c < 3; c++) r.texel.gg[c] += texel.gg[c];
      r.texel.pixels += texel.pixels;
      for (let c = 0; c < 3; c++) { r.game[c] += sums[0][c]; r.plain[c] += sums[1][c]; r.gg[c] += gg[c]; }
      for (let k = 0; k < 16; k++) r.xx[k] += xx[k];
      for (let k = 0; k < 12; k++) r.xy[k] += xy[k];
      r.pixels += pixels; r.models++;
      if (!r.materials.includes(m.uuid)) r.materials.push(m.uuid);
      if (!r.groups.includes(group)) r.groups.push(group);
    } catch (e) {
      // (a model three would not draw alone: left out, and said)
      solo.clear();
      failed.push(`${m.name || m.type}: ${String(e.message ?? e).slice(0, 120)}`);
    }
  } finally {
    renderer.setRenderTarget(prior);
    renderer.setClearColor(clear, clearAlpha);
    renderer.shadowMap.autoUpdate = shadows;
    for (const [k, f] of Object.entries(off)) P[k] = f;
    target.dispose(); windowTarget.dispose(); hidden.dispose();
  }
  return { looks: out, drawn: work.length, seen, failed };
}

/** The largest gain a colour fit may give one channel of the picture to another (or itself). */
export const FIT_GAIN = 4;

/** How much better than the tint a fit must explain the picture's texels to be used: its residual under this share of the tint's. */
export const FIT_BETTER = 0.8;

/**
 * The colour the game's shader gives a pixel as an affine function of the colour the plain shader
 * gives it, `game = matrix * plain + offset`, fitted over every pixel both drew (the picture's window
 * of texels where it has one; least squares, held a little toward the tint, so a material with little
 * colour in it keeps its tint, and held harder until no gain passes FIT_GAIN), and what it leaves
 * unexplained: `residual`, the root of the squared misses over the squared colours, and the same of
 * the plain tint (`tintResidual`). A recolour that greys or turns the picture's hue (Pier 19's coat,
 * 640 Davis's clay to red brick) is a matrix; a plain darkening its diagonal.
 */
export function colourFit({ xx, xy, gg }, tint) {
  // (the target the gains are held toward: the tint, within FIT_GAIN; the offset is free, so a shader
  // that paints over its picture, the harbour dining room's white brick, is fitted by the offset)
  const held = tint.map((t) => Math.min(FIT_GAIN, Math.max(0, t)));
  const w0 = [[held[0], 0, 0], [0, held[1], 0], [0, 0, held[2]], [0, 0, 0]];
  const solve = (lambda) => {
    const A = [0, 1, 2, 3].map((a) => [0, 1, 2, 3].map((b) => xx[a * 4 + b] + (a === b && a < 3 ? lambda : 0)));
    const B = [0, 1, 2, 3].map((a) => [0, 1, 2].map((c) => xy[a * 3 + c] + (a < 3 ? lambda * w0[a][c] : 0)));
    // (Gauss-Jordan on the 4 x 4 with the three right-hand columns)
    const M = A.map((row, a) => [...row, ...B[a]]);
    for (let col = 0; col < 4; col++) {
      let pivot = col;
      for (let r = col + 1; r < 4; r++) if (Math.abs(M[r][col]) > Math.abs(M[pivot][col])) pivot = r;
      [M[col], M[pivot]] = [M[pivot], M[col]];
      const d = M[col][col] || 1e-12;
      for (let k = col; k < 7; k++) M[col][k] /= d;
      for (let r = 0; r < 4; r++) if (r !== col) { const f = M[r][col]; for (let k = col; k < 7; k++) M[r][k] -= f * M[col][k]; }
    }
    return M.map((row) => row.slice(4));
  };
  // (held harder toward the tint while any gain passes FIT_GAIN: a picture with little in one channel
  // would otherwise be fitted with a gain that turns its grain into blotches)
  let lambda = 1e-3 * (xx[0] + xx[5] + xx[10] + xx[15]) / 4, W = solve(lambda);
  for (let tries = 0; tries < 16 && Math.max(...W.slice(0, 3).flat().map(Math.abs)) > FIT_GAIN; tries++) W = solve((lambda *= 4));
  const miss = (w) => {
    // (sum over pixels of |g - w'x|^2 = gg - 2 tr(w' xy) + tr(w' xx w))
    let total = gg[0] + gg[1] + gg[2];
    for (let c = 0; c < 3; c++) for (let a = 0; a < 4; a++) {
      total -= 2 * w[a][c] * xy[a * 3 + c];
      for (let b = 0; b < 4; b++) total += w[a][c] * xx[a * 4 + b] * w[b][c];
    }
    return Math.sqrt(Math.max(0, total) / Math.max(1e-12, gg[0] + gg[1] + gg[2]));
  };
  return {
    matrix: [0, 1, 2].flatMap((c) => [0, 1, 2].map((a) => W[a][c])),
    offset: [0, 1, 2].map((c) => W[3][c]),
    residual: miss(W), tintResidual: miss([[tint[0], 0, 0], [0, tint[1], 0], [0, 0, tint[2]], [0, 0, 0]]),
  };
}

async function startVite(port) {
  const vite = spawn(process.execPath, [fileURLToPath(new URL('node_modules/vite/bin/vite.js', root)), '--port', String(port), '--strictPort', '--host', '127.0.0.1'], { cwd: ROOT_PATH, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  vite.stdout.on('data', (d) => { log += d; });
  vite.stderr.on('data', (d) => { log += d; });
  for (let i = 0; i < 120; i++) {
    try { const r = await fetch(`http://127.0.0.1:${port}/waterfront/`); if (r.ok) return vite; } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  vite.kill();
  throw new Error(`vite did not start:\n${log}`);
}

/** The looks of every edited material the game shows along the drive, by material name. */
export async function captureLooks(id = 'embarcadero', { port = 5196, log = console.log, limit = Infinity } = {}) {
  const slice = JSON.parse(readFileSync(SLICE_FILE(id), 'utf8'));
  const stops = cutStops(slice).slice(0, limit);
  const vite = await startVite(port);
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch({
    executablePath: existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined,
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
  const t0 = Date.now(), looks = {};
  let seen = {};
  try {
    const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
    page.setDefaultTimeout(900000);
    await page.addInitScript(() => {
      // the scene and renderer as three.js announces them (three's devtools hook); the page's own frames
      // are not drawn (nobody sees them), this tool's draws are let through while it draws
      const cap = (window.__cap = { scenes: [], renderers: [] });
      const hub = new EventTarget();
      hub.addEventListener('observe', (e) => { const o = e.detail; if (o?.isScene) cap.scenes.push(o); else if (o?.isWebGLRenderer) cap.renderers.push(o); });
      window.__THREE_DEVTOOLS__ = hub;
      const P = self.WebGL2RenderingContext?.prototype;
      cap.draws = {};
      if (P) for (const k of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements']) if (P[k]) { cap.draws[k] = P[k]; P[k] = function () {}; }
    });
    // (texGate=0: pictures stay in memory after upload, so a model drawn here has its own)
    await page.goto(`http://127.0.0.1:${port}/waterfront/?perf=1&weather=clear&view=ferry&texGate=0`, { waitUntil: 'commit' });
    await page.waitForFunction(() => window.__waterfront?.info().mode === 'intro', null, { polling: 500 });
    log(`game at the menu after ${((Date.now() - t0) / 1000).toFixed(0)} s`);
    await page.evaluate(() => document.getElementById('drive')?.click());
    await page.waitForFunction(() => window.__waterfront.info().mode !== 'intro', null, { polling: 500, timeout: 120000 }).catch(() => {});
    const signature = () => page.evaluate(() => {
      const scene = window.__cap.scenes.reduce((a, s) => (s.children.length > (a ? a.children.length : -1) ? s : a), null);
      let n = 0, k = 0;
      scene.traverse((o) => { if (o.isMesh) { n++; if (o.isInstancedMesh) k += o.count; } });
      return `${n}:${k}`;
    });
    for (const [i, st] of stops.entries()) {
      await page.evaluate(({ x, z, heading }) => window.__waterfront.placeCar(x, z, heading, 0), st);
      let last = '', same = 0;
      for (let k = 0; k < 24 && same < 2; k++) {
        await page.waitForTimeout(1500);
        const now = await signature();
        same = now === last ? same + 1 : 0; last = now;
      }
      const r = await page.evaluate(pageLooks, { seen, perMaterial: MODELS_A_MATERIAL, px: VIEW_PX });
      if (r.error) throw new Error(r.error);
      seen = r.seen;
      for (const f of r.failed) log(`  not drawn: ${f}`);
      for (const [key, l] of Object.entries(r.looks)) {
        const had = (looks[key] ??= { name: l.name, colour: l.colour, map: l.map, game: [0, 0, 0], plain: [0, 0, 0], xx: new Array(16).fill(0), xy: new Array(12).fill(0), gg: [0, 0, 0], texel: { xx: new Array(16).fill(0), xy: new Array(12).fill(0), gg: [0, 0, 0], pixels: 0 }, pixels: 0, models: 0, materials: new Set(), groups: new Set() });
        for (let k = 0; k < 16; k++) had.texel.xx[k] += l.texel.xx[k];
        for (let k = 0; k < 12; k++) had.texel.xy[k] += l.texel.xy[k];
        for (let c = 0; c < 3; c++) had.texel.gg[c] += l.texel.gg[c];
        had.texel.pixels += l.texel.pixels;
        for (let c = 0; c < 3; c++) { had.game[c] += l.game[c]; had.plain[c] += l.plain[c]; had.gg[c] += l.gg[c]; }
        for (let k = 0; k < 16; k++) had.xx[k] += l.xx[k];
        for (let k = 0; k < 12; k++) had.xy[k] += l.xy[k];
        had.map ||= l.map;
        had.pixels += l.pixels; had.models += l.models;
        for (const u of l.materials) had.materials.add(u);
        for (const g of l.groups) had.groups.add(g);
      }
      log(`stop ${i + 1}/${stops.length} at ${st.way === 'course' ? 'route' : st.way} metre ${st.s.toFixed(0)}: ${r.drawn} models drawn, ${Object.keys(looks).length} materials so far (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
    }
  } finally {
    await browser.close();
    vite.kill();
  }
  const r4 = (x) => Math.round(x * 1e4) / 1e4;
  const list = Object.entries(looks).sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, l]) => {
    const tint = [0, 1, 2].map((c) => (l.plain[c] > 1e-6 ? l.game[c] / l.plain[c] : 1));
    // (the fit over the picture's own texels where it has them, else over the models' views)
    const fit = colourFit(l.texel.pixels > 1000 ? l.texel : l, tint);
    return {
      key, name: l.name, colour: l.colour.map(r4), map: l.map, tint: tint.map(r4),
      // (a material with a picture: the fit, which the bake lays on its copy of the picture)
      ...(l.map ? { fit: { matrix: fit.matrix.map(r4), offset: fit.offset.map(r4), residual: r4(fit.residual), tintResidual: r4(fit.tintResidual), texels: l.texel.pixels } } : {}),
      game: l.game.map((x) => r4(x / l.pixels)), plain: l.plain.map((x) => r4(x / l.pixels)), pixels: l.pixels, models: l.models, materials: l.materials.size, groups: [...l.groups].sort(),
    };
  });
  return { slice, list, seconds: (Date.now() - t0) / 1000 };
}

export function readLooks(id = 'embarcadero') {
  const file = LOOKS_FILE(id);
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
}

/** A material's key: its name and colour as the scenery capture records them. */
export const lookKeyOf = (name, colour) => `${name}|${colour.map((c) => c.toFixed(3)).join(',')}`;

/**
 * The tints the bake lays, by material key (lookKeyOf): the looks with a channel off one by more than
 * LOOK_MIN, of named materials (an unnamed one's key, its type and colour, is shared by materials
 * the game leaves as they are).
 */
export function lookTints(record) {
  return new Map((record?.looks ?? []).filter((l) => !/^[A-Za-z]*Material$/.test(l.name) && l.tint.some((t) => Math.abs(t - 1) > LOOK_MIN)).map((l) => [l.key, l.tint]));
}

/**
 * The colour fits the bake lays on the pictures of the materials with a picture whose look differs
 * enough to see (lookTints' rule), by material key: `{ matrix (3 x 3, row by row), offset, plain }`,
 * `plain` the mean colour the plain shader gave (the bake reads the picture's own mean from it).
 */
export function lookFits(record) {
  const tinted = lookTints(record);
  return new Map((record?.looks ?? []).filter((l) => l.fit && tinted.has(l.key) && l.fit.residual < FIT_BETTER * l.fit.tintResidual).map((l) => [l.key, { ...l.fit, plain: l.plain }]));
}

/** Why the committed record no longer answers for the game's files and route ([] when it does). */
export function looksStale(id = 'embarcadero') {
  const committed = readLooks(id);
  if (!committed) return ['shader-looks.json missing'];
  const now = lookInputs(), slice = JSON.parse(readFileSync(SLICE_FILE(id), 'utf8'));
  return [
    ...(committed.format !== LOOKS_FORMAT || committed.formatVersion !== LOOKS_FORMAT_VERSION ? ['another format'] : []),
    ...Object.keys(now).filter((k) => committed.capturedFrom?.[k] !== now[k]).map((k) => `${k} changed`),
    ...(committed.slice?.corridor !== corridorKey(slice) ? ['the slice\'s route changed'] : []),
  ];
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const id = process.argv.slice(2).find((a) => !a.startsWith('-')) ?? 'embarcadero';
  if (process.argv.includes('--check')) {
    const stale = looksStale(id);
    if (stale.length) { console.error(`shader looks of ${id} are stale (${stale.join(', ')}): run node ${TOOL}`); process.exit(1); }
    const r = readLooks(id);
    console.log(`shader looks up to date (${r.looks.length} materials, ${lookTints(r).size} tinted)`);
  } else {
    // (--stops=<n>: the first n stops only, a trial: the record is written to /tmp)
    const limit = Number(process.argv.find((a) => a.startsWith('--stops='))?.slice(8) ?? Infinity);
    const { slice, list, seconds } = await captureLooks(id, { limit });
    const record = {
      format: LOOKS_FORMAT, formatVersion: LOOKS_FORMAT_VERSION,
      slice: { id: slice.sliceId, corridor: corridorKey(slice) },
      capturedFrom: lookInputs(),
      source: 'the game\'s own shader edits (onBeforeCompile) of its models\' materials: the colour handed to the light with the edits over without, summed over flat views of each model',
      looks: list,
    };
    const out = Number.isFinite(limit) ? new URL('file:///tmp/shader-looks-trial.json') : LOOKS_FILE(id);
    writeFileSync(out, JSON.stringify(record, null, 0) + '\n');
    const tints = lookTints(record);
    console.log(`wrote ${fileURLToPath(out)} in ${seconds.toFixed(0)} s: ${list.length} materials with shader edits, ${tints.size} tinted, ${lookFits(record).size} of them with a picture's colour fit`);
    for (const l of list.filter((k) => tints.has(k.key) && k.fit)) console.log(`  fit ${l.name}: residual ${l.fit.residual} (tint ${l.fit.tintResidual})`);
    for (const l of list.filter((k) => tints.has(k.key)).sort((a, b) => Math.max(...b.tint.map((t) => Math.abs(t - 1))) - Math.max(...a.tint.map((t) => Math.abs(t - 1)))).slice(0, 40)) console.log(`  ${l.name} [${l.groups.join(' ')}]: x ${l.tint.join(', ')} (${l.models} models, ${l.pixels} px)`);
  }
}
