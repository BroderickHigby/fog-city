// The camera behind a walker: closer and lower in a house, so walls and ceilings stay out of the picture.
export const STREET_RIG = Object.freeze({ boom: 1, rise: 1 });
const HOUSE_RIG = { boom: .62, rise: .82 };

/** Move the rig a step toward the street's or the house's (a house may give its own `rig`). */
export function cameraRig(rig, street, house, dt) {
  const k = -Math.expm1(-dt * 3), to = house && (house.rig ?? HOUSE_RIG);
  rig.indoors = Boolean(house);
  for (const part of ['boom', 'rise']) rig[part] += (street[part] * (to ? to[part] : 1) - rig[part]) * k;
}
