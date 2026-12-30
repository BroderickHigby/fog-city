// The cab the drive draws, and what its seats and doors say of how a fare's rider gets in and out.
//
// The web game's taxi is the four-seat electric crossover (waterfront/vehicle.js, since 13
// December 2026): the browser loads its compressed copy, cab-cross-open-web.glb, and the cab's
// README keeps the source, cab-cross-open.glb, "uncompressed for authoring and the iOS
// conversion". The headset draws the source, as Apple's other port does: the same geometry,
// nodes and seat contract, the same maps as JPEG and PNG rather than WebP (a test holds the two
// copies to each other).
//
// vehicle.js createCab reads the model's own cabin contract (its `cab` node's `cabin`): the curbside
// door it swings for the rider is the front one beside a front right seat, else the rear one, and
// an open car's rider gets in and out through that door with the game's own move (boarding/index.js
// readDoorMove: 'door-in' and 'door-out'; a roofed car's rider boards and alights as before).
// main.js hands the move to the crowd (`doorMove: cab.doorMove`). Those lines are kept here as
// text, looked for in their source by the tests, and run on the model the drive draws: the people
// export makes its crowd for this cab, and the scene names its door. The crossover's rider walks to
// the rear right door, which swings open for them, steps in through it, sits behind the empty front
// passenger seat, and steps out through it at the drop.
import { readFileSync } from 'node:fs';

const root = new URL('../../', import.meta.url);

/** The cab the headset draws: the game's taxi, as the cab's README keeps it for Apple's ports. */
export const CAB_MODEL = 'waterfront/assets/cab/cab-cross-open.glb';
/** The copy of it the web game loads (vehicle.js: `import openCabUrl from './assets/cab/cab-cross-open-web.glb?url';`). */
export const GAME_CAB_MODEL = 'waterfront/assets/cab/cab-cross-open-web.glb';
export const GAME_CAB_LINE = "import openCabUrl from './assets/cab/cab-cross-open-web.glb?url';";

/** waterfront/boarding/index.js readDoorMove: the move through an open car's own door, from the cabin's seats. */
export const CAB_DOOR_MOVE_LINES = [
  "if (cabin?.bodyStyle !== 'convertible') return null;",
  'const seat = cabin.frontRight ?? cabin.rearRight;',
  "return doorMove(readDoors(model, { R: cabin.frontRight ? 'door_FR' : 'door_RR' }).R, seat?.hip);",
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

/** The name of the node CAB_DOOR_LINE swings for the rider, for a cabin. */
export function cabDoorNode(cabin = cabCabin()) {
  const expression = CAB_DOOR_LINE.match(/getObjectByName\((.+)\);$/)[1];
  return new Function('cabin', `return ${expression};`)(cabin);
}

/** waterfront/vehicle.js createCab: the move the fare's rider makes through an open car's own door. */
export const CAB_DOOR_MOVE_LINE = 'const doorMove = readDoorMove(model, cabin);';

/** A glTF accessor's VEC3 floats, as three's loader reads them into a geometry's attribute. */
function vec3s(json, bin, index) {
  const a = json.accessors[index], view = json.bufferViews[a.bufferView];
  if (a.componentType !== 5126 || a.type !== 'VEC3' || a.sparse) throw Error('a cab mesh position that is not plain VEC3 floats');
  const stride = view.byteStride ?? 12, base = (view.byteOffset ?? 0) + (a.byteOffset ?? 0);
  const out = [];
  for (let i = 0; i < a.count; i++) {
    const o = base + i * stride;
    out.push([bin.readFloatLE(o), bin.readFloatLE(o + 4), bin.readFloatLE(o + 8)]);
  }
  return out;
}

/**
 * The move the fare's rider makes through the cab's curb-side door, as vehicle.js reads it from the
 * model the browser loads (boarding/index.js readDoorMove over driver-door/index.js readDoors): null
 * unless the cab is open (a convertible's door is the one move), else the game's own doorMove for
 * that door and its seat's hip. readDoors measures the door's meshes in the door's own frame with
 * its swing at rest; the cab's doors are leaves of its `cab` node with a place and no turn of their
 * own (this refuses any other), so the meshes' points are the door's frame already.
 */
export async function cabDoorMove(model = CAB_MODEL, cabin = cabCabin(model)) {
  const { doorMove } = await import('../../waterfront/boarding/door-move.mjs');
  const measured = cabDoorMeasures(model, cabin);
  return measured && doorMove(measured.door ?? undefined, measured.hip ?? undefined);
}

/**
 * What cabDoorMove hands the game's doorMove (door-move.mjs `doorMove(door, hip)`): { door: the curb-side
 * door as readDoors measures it ({hinge, openAngle, length, beltY, thickness, sillY}, or null for a door
 * readDoors would not give), hip: its seat's hip }, plain numbers; null for a car with a roof
 * (readDoorMove's `cabin?.bodyStyle !== 'convertible'`). The boarding record carries it
 * (tools/game-boarding.mjs), and core/boarding.mjs runs the game's doorMove on it.
 */
export function cabDoorMeasures(model = CAB_MODEL, cabin = cabCabin(model)) {
  if (cabin?.bodyStyle !== 'convertible') return null;
  const seat = cabin.frontRight ?? cabin.rearRight;
  const hip = Array.isArray(seat?.hip) ? seat.hip.slice() : null;
  const name = cabin.frontRight ? 'door_FR' : 'door_RR';
  const bytes = readFileSync(new URL(model, root)), json = cabJSON(model);
  const jsonLength = bytes.readUInt32LE(12), bin = bytes.subarray(20 + jsonLength + 8);
  const node = json.nodes.find((n) => n.name === name), x = node?.extras ?? {};
  if (!node || !Number.isFinite(x.openAngle) || x.openAngle === 0) return { door: null, hip };
  if (x.hingeAxis && !(Math.abs(x.hingeAxis[1]) > 0.9)) return { door: null, hip };
  if (node.rotation || node.scale || node.matrix || node.children?.length) throw Error(`the cab's ${name} turns, scales or has parts: follow driver-door/index.js readDoors in visionos/tools/cab-model.mjs`);
  const parent = json.nodes.find((n) => n.children?.includes(json.nodes.indexOf(node)));
  const root0 = json.scenes[json.scene ?? 0].nodes.map((i) => json.nodes[i]);
  for (const n of [parent, ...root0]) if (n && (n.translation || n.rotation || n.scale || n.matrix)) throw Error(`the cab's ${n.name} node moves its doors: follow driver-door/index.js readDoors in visionos/tools/cab-model.mjs`);
  // (Float32 places, as three keeps them; readDoors rounds the hinge to a millionth)
  const hinge = (node.translation ?? [0, 0, 0]).map((n) => Math.round(Math.fround(n) * 1e6) / 1e6);
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const primitive of json.meshes[node.mesh].primitives) for (const p of vec3s(json, bin, primitive.attributes.POSITION)) {
    for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], p[k]); max[k] = Math.max(max[k], p[k]); }
  }
  if (!(max[2] > -min[2])) return { door: null, hip }; // (hinged at the rear: not handled)
  const door = { hinge, openAngle: x.openAngle, length: max[2], beltY: hinge[1] + max[1], thickness: hinge[0] < 0 ? max[0] : -min[0], sillY: Number.isFinite(x.sillY) ? x.sillY : hinge[1] };
  return { door, hip };
}
