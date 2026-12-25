// The way of the traffic on the other side of The Embarcadero: the middle of the southbound roadway from the city's road graph,
// from Beach Street to behind the Ferry Building, smooth, a point every STEP metres. Writes looks/traffic.json.
// node scripts/assets/phone-traffic.mjs waterfront/phone-race/looks/traffic.json
import fs from 'node:fs';

const [out] = process.argv.slice(2);
if (!out) throw new Error('usage: phone-traffic.mjs OUT.json');
/** The blocks of the southbound roadway, north to south. The first and the last point of each block is the middle of a crossing: a car drives straight on there. */
const BLOCKS = ['c12560101', 'c12559101', 'c12557101', 'c12556102', 'c12555102', 'c12554101', 'c12553103', 'c12553102', 'c12552101'];
const STEP = 4, SMOOTH_M = 14;

const { edges } = JSON.parse(fs.readFileSync(new URL('../../public/tiles/sf/roads.json', import.meta.url))), byId = new Map(edges.map((edge) => [edge.id, edge]));
const corners = BLOCKS.flatMap((id) => { const edge = byId.get(id); if (!edge?.name.includes('Embarcadero')) throw new Error(`${id} is no block of The Embarcadero`); return edge.points.slice(1, -1); });
const long = [0]; for (let i = 1; i < corners.length; i++) long.push(long[i - 1] + Math.hypot(corners[i][0] - corners[i - 1][0], corners[i][1] - corners[i - 1][1]));
const at = (u) => { const v = Math.max(0, Math.min(long.at(-1), u)); let i = 1; while (i < long.length - 1 && long[i] < v) i++; const t = (v - long[i - 1]) / (long[i] - long[i - 1]); return [0, 1].map((d) => corners[i - 1][d] + (corners[i][d] - corners[i - 1][d]) * t); };
const middle = (u) => { let x = 0, z = 0, n = 0; for (let d = -SMOOTH_M; d <= SMOOTH_M; d++) { const p = at(u + d); x += p[0]; z += p[1]; n++; } return [+(x / n).toFixed(2), +(z / n).toFixed(2)]; };
const points = Array.from({ length: Math.floor(long.at(-1) / STEP) + 1 }, (_, i) => middle(i * STEP));
fs.writeFileSync(out, JSON.stringify({ description: 'The southbound roadway of The Embarcadero, north to south, from scripts/assets/phone-traffic.mjs: x, z of its middle every `step` metres.', attribution: 'Street centerlines: City and County of San Francisco, DataSF (3psu-pn9h), ODC PDDL 1.0', step: STEP, points }) + '\n');
console.log(`${points.length} points, ${long.at(-1).toFixed(0)} m`);
