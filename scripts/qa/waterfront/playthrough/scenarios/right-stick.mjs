// The right stick of a controller, one direction at a time (GitHub issue 518, test 3): in every view that key C gives in the car, on foot
// from behind and from the player's own eyes, with a gun up, after the controller was unplugged, and with each choice of the setting
// "Right stick". A push to the right has to look to the right in all of them, a push down has to look down, and neither may turn the
// other. The menu's setting is changed with the controller, as a player on the sofa does it. Then the keyboard's B, which stays
// the radio while a controller is plugged in.
import { HAND } from '../bot-core.mjs';
import { StepFailed } from '../session.mjs';
import { open, getOut, getIn } from './on-foot.mjs';
import { gunLook, wait } from './guns.mjs';

const PUSH = .4, SIDES = Object.freeze({ right: [1, 0], left: [-1, 0], up: [0, -1], down: [0, 1] });
const START = 9, CLOSE = 1, NEXT = 15;
/** A difference of two bearings, in degrees from -180 to 180: right is positive. */
export const turn = (to, from) => ((to - from) % 360 + 540) % 360 - 180;
/** Where the player's picture looks: { bearing, tilt } in degrees (keep.page.js). */
export async function facing(s) {
  for (let n = 0; n < 40; n++) {
    const v = await s.eval(() => window.__pt.keep.facing());
    if (v) return v;
    await s.pass(.1);
  }
  throw new StepFailed('The game drew no picture of the city');
}
/**
 * One push of the stick, and `rest` s without it: how many degrees the view turned to the right and up. The page adds them up from picture to
 * picture: on a quick machine the view goes more than half way round before the robot looks again.
 */
export async function push(s, [x, y], rest) {
  await facing(s);
  await s.eval(() => window.__pt.keep.turned(true));
  await s.goal({ kind: 'pad', axes: [0, 0, x, y] });
  await s.pass(PUSH);
  const seen = await s.eval(() => window.__pt.keep.turned());
  await s.goal({ kind: 'idle' });
  await s.pass(rest);
  return { right: Math.round(seen.right), up: +seen.up.toFixed(1) };
}
/** What four pushes did, in words; what is wrong with them, or null. */
export function verdict({ right, left, up, down }) {
  const words = { side: right.right > 0 ? 'right looks right' : 'right looks left', height: down.up < up.up ? 'down looks down' : 'down looks up' };
  let wrong = null;
  if (Math.abs(right.right) < 15 || Math.abs(left.right) < 15 || Math.sign(right.right) === Math.sign(left.right)) wrong = `a push to the right turned the view ${right.right} degrees, a push to the left ${left.right}`;
  else if (Math.abs(up.up - down.up) < 4) wrong = `a push up lifted the view ${up.up} degrees, a push down ${down.up}`;
  else if (Math.abs(up.right) > 8 || Math.abs(down.right) > 8) wrong = `a push up turned the view ${up.right} degrees to the side, a push down ${down.right}`;
  return { ...words, wrong };
}
/** The menu, opened or closed with the controller. */
async function menu(s, open) {
  await s.press(open ? START : CLOSE);
  await s.until(open ? 'the menu' : 'the menu to close', (v) => v.menuOpen === open, { sim: 3, wall: 30, every: 100 });
}
/** All four directions. (Without a gun the view goes back by itself, a second after the stick is let go. With one the robots come: no time to lose.) */
async function pushes(s, where, rest = 2.4) {
  const all = {};
  for (const [name, axes] of Object.entries(SIDES)) all[name] = await push(s, axes, rest);
  const { wrong, ...words } = verdict(all);
  if (wrong) throw new StepFailed(`${where}: ${wrong}`, all);
  return { ...words, ...all };
}

/** The views in the car, as a player would name them. */
const VIEWS = Object.freeze({ chase: 'Behind the car', bonnet: 'From the hood', cabin: 'From the driver\'s seat' });
const CHOICES = Object.freeze([
  ['Swap left and right', 'right looks left', 'down looks down'], ['Swap up and down', 'right looks right', 'down looks up'],
  ['Swap both', 'right looks left', 'down looks up'], ['Standard', 'right looks right', 'down looks down'],
]);

export const scenario = {
  id: 'right-stick',
  title: 'The right stick, one direction at a time: in every view, with a gun, after the controller was unplugged, and with each choice of its setting',
  // (the taxi: the player's other cars have no view from the seat)
  query: { view: 'marina', cab: 'taxi' }, page: ['on-foot', 'pad', 'keep'].map((name) => new URL(`../${name}.page.js`, import.meta.url)), task: '#518', minutes: 18,
  async run(s) {
    if (!(await open(s, 'marina', { cab: 'taxi' })).ok) return;
    /** The setting in the menu. */
    const field = () => s.eval(() => { const e = document.getElementById('right-stick'); return e && { shown: !e.closest('label').hidden, value: e.selectedOptions[0].textContent, kept: localStorage.getItem('fogcity.rightStick') }; });
    const ways = {}, title = (where) => `${where}: right, left, up and down, one after the other`;
    const look = (where, ready = async () => {}) => s.step(title(where), async () => { await ready(); return (ways[where] = await pushes(s, where)); });
    /**
     * The same with a gun: the D-pad to the right pulls it, down puts it away. A finer clock, because the robots come while the hand is busy with the stick:
     * they win after about eleven seconds, and that takes the gun away.
     */
    const withGun = (where, more = async () => {}) => s.step(title(where), async () => {
      await s.eval(() => window.__pt.setWarp(true, 1 / 30));
      let seen, out;
      try {
        await s.tap(HAND.gun, 8);
        if (!await wait(s, (g) => g.gun !== null, 3)) throw new StepFailed(`${where}: the D-pad pulled no gun`, await gunLook(s));
        await s.pass(.5);
        seen = await pushes(s, where, .3); await more();
      } finally {
        out = (await gunLook(s)).gun;
        if (out) await s.press(HAND.gunAway);
        await s.eval(() => window.__pt.setWarp(true, .1));
      }
      if (!out) throw new StepFailed(`${where}: the gun was gone before the stick was pushed in all four directions`, seen);
      if (!await wait(s, (g) => g.gun === null, 3)) throw new StepFailed(`${where}: the D-pad did not put the gun away`, await gunLook(s));
      return (ways[where] = seen);
    });
    const camera = () => s.eval(() => window.__waterfront.info().cameraMode), nextView = async () => { await s.key('c'); await s.pass(.6); return camera(); };
    const armed = await s.eval(() => Boolean(window.__waterfront.guns)), first = await camera();
    await look(VIEWS[first]);
    for (let mode = await nextView(), n = 0; mode !== first && n < 4; mode = await nextView(), n++) await look(VIEWS[mode] ?? mode);
    await s.step('Unplugged and back: the same again', async () => {
      await s.eval(() => window.__pt.padOn(false)); await s.pass(1);
      await s.eval(() => window.__pt.padOn(true)); await s.pass(1);
      return pushes(s, 'After the controller came back').then((now) => (ways['After it was plugged in again'] = now));
    });
    // (a gun that is out does not read the stick while the menu is open: the setting must stay there)
    if (armed) await withGun('In the car with a gun', async () => {
      await menu(s, true);
      const f = await field();
      await menu(s, false);
      if (!f?.shown) throw new StepFailed('With a gun out, the menu has no setting "Right stick"', f);
    });
    await s.step('Get out', async () => { await getOut(s); return {}; });
    await look('On foot');
    await look('On foot, from the player\'s own eyes', async () => { await s.key('c'); await s.pass(.6); });
    await s.key('c'); await s.pass(.6);
    if (armed) await withGun('On foot with a gun');
    await s.step('A push to the right looks right and a push down looks down, everywhere', async () => {
      const other = Object.entries(ways).filter(([, w]) => w.side !== 'right looks right' || w.height !== 'down looks down');
      if (other.length) throw new StepFailed(`Not everywhere: ${other.map(([where, w]) => `${where.toLowerCase()} ${w.side} and ${w.height}`).join('; ')}`, ways);
      return { places: Object.keys(ways).length };
    });
    await s.step('Back in the car', async () => { await getIn(s); return {}; });
    await s.step('The setting "Right stick" in the menu, changed with the controller: each choice does what it says', async () => {
      const seen = [];
      for (const [name, side, height] of CHOICES) {
        await menu(s, true);
        await s.showTab('#right-stick');
        await s.eval(() => document.getElementById('right-stick')?.focus());
        await s.press(NEXT);
        const f = await field();
        if (!f?.shown || f.value !== name) throw new StepFailed(`D-pad → on the setting gave "${f?.value}", not "${name}"${f?.shown ? '' : ' (the setting is not shown)'}`, f);
        await menu(s, false);
        await s.pass(.5);
        const now = await pushes(s, name);
        if (now.side !== side || now.height !== height) throw new StepFailed(`"${name}": ${now.side} and ${now.height}, not ${side} and ${height}`, now);
        seen.push(`${name}: ${now.side}, ${now.height} (kept as ${f.kept})`);
      }
      await s.eval(() => window.__pt.padOn(false)); await s.pass(.5);
      const without = await field();
      await s.eval(() => window.__pt.padOn(true)); await s.pass(.5);
      if (without.shown) throw new StepFailed('The setting stays in the menu of a player without a controller');
      return { seen };
    });
    await s.step('The keyboard\'s B is the radio, and nobody gets out', async () => {
      const on = () => s.eval(() => document.getElementById('radio').getAttribute('aria-pressed'));
      const was = await on();
      await s.key('b'); await s.pass(.5);
      const now = await on(), foot = s.last.onFoot;
      await s.key('b'); await s.pass(.5);
      if (now === was || await on() !== was || foot) throw new StepFailed(`B on the keyboard: the radio went from ${was} to ${now}${foot ? ', and the player got out' : ''}`);
      return { radio: [was, now] };
    });
  },
};
