// walkToCab (scenarios/on-foot.mjs): a car that stands at the cab's door side sends the walker round.
import test from 'node:test';
import assert from 'node:assert/strict';
import { walkToCab } from './scenarios/on-foot.mjs';

/** A stub session: the walker moves 1 m a look toward its goal's last point, and stops at `wall` (a car in the way). */
function stub({ wall, taxiAt, start = { x: 0, z: 10 } }) {
  const s = { goals: [], last: null };
  let t = 0, p = { ...start };
  const view = () => {
    const target = taxiAt(p) ? { kind: 'taxi' } : wall(p) ? { kind: 'traffic' } : null;
    return { t, onFoot: { ...p, y: 0 }, extra: { foot: { target, prompt: target ? 'F' : '' } } };
  };
  s.last = view();
  s.goal = async (g) => { s.goals.push(g); };
  s.until = async (what, done, { sim, fail }) => {
    const g = s.goals.at(-1), t0 = t;
    for (;;) {
      // (the page's foot-path goal: the points in turn)
      g.at ??= 0;
      while (g.at < g.points.length - 1 && Math.hypot(g.points[g.at][0] - p.x, g.points[g.at][1] - p.z) < 1) g.at++;
      const [tx, tz] = g.points[g.at], d = Math.hypot(tx - p.x, tz - p.z);
      const next = d < 1 ? { x: tx, z: tz } : { x: p.x + (tx - p.x) / d, z: p.z + (tz - p.z) / d };
      if (!wall(next)) p = next;
      t += 1;
      const v = (s.last = view());
      if (done(v)) return v;
      const why = fail?.(v);
      if (why) { const { StepFailed } = await import('../playthrough/session.mjs'); throw new StepFailed(why); }
      if (t - t0 > sim) throw new Error('timeout');
    }
  };
  return s;
}

test('a car beside the door side sends the walker to the far side of the cab', async () => {
  // The cab at (0, 0) faces north; the walker comes from the east (+x); a car stands east of it, x 1.5 to 4.
  const s = stub({ wall: (p) => p.x > 1.5 && p.x < 4 && Math.abs(p.z) < 3, taxiAt: (p) => p.x < -1.5 && p.x > -2.6 && Math.abs(p.z) < 1.5, start: { x: 6, z: 0 } });
  const r = await walkToCab(s, { x: 0, z: 0, heading: 0 }, { sim: 200 });
  assert.notEqual(r.spot, 'door side');
  assert.equal(s.last.extra.foot.target.kind, 'taxi');
  assert.ok(r.tried.length >= 1);
});

test('with the door side free the walker takes it', async () => {
  const s = stub({ wall: () => false, taxiAt: (p) => Math.abs(p.x) < 2.6 && Math.abs(p.z) < 3 });
  const r = await walkToCab(s, { x: 0, z: 0, heading: 0 });
  assert.equal(r.spot, 'door side');
  assert.deepEqual(r.tried, []);
});
