// Cars that appear or vanish in view (2026-12-24, owner: "the cars just disappear and pop in at will"). Injected by
// car-pops.mjs before the page's own code.
//
// Every frame it lists the car bodies that were really drawn in the main picture: it wraps the outermost draw call and
// counts the WebGL calls behind it, so a body that a loading gate holds back, a body out of range and a car that left
// the street all count as not drawn. A body counts by its paint; the kinds are told apart by the object that drew it.
// A car that was drawn in one frame and not in the next, though its place is still in the view, vanished; one drawn
// where the view of the frame before was empty appeared. window.__popMeter.events holds them with the eye and the
// place, and car-pops.mjs then leaves out those that stood behind a house or a hill.
// With window.__popDry the draws are counted and not sent: the picture stays black and a drive runs in the cloud.
(() => {
  let draws = 0;
  const P = WebGL2RenderingContext.prototype;
  for (const k of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'drawRangeElements']) {
    const native = P[k];
    P[k] = function (...a) { draws++; if (!window.__popDry) return native.apply(this, a); };
  }
  const getExtension = P.getExtension, wrapped = new WeakSet();
  P.getExtension = function (name) {
    const ext = getExtension.call(this, name);
    if (name === 'WEBGL_multi_draw' && ext && !wrapped.has(ext)) {
      wrapped.add(ext);
      for (const k of ['multiDrawElementsWEBGL', 'multiDrawArraysWEBGL', 'multiDrawElementsInstancedWEBGL', 'multiDrawArraysInstancedWEBGL']) {
        const native = ext[k].bind(ext);
        ext[k] = (...a) => { draws++; if (!window.__popDry) return native(...a); };
      }
    }
    return ext;
  };
  const LAYERS = /^(traffic:distance|parked:distance|street-life:cars|street-life:plain-cars)$/, PAINT = /^(paint|street-life:real-paint)$/;
  const events = [], tracks = new Set();
  let on = false, frame = 0, simT = 0, seen = [], kit = null, before = null, gone = [];
  /** Share of a body that is drawn at this distance: a layer that dissolves its cars says so (userData.fade: [from, to]). */
  const share = (fade, d) => { if (!fade) return 1; const t = Math.min(1, Math.max(0, (d - fade[0]) / (fade[1] - fade[0]))); return 1 - t; };
  const kindOf = (o) => {
    if (LAYERS.test(o.name)) return o.name;
    if (/real-car/.test(o.name)) return 'street-life:real';
    if (o.isInstancedMesh) return /race-pack/.test(o.parent?.name ?? '') ? 'race:pack' : 'parked:near';
    for (let p = o; p; p = p.parent) { if (p.name === 'traffic') return 'traffic:near'; if (/^race-(rival|grid)/.test(p.name)) return 'race:rival'; }
    return 'other';
  };
  const attach = () => {
    kit = window.__fcFrameTest;
    if (!kit || !globalThis.__fcAirPhase?.view?.camera) { setTimeout(attach, 100); return; }
    const { renderer, scene } = kit, ask = renderer.renderBufferDirect;
    let V = null, M = null;
    const note = (kind, o, x, y, z, of = o) => seen.push({ kind, x, y, z, of, fade: o.userData.fade ?? null });
    /** A rival's own group: all its parts count at its place. */
    const rivalOf = (o) => { let p = o; while (p && !/^race-(rival|grid)/.test(p.name)) p = p.parent; return p; };
    /** The rival of the pack that a drawn part belongs to: a batch draws the parts of many cars, each car has a group with its key. */
    const packCar = (v) => {
      let best = null, least = 3;
      for (const o of scene.children) if (o.visible && /^race-rival:race:/.test(o.name)) { const d = Math.hypot(o.position.x - v.x, o.position.z - v.z); if (d < least) { least = d; best = o; } }
      return best;
    };
    /** A street car's own group: its near bodies count by it, at the place its distance body has too. */
    const rootOf = (o) => { let p = o; while (p.parent && p.parent.name !== 'traffic') p = p.parent; return p.parent ? p : null; };
    renderer.renderBufferDirect = function (camera, sc, geometry, material, object, group) {
      const was = draws, out = ask.call(this, camera, sc, geometry, material, object, group);
      if (!on || sc !== scene || draws === was || camera !== globalThis.__fcAirPhase.view.camera) return out;
      const layer = LAYERS.test(object.name);
      if (!layer && !PAINT.test(material?.name ?? '')) return out;
      V ??= camera.position.clone(); M ??= object.matrixWorld.clone();
      if (object.isBatchedMesh) {
        const info = object._instanceInfo;
        for (let i = 0; i < info.length; i++) if (info[i].active && info[i].visible) { object.getMatrixAt(i, M); note(object.name, object, M.elements[12], M.elements[13] + .7, M.elements[14]); }
        return out;
      }
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      const kind = kindOf(object);
      if (kind === 'other') return out;
      if (object.isInstancedMesh) {
        for (let i = 0; i < object.count; i++) { object.getMatrixAt(i, M); geometry.boundingBox.getCenter(V).applyMatrix4(M).applyMatrix4(object.matrixWorld); const own = kind === 'race:pack' ? packCar(V) : null; if (own) note(kind, object, own.position.x, own.position.y + .7, own.position.z, own); else note(kind, object, V.x, V.y, V.z); }
      } else if (kind === 'traffic:near' && rootOf(object)) {
        const root = rootOf(object), e = root.matrixWorld.elements; note(kind, object, e[12], e[13] + .7, e[14], root);
      } else if (kind === 'race:rival') {
        const root = rivalOf(object), e = root.matrixWorld.elements; note(kind, object, e[12], e[13] + .7, e[14], root);
      } else { geometry.boundingBox.getCenter(V).applyMatrix4(object.matrixWorld); note(kind, object, V.x, V.y, V.z); }
      return out;
    };
    window.__popMeter.ready = true;
  };
  setTimeout(attach, 100);
  const project = (m, x, y, z) => { const e = m, w = e[3] * x + e[7] * y + e[11] * z + e[15]; return w <= 0 ? null : [(e[0] * x + e[4] * y + e[8] * z + e[12]) / w, (e[1] * x + e[5] * y + e[9] * z + e[13]) / w]; };
  const inView = (m, p, edge = .96) => { const n = project(m, p.x, p.y, p.z); return Boolean(n) && Math.abs(n[0]) < edge && Math.abs(n[1]) < edge; };
  // Two draws of one car (its parts, or two forms of it at a change) or two cars side by side? Cars of different parts of the
  // game are never one, nor are two pieces of one layer; else a car that passes another one counted as gone for a moment.
  const part = (kind) => kind.split(':')[0];
  const oneCar = (c, s) => {
    if (part(c.kinds[0]) !== part(s.kind)) return false;
    // (a race car is one group or one batch at a time: the car beside it, door to door in the pack, is another one)
    const near = c.of === s.of || part(s.kind) === 'race' ? .5 : s.kind.startsWith('traffic') ? .8 : 2.2;
    return Math.abs(c.x - s.x) < near && Math.abs(c.z - s.z) < near;
  };
  /** After each frame of the game: compare what was drawn with the frame before. dt: the game's time of that frame. */
  function close(dt) {
    const cam = globalThis.__fcAirPhase.view.camera, m = cam.projectionMatrix.clone().multiply(cam.matrixWorldInverse).elements;
    const eye = [cam.matrixWorld.elements[12], cam.matrixWorld.elements[13], cam.matrixWorld.elements[14]];
    const perM = cam.projectionMatrix.elements[5] * kit.renderer.domElement.height / 2, player = window.__waterfront.info().car;
    const cars = [];
    for (const s of seen) {
      if (Math.hypot(s.x - player.x, s.z - player.z) < 1) continue; // (the player's own; one passed door to door counts)
      const same = cars.find((c) => oneCar(c, s));
      if (same) { if (!same.kinds.includes(s.kind)) same.kinds.push(s.kind); same.fade = same.fade && s.fade; } else cars.push({ x: s.x, y: s.y, z: s.z, kinds: [s.kind], of: s.of, fade: s.fade });
    }
    seen = []; frame++; simT += dt;
    if (before) {
      // (how far a car can get in one frame: a race car with its boost passes 70 m/s, a street car stays under 28)
      const left = new Set(tracks), reach = (kind) => 2.6 + (part(kind) === 'race' ? 90 : 28) * dt;
      const fresh = [];
      const meet = (c, within) => {
        let best = null, least = within;
        for (const t of left) { const px = t.x + t.vx * dt, pz = t.z + t.vz * dt, d = Math.min(Math.hypot(px - c.x, pz - c.z), Math.hypot(t.x - c.x, t.z - c.z)); if (d < least) { least = d; best = t; } }
        if (!best) return false;
        left.delete(best);
        if (dt > 0) { best.vx = (c.x - best.x) / dt; best.vz = (c.z - best.z) / dt; }
        Object.assign(best, c); best.age++;
        return true;
      };
      // (first the cars that are where they are looked for: else a new car at the end of a parked row takes its neighbor's
      // track, that one the next, and the last of the row counts as new)
      for (const c of cars.filter((it) => !meet(it, .6))) if (!meet(c, reach(c.kinds[0]))) fresh.push(c);
      const say = (what, c, view) => {
        const d = Math.hypot(c.x - eye[0], c.y - eye[1], c.z - eye[2]);
        const ev = { what, frame, t: +simT.toFixed(2), kinds: c.kinds, d: Math.round(d), px: +(1.5 * perM / d).toFixed(1), share: +share(c.fade, d).toFixed(2), x: +c.x.toFixed(1), y: +c.y.toFixed(1), z: +c.z.toFixed(1), eye: (view ?? eye).map((v) => +v.toFixed(1)), moving: Math.hypot(c.vx ?? 0, c.vz ?? 0) > 1 };
        events.push(ev); return ev;
      };
      for (const c of fresh) {
        const back = gone.find((g) => Math.hypot(g.x - c.x, g.z - c.z) < 3 + 28 * (simT - g.t) * (g.ev.moving ? 1 : 0));
        if (back) { gone.splice(gone.indexOf(back), 1); back.ev.backFrames = frame - back.ev.frame; back.ev.backS = +(simT - back.t).toFixed(2); }
        else if (inView(before.m, c) && inView(m, c)) say('appear', c, before.eye);
        tracks.add(Object.assign(c, { vx: 0, vz: 0, age: 0 }));
      }
      for (const t of left) {
        tracks.delete(t);
        const p = { ...t, x: t.x + t.vx * dt, z: t.z + t.vz * dt };
        if (inView(m, p) && inView(before.m, t)) gone.push({ x: p.x, z: p.z, t: simT, ev: say('vanish', p) });
      }
      gone = gone.filter((g) => simT - g.t < 6);
    } else for (const c of cars) tracks.add(Object.assign(c, { vx: 0, vz: 0, age: 0 }));
    before = { m, eye };
    return cars.length;
  }
  window.__popMeter = { events, ready: false, start() { on = true; before = null; tracks.clear(); seen = []; }, stop() { on = false; }, close, info: () => ({ frame, simT, tracks: tracks.size }),
    /** The cars drawn in the last frame. */
    cars: () => [...tracks].map(({ x, y, z, kinds }) => ({ x, y, z, kinds })) };
})();
