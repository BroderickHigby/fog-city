// The trees of Lands End for the renderer (index.js) and for the collisions (world.mjs). None at Low, as in the Presidio.
import bits from './data.mjs';
import { treesOf } from './plan.mjs';

export const hasLandsEnd = (search = globalThis.location?.search ?? '') => { const q = new URLSearchParams(search); return q.get('quality') !== 'low' && q.get('landsEnd') !== '0'; };
export const landsEndTrees = () => treesOf(Uint8Array.from(atob(bits), (c) => c.charCodeAt(0)));
/** The same trees as street-tree records, for the props a car can hit: [id, x, z, class (0 broadleaf, 1 conifer), height]. */
export const landsEndProps = () => landsEndTrees().map((t) => [t.id, t.x, t.z, t.conifer, t.height]);
