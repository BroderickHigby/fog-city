// The cab the drive draws, and what its seats and doors say of how a fare's rider gets in and out.
//
// The web game's taxi is the four-seat electric crossover (waterfront/vehicle.js, since 13
// December 2026): the browser loads its compressed copy, cab-cross-open-web.glb, and the cab's
// README keeps the source, cab-cross-open.glb, "uncompressed for authoring and the iOS
// conversion". The headset draws the source, as Apple's other port does: the same geometry,
// nodes and seat contract, the same maps as JPEG and PNG rather than WebP (a test holds the two
// copies to each other).
//
// vehicle.js createCab reads the model's own cabin contract (its `cab` node's `cabin`): a model
// with a front right seat has its rider vault in over the side to sit beside the driver, an open
// one has them vault out, and the curbside door it swings for the rider is the front one beside a
// front right seat, else the rear one. main.js hands the seats to the crowd (`convertible:
// cab.vaultEntry, vaultExit: cab.vaultExit`). Those lines of vehicle.js are kept here as text,
// looked for in their source by the drift guard, and run on the model the drive draws: the people
// export makes its crowd for this cab, and the scene names its door. The crossover's rider walks
// to the rear right door, which swings open and shut for them, sits behind the empty front
// passenger seat, and vaults out over the side at the drop.
import { readFileSync } from 'node:fs';

const root = new URL('../../', import.meta.url);

/** The cab the headset draws: the game's taxi, as the cab's README keeps it for Apple's ports. */
export const CAB_MODEL = 'waterfront/assets/cab/cab-cross-open.glb';
/** The copy of it the web game loads (vehicle.js: `import openCabUrl from './assets/cab/cab-cross-open-web.glb?url';`). */
export const GAME_CAB_MODEL = 'waterfront/assets/cab/cab-cross-open-web.glb';
export const GAME_CAB_LINE = "import openCabUrl from './assets/cab/cab-cross-open-web.glb?url';";

/** waterfront/vehicle.js: what createCab returns of the cabin's seats. */
export const CAB_SEAT_LINES = [
  'vaultEntry: Boolean(cabin.frontRight),',
  "vaultExit: cabin.bodyStyle === 'convertible' || Boolean(cabin.frontRight),",
];

/** waterfront/vehicle.js createCab: the door the rider's boarding swings (`door.rotation.y = door.userData.openAngle * doorFraction` in its update). */
export const CAB_DOOR_LINE = "const door = model.getObjectByName(cabin.frontRight ? 'door_FR' : 'door_RR');";

/** A cab model's glTF JSON. */
export function cabJSON(model = CAB_MODEL) {
  const bytes = readFileSync(new URL(model, root));
  if (bytes.readUInt32LE(0) !== 0x46546c67 || bytes.readUInt32LE(16) !== 0x4e4f534a) throw Error(model + ' is not a binary glTF with a JSON chunk first');
  return JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString('utf8'));
}

/** The `cabin` of a cab model's `cab` node (vehicle.js: `cabNode.userData.cabin`). */
export function cabCabin(model = CAB_MODEL) {
  const cabin = cabJSON(model).nodes.find((n) => n.name === 'cab')?.extras?.cabin;
  if (!cabin) throw Error(model + ' has no cab node with a cabin');
  return cabin;
}

/** CAB_SEAT_LINES, run on a cabin. */
export function cabSeats(cabin = cabCabin()) {
  return new Function('cabin', `return { ${CAB_SEAT_LINES.join(' ')} };`)(cabin);
}

/** The name of the node CAB_DOOR_LINE swings for the rider, for a cabin. */
export function cabDoorNode(cabin = cabCabin()) {
  const expression = CAB_DOOR_LINE.match(/getObjectByName\((.+)\);$/)[1];
  return new Function('cabin', `return ${expression};`)(cabin);
}
