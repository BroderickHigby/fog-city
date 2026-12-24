// The Alcatraz heist: where everything is. Data and arithmetic only.
// Frame: metres, +x east, +z south; a heading is a compass bearing in radians.
//
//   SPOT      the mission's place in the street, on The Embarcadero, on the way to the pier
//   PIER      the curb in front of Pier 33, where the player goes aboard; BERTH: the boat behind the pier
//   BARGE     the barge with the gold, off the dock of Alcatraz; GOLD: the crates that fall off on the way out
//   LANDING   the water by the Warming Hut; CAR: the car that waits on Marine Drive
//   the way up to the bridge follows Long Ave, Lincoln Blvd and Merchant Rd (roads.json); deck.mjs has the bridge
import { ALCATRAZ_FRAME } from './island.mjs';

const at = (u, v) => { const [x, z] = ALCATRAZ_FRAME.toWorld(u, v); return Object.freeze({ x, z }); };
const deg = Math.PI / 180;

export const SPOT = Object.freeze({ x: -471.1, z: -609.8, heading: 324.5 * deg });
export const PIER = Object.freeze({ x: -1012, z: -1223, r: 16 });
export const BERTH = Object.freeze({ x: -1040, z: -1345, heading: 355 * deg });

export const BARGE = Object.freeze({ ...at(-70, 138), heading: 300 * deg });
/** How near the barge the gold is taken (the boat need not stop). */
export const BARGE_REACH = 34;

export const LANDING = Object.freeze({ x: -6845, z: -1528, r: 34 });
export const CAR = Object.freeze({ x: -6884.7, z: -1463.5, heading: 114 * deg });

/** Round the north-west tip of the island, clear of its rocks, then straight for the landing. */
export const TIP = at(330, 90);
const between = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
/** Eight crates on the way out, a little to either side of the straight line, so taking them all is a choice. */
export const GOLD = Object.freeze([.1, .2, .3, .4, .5, .6, .7, .8].map((t, i) => {
  const p = between(TIP, LANDING, t), dx = LANDING.x - TIP.x, dz = LANDING.z - TIP.z, len = Math.hypot(dx, dz);
  const side = (i % 2 ? 1 : -1) * (26 + 9 * (i % 3));
  return Object.freeze({ id: i, x: p.x - dz / len * side, z: p.z + dx / len * side });
}));
export const GOLD_REACH = 9;

/** Floating ramps, low end toward the player: one on the way to the island, two on the way out. */
const ramp = (a, b, t) => Object.freeze({ ...between(a, b, t), heading: Math.atan2(b.x - a.x, a.z - b.z) });
export const CHANNEL = Object.freeze({ x: -1075, z: -1800 }); // the end of the water between the piers
export const RAMPS = Object.freeze([ramp(CHANNEL, BARGE, .42), ramp(TIP, LANDING, .35), ramp(TIP, LANDING, .67)]);

/** The patrol boats leave from the dock, behind the player. */
export const PATROL = Object.freeze([at(-190, 128), at(-215, 150), at(-240, 122)]);

/** Pay in dollars: the job, and each crate picked up on the way. */
export const PAY = Object.freeze({ job: 600, crate: 40 });

/** The way from the car to the ramp, along the middle of Long Ave, Lincoln Blvd and Merchant Rd (roads.json). */
export const ROUTE = Object.freeze([[-6871, -1459], [-6850, -1444], [-6834, -1427], [-6825, -1410], [-6819, -1392], [-6806, -1316], [-6798, -1295], [-6785, -1275],
  [-6769, -1257], [-6737, -1230], [-6727, -1216], [-6716, -1194], [-6713, -1169], [-6715, -1143], [-6743, -1165], [-6834, -1204], [-6861, -1220], [-6904, -1253], [-6928, -1265],
  [-6942, -1266], [-6968, -1262], [-7023, -1246], [-7050, -1235], [-7086, -1220], [-7110, -1201], [-7145, -1172], [-7168, -1147], [-7186, -1123], [-7206, -1083], [-7214, -1056],
  [-7217, -1030], [-7218, -992], [-7249, -996], [-7265, -1012], [-7275, -1034]].map(([x, z]) => Object.freeze({ x, z })));
/** The turns of that way: a light column stands at the next one. */
export const TURNS = Object.freeze([ROUTE[13], ROUTE[31], ROUTE[34]]);
/** The guards' cars come along Marine Dr behind the waiting car: where they start, and their way to it. */
export const GUARDS = Object.freeze({ from: Object.freeze([{ x: -6966, z: -1487, heading: 100 * deg }, { x: -6978, z: -1489.5, heading: 100 * deg }].map(Object.freeze)),
  line: Object.freeze([{ x: -6940, z: -1482 }, { x: -6913, z: -1475 }, { x: CAR.x, z: CAR.z }].map(Object.freeze)) });
/** Where the car stands after the run, back on the city's streets. */
export const HOME = Object.freeze({ x: -7216.5, z: -1010, heading: 180 * deg });
