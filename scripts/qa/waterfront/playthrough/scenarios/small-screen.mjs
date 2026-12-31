// What stands where on the driving screen in moments that few plays look at: Dax's chase after a race that was left without paying (#947), gnomes hit on a phone while a
// mission calls (#948), the end of a ride, a phone's Menu with its "More", and the name of a new district (#488). In each something lay on the words that the player needed,
// or out of sight, for days, and no test had met it. The robot reads the boxes that a player sees and fails when the new one lies on another one.
import { StepFailed } from '../session.mjs';
import { openAndDrive, pickCourse, scenarios as races } from './races.mjs';
import { putAtSpeed } from './car-numbers.mjs';
import { bookFare, pickUp, receiptOf } from './fares.mjs';
import { ROOT, densify, loadRoads, streetGraph, wayOn } from './street-plan.mjs';
import { openByTouch, touchDevice, withHands } from './touch.mjs';

/** Two boxes [left, top, right, bottom] lie on each other by more than a pixel. */
export const meets = (a, b) => a[0] < b[2] - 1 && b[0] < a[2] - 1 && a[1] < b[3] - 1 && b[1] < a[3] - 1;
/** Which of `boxes` ({ name, box, text }) lie on those named in `who`: ["#race-chase on #control-bar"]. */
export function lies(boxes, who) {
  const out = [];
  boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => { if ((who.includes(a.name) || who.includes(b.name)) && meets(a.box, b.box)) out.push(`${a.name} on ${b.name}`); }));
  return out;
}

/** The boxes that a player sees now, of these selectors. */
export const boxes = (s, list) => s.eval((list) => list.flatMap((q) => [...document.querySelectorAll(q)]
  .filter((n) => n.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
  .map((n) => { const b = n.getBoundingClientRect(); return { name: n.id ? '#' + n.id : q, box: [b.left, b.top, b.right, b.bottom].map(Math.round), text: n.textContent.replace(/\s+/g, ' ').trim().slice(0, 60) }; }))
  .filter((b) => b.text && b.box[2] - b.box[0] > 1 && b.box[3] - b.box[1] > 1), list);

const BOTTOM = ['#race-chase', '#control-bar', '#notice', '#bayfm-line', '#control-hint', '#act-prompt', '#act-hint', '#move-prompt', '#map', '#meter', '#race-caption', '#sticky-next'];

/** @param hunt the player won the race and hunts Dax with keys, or lost it and runs from Dax with a controller */
const chase = (id, hunt) => ({
  id, task: '#947', title: hunt ? 'Dax runs after a lost race: the box, its button and the row of controls, with keys' : 'Dax gives chase: the box, its button and the row of controls, with a controller',
  minutes: 12, viewport: { width: 1280, height: 720 }, query: { view: 'marina' }, page: races.find((r) => r.id === 'race-pad').page,
  async run(s) {
    const open = await s.step('Open the game and press Drive', async () => {
      await s.boot({ view: 'marina' });
      await s.click('#drive');
      await s.until('the drive to start', (v) => v.mode === 'driver', { sim: 10, wall: 60 });
      await s.goal({ kind: 'idle' });
      await s.pass(2);
    });
    if (!open.ok) return;
    const { isDispatchStreet } = await import(new URL('file://' + ROOT + '/waterfront/city-dispatch.mjs').href), graph = streetGraph(await loadRoads(), isDispatchStreet);
    await s.step('The box of the chase lies on nothing, and its button ends the chase', async () => {
      // (the names on the screen are those of the device that spoke last: a tap of the horn on it)
      const speak = async () => (hunt ? s.key('h') : s.tap(11, 6));
      await speak(); await s.pass(1);
      await s.eval((won) => window.__waterfront.raceTest({ chase: { won }, autopilot: { race: true } }), hunt);
      const texts = [], on = new Set();
      let looks = 0, ran = 0, pressed = false, began = false;
      for (let k = 0; k < 120; k++) {
        await s.pass(.25);
        const list = await boxes(s, BOTTOM), box = list.find((b) => b.name === '#race-chase');
        if (!box) { if (began) break; continue; }
        if (!began) {
          began = true;
          const { car } = await s.view(), way = wayOn(graph, { x: car.x, z: car.z, heading: car.heading }, 1800, { sharpest: 1.6 });
          if (way) await s.goal({ kind: 'points', points: densify(way.points), top: 31, offset: 3 });
        }
        looks++;
        for (const o of lies(list, ['#race-chase', '#control-bar'])) on.add(o);
        const words = box.text.replace(/[\d,.:]+/g, '#');
        if (!texts.includes(words)) { texts.push(words); await s.picture(`chase-${texts.length}`); }
        // (the third look of the running chase: a robot that starts from a stand is caught 2.75 s after the box came)
        if (!pressed && /^(Lose|Catch) Dax/.test(box.text) && ++ran === 3) pressed = await s.click('#race-chase-out', { must: false });
      }
      await s.goal({ kind: 'brake' });
      const result = { looks, texts, on: [...on], pressed: Boolean(pressed) };
      if (!looks) throw new StepFailed('Dax\'s chase did not begin', result);
      if (on.size) throw new StepFailed(`In Dax's chase one thing lies on another: ${[...on].join(', ')}`, result);
      if (!pressed) throw new StepFailed('The button in the box could not be pressed', result);
      return result;
    });
  },
});

const SCREEN = ['#gnome-tally.on', '.shift-meter', '#hud nav button', '#navcard', '#race-caption', '#sticky-next', '#notice', '#loops-hud .loops-col > *', '#pg-turn', '#pg-arrow', '#touch button', '#meter'];

const gnomes = (id, device) => ({
  id, task: '#948', title: `A phone held ${device === 'phone-landscape' ? 'sideways' : 'upright'}: the count of gnomes hit lies on no call, no money and no button`,
  query: { view: 'marina' }, minutes: 15, ...touchDevice(device), page: [touchDevice(device).page, new URL('../words.page.js', import.meta.url)],
  run: withHands(async (s) => {
    const open = await s.step('Open the game and press Drive', async () => {
      await openByTouch(s, device, { view: 'marina', events: 'off' });
      await s.hands.tap('#drive');
      await s.until('the drive to start', (v) => v.mode === 'driver', { sim: 10, wall: 60 });
      await s.goal({ kind: 'idle' });
      await s.pass(2);
    });
    if (!open.ok) return;
    await s.step('Drive through three groups of gnomes', async () => {
      const used = [], hits = [], on = new Set();
      for (let k = 0; k < 12 && hits.length < 3; k++) {
        const at = await s.eval((used) => {
          const me = window.__waterfront.info().car, near = [...globalThis.__fogLoops.module('silly')?.live ?? []].filter(([id, l]) => !used.includes(id) && ['march', 'tower', 'ring', 'crossing', 'bunch'].includes(l.it.spot.kind))
            .map(([id, l]) => ({ id, x: l.it.mid.x, z: l.it.mid.z, dx: l.it.spot.dx, dz: l.it.spot.dz, d: Math.hypot(l.it.mid.x - me.x, l.it.mid.z - me.z) }));
          return near.sort((a, b) => a.d - b.d)[0] ?? null;
        }, used);
        if (!at) { await s.pass(2); continue; }
        used.push(at.id);
        const n = Math.hypot(at.dx, at.dz) || 1, dx = at.dx / n, dz = at.dz / n, from = { x: at.x - dx * 45, z: at.z - dz * 45, heading: Math.atan2(dx, -dz) };
        await s.goal({ kind: 'brake' });
        await s.quiet('moved', 4);
        await putAtSpeed(s, () => s.eval((q) => window.__waterfront.placeCar(q.x, q.z, q.heading, 4), from));
        // (a mission calls 20 s after the start: wait for it, so that both are on the screen together)
        if (!hits.length) for (let i = 0; i < 60 && !(await boxes(s, SCREEN)).some((b) => b.name === '#mission-offer'); i++) await s.pass(.5);
        await s.goal({ kind: 'points', points: Array.from({ length: 30 }, (_, i) => [from.x + dx * i * 4, from.z + dz * i * 4]), top: 14, offset: 0 });
        let list = [];
        for (let i = 0; i < 40 && !list.some((b) => b.name === '#gnome-tally'); i++) { await s.pass(.25); list = await boxes(s, SCREEN); }
        const count = list.find((b) => b.name === '#gnome-tally');
        if (!count) continue;
        for (const o of lies(list, ['#gnome-tally'])) on.add(o);
        await s.picture(`gnomes-${hits.length + 1}`);
        hits.push({ text: count.text, box: count.box, call: list.find((b) => b.name === '#mission-offer')?.text ?? null });
      }
      await s.goal({ kind: 'brake' });
      const result = { hits, on: [...on] };
      if (!hits.length) throw new StepFailed('No gnome was hit', { ...result, tried: used.length });
      if (on.size) throw new StepFailed(`The count of gnomes: ${[...on].join(', ')}`, result);
      return result;
    });
  }),
});

/**
 * The next `frames` drawn frames, one after the other: the pay of a ride and its stars in the middle, each text of money that flies, and how big the cash at the top is (1: at rest).
 * The browser's own animations run on the real clock, also while the game's is held: a flight of 0.8 s would be over before the second look. Here they follow the game's clock.
 */
const rideFrames = (s, frames) => s.eval(async (frames) => {
  const pt = window.__pt, rows = [], style = (n) => getComputedStyle(n), seen = (n) => n && n.textContent.trim() && n.checkVisibility({ visibilityProperty: true }) && Number(style(n).opacity) > .08;
  // (the words themselves: the box of the pay is as wide as its bonus line)
  const words = (n) => { const r = document.createRange(); r.selectNodeContents(n); const b = r.getBoundingClientRect(); return { name: n.id ? '#' + n.id : 'money', text: n.textContent.replace(/\s+/g, ' ').trim(), box: [b.left, b.top, b.right, b.bottom].map(Math.round) }; };
  // (a line of the wallet is booked a moment later, on the real clock: each flight is caught where it begins)
  if (!window.__ridePay) {
    const began = new Map(), animate = Element.prototype.animate;
    Element.prototype.animate = function (...a) {
      const made = animate.apply(this, a);
      if (this.closest('#street-pay, #hud') && Number.isFinite(made.effect.getComputedTiming().endTime)) { began.set(made, performance.now()); made.pause(); }
      return made;
    };
    window.__ridePay = { began, end() { Element.prototype.animate = animate; for (const a of began.keys()) a.finish(); window.__ridePay = null; } };
  }
  const { began } = window.__ridePay;
  const follow = (now) => {
    for (const a of document.getAnimations()) {
      const end = a.effect?.target?.closest?.('#street-pay, #lively-layer, #hud') ? a.effect.getComputedTiming().endTime : Infinity;
      if (!Number.isFinite(end)) continue;
      if (!began.has(a)) { began.set(a, now); a.pause(); }
      if (now - began.get(a) >= end) { a.finish(); began.delete(a); } else a.currentTime = now - began.get(a);
    }
  };
  for (let k = 0; k < frames; k++) {
    const before = pt.clock().frames;
    pt.hold(false); while (pt.clock().frames === before) await pt.frames(1); pt.hold(true);
    follow(performance.now());
    const cash = style(document.getElementById('earnings')).transform;
    rows.push({ pay: ['lively-tip', 'lively-rating'].map((id) => document.getElementById(id)).filter(seen).map(words), money: [...document.querySelectorAll('#street-pay b')].filter(seen).map(words), cash: cash === 'none' ? 1 : +new DOMMatrix(cash).a.toFixed(2) });
  }
  return rows;
}, frames);
/** What is wrong at the end of a ride, in words, or null. `rows`: the frames from the first one that shows the pay. */
export function rideFault(rows) {
  if (!rows.some((v) => v.pay.length)) return 'The pay of the ride did not come';
  const under = rows.filter((v) => v.money.some((m) => v.pay.some((p) => meets(m.box, p.box))));
  if (under.length) return `Money lies under the pay of the ride in ${under.length} of ${rows.length} frames: ${[...new Set(under.flatMap((v) => v.money.map((m) => m.text)))].join(', ')}`;
  return rows.some((v) => v.cash > 1.02) ? null : 'The cash at the top did not take the money: it never hopped';
}

const ridePay = {
  id: 'ride-pay', task: '#488', title: 'The end of a ride, frame by frame: no other money lies under its pay, and the cash at the top takes it',
  minutes: 25, query: { view: 'marina' }, page: races.find((r) => r.id === 'race-pad').page,
  async run(s) {
    const open = await s.step('Open the game and press Drive', async () => {
      await s.boot({ view: 'marina', events: 'off' });
      await s.click('#drive');
      await s.until('the drive to start', (v) => v.mode === 'driver', { sim: 10, wall: 60 });
    });
    if (!open.ok) return;
    for (let n = 1; n <= 2; n++) {
      const booked = await bookFare(s, n);
      if (!booked.ok || booked.result.card || !(await pickUp(s, n, booked)).ok) return;
      const trip = s.last.fare.tripId, target = s.last.fare.target, from = s.last.route.s;
      const end = await s.step(`Ride ${n}: at the drop-off no other money lies under the pay`, async () => {
        await s.drive('the drop-off', { kind: 'route', stop: { x: target.x, z: target.z, heading: target.heading, s: target.s } }, (v) => v.fare.phase === 'complete' && v.fare.tripId === trip,
          { sim: 240 + (target.s - from) / 4, stall: 90, progress: (v) => v.route.s });
        await s.goal({ kind: 'brake' });
        const rows = [];
        await s.eval(() => { window.__pt.setWarp(true, 1 / 30); window.__pt.hold(true); });
        try {
          // (the pay comes when the rider has got out; it and its stars are up for 3.5 s)
          for (let k = 0; k < 90 && !rows.length; k++) { const some = await rideFrames(s, 10), at = some.findIndex((v) => v.pay.length || v.money.length); if (at >= 0) rows.push(...some.slice(at)); }
          if (rows.length) await s.picture(`ride-${n}`);
          while (rows.length && rows.length < 150) rows.push(...await rideFrames(s, 10));
        } finally { await s.eval(() => { window.__ridePay?.end(); window.__pt.hold(false); window.__pt.setWarp(true, 1 / 10); }); }
        const fault = rideFault(rows), result = { frames: rows.length, pay: rows.find((v) => v.pay.length)?.pay[0].text ?? null, money: [...new Set(rows.flatMap((v) => v.money.map((m) => m.text)))], hops: rows.filter((v, i) => v.cash > 1.02 && !(rows[i - 1]?.cash > 1.02)).length, amount: receiptOf(s.last, trip)?.amount ?? null };
        if (fault) throw new StepFailed(fault, result);
        return result;
      });
      if (!end.ok) return;
      await s.pass(3);
    }
  },
};

/** What is wrong with the names of the rocket's button, or ''. `tip`, `row` and `box` = the button that each of them names (null: it names none); the box may leave it to the row.
 *  Y fires too, but beside a stopped rival's car it is the door: the game must not name it. */
export function rocketNames({ tip, row, box }) {
  if (!tip) return 'the tip about the rockets names no button';
  if (!row) return 'the row of controls names no button for the rocket';
  const names = [...new Set([tip, row, box].filter(Boolean))];
  if (names.length > 1) return `the rocket's button has ${names.length} names: tip ${tip}, row ${row}${box ? `, box ${box}` : ''}`;
  return names[0] === 'Y' ? 'the screen names Y for the rocket, and beside a stopped rival\'s car Y is the door' : '';
}
/** With a controller, at the start of a race: every place on the screen names the same button for the rocket, and that button fires. */
const rocketName = {
  id: 'rocket-name', task: '#488', title: 'With a controller, at the start of a race: one name for the rocket\'s button on the whole screen, and it fires',
  minutes: 15, viewport: { width: 1280, height: 720 }, query: { view: 'ferry' }, page: races.find((r) => r.id === 'race-pad').page,
  async run(s) {
    const open = await openAndDrive(s, 'ferry', { events: 'off' });
    if (!open.ok) return;
    const grid = await pickCourse(s, 'north');
    if (!grid.ok) return;
    await s.step('One name for the rocket\'s button, and it fires', async () => {
      await s.goal({ kind: 'race', launch: true });
      await s.until('the green light', (v) => v.race.phase === 'racing', { sim: 90, wall: 300 });
      const look = () => s.eval(() => {
        const seen = (q) => { const n = document.querySelector(q); return n?.checkVisibility({ opacityProperty: true, visibilityProperty: true }) ? n : null; };
        const r = window.__waterfront.rockets.info(), chip = (window.__waterfront.info().controlBar?.chips ?? []).find((c) => / Rocket$/.test(c)), tip = seen('#race-rockets-tip'), cap = seen('#race-rockets kbd');
        return { tip: tip?.textContent.match(/Press (\S+) to fire/)?.[1] ?? null, row: chip?.replace(/ Rocket$/, '') ?? null, box: cap?.textContent.trim() || null, rounds: r.launcher.rounds, words: tip?.textContent.replace(/\s+/g, ' ').trim() ?? null };
      });
      let at = await look();
      for (let n = 0; n < 20 && !(at.tip && at.row); n++) { await s.pass(.25); at = await look(); }
      await s.picture('rocket-name');
      const wrong = rocketNames(at);
      if (wrong) throw new StepFailed(wrong, at);
      const button = { A: 0, B: 1, X: 2, Y: 3 }[at.row];
      if (button === undefined) throw new StepFailed(`"${at.row}" is no button of a controller`, at);
      // (nobody else at the controller meanwhile: the robot's driver fires rockets too)
      await s.goal({ kind: 'idle' });
      await s.pass(.5);
      const before = (await look()).rounds;
      await s.press(button);
      let after = before;
      for (let n = 0; n < 6 && after >= before; n++) { await s.pass(.1); after = (await look()).rounds; }
      if (after >= before) throw new StepFailed(`${at.row} fired no rocket`, { ...at, before, after });
      return { ...at, before, after };
    });
  },
};
/** What stands in the open Menu: how high its buttons are, and which rows of its "More" can be seen without scrolling. */
const menuNow = (s) => s.eval(() => {
  const menu = document.querySelector('#options'), box = menu.getBoundingClientRect(), more = menu.querySelector('details.mc-pause-more');
  const seen = (n) => n.checkVisibility() && n.getClientRects().length > 0, name = (n) => (n.textContent || n.id).replace(/\s+/g, ' ').trim().slice(0, 40);
  const small = [...menu.querySelectorAll('button, summary, select')].filter(seen).map((n) => [name(n), Math.round(n.getBoundingClientRect().height)]).filter(([, h]) => h < 44).map(([n, h]) => `${n} ${h}`);
  const rows = more?.open ? [...more.querySelectorAll('button, select')].filter(seen).map((n) => { const r = n.getBoundingClientRect(); return { name: name(n), inSight: r.top >= box.top - 1 && r.bottom <= Math.min(box.bottom, innerHeight) + 1 }; }) : [];
  return { open: Boolean(more?.open), small, rows };
});
/** What is wrong with the Menu of a phone: as it opens (`first`), with "More" open (`more`), and opened a second time (`again`). Null: nothing. */
export function menuFault({ first, more, again }) {
  const seen = (m) => m.rows.filter((r) => r.inSight).length, wrong = [], small = [...new Set([...first.small, ...more.small])];
  if (small.length) wrong.push(`buttons under 44 px: ${small.join(', ')}`);
  if (!more.open) wrong.push('More did not open');
  else if (seen(more) < Math.min(2, more.rows.length)) wrong.push(`${seen(more)} of the ${more.rows.length} rows of More can be seen`);
  if (again.open && !seen(again)) wrong.push('the Menu came back with More open, but out of sight: the next tap only closes it');
  return wrong.join(' · ') || null;
}
const menuMore = {
  id: 'touch-menu-more', task: '#488', title: 'A phone upright and sideways: the Menu\'s buttons are big enough for a thumb, and what More opens can be seen, also the second time',
  query: { view: 'marina' }, minutes: 25, ...touchDevice('phone-portrait'),
  run: withHands(async (s) => {
    const open = await s.step('Open the game and tap Drive', async () => {
      await openByTouch(s, 'phone-portrait', { view: 'marina', events: 'off' });
      await s.hands.tap('#drive');
      await s.until('the drive to start', (v) => v.mode === 'driver', { sim: 10, wall: 60 });
      await s.pass(1);
    });
    if (!open.ok) return;
    const menu = async (up) => { if ((await s.view()).menuOpen !== up) { await s.hands.tap('#menu'); await s.until(up ? 'the Menu to open' : 'the Menu to close', (v) => v.menuOpen === up, { sim: 5, wall: 40 }); } };
    for (const [device, how] of [['phone-portrait', 'upright'], ['phone-landscape', 'sideways']]) await s.step(`The phone held ${how}: Menu, More, and the Menu once more`, async () => {
      if (device !== 'phone-portrait') await s.hands.rotate(device);
      await menu(true);
      const first = await menuNow(s);
      await s.picture(`${how}-menu`);
      await s.hands.openMore();
      await new Promise((go) => setTimeout(go, 400)); // (the Menu holds the game's clock)
      const more = await menuNow(s);
      await s.picture(`${how}-more`);
      await menu(false); await menu(true);
      await new Promise((go) => setTimeout(go, 400));
      const again = await menuNow(s);
      await menu(false);
      const wrong = menuFault({ first, more, again });
      if (wrong) throw new StepFailed(wrong, { first, more, again });
      return { rows: more.rows.length, inSight: more.rows.filter((r) => r.inSight).length, openAgain: again.open };
    });
  }),
};

/** Each name of a district that the screen shows, with the boxes of the words, the small map and the time to the drop-off in that frame. */
const watchNames = () => {
  const N = window.__districts = { rows: [] };
  const box = (n) => { const b = n.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom].map(Math.round); };
  const look = () => {
    requestAnimationFrame(look);
    const el = document.getElementById('district-name'), text = el && !el.hidden ? el.textContent.trim() : '';
    if (!text || N.rows.at(-1)?.text === text) return;
    const words = document.createRange(), map = document.getElementById('navcard'), clock = document.getElementById('trip-meter');
    words.selectNodeContents(el);
    N.rows.push({ text, name: box(words), map: map?.checkVisibility() ? box(map) : null, clock: clock && !clock.hidden && clock.checkVisibility() ? box(clock) : null, wide: document.documentElement.clientWidth });
  };
  requestAnimationFrame(look);
};
/** What is wrong with a district's name on the screen, or null. */
export function nameFault({ text, name, map, clock, wide }) {
  if (map && meets(name, map)) return `"${text}" lies on the small map`;
  if (clock && meets(name, clock)) return `"${text}" lies on the time to the drop-off`;
  return name[0] < 0 || name[2] > wide ? `"${text}" reaches over the edge of the screen` : null;
}
/** Streets in districts that this visit has not been in: the same name comes again only after ten minutes. */
const DISTRICTS = [['phone-portrait', -1931.4, -1098.7, 1.4], ['phone-portrait', -2639.6, 2076.1, -1.73], ['phone-landscape', -3526, 790.2, -.158]];
const districtNames = {
  id: 'touch-district-name', task: '#488', title: 'A phone upright and sideways: the name of a new district lies on no part of the small map',
  query: { view: 'marina' }, minutes: 40, ...touchDevice('phone-portrait'),
  run: withHands(async (s) => {
    const open = await s.step('Open the game and tap Drive', async () => {
      await openByTouch(s, 'phone-portrait', { view: 'marina', events: 'off' });
      await s.eval(watchNames);
      await s.hands.tap('#drive');
      await s.until('the drive to start', (v) => v.mode === 'driver', { sim: 10, wall: 60 });
      await s.goal({ kind: 'idle' });
      await s.pass(8);
    });
    if (!open.ok) return;
    let on = 'phone-portrait';
    for (const [device, x, z, heading] of DISTRICTS) await s.step(`A new district at ${x}, ${z}, the phone held ${device === 'phone-portrait' ? 'upright' : 'sideways'}`, async () => {
      if (device !== on) { await s.hands.rotate(device); on = device; }
      const had = await s.eval(() => window.__districts.rows.length);
      await s.quiet('moved', 20);
      if (!await putAtSpeed(s, () => s.eval((q) => window.__waterfront.placeCar(q.x, q.z, q.heading, 0), { x, z, heading }))) throw new StepFailed('The game did not take the car there', { x, z });
      // (its fade runs on the real clock and a picture takes seconds of that: the word stands still for the picture)
      const row = await s.eval(async (had) => {
        const pt = window.__pt, el = document.getElementById('district-name'), N = window.__districts;
        for (let k = 0; k < 160 && N.rows.length <= had; k++) await pt.frames(1);
        if (!el.hidden) { pt.hold(true); for (const a of el.getAnimations()) { a.pause(); a.currentTime = 1500; } }
        return { row: N.rows.slice(had).at(-1) ?? null, up: !el.hidden };
      }, had);
      if (!row.row) throw new StepFailed('No name of a district came', { x, z });
      if (row.up) { await s.picture(row.row.text.replace(/\W+/g, '-')); await s.eval(() => window.__pt.hold(false)); }
      const wrong = nameFault(row.row);
      if (wrong) throw new StepFailed(wrong, row.row);
      return row.row;
    });
  }),
};
export const scenarios = [ridePay, rocketName, chase('dax-chase', false), chase('dax-chase-keys', true), gnomes('touch-gnome-count-sideways', 'phone-landscape'), gnomes('touch-gnome-count-upright', 'phone-portrait'), menuMore, districtNames];
