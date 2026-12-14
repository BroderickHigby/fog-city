// Damage: the fare shifts and the ride alongs with a watch on each hit that the meter charges
// (damage.page.js). The play is the same as fares-<start> and ride-<start>; the last step gives the
// list of hits (what was hit, how fast, the charge) and of fares (quote, pay, damage, lateness), so a
// run shows why a fare paid less than its quote. Ids: damage-fares-<start>, damage-ride-<start>.
import { scenarios as fares } from './fares.mjs';
import { scenarios as rides } from './ride-along.mjs';

const page = new URL('./damage.page.js', import.meta.url);

function withWatch(base) {
  return {
    ...base,
    id: 'damage-' + base.id,
    title: base.title + ', with the damage watch',
    // (the watch goes after the page files of the play itself, if it has any)
    page: [base.page ?? [], page].flat(),
    async run(s, o) {
      try { await base.run(s, o); }
      finally {
        await s.step('Damage log', async () => {
          const log = await s.eval(() => window.__pt.damageLog?.() ?? null);
          if (!log) return { error: 'no damage watch in the page' };
          const by = {};
          for (const h of log.hits) if (h.charged) { const k = h.what; by[k] ??= { hits: 0, cents: 0 }; by[k].hits++; by[k].cents += h.charge; }
          return { charged: log.hits.filter((h) => h.charged).length, byWhat: by, fares: log.fares, hits: log.hits, open: log.open };
        });
      }
    },
  };
}

export const scenarios = [...fares, ...rides].map(withWatch);
