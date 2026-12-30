// Guns, and the people who turn into robots (waterfront/robot-uprising), played as a player plays them: by keys and mouse, and by
// controller. Each gun is pulled once and the ray gun shoots each of its ways, the first wave of robots is beaten from the driver's
// seat, the gun goes away and everyone is a person again, robots are beaten on foot, and once the robots win. The buttons of the help
// screen are pressed here too (gunButtons, for the scenarios keys-bindings and pad-bindings).
import { HAND } from '../bot-core.mjs';
import { StepFailed } from '../session.mjs';
import { GUNS } from '../../../../../waterfront/robot-uprising/guns.mjs';
import { MPH } from './car-numbers.mjs';

export const RAY = GUNS.find((g) => g.name === 'Ray gun');
const SHOTGUN = GUNS.find((g) => g.id === 'shotgun'), PISTOL = GUNS.find((g) => g.id === 'pistol');

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
/** Radians that the sight turns for one pixel of the mouse, and the most pixels that the game takes from one move (robot-uprising/aim.js). */
const PIXEL = .0024, MOST = 120;

/**
 * What the hand has to do so that the sight stands on a robot: { turn, tilt } in radians, right and up. `eye` is the camera, [x, y, z],
 * `aim` the sight { yaw, pitch }. The robot's middle is 1.1 m over its feet.
 */
export function toRobot(eye, aim, robot) {
  const dx = robot.x - eye[0], dz = robot.z - eye[2];
  return { turn: wrap(Math.atan2(dx, -dz) - aim.yaw), tilt: Math.atan2(robot.y + 1.1 - eye[1], Math.hypot(dx, dz)) - aim.pitch };
}
/** The same from the driver's seat, where the sight turns from the car's own heading, and is as good as level. */
export const fromSeat = (car, aim, robot) => ({ turn: wrap(Math.atan2(robot.x - car.x, car.z - robot.z) - car.heading - aim.yaw), tilt: 0 });
/** The way of the right stick that turns the sight by `turn` radians in `seconds` (robot-uprising/aim.js step). */
export function stickFor(turn, seconds, rate = 3.1) {
  const part = Math.min(1, Math.abs(turn) / seconds / rate);
  return part < .02 ? 0 : +(Math.sign(turn) * (.14 + .86 * part ** (1 / 1.6))).toFixed(3);
}
/**
 * The moves of a mouse that starts at `at` in a window of `size`: [[x, y], ...], no new one once a look has turned 600 pixels. At the window's
 * edge the hand goes across to the other edge: the game counts MOST pixels of that one move, the other way, and it is made good after it.
 */
export function mouseMoves(at, size, { turn, tilt }) {
  const EDGE = 20, STEP = MOST - 5, to = [turn / PIXEL, -tilt / PIXEL], out = [];
  let p = at, way = 600;
  while (way > 0 && Math.hypot(...to) > 1 && out.length < 16) {
    // (a step goes up to the edge, also a short one: in a window 260 pixels high the way across costs more than a single whole step brings)
    const room = p.map((v, k) => (to[k] < 0 ? v - EDGE : size[k] - EDGE - v)), step = to.map((d, k) => Math.sign(d) * Math.min(Math.abs(d), STEP, room[k] < 30 ? STEP : room[k]));
    const across = step.map((d, k) => Math.abs(d) > room[k]);
    const next = across.some(Boolean) ? p.map((v, k) => (across[k] ? (step[k] < 0 ? size[k] - EDGE : EDGE) : v)) : p.map((v, k) => +(v + step[k]).toFixed(1));
    if (!across.some(Boolean)) way -= Math.hypot(...step);
    for (const k of [0, 1]) to[k] -= Math.max(-MOST, Math.min(MOST, next[k] - p[k]));
    out.push(p = next);
  }
  return out;
}

/** The guns now, and the robot that the player would shoot at: the nearest one that has changed. */
export const gunLook = (s) => s.eval(() => {
  const w = window.__waterfront, i = w.info(), g = w.guns?.info?.() ?? null, me = i.onFoot ?? i.car, shown = (id) => { const e = document.getElementById(id); return e && !e.hidden && e.getClientRects().length ? e.textContent.replace(/\s+/g, ' ').trim() : null; };
  const all = w.guns?.robots?.() ?? [], live = all.filter((r) => !['down', 'back', 'home'].includes(r.phase) && r.morph > .6).map((r) => ({ id: r.id, x: r.x, y: r.y, z: r.z, metres: +Math.hypot(r.x - me.x, r.z - me.z).toFixed(1) })).sort((a, b) => a.metres - b.metres);
  return { t: +(i.simTick / 60).toFixed(2), eye: i.camera, onFoot: Boolean(i.onFoot), y: i.onFoot?.y ?? i.car.y, speed: +i.car.speed.toFixed(2), car: { x: i.car.x, z: i.car.z, heading: i.car.heading }, cents: i.earnings.cents, race: i.race.phase,
    gun: g?.gun ?? null, there: Boolean(g), offered: Boolean(g?.offered), low: Boolean(g?.low), aim: g ? { yaw: g.aim.yaw, pitch: g.aim.pitch } : null, robots: g?.robots ?? 0, broken: g?.broken ?? 0, health: g?.health ?? null, best: g?.best ?? 0,
    shots: g?.shots ?? 0, hits: g?.hits ?? 0, tracers: g?.effects?.tracers ?? 0, burning: all.filter((r) => r.fire > .05 && r.phase !== 'down').length || (g?.effects?.burning ?? 0), target: g?.target ?? null, nearest: live[0] ?? null, near: live.slice(0, 12), ready: live.length,
    kind: g?.kind ?? null, drum: g?.cell ?? null, charge: g?.charge ?? null, ammo: g?.ammo ? { left: g.ammo.left, spare: g.ammo.spare } : null, reloading: (g?.reload ?? null) !== null, raised: g?.zoom ?? null, resets: i.resetHint?.padResets ?? 0, wave: g?.wave ?? 0, pause: g?.phase === 'rest', beaten: g?.beaten ?? null, rest: g?.rest ?? 0, word: shown('gun-beaten'), paid: g?.pay?.cents ?? 0, owed: g?.pay?.owed ?? 0, fromCar: i.onFoot ? +Math.hypot(i.onFoot.x - i.car.x, i.onFoot.z - i.car.z).toFixed(1) : 0, count: shown('gun-count'),
    hint: shown('gun-hint'), box: document.querySelector('#gun-box:not([hidden]) kbd.on')?.dataset.gun ?? null, over: shown('gun-over') };
});
/** The game goes on by one picture (a tenth of a second) and stands still again. (Holds count: a hand that changes the gun in the middle of a fight holds the game a second time, and every hold has to let go for that picture.) */
const onePicture = (s) => s.eval(async () => {
  const pt = window.__pt, { frames: before, hold: holds } = pt.clock();
  while (pt.clock().hold) pt.hold(false);
  while (pt.clock().frames === before) await pt.frames(1);
  for (let n = 0; n < Math.max(1, holds); n++) pt.hold(true);
});
/** What a hand does while the game waits for it: a wave of robots does not wait, and a look takes this machine longer than a picture. In `work` the game only goes on by pictures. */
const still = async (s, work) => {
  await s.eval(() => window.__pt.hold(true));
  try { return await work(async (n) => { for (let k = 0; k < n; k++) await onePicture(s); }); } finally { await s.eval(() => window.__pt.hold(false)); }
};
/**
 * Waits in the running game until `done(look)`; the last look, or null after `seconds` of game time. `each`: what the hands do
 * meanwhile, after every picture that the game draws, as a player's do. The game stands still while they work: a look and a
 * move of the mouse take this machine longer than a picture. (So `done` can take pictures of this very moment.)
 */
export async function wait(s, done, seconds, each = null) {
  let v = await gunLook(s);
  const end = v.t + seconds;
  if (each) await s.eval(() => window.__pt.hold(true));
  try {
    for (;;) {
      if (await done(v)) return v;
      if (v.t > end) return null;
      if (each) { await each(v); await onePicture(s); } else await s.pass(.1);
      v = await gunLook(s);
    }
  } finally { if (each) await s.eval(() => window.__pt.hold(false)); }
}

/** The hands on the keys and the mouse. */
export function keyHands(s) {
  let at = null, size = null, button = false;
  const mouse = async (move) => {
    size ??= await s.eval(() => [innerWidth, innerHeight]);
    if (!at) { at = [size[0] / 2, size[1] / 2]; await s.page.mouse.move(...at); }
    for (const p of mouseMoves(at, size, move)) { await s.page.mouse.move(...p); at = p; }
  };
  const press = (key) => still(s, async (pictures) => { await s.page.keyboard.press(key); await pictures(3); });
  return {
    name: 'keys and mouse', hint: String(GUNS[0].key),
    begin: () => s.eval(() => window.__pt.padOn(false)), // (the page has no controller: the game shows the keys then)
    pull: (gun) => press(String(gun.key)), away: (gun) => press(String(gun.key)), kind: () => press('z'),
    carFire: (on) => (on ? s.page.keyboard.down('x') : s.page.keyboard.up('x')),
    async footFire(on) { if (on === button) return; button = on; if (on) { await mouse({ turn: 0, tilt: 0 }); await s.page.mouse.down(); } else await s.page.mouse.up(); },
    aim: mouse,
    door: () => press('f'),
    async gas(on) { await (on ? s.page.keyboard.down('w') : s.page.keyboard.up('w')); },
    async rest() { if (button) { button = false; await s.page.mouse.up(); } },
  };
}
/** The hands on a controller. */
export function padHands(s) {
  const held = { axes: [0, 0, 0, 0], buttons: {} };
  const hold = (change) => { Object.assign(held, change); return s.goal({ kind: 'pad', axes: held.axes, buttons: held.buttons }); };
  const button = (b, on) => { const buttons = { ...held.buttons }; if (on) buttons[b] = 1; else delete buttons[b]; return hold({ buttons }); };
  const tap = (b, times = async () => 1) => still(s, async (pictures) => {
    for (let n = await times(); n > 0; n--) { await hold({ axes: [0, 0, 0, 0], buttons: { [b]: 1 } }); await pictures(2); await hold({ buttons: {} }); await pictures(2); }
  });
  const out = async () => (await gunLook(s)).gun, index = (id) => GUNS.findIndex((g) => g.id === id);
  return {
    name: 'controller', hint: 'D-pad →', begin: () => s.eval(() => window.__pt.padOn(true)),
    async pull(gun) { if (!await out()) await tap(HAND.gun); await tap(HAND.gun, async () => (index(gun.id) - index(await out()) + GUNS.length) % GUNS.length); },
    away: () => tap(HAND.gunAway),
    kind: () => tap(HAND.gunKind),
    carFire: (on) => button(HAND.fireCar, on), footFire: (on) => button(HAND.fireFoot, on),
    aim: ({ turn, tilt }) => hold({ axes: [0, 0, stickFor(turn, .12), stickFor(-tilt, .12, 1.9)] }),
    door: () => tap(HAND.door),
    gas: (on) => button(HAND.gas, on),
    rest: () => hold({ axes: [0, 0, 0, 0], buttons: {} }),
  };
}

/**
 * Does the finger press now? The ray gun keeps to one robot for as long as it is held (robot-uprising/index.js, a burst), so the
 * finger lets go once after each robot that broke, and when it is held but nothing fires any more.
 */
export function finger(v, last) {
  const aimed = v.onFoot ? v.target !== null : v.ready > 0;
  if (!aimed) return false;
  if (!last?.press) return true;
  return v.broken === last.broken && (v.shots > last.shots || v.t - last.since < 1);
}
/** The robot to shoot at: the one from before for as long as it stands and no other is much nearer, else the nearest. */
export function mark(near, before) {
  const same = near.find((r) => r.id === before);
  return same && same.metres < near[0].metres + 3 ? same : near[0] ?? null;
}
/**
 * Who was harmed between two looks at `guns.robots()`: whoever lost health or went down since `before`. Whoever comes in later
 * starts whole, with `full`. (Harm from before does not count: whoever stands in the line of an earlier shot turns out to be a
 * robot too, and on a busy street the pictures of the gun, fired, hit one or two.)
 */
export function harmed(before, now, full) {
  const was = new Map(before.map((r) => [r.id, r]));
  return now.filter((r) => { const b = was.get(r.id); return r.hp < (b?.hp ?? full) || (r.phase === 'down' && b?.phase !== 'down'); }).map((r) => r.id);
}
/** The shots that he has for the gun in his hand. Endless in a game without limited ammo, where the shotgun and the pistol never run dry. */
export const shotsLeft = (v) => (v.ammo ? v.ammo.left + v.ammo.spare : Infinity);
/**
 * The gun that a player changes to now, or null: he keeps the one in his hand. `charge` is what the ray gun has, 0 to 1. With an empty ray gun he takes the
 * shotgun, and with limited ammo (robot-uprising/guns.mjs AMMO) the pistol after that one; the ray gun again when it is half full. Without limited ammo it
 * charges while it is away; else a blue pack fills all three.
 */
export function betterGun(v) {
  if (v.gun === RAY.id) return v.charge < .06 ? SHOTGUN : null;
  if (v.gun === SHOTGUN.id) return v.charge > .5 ? RAY : shotsLeft(v) < 1 ? PISTOL : null;
  return v.gun === PISTOL.id && v.ammo && v.charge > .5 ? RAY : null;
}
/** Does he go for a blue pack now? In the pause between two waves when a quarter of the ray gun's shots is gone, in a fight when the gun in his hand is empty and no other is worth taking (up to five shots of the ray gun can be left then). */
export const needsPack = (v) => Boolean(v.ammo) && (v.pause ? v.charge < .75 : shotsLeft(v) < 1 && !betterGun(v));
/**
 * Runs to the nearest blue pack and through it, as a player does: the sight on it, W and Shift down (robot-uprising/packs.mjs). { metres, seconds, carried }: how
 * far it was, and whether he had to be set down before it because a car or a wall stood in his way for `seconds`. Null when no pack floats there, or he has none after all.
 * `each`: what else his friends do meanwhile (a wave may come while he runs).
 */
export async function fetchPack(s, hands, { seconds = 9, each = async () => {} } = {}) {
  const from = await gunLook(s), full = (v) => v.charge > .98 || !v.gun;
  const pack = await s.eval(() => { const w = window.__waterfront, me = w.info().onFoot; return me && w.guns.info().packs.map((p) => ({ x: p.x, y: p.y, z: p.z, metres: Math.hypot(p.x - me.x, p.z - me.z) })).sort((a, b) => a.metres - b.metres)[0]; });
  if (!pack) return null;
  const run = async (limit) => {
    await s.page.keyboard.down('Shift'); await hands.gas(true);
    try { return await wait(s, full, limit, async (v) => { await each(v); await hands.aim(toRobot(v.eye, v.aim, { ...pack, y: pack.y - 1.1 })); }); } finally { await hands.gas(false); await s.page.keyboard.up('Shift'); }
  };
  let v = await run(seconds), carried = false;
  if (!v) {
    carried = true;
    await s.eval((p) => { const w = window.__waterfront, me = w.info().onFoot, h = Math.atan2(p.x - me.x, -(p.z - me.z)); w.guns.aim(h, 0); return w.placeWalker(p.x - Math.sin(h) * 2.5, p.z + Math.cos(h) * 2.5, h, true); }, pack);
    v = await run(4);
  }
  return v?.gun ? { metres: Math.round(pack.metres), seconds: +(v.t - from.t).toFixed(1), carried } : null;
}
/** The robot that a careful hand stays with for as long as it stands, however near another one comes. */
export const only = (near, before) => near.find((r) => r.id === before) ?? near[0] ?? null;
/** A careful finger: only while the sight is on that robot, and not before the last shot has landed (a bolt flies for a twelfth of a second). `shotAt`: when the last one went. */
export const taps = (v, id, shotAt) => id !== undefined && v.target === id && v.t - shotAt > .15;
/**
 * Shoots at one robot after the other until `done(look)`: the look then, or null after `seconds`. In the car the gun finds whoever is in
 * front; with `turn` the hand turns the sight to the others too. With `careful` (on foot) it is one robot at a time, shot by shot: a hasty finger
 * shoots at whomever the sight passes on its way, and at whoever stands behind a robot that has just burst.
 */
export async function fight(s, hands, done, seconds, turn = false, careful = false) {
  let last = null, at = null, shotAt = -9;
  try {
    return await wait(s, async (v) => await done(v) || !v.gun, seconds, async (v) => {
      at = (careful ? only : mark)(v.near, at?.id);
      if (at && (v.onFoot || turn)) await hands.aim(v.onFoot ? toRobot(v.eye, v.aim, at) : fromSeat(v.car, v.aim, at));
      if (last && v.shots > last.shots) shotAt = v.t;
      const press = careful ? taps(v, at?.id, shotAt) : finger(v, last);
      last = { press, broken: v.broken, shots: v.shots, since: press && last?.press && v.shots === last.shots ? last.since : v.t };
      await (v.onFoot ? hands.footFire : hands.carFire)(press);
    });
  } finally { await hands.carFire(false); await hands.footFire(false); await hands.rest(); }
}

const play = (id, title, hands, page) => ({
  id, title, query: { view: 'ferry' }, page, task: '#469', minutes: 30,
  async run(s) {
    const hand = hands(s);
    let start = null;
    const open = await s.step('Free drive at the Ferry Building: the screen offers a gun', async () => {
      await s.boot({ view: 'ferry' });
      await hand.begin();
      await s.click('#drive');
      await s.until('the drive to start', (v) => v.mode === 'driver', { sim: 10, wall: 60 });
      await hand.rest();
      start = await wait(s, (v) => v.hint, 8) ?? await gunLook(s);
      if (!start.there || !start.offered) throw new StepFailed('The game has no guns here', start);
      if (start.hint !== `${hand.hint}Pull a gun`) throw new StepFailed(`The screen says "${start.hint}", not "${hand.hint} Pull a gun"`, start);
      if (start.robots) throw new StepFailed(`${start.robots} robots walk about before a gun is out`, start);
      return { hint: start.hint };
    });
    if (!open.ok) return;

    const pulled = await s.step(`Pull the ${GUNS.map((g) => g.name.toLowerCase()).join(', the ')}, and change the ray gun's shot`, async () => {
      const seen = [], kinds = [];
      for (const gun of GUNS) {
        await hand.pull(gun);
        const v = await gunLook(s);
        if (v.gun !== gun.id || v.box !== gun.id) throw new StepFailed(`${gun.name}: the hand holds "${v.gun}", the screen shows "${v.box}"`, v);
        seen.push(v.gun);
      }
      await hand.pull(RAY);
      const before = await gunLook(s);
      // (once round: the first kind is the one it shoots with from here on)
      for (const shot of [...RAY.shots.slice(1), RAY.shots[0]]) {
        await hand.kind();
        const { kind } = await gunLook(s);
        if (kind !== shot.kind) throw new StepFailed(`The ray gun shoots "${kind}", not "${shot.kind}"`, { kinds });
        kinds.push(kind);
      }
      const { resets } = await gunLook(s);
      if (resets !== before.resets) throw new StepFailed(`A new kind of shot put the car back on the route ${resets - before.resets} times`, { kinds });
      return { guns: seen, kinds };
    });
    if (!pulled.ok) return;

    const tell = (a, b) => ({ broken: [a.broken, b.broken], shots: b.shots - a.shots, hits: b.hits - a.hits, health: [a.health, b.health], seconds: +(b.t - a.t).toFixed(1), nearest: b.nearest });
    await s.step('The people nearby turn into robots and come, and the screen counts them and the wave', async () => {
      const v = await wait(s, (v) => v.ready >= 3, 20, async () => {}); // (picture by picture: they do not wait for this machine)
      if (!v) throw new StepFailed('Fewer than three robots after 20 s with a gun out', await gunLook(s));
      if (!/^\d+ ?Robots ?1 ?Wave$/.test(v.count ?? '')) throw new StepFailed(`The screen counts "${v.count}"`, v);
      await s.picture('robots');
      return { robots: v.robots, nearest: v.nearest.metres, count: v.count };
    });

    await s.step('From the driver\'s seat: beat three robots', async () => {
      const a = await gunLook(s), v = await fight(s, hand, (v) => v.broken >= a.broken + 3, 90), b = v ?? await gunLook(s);
      if (!v?.gun) throw new StepFailed(v ? 'The robots won before three were beaten' : 'Three robots were not beaten in 90 s', { ...tell(a, b), over: b.over });
      return tell(a, b);
    });

    // (between two waves there is a pause: with the gun away in it, no other wave comes)
    const beatWave = async (seconds) => {
      if (!(await gunLook(s)).gun) await hand.pull(RAY);
      const a = await gunLook(s), v = a.pause ? a : await fight(s, hand, (v) => v.pause, seconds, true), b = v ?? await gunLook(s);
      if (!v?.gun) throw new StepFailed(v ? 'The robots won before their wave was beaten' : `The wave was not beaten in ${seconds} s`, { ...tell(a, b), over: b.over, robots: b.robots });
      return { ...tell(a, b), wave: b.wave };
    };
    const calm = async () => {
      const a = await gunLook(s);
      if (a.gun) await hand.away(GUNS.find((g) => g.id === a.gun));
      const b = await gunLook(s);
      if (b.gun) throw new StepFailed(`The gun is still out: "${b.gun}"`, b);
      const v = await wait(s, (v) => !v.robots, 60);
      if (!v) throw new StepFailed(`${(await gunLook(s)).robots} robots are left 60 s after the gun went away`, await gunLook(s));
      return { robots: [a.robots, 0], seconds: +(v.t - b.t).toFixed(1) };
    };
    let earlier = 0; // (cents of the attack that is over: the game counts anew from the next one on)
    await s.step('Beat the whole wave, and put the gun away in the pause: everyone is a person again', async () => {
      const wave = await beatWave(150), after = await calm();
      await s.pass(8);
      const v = await gunLook(s);
      if (v.robots || v.wave) throw new StepFailed(`8 s later there are ${v.robots} robots, in wave ${v.wave}`, v);
      earlier = v.paid;
      return { ...wave, after, paid: earlier / 100 };
    });

    const foot = await s.step('Get out, and beat three robots with the ray gun', async () => {
      if (!(await gunLook(s)).onFoot) await hand.door();
      await s.until('the player on foot', (v) => v.onFoot, { sim: 15 });
      await s.pass(.8);
      await hand.pull(RAY);
      const a = await gunLook(s);
      if (a.gun !== RAY.id) throw new StepFailed(`On foot the hand holds "${a.gun}"`, a);
      const v = await fight(s, hand, (v) => v.broken >= a.broken + 3, 120);
      await s.picture('on-foot');
      const b = v ?? await gunLook(s);
      if (!v?.gun) throw new StepFailed(v ? 'The robots won before three were beaten' : 'Three robots were not beaten in 120 s', { ...tell(a, b), over: b.over });
      // (the trigger that shoots on foot is the gas in the car: the car that waits must not take it)
      const moved = +Math.hypot(b.car.x - a.car.x, b.car.z - a.car.z).toFixed(2);
      if (moved > .5) throw new StepFailed(`The empty car moved ${moved} m while the player shot`, tell(a, b));
      return { ...tell(a, b), carMoved: moved };
    });

    await s.step('Without a shot the robots win: he goes down, and three seconds later he stands beside his car, whole, and everyone is a person again', async () => {
      if (!(await gunLook(s)).gun) await hand.pull(RAY);
      return loseTheFight(s);
    });

    await s.step('The robots he beat paid him, no money is lost, and the drive goes on', async () => {
      let v = await wait(s, (v) => !v.owed, 10) ?? await gunLook(s);
      const paid = earlier + v.paid; // (each robot that he beat pays, #550)
      if (v.cents !== start.cents + paid) throw new StepFailed(`The cash went from ${start.cents} to ${v.cents} cents, and the robots paid ${paid}`, v);
      if (v.onFoot) { await hand.door(); await s.until('the player back in the car', (v) => !v.onFoot && v.mode === 'driver', { sim: 30 }); await s.pass(1.5); }
      const shots = (await gunLook(s)).shots;
      await hand.gas(true);
      const fast = await wait(s, (v) => v.speed * MPH > 12, 8);
      await hand.gas(false); await hand.rest();
      v = await gunLook(s);
      if (!fast) throw new StepFailed(`The gas for 8 s gives ${(v.speed * MPH).toFixed(1)} mph`, v);
      if (v.gun || v.shots !== shots) throw new StepFailed(`The gas pulled a gun ("${v.gun}") or fired it (${v.shots - shots} shots)`, v);
      return { mph: Math.round(fast.speed * MPH), foot: foot.ok, paid: paid / 100 };
    });
  },
});

export const scenarios = [
  play('guns-keys', 'Guns and robots by keys and mouse: each gun, robots beaten in the car and on foot, everyone a person again, and once the robots win', keyHands, new URL('../pad.page.js', import.meta.url)),
  play('guns-pad', 'Guns and robots by controller: each gun, robots beaten in the car and on foot, everyone a person again, and once the robots win', padHands, new URL('../pad.page.js', import.meta.url)),
];

/** How long he may lie there before he stands beside his car again (seconds of the game's clock: it runs slow meanwhile), and how near to it (metres). */
const BACK = Object.freeze({ seconds: 4, metres: 31 });
/** A player who only stands there is beaten: he goes down under one big word, and soon he stands beside his car, whole, with no gun out and nobody after him. */
export async function loseTheFight(s) {
  const a = await gunLook(s);
  let word = null;
  const down = await wait(s, async (v) => {
    if (v.beaten !== null && v.word && !word) { word = v.word; await s.picture('beaten'); }
    return v.beaten !== null && word;
  }, 180);
  if (!down) throw new StepFailed('The robots did not beat a player who only stands there in 180 s, or no word says so', await gunLook(s));
  const up = await wait(s, (v) => v.beaten === null, BACK.seconds);
  if (!up) throw new StepFailed(`He still lies there ${BACK.seconds} s later`, await gunLook(s));
  await s.picture('back');
  if (up.health < 100 || up.gun || (a.onFoot && !up.onFoot) || up.fromCar > BACK.metres) throw new StepFailed(`He is back with ${up.health} percent of his health, ${up.fromCar} m from his car, the gun "${up.gun}"`, up);
  const free = await wait(s, (v) => !v.robots, 60);
  if (!free) throw new StepFailed('60 s later there are still robots', await gunLook(s));
  return { word, stood: +(down.t - a.t).toFixed(1), backAfter: +(up.t - down.t).toFixed(1), metres: up.fromCar, peopleAfter: +(free.t - up.t).toFixed(1) };
}

/** Two places on Marina Boulevard, nearly a mile apart. */
const FAR = Object.freeze([{ x: -3790, z: -1214, heading: -1.66 }, { x: -5195, z: -991, heading: -1.41 }]);
/** With the gun away nobody else turns, but those who are robots stay robots until they are beaten or far behind. The car leaves them, and comes back to its place when they are people again. */
async function leaveThem(s) {
  const { car } = await gunLook(s), metres = (p) => Math.hypot(p.x - car.x, p.z - car.z), far = FAR.toSorted((a, b) => metres(b) - metres(a))[0];
  const jump = async (p) => { await s.quiet('moved', 6); if (!await s.eval((p) => window.__waterfront.placeCar(p.x, p.z, p.heading, 0), p)) throw new StepFailed('The game did not take the car there', p); };
  await jump(far);
  const v = await wait(s, (v) => !v.robots, 20), left = (await gunLook(s)).robots;
  await jump(car);
  if (!v) throw new StepFailed(`${left} robots are left when the car is ${Math.round(metres(far))} m away and the gun put away`);
}

/**
 * The rows of the help screen about guns, once each, in the car and then on foot. `rows`: { pull: [{ name, press, gun }], change: [{ name, press, by }],
 * kinds: [{ name, press }], shoot: [{ name, hold(on), foot }], aim: { name, move } or null, raise: { name, hold(on) } or null (a trigger half way),
 * reload: { name, press } or null, away: { name, press } }; `door()` gets out and in.
 */
export async function gunButtons(s, rows, door) {
  const now = () => gunLook(s), index = (id) => GUNS.findIndex((g) => g.id === id), clock = (slice) => s.eval((slice) => window.__pt.setWarp(true, slice), slice);
  const shoot = async ({ name, hold }) => {
    const a = await now();
    await hold(true);
    const b = await wait(s, (v) => v.shots > a.shots, 2);
    await hold(false);
    if (!b) throw new StepFailed(`${name} fired no shot in 2 s`, { a, b: await now() });
    return { [name]: b.shots - a.shots };
  };
  const away = async () => {
    const a = await now(); await rows.away.press(a.gun); await s.pass(.3); const b = await now();
    if (!a.gun || b.gun) throw new StepFailed(`${rows.away.name}: before the press "${a.gun}", after it "${b.gun}"`, { a, b });
    return { was: a.gun };
  };
  // (the robots of the first wave do not wait until every button was pressed: a finer clock, so that a press takes a third of the time)
  await clock(1 / 30);
  await s.step(`Pull a gun (${rows.pull.map((p) => p.name).join(', ')})`, async () => {
    const got = [];
    for (const { name, press, gun } of rows.pull) {
      await press(); await s.pass(.3);
      const v = await now();
      if (!v.gun || (gun && v.gun !== gun)) throw new StepFailed(`${name} gave "${v.gun}"${gun ? `, not "${gun}"` : ''}`, v);
      got.push(v.gun);
    }
    return { guns: got };
  });
  if (rows.change?.length) await s.step(`Change guns (${rows.change.map((p) => p.name).join(', ')})`, async () => {
    const got = [];
    for (const { name, press, by } of rows.change) {
      const a = await now(); await press(); await s.pass(.3); const b = await now();
      if (index(b.gun) !== (index(a.gun) + by + GUNS.length) % GUNS.length) throw new StepFailed(`${name} went from "${a.gun}" to "${b.gun}"`, { a, b });
      got.push([a.gun, b.gun]);
    }
    return { guns: got };
  });
  if (rows.kinds?.length) await s.step(`Change the shot (${rows.kinds.map((p) => p.name).join(', ')})`, async () => {
    const ray = rows.pull.find((p) => p.gun === RAY.id) ?? rows.pull.at(-1), got = [];
    for (let n = 0; n < GUNS.length && (await now()).gun !== RAY.id; n++) { await ray.press(); await s.pass(.3); }
    for (const { name, press } of rows.kinds) {
      const a = await now(); await press(); await s.pass(.3); const b = await now();
      if (b.gun !== RAY.id || b.kind === a.kind) throw new StepFailed(`${name}: "${a.gun}" with the shot "${a.kind}", then "${b.gun}" with "${b.kind}"`, { a, b });
      if (b.resets !== a.resets) throw new StepFailed(`${name} also put the car back on the route`, { a, b });
      got.push([a.kind, b.kind]);
    }
    return { kinds: got };
  });
  await s.step(`Shoot (${rows.shoot.filter((p) => !p.foot).map((p) => p.name).join(', ')}) and put the gun away (${rows.away.name})`, async () => {
    const shots = {};
    for (const p of rows.shoot.filter((p) => !p.foot)) Object.assign(shots, await shoot(p));
    const done = await away();
    await leaveThem(s);
    return { shots, ...done };
  });
  const onFoot = rows.shoot.filter((p) => p.foot);
  if (onFoot.length) await s.step(`On foot: shoot (${onFoot.map((p) => p.name).join(', ')})${rows.aim ? `, aim (${rows.aim.name})` : ''}`, async () => {
    const shots = {}, done = {};
    let turned = null;
    await door();
    await s.until('the player on foot', (v) => v.onFoot, { sim: 15 }); await s.pass(1);
    await rows.pull[0].press(); await s.pass(.5);
    for (const p of onFoot) Object.assign(shots, await shoot(p));
    if (rows.reload && (await now()).drum !== null) {
      const a = await now(), full = (v) => !v.reloading && v.drum === 1;
      if (full(a)) throw new StepFailed('The gun is still full after a shot', { drum: a.drum });
      await rows.reload.press();
      const b = await wait(s, (v) => v.reloading, 1), c = b && await wait(s, full, 4);
      if (!c) throw new StepFailed(`${rows.reload.name} did not load the gun again`, { before: a.drum, began: Boolean(b), after: (await now()).drum });
      done.reloadSeconds = +(c.t - a.t).toFixed(1);
    }
    if (rows.raise && (await now()).raised !== null) {
      const a = await now();
      await rows.raise.hold(true); const b = await wait(s, (v) => v.raised > .8, 2); await s.pass(.5); const c = await now(); await rows.raise.hold(false);
      if (!b) throw new StepFailed(`${rows.raise.name} did not raise the gun`, { raised: c.raised });
      if (c.shots !== a.shots) throw new StepFailed(`${rows.raise.name} fired ${c.shots - a.shots} shots`, { a: a.shots, c: c.shots });
      done.raised = true;
    }
    if (rows.aim) {
      const a = await now(); await rows.aim.move(); await s.pass(.3); const b = await now();
      turned = wrap(b.aim.yaw - a.aim.yaw);
      if (!(turned > .1)) throw new StepFailed(`${rows.aim.name} to the right turned the sight by ${turned.toFixed(2)} rad`, { a, b });
    }
    return { shots, ...done, ...await away(), ...(turned === null ? {} : { degrees: Math.round(turned * 180 / Math.PI) }) };
  });
  if ((await now()).onFoot) await s.step('Back in the car', async () => {
    await door();
    await s.until('the player back in the car', (v) => !v.onFoot && v.mode === 'driver', { sim: 30 });
    await leaveThem(s);
    await s.pass(1);
  });
  await clock(.1);
}
