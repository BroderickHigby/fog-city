// The Presidio's forest as data, for the renderer (forest.js) and the collisions (world.mjs).
// The rows are one string and are read when asked for: a phone at Low has no forest (its memory is full on
// this drive), and then it keeps no lists either.
import packed from './forest.json' with { type: 'json' };
import { inBridgeWay } from './bridge-way.mjs';
import { hash, SPECIES } from '../ggp-ground/tree-plan.mjs';

const FIRST_ID = 830000000;
const rows = () => packed.split(' ').map((row) => row.split(',').map(Number));
/** No forest at Low: neither drawn nor solid. */
export const hasForest = (search = globalThis.location?.search ?? '') => new URLSearchParams(search).get('quality') !== 'low';
/** Drawn trees: { id, x, z, species, height, seed }. */
export const forestTrees = () => rows().map(([x, z, s, height], i) => ({ id: FIRST_ID + i, x, z, species: SPECIES[s], height, seed: Math.floor(hash(i, 21) * 1e6) })).filter((t) => !inBridgeWay(t.x, t.z));
/** The same trees as street-tree records, for the props a car can hit: [id, x, z, class (0 broadleaf, 1 conifer), height]. */
export const forestProps = () => rows().map(([x, z, s, height], i) => [FIRST_ID + i, x, z, s === 1 || s === 2 ? 1 : 0, height]).filter(([, x, z]) => !inBridgeWay(x, z));
