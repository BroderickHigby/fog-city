// The cable car line's two waiting lines as real people near the camera, as the web game keeps them
// (waterfront/cable-car/index.js): the queue people index.js lays out (core/cable-cars.mjs cableQueues: eleven along
// the Hyde and Beach queue rail, nine on the west side of Powell at Market) are simple figures, the cable car
// model's standing person, from afar; within 110 m of a line's middle person they are park-life figures standing
// and shifting their weight (near-crowd.js standingCrowd), and the simple ones of that line stay out:
//
//   const rail = queues.findIndex((q, k) => k && Math.hypot(q.x - queues[k - 1].x, q.z - queues[k - 1].z) > 50);
//   const waiting = [queues.slice(0, rail), queues.slice(rail)].map((line, n) => {
//     const far = { visible: true }, { x, z } = line[line.length >> 1];
//     standingCrowd(group, 'cable car line ' + n, line.map((q, k) => ({ x: q.x, y: q.y, z: q.z, heading: -q.yaw - Math.sin((k + n * rail) * 2.3) * 0.4, seed: 63000 + n * 9001 + k * 1123 })), [x, z], far);
//
// and draw: `if (!waiting[k < rail ? 0 : 1].visible) return;`. Here the lines come from the line's record (the
// slice's queue rows, CABLE_QUEUE_FIELDS, each turned as draw turns it: `qp.yaw + Math.sin(k * 2.3) * 0.4`, so the
// crowd's heading is that, negated: the same number, as negation is exact); each is a standing crowd drawn only
// while live (core/standing-crowd.mjs, standInM 0), one park group each, and the app leaves out a line's simple
// figures while its group is drawn (cableQueueLines: which rows each group stands for).
import { CABLE_QUEUE_FIELDS } from './cable-cars.mjs';
import { createStandingCrowd } from './standing-crowd.mjs';
import { crowdIds } from './near-crowd.mjs';

export const CABLE_LINE_CROWDS = Object.freeze({
  /** As park groups: the ids after the turnaround's queue (9003), one a line (Hyde and Beach, Powell and Market), their activity and venue. */
  groups: Object.freeze([9004, 9005]), activity: 'cable-car-line', venue: 'queue',
});

/**
 * The waiting lines from the queue rows (CABLE_QUEUE_FIELDS), as index.js splits them and hands them to standingCrowd:
 * [{ from (the first row's index), centre: [x, z], spots: [{ x, y, z, heading, seed }] }], none without rows.
 */
export function cableLines(rows) {
  const W = CABLE_QUEUE_FIELDS.length, queues = [];
  for (let o = 0; o + W <= rows.length; o += W) queues.push({ x: rows[o], y: rows[o + 1], z: rows[o + 2], turned: rows[o + 3] });
  if (!queues.length) return [];
  // (index.js: `const rail = queues.findIndex((q, k) => k && Math.hypot(q.x - queues[k - 1].x, q.z - queues[k - 1].z) > 50);`)
  const rail = queues.findIndex((q, k) => k && Math.hypot(q.x - queues[k - 1].x, q.z - queues[k - 1].z) > 50);
  return [queues.slice(0, rail), queues.slice(rail)].map((line, n) => {
    const { x, z } = line[line.length >> 1];
    // (`heading: -q.yaw - Math.sin((k + n * rail) * 2.3) * 0.4`: the row's turn, `qp.yaw + Math.sin(k * 2.3) * 0.4` at the
    // row's own index k + n * rail, negated)
    return { from: n ? queues.length - line.length : 0, centre: [x, z], spots: line.map((q, k) => ({ x: q.x, y: q.y, z: q.z, heading: -q.turned, seed: 63000 + n * 9001 + k * 1123 })) };
  });
}

/** Which queue rows each line's group stands for, for the app's simple figures: [{ from, count, group }]. */
export const cableQueueLines = (rows) => cableLines(rows).map((l, n) => ({ from: l.from, count: l.spots.length, group: CABLE_LINE_CROWDS.groups[n] }));

/**
 * The two lines' crowds from the queue rows. `floorAt(x, z)`: where a knocked person lands (main.js stepCrowds'
 * floor); `ids`: the drive's one counter of crowd persons; `lazy`: the headset's spacing of far figures' poses.
 */
export function createCableLineCrowds({ rows, floorAt = null, ids = crowdIds(), lazy = true }) {
  return cableLines(rows).map((l, n) => createStandingCrowd({
    spots: l.spots, centre: l.centre, standInM: 0, floorAt, ids, lazy,
    group: { id: CABLE_LINE_CROWDS.groups[n], activity: CABLE_LINE_CROWDS.activity, venue: CABLE_LINE_CROWDS.venue },
  }));
}
