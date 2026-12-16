// The cab the drive draws, and what its seats say of how a fare's rider gets in and out.
//
// waterfront/vehicle.js createCab reads the cab model's own cabin contract (its `cab` node's
// `cabin`): a model with a front right seat has its rider vault in over the side to sit beside the
// driver, and an open one has them vault out. main.js hands both to the crowd
// (`convertible: cab.vaultEntry, vaultExit: cab.vaultExit`). The two lines of vehicle.js are kept
// here as text, looked for in their source by the drift guard, and run on the model the drive
// draws: the people export makes its crowd for this cab.
//
// The web game's default taxi has been the four-seat crossover (cab-cross-open-web.glb: rear right
// door in, a vault out) since 13 December 2026; the drive still draws the two-seat open cab the
// game began with, so its rider vaults in to the front right seat.
import { readFileSync } from 'node:fs';

const root = new URL('../../', import.meta.url);

export const CAB_MODEL = 'waterfront/assets/cab/cab-open.glb';

/** waterfront/vehicle.js: what createCab returns of the cabin's seats. */
export const CAB_SEAT_LINES = [
  'vaultEntry: Boolean(cabin.frontRight),',
  "vaultExit: cabin.bodyStyle === 'convertible' || Boolean(cabin.frontRight),",
];

/** The `cabin` of a cab model's `cab` node (vehicle.js: `cabNode.userData.cabin`). */
export function cabCabin(model = CAB_MODEL) {
  const bytes = readFileSync(new URL(model, root));
  if (bytes.readUInt32LE(0) !== 0x46546c67 || bytes.readUInt32LE(16) !== 0x4e4f534a) throw Error(model + ' is not a binary glTF with a JSON chunk first');
  const json = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString('utf8'));
  const cabin = json.nodes.find((n) => n.name === 'cab')?.extras?.cabin;
  if (!cabin) throw Error(model + ' has no cab node with a cabin');
  return cabin;
}

/** CAB_SEAT_LINES, run on a cabin. */
export function cabSeats(cabin = cabCabin()) {
  return new Function('cabin', `return { ${CAB_SEAT_LINES.join(' ')} };`)(cabin);
}
