// LC_ALL=C node --test waterfront/multiplayer/in-a-race.spec-node.mjs
// What the player's own screen does in a race with the other drivers of the room (issue 488, test 26). Since two drivers who meet are put
// into one by themselves (near-race.mjs), somebody is in such a race who asked for none: the pause menu has to show the way out. The
// lines are main.js's own, run with a small game round them.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { barNames } from '../control-hints/bar.mjs';
import { padY } from '../pad-buttons.mjs';

const source = (file) => readFileSync(new URL(file, import.meta.url), 'utf8'), main = source('../main.js');
/** The lines of main.js (or of `text`) from the words `from` up to the words `to`. */
function lines(from, to, text = main) {
  const a = text.indexOf(from), b = text.indexOf(to, a);
  assert.ok(a > 0 && b > a, `${from} ... ${to}`);
  return text.slice(a, b);
}
/** One value that main.js hands to a part of the game: what stands between the words `from` and `to`. */
const value = (from, to) => lines(from, to).slice(from.length);

/** main.js's own rule: does a race have the car? */
const holds = () => lines('function raceHolds() {', '\n');

/** A game in a race with other drivers (`online`), or in none. */
function game({ online = true, daily = false } = {}) {
  const button = {}, did = [], here = { online };
  const scope = {
    race: { locked: () => false, racing: () => false, stop: () => did.push('stop'), refuse: () => did.push('refused'), canLeave: () => false, leaveLabel: () => 'Leave race' },
    multiplayer: { racing: () => here.online, quitRace: () => { here.online = false; did.push('quit'); } },
    $: () => button, menu: (open) => did.push(open ? 'menu' : 'back to the road'), askForRider: () => did.push('rider'),
    dailyOn: () => daily, lettingRiderOut: () => false, letRiderOut: () => false, fareTarget: () => null, fare: null, walking: {}, riding: null, car: {}, lastHud: 0,
    mode: 'driver', canRequestRider: () => true, outing: null, missions: () => null, gunplay: null, document: { body: { classList: { contains: () => false } } },
    simTick: 999, bookedAt: 0, nearbyHail: null, promenade: null, riderKeyDown: true, holdToStop: (stop, on, { words }) => { did.push(words); Object.assign(here, { stop, on }); },
    doorBusy: () => false, rideLoading: false, jumpOut: () => false, toggleWalking: () => did.push('out by the door'), wrecks: { busy: () => false, wrecked: () => false }, putBack: () => false, empty: null, staged: null,
    doorWalk: null, actPrompt: { label: 'Get out', action: 'door' },
  };
  return { button, did, here, run: (code) => new Function('scope', `with (scope) { ${holds()} ${code} }`)(scope) };
}
const paint = lines("$('fare').disabled =", '// (never over the road of a race');
const press = lines('function toggleFare() {', "document.querySelector('.itinerary')") + '; toggleFare();';

test('the pause menu leaves a race with other drivers by the button that leaves every race', () => {
  const g = game();
  g.run(paint);
  assert.deepEqual([g.button.textContent, g.button.disabled], ['Leave race', false]);
  g.run(press);
  assert.deepEqual(g.did, ['quit', 'back to the road'], 'one press: out of the race, and the menu closes');
  // (and then it is the button for a rider again)
  g.run(paint);
  assert.equal(g.button.textContent, 'Start a fare');
  g.run(press);
  assert.equal(g.did.at(-1), 'rider');
});

test('"Start over" does not leave the player in a race that is somewhere else', () => {
  const g = game();
  g.run(value("$('restart').onclick = () => {", 'knocks.reset();'));
  assert.deepEqual(g.did, ['quit', 'stop']);
});

test('the key E, held, leaves it, and one press says so; the controller\'s X calls no rider there', () => {
  const press = lines('function holdToLeaveRace() {', 'function toggleFare() {'), g = game();
  g.run(press + '; requestRider(true);');
  assert.deepEqual(g.did, ['Hold E to leave the race']);
  assert.equal(g.here.on(), true);
  g.here.stop();
  assert.ok(g.did.includes('quit') && !g.here.on(), 'held down, it is out of the race');
  const x = game();
  x.run(press + '; requestRider();');
  assert.deepEqual(x.did, []);
  const free = game({ online: false });
  free.run(press + '; requestRider();');
  assert.deepEqual(free.did, ['rider'], 'outside a race X calls one, as before');
});

test('nobody gets out of the car in it, also not while it stands on the grid: the door key and Y say how to leave', () => {
  const key = lines('function useKey() {', '/** A slow traffic car') + '; useKey();', g = game(), free = game({ online: false });
  g.run(key); free.run(key);
  assert.deepEqual([g.did, free.did], [['refused'], ['out by the door']]);
  const locked = (online) => Boolean(game({ online }).run('return ' + value('const yDoes = padY({ onFoot: Boolean(walking.player), locked: ', ', rockets: ') + ';'));
  assert.deepEqual([padY({ locked: locked(true) }), padY({ locked: locked(false) })], ['locked', 'door']);
  // (the words stand where every race has them, and nothing else of the game's own race does)
  const says = (state, refused, pad) => new Function('scope', `with (scope) { ${lines('function notice(', "\n  const clockOut", source('../race/index.js'))}; return notice(false, true); }`)(
    { state, refused, autoGas: false, pause: null, countInDigit: () => false, startHint: { device: () => (pad ? 'pad' : 'keys') }, wasLeft: () => false });
  assert.equal(says({ phase: 'idle', tick: 5 }, 9), 'Hold E to leave the race');
  assert.equal(says({ phase: 'idle', tick: 5 }, 9, true), 'To leave the race: Menu, Leave race');
  assert.equal(says({ phase: 'result', tick: 9 }, 9), null, 'no "Honk for a rematch" of an older race');
  assert.equal(value('const raceNote = ', ';'), 'walking.player ? null : race.notice(touchDriving, Boolean(multiplayer?.racing()))');
  const words = (online) => game({ online }).run(value('if (riding?.tram && performance.now() < tramRefused)', 'const navigating').replace(/^[^\n]*\n/, '') + '; return actPrompt.label;');
  assert.deepEqual([words(true), words(false)], ['', 'Get out'], 'nor do the words stand over the car');
});

test('the row of controls names no door in it: nobody leaves a race that way', () => {
  const race = (online) => Boolean(game({ online }).run('return ' + value('onFoot: Boolean(walking.player), race: ', ', canLeave: ') + ';'));
  assert.deepEqual([race(true), race(false)], [true, false]);
  const names = (online) => barNames({ show: true, race: race(online), canLeave: false });
  assert.deepEqual([names(false).includes('door'), names(true).includes('door')], [true, false]);
});

test("the small map's button for a rider steps back in it: a call would find nobody", () => {
  const can = (online) => game({ online }).run('return ' + value('const canHail = ', ';') + ';');
  assert.deepEqual([can(true), can(false)], [false, true]);
});

test("the room starts no race by itself in today's shift", () => {
  const engaged = (daily) => Boolean(game({ daily }).run('return (' + value('engaged: ', ', cityReady: ') + ')();'));
  assert.deepEqual([engaged(true), engaged(false)], [true, false]);
});
