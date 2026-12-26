// Delivery: five drops on a clock, picked on the streets round the start (drops.mjs).
// Pure: no DOM, no three.js, no clock.
import { groundWater } from '../../../src/sim/world.ts';
import { DROPS, pickDrops } from '../drops.mjs';
import { local, makeRun, medalFor } from './shared.mjs';

const RULES = Object.freeze({ seconds: 150, drops: DROPS.count, reach: 10, stop: 3, ring: DROPS.ring, apart: DROPS.apart });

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
  task: () => 'Stop at each door!',
  /** `extra.drops`: the doors [{ x, z, street }]; left out, they are picked on `extra.roads` round the start (off `extra.world`'s water). */
  createRun(ch, extra = {}) {
    const drops = extra.drops ?? pickDrops(extra.roads, ch.id, ch.start, { ok: extra.world ? (x, z) => !groundWater(extra.world, x, z) : null });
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
      const d = st.drops[st.next];
      hud({ clock: left, progress: st.next / total, target: { x: d.x, z: d.z, label: 'Drop ' + (st.next + 1) },
        lines: [`${st.next + 1} of ${total} · ${d.street}`, ...(st.next ? [] : ['Stop at the door'])] });
    });
  },
  notify: (e) => (e.type === 'drop' ? { toast: `Drop ${e.n} delivered · ${e.street}` } : null),
});
