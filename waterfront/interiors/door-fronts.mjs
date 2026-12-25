// The street in front of the doors the player can walk through: no car parks there (street-life/index.js, parked.mjs), or
// a row of parked cars bars the way in. Written out, so that the planners of the cars do not load the houses;
// walk-in.spec-node.mjs holds the list against the houses.
export const DOOR_FRONTS = Object.freeze([
  { id: 'conservatory', x: -5858.3, z: 2560.6, r: 5 },
  { id: 'de-young', x: -6576.0, z: 2677.8, r: 5 },
  { id: 'cliff-house', x: -10580.3, z: 1879.4, r: 5 },
  { id: 'cliff-house1', x: -10613.7, z: 1894.6, r: 5 },
  { id: 'city-hall', x: -2197.2, z: 1792.4, r: 5 },
  { id: 'academy', x: -6407.6, z: 2815.2, r: 5 },
  { id: 'grace-cathedral', x: -1691.0, z: 394.9, r: 5 },
  { id: 'palace', x: -4917.3, z: -807.9, r: 5 },
  { id: 'palace1', x: -4865.9, z: -813.2, r: 5 },
]);
