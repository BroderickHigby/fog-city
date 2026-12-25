// Food carts that a car runs into (the owner: "Food carts must move when I hit them"). The crab counters of Jefferson Street are
// 700 lb of steel and full pots. Two of them stand on the open corner at Taylor Street, with room behind: hit at 15 mph a counter
// must move at least 3 feet, at 40 mph at least 10 feet, by the player's own car and by a car taken from the street.
import { StepFailed } from '../session.mjs';
import { CRAB_STANDS, streetPoint } from '../../../../../waterfront/wharf-west/jefferson-site.mjs';
import { FEET, MPH } from './car-numbers.mjs';
import { getIn, getOut, open, walkToParked } from './on-foot.mjs';

/** The two counters on the corner: the game's key, the place, and the compass bearing from the street to the counter. */
export const CARTS = [4, 5].map((n) => {
  const [x, z, east] = streetPoint(CRAB_STANDS[n].x, CRAB_STANDS[n].off);
  return Object.freeze({ key: `crab-stand:${n}`, x, z, bearing: east - Math.PI / 2 });
});
/** What the owner asked for: [mph, feet]. */
export const HITS = Object.freeze([[15, 3], [40, 10]]);
/** The ways to a counter, degrees off the straight one from the street: a post, a lamp or a car can stand in the first. */
const WAYS = [0, 35, -35, 70, -70];

// The notes of straight.page.js: [step, speed, ..., things knocked so far].
const KNOCKED = 9;
/** The car's speed (m/s) in the last step before it hit something loose; null when it hit nothing. */
export function speedAtHit(notes) {
  const k = notes.findIndex((q, n) => n > 0 && q[KNOCKED] > notes[n - 1][KNOCKED]);
  return k < 0 ? null : notes[k - 1][1];
}

const stands = (s, key) => s.eval((key) => window.__waterfront.info().knocks.standing.some((k) => k.key === key), key);
const loose = (s, key) => s.eval((key) => window.__waterfront.info().knocks.loose.find((l) => l.key === key) ?? null, key);
async function place(s, { x, z, heading }, speed) {
  await s.quiet('moved', 3);
  if (!await s.eval((at) => window.__waterfront.placeCar(at.x, at.z, at.heading, at.speed), { x, z, heading, speed })) throw new StepFailed('The game did not take the car to the counter', { x, z });
}

/** The own car in the street, seven metres behind the parked car nearest to the counters and one lane from the curb. */
async function besideParked(s) {
  const [{ x, z, bearing }] = CARTS;
  await place(s, { x: x - Math.sin(bearing) * 9, z: z + Math.cos(bearing) * 9, heading: bearing }, 0);
  let near = null;
  for (let n = 0; !near && n < 12; n++) {
    await s.pass(1);
    near = await s.eval(({ x, z }) => window.__waterfront.vehiclesNear(x, z, 250).kerb.sort((a, b) => a.d - b.d)[0] ?? null, { x, z });
  }
  if (!near) throw new StepFailed('No parked car stands in 250 m of the counters');
  const h = near.heading;
  await place(s, { x: near.x - Math.cos(h) * 3.1 - Math.sin(h) * 7, z: near.z - Math.sin(h) * 3.1 + Math.cos(h) * 7, heading: h }, 0);
  await s.pass(1.5);
}

/** Drive into the counter at `mph` and let go: how far it goes. */
async function hit(s, cart, mph) {
  const v = mph / MPH, run = 6.5 + v * .12, tried = [];
  for (const way of WAYS) {
    const heading = cart.bearing + way * Math.PI / 180, at = { x: cart.x - Math.sin(heading) * run, z: cart.z + Math.cos(heading) * run, heading };
    // (the street round the new place comes first)
    await place(s, at, 0);
    let there = false;
    for (let n = 0; !there && n < 12; n++) { await s.pass(1); there = await stands(s, cart.key); }
    if (!there) throw new StepFailed(`The counter ${cart.key} does not stand at its place`, { knocks: await s.eval(() => window.__waterfront.info().knocks) });
    await s.eval((at) => { window.__pt.straight.hold({ gas: .12, onHit: { brake: 1 } }); return window.__pt.straight.go(at); }, at);
    await place(s, at, v);
    await s.pass(run / v + .6);
    const notes = await s.eval(() => window.__pt.straight.take()), struck = speedAtHit(notes);
    let end = await loose(s, cart.key);
    for (let n = 0; end && end.v > .05 && n < 48; n++) { await s.pass(.25); end = await loose(s, cart.key); }
    await s.eval(() => window.__pt.straight.end());
    if (end) return { mph: +(struck * MPH).toFixed(1), feet: +(Math.hypot(end.x - cart.x, end.z - cart.z) * FEET).toFixed(1), pounds: Math.round(end.kg * 2.20462), way, tilt: end.tilt, vehicle: s.last.vehicle };
    tried.push({ way, struck: struck && +(struck * MPH).toFixed(1), speeds: notes.filter((_, k) => k % 10 === 0).map((q) => +(q[1] * MPH).toFixed(0)) });
  }
  throw new StepFailed(`The car did not reach the counter ${cart.key} at ${mph} mph`, { tried });
}

export const scenario = {
  id: 'food-carts',
  title: 'Food carts move when a car hits them: at 15 and 40 mph, with the player\'s own car and with a car from the street',
  page: [new URL('../on-foot.page.js', import.meta.url), new URL('../straight.page.js', import.meta.url)],
  minutes: 20,
  task: 'keep food carts',
  async run(s) {
    // (the game has no parked cars: ?parked=1 brings the rows back, waterfront/parked-share.mjs)
    if (!(await open(s, 'marina', { parked: '1' })).ok) return;
    const own = s.last.vehicle;
    const both = async (whose) => {
      await s.goal({ kind: 'idle' });
      for (const [k, [mph, feet]] of HITS.entries()) {
        await s.step(`${whose}: a food cart hit at ${mph} mph moves at least ${feet} feet`, async () => {
          const r = await hit(s, CARTS[k], mph);
          if ((r.vehicle === own) !== (whose === 'His own car')) throw new StepFailed(`The player sits in "${r.vehicle}"`, r);
          if (r.feet < feet) throw new StepFailed(`At ${r.mph} mph the cart moved ${r.feet} feet, not ${feet}`, r);
          return r;
        });
      }
    };
    await both('His own car');
    const taken = await s.step('Put the carts back ("Restart drive"), get out and take a parked car', async () => {
      await s.quiet('moved', 5);
      await s.eval(() => document.getElementById('restart').click());
      await s.pass(2);
      await besideParked(s);
      await getOut(s);
      const walk = await walkToParked(s);
      const into = await getIn(s, s.last.extra.foot.target.kind, { sim: 25 });
      return { car: walk.car, vehicle: into.vehicle };
    }, { task: '#417' });
    if (taken.ok) await both('A car from the street');
  },
};
