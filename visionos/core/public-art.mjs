// The public art beside the course, as the web game keeps it (waterfront/public-art): what the cab
// and the race's cars meet of it, and which of its models the game shows from where the viewer is.
//
// The slice brings the game's own numbers (tools/export-slice.mjs publicArtRecord: createPublicArt
// run on the whole city): its level-of-detail radii (index.js BUDGET.high), the two sculptures'
// anchors and solid circles (index.js `solids`, geometry.mjs solidCircles), and for each work of
// the loop gallery within the drive's sight its place and the contact circles loop-gallery.js
// cuts from its far model at bumper, door and shoulder height (contactCircles, which needs
// three.js). The choices here are the game's: index.js nearby and update, and loop-gallery.js
// nearby and update, with geometry.mjs's lodLevel and lineDistance and the ribbon's traced line
// imported as they stand. visionos/tests/public-art.spec-node.mjs runs the game's art beside this.
import { lineDistance, lodLevel } from '../../waterfront/public-art/geometry.mjs';
import { RIBBON_LINE } from '../../waterfront/public-art/ribbon-trace.mjs';

/**
 * loop-gallery.js createLoopGallery: a work's near and far reach (high quality), the extra it keeps
 * a level it is at (`nearThreshold = near + (item.level === 'near' ? 12 : 0)`, `farThreshold = far
 * + (item.level !== 'off' ? 24 : 0)`), and how far past the asked reach its contacts are looked at
 * (nearby: `> reach + 24`). Mirrored because loop-gallery.js keeps them inline;
 * visionos/tests/drift-guard.spec-node.mjs fails when it changes them.
 */
export const LOOP_REACH = Object.freeze({ near: 100, nearHold: 12, far: 400, farHold: 24, look: 24 });
/** index.js nearby: the reach main.js asks with (`publicArt.nearby(point)`). */
export const ART_REACH_M = 12;
/** The levels a model can be at, as packed: off, its far model, its near model. */
export const ART_LEVELS = Object.freeze(['off', 'far', 'near']);

/**
 * The art from the slice's record: { ids, nearby(p, reach), update(viewer), packed() }. `ids`
 * names what `packed()` gives the level of, in order: the ribbon, the two sculptures, then the
 * gallery's works in the gallery's order.
 */
export function createSliceArt(record) {
  const radii = record.radii;
  // (index.js: each installation starts at its near model; loop-gallery.js: each work off)
  const ribbon = { id: record.ribbon, lod: 'near' };
  const sculptures = record.anchors.map(({ id, x, z }) => ({ id, anchor: { x, z }, lod: 'near' }));
  const loop = record.loop.map((w) => ({
    work: { id: w.id, x: w.x, z: w.z }, level: 'off',
    // (loop-gallery.js contactCircles: { x, z, r, person: false, art }, the same objects at every ask)
    contacts: w.contacts.map(([x, z, r]) => ({ x, z, r, person: false, art: w.id })),
  }));
  const solids = record.solids.map(([x, z, r, art]) => ({ x, z, r, art }));
  const ids = Object.freeze([ribbon.id, ...sculptures.map((s) => s.id), ...loop.map((l) => l.work.id)]);
  const levels = new Array(ids.length).fill(0);

  /** index.js nearby: the gallery's contacts near p, then the sculptures' solid circles. */
  function nearby(p, reach = ART_REACH_M) {
    // (loop-gallery.js nearby)
    const out = [];
    for (const item of loop) {
      if (Math.hypot(p.x - item.work.x, p.z - item.work.z) > reach + LOOP_REACH.look) continue;
      for (const c of item.contacts) if (Math.hypot(p.x - c.x, p.z - c.z) <= reach + c.r) out.push(c);
    }
    for (const c of solids) if (Math.hypot(p.x - c.x, p.z - c.z) <= reach + c.r) out.push({ x: c.x, z: c.z, r: c.r, person: false, art: c.art });
    return out;
  }

  /** index.js update(viewer): each piece's level from the viewer's place (x, z). */
  function update(viewer) {
    // (loop-gallery.js update, first)
    for (const item of loop) {
      const { work } = item;
      const d2 = (viewer.x - work.x) ** 2 + (viewer.z - work.z) ** 2;
      const nearThreshold = LOOP_REACH.near + (item.level === 'near' ? LOOP_REACH.nearHold : 0),
        farThreshold = LOOP_REACH.far + (item.level !== 'off' ? LOOP_REACH.farHold : 0);
      item.level = d2 > farThreshold ** 2 ? 'off' : d2 <= nearThreshold ** 2 ? 'near' : 'far';
    }
    const d = lineDistance(RIBBON_LINE, viewer.x, viewer.z);
    ribbon.lod = ribbon.lod !== 'off' ? (d <= radii.ribbonLeave ? 'near' : 'off') : (d <= radii.ribbon ? 'near' : 'off');
    for (const it of sculptures) it.lod = lodLevel(Math.hypot(viewer.x - it.anchor.x, viewer.z - it.anchor.z), it.lod, radii);
    levels[0] = ART_LEVELS.indexOf(ribbon.lod);
    sculptures.forEach((it, i) => { levels[1 + i] = ART_LEVELS.indexOf(it.lod); });
    loop.forEach((it, i) => { levels[1 + sculptures.length + i] = ART_LEVELS.indexOf(it.level); });
  }

  return { ids, nearby, update, packed: () => levels };
}
