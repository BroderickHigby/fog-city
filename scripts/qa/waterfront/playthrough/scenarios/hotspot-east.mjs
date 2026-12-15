// hotspot-east: the places on the east side where the game's own Ride along driver was rescued or waited for a
// light for 75 s (playthrough matrix 2026-12-13). Each scenario rides along from the start the place was found
// from, as far as the place and a little past it, and fails when the game has to move its own driver (a rescue,
// a 'moved' finding while riding along) or the cab waits at one light or for traffic for 75 s ('long-wait').
// A Ride along run from one start drives the same way each time, so the places come up at the same game time.
// The stand watch (stand-watch.page.js) writes down what held the car at each stand and before each rescue.
import { StepFailed } from '../session.mjs';

const page = new URL('../stand-watch.page.js', import.meta.url);
const PLACES = [
  // (Oracle Park: 3rd St / Toni Stone Xing at 108 s, the Channel St / 3rd St light at 150 s, 3rd St at King St at 290 s)
  { id: 'hotspot-ballpark', start: 'ballpark', name: 'Oracle Park', seconds: 330,
    places: ['3rd St / Toni Stone Xing (343, 2238)', 'Channel St / 3rd St light (357, 2322)', '3rd St at King St (149, 1914)'] },
  // (Chestnut Street: Divisadero St into Green St at 195 s)
  { id: 'hotspot-chestnut-shops', start: 'chestnut-shops', name: 'Chestnut Street', seconds: 240,
    places: ['Divisadero St / Green St (-4237, 20)'] },
];

/** A ride along from `start` for `seconds` of game time; fails on a rescue or a long wait. */
export async function rideWatched(s, { start, seconds }) {
  const open = await s.step('Open the game and press Ride along', async () => {
    const v = await s.boot({ view: start });
    // (the start menu keeps Ride along behind "More": a player presses that first)
    if (v.mode === 'intro' && !(await s.click('#tour', { must: false }))) { await s.click('.mc-more-btn'); await s.click('#tour'); }
    await s.until('the ride to start', (v) => v.mode === 'tour', { sim: 10, wall: 60 });
    await s.goal({ kind: 'idle' });
  });
  if (!open.ok) return;
  await s.step(`Ride for ${seconds} s with no rescue and no long wait`, async () => {
    const v0 = await s.view(), seen = s.findings.length;
    const bad = () => s.findings.slice(seen).find((f) => (f.type === 'moved' && f.mode === 'tour') || f.type === 'long-wait');
    const v = await s.until('the ride to go on', (v) => v.t >= v0.t + seconds, { sim: seconds + 30, every: 500,
      fail: (v) => (v.mode !== 'tour' ? `the ride ended by itself: the game is in "${v.mode}" mode` : null) });
    const stands = v.extra?.stands ?? [];
    const f = bad();
    const result = { rides: v.earnings.rides - v0.earnings.rides, nudges: v.sticky?.stalls ?? null, stands };
    if (f) throw new StepFailed(f.type === 'long-wait' ? `The cab waited 75 s for ${f.for} at ${f.x}, ${f.z}` : `The game moved its own driver at ${f.x}, ${f.z} (${f.metres} m; waiting for ${f.waitingFor ?? 'nothing'}, contact ${f.contact?.key ?? 'none'})`, result);
    return result;
  });
}

export const scenarios = PLACES.map((p) => ({
  id: p.id, title: `Ride along from ${p.name} past ${p.places.join(', ')}`, query: { view: p.start }, minutes: 15, page,
  run: (s) => rideWatched(s, p),
}));
