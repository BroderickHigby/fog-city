// node --test waterfront/menu-layers/menu-layers.spec-node.mjs
// The pause menu in layers, the quit step and the settings kept online (issue 724).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TAB_IDS, tabFor, stepTab, keyLabel, quitLabel, quitPlan, savedLine, padAction, driveFront, DRIVE_MAX, nameLabel, resumeLabel } from './model.mjs';
import { SYNC_KEYS, STAMP_KEY, MAX_CHARS, SAVE_AFTER_MS, snapshot, reconcile, createSettingsSync } from './sync.mjs';

const memory = (init = {}) => { const m = new Map(Object.entries(init)); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m }; };

test('four tabs, Drive first', () => {
  assert.deepEqual(TAB_IDS, ['drive', 'radio', 'trainer', 'settings']);
});

test('every part of today\'s menu has one tab; an unknown part goes to Settings', () => {
  const parts = {
    drive: [{ labelledBy: 'opt-drive' }, { labelledBy: 'opt-explore' }, { classes: ['opt-group', 'mc-fold', 'mc-pause-more'] }],
    radio: [{ labelledBy: 'opt-radio' }],
    trainer: [{ id: 'trainer-menu', labelledBy: 'opt-trainer' }],
    settings: [{ labelledBy: 'opt-settings' }, { labelledBy: 'opt-controls', classes: ['opt-group', 'opt-controls'] }, { classes: ['opt-group', 'mc-fold', 'mc-pause-keys'] },
      { classes: ['opt-group', 'opt-sources'] }, { id: 'multiplayer-panel' }, { classes: ['opt-group', 'mc-time'] }, {}],
  };
  for (const [tab, list] of Object.entries(parts)) for (const p of list) assert.equal(tabFor(p), tab, JSON.stringify(p));
});

test('LB and RB step round the tabs, also when one is hidden', () => {
  assert.equal(stepTab('drive', 1), 'radio');
  assert.equal(stepTab('drive', -1), 'settings');
  assert.equal(stepTab('settings', 1), 'drive');
  assert.equal(stepTab('radio', 1, ['drive', 'radio', 'settings']), 'settings');
  assert.equal(stepTab('trainer', 1, ['drive', 'radio', 'settings']), 'radio'); // (from a tab no longer shown: from the first)
});

test('key names: the key at a keyboard, the controller\'s button with a controller, nothing on touch', () => {
  assert.equal(keyLabel('F', 'keys'), 'F');
  assert.equal(keyLabel('F', 'pad'), 'Y'); // ("you said F to get out, but it should be Y")
  assert.equal(keyLabel('E', 'pad'), 'X');
  assert.equal(keyLabel('T', 'pad'), 'View');
  assert.equal(keyLabel('B', 'pad'), ''); // (the radio has no button of its own: no key named)
  assert.equal(keyLabel('0', 'pad'), '');
  assert.equal(keyLabel('F', 'touch'), '');
  assert.equal(quitLabel('pad'), 'Quit · X');
  assert.equal(quitLabel('keys'), 'Quit · Q');
  assert.equal(quitLabel('touch'), 'Quit');
});

test('the quit step says where a trainer ride goes', () => {
  const plain = quitPlan(null, 'pad');
  assert.equal(plain.go, 'Quit · A');
  assert.equal(plain.stay, 'Keep driving · B');
  assert.match(plain.line, /start screen/);
  const strava = quitPlan({ recording: true, connected: true, athlete: 'Ride Rider' }, 'pad');
  assert.equal(strava.go, 'Save ride and quit · A');
  assert.match(strava.line, /Strava \(Ride Rider\)/);
  const kept = quitPlan({ recording: true, connected: false }, 'keys');
  assert.equal(kept.go, 'Save ride and quit');
  assert.match(kept.line, /kept on this computer/);
  assert.equal(kept.stay, 'Keep driving · Esc');
  // (a touch screen names no key)
  assert.deepEqual([quitPlan(null, 'touch').go, quitPlan(null, 'touch').stay], ['Quit', 'Keep driving']);
  // (a trainer that rides no ride now: the plain step)
  assert.equal(quitPlan({ recording: false, connected: true }, 'pad').title, 'Quit this drive?');
});

test('the line after saving', () => {
  assert.match(savedLine({ connected: true, sent: 1 }), /^Saved to Strava/);
  assert.match(savedLine({ connected: true, sent: 0, waiting: 1 }), /did not answer/);
  assert.match(savedLine({ connected: false, ride: {} }), /Connect your Strava on the start screen/);
  assert.equal(savedLine(null), 'Going back to the start screen…');
});

test('controller presses in the menu', () => {
  assert.deepEqual(padAction({ rb: true }, { confirming: false }), { step: 1 });
  assert.deepEqual(padAction({ lb: true }, { confirming: false }), { step: -1 });
  assert.deepEqual(padAction({ x: true }, { confirming: false }), { quit: 'open' }); // ("I'm pressing X. But the game doesn't end.")
  assert.deepEqual(padAction({ b: true }, { confirming: true }), { quit: 'stay' });
  assert.equal(padAction({ a: true }, { confirming: true }), null); // (A presses the focused button)
  assert.equal(padAction({ b: true }, { confirming: false }), null); // (B closes the menu, as before)
  assert.equal(padAction({ rb: true }, { confirming: true }), null);
});

test('settings: only the listed keys go up, within the size the board keeps', () => {
  const s = memory({ 'fog-city-name.v1': '{"name":"Breezy Hawk 35"}', 'fogcity.quality': 'high', 'fog-city-waterfront.wallet.v2': '{"cents":999}' });
  assert.deepEqual(snapshot(s), { v: 1, keys: { 'fog-city-name.v1': '{"name":"Breezy Hawk 35"}', 'fogcity.quality': 'high' } });
  s.setItem('fogcity.trainer.v1', 'x'.repeat(MAX_CHARS));
  assert.ok(!('fogcity.trainer.v1' in snapshot(s).keys));
  assert.ok(JSON.stringify(snapshot(s)).length < 3800);
  assert.ok(SYNC_KEYS.includes('fog-city-name.v1'));
});

test('reconcile: a new browser takes the board\'s; a newer board copy wins; an older one is replaced', () => {
  const board = { settings: { v: 1, keys: { 'fog-city-name.v1': 'A', 'fogcity.quality': 'high', 'evil.key': 'x' } }, at: 2000 };
  assert.deepEqual(reconcile({ v: 1, keys: {} }, 0, board), { take: { 'fog-city-name.v1': 'A', 'fogcity.quality': 'high' }, send: false });
  assert.deepEqual(reconcile({ v: 1, keys: { 'fog-city-name.v1': 'B', 'fogcity.quality': 'high' } }, 1000, board), { take: { 'fog-city-name.v1': 'A' }, send: false });
  assert.deepEqual(reconcile({ v: 1, keys: { 'fog-city-name.v1': 'B', 'fogcity.quality': 'high' } }, 3000, board), { take: {}, send: true });
  assert.deepEqual(reconcile({ v: 1, keys: { 'fog-city-name.v1': 'B' } }, 0, null), { take: {}, send: true });
  assert.deepEqual(reconcile({ v: 1, keys: {} }, 0, { settings: null, at: null }), { take: {}, send: false });
});

function fakeBoard({ joined = true, remote = { settings: null, at: null } } = {}) {
  const saves = [];
  return { saves, joined, remote,
    async settings() { return { ok: true, data: this.remote }; },
    async saveSettings(body) { saves.push(body); this.remote = { settings: body, at: 5000 + saves.length }; return { ok: true, data: { saved: true, at: this.remote.at } }; } };
}

test('sync: a new browser takes the board\'s name; a change goes up once, after a pause', async () => {
  const storage = memory();
  const board = fakeBoard({ remote: { settings: { v: 1, keys: { 'fog-city-name.v1': '{"name":"Breezy Hawk 35","asked":true}' } }, at: 4000 } });
  let t = 0;
  const taken = [];
  const sync = createSettingsSync({ client: board, storage, now: () => t, onTaken: (k) => taken.push(...k) });
  const r = await sync.start();
  assert.deepEqual(r.took, ['fog-city-name.v1']);
  assert.equal(storage.getItem('fog-city-name.v1'), '{"name":"Breezy Hawk 35","asked":true}');
  assert.equal(storage.getItem(STAMP_KEY), '4000');
  assert.deepEqual(taken, ['fog-city-name.v1']);
  assert.equal(await sync.poll(), null); // (nothing changed)
  storage.setItem('fogcity.quality', 'medium');
  assert.equal(await sync.poll(), null); // (waits for the pause)
  t += SAVE_AFTER_MS + 1;
  await sync.poll();
  assert.equal(board.saves.length, 1);
  assert.equal(board.saves[0].keys['fogcity.quality'], 'medium');
  t += SAVE_AFTER_MS * 3;
  assert.equal(await sync.poll(), null);
  assert.equal(board.saves.length, 1);
});

test('sync: a device with no player on the board sends nothing and makes no player', async () => {
  const storage = memory({ 'fogcity.quality': 'high' });
  const board = fakeBoard({ joined: false });
  const sync = createSettingsSync({ client: board, storage, now: () => 1e9 });
  assert.deepEqual(await sync.start(), { none: true });
  storage.setItem('fogcity.quality', 'low');
  assert.equal(await sync.poll(), null);
  assert.equal(await sync.poll(), null);
  assert.equal(board.saves.length, 0);
  assert.deepEqual(await createSettingsSync({ client: null, storage }).start(), { none: true });
});

// The Drive tab's front (UI review 2026-12-29): the buttons of today's menu, as the game shows them.
const today = (racing) => [
  ['menu-story'], ['menu-race'], ['where-to'], ['fare'], ['sticky-race', !racing], ['race-dax'], ['progress-garage'], ['career-menu'], ['walk', true, racing],
].map(([id, shown = true, disabled = false]) => ({ id, shown, disabled }));

test('driving free, the Drive tab shows five things to do now, the rest under More', () => {
  const r = driveFront(today(false), { racing: false });
  assert.deepEqual(r.front, ['menu-race', 'menu-story', 'where-to', 'progress-garage', 'fare']);
  assert.ok(r.front.length <= DRIVE_MAX);
  assert.deepEqual(r.more, ['sticky-race', 'race-dax', 'career-menu', 'walk']);
  assert.deepEqual(r.off, []);
});

test('in a race, the Drive tab shows Leave race and Directions; nothing greyed out is shown', () => {
  const r = driveFront(today(true), { racing: true });
  assert.deepEqual(r.front, ['fare', 'where-to']);
  assert.ok(!r.more.includes('walk') && !r.front.includes('walk'), 'a disabled Get out is not shown');
  assert.deepEqual(r.off, ['walk']);
  assert.ok(!r.more.includes('sticky-race'), 'a hidden button stays hidden');
});

test('a button this plan does not know goes under More, never lost', () => {
  const r = driveFront([...today(false), { id: 'later-mode', shown: true, disabled: false }]);
  assert.ok(r.more.includes('later-mode'));
});

test('the header names the driver plainly, and Resume names its key', () => {
  assert.equal(nameLabel('  Bright Parrot 40 '), 'Bright Parrot 40');
  assert.equal(nameLabel(''), 'Driver');
  assert.equal(nameLabel(null), 'Driver');
  assert.equal(resumeLabel('pad'), 'Resume · B');
  assert.equal(resumeLabel('keys'), 'Resume · Esc');
  assert.equal(resumeLabel('touch'), 'Resume');
});

test('Resume, Quit and the quit step name the buttons of the shared list (controls/bindings.mjs)', async () => {
  const { row } = await import('../controls/bindings.mjs');
  const { withButton } = await import('./model.mjs');
  assert.equal(resumeLabel('pad'), `Resume · ${row('menu-close').pad}`);
  assert.equal(resumeLabel('keys'), `Resume · ${row('menu-close').keys}`);
  assert.equal(quitLabel('pad'), `Quit · ${row('menu-quit').pad}`);
  assert.equal(quitLabel('keys'), `Quit · ${row('menu-quit').keys}`);
  const plan = quitPlan(null, 'pad');
  assert.equal(plan.go, `Quit · ${row('menu-choose').pad}`);
  assert.equal(plan.stay, `Keep driving · ${row('menu-close').pad}`);
  assert.equal(withButton('Resume', 'no-such-row', 'pad'), 'Resume');
});

test('a setting that is on or off is a switch named without its state', async () => {
  const { switchLabel, onOffPicker } = await import('./model.mjs');
  assert.equal(switchLabel('Sound on'), 'Sound');
  assert.equal(switchLabel('Captions off'), 'Captions');
  assert.equal(switchLabel('  Aim help   on '), 'Aim help');
  assert.equal(switchLabel('Host voice on'), 'Host voice');
  assert.equal(switchLabel('Bay FM off'), 'Bay FM');
  assert.equal(switchLabel('Bay FM on · B'), 'Bay FM');
  assert.equal(switchLabel('Sound off\u00a0· 0'), 'Sound');
  assert.equal(switchLabel('Morning'), 'Morning');
  assert.equal(switchLabel('On'), 'On'); // (nothing left: the text stays)
  assert.deepEqual(onOffPicker([['on', 'On'], ['off', 'Off']]), { on: 'on', off: 'off' });
  assert.equal(onOffPicker([['auto', 'Auto'], ['low', 'Low']]), null);
  assert.equal(onOffPicker([['on', 'On'], ['off', 'Off'], ['x', 'Maybe']]), null);
});

test('labelParts: a menu label splits into its words and the button drawn beside them', async () => {
  const { labelParts } = await import('./model.mjs');
  const { row } = await import('../controls/bindings.mjs');
  assert.deepEqual(labelParts('Quit · X'), ['Quit', 'X']);
  assert.deepEqual(labelParts('Keep driving · B'), ['Keep driving', 'B']);
  assert.deepEqual(labelParts('Resume'), ['Resume', '']);
  assert.deepEqual(labelParts(quitLabel('pad')), ['Quit', row('menu-quit').pad]);
});
