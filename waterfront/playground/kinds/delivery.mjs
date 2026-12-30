// Delivery: five drops on a clock, picked on the streets round the start (drops.mjs).
// Pure: no DOM, no three.js, no clock.
import { groundWater } from '../../../src/sim/world.ts';
import { DROPS, pickDrops } from '../drops.mjs';
import { createNavigator, progressOn } from '../waypoint.mjs';
import { local, makeRun, medalFor } from './shared.mjs';

const RULES = Object.freeze({ seconds: 150, drops: DROPS.count, reach: 10, stop: 3, ring: DROPS.ring, apart: DROPS.apart });

// (one navigator for each road file: building it walks every street)
const navigators = new WeakMap();
const navigatorFor = (roads) => {
  if (!roads?.nodes || !roads?.edges) return null;
  if (!navigators.has(roads)) navigators.set(roads, createNavigator(roads));
  return navigators.get(roads);
};
/** The way to steer: a point this far ahead along the streets [m]. Off the way by more than OFF m, the way is found again. */
const AIM_M = 35, OFF_M = 30;
function along(route, s) {
  const { points, cum } = route;
  for (let i = 1; i < points.length; i++) if (cum[i] >= s) {
    const t = (s - cum[i - 1]) / (cum[i] - cum[i - 1] || 1);
    return { x: points[i - 1][0] + (points[i][0] - points[i - 1][0]) * t, z: points[i - 1][1] + (points[i][1] - points[i - 1][1]) * t };
  }
  const [x, z] = points[points.length - 1];
  return { x, z };
}

export function deliveryScore(drops, total, secondsLeft, clean) {
  const score = drops * 200 + (drops === total ? Math.round(Math.max(0, secondsLeft) * 5) + (clean ? 100 : 0) : 0);
  return { score, medal: medalFor(score, [600, 1000, 1250]), detail: `${drops} of ${total} drops${clean && drops === total ? ' · no scrapes' : ''}` };
}

export const delivery = Object.freeze({
  id: 'delivery', label: 'Delivery', colour: '#7ee8c3', glyph: 'D',
  rules: RULES,
  icon(g) { // a parcel
    g.beginPath(); g.rect(-0.5, -0.42, 1, 0.88); g.stroke();
    g.beginPath(); g.moveTo(-0.5, -0.1); g.lineTo(0.5, -0.1); g.moveTo(0, -0.42); g.lineTo(0, -0.1); g.stroke();
  },
  /** `at`: the start only (the drops come from drops.mjs when the run starts). */
  resolve: (c) => ({ ...c, start: local(c.at) }),
  goal: () => `${RULES.drops} drops · ${RULES.seconds} s`,
  task: () => 'Stop at each gold marker',
  /** `extra.drops`: the doors [{ x, z, street }]; left out, they are picked on `extra.roads` round the start (off `extra.world`'s water). */
  createRun(ch, extra = {}) {
    // (the doors in the order of the shortest drive along the streets, and the way to the next one shown on the arrow:
    // the straight line pointed through the blocks and across the one-way streets)
    const nav = extra.drops ? null : navigatorFor(extra.roads);
    const roadDist = nav && ((a, b) => nav.route(a, b)?.length ?? Math.hypot(a.x - b.x, a.z - b.z) * 2);
    const drops = extra.drops ?? pickDrops(extra.roads, ch.id, ch.start, { ok: extra.world ? (x, z) => !groundWater(extra.world, x, z) : null, dist: roadDist });
    let way = null, wayTo = -1, wayAt = 0;
    const guide = (p, d, n, t) => {
      if (!nav) return null;
      let on = way && wayTo === n ? progressOn(way, p.x, p.z) : null;
      if (!on || (on.d > OFF_M && t - wayAt > 1)) {
        way = nav.route(p, d); wayTo = n; wayAt = t;
        on = way ? progressOn(way, p.x, p.z) : null;
      }
      if (!way || !on) return null;
      return { aim: along(way, Math.min(way.length, on.s + AIM_M)), metres: Math.max(0, way.length - on.s) + on.d };
    };
    return makeRun({ drops, next: 0, hits: null, scrapes: 0 }, (s, st, events, hud) => {
      const car = s.car;
      const R = RULES, left = R.seconds - s.t, drop = st.drops[st.next];
      if (st.hits === null || car.hits < st.hits) st.hits = car.hits ?? 0;
      if ((car.hits ?? 0) > st.hits) { st.scrapes++; st.hits = car.hits; }
      const p = s.onFoot ?? car;
      if (drop && Math.hypot(p.x - drop.x, p.z - drop.z) <= R.reach && Math.abs(s.onFoot ? 0 : car.speed) <= R.stop) {
        events.push({ type: 'drop', n: st.next + 1, street: drop.street });
        st.next++;
      }
      const total = st.drops.length;
      if (st.next >= total || left <= 0) {
        const r = deliveryScore(st.next, total, left, st.scrapes === 0);
        return st.next ? { status: 'done', result: r, hud: st.hud, events } : { status: 'failed', reason: 'Out of time.', hud: st.hud, events };
      }
      const d = st.drops[st.next], g = guide(p, d, st.next, s.t);
      hud({ clock: left, progress: st.next / total, target: { x: d.x, z: d.z, label: 'Drop ' + (st.next + 1), ...(g ?? {}) },
        lines: [`${st.next + 1} of ${total} · ${d.street}`, ...(st.next ? [] : ['Stop at the gold marker'])] });
    });
  },
  notify: (e) => (e.type === 'drop' ? { toast: `Drop ${e.n} delivered · ${e.street}` } : null),
});
