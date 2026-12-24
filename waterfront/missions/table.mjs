// The missions of the city, one row each (waterfront/missions/README.md says how to add one). Plain data: what a row has to keep to is
// held by missions.spec-node.mjs. The order is the order of "Next" for whoever has played none of them.
//
//   id, name (at most 18 characters), goal (at most 28: what to do, in two to four words), color, icon (icons.mjs)
//   pay      the most it pays, in dollars
//   spots    where it starts: { x, z, heading (radians clockwise from north), place (at most 18) }, at the curb, not in the lane
//   when     optional: () => boolean. While it says false the mission is not there at all
//   load     its file, fetched when a player comes near or picks it: export function start(m, at) (run.mjs)
export const LIMITS = Object.freeze({ name: 18, goal: 28, place: 18, line: 24, title: 18 });
export const MISSIONS = Object.freeze([
  { id: 'getaway', name: 'Getaway driver', goal: 'Lose them!', color: '#ff4f8b', icon: 'getaway', pay: 500,
    spots: [{ x: 40, z: 60, heading: 2.4, place: 'Ferry Building' }],
    load: () => import('../getaway/mission.js') },
  { id: 'robotaxi', name: 'Runaway robotaxi', goal: 'Stop that robotaxi!', color: '#38c8ff', icon: 'robotaxi', pay: 400,
    spots: [{ x: 60, z: 90, heading: 2.4, place: 'Ferry Building' }],
    load: () => import('../robotaxi/mission.js') },
  { id: 'bomb', name: 'Bomb on board', goal: 'Stay above 50!', color: '#ffd23c', icon: 'bomb', pay: 450,
    spots: [{ x: 80, z: 120, heading: 2.4, place: 'Ferry Building' }],
    load: () => import('../bomb/mission.js') },
].map((row) => Object.freeze({ ...row, spots: Object.freeze(row.spots.map(Object.freeze)) })));
