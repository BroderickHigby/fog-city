// Route lane stripes at the two corrected junctions. addRoadMarkings (../markings.js) paints
// each route street's lane lines from 12 m after its start to 12 m before its end. The
// corrected northbound edges meet in the middle of each junction box, so those 12 m end inside
// the box, over the crosswalk and the stop bar. This removes every stripe with a corner inside
// a corrected junction patch, so the lines stop at the stop bar and start again after the far
// crosswalk. Stripes elsewhere are kept byte for byte.
import { junctionPatches, inPatch } from './curbs.mjs';

/**
 * Remove the stripes inside the patches from one addRoadMarkings mesh geometry (four vertices
 * and six indices per stripe). The junction paint after `userData.stripeIndices` belongs in the box and stays. Returns the number removed.
 */
export function clipStripes(geometry, patches = junctionPatches()) {
  const pos = geometry.getAttribute('position'), index = geometry.getIndex();
  if (!pos || !index || index.count % 6) return 0;
  const keep = [], stripes = geometry.userData?.stripeIndices ?? index.count;
  let removed = 0;
  for (let i = 0; i < index.count; i += 6) {
    const first = index.getX(i), corners = [0, 1, 2, 3].map((k) => [pos.getX(first + k), pos.getZ(first + k)]);
    if (i < stripes && corners.some(([x, z]) => inPatch(patches, x, z))) { removed++; continue; }
    for (let k = 0; k < 6; k++) keep.push(index.getX(i + k));
  }
  if (removed) geometry.setIndex(keep);
  return removed;
}
