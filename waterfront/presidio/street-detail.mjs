// The street-detail records (pipeline/build-street-detail.ts output) that the Mason St
// correction changes: junction paint, the stop sign on the Mason St approach to the Marina
// Gate, and the street-name posts. Nothing here is drawn by hand. Each replacement record is
// the output of the pipeline's own pure builders (buildMarkings, buildFurniture,
// buildStreetSigns) run on the corrected road graph (mason.mjs) with the facts the shipped
// records carry; the same run on the uncorrected graph reproduces the shipped records exactly.
// presidio.spec-node.mjs runs both and checks these constants against them.
//
//  - n27027000 (Marina Gate): the Mason St leg turns 23 degrees to its real direction; its
//    patch, crosswalk and stop bar follow, and the Lyon St leg's crosswalk moves with it.
//  - n51532000: no longer a junction (Lundeen St link withheld); its paint and its inferred
//    Mason/Lundeen post stood inside the warehouse. Both are removed.
//  - n51533000: the Mason St leg turns 0.3 degrees; patch and inferred post move by centimetres.
//  - stop:n27027000:c19524000 moves from the parking strip 11.2 m north of the street to the
//    north kerb at the new stop bar.
//  - corner:n27027000:3 stays as shipped: it is a surveyed DataSF street-sign row, not inferred.
export const REPLACED_JUNCTIONS = Object.freeze({
  n27027000: {"id":"n27027000","x":-4810.8,"z":-1053.74,"k":"collector","ring":[9.34,-12.31,11.11,-1.05,8.87,-0.7,7.43,-0.26,6.46,0.54,5.96,1.69,5.94,3.19,6.61,8.6,-4.31,9.95,-4.33,9.76,-4.74,8.28,-5.52,7.27,-6.68,6.75,-8.22,6.72,-10,6.93,-11.35,-4.39,-9.65,-4.59,-8.15,-4.99,-7.14,-5.78,-6.62,-6.94,-6.59,-8.5,-7.25,-13.81,3.67,-15.16,3.68,-15.08,4.09,-13.54,4.9,-12.53,6.1,-12.03,7.69,-12.05],"legs":[["c12975000",0.9879,-0.1552,-2.62,-4.66,5.7,13,"c",8.35,11.35,12.55,-5.3,-0.15],["c8586000",0.1227,0.9924,0,0,5.5,9.35,"c",6.35,9.35,0,0,0],["c19524000",-0.993,0.1181,0,0,5.7,10.75,"c",6.1,9.1,10.3,-5.3,-0.15],["c13745000",-0.1228,-0.9924,0,0,5.5,14.6,"c",11.6,14.6,0,0,0]]},
  n51533000: {"id":"n51533000","x":-4971.32,"z":-1025.57,"k":"collector","ring":[6.58,-6.85,8.42,4.4,0.92,5.62,-6.62,6.82,-8.4,-4.44,-8.22,-4.47,-6.74,-4.93,-5.76,-5.75,-5.29,-6.93,-5.32,-8.49,-5.34,-8.61,2.37,-9.85,2.39,-9.72,2.85,-8.24,3.67,-7.27,4.86,-6.79,6.41,-6.83],"legs":[["c19523000",0.9868,-0.1617,0,0,5.7,7.6,"c",4.6,7.6,0,0,0],["c19522000",-0.9878,0.156,0,0,5.7,7.6,"c",4.6,7.6,0,0,0],["c19784001",-0.1588,-0.9873,0,0,3.9,9.35,"c",6.35,9.35,0,0,0]]},
});
export const REMOVED_JUNCTIONS = Object.freeze(['n51532000']);
export const REPLACED_STOP_SIGNS = Object.freeze({
  'stop:n27027000:c19524000': {"id":"stop:n27027000:c19524000","node":"n27027000","x":-4820.06,"z":-1046.09,"heading":4.594,"allWay":false},
});
export const REPLACED_CORNERS = Object.freeze({
  'corner:n51533000:2': {"id":"corner:n51533000:2","node":"n51533000","x":-4967.55,"z":-1032.98,"blades":[{"name":"MASON ST","heading":1.4084},{"name":"UNNAMED 64","heading":2.9821}],"oneWay":[],"inferred":true},
});
export const REMOVED_CORNERS = Object.freeze(['corner:n51532000:2']);

/** A few fields of each shipped record this was generated against; a changed file throws. */
const SHIPPED = Object.freeze({
  junctionLeg: { n27027000: ['c19524000', -0.8609, 0.5089], n51532000: ['c19524000', 0.8609, -0.5089], n51533000: ['c19523000', 0.9878, -0.1559] },
  stop: { 'stop:n27027000:c19524000': [-4818.77, -1041.48] },
  corner: { 'corner:n51532000:2': [-4856.7, -1034.39], 'corner:n51533000:2': [-4967.54, -1032.95] },
});

function check(found, what) {
  if (!found) throw new Error(`presidio: ${what} in the shipped street detail is not the record this correction was generated against`);
}

/**
 * Corrected copies of the three street-detail documents ({markings, furniture, signs}, each
 * optional; a missing one is passed through). Inputs are not changed. A document without the
 * affected records (another world) is returned as it is.
 */
export function correctPresidioStreetDetail({ markings, furniture, signs } = {}) {
  const out = { markings, furniture, signs };
  if (markings?.junctions?.some((r) => r.id in SHIPPED.junctionLeg)) {
    for (const [id, [edge, ux, uz]] of Object.entries(SHIPPED.junctionLeg)) {
      const leg = markings.junctions.find((r) => r.id === id)?.legs.find((l) => l[0] === edge);
      check(leg && Math.abs(leg[1] - ux) < 1e-4 && Math.abs(leg[2] - uz) < 1e-4, `junction ${id}`);
    }
    out.markings = {
      ...markings,
      junctions: markings.junctions
        .filter((r) => !REMOVED_JUNCTIONS.includes(r.id))
        .map((r) => REPLACED_JUNCTIONS[r.id] ?? r),
    };
  }
  if (furniture?.stopSigns?.some((s) => s.id in SHIPPED.stop)) {
    for (const [id, [x, z]] of Object.entries(SHIPPED.stop)) {
      const s = furniture.stopSigns.find((r) => r.id === id);
      check(s && s.x === x && s.z === z, id);
    }
    out.furniture = { ...furniture, stopSigns: furniture.stopSigns.map((s) => REPLACED_STOP_SIGNS[s.id] ?? s) };
  }
  if (signs?.corners?.some((c) => c.id in SHIPPED.corner)) {
    for (const [id, [x, z]] of Object.entries(SHIPPED.corner)) {
      const c = signs.corners.find((r) => r.id === id);
      check(c && c.x === x && c.z === z, id);
    }
    out.signs = {
      ...signs,
      corners: signs.corners.filter((c) => !REMOVED_CORNERS.includes(c.id)).map((c) => REPLACED_CORNERS[c.id] ?? c),
    };
  }
  return out;
}
