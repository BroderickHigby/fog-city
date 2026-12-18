// Metres in the Ferry Building's local frame. The market is under the
// longitudinal roof monitor, with a cross aisle under the clock tower.
export const floor = .18, door = 1.68, lobby = 4.55, crossAisle = 2.65;
export const frontLobby = 9.6, backLobby = 42, backDoor = 50.81;
export const doorHalf = 1.53, rampEnd = backDoor + 1.44;
export const center = 27, near = center - 4, far = center + 4;
export const pitch = 8, lastBay = 12, end = (lastBay + .5) * pitch - .4;

// Projecting southern gable clears the existing cornice at x = -102.36.
export const southDoor = -102.52, gableHalf = 6.24;

export function inMarket(x, z) {
  if (z < door || z > backDoor) return false;
  if (z >= near && z <= far) return Math.abs(x) <= end;
  return Math.abs(x) <= (z < frontLobby || z >= backLobby ? lobby : crossAisle);
}
