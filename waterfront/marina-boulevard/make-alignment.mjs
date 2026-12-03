// Writes alignment.json: the divided blocks of Marina Boulevard, from public/tiles/sf/roads.json.
// A block is a pair of one-way carriageways between the same two nodes (east-bound on the house side,
// west-bound on the Green side). Each side is the run of interior points, where the two are a full
// median apart; the last 20 m to each node is the taper to the crossing and stays bare.
// Run: node waterfront/marina-boulevard/make-alignment.mjs
import { readFileSync, writeFileSync } from 'node:fs';

const roads = JSON.parse(readFileSync(new URL('../../public/tiles/sf/roads.json', import.meta.url)));
const marina = roads.edges.filter((e) => e.name === 'Marina Blvd' && e.oneway && e.points.length >= 4);
const round = (p) => p.map((v) => Math.round(v * 100) / 100);
const blocks = [];
for (const east of marina) {
  // East-bound: +x overall.
  if (east.points.at(-1)[0] <= east.points[0][0]) continue;
  const west = marina.find((e) => e.a === east.b && e.b === east.a);
  if (!west || west.points.length !== east.points.length) continue;
  const south = east.points.slice(1, -1).map(round), north = west.points.slice(1, -1).reverse().map(round);
  // Keep straight pairs only: both sides parallel within a metre over their length.
  const gap = south.map((p, i) => Math.hypot(p[0] - north[i][0], p[1] - north[i][1]));
  if (Math.max(...gap) - Math.min(...gap) > 1.5) continue;
  blocks.push({ id: east.id + '+' + west.id, widthM: east.widthM, south, north });
}
blocks.sort((a, b) => b.south[0][0] - a.south[0][0]);
writeFileSync(new URL('./alignment.json', import.meta.url), JSON.stringify({ source: 'public/tiles/sf/roads.json (DataSF street centrelines)', blocks }, null, 1) + '\n');
console.log(blocks.length, 'blocks', blocks.map((b) => b.id + ' ' + Math.round(Math.hypot(b.south[0][0] - b.south.at(-1)[0], b.south[0][1] - b.south.at(-1)[1])) + ' m').join('; '));
