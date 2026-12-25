// What of the street is missing in the first view of a start, and what comes into that view later (reveal.mjs, rules
// "missing" and "late"). installStartView runs in the page. It reads the scene, so it needs no comparison of pictures: moving
// things never match.
//
// A thing is missing when it stands in the view, and the game did not draw it in the last frames: its graphics program or its
// picture is not ready (air-perf/shader-gate.js and texture-gate.js leave it out until then). A landmark is missing too while
// its plain stand-in is drawn (src/render/landmark-fallback.ts); a parked car, a tree or a walker is not, while its simpler
// version is. What was missing is only noted while the game starts, and measured at the end: a picture that is read back waits
// for every program that is being made.
// A thing comes late when it was not there as the picture began to go, stands still in two later looks, and is seen: it covers
// MIN_SHARE of the view, behind whatever stands in front of it. Not late are another version of the same thing at the same
// place, and the detailed streets more than NEAR_M away (the far city shows the same buildings until they come). Of one mesh that
// is built anew (the details of the nearest buildings), only what its former shape did not cover counts.

export function installStartView() {
  const NEAR_M = 450, SAME_M = 1, MIN_SHARE = 2e-4, PUSHED_M = 12;
  /** What moves, shines or belongs to the race: it may come and go. */
  const MOVES = /\brace\b|traffic|park.life|crowd|walker|people|visitor|figure|pigeon|gull|bird|\bdog|boat|\bship\b|sail|streetcar|cable.?car|\btrain|air taxi|occupant|pickup|glow|smoke|spark|spray|wake|\bwater\b|atmosphere|\bsky|cloud|\bfog\b|\bcab\b|driver|\bfans\b/i;
  const STAND_IN = /\/landmark-fallback:/;
  const round = (v) => Math.round(v * 10) / 10;
  // Which things the game draws, each frame (frame() is called once a frame, drew() at every draw).
  const drawnAt = new WeakMap(), FRAMES = 3;
  let frames = 0, now = null;
  function watch() {
    const r = window.__fcFrameTest?.renderer, view = globalThis.__fcAirPhase?.view;
    if (!r || !view || r.__startViewWatch) return;
    r.__startViewWatch = true;
    const real = r.renderBufferDirect;
    r.renderBufferDirect = function (camera, scene, geometry, material, object, group) {
      const was = now;
      now = scene?.isScene && camera === globalThis.__fcAirPhase.view.camera ? object : null;
      try { return real.call(this, camera, scene, geometry, material, object, group); } finally { now = was; }
    };
  }
  const solid = (o) => [o.material].flat().some((m) => m?.visible && !m.transparent && m.depthWrite && m.colorWrite); // (without color: a stand-in for the shadows, air-perf/shadow-proxy.js)

  /** Every still thing in the camera's view: Map of its name and place to { o, i (its number, of many alike) and matrix, piece (its shape in a batch), at, r (its middle and size), d (meters away) }. */
  function look(camera) {
    const out = new Map(), e = camera.matrixWorld.elements, p = camera.projectionMatrix.elements, tan = [1 / p[0], 1 / p[5]];
    const inView = ([x, y, z], r) => {
      const v = [x - e[12], y - e[13], z - e[14]], along = (k) => v[0] * e[k] + v[1] * e[k + 1] + v[2] * e[k + 2], ahead = -along(8);
      return ahead + r > .3 && [0, 4].every((k, n) => Math.abs(along(k)) <= Math.max(ahead, 0) * tan[n] + r * Math.hypot(1, tan[n])) ? Math.max(Math.hypot(...v) - r, 0) : null;
    };
    const move = (m, [x, y, z]) => [0, 1, 2].map((k) => x * m[k] + y * m[k + 4] + z * m[k + 8] + m[k + 12]);
    const size = (m) => Math.max(Math.hypot(m[0], m[1], m[2]), Math.hypot(m[4], m[5], m[6]), Math.hypot(m[8], m[9], m[10]));
    const both = (m, own) => [0, 4, 8].flatMap((k) => [...move(m, own.slice(k, k + 3)).map((v, n) => v - m[12 + n]), 0]).concat(move(m, own.slice(12, 15)), 1);
    (function walk(o, path) {
      if (!o.visible) return;
      const name = path + '/' + (o.name || o.type);
      if (o.name && MOVES.test(o.name)) return;
      const g = o.geometry;
      if (o.isMesh && solid(o) && g.attributes.position && g.drawRange.count > 0) {
        if (!g.boundingSphere) g.computeBoundingSphere();
        const ball = g.boundingSphere, middle = ball.center.toArray(), m = o.matrixWorld.elements;
        const add = (at, r, i = null, matrix = null, piece = null) => { const d = Number.isFinite(r) && r > .05 ? inView(at, r) : null; if (d !== null) out.set(`${name} ${at.map(round)}`, { o, i, matrix, piece, at, r, d, name, shape: i === null ? g : null }); };
        if (o.isInstancedMesh) {
          const a = o.instanceMatrix.array;
          for (let i = 0; i < o.count; i++) {
            const own = [...a.slice(i * 16, i * 16 + 16)];
            add(move(m, move(own, middle)), ball.radius * size(own) * size(m), i, both(m, own));
          }
        } else if (o.isBatchedMesh) {
          // (many shapes in one: the parked cars, the small parts of the house fronts)
          const at = o.matrixWorld.clone(), around = ball.clone();
          for (const [i, { active, visible, geometryIndex }] of o._instanceInfo.entries()) {
            if (!active || !visible) continue;
            const own = [...o.getMatrixAt(i, at).elements], { center, radius } = o.getBoundingSphereAt(geometryIndex, around);
            add(move(m, move(own, center.toArray())), radius * size(own) * size(m), i, both(m, own), geometryIndex);
          }
        } else add(move(m, middle), ball.radius * size(m));
      }
      for (const c of o.children) walk(c, name);
    })(globalThis.__fcAirPhase.view.scene, '');
    return out;
  }

  /** How much of the view each of these things covers, behind everything that stands in front of it: each is drawn in its own color, the rest black. */
  function seen(camera, things) {
    const { renderer, scene, Mesh, Paint, Target } = window.__fcFrameTest, undo = [], added = [], [w, h] = [renderer.domElement.width, renderer.domElement.height];
    const set = (o, key, value) => { const was = o[key]; undo.push(() => { o[key] = was; }); o[key] = value; };
    const paint = (n, near = n > 0 ? -2 : 0) => { const m = new Paint({ fog: false, toneMapped: false, side: 2, polygonOffset: near < 0, polygonOffsetFactor: near, polygonOffsetUnits: near }); m.color.setRGB((n & 255) / 255, (n >> 8) / 255, n && 1); undo.push(() => m.dispose()); return m; }; // (full blue: no pixel that something painted by itself counts)
    const black = paint(0), one = new Map();
    const pieceOf = (o, id) => { const g = new o.geometry.constructor(), { start, count } = o.getGeometryRangeAt(id); g.setAttribute('position', o.geometry.attributes.position); g.setIndex(o.geometry.index); g.setDrawRange(start, count); return g; };
    const add = (shape, material, matrix) => { const m = new Mesh(shape, material); m.matrixAutoUpdate = false; m.matrixWorldAutoUpdate = false; m.frustumCulled = false; m.matrixWorld.fromArray(matrix); added.push(m); };
    for (const [n, { o, i, matrix, piece, former, shape, stood }] of things.entries()) {
      if (i === null && stood && !shown(o)) { add(shape, paint(n + 1), stood); continue; } // (it is gone or hidden by now)
      if (i !== null) { add(piece === null ? o.geometry : pieceOf(o, piece), paint(n + 1), matrix); continue; }
      one.set(o, n + 1);
      if (former) add(former, paint(0, -4), o.matrixWorld.elements);
    }
    const plain = Mesh.prototype.onBeforeRender, still = () => {};
    scene.traverse((o) => {
      if (o.onBeforeRender !== plain) set(o, 'onBeforeRender', still); // (everything stays as the game drew it last: some hooks put people in their places)
      if (!o.material) return;
      if (!o.isMesh || !solid(o)) set(o, 'visible', false); else { set(o, 'material', one.has(o) ? paint(one.get(o)) : black); if (o.isInstancedMesh) set(o, 'instanceColor', null); }
    });
    set(renderer.debug, 'checkShaderErrors', true); // (shader-gate.js lets every draw through then: this picture needs all of them)
    set(scene, 'background', null); set(scene, 'fog', null); set(renderer.shadowMap, 'autoUpdate', false); set(renderer.shadowMap, 'needsUpdate', false);
    const target = new Target(w, h), before = renderer.getRenderTarget(), px = new Uint8Array(w * h * 4), share = new Map();
    for (const m of added) { scene.add(m); m.updateMatrixWorld = () => {}; }
    renderer.setRenderTarget(target); renderer.clear(); renderer.render(scene, camera);
    renderer.readRenderTargetPixels(target, 0, 0, w, h, px);
    renderer.setRenderTarget(before); target.dispose(); scene.remove(...added);
    for (let i = 0; i < px.length; i += 4) if (px[i + 2] === 255) { const n = px[i] + px[i + 1] * 256; share.set(n, (share.get(n) ?? 0) + 1 / (w * h)); }
    for (const back of undo.reverse()) back();
    return things.map((_, n) => share.get(n + 1) ?? 0);
  }

  const shown = (o) => { for (; o; o = o.parent) { if (!o.visible) return false; if (o === globalThis.__fcAirPhase.view.scene) return true; } return false; };
  /** [[name, share of the view, meters ahead, how many]] of those that are seen, the largest first. */
  function table(camera, things, least) {
    const list = [...things.values()], out = new Map();
    if (list.length) seen(camera, list).forEach((share, n) => {
      const { name, d } = list[n], sum = out.get(name) ?? [name, 0, Infinity, 0];
      if (share) out.set(name, [name, sum[1] + share, Math.min(sum[2], Math.round(d)), sum[3] + 1]);
    });
    return [...out.values()].filter((row) => row[1] >= least).sort((a, b) => b[1] - a[1]);
  }

  /** Where one of many alike stands: a tree's foot, when its middle is not above it. (A shape whose own place is miles away has none.) */
  const foot = ({ matrix, at, r }) => (matrix && Math.hypot(matrix[12] - at[0], matrix[14] - at[2]) < r ? [matrix[12], matrix[14]] : null);
  const spots = (thing) => [[thing.at[0], thing.at[2]], foot(thing)].filter(Boolean);
  /** From these things: is there one at the place of another thing, about as large? (At any height: a palm's trunk is one piece from far and many from close by.) */
  function places(things) {
    const stood = new Map(), cell = (x, z) => Math.floor(x / SAME_M) + ',' + Math.floor(z / SAME_M);
    for (const s of things) for (const [x, z] of spots(s)) (stood.get(cell(x, z)) ?? stood.set(cell(x, z), []).get(cell(x, z))).push([x, z, s]);
    return (t) => spots(t).some((spot) => [-1, 0, 1].some((i) => [-1, 0, 1].some((k) =>
      stood.get(cell(spot[0] + i * SAME_M, spot[1] + k * SAME_M))?.some(([x, z, s]) => s.o !== t.o && Math.hypot(x - spot[0], z - spot[1]) < SAME_M && t.r < s.r * 4))));
  }
  /** Does the game show the simpler version of this body until it is ready (air-perf/hand-over.js createStandIns)? It says so; that one must be drawn, too. */
  const coming = (o) => { for (const bodies = globalThis.__fcAirPhase.coming; o; o = o.parent) if (bodies?.has(o)) return true; return false; };

  /** The game's camera as it stands now. */
  const eye = () => { const c = globalThis.__fcAirPhase.view.camera.clone(); c.matrixWorldAutoUpdate = false; return c; };
  let camera = null, first = null, looks = [], known = null;
  /** Two cameras that see the same picture, nearly. */
  const alike = (a, b) => { const p = a.matrixWorld.elements, q = b.matrixWorld.elements; return Math.hypot(p[12] - q[12], p[13] - q[13], p[14] - q[14]) < .3 && p[8] * q[8] + p[9] * q[9] + p[10] * q[10] > .9999; };
  return {
    frame() { frames++; watch(); },
    drew() { if (now) drawnAt.set(now, frames); },
    /** Keep the view of this moment. */
    keep() { camera = eye(); first = look(camera); return first.size; },
    /** Note what stands in the view of this moment and is not drawn. (`fresh`: the first look. Later, what was not there at the look before has had no frame yet.) */
    note(t, fresh) {
      if (fresh) { looks = []; known = null; }
      const from = eye(), all = look(from), things = new Map(), drawn = (thing) => frames - drawnAt.get(thing.o) < FRAMES;
      const beside = places([...all.values()].filter(drawn));
      for (const [key, thing] of all) if ((!drawn(thing) || STAND_IN.test(thing.name)) && (!known || known.has(key)) && !(coming(thing.o) && beside(thing))) things.set(key, { ...thing, stood: thing.i === null ? [...thing.o.matrixWorld.elements] : null });
      known = all;
      looks.push({ t, from, things });
    },
    /** What was noted: [[name, share of the view at most, meters ahead, how many, first and last time]], the largest first. Everything: the test saw no draw at all. */
    missing(least = MIN_SHARE) {
      const out = new Map(), views = [];
      for (const l of looks) { const view = views.find((v) => alike(v.from, l.from)); if (view) { for (const [key, thing] of l.things) view.things.has(key) || view.things.set(key, thing); view.looks.push(l); } else views.push({ from: l.from, things: new Map(l.things), looks: [l] }); }
      for (const { from, things, looks: all } of views) for (const [name, share, meters, count] of table(from, things, least)) {
        const times = all.filter((l) => [...l.things.values()].some((thing) => thing.name === name)).map((l) => l.t), was = out.get(name);
        const row = [name, share, meters, count, Math.min(times[0], was?.[4] ?? Infinity), Math.max(times.at(-1), was?.[5] ?? 0)];
        out.set(name, was && was[1] > share ? [...was.slice(0, 4), row[4], row[5]] : row);
      }
      return [...out.values()].sort((a, b) => b[1] - a[1]);
    },
    get looks() { return looks.length; },
    /** What each look found, by name: [[ms, the names]]. */
    notes: () => looks.map((l) => [Math.round(l.t), [...l.things.values()].map((thing) => thing.name.slice(-120))]),
    /** As if these things had not been there (a check of the test itself). */
    forget(pattern) { for (const [key, t] of first) if (pattern.test(t.name)) first.delete(key); },
    /** What stands in that view now, at a place where nothing stood then. Ask twice with a pause in between: the second answer has only what stood still. */
    late(before = null) {
      const there = places(first.values()); // (did it stand there already, as another version?)
      /** Meters from the camera to the 500 m square of a detailed street ("tile:t-2_0"). */
      const square = (t) => { const id = /\/tile:t(-?\d+)_(-?\d+)/.exec(t.name), p = camera.matrixWorld.elements; return id ? Math.hypot(...[p[12] / 500 - id[1], p[14] / 500 - id[2]].map((v) => Math.max(-v, v - 1, 0) * 500)) : 0; };
      const shapes = new Map([...first.values()].map((t) => [t.o, t.shape]));
      const now = new Map([...look(camera)].filter(([key, t]) => !first.has(key) && !there(t) && square(t) <= NEAR_M));
      // The details of the houses near the player are built anew when the car has gone 20 m: a rival may push it that far while nobody drives.
      const from = camera.matrixWorld.elements, to = globalThis.__fcAirPhase.view.camera.matrixWorld.elements, pushed = Math.hypot(from[12] - to[12], from[14] - to[14]) > PUSHED_M;
      for (const [key, t] of now) if (t.shape && shapes.get(t.o)?.attributes.position?.array.length) { if (pushed) now.delete(key); else t.former = shapes.get(t.o); }
      return before ? new Map([...now].filter(([key]) => before.has(key))) : now;
    },
    /** [[name, share of the view, meters ahead, how many]] of those that are seen, the largest first. */
    seen(things, least = MIN_SHARE) { return table(camera, things, least); },
  };
}
