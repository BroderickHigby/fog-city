// The few rules the drive core mirrors because the web game keeps them inline (waterfront/main.js
// manualInput and tireHeight). When main.js changes one, this fails: update visionos/core/drive-core.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MANUAL } from '../core/drive-core.mjs';

const main = readFileSync(new URL('../../waterfront/main.js', import.meta.url), 'utf8');
const manual = main.slice(main.indexOf('function manualInput(pad)'), main.indexOf('function step()', main.indexOf('function manualInput(pad)')));

test('the controller mapping is still main.js manualInput', () => {
  assert.ok(manual.length > 200, 'main.js manualInput found');
  const dz = MANUAL.stickDeadZone;
  assert.ok(manual.includes(`Math.abs(axis) > ${dz} ? (Math.sign(axis) * (Math.abs(axis) - ${dz})) / ${1 - dz} : 0`), 'stick dead zone');
  assert.ok(manual.includes('throttle: pedalTarget ? keyPedal : (pad?.buttons[7]?.value ?? 0) - (pad?.buttons[6]?.value ?? 0)'), 'triggers: RT gas, LT brake and reverse');
  assert.ok(manual.includes("brake: foot(' ') ? 1 : (pad?.buttons[5]?.value ?? 0)"), 'RB hand brake');
  assert.ok(manual.includes('kickdown: foot(\'shift\') || !!pad?.buttons[11]?.pressed'), 'kickdown on the right stick click');
  assert.ok(/handbrake: touchDriving \? touch\.has\('drift'\) : foot\(' '\) \|\| \(pad\?\.buttons\[5\]\?\.value \?\? 0\) > \.5/.test(main), 'hand brake threshold');
});

test('the digital pedals and steering are still main.js manualInput', () => {
  assert.ok(manual.includes('keySteer = keyboardSteering(keySteer, keyTurn, car.speed, DT);'));
  assert.ok(manual.includes(`keyPedal+=Math.sign(pedalTarget-keyPedal)*Math.min(Math.abs(pedalTarget-keyPedal),DT*${MANUAL.pedalRate});`), 'pedal ramp');
  assert.ok(manual.includes('if(keyPedal*pedalTarget<0 || pedalTarget===0)keyPedal=0;'), 'pedal reset');
  assert.ok(manual.includes(`const easedSteer=keySteer*(${String(MANUAL.easeBase).replace(/^0/, '')}+${String(MANUAL.easeGain).replace(/^0/, '')}*Math.abs(keySteer));`), 'eased steering');
});

test('the tyre contact on the street is still main.js tireHeight', () => {
  assert.ok(main.includes('return shore === null ? curbs.contact(x, z) || streetcars.contact(x, z) || surface.height(x, z)'), 'kerb, then the surface');
  assert.ok(main.includes('roadFeel = surface.sample(car, suspension, curbs.contact);'));
  assert.ok(main.includes("const limits = carLimits(car, suspension, roadFeel.wheels, wetness, { manual: mode === 'driver' && !handlingDoor,"));
  assert.ok(main.includes('suspension = collisionJolt(suspension, before, advanced, contacts, DT);'));
});

// ---------- the opening race ----------
// The race's rules are imported from the game's pure modules. These are the few things the glue
// (visionos/core/race-session.mjs, visionos/tools/export-scene.mjs) mirrors because the game keeps
// them in files that need a browser or a command line: when one changes there, a test here fails.
const read = (path) => readFileSync(new URL('../../' + path, import.meta.url), 'utf8');

test('the race drivers the glue names are still the game\'s', async () => {
  const { NOVICE, TEST_DRIVER } = await import('../core/race-session.mjs');
  const novice = read('waterfront/sticky/novice-race.mjs');
  assert.ok(novice.includes(`export const NOVICE = Object.freeze({ cruise: ${NOVICE.cruise}, grip: .6, brake: ${NOVICE.brake}, react: .8 });`), 'sticky/novice-race.mjs NOVICE');
  assert.equal(NOVICE.grip, .6);
  const field = read('waterfront/race/field-race.mjs');
  assert.ok(field.includes(`raceAutopilot(route, car, pos, { lateral: ${TEST_DRIVER.lateral}, cruise: ${TEST_DRIVER.cruise}, drift: true, boost,`), 'race/field-race.mjs test driver');
  assert.ok(field.includes('{ throttle: 0, steer: 0, brake: .6, drift: false, boost: false }'), 'after the line the test driver brakes at .6');
});

test('the race around the car step is still main.js', () => {
  assert.ok(main.includes(': race.brakesHeld() || multiplayer?.held() ? {throttle:0,steer:manual.steer,brake:1,actions:0}'), 'the count holds the brakes');
  assert.ok(main.includes('tune: race.drive(tuneNow(), input, car, DT) });'), 'the race tune goes into the car step');
});

test('the race HUD\'s words are still waterfront/race/index.js', async () => {
  const { HUD_WORDS } = await import('../core/race-session.mjs');
  const index = read('waterfront/race/index.js');
  assert.ok(index.includes(`{ key: 'player', name: '${HUD_WORDS.you}', colour: '${HUD_WORDS.youColour}',`), 'the player\'s row');
  assert.ok(index.includes(`(settled.rewardCents ? '${HUD_WORDS.earned}' : '${HUD_WORDS.unfinished}')`), 'the banner at the line');
  assert.ok(index.includes(`: '${HUD_WORDS.leading}', behind ? '▼ ' + behind.name + ' ' + sec(behind, rows[me]) : ''].filter(Boolean).join(' · '));`), 'the gap line');
  assert.ok(index.includes(`[ahead ? '▲ ' + ahead.name + ' ' + sec(ahead, rows[me])`), 'the car ahead');
  assert.ok(index.includes("const sec = (a, b) => Math.abs((a.gapS ?? 0) - (b.gapS ?? 0)).toFixed(1) + '\\u00a0s';"), 'gaps in seconds');
  assert.ok(index.includes("setText('race-place', me >= 0 ? ordinal(me + 1) + ' of ' + rows.length : '—');"), 'the place');
  assert.ok(index.includes("setText('race-clock', raceClock(seconds) + ' · ' + (Math.max(0, finish - you.best) / 1000).toFixed(1) + ' km');"), 'the clock');
  assert.ok(index.includes("const gapS = i === 0 ? null : c.at !== null && lead.at !== null ? c.at - lead.at : Math.max(0, (lead.best - c.best) / v);"), 'a row\'s gap');
  assert.ok(index.includes(`const ticks = Math.round((${HUD_WORDS.caption[0]} + text.length * 0.045) * HZ);`), 'how long a caption stays');
  assert.equal(HUD_WORDS.caption[1], .045);
  assert.ok(index.includes(`t.type === 'gold' ? '${HUD_WORDS.gold}' : '${HUD_WORDS.cell}'`), 'a cell taken');
  assert.ok(index.includes(`if (state.tick - slipNoticeAt > ${HUD_WORDS.slipEvery} * HZ) { slipNoticeAt = state.tick; pay('slip', '${HUD_WORDS.slip}'); }`), 'the slipstream');
  assert.ok(index.includes(`pay('near', '${HUD_WORDS.near}');`), 'a near miss');
  assert.ok(index.includes(`pay('launch', '${HUD_WORDS.launch}');`) && index.includes(`pay('launch', '${HUD_WORDS.wheelspin}');`), 'the launch');
  assert.ok(index.includes(`if (e.fresh) pay('boost', '${HUD_WORDS.boost}');`), 'a burst');
  assert.ok(index.includes("pay('drift', 'Drift ' + e.level + ' · +' + e.kick.toFixed(1) + ' m/s', e.level);"), 'a drift');
  assert.equal(HUD_WORDS.drift(2, 1.25), 'Drift 2 · +1.3 m/s');
  // the count's labels and Go come from race/start-cues.json through signalStart
  assert.ok(index.includes('signalStart(cues.countdown[e.n - 1], TIMING.honkGap);') && index.includes('signalStart(cues.go, HZ);'));
  // the place's wording: the race's own ordinal is the multiplayer protocol's, which the glue imports
  const game = read('waterfront/race/field-game.js'), protocol = read('waterfront/multiplayer/protocol.mjs');
  const rule = "(n) => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');";
  assert.ok(game.includes('const ordinal = ' + rule) && protocol.includes('export const ordinal = ' + rule), 'one ordinal rule');
});

test('the race\'s pause and its NOS hint are still wired as waterfront/race/index.js wires them', async () => {
  const { HUD_WORDS } = await import('../core/race-session.mjs');
  const index = read('waterfront/race/index.js');
  // The pause: one check per drawn frame before the sim steps, the countdown started again, then the frame's tickPause.
  assert.ok(index.includes('const r = checkPause(pause, { stop: menuOpen || tabHidden, phase: state.phase });'), 'the check');
  assert.ok(index.includes('if (r.restart) { const q = restartCountdown(state); state = q.state; handle(q.events, null); }'), 'a pause in the count starts it again');
  assert.ok(index.includes("case 'restart': count = null; launch = createLaunch(); break;"), 'the restarted count: its label goes and the launch starts over');
  assert.ok(index.includes('pause = tickPause(pause, dt);'), 'the count-in runs on drawn-frame time');
  assert.ok(index.includes('const digit = countInDigit(pause);'), 'the digit drawn');
  assert.ok(index.includes(`if (countInDigit(pause)) return '${HUD_WORDS.ready}';`), 'the line under the count-in');
  // The NOS hint: what the game's view feeds the rule, and that it stores each change.
  assert.ok(index.includes("nosHint.update(dt, { racing: state.phase === 'racing' && tuneOn, at: you.best, cells, taken: pickups.taken.player ?? 0, bursts: b.bursts });"), 'what the hint reads');
  assert.ok(index.includes('const b = car3.boost;'), 'bursts are the boost meter\'s own count');
  const view = read('waterfront/race/nos-hint-view.js');
  assert.ok(view.includes('let hint = createHint(readHint(storage));'), 'the record is read at the start');
  assert.ok(view.includes('if (cells !== firstFor) { firstFor = cells; first = firstCellMetre(cells); }'), 'the first row');
  assert.ok(view.includes('const r = stepHint(hint, { racing, at, first, taken, bursts, dt });'), 'the rule');
  assert.ok(view.includes('if (r.save) writeHint(storage, r.save);'), 'each change is stored');
  assert.ok(view.includes('const text = r.show ? hintText(r.show, device) : null;'), 'worded for the device');
  // The app's touch buttons carry the names the hint uses ("tap Boost"): the game's own touch buttons.
  const page = read('waterfront/index.html');
  assert.ok(page.includes('<button data-key="shift" aria-label="Boost">Boost</button>'), 'the Boost button');
  assert.ok(page.includes('aria-label="Drift"'), 'the Drift button');
  const panels = read('visionos/FogCityVision/Sources/Panels.swift');
  assert.ok(panels.includes('HoldButton(title: "Boost"') && !panels.includes('"NOS boost"'), 'the app\'s button is named as the hint names it');
  assert.ok(panels.includes('HoldButton(title: "Drift"'));
});

test('the race as drawn is still the web game\'s: rival cars, the NOS bottle and the finish gate', async () => {
  const { RIVAL_VIEW, CELL_VIEW, GATE_VIEW } = await import('../tools/export-scene.mjs');
  const game = read('waterfront/race/field-game.js');
  assert.ok(game.includes(`export const DARK_GLASS = Object.freeze({ color: '${RIVAL_VIEW.darkGlass.color}', opacity: .92 });`), 'dark glass with no seated driver');
  assert.equal(RIVAL_VIEW.darkGlass.opacity, .92);
  assert.ok(game.includes("const source = lookup(model === 'taxi-sedan' ? 'sedan' : model);"), 'the taxi sedan is the fleet\'s sedan');
  assert.equal(RIVAL_VIEW.model('taxi-sedan'), 'public/models/waterfront-fleet/sedan.glb');
  assert.ok(game.includes("if (o.material.name === 'paint') { o.material = fleetPaint(o.material); paints.push(o.material); }"), 'the paint material takes the driver\'s colour');
  assert.ok(game.includes("if (!cabin && /glass/.test(o.material.name))"), 'glass by material name');
  const cells = read('waterfront/race/pickups-view.js');
  assert.ok(cells.includes(`const HOVER = .9;`) && CELL_VIEW.hover === .9, 'the bottle\'s height over the road');
  assert.ok(cells.includes(`const BOB = .05;`) && CELL_VIEW.bob === .05, 'its float');
  assert.ok(cells.includes('const SPIN = Object.freeze({ boost: .75, gold: 1.05 });') && CELL_VIEW.spin.boost === .75 && CELL_VIEW.spin.gold === 1.05, 'its turn');
  const index = read('waterfront/race/index.js'), G = GATE_VIEW;
  const gate = index.slice(index.indexOf('function finishGate(route, s, ground)'), index.indexOf('group.visible = false;', index.indexOf('function finishGate(route, s, ground)')));
  assert.ok(gate.length > 400, 'finishGate found');
  assert.ok(gate.includes(`half = route.street(s).width / 2 + 0.6;`) && G.margin === .6, 'the gate spans the street and a margin');
  assert.ok(gate.includes(`const pa = route.at(s - ${G.span}), pb = route.at(s + ${G.span});`) && gate.includes('p.heading = Math.atan2(pb.x - pa.x, -(pb.z - pa.z));'), 'it faces the road\'s way');
  assert.ok(gate.includes('new T.MeshStandardMaterial({ color: 0x2a2f33, roughness: 0.6, metalness: 0.4 })') && G.post.colour === '#2a2f33' && G.post.roughness === .6 && G.post.metalness === .4, 'the posts\' metal');
  assert.ok(gate.includes('new T.CylinderGeometry(0.16, 0.2, 6.2, 10)') && G.post.top === .16 && G.post.bottom === .2 && G.post.height === 6.2 && G.post.sides === 10, 'the posts');
  assert.ok(gate.includes('m.position.set(q.x, ground(q.x, q.z) + 3.1, q.z);'), 'the posts stand on the ground');
  assert.ok(gate.includes('new T.PlaneGeometry(2 * half, 1.1)') && gate.includes('banner.position.set(p.x, y + 5.4, p.z);') && gate.includes('banner.rotation.y = -p.heading;')
    && G.banner.height === 1.1 && G.banner.lift === 5.4, 'the banner over the road');
});
