// Metres from the model origin to the outermost lower bark, rounded up
// across all three GLB levels. Keep placement synchronous before models load.
// clearance.spec-node.mjs checks these envelopes against the shipped files.
export const TRUNK = Object.freeze({ round: .41, spreading: .44, upright: .33, cypress: .48, pine: .58 });

const measured = {
  'upright-broadleaf': [4.2, TRUNK.upright],
  'spreading-broadleaf': [5.5, TRUNK.spreading],
  'london-plane': [7.2, .23],
  'southern-magnolia': [4.2, .70],
};

// Match street-trees.ts and FoliageLayer.update. Bound every possible variant
// in each family, including the provisional generated model at startup.
export function streetTrunkRadius([, x, z, cls, height, width, diameter, depth], classes) {
  const form = classes[cls];
  if (form === 'palm' || form === 'fan-palm') {
    const girth = diameter ? diameter / .40 : form === 'fan-palm' ? 1.6 : .8 + Math.min(1.6, height / 12);
    return .34 * girth + .06; // root flare and maximum lean over the 1 m base
  }
  const conifer = form === 'conifer';
  const sy = Math.max(.35, height / (conifer ? 10.5 : 6.6));
  const model = measured[form];
  const radius = model ? model[1] : conifer ? TRUNK.pine : TRUNK.spreading;
  const sx = model && width ? width / model[0] : sy;
  const crown = .5 + .5 * Math.sin(x * .17 + z * .31);
  const span = model && depth ? Math.max(sx, depth / model[0])
    : sx * Math.max(.88 + crown * .24, 1.10 - crown * .20);
  // Only fitted trees can be narrow enough to trigger wood thickening.
  return radius * Math.max(span, Math.min(1.45 * span, .6 * sy));
}

export function clearStreetTree(clear, row, classes) {
  return clear(row[1], row[2], row[4], row[6], streetTrunkRadius(row, classes));
}
