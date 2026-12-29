// Postcard hold: runs in the game page before any game code (Playwright addInitScript), only when the
// URL has postcard=1. It makes two page loads of the same build draw the same picture. It changes nothing
// in the game's files: it only fixes what the page reads from the outside world.
//
// - Math.random: the seeded sequence of the game's own capture.mjs (seed 614239).
// - Wall clock: new Date() and Date.now() read 2026-06-21 13:10 (the landmark clock hands read it).
// - performance.now(): a frame clock, 1/60 s for each animation frame and still within a frame. Work the
//   game spreads over frames by a time budget (tiles, street detail, culling cells, grass) then runs in
//   the same order on every load, whatever the machine's speed, and the wet-road mirror's frame-time
//   governor never steps down. hold() stops it at a fixed time for the shot.
// - The GPU timer extension is hidden (the wet-road governor's other input is GPU time).
// - Game time: window.__waterfront.film({ clock: true }) from the first frame (the game's own ?perf
//   hook), so every frame gets 0 s: people, traffic, boats, clouds and the sky hold still.
// - Shader time stays fixed for stills. A postcardFilm page advances wind and traffic with the film clock.
//
// window.__postcard: { scene, renderer, frames, hold(), release(), move(pose), cull(), hide(patterns), show(names), names(), wait(n), steady(n) }.
(() => {
  const params = new URLSearchParams(location.search);
  if (params.get('postcard') !== '1') return;
  const film = params.get('postcardFilm') === '1';
  let state = 614239;
  Math.random = () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296);

  const RealDate = Date;
  const marks = { start: RealDate.now() };
  const FIXED_MS = new RealDate(2026, 5, 21, 13, 10, 0).getTime();
  class HeldDate extends RealDate {
    constructor(...args) { if (args.length) super(...args); else super(FIXED_MS); }
    static now() { return FIXED_MS; }
  }
  window.Date = HeldDate;

  // (shot k of a page holds the clock at (k + 1) x 600 s; release() lets it run on from there)
  const FRAME_MS = 1000 / 60, HELD_MS = 600000;
  let frames = 0, offset = 1000, heldAt = null, shots = 0;
  performance.now = () => heldAt ?? offset + frames * FRAME_MS;
  const raf = window.requestAnimationFrame.bind(window);
  const clock = () => { frames++; raf(clock); };
  raf(clock);

  const getExtension = WebGL2RenderingContext.prototype.getExtension;
  WebGL2RenderingContext.prototype.getExtension = function (name) {
    return /disjoint_timer_query/i.test(name) ? null : getExtension.call(this, name);
  };

  let timeHeld = false;
  const fixTime = (uniform) => { Object.defineProperty(uniform, 'value', { configurable: true, get: () => 60, set() {} }); timeHeld = true; };
  // The built site has no /src modules: there the shared fcTime uniform is found in the drawn materials'
  // compiled uniforms (every material holds the same object, src/render/materials.ts fcUniforms).
  const fromDrawn = () => {
    const { scene, renderer } = seen;
    if (!scene || !renderer?.properties) return null;
    let found = null;
    scene.traverse((o) => {
      if (found || !o.material) return;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        const u = m && renderer.properties.get(m)?.uniforms?.fcTime;
        if (u) { found = u; break; }
      }
    });
    return found;
  };
  const holdShaderTime = () => {
    const u = fromDrawn();
    if (u) { fixTime(u); return Promise.resolve(); }
    return import('/src/render/materials.ts').then(({ fcUniforms }) => fixTime(fcUniforms.fcTime)).catch(() => {});
  };

  // three.js announces each renderer to __THREE_DEVTOOLS__; the drawn scene is the one the renderer
  // draws to the screen with a perspective camera.
  const seen = { scene: null, renderer: null, camera: null };
  let hidePatterns = [];
  const shown = new Map();
  const applyHide = () => {
    if (!hidePatterns.length || !seen.scene) return;
    seen.scene.traverse((o) => { if (o.visible && o.name && hidePatterns.some((t) => t.test(o.name))) o.visible = false; });
  };
  const devtools = new EventTarget();
  devtools.addEventListener('observe', (e) => {
    const o = e.detail;
    if (!o?.isWebGLRenderer || seen.renderer) return;
    seen.renderer = o;
    marks.renderer = RealDate.now() - marks.start;
    if (!film) holdShaderTime();
    const render = o.render;
    o.render = function (scene, camera) {
      if (!this.getRenderTarget() && camera?.isPerspectiveCamera && scene?.isScene) {
        seen.scene = scene; seen.camera = camera;
        if (hidePatterns.length) applyHide();
      }
      return render.call(this, scene, camera);
    };
  });
  window.__THREE_DEVTOOLS__ = devtools;

  let api = null;
  Object.defineProperty(window, '__waterfront', {
    configurable: true,
    get: () => api,
    set(value) { api = value; marks.world = RealDate.now() - marks.start; try { value?.film?.({ clock: true, scenery: film }); } catch {} },
  });

  window.__postcard = {
    get scene() { return seen.scene; },
    get renderer() { return seen.renderer; },
    get frames() { return frames; },
    /** Real milliseconds from the page start to the renderer and to the loaded world. */
    get marks() { return { renderer: marks.renderer, world: marks.world }; },
    get timeHeld() { return timeHeld; },
    /** Stop the frame clock at a fixed time (call once the city has settled): (k + 1) x 600 s for the page's shot k. */
    async hold() {
      heldAt = HELD_MS * ++shots;
      if (!film && !timeHeld) await holdShaderTime();
      return timeHeld ? 'held' : 'clock held; shader time not held';
    },
    /** Let the frame clock run on from the held time (before the page moves to its next view). */
    release() { if (heldAt !== null) { offset = heldAt - frames * FRAME_MS; heldAt = null; } },
    /** Move the review camera (main.js reviewPose) and undo the last view's show(). */
    move(pose) {
      for (const [o, v] of shown) o.visible = v;
      shown.clear();
      return window.__waterfront?.reviewPose?.(pose) ?? false;
    },
    /**
     * The culling's detail pass lists the scene's meshes every 120 frames: list them now, so meshes
     * that came in since are culled in the next frame. Returns false when the culling has no such pass.
     */
    async cull() {
      try {
        const registry = seen.scene?.userData?.fcPassCull ?? (await import('/src/render/pass-cull.ts')).passCullFor(seen.scene);
        const detail = registry?.detail;
        if (!detail || !('refreshedAt' in detail)) return false;
        detail.refreshedAt = -Infinity;
        return true;
      } catch { return false; }
    },
    /**
     * Keep every object whose name matches a pattern hidden, on every frame from now on (a string
     * matches a name prefix; "/.../" is a regular expression). Returns the count per pattern.
     */
    hide(patterns) {
      hidePatterns = patterns.map((p) => (p.startsWith('/') ? new RegExp(p.slice(1, -1)) : { test: (n) => n.startsWith(p) }));
      const out = {};
      seen.scene?.traverse((o) => {
        if (!o.name) return;
        const i = hidePatterns.findIndex((t) => t.test(o.name));
        if (i >= 0) out[patterns[i]] = (out[patterns[i]] ?? 0) + 1;
      });
      applyHide();
      return out;
    },
    /** Make named objects visible (for example the race turn boards outside a race). */
    show(names) {
      const out = {};
      seen.scene?.traverse((o) => { if (o.name && names.includes(o.name)) { shown.set(o, o.visible); o.visible = true; out[o.name] = (out[o.name] ?? 0) + 1; } });
      return out;
    },
    /** Names of the scene's objects with their counts (to find what to hide). */
    names(depth = 3) {
      const out = {};
      const walk = (o, d) => { if (o.name) out[o.name] = (out[o.name] ?? 0) + 1; if (d < depth) for (const c of o.children) walk(c, d + 1); };
      if (seen.scene) walk(seen.scene, 0);
      return out;
    },
    /** Wait for n animation frames. */
    wait: (n = 1) => new Promise((resolve) => { let k = 0; const f = () => (++k >= n ? resolve() : raf(f)); raf(f); }),
    /** Wait until the drawn triangle and draw counts have not changed for `n` frames in a row (at most `max` frames). */
    steady: (n = 20, max = 600) => new Promise((resolve) => {
      let last = '', same = 0, k = 0;
      const f = () => {
        const i = window.__waterfront?.info(), key = i ? i.triangles + ':' + i.draws : '';
        same = key && key === last ? same + 1 : 0; last = key; k++;
        if (same >= n || k >= max) resolve({ frames: k, steady: same >= n }); else raf(f);
      };
      raf(f);
    }),
  };
})();
