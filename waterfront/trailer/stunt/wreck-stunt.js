// The stunt layer on Dax's wreck (trailer/index.js, ?trailer=dax-wreck&stunt=1; trailer only). With wreck.mjs STUNT_WRECK
// (the roll rate cut at each hit) and wreck-fx.js `parts` (the bumper, a mirror, a wheel cover and glass thrown off), this
// adds the dust of each hit and of the body sliding on the road (the race's smoke, stunt-fx.js). Wreck test 2: the car's
// dressing (wreck-dress.js): damage that grows hit by hit, the windscreen cracked (not hidden) at the first hard hit on its
// side or roof, a modelled underside, and door mirrors that go when the flying mirrors leave.
import { createStuntFx, stuntParticles } from './stunt-fx.js';
import { createWreckDress } from './wreck-dress.js';
import { damageSchedule } from './wreck-dress.mjs';
import { wreckSparks } from './wreck-sparks.mjs';

/** Dust events for a wreck (pure): each hit, and every 0.12 s while the body slides on a face. place(a, c) -> { x, y, z, heading }. */
export function wreckDustEvents(sim, place) {
  const out = [];
  for (const e of sim.events) {
    if (e.kind !== 'hit' && e.kind !== 'trip') continue;
    const p = place(e.a, e.c);
    out.push({ t: e.t, kind: 'touch', x: p.x, y: p.y, z: p.z, heading: p.heading, speed: Math.max(5, (e.speed ?? 5) * 1.4), v: Math.max(4, e.slide ?? 6) });
  }
  let last = -1;
  for (const f of sim.frames) {
    if (f.phase !== 'roll' || f.scrape < 0.3 || f.t - last < 0.12) continue;
    last = f.t;
    const p = place(f.a, f.c);
    out.push({ t: f.t, kind: 'touch', x: p.x, y: p.y, z: p.z, heading: p.heading, speed: 4 + 4 * f.scrape, v: f.v });
  }
  return out.sort((a, b) => a.t - b.t);
}

/** The first hard hit on a side or the roof: the windscreen goes (s of the shot, or null). */
export function glassGoesAt(sim) {
  return sim.events.find((e) => e.kind === 'hit' && e.face !== 'wheels')?.t ?? null;
}

export function createWreckStunt({ scene, camera, sim, place, race, seed = 2812, mirrorsAt = [null, null] }) {
  const fx = createStuntFx(scene, camera);
  const events = wreckDustEvents(sim, place);
  // (sparks: the landing tunes' short bright streaks thrown back and up, wreck test 2 verdict note 5; wreck-fx.js draws none with `parts`)
  fx.set({ sparks: wreckSparks(sim, place, seed), puffs: stuntParticles(events, { seed: seed ^ 0xd057, heading: (e) => e.heading, speedOf: (e) => e.v }).puffs });
  const glassAt = glassGoesAt(sim);
  const schedule = damageSchedule(sim, { glassAt });
  let dress = null, tries = 0;
  return {
    update(t) {
      fx.update(t);
      // (his car's view loads with the race: dress it on the first frame it is there)
      if (!dress && tries < 600) { tries++; try { dress = createWreckDress(race?.test?.({ daxSeat: true })?.view, { schedule, mirrorsAt, glowOffAt: sim.clipAt }); } catch (error) { dress = null; console.warn('wreck dress', error); tries = 600; } }
      dress?.update(t);
    },
    info: () => ({ ...fx.info(), dustEvents: events.length, glassAt, damageMarks: schedule.marks, dress: dress?.info() ?? null }),
  };
}
