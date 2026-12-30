// The controller in the car, where a wrong button would hurt (waterfront/pad-buttons.mjs, the owner's buttons of 2026-12-25): A boosts,
// once a press, and never honks or starts a thing while the car drives; B drifts and never opens the door; Y is the door, at a stop and
// at speed, and in a race the rocket; a click of the right stick is the horn and nothing else; the D-pad has the gun. `pad-bindings`
// presses each row of the help screen once. This robot makes the presses that a player makes by habit or by mistake.
import { HAND } from '../bot-core.mjs';
import { StepFailed } from '../session.mjs';
import { INPUTS, dropFare, look } from './menus.mjs';
import { MPH, hold, place } from './car-numbers.mjs';
import { drift, outOfDrift, slip } from './car-turns.mjs';
import { gunLook } from './guns.mjs';
import { raceLook, wait } from './pad-bindings.mjs';
import { jumpThere } from './playground.mjs';
import { facing, turn } from './right-stick.mjs';

const round = (v, n = 1) => +v.toFixed(n);
/** The button that drifted before B did, and still does (standard mapping). */
const RIGHT_BUMPER = 5;
/** How often the page was asked for the pad since the last call, and in how many looks the horn sounded and the player was on foot. */
const count = (s) => s.eval(() => window.__pt.count());
const activity = (s) => s.eval(() => globalThis.__fogPlayground?.phase?.() ?? null);
/** Does the activity stand on the screen as one line with its button, not as a card? */
const offerLine = (s) => s.eval(() => { const b = document.querySelector('#pg-offer'); return Boolean(b && !b.hidden && b.getClientRects().length); });

/** As if somebody talked: the race's caption stands there with words in it, whatever the game writes (`on`), or it is the game's own again. */
const talk = (s, on) => s.eval((on) => {
  const n = document.getElementById('race-caption');
  if (on) { n.classList.remove('name-only'); Object.defineProperty(n, 'hidden', { configurable: true, get: () => false, set() {} }); } else delete n.hidden;
}, on);

/** What `presses` presses of the boost gave: `before` and `after` each one's count of boosts. Every press must give one, no more. */
export function boostsWrong(before, after) {
  const got = after.map((b, n) => b - (n ? after[n - 1] : before)), bad = got.findIndex((n) => n !== 1);
  return bad < 0 ? '' : `press ${bad + 1} of ${after.length} gave ${got[bad]} boosts`;
}

export const scenario = {
  id: 'pad-car',
  title: 'The controller in the car: A boosts and never honks, B drifts and never opens the door, Y is the door at any speed and the rocket in a race, and a card takes A only from a slow car',
  query: { view: 'marina' },
  page: ['straight', 'pad', 'keep', 'playground'].map((name) => new URL(`../${name}.page.js`, import.meta.url)),
  task: '#518',
  minutes: 25,
  async run(s) {
    const end = async () => { await s.eval(() => window.__pt.straight.end()); await s.goal({ kind: 'idle' }); };
    const still = async () => { await s.goal({ kind: 'brake' }); await s.until('the car to stand', (v) => Math.abs(v.car.speed) < .2, { sim: 15 }); await s.goal({ kind: 'idle' }); };
    /** Five presses of the boost, one after the other, each with a bottle ready. A race that ends before the fifth is enough with three. */
    const five = async (seconds) => {
      const { phase, bursts: before } = await raceLook(s), after = [], on = (v) => v.phase === phase;
      await count(s);
      for (let n = 0; n < 5; n++) {
        const v = await wait(s, raceLook, (v) => !on(v) || (v.pips >= 1 && !v.firing && v.speed > 12), seconds);
        if (!v) throw new StepFailed(`No bottle of boost in ${seconds} s`, { v: await raceLook(s) });
        if (!on(v)) break;
        await s.tap(HAND.boost, 8); await s.pass(.6);
        const now = await raceLook(s);
        if (!on(now)) break;
        after.push(now.bursts);
      }
      const seen = await count(s), v = await raceLook(s), detail = { boosts: after.map((b) => b - before), mph: Math.round(v.speed * MPH), honks: seen.horn };
      const wrong = after.length < 3 ? `only ${after.length} presses before the race was over` : boostsWrong(before, after);
      if (wrong) throw new StepFailed(`A: ${wrong}`, { ...detail, v });
      if (seen.horn) throw new StepFailed('A sounded the horn', detail);
      return detail;
    };
    const open = await s.step('Open the game and take the wheel', async () => {
      const v = await s.boot(scenario.query);
      if (v.mode === 'intro') await s.click('#drive');
      await s.until('the drive to start', (v) => v.mode === 'driver', { sim: 10, wall: 60 });
      await s.eval(() => window.__pt.padOn(true));
      await place(s, 300); await s.pass(3);
      return { pips: (await raceLook(s)).pips };
    });
    if (!open.ok) return;

    await s.step('A in free drive: five presses, five boosts, no horn', async () => {
      await place(s, 200, 60 / MPH); await hold(s, { gas: 1 });
      return five(20);
    });

    await s.step('B on a straight road, without the stick: the car goes straight on', async () => {
      await place(s, 300, 45 / MPH);
      const v = 45 / MPH;
      await hold(s, [{ steps: 20, keep: v, free: true }, { steps: 72, keep: v, free: true, buttons: { [HAND.drift]: 1 } }, { keep: v, free: true }]);
      await s.pass(2.2);
      const notes = await s.eval(() => window.__pt.straight.take()), off = Math.max(...notes.map((q) => Math.abs(q[3] - notes[0][3]))), turned = Math.max(...notes.map((q) => Math.abs(q[6])));
      const detail = { metresAside: round(off, 2), degrees: round(turned * 180 / Math.PI), mph: Math.round(notes.at(-1)[1] * MPH) };
      if (off > 1 || detail.degrees > 4) throw new StepFailed(`B without the stick took the car ${detail.metresAside} m aside, ${detail.degrees} degrees off`, detail);
      return detail;
    });

    await s.step('B with the stick turned: a drift like the one of the right bumper, over within a second after it', async () => {
      const out = {};
      for (const [name, button] of [['B', HAND.drift], ['right bumper', RIGHT_BUMPER]]) {
        const { notes, held, hit } = await drift(s, null, 45, { off: 40, buttons: { [button]: 1 } });
        if (hit) throw new StepFailed('The car hit something in five drifts');
        out[name] = { slip: round(Math.max(...held.map(slip)), 1), over: round(outOfDrift(notes) ?? 9, 2) };
      }
      const { B, 'right bumper': bumper } = out;
      if (B.slip < 12 || Math.abs(B.slip - bumper.slip) > 1.5 || Math.max(B.over, bumper.over) > 1) throw new StepFailed(`B slides at ${B.slip} degrees for ${B.over} s more, the right bumper at ${bumper.slip} for ${bumper.over} s`, out);
      return out;
    });
    await s.step('B never opens the door: pressed on the way, held until the car stands, pressed ten times at a standstill', async () => {
      await place(s, 300, 45 / MPH); await hold(s, { keep: 45 / MPH }); await count(s);
      for (let n = 0; n < 3; n++) { await s.tap(HAND.drift, 4); await s.pass(.5); }
      await hold(s, { buttons: { [HAND.drift]: 1 } });
      const v = await wait(s, raceLook, (v) => Math.abs(v.speed) < .3, 12);
      await s.pass(1.5);
      const after = await raceLook(s);
      await hold(s, {});
      for (let n = 0; n < 10; n++) { await s.tap(HAND.drift, 4); await s.pass(.3); }
      const seen = await count(s), detail = { stood: Boolean(v), mph: round(after.speed * MPH), onFoot: seen.foot };
      if (seen.foot || (await s.view()).onFoot) throw new StepFailed('B got the player out of the car', detail);
      if (!v || Math.abs(after.speed) > .5) throw new StepFailed(`B held for 12 s from 45 mph: the car goes ${detail.mph} mph`, detail);
      return detail;
    });

    await s.step('The horn (a click of the right stick): no boost, no turn of the view', async () => {
      await place(s, 300, 40 / MPH); await hold(s, { keep: 40 / MPH }); await s.pass(1.5);
      const a = await raceLook(s), view = await facing(s); await count(s);
      await s.tap(HAND.horn, 12); await s.pass(.6);
      const seen = await count(s), b = await raceLook(s), turned = Math.abs(turn((await facing(s)).bearing, view.bearing));
      const detail = { honked: seen.horn > 0, boosts: b.bursts - a.bursts, degrees: round(turned) };
      if (!seen.horn) throw new StepFailed('A click of the right stick did not sound the horn', { ...detail, looks: seen.looks });
      if (b.bursts !== a.bursts || turned > 3) throw new StepFailed(`The horn also gave ${detail.boosts} boosts and turned the view by ${detail.degrees} degrees`, detail);
      return detail;
    });

    await end(); await still();
    await s.step('The city map: B closes it, and no button boosts, drifts or opens the door under it', async () => {
      const map = () => s.eval(() => { const p = globalThis.__fogPlayground; return p?.closeMap ? Boolean(p.mapOpen()) : null; });
      if (await map() === null) return { map: 'this game has no city map' };
      await s.eval(() => { globalThis.__fogPlayground.openMap(); return true; });
      await s.pass(.5);
      if (!await map()) throw new StepFailed('The city map did not open');
      const a = await raceLook(s);
      await s.tap(HAND.boost, 8); await s.pass(.5); await s.tap(HAND.door, 8); await s.pass(.5);
      const under = { open: await map(), boosts: (await raceLook(s)).bursts - a.bursts, onFoot: (await s.view()).onFoot };
      await s.tap(HAND.close, 8); await s.pass(.5);
      const detail = { under, closed: !await map(), onFoot: (await s.view()).onFoot };
      if (!under.open || under.boosts || under.onFoot) throw new StepFailed('A button of the car worked under the city map', detail);
      if (!detail.closed) throw new StepFailed('B did not close the city map', detail);
      if (detail.onFoot) throw new StepFailed('B on the city map opened the door', detail);
      return detail;
    });

    // (up on the D-pad goes one line up in the list. It also put the car back, seen by a reader of the code on 2026-12-29)
    await s.step('The list "Where to?" on the city map: the D-pad moves in the list and does not put the car back', async () => {
      if (!await s.eval(() => Boolean(globalThis.__fogPlayground?.whereTo?.()))) return { list: 'this game has none' };
      await s.pass(.5);
      const row = () => s.eval(() => ({ at: document.querySelector('#pg-map .item.place.at')?.dataset.place ?? null, open: Boolean(globalThis.__fogPlayground.mapOpen()), resets: window.__waterfront.info().resetHint?.padResets ?? 0 }));
      const rows = [await row()];
      for (const button of [HAND.gunAway, HAND.gunAway, HAND.route, HAND.route]) { await s.tap(button, 8); await s.pass(.4); rows.push(await row()); }
      await s.tap(HAND.close, 8); await s.pass(.5);
      const [first, , low, , back] = rows, detail = { rows: rows.map((r) => r.at), resets: back.resets - first.resets, closed: !(await row()).open };
      if (!first.at || low.at === first.at || back.at !== first.at) throw new StepFailed('Two presses down and two up on the D-pad did not go through the list', detail);
      if (detail.resets) throw new StepFailed(`Up on the D-pad in the list put the car back ${detail.resets} times`, detail);
      if (!detail.closed) throw new StepFailed('B did not close the list', detail);
      return detail;
    });

    await s.step('The card at the end of a shift: the gas drives off and it goes, up on the D-pad puts no car back, B closes it, A starts the next shift, and nobody gets out', async () => {
      await s.quiet('fare-ended-unpaid', 30); // (a rider aboard goes with the shift: the robot ends it)
      const show = () => s.eval(() => (globalThis.__sticky?.endShiftForTest ? globalThis.__sticky.endShiftForTest() ?? 'does not fit here' : null));
      const card = () => s.eval(() => document.querySelector('.sticky-card')?.dataset.kind ?? null), foot = async () => Boolean((await s.view()).onFoot);
      const first = await show();
      if (first !== 'sticky-shift-card') return { card: first ?? 'this game cannot show it to a test' };
      await s.pass(1.2); await s.goal({ kind: 'pad', buttons: { [HAND.gas]: 1 } });
      const gone = await wait(s, async () => ({ card: await card() }), (c) => c.card === null, 8), mph = round((await raceLook(s)).speed * MPH);
      await still();
      if (!gone) throw new StepFailed(`The gas does not drive the car away from under the card (${mph} mph)`, { mph });
      await show(); await s.pass(1.2);
      // (up on the D-pad moves the card's mark. It put the car back as well, found by a reader of the code on 2026-12-29)
      const resets = () => s.eval(() => window.__waterfront.info().resetHint?.padResets ?? 0), were = await resets();
      await s.tap(HAND.route, 8); await s.pass(.4);
      const up = { put: await resets() - were, card: await card() };
      if (up.put || up.card !== 'sticky-shift-card') throw new StepFailed(up.put ? 'Up on the D-pad under the card put the car back on the street' : 'Up on the D-pad closed the card', up);
      await s.tap(HAND.close, 8); await s.pass(1.6);
      const afterB = { card: await card(), onFoot: await foot() };
      if (afterB.card || afterB.onFoot) throw new StepFailed(afterB.onFoot ? 'B on the card opened the door' : 'B did not close the card', afterB);
      await show(); await s.pass(1.2); await s.tap(HAND.choose, 8); await s.pass(.6);
      const afterA = { card: await card(), shift: await s.eval(() => globalThis.__sticky.info().shift.on), onFoot: await foot() };
      await dropFare(s, INPUTS.pad);
      if (afterA.card || !afterA.shift || afterA.onFoot) throw new StepFailed('A on "Again" did not start the next shift', afterA);
      return { gas: 'drives off, the card goes', up: 'moves the mark', B: 'closes it', A: 'starts the next shift' };
    });

    await s.step('Y at a standstill: out of the car, and with one more press in again; the horn button does not honk on foot', async () => {
      await s.tap(HAND.door, 8);
      const out = await s.until('the player on foot', (v) => v.onFoot, { sim: 15 });
      await s.pass(1.5); await count(s);
      await s.tap(HAND.horn, 12); await s.tap(HAND.boost, 8); await s.pass(1);
      const seen = await count(s);
      await s.tap(HAND.door, 8);
      const back = await s.until('the player back in the car', (v) => !v.onFoot && v.mode === 'driver', { sim: 25 });
      if (seen.horn) throw new StepFailed('On foot the right stick\'s click or A sounded the horn', seen);
      return { seconds: round(back.t - out.t) };
    });

    if ((await gunLook(s)).there) await s.step('The gun: right on the D-pad pulls it, Y opens the door and leaves it alone, X calls no rider, down puts it away', async () => {
      await dropFare(s, INPUTS.pad);
      if ((await look(s)).menuOpen) await INPUTS.pad.close(s);
      await s.tap(HAND.door, 8); await s.until('the player on foot', (v) => v.onFoot, { sim: 15 }); await s.pass(1);
      const bare = (await gunLook(s)).gun;
      await s.tap(HAND.gun, 8); await s.pass(.4);
      const pulled = (await gunLook(s)).gun;
      await s.tap(HAND.fare, 8); await s.pass(.6);
      const fare = (await look(s)).fare, still = (await gunLook(s)).gun;
      await s.tap(HAND.gunAway, 8); await s.pass(.4);
      const away = (await gunLook(s)).gun, detail = { afterY: bare, pulled, fare, afterX: still, afterDown: away };
      await s.tap(HAND.door, 8); await s.until('the player back in the car', (v) => !v.onFoot && v.mode === 'driver', { sim: 25 });
      if (bare || !pulled || still !== pulled || away) throw new StepFailed(`The gun after Y: ${bare}; after right on the D-pad: ${pulled}; after X: ${still}; after down: ${away}`, detail);
      if (['pickup', 'drop'].includes(fare)) throw new StepFailed(`With a gun out X called a rider ("${fare}")`, detail);
      return detail;
    });

    // (issue 518: with a gun out "Cancel pickup · X" stood there, and X was the gun's. While robots are about X pulls the gun, also when
    // none is out. Somebody who stood by in the step before may be one now, seen on 2026-12-29: so the car goes on down the road first)
    const robotsOut = () => s.eval(() => Boolean(window.__waterfront.guns?.info?.()?.on));
    if ((await gunLook(s)).there) await s.step('A rider is called, and a gun comes out: the button on the screen no longer names X, and X leaves the rider alone', async () => {
      await s.quiet('fare-ended-unpaid', 30); // (the robot sends off the rider of the step before)
      await dropFare(s, INPUTS.pad);
      if ((await look(s)).menuOpen) await INPUTS.pad.close(s);
      await still();
      for (const along of [1400, 700, 2000]) { if (!await robotsOut()) break; await place(s, along); await s.eval(() => window.__pt.straight.end()); await still(); await s.pass(1.5); }
      const button = async () => {
        await s.pass(.6);
        return s.eval(() => { const b = document.getElementById('hail'); return { says: b && !b.hidden && b.getClientRects().length ? b.textContent.trim() : null, robots: Boolean(window.__waterfront.guns?.info?.()?.on) }; });
      };
      await s.tap(HAND.fare, 8);
      if (!await wait(s, look, (v) => v.fare === 'pickup', 3)) throw new StepFailed(`X called no rider: the fare is "${(await look(s)).fare}"`, { robots: await robotsOut() });
      const before = await button();
      await s.tap(HAND.gun, 8); const armed = await button(), gun = (await gunLook(s)).gun;
      await s.tap(HAND.fare, 8); await s.pass(.6);
      const fare = (await look(s)).fare;
      await s.tap(HAND.gunAway, 8); const after = await button(), detail = { before, armed, after, gun, fare }, named = (b) => / · X$/.test(b.says ?? '');
      await dropFare(s, INPUTS.pad);
      if ((await look(s)).menuOpen) await INPUTS.pad.close(s);
      if (!gun || fare !== 'pickup') throw new StepFailed(`With the gun "${gun}" out X left the fare at "${fare}"`, detail);
      if (!named(before) || !armed.says || / · /.test(armed.says) || (after.robots ? named(after) : after.says !== before.says)) {
        throw new StepFailed(`The button said "${before.says}", with a gun out "${armed.says}", and then "${after.says}"${after.robots ? ' with robots about' : ''}`, detail);
      }
      return detail;
    });

    // (the gas and the trigger are one button: who gets out with the gas still down has not pulled a trigger)
    if ((await gunLook(s)).there) await s.step('Out of the moving car with a gun out and the gas held: no shot before the button was let go once', async () => {
      // (the robots of the step before may have knocked him down while the rider got out: no gun comes out for 6 s after that, by the game's own
      // rule, seen on 2026-12-30. So they are left behind first, and the gun may rest)
      await place(s, 250); await s.eval(() => window.__pt.straight.end());
      if (!await wait(s, gunLook, (v) => v.beaten === null && v.rest === 0, 15)) throw new StepFailed('No gun can come out, 15 s after the robots were left behind', await gunLook(s));
      await place(s, 250, 20 / MPH); await s.eval(() => window.__pt.straight.end());
      await s.tap(HAND.gun, 8); await s.pass(.5);
      const before = await gunLook(s), gas = { kind: 'pad', axes: [0, 0, 0, 0], buttons: { [HAND.gas]: 1 } };
      await s.goal(gas); await s.pass(.3);
      await s.tap(HAND.door, 8); await s.until('the player on foot', (v) => v.onFoot, { sim: 6 });
      await s.pass(3);
      const held = await gunLook(s);
      await s.goal({ kind: 'idle' }); await s.pass(1); await s.goal(gas); await s.pass(1);
      const again = await gunLook(s), detail = { gun: before.gun, held: held.shots - before.shots, again: again.shots - held.shots };
      await s.goal({ kind: 'idle' }); await s.tap(HAND.gunAway, 8); await s.pass(1.5);
      // (the empty car has rolled on, up to 155 m on a slow machine: too far for the door. Up on the D-pad, without a gun, puts the player
      // back at the wheel. Robots that came for the gun may just have knocked him down: a press counts when he stands again)
      const back = (v) => !v.onFoot && v.mode === 'driver';
      for (let n = 0; n < 5 && !back(await s.view()); n++) { await s.quiet('moved', 8); await s.tap(HAND.route, 8); await s.pass(4); }
      await s.until('the player back in the car', back, { sim: 5 });
      if (!before.gun) throw new StepFailed('Right on the D-pad pulled no gun in the car', detail);
      if (detail.held) throw new StepFailed(`${detail.held} shots by themselves in 3 s, with the gas held from the car on`, detail);
      if (!detail.again) throw new StepFailed('The trigger, let go once and pulled again, fires nothing', detail);
      return detail;
    });

    // (an activity comes with a card, or with one line in the street that X takes: playground/pad.mjs)
    await s.step('An activity in the street: A boosts while the player is on the gas, and from a car at rest A starts its card, or X takes its line', async () => {
      await jumpThere(s, 'jump-taylor');
      if (!await wait(s, activity, (p) => p === 'intro', 6)) throw new StepFailed('Nothing came up at the start of the activity', { phase: await activity(s) });
      const a = await raceLook(s);
      await s.goal({ kind: 'pad', buttons: { [HAND.gas]: 1 } }); await s.pass(.1);
      await s.tap(HAND.boost, 8); await s.pass(.4);
      const b = await raceLook(s), phase = await activity(s);
      if (!['intro', 'free'].includes(phase)) throw new StepFailed(`A boost on the gas started the activity ("${phase}")`, { boosts: b.bursts - a.bursts });
      if (b.bursts !== a.bursts + 1) throw new StepFailed(`A on the gas gave ${b.bursts - a.bursts} boosts with a card on the screen`, { a, b, phase });
      await still();
      await jumpThere(s, 'jump-green');
      if (!await wait(s, activity, (p) => p === 'intro', 6)) throw new StepFailed('Nothing came up at the start of the second activity', { phase: await activity(s) });
      // (while somebody talks the line waits unseen. X is its own then, too: it calls no rider away from a marker that the player stands at)
      await talk(s, true); await s.pass(.4);
      const hiddenLine = !await offerLine(s);
      await s.tap(HAND.fare, 8); await s.pass(1.2);
      const early = { fare: (await s.view()).fare?.phase ?? null, phase: await activity(s) };
      await talk(s, false); await s.pass(.4);
      if (!hiddenLine) throw new StepFailed('Somebody talks, and the line of the activity stands on the screen');
      if (early.fare === 'pickup' || early.phase !== 'intro') throw new StepFailed(`X at a marker whose line waited for a voice: the fare is "${early.fare}", the activity "${early.phase}"`, early);
      if (await offerLine(s)) {
        for (const [name, button] of [['A', HAND.choose], ['B', HAND.close]]) {
          await s.tap(button, 8); await s.pass(.5);
          const now = await activity(s), v = await s.view();
          if (now !== 'intro' || v.onFoot) throw new StepFailed(`${name} answered to the line of an activity`, { phase: now, onFoot: Boolean(v.onFoot) });
        }
        await s.tap(HAND.fare, 8);
        const taken = await wait(s, activity, (p) => ['count', 'run'].includes(p), 3), fare = (await s.view()).fare?.phase ?? null;
        // (let go first: the tap lasts for some reads of the pad, and a hold that begins before it is over is no new press. A slow machine is still in the tap here)
        await s.pass(.5);
        await s.goal({ kind: 'pad', buttons: { [HAND.fare]: 1 } }); await s.pass(1.2); await s.goal({ kind: 'idle' });
        const over = await wait(s, activity, (p) => p === 'free' || p === 'intro', 4);
        if (!taken) throw new StepFailed('X did not take the line of the activity', { phase: await activity(s) });
        if (fare === 'pickup') throw new StepFailed('The X that took the activity also called a rider', { fare });
        if (!over) throw new StepFailed('X held down did not end the activity', { phase: await activity(s) });
        return { onTheGas: 'boost', atRest: 'X takes the line, A and B leave it alone', endedBy: 'X held down' };
      }
      const c = await raceLook(s); await count(s);
      await s.tap(HAND.choose, 8);
      const on = await wait(s, activity, (p) => ['count', 'run'].includes(p), 3), d = await raceLook(s), seen = await count(s);
      await s.key('x'); // (Stop)
      await wait(s, activity, (p) => p === 'result', 5);
      await s.tap(HAND.close, 8);
      const closed = await wait(s, activity, (p) => p === 'free', 4);
      if (!on) throw new StepFailed('A did not start the activity from a car at rest', { phase: await activity(s) });
      if (d.bursts !== c.bursts || seen.horn) throw new StepFailed(`The press that started the activity also gave ${d.bursts - c.bursts} boosts${seen.horn ? ' and a honk' : ''}`, { c, d });
      if (!closed || (await s.view()).onFoot) throw new StepFailed(closed ? 'B on the result also opened the door' : 'B did not close the result', { phase: await activity(s) });
      return { onTheGas: 'boost', atRest: 'start', closedBy: 'B' };
    });

    const raced = await s.step('The list of races: B closes it, A starts the marked race', async () => {
      await dropFare(s, INPUTS.pad);
      if ((await look(s)).menuOpen) await INPUTS.pad.close(s);
      await s.tap(HAND.race, 12); await s.pass(.6);
      if (!(await raceLook(s)).list) throw new StepFailed('View did not open the list of races');
      await count(s);
      await s.tap(HAND.close, 8); await s.pass(.8);
      const shut = await raceLook(s);
      if (shut.list || shut.phase !== 'idle') throw new StepFailed(`B left the list ${shut.list ? 'open' : 'closed'} and the race at "${shut.phase}"`, shut);
      await s.tap(HAND.race, 12); await s.pass(.6);
      const want = (await raceLook(s)).list.findIndex((id) => id !== 'opening');
      for (let n = 0; n < 12 && (await raceLook(s)).chosen !== want; n++) { await s.tap(HAND.gunAway, 8); await s.pass(.4); }
      const list = (await raceLook(s)).list;
      await s.quiet('moved', 30); // (the game puts the car on the grid)
      await s.tap(HAND.choose, 8);
      const v = await s.until('the race grid', (v) => ['grid', 'countdown'].includes(v.race.phase), { sim: 15 }), seen = await count(s);
      if (seen.foot || seen.horn) throw new StepFailed(`On the way through the list the player was on foot in ${seen.foot} looks and honked in ${seen.horn}`, seen);
      return { course: list[want], phase: v.race.phase };
    });

    if (raced.ok) {
      const go = await s.step('The race starts, and the car runs', async () => {
        await s.eval(() => window.__pt.plain(true));
        await s.goal({ kind: 'race', launch: true });
        await s.until('the green light', (v) => v.race.phase === 'racing', { sim: 60 });
        const v = await s.until('the car at speed', (v) => v.car.speed > 18, { sim: 30 });
        return { mph: Math.round(v.car.speed * MPH) };
      });
      if (go.ok) {
        await s.step('Y in a race at speed: a rocket goes, and the door stays shut', async () => {
          const a = await wait(s, raceLook, (v) => v.armed && v.rounds >= 1 && v.speed > 12, 30);
          if (!a) throw new StepFailed('The car has no rocket in this race', { v: await raceLook(s) });
          await count(s); await s.tap(HAND.rocket, 12);
          const b = await wait(s, raceLook, (v) => v.rounds < a.rounds, 1.5); await s.pass(1);
          const seen = await count(s), now = await raceLook(s);
          if (seen.foot || now.phase !== 'racing') throw new StepFailed(`Y at ${Math.round(a.speed * MPH)} mph got the player out of the car in a race`, { a, now });
          if (!b) throw new StepFailed('Y fired no rocket', { a, now });
          return { rounds: [a.rounds, b.rounds], mph: Math.round(a.speed * MPH) };
        });
        await s.step('A in a race: five presses, five boosts, no horn', () => five(90));
      }
      await s.step('Out of the race', async () => {
        await s.eval(() => window.__pt.plain(false));
        await s.goal({ kind: 'idle' });
        if (!(await look(s)).menuOpen) await INPUTS.pad.open(s);
        await s.quiet('moved', 40); // (the game puts the car back into the street)
        await s.click('#restart');
        if ((await look(s)).menuOpen) await INPUTS.pad.close(s);
        const v = await wait(s, raceLook, (v) => v.phase === 'idle', 60);
        if (!v) throw new StepFailed('The race did not end', await raceLook(s));
        return { phase: v.phase };
      });
    }

    // (last: where the car rolls to without its driver is not this robot's business)
    await s.step('Y at 30 mph: out of the moving car', async () => {
      await place(s, 300, 30 / MPH); await hold(s, { keep: 30 / MPH }); await s.pass(1);
      const v = await s.view();
      await s.tap(HAND.door, 8);
      const out = await s.until('the player on foot', (v) => v.onFoot, { sim: 6 });
      await end();
      return { mph: Math.round(v.car.speed * MPH), seconds: round(out.t - v.t) };
    });
  },
};
