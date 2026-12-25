// New programs of the shadow pass, a few a frame (air-perf, 2026-12-24).
//
// three.js draws the casters with depth materials it makes itself, and it builds such a program at the caster's first draw.
// The shader gate sees only the picture's own pass, so a drive into a new part of the city built them all in one frame,
// and the page stopped for them. Here a caster that may need a new program waits while the graphics process is behind
// (first-draw-pace.mjs), and after one new program the others wait for the next frame. Its shadow comes a few frames late.

/** A caster is not left out for longer than this because the graphics process is behind. Still one a frame: after a long stop
 * all that wait are over the limit together, and thirteen came in one frame (his start on Bay Street, 2.1 s). */
export const SHADOW_WAIT_MS = 2000;

/** What decides, with the material, which program three takes for a caster. */
export const casterKind = (object, material) => {
  const g = object.geometry;
  return (object.isInstancedMesh ? 1 : 0) | (object.isBatchedMesh ? 2 : 0) | (object.isSkinnedMesh ? 4 : 0) | (object.instanceColor ? 8 : 0)
    | (material.map ? 16 : 0) | (material.alphaMap ? 32 : 0) | (material.alphaTest > 0 ? 64 : 0) | (g?.morphAttributes?.position ? 128 : 0)
    | (g?.attributes?.color ? 256 : 0) | (g?.attributes?.uv1 ? 512 : 0) | (g?.attributes?.normal ? 1024 : 0) | (material.side << 11);
};

/**
 * draw(object, material, go) runs go() or leaves a caster out that knows() does not know, and returns whether it was drawn. programs() is the number of
 * programs three holds; behind() and note() come from the pace. frame() runs once a frame.
 */
export function createShadowGate({ programs, behind, note, now = () => performance.now(), waitMs = SHADOW_WAIT_MS }) {
  const known = new WeakMap(); // material -> the kinds of caster it has drawn
  const since = new WeakMap(); // material -> when one of its casters was left out first
  const stats = { made: 0, held: 0 };
  let here = 0;
  return {
    stats,
    frame() { here = 0; },
    /** A caster like this one was drawn before (most of them, each frame). */
    knows: (object, material) => known.get(material)?.has(casterKind(object, material)) === true,
    /** For one that knows() denies. */
    draw(object, material, go) {
      const kind = casterKind(object, material), kinds = known.get(material);
      const hold = here > 0 || behind(), first = since.get(material);
      if (hold && first === undefined) since.set(material, now());
      if (here > 0 || (hold && (first === undefined || now() - first < waitMs))) { stats.held++; return false; }
      const before = programs();
      go();
      if (programs() > before) { here++; stats.made++; note(); }
      if (kinds) kinds.add(kind); else known.set(material, new Set([kind]));
      since.delete(material);
      return true;
    },
  };
}
