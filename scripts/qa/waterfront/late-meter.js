// What comes into the picture late (2026-12-24). Injected by frame-test.mjs --late=1 before the page's own code.
//
// The texture and shader gates (waterfront/air-perf) leave an object out of the picture until its pictures and its
// shader program are on the graphics chip, and models join the scene while the player drives. Both look the same to a
// player: something near the car is not there yet. So, for every draw the game asks for in a scene pass, this meter
// compares the count of WebGL draw calls before and after: no call means the object was left out. It also reads the
// scene every CENSUS_MS, and calls an object new when it is asked for less than NEW_MS after it joined the scene.
// An object prepared out of view (air-perf/look-around.js) does not count, and an object that leaves the view while it
// waits counts only for the time it was asked for.
// window.__lateMeter.report(metres) lists the objects within that distance of the car that came late.
(() => {
  const CENSUS_MS = 300, NEW_MS = 700;
  let draws = 0;
  const P = WebGL2RenderingContext.prototype;
  for (const k of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'drawRangeElements']) {
    const native = P[k];
    P[k] = function (...a) { draws++; return native.apply(this, a); };
  }
  const waits = new Map(), done = [], joined = new WeakMap(), seen = new WeakSet();
  let on = false, frame = 0, start = 0, firstCensus = true;
  const nameOf = (o) => { const p = []; for (let q = o; q && p.length < 5; q = q.parent) if (q.name) p.push(q.name); return p.join(' < ') || o.type; };
  /** Metres from the car to the object's bounds (an instanced batch: to its nearest instance). */
  const distance = (o, car) => {
    const g = o.geometry, s = g?.boundingSphere;
    if (!s) return Infinity;
    const m = o.matrixWorld.elements;
    const at = (x, y, z) => [m[0] * x + m[4] * y + m[8] * z + m[12], m[2] * x + m[6] * y + m[10] * z + m[14]];
    const scale = Math.hypot(m[0], m[1], m[2]);
    if (o.isInstancedMesh) {
      const a = o.instanceMatrix.array; let best = Infinity;
      for (let i = 0; i < Math.min(o.count, 400); i++) { const [x, z] = at(a[i * 16 + 12], a[i * 16 + 13], a[i * 16 + 14]); best = Math.min(best, Math.hypot(x - car.x, z - car.z)); }
      return best;
    }
    // a wide mesh (a street, a pier) is measured by its box, not by its sphere
    if (!g.boundingBox) g.computeBoundingBox();
    const b = g.boundingBox; let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i < 8; i++) { const [x, z] = at(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z); x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    return scale > 0 ? Math.hypot(Math.max(x0 - car.x, 0, car.x - x1), Math.max(z0 - car.z, 0, car.z - z1)) : Infinity;
  };
  const car = () => window.__waterfront.info().car;
  const attach = () => {
    const kit = window.__fcFrameTest;
    if (!kit) { setTimeout(attach, 200); return; }
    const { renderer, scene } = kit, ask = renderer.renderBufferDirect;
    let here = null, hereFrame = -1;
    renderer.renderBufferDirect = function (camera, sc, geometry, material, object, group) {
      const before = draws, out = ask.call(this, camera, sc, geometry, material, object, group);
      if (!on || sc !== scene || object.count === 0 || object.frustumCulled === false || object.name.endsWith(':shadow') || globalThis.__fcLookAround?.has(object)) return out;
      const drawn = draws !== before, w = waits.get(object);
      if (drawn && !w && seen.has(object)) return out;
      const now = performance.now();
      if (hereFrame !== frame) { here = car(); hereFrame = frame; }
      if (!drawn) {
        if (!w) waits.set(object, { at: now, frame, last: now, lastFrame: frame, d: distance(object, here), name: nameOf(object), again: seen.has(object) });
        else { w.d = Math.min(w.d, distance(object, here)); w.last = now; w.lastFrame = frame; }
        return out;
      }
      seen.add(object);
      if (w) { waits.delete(object); done.push({ why: w.again ? 'again' : 'held', t: w.at - start, ms: w.last - w.at + (frame - w.lastFrame < 5 ? now - w.last : 0), frames: w.lastFrame - w.frame + 1, d: w.d, name: w.name }); return out; }
      const since = joined.get(object);
      if (since === undefined || since > start && now - since < NEW_MS) done.push({ why: 'new', t: now - start, ms: 0, frames: 0, d: distance(object, here), name: nameOf(object) });
      return out;
    };
    const count = () => { frame++; requestAnimationFrame(count); };
    requestAnimationFrame(count);
    setInterval(() => { const now = performance.now(); scene.traverse((o) => { if (o.isMesh && !joined.has(o)) joined.set(o, firstCensus ? 0 : now); }); firstCensus = false; }, CENSUS_MS);
  };
  attach();
  window.__lateMeter = {
    start() { on = true; start = performance.now(); waits.clear(); done.length = 0; },
    report(metres = 46) {
      const rows = done.concat([...waits.values()].map((w) => ({ why: frame - w.lastFrame < 5 ? 'missing' : 'left', t: w.at - start, ms: w.last - w.at, frames: w.lastFrame - w.frame, d: w.d, name: w.name }))).filter((r) => r.d <= metres);
      const round = (r) => ({ ...r, t: +(r.t / 1000).toFixed(1), ms: Math.round(r.ms), d: Math.round(r.d) });
      return { metres, count: rows.length, held: rows.filter((r) => r.why !== 'new').length, new: rows.filter((r) => r.why === 'new').length,
        heldMs: Math.round(rows.reduce((s, r) => s + r.ms, 0)), over100ms: rows.filter((r) => r.ms > 100).length, rows: rows.sort((a, b) => b.ms - a.ms).slice(0, 400).map(round) };
    },
  };
})();
