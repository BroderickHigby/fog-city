// LC_ALL=C node --test waterfront/embarcadero/signal-arms.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FAR_ARMS, PLAZA_ARMS, SIGNAL_CHANGES, correctRouteSignals } from './signal-arms.mjs';
import { correctEmbarcaderoRoads } from './junctions.mjs';
import { prepareStreetDetail } from '../world.mjs';

const json = (f) => JSON.parse(readFileSync(new URL('../../public/tiles/sf/' + f, import.meta.url), 'utf8'));
const shipped = json('street-furniture.json');
const { furniture } = prepareStreetDetail({ furniture: shipped, markings: json('street-markings.json'), signs: json('street-signs.json') });
const byId = new Map(furniture.signals.map((s) => [s.id, s]));

test('every change names a surveyed signal, and each far arm repeats one', () => {
  for (const id of Object.keys(SIGNAL_CHANGES)) assert.ok(shipped.signals.some((s) => s.id === id), id);
  for (const a of FAR_ARMS) {
    const near = byId.get(a.of), arm = byId.get(a.id);
    assert.ok(near && arm, a.id);
    // The same phase: the same junction and the same approach.
    assert.equal(arm.node, near.node);
    assert.equal(`sig:${arm.node}:${arm.approach}`, a.of);
    assert.equal(arm.heading, near.heading);
    // It stands across the junction, ahead of the drivers that the near signal faces.
    const ahead = (arm.x - near.x) * -Math.sin(near.heading) + (arm.z - near.z) * Math.cos(near.heading);
    assert.ok(ahead > 25 && ahead < 60, `${a.id} ${ahead}`);
  }
});

test('no pole of the corrected corners stands in a traffic lane, and every arm reaches over one', () => {
  const roads = correctEmbarcaderoRoads(json('roads.json'));
  const lanes = (roads.edges ?? roads).filter((e) => e.name === 'The Embarcadero');
  const depth = (x, z) => {
    let best = -Infinity;
    for (const e of lanes) for (let i = 1; i < e.points.length; i++) {
      const [ax, az] = e.points[i - 1], [bx, bz] = e.points[i], ux = bx - ax, uz = bz - az, l2 = ux * ux + uz * uz;
      // (the last meters of a side end on a shared node in the median: not a lane)
      if (l2 < 26 * 26) continue;
      const t = Math.max(0, Math.min(1, ((x - ax) * ux + (z - az) * uz) / l2));
      best = Math.max(best, e.widthM / 2 - Math.hypot(x - ax - ux * t, z - az - uz * t));
    }
    return best;
  };
  for (const s of PLAZA_ARMS) {
    const side = s.armRight ? -1 : 1, tip = [s.x + Math.cos(s.heading) * side * s.arm, s.z + Math.sin(s.heading) * side * s.arm];
    assert.ok(depth(s.x, s.z) < 0, `${s.id} stands ${depth(s.x, s.z)} m into the lanes`);
    assert.ok(depth(...tip) > 2, `${s.id} tip`);
  }
  for (const id of ['sig:n24550000:c12552201', 'sig:n24550000:c12553102', ...FAR_ARMS.map((a) => a.id)]) {
    const s = byId.get(id);
    assert.ok(depth(s.x, s.z) < 0.4, `${id} stands ${depth(s.x, s.z)} m into the lanes`);
  }
});

test('the correction is applied once and leaves another world alone', () => {
  assert.equal(correctRouteSignals(furniture), furniture);
  const other = { signals: [{ id: 'sig:a:b' }] };
  assert.equal(correctRouteSignals(other), other);
  assert.equal(correctRouteSignals(undefined), undefined);
  assert.equal(byId.size, furniture.signals.length);
});
