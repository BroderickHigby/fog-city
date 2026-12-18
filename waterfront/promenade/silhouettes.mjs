// The two hip morphs widen the local adult's pelvis faster than the upper
// legs. Blend less of both before the promenade builds its shared VAT rows.
export function shapeSilhouettes(meta) {
  const variants = meta.variants.map(v => {
    if (v.model !== 'adult' || v.id !== 'local') return v;
    return { ...v, weights: { ...v.weights, build_heavy: .35, curvy: .1 } };
  });
  return { ...meta, variants };
}

// At the usual 56° chase view, retain the existing distances. A zoom lens
// makes a distant walker as large on screen as somebody close to the camera.
const chaseTan = Math.tan(28 * Math.PI / 180);
export function portraitScale(camera) {
  return camera?.isPerspectiveCamera ? Math.max(1, camera.projectionMatrix.elements[5] * chaseTan) : 1;
}
