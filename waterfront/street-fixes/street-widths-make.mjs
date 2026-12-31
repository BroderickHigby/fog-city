// LC_ALL=C node waterfront/street-fixes/street-widths-make.mjs
// Writes street-widths.json: the junction paint, signal poles and corner posts on Bay Street, at the
// Marine Drive bend on the Great Highway and on the two-level streets once the carriageways have their real width (street-widths.mjs).
//  - Junction paint and signals: the pipeline's own buildMarkings() and buildFurniture() on the
//    corrected roads, with the facts read back from the shipped records (crosswalk style, stop bars).
//    The same call on the shipped roads gives the shipped records: street-widths.spec-node.mjs checks it.
//  - Corner posts: a shipped post on the south side moves north with the south kerb.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { encodeJunction } from '../../pipeline/build-street-detail.ts';
import { buildFurniture } from '../../pipeline/lib/street-furniture.ts';
import { buildMarkings } from '../../pipeline/lib/street-markings.ts';
import { correctPresidioRoads } from '../presidio/mason.mjs';
import { correctEmbarcaderoRoads } from '../embarcadero/junctions.mjs';
import { correctHillstoneKerb } from './hillstone-kerb.mjs';
import { HIGHWAY_NODES } from './great-highway.mjs';
import { POLE_MOVES, TWO_LEVEL_NODES } from './two-level.mjs';
import { ARGUELLO } from '../arguello/width.mjs';
import { INNER_SUNSET_NODES } from '../inner-sunset/width.mjs';
import { BAY_NODES, BAY_STREET, MARINE_BEND, correctStreetWidths } from './street-widths.mjs';

const dir = new URL('../../public/tiles/sf/', import.meta.url);
const json = (f) => JSON.parse(fs.readFileSync(new URL(f, dir)));
export const NODES = Object.freeze([...BAY_STREET.nodes, ...BAY_STREET.ends, ...MARINE_BEND.nodes, ...HIGHWAY_NODES, ...TWO_LEVEL_NODES, ...ARGUELLO.nodes, ...INNER_SUNSET_NODES]);
const r2 = (v) => Math.round(v * 100) / 100;

/** The pipeline's junction and signal records at NODES on this road graph. */
export function pipelineDetail(roads) {
  const here = new Set(NODES), shipped = json('street-markings.json').junctions.filter((j) => here.has(j.id));
  const furniture = json('street-furniture.json'), rows = json('signals.json').signals.filter((s) => s.kind === 'signal');
  const facts = {
    continental: new Set(shipped.filter((j) => j.legs.some((l) => l[7] === 'c')).map((j) => j.id)),
    signals: new Set(rows.map((s) => s.node)),
    stopApproaches: new Set(furniture.stopSigns.map((s) => { const [, n, e] = s.id.split(':'); return `${n}|${e}`; })),
  };
  const near = { ...roads, nodes: roads.nodes.filter((n) => here.has(n.id)) }, heights = new Map(near.nodes.map((n) => [`${n.x},${n.z}`, n.y]));
  const { junctions } = buildMarkings(near, facts, (x, z) => heights.get(`${x},${z}`));
  const ped = new Map(rows.map((s) => [s.node, { ped: s.ped }]));
  return { junctions: junctions.map(encodeJunction), signals: buildFurniture(roads, junctions, ped, facts.stopApproaches).signals.filter((s) => here.has(s.node)) };
}

/** The shipped corner posts on the south side, moved with the south kerb. */
export function movedCorners() {
  const nodes = new Map(json('roads.json').nodes.map((n) => [n.id, n])), dist = 2 * BAY_STREET.shift;
  return json('street-signs.json').corners.filter((c) => BAY_NODES[c.node]).flatMap((c) => {
    const n = nodes.get(c.node), to = BAY_NODES[c.node], nx = (to[0] - n.x) / BAY_STREET.shift, nz = (to[1] - n.z) / BAY_STREET.shift;
    return (c.x - n.x) * nx + (c.z - n.z) * nz > 0 ? [] : [{ ...c, x: r2(c.x + nx * dist), z: r2(c.z + nz * dist) }];
  });
}

export function streetWidthDetail() {
  const detail = pipelineDetail(correctStreetWidths(correctHillstoneKerb(correctEmbarcaderoRoads(correctPresidioRoads(json('roads.json'))))));
  const signals = detail.signals.map((s) => { const m = POLE_MOVES[s.id]; return m ? { ...s, x: r2(s.x + m[0]), z: r2(s.z + m[1]) } : s; });
  return { ...detail, signals, corners: movedCorners() };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = streetWidthDetail();
  const text = '{\n"source": "waterfront/street-fixes/street-widths-make.mjs",\n'
    + ['junctions', 'signals', 'corners'].map((k) => `"${k}": [\n${out[k].map((v) => JSON.stringify(v)).join(',\n')}\n]`).join(',\n') + '\n}\n';
  fs.writeFileSync(new URL('./street-widths.json', import.meta.url), text);
  console.log('junctions', out.junctions.length, 'signals', out.signals.length, 'corners', out.corners.length);
}
