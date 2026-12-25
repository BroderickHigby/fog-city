// What of the street stands in the first view of a start, and what comes into that view later (reveal.mjs, rule "late").
// installStartView runs in the page. It reads the scene, so it needs no comparison of pictures: moving things never match.
//
// A thing comes late when it was not there as the picture began to go, stands still in two later looks, and is seen: it covers
// MIN_SHARE of the view, behind whatever stands in front of it. Not late are another version of the same thing at the same
// place, and the detailed streets more than NEAR_M away (the far city shows the same buildings until they come). Of one mesh that
// is built anew (the details of the nearest buildings), only what its former shape did not cover counts.

export function installStartView() {
  const NEAR_M = 450, SAME_M = 1, MIN_SHARE = 2e-4;
  /** What moves, shines or belongs to the race: it may come and go. */
  const MOVES = /\brace\b|traffic|park.life|crowd|walker|people|visitor|figure|pigeon|gull|bird|\bdog|boat|\bship\b|sail|streetcar|cable.?car|\btrain|air taxi|occupant|pickup|glow|smoke|spark|spray|wake|\bwater\b|atmosphere|\bsky|cloud|\bfog\b|\bcab\b|driver|\bfans\b/i;
  const round = (v) => Math.round(v * 10) / 10;
  const solid = (o) => [o.material].flat().some((m) => m?.visible && !m.transparent && m.depthWrite);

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
    const paint = (n, near = n > 0 ? -2 : 0) => { const m = new Paint({ fog: false, toneMapped: false, side: 2, polygonOffset: near < 0, polygonOffsetFactor: near, polygonOffsetUnits: near }); m.color.setRGB((n & 255) / 255, (n >> 8) / 255, 0); undo.push(() => m.dispose()); return m; };
    const black = paint(0), one = new Map();
    const pieceOf = (o, id) => { const g = new o.geometry.constructor(), { start, count } = o.getGeometryRangeAt(id); g.setAttribute('position', o.geometry.attributes.position); g.setIndex(o.geometry.index); g.setDrawRange(start, count); return g; };
    const add = (shape, material, matrix) => { const m = new Mesh(shape, material); m.matrixAutoUpdate = false; m.matrixWorldAutoUpdate = false; m.frustumCulled = false; m.matrixWorld.fromArray(matrix); added.push(m); };
    for (const [n, { o, i, matrix, piece, former }] of things.entries()) {
      if (i !== null) { add(piece === null ? o.geometry : pieceOf(o, piece), paint(n + 1), matrix); continue; }
      one.set(o, n + 1);
      if (former) add(former, paint(0, -4), o.matrixWorld.elements);
    }
    scene.traverse((o) => {
      if (!o.material) return;
      if (!o.isMesh || !solid(o)) set(o, 'visible', false); else { set(o, 'material', one.has(o) ? paint(one.get(o)) : black); if (o.isInstancedMesh) set(o, 'instanceColor', null); }
    });
    set(scene, 'background', null); set(scene, 'fog', null); set(renderer.shadowMap, 'autoUpdate', false); set(renderer.shadowMap, 'needsUpdate', false);
    const target = new Target(w, h), before = renderer.getRenderTarget(), px = new Uint8Array(w * h * 4), share = new Map();
    for (const m of added) { scene.add(m); m.updateMatrixWorld = () => {}; }
    renderer.setRenderTarget(target); renderer.clear(); renderer.render(scene, camera);
    renderer.readRenderTargetPixels(target, 0, 0, w, h, px);
    renderer.setRenderTarget(before); target.dispose(); scene.remove(...added);
    for (let i = 0; i < px.length; i += 4) { const n = px[i] + px[i + 1] * 256; if (n) share.set(n, (share.get(n) ?? 0) + 1 / (w * h)); }
    for (const back of undo.reverse()) back();
    return things.map((_, n) => share.get(n + 1) ?? 0);
  }

  let camera = null, first = null;
  return {
    /** Keep the view of this moment. */
    keep() { camera = globalThis.__fcAirPhase.view.camera.clone(); camera.matrixWorldAutoUpdate = false; first = look(camera); return first.size; },
    /** As if these things had not been there (a check of the test itself). */
    forget(pattern) { for (const [key, t] of first) if (pattern.test(t.name)) first.delete(key); },
    /** What stands in that view now, at a place where nothing stood then. Ask twice with a pause in between: the second answer has only what stood still. */
    late(before = null) {
      const stood = new Map(), cell = (x, z) => Math.floor(x / SAME_M) + ',' + Math.floor(z / SAME_M);
      for (const s of first.values()) (stood.get(cell(s.at[0], s.at[2])) ?? stood.set(cell(s.at[0], s.at[2]), []).get(cell(s.at[0], s.at[2]))).push(s);
      /** Did it stand there already, as another version? (At any height: a palm's trunk is one piece from far and many from close by.) */
      const there = ({ at: [x, , z], r }) => [-1, 0, 1].some((i) => [-1, 0, 1].some((k) => stood.get(cell(x + i * SAME_M, z + k * SAME_M))?.some((s) => Math.hypot(s.at[0] - x, s.at[2] - z) < SAME_M && r < s.r * 4)));
      /** Meters from the camera to the 500 m square of a detailed street ("tile:t-2_0"). */
      const square = (t) => { const id = /\/tile:t(-?\d+)_(-?\d+)/.exec(t.name), p = camera.matrixWorld.elements; return id ? Math.hypot(...[p[12] / 500 - id[1], p[14] / 500 - id[2]].map((v) => Math.max(-v, v - 1, 0) * 500)) : 0; };
      const shapes = new Map([...first.values()].map((t) => [t.o, t.shape]));
      const now = new Map([...look(camera)].filter(([key, t]) => !first.has(key) && !there(t) && square(t) <= NEAR_M));
      for (const t of now.values()) if (t.shape && shapes.get(t.o)?.attributes.position?.array.length) t.former = shapes.get(t.o);
      return before ? new Map([...now].filter(([key]) => before.has(key))) : now;
    },
    /** [[name, share of the view, meters ahead, how many]] of those that are seen, the largest first. */
    seen(things, least = MIN_SHARE) {
      const list = [...things.values()], out = new Map();
      seen(camera, list).forEach((share, n) => {
        const { name, d } = list[n], sum = out.get(name) ?? [name, 0, Infinity, 0];
        if (share) out.set(name, [name, sum[1] + share, Math.min(sum[2], Math.round(d)), sum[3] + 1]);
      });
      return [...out.values()].filter((row) => row[1] >= least).sort((a, b) => b[1] - a[1]);
    },
  };
}
