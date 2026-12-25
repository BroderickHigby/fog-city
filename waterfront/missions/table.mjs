// The missions of the city, one row each (waterfront/missions/README.md says how to add one). Plain data: what a row has to keep to is
// held by missions.spec-node.mjs. The order is the order of "Next" for whoever has played none of them.
//
//   id, name (at most 18 characters), goal (at most 28: what to do, in two to four words), color, icon (icons.mjs)
//   pay      the most it pays, in dollars
//   spots    where it starts: { x, z, heading (radians clockwise from north), place (at most 18) }, at the curb, not in the lane
//   when     optional: () => boolean. While it says false the mission is not there at all
//   go       optional: the word that begins it, for "GO!" (at most 10)
//   card     optional: [so long the start card is up (s), from when on it waits for the car to stand (s before the start)]
//   (what is said out loud, also by Bay FM when the radio calls it out: lines.mjs)
//   guns     optional: true for one that is played with the guns (robot-uprising/). In all others they stay away
//   load     its file, fetched when a player comes near or picks it: export function start(m, at) (run.mjs)
export const LIMITS = Object.freeze({ name: 18, goal: 28, words: 8, go: 10, place: 18, line: 24, title: 18 });
export const MISSIONS = Object.freeze([
  // (its first ring stands where the ten-minute loop's race ends; its story, somebody out of an office, fits the others)
  { id: 'getaway', name: 'Getaway driver', goal: 'Lose the 4 black cars!', go: 'Drive!', card: [3.4, 2.4], color: '#ff4f8b', icon: 'getaway', pay: 500,
    spots: [{ x: -3590.4, z: -1112, heading: -0.898, place: 'Marina' }, { x: -300.3, z: 865, heading: -2.354, place: 'SoMa' }, { x: -1822.9, z: 3342.6, heading: -1.647, place: 'Mission District' }],
    load: () => import('../getaway/mission.js') },
  // (its first ring is near where the game begins, its second on the ten-minute loop's way)
  { id: 'robotaxi', name: 'Runaway robotaxi', goal: 'Stop that robotaxi!', go: 'Get it!', color: '#38c8ff', icon: 'robotaxi', pay: 400,
    spots: [{ x: 25.6, z: 78.6, heading: -0.638, place: 'Embarcadero' }, { x: -1700.3, z: -1345.2, heading: -1.729, place: 'Fisherman’s Wharf' }, { x: -1899.6, z: 1425.8, heading: -1.73, place: 'Civic Center' }],
    load: () => import('../robotaxi/mission.js') },
  // (its rings stand where a street goes straight on for two miles: the Embarcadero, the Great Highway, Van Ness Ave)
  { id: 'bomb', name: 'Bomb on board', brief: 'The bomb', goal: 'Stay above 50!', go: 'Floor it!', card: [3.4, 2.4], color: '#ffd23c', icon: 'bomb', pay: 450,
    spots: [{ x: 498.7, z: 1441, heading: 0.01, place: 'South Beach' }, { x: -10387.5, z: 2136.6, heading: 2.793, place: 'Ocean Beach' }, { x: -2774.5, z: -916, heading: 2.982, place: 'Van Ness Ave' }],
    load: () => import('../bomb/mission.js') },
  // (stand on the board at the top, ride to the bottom; the third ring is at the foot of Hyde, beside the ten-minute loop's way, and takes the rider up)
  { id: 'skate', name: 'Skate the hill', goal: 'No brakes. Reach the bottom!', go: 'Drop in!', color: '#9b7bff', icon: 'board', pay: 170,
    spots: [{ x: -2279.04, z: -721.73, heading: -0.1573, place: 'Hyde Street' }, { x: -1761.64, z: -273.54, heading: -0.1581, place: 'Taylor Street' }, { x: -2370.16, z: -1288.1, heading: -0.1581, place: 'Foot of Hyde' }],
    load: () => import('../skateboard/mission.js') },
].map((row) => Object.freeze({ ...row, spots: Object.freeze(row.spots.map(Object.freeze)) })));

/** No car is parked on a ring or beside it: the circles { x, z, r } that the city's parked cars keep out of (main.js). */
export const ringRoom = (rows = MISSIONS, r = 8) => rows.flatMap((row) => row.spots.map(({ x, z }) => ({ x, z, r })));
