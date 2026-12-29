// A hard crash into a wall, picture by picture: the car stays in the picture from the hit until it stands whole on the road again
// (issue 453), and the driver who jumps out of a moving car falls, rolls and stands up beside the road (issue 458). The pictures of
// both are for a person to look at; what can be measured is measured here.
import { StepFailed } from '../session.mjs';
import { MPH, place } from './car-numbers.mjs';

/** The sheds beside Gorgas Avenue, with a lawn before them: a wall with 85 feet of free ground. */
const WALL = Object.freeze({ from: Object.freeze([-4977.3, -757.2]), to: Object.freeze([-5024.8, -796.7]), before: 26 });
const along = Math.atan2(WALL.to[0] - WALL.from[0], WALL.from[1] - WALL.to[1]);
/** A place `before` metres in front of the wall, facing it. */
export const atWall = (before) => ({
  x: (WALL.from[0] + WALL.to[0]) / 2 + Math.cos(along) * before, z: (WALL.from[1] + WALL.to[1]) / 2 + Math.sin(along) * before, heading: along - Math.PI / 2,
});
const START = Object.freeze(atWall(WALL.before));
/** A picture is drawn for each tenth of a second of the game. The longest time without the car: two pictures. */
const PICTURE = .1;
export const WANTED = Object.freeze({ out: .2, whole: 6.5, up: 3.5 });

/**
 * What the pictures after a crash show. `looks`: pt.carView.look() for each picture, from before the hit on. { hit, out: the longest
 * time in seconds without the car in the picture, whole: seconds from the hit until it is whole again (null: never), wreck, thrown }.
 */
export function afterCrash(looks) {
  const first = looks.findIndex((l, k) => k && l.crashes > looks[0].crashes);
  if (first < 0) return { hit: false };
  const after = looks.slice(first);
  let out = 0, run = 0;
  for (const l of after) { run = l.inside ? 0 : run + PICTURE; out = Math.max(out, run); }
  const last = after.findLastIndex((l) => l.phase === 'wreck' || l.phase === 'blink'), wreck = last >= 0;
  return { hit: true, out: +out.toFixed(1), wreck, whole: !wreck ? 0 : last === after.length - 1 ? null : +((last + 1) * PICTURE).toFixed(1), thrown: after.some((l) => l.foot), farthest: Math.max(...after.map((l) => l.metres)) };
}
/** What is wrong after a crash, or ''. */
export const crashWrong = (r) => (!r.hit ? 'the car did not hit the wall' : r.out > WANTED.out + .01 ? `the car was out of the picture for ${r.out} s`
  : r.whole === null ? 'the car was not whole again' : r.whole > WANTED.whole ? `the car was whole again only after ${r.whole} s` : '');

const look = (s) => s.eval(() => window.__pt.carView.look()), next = (s) => s.eval(() => window.__pt.carView.next());
/** `n` pictures one by one, each with its look; every second one is kept for a person as `name`-NN. */
async function pictures(s, n, name, each = 2) {
  const seen = [];
  await s.eval(() => window.__pt.hold(true));
  try {
    for (let k = 0; k < n; k++) { seen.push(await next(s)); if (k % each === 0) await s.picture(`${name}-${String(k).padStart(2, '0')}`); }
  } finally { await s.eval(() => window.__pt.hold(false)); }
  return seen;
}

export const scenario = {
  id: 'wall-crash',
  title: 'A hard crash into a wall, and out of a moving car, picture by picture',
  query: { view: 'marina' },
  task: '#453',
  minutes: 25,
  page: ['straight', 'pad', 'car-view'].map((name) => new URL(`../${name}.page.js`, import.meta.url)),
  async run(s) {
    const open = await s.step('Open the game and take the wheel', async () => {
      const v = await s.boot(scenario.query);
      if (v.mode === 'intro') await s.click('#drive');
      await s.until('the drive to start', (v) => v.mode === 'driver', { sim: 10, wall: 60 });
      await s.eval(() => { window.__pt.padOn(true); return window.__pt.carView.ready(); });
      await s.pass(1);
      if (!await look(s)) throw new StepFailed('The page does not show its camera', {});
    });
    if (!open.ok) return;
    for (const mph of [45, 60, 80, 100]) {
      await s.step(`Into a wall at ${mph} mph: the car stays in the picture until it is whole again`, async () => {
        await s.quiet('moved', 30);
        await s.goal({ kind: 'idle' });
        // (a moment at a standstill first: the picture behind the car has settled, and the city stands round it)
        if (!await s.eval((p) => window.__waterfront.placeCar(p.x, p.z, p.heading, 0), START)) throw new StepFailed('The game did not take the car to the wall', {});
        await s.pass(4);
        const before = await look(s);
        await s.eval(({ p, v }) => { window.__pt.hold(true); window.__waterfront.placeCar(p.x, p.z, p.heading, v); window.__pt.hold(false); }, { p: START, v: mph / MPH });
        const r = afterCrash([before, ...await pictures(s, 70, `wall-${mph}`)]), wrong = crashWrong(r);
        if (wrong) throw new StepFailed(`At ${mph} mph ${wrong}`, r);
        // (the driver sits in the car again before the next try)
        await s.until('the driver to sit in the car', (v) => !v.onFoot, { sim: 12, wall: 90 });
        return r;
      });
    }
    for (const mph of [33, 60]) {
      await s.step(`Y at ${mph} mph: the driver falls out of the moving car and stands up`, async () => {
        await s.pass(2);
        await place(s, 250, mph / MPH); await s.eval(() => window.__pt.straight.end());
        await s.goal({ kind: 'pad', axes: [0, 0, 0, 0], buttons: {} });
        await s.pass(.2);
        await s.tap(3, 4);
        const seen = await pictures(s, 40, `fall-${mph}`), out = seen.findIndex((l) => l.foot);
        if (out < 0 || out * PICTURE > .6) throw new StepFailed(`At ${mph} mph Y did not take the driver out of the car`, { out });
        await s.pass(3); await s.tap(3, 8); await s.pass(6);
        return { out: +(out * PICTURE).toFixed(1) };
      }, { task: '#458' });
    }
  },
};
