// Race moves: what a good piece of racing pays (2026-12-23, "make races and driving more fun"). The best
// arcade racers pay the player in boost for driving close, brave and well, and say so at once: the boost
// then buys the next move. boost.mjs already pays drifts, drafts, near misses and the launch; this adds
//  - the slingshot: draft a car for SLING.charge s, then pull out of its wake: a free push past it (the rivals have it too);
//  - the spinout: a hit that spins a rival's car round is one bottle of NOS (once per rival in `again` s);
//  - the pass: a rival passed and kept behind for `hold` s is said on the HUD and counted (no NOS: a free boost for each pass made the races too easy);
//  - big air: a clean landing after AIR.least s off the ground;
//  - the full burn: four bursts end to end with no crash gives one bottle back.
// Only cars are spun: nobody is hurt, and contact with a person or the street's traffic pays nothing.
// Pure: no three.js, no DOM, no clock, no Math.random. One step per sim tick (60 Hz), in the game
// (index.js) and in the balance race (field-race.mjs) alike.

export const SLING = Object.freeze({
  charge: 1.2, // s in a wake to be ready (time out of it drains at the same rate)
  gain: 2, // m/s the push adds, before drag
  seconds: 1, // paid over
  minSpeed: 20, // m/s
  behind: 3, // s before the next can fire
});
export const SPINOUT = Object.freeze({ units: 25, again: 10 });
export const PASS = Object.freeze({ units: 0, hold: 1, quiet: 4, minSpeed: 5 }); // (quiet: s after Go, while the grid sorts itself out)
export const AIR = Object.freeze({ least: .55, units: 5, unitsPerS: 5, most: 10, settle: .3 });
export const BURN = Object.freeze({ bursts: 4, units: 25, crash: 6 });

const HZ = 60;

/** One car's slingshot (the player's here, a rival's in rival-driver.mjs: the same rule for every car). */
export const createSling = () => ({ draft: 0, wake: null, left: 0, wait: 0 });
/**
 * One tick. c: { wake (the key of the car it drafts, or null), speed (m/s), crash (m/s, 0 for none) }.
 * Charged in the wake, fired by leaving it with the car still at speed. Returns { sling, kick (m/s^2
 * along the car), fired (the key of the car it left, or null) }.
 */
export function stepSling(g, c, dt) {
  if (!c.wake && !g.draft && !g.left && !g.wait) return { sling: g, kick: 0, fired: null };
  let { draft, wake, left, wait } = g, fired = null, kick = 0;
  wait = Math.max(0, wait - dt);
  if (c.wake) { draft = Math.min(SLING.charge, draft + dt); wake = c.wake; }
  else {
    if (draft >= SLING.charge - 1e-9 && c.speed >= SLING.minSpeed && !(c.crash > 0) && !wait) { fired = wake; left = SLING.gain; wait = SLING.behind; draft = 0; }
    draft = Math.max(0, draft - dt);
    if (!draft) wake = null;
  }
  if (c.crash > BURN.crash) left = 0;
  if (left > 1e-9) { kick = Math.min(SLING.gain / SLING.seconds, left / dt); left = Math.max(0, left - kick * dt); if (left < 1e-9) left = 0; }
  return { sling: { draft, wake, left, wait }, kick, fired };
}

export function createMoves() {
  return {
    sling: createSling(),
    spun: {}, behind: null, ahead: {}, paid: [],
    air: 0, landed: -1, flight: 0,
    chain: 0, burnt: false,
    stats: { slings: 0, spinouts: 0, passes: 0, air: 0, burns: 0 },
  };
}

/**
 * One tick. c: { tick, sinceGo (s), wake (the key of the car the player drafts, or null), speed (m/s),
 * grounded, upright, crash (m/s of this tick's hardest contact, 0 for none), order (the race's keys,
 * first to last, 'player' among them), spun (the keys of the rivals the player spun this tick), boost
 * ({ fired: 'fresh' | 'queued' | null, firing }) }. Returns { moves, units (boost), kick (m/s^2 along the
 * car), events: [{ type: 'sling' | 'spinout' | 'pass' | 'air' | 'burn', ... }] }.
 */
export function stepMoves(m, c, dt) {
  const s = { ...m, stats: { ...m.stats } }, events = [];
  let units = 0, kick = 0;
  const pay = (event, n = 0) => { units += n; events.push({ ...event, units: n }); };

  const sling = stepSling(m.sling, c, dt);
  s.sling = sling.sling; kick = sling.kick;
  if (sling.fired) { s.stats.slings++; pay({ type: 'sling', key: sling.fired }); }

  // Spinouts.
  for (const key of c.spun ?? []) {
    if (c.tick - (s.spun[key] ?? -Infinity) < SPINOUT.again * HZ) continue;
    s.spun = { ...s.spun, [key]: c.tick }; s.stats.spinouts++;
    pay({ type: 'spinout', key }, SPINOUT.units);
  }

  // Passes: `behind` holds the rivals now behind the player; one that was ahead counts after PASS.hold s.
  if (c.order?.length) {
    const me = c.order.indexOf('player'), now = new Set(me < 0 ? [] : c.order.slice(me + 1));
    const ahead = { ...s.ahead };
    if (s.behind) for (const key of now) if (!s.behind.includes(key)) ahead[key] = c.tick;
    for (const key of Object.keys(ahead)) {
      if (!now.has(key)) { delete ahead[key]; continue; }
      if (c.tick - ahead[key] < PASS.hold * HZ) continue;
      delete ahead[key];
      // (nor while the player's car stands: a rival that backs off it is no pass)
      if (c.sinceGo < PASS.quiet || c.speed < PASS.minSpeed) continue;
      const first = !s.paid.includes(key);
      if (first) { s.paid = [...s.paid, key]; s.stats.passes++; }
      pay({ type: 'pass', key, place: me + 1 }, first ? PASS.units : 0);
    }
    s.ahead = ahead; s.behind = [...now];
  }

  // Air: paid AIR.settle s after the wheels are back down, if nothing was hit and the car is on them.
  if (!c.grounded) { s.air += dt; s.landed = -1; }
  else {
    if (s.air > 0) { s.flight = s.air >= AIR.least ? s.air : 0; s.landed = s.flight ? 0 : -1; s.air = 0; }
    if (s.landed >= 0) {
      s.landed += dt;
      if (c.crash > 1 || !c.upright) s.landed = -1;
      else if (s.landed >= AIR.settle) {
        s.landed = -1; s.stats.air = Math.max(s.stats.air, s.flight);
        pay({ type: 'air', seconds: s.flight }, Math.min(AIR.most, Math.round(AIR.units + AIR.unitsPerS * (s.flight - AIR.least))));
      }
    }
  }

  // The full burn: bursts queued end to end (boost.mjs), broken by a crash or a gap.
  if (c.boost?.fired === 'fresh') { s.chain = 1; s.burnt = false; }
  else if (c.boost?.fired === 'queued') s.chain += s.chain ? 1 : 0;
  if (c.crash > BURN.crash) s.chain = 0;
  if (!c.boost?.firing) {
    if (s.chain >= BURN.bursts && !s.burnt) { s.burnt = true; s.stats.burns++; pay({ type: 'burn' }, BURN.units); }
    s.chain = 0;
  }
  return { moves: s, units, kick, events };
}

/** After a reset or on foot: nothing half done carries over; what was paid stays paid. */
export const settleMoves = (m) => ({ ...m, sling: createSling(), ahead: {}, behind: null, air: 0, landed: -1, chain: 0 });

const PLACE = ['', '1st', '2nd', '3rd'];
const placeText = (n) => PLACE[n] ?? n + 'th';
/** The HUD's words for a move; `name` is the rival's first name. */
export function moveText(e, name = '') {
  const nos = e.units ? ' · NOS +' + e.units : '';
  if (e.type === 'sling') return 'Slingshot!';
  if (e.type === 'spinout') return 'You spun ' + name + nos;
  if (e.type === 'pass') return (e.place === 1 ? 'You lead the race' : 'Passed ' + name + ' · ' + placeText(e.place)) + nos;
  if (e.type === 'air') return 'Big air ' + e.seconds.toFixed(1) + ' s' + nos;
  if (e.type === 'burn') return 'Full burn' + nos;
  return '';
}

/** The result card's row: ['Moves', '2 spinouts · 3 passes · 1.2 s air'], or none. */
export function moveRows(stats) {
  const n = (k, one) => (k ? k + ' ' + one + (k > 1 ? (one.endsWith('s') ? 'es' : 's') : '') : '');
  const text = [n(stats.spinouts, 'spinout'), n(stats.passes, 'pass'), n(stats.slings, 'slingshot'), stats.air ? stats.air.toFixed(1) + ' s air' : '', n(stats.burns, 'full burn')].filter(Boolean).join(' · ');
  return text ? [['Moves', text]] : [];
}

/** A finish within this many seconds is a photo finish. */
export const PHOTO = .3;
/**
 * The nearest finisher to the player: { key, by (s, positive when the player was first) } when both crossed
 * within PHOTO s, or null. `cars`: a Map or list of [key, { at }].
 */
export function photoFinish(cars) {
  const all = new Map(cars), me = all.get('player')?.at;
  if (me === null || me === undefined) return null;
  let best = null;
  for (const [key, c] of all) {
    if (key === 'player' || c.at === null || c.at === undefined) continue;
    const by = c.at - me;
    if (Math.abs(by) <= PHOTO && (!best || Math.abs(by) < Math.abs(best.by))) best = { key, by };
  }
  return best;
}
