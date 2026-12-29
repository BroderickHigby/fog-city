// A model takes the place of a simpler one without a moment in which neither is drawn (2026-12-25).
//
// The gates leave a new model out until its programs and pictures are ready. What stood there was taken away as soon as the
// model's file was in: on a first visit the Ferry Building was then gone for seconds. Here the new model is prepared out of
// sight, then both are drawn for two pictures, and only then the old one goes (look-around.js createLeftOut).
import { NeverDepth } from 'three';
import { phase } from './ready.js';
import { SLOTS, waitForSurfaceMaps } from './texture-gate.js';
import { canWarm, warm } from '../load-time/warm.js';

/** Resolves when every program and picture of this model is ready; null when there is nothing to wait for. A picture that
 *  failed keeps nobody waiting: the renderer has its usual stand-in for it. */
export function prepareModel(body) {
  if (!body) return null;
  const maps = new Set();
  body.traverse(o => {
    if (!o.isMesh) return;
    for (const material of Array.isArray(o.material) ? o.material : [o.material]) {
      for (const slot of SLOTS) if (material[slot]?.isTexture) maps.add(material[slot]);
    }
  });
  const textures = waitForSurfaceMaps([...maps]);
  if (textures === true && !canWarm()) return null;
  return Promise.all([textures, warm(body)]);
}

/** `leave` takes the old version away, once `roots` (in the scene) are drawn whole. */
export function whenDrawn(roots, leave) {
  if (phase.leftOut) phase.leftOut.whenDrawn(roots, leave); else leave();
}

/** The same for parts that stand in the scene beside their old version from now on. `phase.coming` says which these are, for
 *  the test of the start (scripts/qa/waterfront/start-view.mjs). */
export function besideOld(parts, leave) {
  const known = phase.coming ??= new WeakSet();
  for (const o of parts) known.add(o);
  whenDrawn(parts, () => { for (const o of parts) known.delete(o); leave(); });
}

/** `model`, which its caller puts into the scene now, takes over once it is ready. Resolves when the old version is gone. */
export function takeOver(model, leave) {
  if (!phase.leftOut) { leave(); return Promise.resolve(); }
  model.visible = false;
  // (after the caller is done with it: its shadows and lights belong to its programs)
  return Promise.resolve().then(() => prepareModel(model)).catch(() => {}).then(() => new Promise((done) => {
    model.visible = true;
    whenDrawn([model], () => { leave(); done(); });
  }));
}

/** Draws these so that no pixel passes the depth test until the function it returns is called: their buffers, pictures and
 *  programs get ready. Around each draw, because bodies share their materials. (Not with the color mask: on a Mac it is a part of
 *  the program, which would be built a second time when the body is seen. In a reversed depth buffer "never" means "always".) */
function drawUnseen(roots) {
  const meshes = [], kept = new Map();
  for (const root of roots) root.traverse((o) => { if (o.isMesh) meshes.push(o); });
  const before = (r, s, c, g, material) => { if (material.depthTest && !kept.has(material) && !r?.capabilities?.reversedDepthBuffer) { kept.set(material, material.depthFunc); material.depthFunc = NeverDepth; } };
  const after = (r, s, c, g, material) => { if (kept.has(material)) material.depthFunc = kept.get(material); kept.delete(material); };
  const own = meshes.map((o) => [o, Object.hasOwn(o, 'onBeforeRender') && o.onBeforeRender, Object.hasOwn(o, 'onAfterRender') && o.onAfterRender]);
  for (const [o, was, then] of own) {
    o.onBeforeRender = was ? function (...a) { was.apply(this, a); before(...a); } : before;
    o.onAfterRender = then ? function (...a) { after(...a); then.apply(this, a); } : after;
  }
  return () => {
    for (const [o, was, then] of own) {
      if (was) o.onBeforeRender = was; else delete o.onBeforeRender;
      if (then) o.onAfterRender = then; else delete o.onAfterRender;
    }
  };
}

const UNASKED = 15;

/**
 * For bodies that come one by one and have a simpler version (people, cars, trees): must that one be drawn as well? Ask in each
 * frame that shows the body, with everything it is made of. True from the first time on, until two pictures had all of the
 * body. `again` is called then: a part that does not sort its bodies in every frame does it once more. `unseen`: until then the
 * body is drawn without leaving a mark, so that nobody sees two outlines of one person.
 */
export function createStandIns(again = () => {}, { unseen = false } = {}) {
  const whole = new WeakSet(), coming = new WeakSet(), hidden = new WeakMap();
  const reveal = (body) => { hidden.get(body)?.(); hidden.delete(body); };
  return (body, ...rest) => {
    if (whole.has(body)) { reveal(body); return false; }
    if (!coming.has(body)) {
      let asked = false;
      coming.add(body);
      if (unseen && phase.leftOut) hidden.set(body, drawUnseen([body, ...rest]));
      besideOld([body, ...rest], () => {
        whole.add(body);
        // (it is seen from the next question on: the simpler one goes in that step. People farther away are asked about in every
        // few pictures only, so the body waits. When nobody asks any more, it is seen after UNASKED pictures)
        let left = UNASKED;
        const wait = () => { if (left-- > 0) globalThis.requestAnimationFrame?.(wait); else reveal(body); };
        if (hidden.has(body)) wait();
        if (asked) again();
      });
      asked = true;
    }
    return !whole.has(body);
  };
}
