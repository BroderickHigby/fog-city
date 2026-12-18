// LC_ALL=C node --test waterfront/embarcadero/median-jogs.spec-node.mjs
// The five Embarcadero median jogs north of Broadway (junctions.mjs MEDIAN_JOGS; drive notes
// 2026-11-29: "the Green Street median kerb at course metre about 1,002 still stands in the right
// lane"). Each carriageway is joined straight through its median node; the route, the route kerbs,
// the junction paint, the signal poles and the corner posts follow; no kerb and no post stands in a
// lane the race uses; the course is 22.5 m shorter.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { decodeColliderPack } from '../../src/sim/pack.ts';
import { buildWorld } from '../../src/sim/world.ts';
import { replaceLandmarkWorld } from '../../src/io/landmark-world.ts';
import { propsFromStreetDetail, propIndex, propsNear } from '../../src/sim/props.ts';
import { buildItinerary, makeRoute } from '../route.mjs';
import { makeCurbs } from '../curbs.mjs';
import { correctPresidioRoads, extendItinerary } from '../presidio/mason.mjs';
import { correctPresidioStreetDetail } from '../presidio/street-detail.mjs';
import { correctHillstoneKerb } from '../street-fixes/hillstone-kerb.mjs';
import { correctEmbarcaderoRoads, embarcaderoCorrection, MEDIAN_JOGS, DATASF_BEFORE } from './junctions.mjs';
import { correctEmbarcaderoStreetDetail, MEDIAN_JOG_DETAIL } from './street-detail.mjs';
import { trimJunctionCurbs } from './curbs.mjs';
import { medianJogDetail } from './median-jogs-make.mjs';

const dir = new URL('../../public/tiles/sf/', import.meta.url);
const read = (f) => fs.readFileSync(new URL(f, dir));
const json = (f) => JSON.parse(read(f));
const raw = json('roads.json');
const before = correctHillstoneKerb(correctPresidioRoads(raw));
const roads = correctHillstoneKerb(correctEmbarcaderoRoads(correctPresidioRoads(raw)));
const rawRoute = makeRoute(extendItinerary(buildItinerary(before), before));
const route = makeRoute(extendItinerary(buildItinerary(roads), roads));
const tiles = replaceLandmarkWorld(decodeColliderPack(read('world.colliders.bin')).tiles, 'sf').tiles;
const world = buildWorld(tiles, null, json('boundary.json'));
const fix = embarcaderoCorrection();
const NODES = Object.keys(MEDIAN_JOGS);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

test('five more carriageway joins: each meets on its own straight, and the race route keeps its lane through them', () => {
  for (const id of NODES) {
    const j = fix.junctions[id];
    for (const side of ['nb', 'sb']) {
      const c = j[side];
      const into = roads.edges.find((e) => e.id === c.into), out = roads.edges.find((e) => e.id === c.out);
      assert.deepEqual(into.points.at(-1), out.points[0], `${id} ${side}: the two edges share one point`);
      assert.ok(DATASF_BEFORE[c.into] && DATASF_BEFORE[c.out]);
    }
    // the route: no swerve into the median (the shipped route turned 48, 92, 44 degrees in 33 m at Green St)
    const s0 = route.nearest(...j.nb.from).s - 30, s1 = route.nearest(...j.nb.to).s + 30;
    let worst = 0;
    for (let s = s0; s < s1; s += 2) worst = Math.max(worst, Math.abs(wrap(route.at(s + 8).heading - route.at(s).heading)));
    assert.ok(worst < .3, `${id}: the route turns ${(worst * 57.3).toFixed(1)} degrees in 8 m`);
  }
});

test('the course is 22.5 m shorter: the five detours, and nothing else moves', () => {
  const detour = (j) => Math.hypot(j.node[0] - j.nb.from[0], j.node[1] - j.nb.from[1]) + Math.hypot(j.nb.to[0] - j.node[0], j.nb.to[1] - j.node[1]) - j.nb.joinLength;
  const five = NODES.reduce((sum, id) => sum + detour(fix.junctions[id]), 0), all = Object.values(fix.junctions).reduce((sum, j) => sum + detour(j), 0);
  assert.ok(Math.abs(five - 22.5) < .1, 'the five: ' + five.toFixed(2));
  // (the route without any join is longer by all seven: Washington St and Broadway, and these five)
  assert.ok(Math.abs(rawRoute.length - route.length - all) < .05, (rawRoute.length - route.length).toFixed(2) + ' vs ' + all.toFixed(2));
  const d = (r, name) => r.districts.find((x) => x.name === name).s;
  assert.ok(Math.abs(d(rawRoute, 'Marina Green') - d(route, 'Marina Green') - all) < .05);
});

test('the Green St kerb is out of the lane: no route kerb in the northbound carriageway at any of the five', () => {
  const curbs = trimJunctionCurbs(makeCurbs(route, roads, world), { roads, world });
  for (const id of NODES) {
    const c = fix.junctions[id].nb, s0 = route.nearest(...c.from).s - 25, s1 = route.nearest(...c.to).s + 25;
    let hits = 0;
    for (let s = s0; s <= s1; s += .5) {
      const half = route.street(s).width / 2 - .6;
      for (let v = -half; v <= half; v += .5) { const p = route.at(s, v); if (curbs.contact(p.x, p.z) > .01) hits++; }
    }
    assert.equal(hits, 0, `${id}: ${hits} kerb samples in the carriageway`);
  }
  // the shipped route kerb stood 2.5 m into the right lane at Green St
  const was = makeCurbs(rawRoute, before, world);
  // (sampled across the real carriageway, the straight join: the old kerb followed the jog across it)
  let old = 0;
  const g = fix.junctions.n34014000.nb;
  for (let t = 0; t <= g.length; t += .5) for (let v = -6.5; v <= 6.5; v += .5) {
    const x = g.from[0] + g.dir[0] * t - g.dir[1] * v, z = g.from[1] + g.dir[1] * t + g.dir[0] * v;
    if (was.contact(x, z) > .01) old++;
  }
  assert.ok(old > 5, 'the shipped kerb in the lane: ' + old);
});

test('nothing stands in either carriageway at the five: the poles and posts are the pipeline builders\' output on the joined roads', () => {
  const shipped = correctPresidioStreetDetail({ markings: json('street-markings.json'), furniture: json('street-furniture.json'), signs: json('street-signs.json') });
  const detail = correctEmbarcaderoStreetDetail(shipped);
  const w = { ...world };
  w.props = propsFromStreetDetail({ furniture: detail.furniture, trees: json('street-trees.json'), signs: detail.signs });
  propIndex(w);
  for (const id of NODES) {
    for (const side of ['nb', 'sb']) {
      const c = fix.junctions[id][side];
      const half = roads.edges.find((e) => e.id === c.into).widthM / 2 - .5;
      for (let t = -20; t <= c.length + 20; t += 1) for (let v = -half; v <= half; v += 1) {
        const [ux, uz] = t < 0 ? c.inDir : t > c.length ? c.outDir : c.dir, o = t < 0 ? c.from : t > c.length ? c.to : c.from, dd = t < 0 ? t : t > c.length ? t - c.length : t;
        const x = o[0] + ux * dd - uz * v, z = o[1] + uz * dd + ux * v;
        assert.deepEqual(propsNear(w, x, z, .5).map((p) => p.id), [], `${id} ${side} at ${x.toFixed(1)},${z.toFixed(1)}`);
      }
    }
  }
  // the records are the generator's output, and the Green St post moved off the joined lane
  assert.deepEqual(JSON.parse(JSON.stringify(medianJogDetail())), JSON.parse(JSON.stringify({ junctions: Object.values(MEDIAN_JOG_DETAIL.junctions),
    signals: Object.values(MEDIAN_JOG_DETAIL.signals), removeCorners: [...MEDIAN_JOG_DETAIL.removeCorners], addCorners: [...MEDIAN_JOG_DETAIL.addCorners] })));
  assert.ok(MEDIAN_JOG_DETAIL.removeCorners.includes('corner:n34014000:0'));
});
