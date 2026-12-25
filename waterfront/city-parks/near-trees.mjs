// The parks' trees that stand in the start area (load-time/start-area.mjs), for the game's first script: trees-near.json.
// All of them (trees.json) come with the rest of the city (far-trees.mjs). After trees.json has changed:
//   node waterfront/city-parks/near-trees.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { START_AREA, TABLE_MARGIN_M } from '../load-time/start-area.mjs';

const ALL = new URL('./trees.json', import.meta.url);
export const NEAR = new URL('./trees-near.json', import.meta.url);

export function nearTrees() {
  const { forms, rows } = JSON.parse(readFileSync(ALL, 'utf8')), { ix0, ix1, iz0, iz1 } = START_AREA, m = TABLE_MARGIN_M;
  return { forms, rows: rows.filter(([, x, z]) => x >= ix0 * 500 - m && x <= (ix1 + 1) * 500 + m && z >= iz0 * 500 - m && z <= (iz1 + 1) * 500 + m) };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) writeFileSync(NEAR, JSON.stringify(nearTrees()) + '\n');
