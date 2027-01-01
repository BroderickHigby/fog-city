// The race's frame cost (race queue 2026-11-30: "the race grid views cost over 3.0 million triangles ...
// bring every course's grid view and the chase camera under 3.0 million, without a visible change").
//
// Where the cost goes. About a third of a race frame's triangles are the sun's shadow pass. The shadow
// camera is a 104 m box round the camera (atmosphere.js), but three.js puts a caster in it by the caster's
// bounding sphere: a mesh or an instanced set that spans the city (the Bay Bridge approaches, a ferry
// fleet, every signal head of a tile, the lamp poles of a waterfront) is drawn whole into the shadow map
// whenever its sphere touches the box, though none of its triangles lands in it.
//
// What this does, during a race only (grid to the end of the race): each static caster is scanned once
// into 3D cells (CELL m; an instanced set: each instance's own sphere), and a caster casts only while one
// of its cells is inside the shadow camera's box (with PAD m to spare for the frames between checks). A
// caster with none of its triangles in the box draws nothing into the shadow map, so the frame is the same
// to the pixel. Anything that moves (cars, people, an instanced set whose matrices change) is left as it is.
// At the end of the race every caster gets its own castShadow back.
//
// The rest of the cost is the main view, and much of it cannot be seen from the chase camera: at the Ferry
// Building grid the whole Powell-Hyde track, the Hyde St turnaround, the Golden Gate Bridge, Fort Mason
// and most far cells stand behind the buildings in front. Occlusion culling (WebGL2 occlusion queries):
// after the frame's opaque and transparent draws, the box round each big mesh (OCCLUSION.minTriangles or
// more) is drawn against the frame's depth with no colour and no depth written; a mesh none of whose box
// passes the depth test, twice running, is not drawn (its layers mask is 0) until its box passes again
// (every frame for a culled mesh, the others in turn). Only a mesh with all of it outside the shadow
// camera's box, no nearer than OCCLUSION.near m, with plain layers (1: not tagged for a reflection) is
// culled, and none on a wet street (the street's own reflection shows what the camera cannot): so the frame
// differs only by the one frame a mesh takes to come back when the camera turns to it.
//
// createRaceCost({ scene, camera }): { setActive(on), frame(wet), info() }.

/** Cell size for the scan (m), check spacing (frames), box margin (m), scan budget per frame (ms). */
export const RACE_COST = Object.freeze({ cell: 16, every: 3, pad: 12, scanMs: 3, rescanEvery: 90, maxVertices: 400000, moves: 2 });
/** Occlusion culling: meshes this big or bigger, no nearer than `near` m, no bigger than `largest` m across; boxes padded by `grow` m plus `growShare` of the distance; visible meshes re-tested `perFrame` a frame; culled after `hideAfter` occluded results running. */
export const OCCLUSION = Object.freeze({ minTriangles: 2000, near: 60, largest: 4000, grow: 2, growShare: .01, perFrame: 48, hideAfter: 2 });
import * as T from 'three';

function planesOf(m4) {
  const m = m4.elements;
  return [[m[3] - m[0], m[7] - m[4], m[11] - m[8], m[15] - m[12]], [m[3] + m[0], m[7] + m[4], m[11] + m[8], m[15] + m[12]],
    [m[3] + m[1], m[7] + m[5], m[11] + m[9], m[15] + m[13]], [m[3] - m[1], m[7] - m[5], m[11] - m[9], m[15] - m[13]],
    [m[3] - m[2], m[7] - m[6], m[11] - m[10], m[15] - m[14]], [m[3] + m[2], m[7] + m[6], m[11] + m[10], m[15] + m[14]]]
    .map((p) => { const l = Math.hypot(p[0], p[1], p[2]) || 1; return [p[0] / l, p[1] / l, p[2] / l, p[3] / l]; });
}

/** Cells [x, y, z, r, ...] of a static mesh in world space (Float32Array), or null when it cannot be scanned. */
export function scanCells(o, cell) {
  const g = o.geometry, pos = g?.attributes?.position;
  if (!pos || pos.isInterleavedBufferAttribute && !pos.getX) return null;
  const e = o.matrixWorld.elements, seen = new Set(), out = [];
  // (a cell's name is one number, a text only far outside the city; most points lie in the cell of the point before them.
  // With a text for each point the scans of a start took 0.1 s behind the loading photo)
  let px = NaN, py = NaN, pz = NaN, pr = NaN;
  const add = (x, y, z, r) => {
    const cx = Math.floor(x / cell), cy = Math.floor(y / cell), cz = Math.floor(z / cell), cr = r > cell ? Math.round(r) : 0;
    if (cx === px && cy === py && cz === pz && cr === pr) return;
    px = cx; py = cy; pz = cz; pr = cr;
    const inCity = Math.abs(cx) < 8192 && Math.abs(cy) < 512 && Math.abs(cz) < 8192 && cr < 16384;
    const k = inCity ? (((cx + 8192) * 1024 + cy + 512) * 16384 + cz + 8192) * 16384 + cr : `${cx},${cy},${cz},${cr}`;
    if (seen.has(k)) return;
    seen.add(k);
    out.push((cx + .5) * cell, (cy + .5) * cell, (cz + .5) * cell, Math.max(r, cell * .87));
  };
  if (o.isInstancedMesh) {
    if (!g.boundingSphere) g.computeBoundingSphere();
    const bs = g.boundingSphere, im = o.instanceMatrix.array;
    for (let i = 0; i < o.count; i++) {
      const b = i * 16, lx = bs.center.x, ly = bs.center.y, lz = bs.center.z;
      // instance then object matrix
      const ix = im[b] * lx + im[b + 4] * ly + im[b + 8] * lz + im[b + 12], iy = im[b + 1] * lx + im[b + 5] * ly + im[b + 9] * lz + im[b + 13], iz = im[b + 2] * lx + im[b + 6] * ly + im[b + 10] * lz + im[b + 14];
      const s = Math.max(Math.hypot(im[b], im[b + 1], im[b + 2]), Math.hypot(im[b + 4], im[b + 5], im[b + 6]), Math.hypot(im[b + 8], im[b + 9], im[b + 10]));
      const x = e[0] * ix + e[4] * iy + e[8] * iz + e[12], y = e[1] * ix + e[5] * iy + e[9] * iz + e[13], z = e[2] * ix + e[6] * iy + e[10] * iz + e[14];
      const so = Math.max(Math.hypot(e[0], e[1], e[2]), Math.hypot(e[4], e[5], e[6]), Math.hypot(e[8], e[9], e[10]));
      add(x, y, z, bs.radius * s * so);
    }
  } else {
    if (pos.count > RACE_COST.maxVertices) return null;
    for (let i = 0; i < pos.count; i++) {
      const lx = pos.getX(i), ly = pos.getY(i), lz = pos.getZ(i);
      add(e[0] * lx + e[4] * ly + e[8] * lz + e[12], e[1] * lx + e[5] * ly + e[9] * lz + e[13], e[2] * lx + e[6] * ly + e[10] * lz + e[14], 0);
    }
  }
  return Float32Array.from(out);
}

const sameMatrix = (a, b) => { for (let i = 0; i < 16; i++) if (a[i] !== b[i]) return false; return true; };

export function createRaceCost({ scene, camera = null, renderer = null } = {}) {
  let active = false, tick = 0, sun = null, casters = [], lastList = -Infinity;
  const scans = new WeakMap(), touched = new Set();
  const stats = { casters: 0, scanned: 0, cut: 0, cutTriangles: 0, moving: 0 };
  const triangles = (o) => { const g = o.geometry, n = g.index ? g.index.count : (g.attributes.position?.count ?? 0); return Math.min(n, g.drawRange?.count ?? Infinity) / 3 * (o.isInstancedMesh ? o.count : 1); };

  function list() {
    sun = null; casters = [];
    scene.traverse((o) => {
      if (o.isDirectionalLight && o.castShadow) sun = o;
      if (o.isMesh && !o.isSkinnedMesh && (o.castShadow || touched.has(o)) && o.geometry) casters.push(o);
    });
    stats.casters = casters.length;
  }
  function restore() {
    for (const o of touched) { const s = scans.get(o); if (s && o.castShadow === s.set) o.castShadow = s.own; }
    touched.clear();
  }
  function check() {
    if (!sun) return;
    const cam = sun.shadow.camera;
    cam.updateMatrixWorld();
    const planes = planesOf(cam.projectionMatrix.clone().multiply(cam.matrixWorldInverse)), pad = RACE_COST.pad;
    const inBox = (c) => {
      for (let i = 0; i < c.length; i += 4) {
        let inside = true;
        for (const p of planes) if (p[0] * c[i] + p[1] * c[i + 1] + p[2] * c[i + 2] + p[3] < -(c[i + 3] + pad)) { inside = false; break; }
        if (inside) return true;
      }
      return false;
    };
    const t0 = performance.now(), one = new Float32Array(4);
    let cut = 0, cutT = 0, moving = 0, scanned = 0;
    const sphere = (o) => {
      // (three.js's own test: the caster's bounding sphere against the shadow camera's box)
      let bs;
      if (o.isInstancedMesh) { if (!o.boundingSphere) o.computeBoundingSphere(); bs = o.boundingSphere; } else { if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere(); bs = o.geometry.boundingSphere; }
      const e = o.matrixWorld.elements, c = bs.center, sc = Math.max(Math.hypot(e[0], e[1], e[2]), Math.hypot(e[4], e[5], e[6]), Math.hypot(e[8], e[9], e[10]));
      one[0] = e[0] * c.x + e[4] * c.y + e[8] * c.z + e[12]; one[1] = e[1] * c.x + e[5] * c.y + e[9] * c.z + e[13]; one[2] = e[2] * c.x + e[6] * c.y + e[10] * c.z + e[14]; one[3] = bs.radius * sc;
      return inBox(one);
    };
    for (const o of casters) {
      let s = scans.get(o);
      // (a caster whose whole sphere is out of the box is out of the shadow pass anyway: give it its own back)
      if (!sphere(o)) { if (s && s.set === false && o.castShadow === false) { o.castShadow = s.own; s.set = true; } continue; }
      const version = o.isInstancedMesh ? o.instanceMatrix.version : 0;
      // (a caster someone else turned off or on since: theirs to decide)
      if (s && s.set !== undefined && o.castShadow !== s.set) { s.own = o.castShadow; s.set = undefined; }
      // (new: noted. Moved since last seen (its matrix, its instances, its geometry or count): it gets its own
      // castShadow back and a new scan; more than MOVES moves and it is a mover, left as it is for the race. The
      // scan budget only defers a scan to a later check; at least one scan is made each check, so a slow or
      // loaded frame never leaves a caster unscanned for good.)
      const changed = s && (!sameMatrix(s.matrix, o.matrixWorld.elements) || s.version !== version || s.geometry !== o.geometry || s.count !== (o.count ?? 0));
      if (!s) { s = { own: o.castShadow, matrix: o.matrixWorld.elements.slice(), version, geometry: o.geometry, count: o.count ?? 0, cells: null, moves: 0, set: undefined }; scans.set(o, s); }
      else if (changed) {
        s.moves++;
        Object.assign(s, { matrix: o.matrixWorld.elements.slice(), version, geometry: o.geometry, count: o.count ?? 0, cells: null });
        if (s.set === false) { o.castShadow = s.own; s.set = undefined; }
      }
      if (s.moves > RACE_COST.moves) { moving++; continue; }
      if (!s.cells) {
        if (scanned > 0 && performance.now() - t0 > RACE_COST.scanMs) continue;
        s.cells = scanCells(o, RACE_COST.cell);
        scanned++;
        if (!s.cells) { s.moves = RACE_COST.moves + 1; continue; }
      }
      if (!s.cells || !s.own) continue;
      const want = inBox(s.cells);
      if (o.castShadow !== want) { o.castShadow = want; touched.add(o); }
      s.set = o.castShadow;
      if (!want) { cut++; cutT += triangles(o); }
    }
    Object.assign(stats, { cut, cutTriangles: Math.round(cutT), moving, scanned: stats.scanned + scanned });
  }
  // ---------------------------------------------------------------- occlusion culling
  const occ = { on: false, candidates: [], states: new Map(), turn: 0, gl: null, prog: null, vao: null, buf: null, loc: null, data: new Float32Array(0), pending: [], hidden: 0, hiddenTriangles: 0, queries: 0, wet: false };
  const sentinel = new T.Mesh(new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0], 3)),
    new T.MeshBasicMaterial({ colorWrite: false, depthWrite: false, depthTest: false, transparent: true }));
  sentinel.name = 'race-cost-occlusion'; sentinel.frustumCulled = false; sentinel.renderOrder = 1e9; sentinel.visible = false;
  scene.add(sentinel);
  const shadowPlanes = () => { if (!sun) return null; const c = sun.shadow.camera; c.updateMatrixWorld(); return planesOf(c.projectionMatrix.clone().multiply(c.matrixWorldInverse)); };
  const box = new T.Box3(), corner = new T.Vector3();
  // (a box is computed again whenever what it bounds changed: an instanced set's matrices or count, a
  // geometry's positions; a pool that moves its instances otherwise keeps a stale box and is culled in view)
  const boxKeys = new WeakMap();
  function worldBox(o, out) {
    const g = o.geometry, key = o.isInstancedMesh ? o.instanceMatrix.version + ':' + o.count + ':' + (g.attributes.position?.version ?? 0) : (g.attributes.position?.version ?? 0) + ':' + g.id;
    if (boxKeys.get(o) !== key) { if (o.isInstancedMesh) o.computeBoundingBox(); else g.computeBoundingBox(); boxKeys.set(o, key); }
    out.copy(o.isInstancedMesh ? o.boundingBox : g.boundingBox).applyMatrix4(o.matrixWorld);
    return out;
  }
  function occCandidates() {
    const list = [];
    scene.traverse((o) => {
      if (!o.isMesh || o.isSkinnedMesh || !o.geometry || o === sentinel) return;
      const st = occ.states.get(o);
      if (st?.hidden) { list.push(o); return; }
      if (o.layers.mask !== 1 || triangles(o) < OCCLUSION.minTriangles) return;
      for (let p = o; p; p = p.parent) if (!p.visible) return;
      list.push(o);
    });
    occ.candidates = list;
  }
  function unhide(o, st) { if (st.hidden) { if (o.layers.mask === 0) o.layers.mask = st.mask; st.hidden = false; } }
  /** The program that draws the boxes: true when it can be used. The first picture sends it, a later one takes it when the browser has made it.
   *  (Asked at once, the question stood until it was made, behind all that were sent before it: 2 s on a slow computer, in the picture of the press.
   *  A browser that does not say when a program is made, Firefox, is asked one picture later.) */
  function setup(gl) {
    if (!occ.prog) {
      // (graphics that are lost and come back know nothing of it, nor of the answers on their way: all that is hidden shows again, and a new one)
      gl.canvas.addEventListener('webglcontextrestored', () => { occRestore(); occ.gl = occ.prog = null; }, { once: true });
      const sh = (type, src) => { const x = gl.createShader(type); gl.shaderSource(x, src); gl.compileShader(x); return x; };
      const prog = occ.prog = gl.createProgram();
      gl.attachShader(prog, sh(gl.VERTEX_SHADER, '#version 300 es\nin vec3 p; uniform mat4 m; void main() { gl_Position = m * vec4(p, 1.0); }'));
      gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, '#version 300 es\nprecision mediump float; out vec4 c; void main() { c = vec4(0.0); }'));
      gl.linkProgram(prog);
      return false;
    }
    const prog = occ.prog, parallel = gl.getExtension('KHR_parallel_shader_compile');
    if (parallel && gl.getProgramParameter(prog, parallel.COMPLETION_STATUS_KHR) === false) return false;
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return false;
    occ.gl = gl; occ.vao = gl.createVertexArray(); occ.buf = gl.createBuffer(); occ.loc = gl.getUniformLocation(prog, 'm'); occ.attr = gl.getAttribLocation(prog, 'p');
    gl.bindVertexArray(occ.vao); gl.bindBuffer(gl.ARRAY_BUFFER, occ.buf); gl.enableVertexAttribArray(occ.attr); gl.vertexAttribPointer(occ.attr, 3, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    return true;
  }
  const FACES = [0, 1, 3, 0, 3, 2, 4, 6, 7, 4, 7, 5, 0, 4, 5, 0, 5, 1, 2, 3, 7, 2, 7, 6, 0, 2, 6, 0, 6, 4, 1, 5, 7, 1, 7, 3];
  /** Poll the queries in flight: a mesh whose box drew nothing, OCCLUSION.hideAfter times running, is culled. */
  function poll(gl) {
    const left = [];
    for (const q of occ.pending) {
      if (!gl.getQueryParameter(q.query, gl.QUERY_RESULT_AVAILABLE)) { left.push(q); continue; }
      const seen = gl.getQueryParameter(q.query, gl.QUERY_RESULT) > 0;
      gl.deleteQuery(q.query);
      const st = occ.states.get(q.o);
      if (!st) continue;
      st.inFlight = false;
      if (seen || !q.ok || !occ.on) { st.occluded = 0; unhide(q.o, st); continue; }
      st.occluded++;
      if (!st.hidden && st.occluded >= OCCLUSION.hideAfter && q.o.layers.mask === 1) { st.mask = 1; q.o.layers.mask = 0; st.hidden = true; }
    }
    occ.pending = left;
  }
  /** Still in the scene? A tile that left since the last scan has given up its shape, and its box would be NaN. */
  const inScene = (o) => { let p = o; while (p.parent) p = p.parent; return p === scene; };
  /** The queries of this frame: every culled mesh, and OCCLUSION.perFrame of the others in turn. */
  function issue(renderer, cam) {
    const gl = renderer.getContext();
    if (!(gl instanceof WebGL2RenderingContext)) return;
    if (!occ.gl && !setup(gl)) { occ.on = false; return; }
    poll(gl);
    if (!occ.on) return;
    const planes = shadowPlanes(), cp = cam.position, batch = [];
    const nList = occ.candidates.length;
    for (let k = 0; k < nList && batch.length < nList; k++) {
      const o = occ.candidates[k];
      let st = occ.states.get(o);
      if (!st) { st = { hidden: false, occluded: 0, mask: 1, inFlight: false }; occ.states.set(o, st); }
      if (st.inFlight) continue;
      if (st.hidden && inScene(o)) batch.push(o);
    }
    for (let k = 0; k < Math.min(nList, OCCLUSION.perFrame); k++) {
      const o = occ.candidates[(occ.turn + k) % nList], st = occ.states.get(o);
      if (st && !st.hidden && !st.inFlight && inScene(o)) batch.push(o);
    }
    occ.turn = nList ? (occ.turn + OCCLUSION.perFrame) % nList : 0;
    if (!batch.length) return;
    if (occ.data.length < batch.length * 108) occ.data = new Float32Array(batch.length * 108 * 2);
    const ok = [];
    batch.forEach((o, i) => {
      worldBox(o, box);
      const d = Math.max(0, box.distanceToPoint(cp)), size = box.getSize(corner).length(), g = OCCLUSION.grow + OCCLUSION.growShare * d;
      // (near, giant, or with any of it in the shadow camera's box: never culled, its box drawn as a pass)
      let can = d >= OCCLUSION.near && size <= OCCLUSION.largest;
      if (can && planes) {
        const c = box.getCenter(corner), r = size / 2 + RACE_COST.pad;
        can = planes.some((p) => p[0] * c.x + p[1] * c.y + p[2] * c.z + p[3] < -r);
      }
      ok.push(can);
      box.expandByScalar(g);
      const xs = [box.min.x, box.max.x], ys = [box.min.y, box.max.y], zs = [box.min.z, box.max.z];
      for (let f = 0; f < 36; f++) { const v = FACES[f], j = (i * 36 + f) * 3; occ.data[j] = xs[v & 1]; occ.data[j + 1] = ys[(v >> 1) & 1]; occ.data[j + 2] = zs[(v >> 2) & 1]; }
    });
    const m = new T.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    renderer.resetState();
    gl.useProgram(occ.prog); gl.bindVertexArray(occ.vao); gl.bindBuffer(gl.ARRAY_BUFFER, occ.buf);
    gl.bufferData(gl.ARRAY_BUFFER, occ.data.subarray(0, batch.length * 108), gl.STREAM_DRAW);
    gl.uniformMatrix4fv(occ.loc, false, m.elements);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(false); gl.colorMask(false, false, false, false);
    gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND); gl.disable(gl.STENCIL_TEST); gl.disable(gl.SCISSOR_TEST);
    batch.forEach((o, i) => {
      const query = gl.createQuery();
      gl.beginQuery(gl.ANY_SAMPLES_PASSED_CONSERVATIVE, query);
      gl.drawArrays(gl.TRIANGLES, i * 36, 36);
      gl.endQuery(gl.ANY_SAMPLES_PASSED_CONSERVATIVE);
      occ.pending.push({ query, o, ok: ok[i] });
      occ.states.get(o).inFlight = true;
    });
    occ.queries = batch.length;
    gl.bindVertexArray(null);
    renderer.resetState();
  }
  sentinel.onAfterRender = (renderer, sc, cam) => {
    // (the main view only: not a shadow map, a reflection or a capture into a target)
    if (cam !== camera || renderer.getRenderTarget() !== null) return;
    issue(renderer, cam);
  };
  function occRestore() {
    for (const [o, st] of occ.states) unhide(o, st);
    occ.states.clear(); occ.pending = []; occ.candidates = [];
  }

  return {
    /** On for a race (from the grid to its end); off puts every caster's own castShadow and every culled mesh back. */
    setActive(on) {
      on = Boolean(on);
      if (on === active) return;
      active = on;
      sentinel.visible = on && Boolean(camera);
      if (!on) { restore(); occ.on = false; occRestore(); }
      else { lastList = -Infinity; tick = 0; }
    },
    /** Once per drawn frame, before the render; wet: the street's wetness (0 to 1). */
    frame(wet = 0) {
      if (!active) return;
      if (tick - lastList >= RACE_COST.rescanEvery) { list(); occCandidates(); lastList = tick; }
      if (tick % RACE_COST.every === 0) check();
      const dry = !(wet > .05);
      if (occ.on && !dry) { for (const [o, st] of occ.states) unhide(o, st); }
      occ.on = dry && Boolean(camera);
      let n = 0, t = 0;
      for (const [o, st] of occ.states) if (st.hidden) { n++; t += triangles(o); }
      occ.hidden = n; occ.hiddenTriangles = Math.round(t);
      tick++;
    },
    info: () => ({ active, ...stats, occlusion: { on: occ.on, candidates: occ.candidates.length, hidden: occ.hidden, hiddenTriangles: occ.hiddenTriangles, queries: occ.queries } }),
  };
}
