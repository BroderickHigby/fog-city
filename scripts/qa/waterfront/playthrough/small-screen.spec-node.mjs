// The robots that read what stands where on the screen (scenarios/small-screen.mjs): when two boxes lie on each other, and which pairs count.
import test from 'node:test';
import assert from 'node:assert/strict';
import { lies, meets, menuFault, nameFault, rideFault, rocketNames } from './scenarios/small-screen.mjs';

test('two boxes meet when they share more than a pixel; side by side they do not', () => {
  assert.equal(meets([0, 0, 100, 50], [90, 40, 200, 90]), true);
  assert.equal(meets([0, 0, 100, 50], [100, 0, 200, 50]), false);
  assert.equal(meets([0, 0, 100, 50], [99, 0, 200, 50]), false);
  assert.equal(meets([0, 0, 100, 50], [0, 50, 100, 90]), false);
  assert.equal(meets([0, 0, 100, 50], [20, 10, 30, 20]), true);
});

test('the rocket has one button on the whole screen: the tip, the row of controls and the rocket box name the same one', () => {
  assert.equal(rocketNames({ tip: 'X', row: 'X', box: null }), '');
  assert.equal(rocketNames({ tip: 'X', row: 'X', box: 'X' }), '');
  assert.match(rocketNames({ tip: 'X', row: 'Y', box: null }), /2 names: tip X, row Y/);
  assert.match(rocketNames({ tip: 'X', row: 'X', box: 'Y' }), /box Y/);
  assert.match(rocketNames({ tip: null, row: 'X', box: null }), /tip/);
  assert.match(rocketNames({ tip: 'X', row: null, box: null }), /row of controls/);
  assert.match(rocketNames({ tip: 'Y', row: 'Y', box: null }), /Y is the door/); // (so it was until pull request 924)
});

test('only what lies on the named boxes counts, in either order', () => {
  // (the bottom of the screen as the robot found it on December 30: the chase\'s box on the row of controls)
  const bad = [{ name: '#control-bar', box: [400, 676, 880, 704] }, { name: '#race-chase', box: [440, 630, 840, 700] }, { name: '#map', box: [24, 500, 214, 640] }, { name: '#navcard', box: [24, 600, 214, 700] }];
  assert.deepEqual(lies(bad, ['#race-chase', '#control-bar']), ['#control-bar on #race-chase']);
  assert.deepEqual(lies(bad, ['#race-chase']), ['#control-bar on #race-chase']);
  assert.deepEqual(lies(bad, ['#map']), ['#map on #navcard']);
  assert.deepEqual(lies([bad[0], { ...bad[1], box: [440, 560, 840, 644] }], ['#race-chase', '#control-bar']), []);
});

test('the end of a ride: money under the pay or its stars is a fault, and so is a cash that does not take it', () => {
  // (as measured on December 30 in a window of 1280 x 720: the pay, and the $100 of a new rank that took off behind it)
  const pay = { name: '#lively-tip', text: '+$29.46No bumps · Tip $10', box: [508, 245, 772, 340] }, rank = { name: 'money', text: '+$100', box: [600, 300, 680, 326] };
  const rows = [{ pay: [], money: [], cash: 1 }, { pay: [pay], money: [], cash: 1 }, { pay: [pay], money: [], cash: 1.3 }];
  assert.equal(rideFault(rows), null);
  assert.match(rideFault([...rows, { pay: [pay], money: [rank], cash: 1 }]), /lies under the pay of the ride in 1 of 4 frames: \+\$100/);
  assert.equal(rideFault([...rows, { pay: [pay], money: [{ ...rank, box: [100, 40, 160, 60] }], cash: 1 }]), null, 'money that flies beside it');
  assert.match(rideFault(rows.slice(0, 2)), /did not take the money/);
  assert.match(rideFault(rows.slice(0, 1)), /did not come/);
});

test('the Menu of a phone: buttons for a thumb, and More opens where it can be seen, also the second time', () => {
  // (as the robot found a phone held sideways on December 31: rows of 34 px, and of what More opened only its minus sign)
  const row = (name, inSight) => ({ name, inSight }), first = { open: false, small: [], rows: [] }, more = { open: true, small: [], rows: [row('Controls', true), row('Races', true), row('Sound', false)] };
  assert.equal(menuFault({ first, more, again: first }), null);
  assert.equal(menuFault({ first, more, again: more }), null, 'still open, and in sight');
  assert.match(menuFault({ first: { ...first, small: ['Resume 34'] }, more, again: first }), /under 44 px: Resume 34/);
  assert.match(menuFault({ first, more: { ...more, rows: more.rows.map((r) => ({ ...r, inSight: false })) }, again: first }), /0 of the 3 rows/);
  assert.match(menuFault({ first, more: first, again: first }), /did not open/);
  assert.match(menuFault({ first, more, again: { ...more, rows: [row('Controls', false)] } }), /out of sight/);
});

test('the name of a district keeps clear of the small map, the clock and the edge', () => {
  // (boxes as measured on a phone of 390 x 844)
  const good = { text: 'North Beach', name: [137, 107, 370, 162], map: [12, 100, 129, 245], clock: null, wide: 390 };
  assert.equal(nameFault(good), null);
  assert.match(nameFault({ ...good, name: [60, 107, 330, 162] }), /on the small map/);
  assert.match(nameFault({ ...good, clock: [266, 100, 378, 146] }), /drop-off/);
  assert.match(nameFault({ ...good, name: [150, 107, 402, 162] }), /over the edge/);
});
