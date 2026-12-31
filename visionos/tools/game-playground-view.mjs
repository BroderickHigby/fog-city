// The web game's own playground markers in Node: waterfront/playground/view.js (a page file, but
// one that needs only three.js and, for each marker's badge, a canvas) made as playground/index.js
// makes it, `createPlaygroundView(scene, ground)` with `addMarker` for each thing to do, and moved
// as index.js moves it each frame, `view.update(dt, camera.position, { active, hidden, targetAt, quiet })`.
//
// export-scene.mjs takes the pieces' shapes and paint from it (playground.fcm), export-reference.mjs
// records what it draws frame by frame for the Swift tests (PlaygroundTests holds the kit's
// PlaygroundMarks to it). The badges' pictures are not drawn here (a canvas whose drawing goes
// nowhere, given at the start and, since view.js draws each picture when its badge first shows, at
// each update): capture-playground-badges.mjs takes them from the same code in a browser.
import * as T from 'three';
import { createPlaygroundView } from '../../waterfront/playground/view.js';
import { KINDS } from '../../waterfront/playground/challenges.mjs';

/** A 2D context that takes every call and draws nothing; text is 20 px a letter wide. */
function blankContext() {
  return new Proxy({}, {
    get(target, key) {
      if (key in target) return target[key];
      if (key === 'measureText') return (s) => ({ width: String(s).length * 20 });
      return () => {};
    },
    set(target, key, value) { target[key] = value; return true; },
  });
}

/** `fn` with a stand-in document whose canvases draw nowhere (view.js badgeTexture makes one a marker, when its badge first shows). */
function withCanvas(fn) {
  const had = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const document = { createElement: () => { const ctx = blankContext(); return { width: 300, height: 150, getContext: () => ctx }; } };
  Object.defineProperty(globalThis, 'document', { value: document, configurable: true, writable: true });
  try { return fn(); } finally { if (had) Object.defineProperty(globalThis, 'document', had); else delete globalThis.document; }
}

/**
 * view.js made with `ground(x, z)` and a marker for each of `markers` ({ id, kind, name, x, z }, as
 * the drive core's playgroundInfo lists them). Returns `update(dt, eye, shown)` (view.js's own),
 * the view's pieces (each marker's group, beam (light-beam.js), ring and badge; the target's beam
 * and ring) and `drawn()`.
 *
 * `drawn()` after an update: what the view shows, as the app must show it. Each marker: whether it
 * shows; its badge's size (w, h), its height over the marker and whether it shows; its beam's width
 * across and its strength (light-beam.js's opacity uniform), or null while it is not drawn; its
 * ring's opacity. The target: whether it shows, where, its beam (or null) and its ring's opacity.
 * The zone: its centre, height and radii, or null.
 */
export function gamePlaygroundView(markers, ground) {
  const scene = new T.Scene();
  const view = withCanvas(() => {
    const v = createPlaygroundView(scene, ground);
    for (const m of markers) v.addMarker({ id: m.id, kind: m.kind, name: m.name, start: { x: m.x, z: m.z } });
    return v;
  });
  const root = scene.children.find((o) => o.name === 'playground');
  if (!root) throw new Error('waterfront/playground/view.js has no playground group now (update visionos/tools/game-playground-view.mjs)');
  const pieces = new Map();
  for (const m of markers) {
    const g = root.children.find((o) => o.name === 'playground-marker:' + m.id);
    const meshes = g?.children.filter((o) => o.isMesh) ?? [];
    const of = (type, test) => meshes.find((o) => o.geometry.type === type && test(o));
    const piece = { g, beam: of('CylinderGeometry', (o) => o.material.isShaderMaterial && o.material.uniforms?.opacity && o.material.uniforms?.color), ring: of('RingGeometry', () => true), badge: g?.children.find((o) => o.isSprite) };
    for (const [name, p] of Object.entries(piece)) if (!p) throw new Error(`waterfront/playground/view.js: a marker has no ${name} now (update visionos/tools/game-playground-view.mjs)`);
    pieces.set(m.id, piece);
  }
  const target = root.children.find((o) => o.isGroup && !o.name.startsWith('playground-marker:'));
  const [targetBeam, targetRing] = target?.children ?? [];
  if (!(targetBeam?.geometry.type === 'CylinderGeometry' && targetBeam.material.isShaderMaterial && targetRing?.geometry.type === 'RingGeometry' && target.children.length === 2))
    throw new Error('waterfront/playground/view.js: the target is not a beam and a ring now (update visionos/tools/game-playground-view.mjs)');
  const zoneNow = () => root.children.find((o) => o.isMesh && o.geometry.type === 'RingGeometry') ?? null;
  return {
    view, scene, root, pieces, target: { group: target, beam: targetBeam, ring: targetRing },
    // (since Dec 30 view.js draws a badge's picture the first time the badge shows, one a frame: the canvas stands in then too)
    update: (dt, eye, shown) => withCanvas(() => view.update(dt, eye, shown)),
    setZone: (center, radius, colour) => view.setZone(center, radius, colour),
    drawn() {
      const out = { markers: {}, target: null, zone: null };
      for (const [id, p] of pieces) {
        out.markers[id] = p.g.visible
          ? { shown: true, badge: [p.badge.scale.x, p.badge.scale.y], badgeUp: p.badge.position.y, badgeShown: p.badge.visible, beam: beamOf(p.beam), ring: p.ring.material.opacity }
          : { shown: false };
      }
      if (target.visible) out.target = { at: target.position.toArray(), beam: beamOf(targetBeam), ring: targetRing.material.opacity };
      const zone = zoneNow();
      if (zone) out.zone = { at: zone.position.toArray(), inner: zone.geometry.parameters.innerRadius, outer: zone.geometry.parameters.outerRadius, colour: '#' + zone.material.color.getHexString(), opacity: zone.material.opacity };
      return out;
    },
  };
}

/** A beam as drawn: [its width across, its strength], or null while it is not drawn. */
const beamOf = (beam) => (beam.visible ? [beam.scale.x, beam.material.uniforms.opacity.value] : null);

export { KINDS };
