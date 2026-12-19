// Long-session page part (scenarios/long.mjs): counts of the things a long session can leak that the
// game's own info() does not show. It runs in the page after the bot, before the game's scripts, so every
// object the game makes is counted from the start.
//
//  - WebGL objects alive (made minus deleted): buffers, textures, programs, shaders, framebuffers,
//    renderbuffers, vertex arrays. The draw gate does not touch these: uploads still happen.
//  - Event listeners on window and document, by event type (added minus removed).
//  - Timers alive (intervals; timeouts that wait), blob URLs not revoked, ImageBitmaps not closed,
//    Workers alive, AudioNodes made, DOM nodes.
// view.extra.long gives all of them with the game's renderer.info memory and the city's tile counts.
/* global pt */
{
  const gl = { made: {}, gone: {} };
  const kinds = { Buffer: 'buffers', Texture: 'textures', Program: 'programs', Shader: 'shaders', Framebuffer: 'framebuffers', Renderbuffer: 'renderbuffers', VertexArray: 'vaos' };
  for (const C of [globalThis.WebGL2RenderingContext, globalThis.WebGLRenderingContext]) {
    if (!C) continue;
    for (const [type, key] of Object.entries(kinds)) {
      const make = C.prototype['create' + type], drop = C.prototype['delete' + type];
      if (make) C.prototype['create' + type] = function (...a) { gl.made[key] = (gl.made[key] ?? 0) + 1; return make.apply(this, a); };
      if (drop) C.prototype['delete' + type] = function (o, ...a) { if (o) gl.gone[key] = (gl.gone[key] ?? 0) + 1; return drop.call(this, o, ...a); };
    }
  }

  // Listeners on window and document (a listener added on each fare or race and never removed grows here).
  const listeners = new Map();
  const realAdd = EventTarget.prototype.addEventListener, realRemove = EventTarget.prototype.removeEventListener;
  const tracked = (t) => t === window || t === document || t === document.body;
  const keyOf = (t, type) => (t === window ? 'window' : t === document ? 'document' : 'body') + ':' + type;
  const seen = new WeakMap(); // fn -> Set of keys (the browser keeps one listener per target, type and function)
  EventTarget.prototype.addEventListener = function (type, fn, opts) {
    if (fn && tracked(this)) {
      const k = keyOf(this, type), capture = typeof opts === 'boolean' ? opts : Boolean(opts?.capture), id = k + (capture ? '/c' : '');
      let s = seen.get(fn); if (!s) seen.set(fn, (s = new Set()));
      if (!s.has(id)) { s.add(id); listeners.set(k, (listeners.get(k) ?? 0) + 1); }
      if (opts?.once) { /* (counted as live: once-listeners that never fire stay) */ }
    }
    return realAdd.call(this, type, fn, opts);
  };
  EventTarget.prototype.removeEventListener = function (type, fn, opts) {
    if (fn && tracked(this)) {
      const k = keyOf(this, type), capture = typeof opts === 'boolean' ? opts : Boolean(opts?.capture), id = k + (capture ? '/c' : '');
      const s = seen.get(fn);
      if (s?.delete(id)) listeners.set(k, (listeners.get(k) ?? 1) - 1);
    }
    return realRemove.call(this, type, fn, opts);
  };

  // Timers (over the bot's virtual clock: page.js wraps them first).
  const intervals = new Set(), timeouts = new Set();
  const setI = window.setInterval, setT = window.setTimeout, clear = window.clearTimeout;
  window.setInterval = (fn, ms, ...a) => { const id = setI(fn, ms, ...a); intervals.add(id); return id; };
  window.setTimeout = (fn, ms, ...a) => { let id = 0; id = setT((...b) => { timeouts.delete(id); if (typeof fn === 'function') fn(...b); }, ms, ...a); timeouts.add(id); return id; };
  window.clearTimeout = window.clearInterval = (id) => { intervals.delete(id); timeouts.delete(id); return clear(id); };

  const blobs = new Set();
  const makeUrl = URL.createObjectURL, revoke = URL.revokeObjectURL;
  URL.createObjectURL = (o) => { const u = makeUrl(o); blobs.add(u); return u; };
  URL.revokeObjectURL = (u) => { blobs.delete(u); return revoke(u); };

  const bitmaps = { made: 0, closed: 0 };
  if (globalThis.createImageBitmap) {
    const make = globalThis.createImageBitmap;
    // (counted when the decode gives a bitmap: a decode that fails makes none)
    globalThis.createImageBitmap = function (...a) { const p = make.apply(this, a); p.then(() => { bitmaps.made++; }, () => {}); return p; };
    const close = ImageBitmap.prototype.close;
    ImageBitmap.prototype.close = function () { bitmaps.closed++; return close.call(this); };
  }

  const workers = { made: 0, ended: 0 };
  if (globalThis.Worker) {
    const W = globalThis.Worker;
    globalThis.Worker = class extends W { constructor(...a) { super(...a); workers.made++; } terminate() { workers.ended++; return super.terminate(); } };
  }

  let audioNodes = 0;
  if (globalThis.AudioNode) {
    for (const name of ['createGain', 'createBufferSource', 'createOscillator', 'createBiquadFilter', 'createPanner', 'createStereoPanner', 'createMediaElementSource', 'createDynamicsCompressor', 'createConvolver', 'createDelay']) {
      const B = globalThis.BaseAudioContext?.prototype;
      const real = B?.[name];
      if (real) B[name] = function (...a) { audioNodes++; return real.apply(this, a); };
    }
  }


  // ---------------------------------------------------------------- three.js census (pt.trackThree)
  // The game's own three.js module (the same address gives the same module): from now on each new
  // geometry and texture is kept with the place in the game's code that made it (a WeakRef: the census
  // does not keep it alive), and each scene the renderer draws is known. The census counts, for each
  // place, the ones that are alive and not disposed, and how many of those no drawn scene holds.
  const three = { on: false, geos: [], texs: [], scenes: new Set(), error: null };
  const siteOf = () => {
    const lines = String(new Error().stack).split('\n').slice(2);
    const game = lines.filter((l) => /\/waterfront\/|\/src\//.test(l) && !/node_modules/.test(l)).slice(0, 3)
      .map((l) => l.replace(/^\s*at\s+/, '').replace(/https?:\/\/[^/]+/, '').replace(/\?[^:)]*/, '').replace(/:\d+\)?$/, ')').replace(/\)\)$/, ')'));
    return game.join(' < ') || '(three or the page)';
  };
  pt.trackThree = async () => {
    if (three.on) return true;
    try {
      const url = performance.getEntriesByType('resource').map((e) => e.name).find((n) => /\/node_modules\/\.vite\/deps\/three\.js(\?|$)/.test(n));
      if (!url) { three.error = 'no three.js module address (a built game bundles it)'; return false; }
      const T = await import(url);
      const seenGeo = new WeakSet();
      const set = T.BufferGeometry.prototype.setAttribute;
      T.BufferGeometry.prototype.setAttribute = function (...a) {
        if (!seenGeo.has(this)) { seenGeo.add(this); three.geos.push({ ref: new WeakRef(this), site: siteOf() }); }
        return set.apply(this, a);
      };
      const disposeGeo = T.BufferGeometry.prototype.dispose;
      T.BufferGeometry.prototype.dispose = function () { this.__ptDisposed = true; return disposeGeo.call(this); };
      const seenTex = new WeakSet();
      const desc = Object.getOwnPropertyDescriptor(T.Texture.prototype, 'needsUpdate');
      if (desc?.set) Object.defineProperty(T.Texture.prototype, 'needsUpdate', { ...desc, set(v) {
        if (v && !seenTex.has(this)) { seenTex.add(this); three.texs.push({ ref: new WeakRef(this), site: siteOf() }); }
        desc.set.call(this, v);
      } });
      const disposeTex = T.Texture.prototype.dispose;
      T.Texture.prototype.dispose = function () { this.__ptDisposed = true; return disposeTex.call(this); };
      // (the renderer updates each scene's matrices before it draws it; the game's album sets its own
      // scene.onBeforeRender, so that hook would miss the main scene)
      const known = new WeakSet(), update = T.Scene.prototype.updateMatrixWorld;
      T.Scene.prototype.updateMatrixWorld = function (...a) { if (!known.has(this)) { known.add(this); three.scenes.add(new WeakRef(this)); } return update.apply(this, a); };
      three.on = true;
      return true;
    } catch (error) { three.error = String(error?.message ?? error); return false; }
  };
  pt.threeCensus = (top = 25) => {
    if (!three.on) return { error: three.error ?? 'not tracking' };
    const inScene = new WeakSet(), texInScene = new WeakSet(), roots = new Set();
    for (const r of three.scenes) { const sc = r.deref(); if (!sc) { three.scenes.delete(r); continue; } if (roots.has(sc)) { three.scenes.delete(r); continue; } roots.add(sc); }
    for (const sc of roots) sc.traverse((o) => {
      if (o.geometry) inScene.add(o.geometry);
      for (const m of [o.material].flat()) if (m) for (const v of Object.values(m)) if (v?.isTexture) texInScene.add(v);
    });
    const count = (list, held) => {
      const sites = new Map(); let alive = 0, orphans = 0; const keep = [];
      for (const e of list) {
        const o = e.ref.deref();
        if (!o || o.__ptDisposed) continue;
        keep.push(e); alive++;
        const s = sites.get(e.site) ?? { alive: 0, orphan: 0 }; s.alive++;
        if (!held.has(o)) { s.orphan++; orphans++; }
        sites.set(e.site, s);
      }
      list.length = 0; list.push(...keep);
      return { alive, orphans, sites: [...sites].sort((a, b) => b[1].alive - a[1].alive).slice(0, top).map(([site, n]) => ({ site, ...n })) };
    };
    return { scenes: roots.size, geometries: count(three.geos, inScene), textures: count(three.texs, texInScene) };
  };

  const size = (x) => (Array.isArray(x) ? x.length : x && typeof x === 'object' ? Object.keys(x).length : x ?? null);
  const live = (k) => (gl.made[k] ?? 0) - (gl.gone[k] ?? 0);
  pt.views.long = (i) => ({
    gl: Object.fromEntries(Object.values(kinds).map((k) => [k, live(k)])),
    glMade: { ...gl.made },
    renderer: { ...(i.memory ?? {}) }, draws: i.draws ?? null, triangles: i.triangles ?? null,
    listeners: Object.fromEntries([...listeners].filter(([, n]) => n > 0).sort()),
    listenerTotal: [...listeners.values()].reduce((a, b) => a + Math.max(0, b), 0),
    intervals: intervals.size, timeouts: timeouts.size, blobUrls: blobs.size, bitmapsOpen: bitmaps.made - bitmaps.closed, bitmapsMade: bitmaps.made,
    workers: workers.made - workers.ended, audioNodes, domNodes: document.getElementsByTagName('*').length,
    city: { tiles: size(i.cityLoad?.tiles), far: size(i.cityLoad?.far), landmarks: size(i.cityLoad?.landmarks), drawn: size(i.cityLoad?.drawn) },
  });
}
