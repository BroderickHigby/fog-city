// LC_ALL=C node waterfront/embarcadero/median-jogs-make.mjs
// Writes median-jogs.json: the street detail at the five Embarcadero median nodes north of
// Broadway (junctions.mjs MEDIAN_JOGS) once their carriageways are joined straight.
//  - Junction paint: paint.mjs junctionRecord() on the joined roads, as at Washington St and
//    Broadway, with the pipeline's rule for the crosswalks and stop bars (no photo was measured
//    here): each crosswalk 3 m wide from where the kerb return or the DataSF straight ends, a stop
//    bar 1.2 m before it on each approach of a signalled node.
//  - Signal poles: the pipeline's own buildFurniture() on the joined roads and these records (the
//    same pole ids). Corner posts: a shipped post that now stands on a carriageway goes; a node left
//    with no post gets the pipeline's buildStreetSigns() inferred post (no surveyed sign row is used).
// The shipped records put the northbound crosswalks and stop bars on the jog into the median node,
// the Green St corner post in the joined northbound lane and the northbound signal poles at Lombard
// St, Bay St and North Point St in the joined lanes. median-jogs.spec-node.mjs runs this again and compares.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildFurniture, offStreet, streetIndex } from '../../pipeline/lib/street-furniture.ts';
import { buildStreetSigns } from '../../pipeline/lib/street-signs.ts';
import { correctPresidioRoads } from '../presidio/mason.mjs';
import { correctHillstoneKerb } from '../street-fixes/hillstone-kerb.mjs';
import { correctEmbarcaderoRoads, MEDIAN_JOGS } from './junctions.mjs';
import { junctionRecord } from './paint.mjs';

const dir = new URL('../../public/tiles/sf/', import.meta.url);
const json = (f) => JSON.parse(fs.readFileSync(new URL(f, dir)));
/** A street-markings.json record as the pipeline's Junction (street-detail.mjs decodeForPipeline). */
const decode = (r) => ({ id: r.id, x: r.x, z: r.z, kind: r.k, ring: [], legs: r.legs.map((l) => ({ edge: l[0], ux: l[1], uz: l[2], ox: l[3], oz: l[4], half: l[5], mouth: l[6], crosswalk: l[7] ? { style: 'continental', from: l[8], to: l[9] } : null, stop: l[10] > 0 ? { at: l[10], v0: l[11], v1: l[12] } : null })) });

/** The five nodes' junction records, signal poles and corner posts on the joined roads. */
export function medianJogDetail() {
  const roads = correctHillstoneKerb(correctEmbarcaderoRoads(correctPresidioRoads(json('roads.json'))));
  const nodes = Object.keys(MEDIAN_JOGS);
  const signalRows = json('signals.json').signals.filter((s) => s.kind === 'signal');
  const signalled = new Set(signalRows.map((s) => s.node));
  const stops = new Set(json('street-furniture.json').stopSigns.map((s) => { const [, n, e] = s.id.split(':'); return n + '|' + e; }));
  const junctions = nodes.map((id) => junctionRecord(id, roads, { signalled: signalled.has(id) }));
  const ped = new Map(signalRows.map((s) => [s.node, { ped: s.ped }]));
  const decoded = junctions.map(decode);
  const nearby = streetIndex(roads);
  const shipped = json('street-signs.json').corners.filter((c) => nodes.includes(c.node));
  const removeCorners = shipped.filter((c) => !offStreet(nearby, c.x, c.z)).map((c) => c.id);
  const left = new Set(shipped.filter((c) => !removeCorners.includes(c.id)).map((c) => c.node));
  const inferred = buildStreetSigns(roads, decoded, []).corners.filter((c) => nodes.includes(c.node) && !left.has(c.node));
  return {
    junctions,
    signals: buildFurniture(roads, decoded, ped, stops).signals.filter((p) => nodes.includes(p.node)),
    removeCorners,
    // (an added post takes an id the node's shipped posts do not use)
    addCorners: inferred.map((c) => (shipped.some((o) => o.id === c.id && !removeCorners.includes(o.id)) ? { ...c, id: c.id + 'b' } : c)),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = medianJogDetail();
  const file = new URL('./median-jogs.json', import.meta.url);
  const line = (v) => JSON.stringify(v);
  const text = '{\n"source": "waterfront/embarcadero/median-jogs-make.mjs",\n'
    + ['junctions', 'signals', 'removeCorners', 'addCorners'].map((k) => '"' + k + '": [\n' + out[k].map(line).join(',\n') + '\n]').join(',\n') + '\n}\n';
  fs.writeFileSync(file, text);
  console.log('junctions', out.junctions.length, 'signals', out.signals.length, 'corners removed', out.removeCorners, 'added', out.addCorners.map((c) => c.id));
}
